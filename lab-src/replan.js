import * as T from 'three';
import {solveIK} from './upstream/solvers.ts';
import {hitsBox, edgeSamples, planPath, timePath, lerp} from './planning.js';

const $=id=>document.getElementById(id);
const vec=p=>new T.Vector3(...p);
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const interval=[[ -800,800 ],[-800,800],[30,1150]];
const blue='#155ed0', red='#cb3434', green='#008263', orange='#bc5806';
const quat=R=>new T.Quaternion().setFromRotationMatrix(new T.Matrix4().set(
  ...R.slice(0,3),0,...R.slice(3,6),0,...R.slice(6),0,0,0,0,1)).toArray();

// The static site checks only expanded link segments against the axis-aligned box.
function browserPlan(kin,s,found){
  const box={center:s.box,size:s.size,enabled:s.enabled};
  if(hitsBox(kin,s.start,box))return {status:'start',hit_q:s.start};
  if(!found)return {status:'ik'};
  const goal=s.seed;
  if(hitsBox(kin,goal,box))return {status:'goal',goal,hit_q:goal};
  const hit_q=edgeSamples(s.start,goal).find(q=>hitsBox(kin,q,box));
  const result=planPath(kin,s.start,goal,box);
  const common={goal,hit_q,blocked:!!hit_q};
  if(!result.path)return {...common,status:'failed'};
  const q=[s.start];
  result.path.slice(1).forEach((p,i)=>q.push(...edgeSamples(result.path[i],p).slice(1)));
  const t=timePath(q,1.15).map(x=>x.t);
  return {...common,status:'ok',q,t,checks:q.length};
}

const errors={
  start:'起点碰撞，请先移开障碍物',goal:'目标构型碰撞，请移动目标或盒子',
  ik:'目标逆解未收敛，试着靠近起点',failed:'本次搜索未找到路径',invalid:'复核未通过，路径已丢弃',
  timing:'时间参数化失败',error:'规划器出错，请检查本机配置',missing:'请先构建 panda_replan',
  timeout:'本机规划超时，请重试',offline:'未收到内核响应，请确认已运行联动单元格'
};

