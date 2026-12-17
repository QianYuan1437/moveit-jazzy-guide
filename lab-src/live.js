import {Matrix4,Quaternion} from 'three';
import {solveIK} from './upstream/solvers.ts';

const $=id=>document.getElementById(id);
const valid=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(Number.isFinite);
const fmt=(a,k)=>a.map(x=>(Math.abs(x)<.5*10**(-k)?0:x).toFixed(k)).join('  ');
const mm=p=>p.map(x=>x*1000);
const quat=R=>new Quaternion().setFromRotationMatrix(new Matrix4().set(
  ...R.slice(0,3),0,...R.slice(3,6),0,...R.slice(6),0,0,0,0,1)).toArray();

function sliders(id,labels,ranges,step,callback) {
  return labels.map((name,i)=>{
    const label=document.createElement('label'),input=document.createElement('input');
    const value=document.createElement('output');
    label.append(name,input,value);
    label.className='sliderRow';
    input.type='range';
    input.setAttribute('aria-label',name+(id==='tgt'?' 目标偏移毫米':' 关节角弧度'));
    input.min=Math.ceil(ranges[i][0]/step)*step;
    input.max=Math.floor(ranges[i][1]/step)*step;
    input.step=step;
    input.oninput=()=>callback(i,+input.value);
    $(id).append(label);
    return v=>{
      input.value=v;
      value.textContent=v.toFixed(step===1?0:3);
    };
  });
}

export function interactive({kin,limits,enter,exit,angles,request,curve,sample,onRoute}) {
  let free=false,q,anchor,goal,solved,offset,selected=0,port,key,seq=0,last='',latest='',mirror=false;
  function connect(event){
    if(sample||event.source!==parent||parent===window||event.data?.kind!=='panda-connect'||!event.ports[0])return;
    window.removeEventListener('message',connect);
    key=event.data.key;
    port=event.ports[0];
    port.onmessage=({data})=>{
      const v=data.data;
      if(data.kind==='route')onRoute(v);
      if(data.kind==='report'&&v?.id&&v.id.startsWith(key+':')){
        if(v.id!==latest)return;
        $('connection').textContent='Python 已同步';
        $('echo').textContent=v.text;
        $('status').dataset.bad=String(!!v.bad);
      }
      if(data.kind==='curve'&&Array.isArray(v)&&v.length===3&&v.every(a=>valid(a,101)))curve(...v);
      if(data.kind==='command'&&valid(v,7)){
        if(v.some((a,j)=>a<limits[j][0]||a>limits[j][1])){
          $('echo').textContent='Python 输入超出关节范围，已保留原位。';
          $('status').dataset.bad='true';
          return;
        }
        activate(v);
      }
      if(data.kind==='mirror'&&v?.free&&valid(v.q,7)){
        activate(v.q);
        if(valid(v.offset,3)&&valid(v.origin,3)){
          anchor.p=v.origin;offset=v.offset;inverse();
        }
        mirror=true;
      }
    };
    last='';
    request();
  }
  window.addEventListener('message',connect);
  const setQ=sliders('jointSet',Array.from({length:7},(_,i)=>'J'+(i+1)),limits,.001,(j,v)=>{
    selected=j;q[j]=v;rebase();
  });
  const setXYZ=sliders('tgt',['X','Y','Z'],Array(3).fill([-450,450]),1,(i,v)=>{
    offset[i]=v;
    inverse();
  });
  function inverse(){
    goal={p:anchor.p.map((x,i)=>x+offset[i]*.001),R:anchor.R};
    solved=solveIK(kin,'LM',goal,q,{maxIters:70,record:false});
    if(solved.converged)q=solved.q.slice();
    request();
  }
  function rebase(){
    offset=[0,0,0];goal=null;solved=null;
    anchor=kin.fk(q);
    request();
  }
  function toggle(on){
    free=on;
    document.querySelector('main').classList.toggle('free',on);
    $('lessonTab').setAttribute('aria-pressed',!on);
    $('liveTab').setAttribute('aria-pressed',on);
    if(on)enter();else exit();
    last='';
    request();
  }
  function activate(pose){
    q=pose.slice();
    rebase();
    if(!free)toggle(true);
  }
  $('anchor').onclick=rebase;
  $('liveTab').onclick=()=>{if(!free)activate(angles());};
  $('lessonTab').onclick=()=>{if(free)toggle(false);};

  function update(qNow,hand,time,mode){
    const signature=JSON.stringify([free,qNow,free?offset:null,time]);
    if(last===signature)return;
    last=signature;
    const target=free&&goal?goal:hand;
    // Start near the measured posture, not at the exact answer. A redundant arm
    // can match the pose with a different set of seven joint angles.
    const seed=qNow.map((v,i)=>v+(i%2?-.035:.035));
    const ik=free&&solved?solved:solveIK(kin,'LM',target,seed,{maxIters:60,record:false});
    const xyzw=quat(hand.R);
    if(free){
      setQ.forEach((set,i)=>set(qNow[i]));
      setXYZ.forEach((set,i)=>set(offset[i]));
      $('deltaInfo').textContent='目标 XYZ / mm  '+fmt(mm(target.p),1);
    }
    $('fkPos').textContent='XYZ  '+fmt(mm(hand.p),2);
    $('fkOrient').textContent='xyzw  '+fmt(xyzw,3);
    $('ikLabel').textContent=ik.converged?(free?'IK · LM 数值逆解 / rad':'IK · 当前姿态回代 / rad'):'IK · 未收敛，保留当前构型';
    $('ikLabel').dataset.bad=String(!ik.converged);
    $('ikQ').textContent=ik.converged?fmt(ik.q,3):'可减小偏移，或回到零点';
    $('residual').textContent=ik.iters+' 次迭代 · '+(1000*ik.pos).toPrecision(3)+' mm · '+(ik.rot*180/Math.PI).toPrecision(3)+'°';
    if(!port||mirror){mirror=false;return;}
    latest=key+':'+(++seq);
    $('connection').textContent='等待 Python';
    $('echo').textContent='同步当前姿态…';
    const state={id:latest,mode,free,time,q:qNow.slice(),xyz:hand.p,xyzw,R:hand.R,
      target:target.p,target_xyzw:quat(target.R),ik:ik.converged?ik.q:null,
      residual_mm:1000*ik.pos,rot_rad:ik.rot,offset:free?offset:null,origin:free?anchor.p:null};
    port.postMessage({kind:'state',data:state});
  }
  return {get active(){return free;},get q(){return q;},get joint(){return selected;},
    query(data){
      if(!port)return false;
      port.postMessage({kind:'query',data});
      return true;
    },
    get goal(){return goal;},get ok(){return solved?.converged;},update,
    reset(){if(free)toggle(false);}};
}