export function replanning({kin,start,chapter,preview,camera,controls,canvas,project,request,
  send,enter,leave,sample,renderRobot,stroke,dot,drawBox}){
  let active=false,revision=0,latest='',busy='',queue=null,timer,watchdog,drag;
  let target,rotation,seed,box,size,result,line=[],direct=[],playing=false,contact=false,elapsed=0,last=0;
  let sentAt=-Infinity,approximate=false;
  const baseGoal=start.slice();
  baseGoal[0]+=start[0]>.8?-1.25:1.25;
  const initialCenter=kin.fk(lerp(start,baseGoal,.5)).p;
  const initial=kin.fk(baseGoal);
  const stamp=crypto.randomUUID();
  const duration=()=>result?.t?.at(-1)||0;
  const checked=()=>$('obstacleOn').checked;
  const shown=()=>contact?result.hit_q:result?.q?sample(result,elapsed):start;
  const midpoint=()=>kin.fk(lerp(start,seed,.5)).p;
  const desktop='MoveIt · OMPL / FCL';
  $('engine').textContent=preview?'网页 · 简化 RRT-Connect':desktop;
  $('caveat').textContent=preview?'连杆中心线加 45 mm 余量，仅估算盒子相交，不检查自碰撞。回放时间为示意。':'按关节距离加密采样，包含自碰撞检查。仅供仿真回放，不执行运动。';
  $('planTab').hidden=false;
  $('chapterGoal').hidden=!chapter;

  function status(kind,message,info=''){
    $('routeDeck').dataset.state=kind;
    $('outcome').textContent=message;$('routeInfo').textContent=info;
  }
  function halt(){
    playing=false;$('routeRun').textContent='▶ 回放';
  }
  function resetPlayback(){
    halt();elapsed=0;contact=false;
    $('contactPose').setAttribute('aria-pressed','false');
    $('contactPose').disabled=!result?.hit_q;
    $('scan').disabled=$('routeRun').disabled=!result?.q||duration()<=0;
  }
  function accept(r){
    if(!active||!r||r.id!==latest)return;
    result=r;
    resetPlayback();
    if(r.goal){
      direct=Array.from({length:61},(_,i)=>kin.fk(lerp(start,r.goal,i/60)).p);
      seed=r.goal.slice();
    }
    line=(r.q||[]).map(q=>kin.fk(q).p);
    const pair=r.pair?'接触 '+r.pair:'';
    const info=[pair,r.checks&&r.checks+' 个复核样本',r.attempts>1&&'第 '+r.attempts+' 次采样规划',Number.isFinite(r.ms)&&r.ms.toFixed(0)+' ms'].filter(Boolean);
    if(r.status==='ok'){
      status('ok',r.blocked?'直连受阻 · 找到绕行路径':'直连未检出碰撞 · 规划成功',info.join(' · '));
    }else{
      status('bad',errors[r.status]||errors.error,info.join(' · '));
    }
    request();
  }
  function receive(r){
    if(!r||r.id!==busy)return;
    clearTimeout(watchdog);busy='';
    accept(r);
    flush();
  }
  function flush(){
    if(!active||busy||!queue)return;
    const {s,found}=queue;queue=null;
    if(s.id!==latest)return;
    sentAt=performance.now();
    if(preview){
      const begin=performance.now();
      const r=browserPlan(kin,s,found);
      accept({...r,id:s.id,ms:performance.now()-begin});
    }else{
      busy=s.id;
      if(!send(s)){receive({id:s.id,status:'offline'});return;}
      const id=s.id;
      watchdog=setTimeout(()=>receive({id,status:'offline'}),6000);
    }
  }
  function update(immediate=false){
    if(!active)return;
    latest=stamp+'-'+(++revision);
    clearTimeout(timer);queue=null;
    result=null;direct=[];line=[];
    resetPlayback();
    const ik=solveIK(kin,'LM',{p:target,R:rotation},seed,{maxIters:70,record:false});
    if(ik.converged)seed=ik.q;
    if(ik.converged)direct=edgeSamples(start,seed).map(q=>kin.fk(q).p);
    const s={id:latest,start,seed:seed.slice(),target:target.slice(),xyzw:quat(rotation),
      enabled:checked(),box:box.slice(),size};
    const hit=ik.converged&&edgeSamples(start,seed).some(q=>hitsBox(kin,q,{center:box,size,enabled:checked()}));
    approximate=ik.converged;
    status('wait',hit?'简化预检发现重叠 · 正在规划':'正在检查并重新规划…','旧轨迹已清除');
    refresh();request();
    // While dragging, sample at most about six times per second. Pointer release
    // requests the final pose immediately, with at most one in-flight query.
    const delay=immediate?0:Math.max(0,170-(performance.now()-sentAt));
    timer=setTimeout(()=>{queue={s,found:ik.converged};flush();},delay);
  }

  function rows(id,names,bounds,change){
    return names.map((name,i)=>{
      const label=document.createElement('label'),input=document.createElement('input'),value=document.createElement('output');
      label.className='sliderRow';label.append(name,input,value);$(id).append(label);
      input.type='range';input.step='1';[input.min,input.max]=bounds[i];
      input.setAttribute('aria-label',(id==='endRows'?'目标':id==='blockRows'?'盒子':'盒子边长')+name+' 毫米');
      input.oninput=()=>{change(i,Number(input.value)*.001);update();};
      input.onchange=()=>update(true);
      return (v,disabled=false)=>{
        input.disabled=disabled;input.value=Math.round(v*1000);value.textContent=input.value;
      };
    });
  }
  const targetRows=rows('endRows',['X','Y','Z'],interval,(i,v)=>target[i]=v);
  const blockRows=rows('blockRows',['X','Y','Z'],interval,(i,v)=>box[i]=v);
  const [sizeRow]=rows('sizeRow',['边长'],[[30,200]],(_,v)=>size=v);
  function refresh(){
    targetRows.forEach((set,i)=>set(target[i]));
    blockRows.forEach((set,i)=>set(box[i],!checked()));
    sizeRow(size,!checked());
    $('blockHandle').hidden=!checked();
  }
  function preset(center){
    $('obstacleOn').checked=true;
    box=center.slice();update(true);
  }
  $('obstacleOn').onchange=()=>update(true);
  $('parkBox').onclick=()=>preset([-.42,.38,.36]);
  $('cover').onclick=()=>preset(target);
  $('midBox').onclick=()=>preset(midpoint());
  $('chapterGoal').onclick=()=>{
    if(!chapter)return;
    seed=chapter.slice();
    const hand=kin.fk(seed);target=hand.p;rotation=hand.R;
    update(true);
  };
  $('retry').onclick=()=>update(true);
  $('routeRun').onclick=()=>{
    if(playing)return halt();
    if(elapsed>=duration())elapsed=0;
    contact=false;$('contactPose').setAttribute('aria-pressed','false');
    playing=true;last=performance.now();$('routeRun').textContent='Ⅱ 暂停';request();
  };
  $('scan').oninput=e=>{
    halt();contact=false;$('contactPose').setAttribute('aria-pressed','false');
    elapsed=Number(e.target.value)*duration();request();
  };
  $('contactPose').onclick=()=>{
    halt();contact=!contact;$('contactPose').setAttribute('aria-pressed',contact);request();
  };

  // Ray-plane intersection keeps the dragged handle at a fixed height/depth.
  function intersect(e,plane){
    const rect=canvas.getBoundingClientRect();
    const ray=new T.Raycaster();
    ray.setFromCamera(new T.Vector2(2*(e.clientX-rect.left)/rect.width-1,
      1-2*(e.clientY-rect.top)/rect.height),camera);
    if(Math.abs(ray.ray.direction.dot(plane.normal))<.025)return null;
    return ray.ray.intersectPlane(plane,new T.Vector3());
  }
  function handle(id,which){
    const el=$(id);
    el.onpointerdown=e=>{
      if(!active||drag||e.button!==0)return;
      const p=vec(which==='target'?target:box);
      const normal={XY:[0,0,1],XZ:[0,1,0],YZ:[1,0,0]}[$('plane').value];
      const plane=new T.Plane().setFromNormalAndCoplanarPoint(vec(normal),p);
      const pos=intersect(e,plane);
      if(!pos){$('routeInfo').textContent='当前视线与拖动面平行，请旋转视角或切换平面。';return;}
      e.preventDefault();el.setPointerCapture(e.pointerId);
      drag={id:e.pointerId,plane,offset:p.sub(pos),el};controls.enabled=false;
    };
    el.onpointermove=e=>{
      if(!drag||drag.id!==e.pointerId)return;
      const p=intersect(e,drag.plane);
      if(!p)return;
      const next=p.add(drag.offset).toArray().map((v,i)=>clamp(Math.round(1000*v),...interval[i])/1000);
      if(which==='target')target=next;else box=next;
      update();
    };
    el.onlostpointercapture=e=>{
      if(!drag||e.pointerId!==drag.id)return;
      drag=null;controls.enabled=true;update(true);
    };
  }
  handle('endHandle','target');handle('blockHandle','box');
  function locate(id,p,dx=0){
    const [x,y,z]=project(p);
    const style=$(id).style;
    style.left=(x+dx)+'px';style.top=y+'px';style.visibility=Math.abs(z)>1?'hidden':'';
    return [x,y];
  }
  function draw(now){
    if(playing){
      elapsed=Math.min(duration(),elapsed+Math.max(0,now-last)*.001);
      last=now;
      if(elapsed>=duration())halt();else request();
    }
    const f=kin.frames(shown());
    const ghost=!result&&approximate?seed:elapsed>0||contact?start:null;
    renderRobot(f,ghost?kin.frames(ghost):null);
    if(checked()){
      const orientation={x:0,y:0,z:0,w:1};
      drawBox({pose:{position:[0,0,0],orientation},primitives:[{dimensions:[size,size,size]}],
        primitive_poses:[{position:box,orientation}]});
    }
    if(direct.length)stroke(direct,result?.blocked?red:'#677e98',2.2,[5,4]);
    if(line.length){stroke(line,'#ffffffae',6);stroke(line,green,3.4);}
    if(result?.contact)dot(result.contact,red,5);
    dot(f.ee.p,contact?red:blue,5);
    dot(kin.fk(start).p,'#294460',4);
    const a=locate('endHandle',target);
    const b=project(box);
    const overlap=checked()&&Math.hypot(b[0]-a[0],b[1]-a[1])<30;
    if(overlap)locate('endHandle',target,-15);
    locate('blockHandle',box,overlap?15:0);
    $('scan').value=duration()?elapsed/duration():0;
    $('routeClock').textContent=contact?'接触姿态':duration()?elapsed.toFixed(2)+' / '+duration().toFixed(2)+' s':'—';
    $('pathLabel').textContent=!line.length?'蓝点 · 目标　橙盒 · 障碍物':result?.blocked?'红虚线 · 受阻　绿线 · 规划':'虚线 · 直连　绿线 · 规划';
    $('pathLabel').style.color=green;
  }
  function reset(){
    target=initial.p.slice();rotation=initial.R;seed=baseGoal.slice();
    size=.065;$('plane').value='XY';
    preset(initialCenter);
  }
  function close(){
    if(!active)return;
    active=false;
    halt();clearTimeout(timer);queue=null;latest='';
    if(drag){drag.el.releasePointerCapture(drag.id);drag=null;}
    controls.enabled=true;
    document.querySelector('main').classList.remove('planning');
    $('planTab').setAttribute('aria-pressed','false');
    $('pathLabel').textContent='';
    leave();
  }
  $('planTab').onclick=()=>{
    if(active)return;
    active=true;
    enter();
    document.querySelector('main').classList.add('planning');
    $('planTab').setAttribute('aria-pressed','true');
    $('lessonTab').setAttribute('aria-pressed','false');
    reset();
  };
  for(const id of ['lessonTab','liveTab'])$(id).addEventListener('click',close,true);
  return {draw,receive,close,reset,get active(){return active;},get hand(){return kin.fk(shown()).p;}};
}
