import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Kinematics } from './upstream/kinematics.ts';
import spec from '../docs/lab/models/panda/robot.json';
import lessons from './lessons.json';
import {interactive} from './live.js';
import {replanning} from './replan.js';

const $ = id => document.getElementById(id);
const buttons = selector => [...document.querySelectorAll(selector)];
const xyz = p => Array.isArray(p) ? p : [p.x,p.y,p.z];
const vec = p => new T.Vector3(...xyz(p));
const plus = (a,b,k=1) => a.map((v,i)=>v+k*b[i]);
const mix = (a,b,u) => a.map((v,i)=>v+(b[i]-v)*u);
const distance = (a,b) => vec(a).distanceTo(vec(b))*1000;
const mm = n => (Math.abs(n)<.05 ? 0 : n).toFixed(1);
const red='#ce3048', blue='#1165cf', green='#008562', orange='#cb5b04', purple='#843bc1';
const palette=[blue,orange,green,purple];
const zero=[0,0,0], ready=[0,-.785,0,-2.356,0,1.571,.785];
// The course uses panda_hand, 107 mm above link7, not the tool centre between fingers.
const kin = new Kinematics({...spec, ee_pos:[0,0,.107],
  ee_quat:[Math.cos(Math.PI/8),0,0,-Math.sin(Math.PI/8)]});
function pose({p,R}) {
  return new T.Matrix4().set(R[0],R[1],R[2],p[0], R[3],R[4],R[5],p[1], R[6],R[7],R[8],p[2], 0,0,0,1);
}
function ros({position,orientation:o}) {
  return new T.Matrix4().makeRotationFromQuaternion(new T.Quaternion(o.x,o.y,o.z,o.w).normalize()).setPosition(vec(position));
}
const pt=(m,p=zero)=>vec(p).applyMatrix4(m).toArray();
function trajectory(path) {
  const order=ready.map((_,i)=>path.joint_names.indexOf('panda_joint'+(i+1)));
  if(order.includes(-1)) throw Error('轨迹缺少手臂关节');
  return {q:path.points.map(p=>order.map(j=>p.positions[j])),
    t:path.points.map(({time_from_start:s})=>s.sec+s.nanosec*1e-9)};
}
function sample({q,t},time) {
  const j=t.findIndex(s=>s>time);
  if(j<0) return q.at(-1);
  if(!j) return q[0];
  return mix(q[j-1],q[j],(time-t[j-1])/(t[j]-t[j-1]));
}
function tracksFor(d) {
  const tracks=(d.paths||[]).map(trajectory);
  const seams=[];
  if(d.mode==='detour'){
    const route={q:[],t:[]};
    for(const leg of tracks.splice(1)){
      const offset=route.t.at(-1)||0, skip=route.q.length?1:0;
      route.q.push(...leg.q.slice(skip));
      route.t.push(...leg.t.slice(skip).map(t=>offset+t));
      seams.push(route.t.at(-1));
    }
    tracks.push(route);
  }
  if(d.mode==='ease') tracks.push({q:d.j1.map(v=>[v,...ready.slice(1)]),t:d.time});
  const goal=d.mode==='payload'?[d.q[0]+.7,...d.q.slice(1)]:d.goal;
  if(goal){
    const t=Array.from({length:81},(_,i)=>i/40);
    tracks.push({q:t.map(s=>mix(d.q,goal,s/2)),t});
  }
  for(const track of tracks) track.line=track.q.map(q=>kin.fk(q).p);
  return {tracks,seams};
}

// Indexed link geometry in metres. Only the mesh data is rounded, never the poses.
async function meshes() {
  const bytes=Uint8Array.from(atob($('mesh').textContent),c=>c.charCodeAt(0));
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const buf=await new Response(stream).arrayBuffer(), view=new DataView(buf);
  let offset=0;
  return Array.from({length:8},()=>{
    const n=view.getUint32(offset,true), count=view.getUint32(offset+4,true);
    offset+=8;
    const pos=new Float32Array(n*3),norm=new Float32Array(n*3),color=new Float32Array(n*3);
    for(let i=0;i<n;i++,offset+=12){
      for(let j=0;j<3;j++){
        pos[i*3+j]=view.getInt16(offset+2*j,true)/64000;
        norm[i*3+j]=view.getInt8(offset+6+j)/127;
        color[i*3+j]=view.getUint8(offset+9+j)/255;
      }
    }
    const g=new T.BufferGeometry();
    for(const [key,data] of Object.entries({position:pos,normal:norm,color}))
      g.setAttribute(key,new T.BufferAttribute(data,3));
    g.setIndex(new T.BufferAttribute(new Uint16Array(buf,offset,count),1));
    offset+=2*count;
    return g;
  });
}
const glass=$('glass'), ctx=glass.getContext('2d'), scene=new T.Scene();
const camera=new T.PerspectiveCamera(36,1,.005,60);
camera.up.set(0,0,1);
const controls=new OrbitControls(camera,glass);
controls.minDistance=.08;
controls.maxDistance=18;
let renderer,body,ghost,paint,width,height;
async function setup() {
  const gl=$('gl').getContext('webgl2',{alpha:true,antialias:true});
  if(!gl || !window.DecompressionStream) return;
  const geometry=await meshes();
  renderer=new T.WebGLRenderer({canvas:$('gl'),context:gl,alpha:true,antialias:true});
  const sun=new T.DirectionalLight(0xfff7eb,2.1),fill=new T.DirectionalLight(0xd4e9ff,1.1);
  sun.position.set(3,-4,6); fill.position.set(-2,3,2);
  scene.add(new T.HemisphereLight(0xf7faff,0xa1adbf,1.65),sun,fill);
  paint=new T.MeshStandardMaterial({vertexColors:true,roughness:.61,metalness:.16});
  const reference=new T.MeshBasicMaterial({color:0x4486c2,transparent:true,opacity:.11,depthWrite:false});
  function robot(material) {
    return geometry.map(g=>{
      const link=new T.Mesh(g,material);
      link.matrixAutoUpdate=false;
      scene.add(link);
      return link;
    });
  }
  body=robot(paint);ghost=robot(reference);
  const grid=new T.GridHelper(3,30,0x92aec6,0xb4ccde);
  grid.rotation.x=Math.PI/2;
  grid.material.transparent=true;
  grid.material.opacity=.52;
  scene.add(grid);
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=128;
  const c=canvas.getContext('2d'),gradient=c.createRadialGradient(64,64,5,64,64,64);
  gradient.addColorStop(0,'#152e51a6');gradient.addColorStop(1,'#152e5100');
  c.fillStyle=gradient;c.fillRect(0,0,128,128);
  const shade=new T.Mesh(new T.PlaneGeometry(.58,.45),
    new T.MeshBasicMaterial({map:new T.CanvasTexture(canvas),transparent:true,depthWrite:false}));
  shade.position.set(.025,0,.001);scene.add(shade);
}
function place(links,f) {
  links.forEach((mesh,i)=>{
    mesh.visible=!!f;
    if(f){mesh.matrix.copy(pose(f.links[i]));mesh.matrixWorldNeedsUpdate=true;}
  });
}
function project(p) {
  const v=vec(p).project(camera);
  return [(v.x+1)*width/2,(1-v.y)*height/2,v.z];
}
function stroke(points,color,w=2,dash=[],fill=null) {
  ctx.beginPath();ctx.setLineDash(dash);ctx.lineJoin=ctx.lineCap='round';
  let started=false;
  for(const p of points){
    const [x,y,z]=project(p);
    if(z>1||z< -1){started=false;continue;}
    if(started)ctx.lineTo(x,y);else ctx.moveTo(x,y);
    started=true;
  }
  if(fill){ctx.fillStyle=fill;ctx.fill();}
  ctx.strokeStyle=color;ctx.lineWidth=w;ctx.stroke();ctx.setLineDash([]);
}
function label(p,text,color,dx=6,dy=-6) {
  const [x,y,z]=project(p);
  if(z>1||z< -1)return;
  ctx.lineWidth=3;ctx.strokeStyle='#ffffffed';ctx.strokeText(text,x+dx,y+dy);
  ctx.fillStyle=color;ctx.fillText(text,x+dx,y+dy);
}
function dot(p,color,r=4,solid=true) {
  const [x,y,z]=project(p);
  if(z>1||z< -1)return;
  ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);
  if(solid){ctx.fillStyle=color;ctx.fill();}
  ctx.strokeStyle=solid?'#fff':color;ctx.lineWidth=solid?1.5:2;ctx.stroke();
}
function arrow(a,b,color,text) {
  const [x,y]=project(a),[u,v,z]=project(b);
  if(z>1||z< -1)return;
  const angle=Math.atan2(v-y,u-x);
  stroke([a,b],'#ffffffb8',5);stroke([a,b],color,2.6);
  ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(u,v);
  for(const k of [-.45,.45])ctx.lineTo(u-9*Math.cos(angle+k),v-9*Math.sin(angle+k));
  ctx.fill();
  if(text)label(b,text,color,Math.cos(angle)*11-4,Math.sin(angle)*11+4);
}
function axes(matrix,size,prefix='') {
  [red,green,blue].forEach((color,i)=>{
    const v=[0,0,0];v[i]=size;
    arrow(pt(matrix),pt(matrix,v),color,prefix+'XYZ'[i]);
  });
}
function skeleton(f,ref=false){
  const chain=[zero,...f.jointPos,f.ee.p];
  stroke(chain,ref?'#7099c655':'#344f69',ref?11:15);
  if(!ref){
    stroke(chain,'#ccdae9',9);
    chain.forEach(p=>dot(p,'#254669',5));
    for(const s of [-.04,.04])stroke([[0,0,.04],[0,s,.04],[0,s,.105]].map(p=>pt(pose(f.ee),p)),'#344f69',5);
  }
}
function drawBox(box,parent=new T.Matrix4()){
  const matrix=parent.multiply(ros(box.pose)).multiply(ros(box.primitive_poses[0]));
  const size=box.primitives[0].dimensions;
  const points=Array.from({length:8},(_,i)=>pt(matrix,size.map((v,j)=>v*(i&(1<<j)?.5:-.5))));
  for(const face of [[0,1,3,2],[4,5,7,6],[0,2,6,4],[1,3,7,5],[0,1,5,4],[2,3,7,6]])
    stroke([...face,face[0]].map(i=>points[i]),'#c96a19be',1,[],'#ff922c29');
  dot(pt(matrix),orange,3);
}

// The data travels only in the URL fragment. No ROS, filesystem or network access.
async function main(){
  const d=location.hash.length>1?JSON.parse(decodeURIComponent(location.hash.slice(1))):{mode:'axes',group:'panda_arm'};
  const m=d.mode, lesson=lessons[m];
  if(!lesson)throw Error('找不到对应章节');
  $('title').textContent=lesson.title;
  $('note').textContent=lesson.tip;
  $('source').textContent=(d.sample?'Humble 示例':location.hash?'本章数据':'示例姿态')+' · 仅预览';
  const {tracks,seams}=tracksFor(d), moving=tracks.length>0;
  const demo=moving&&!d.paths&&m!=='ease';
  const canEdit=['axes','model','feedback'].includes(m);
  const far=d.target?xyz(d.target):m==='partial'?xyz(d.points.at(-1)):null;
  const points=(d.points||[]).map(xyz);
  const trajectoryBox=new T.Box3().setFromPoints(tracks.flatMap(t=>t.line.map(vec)));
  let centre=trajectoryBox.getCenter(new T.Vector3()).toArray();
  let span=Math.max(.012,trajectoryBox.getSize(new T.Vector3()).length());
  const choices={
    frames:['基座系','法兰系'],window:['窄窗口','宽窗口'],payload:['世界固定','手爪附着'],
    compare:d.labels,action:['执行前','计划','执行后'],timing:['15%','60%'],
    cpp:['起点','仅规划','执行后','越限拒绝'],linear:['真实比例','误差 ×1000'],
    cross:['逐点核对','末点错序'],detour:['原路径','三段绕行']
  }[m]||[];
  const initial=m==='detour'||m==='action'||m==='payload'?1:0;
  let choice=initial, joint=m==='model'?3:0, qLocal=[...(d.q||ready)],replan;
  let clock=0, playing=false, last=0, pending=false, cam='';
  const trackIndex=()=>tracks.length>1?choice:0;
  const current=()=>tracks[trackIndex()];
  const end=()=>m==='timing'?Math.max(...tracks.map(t=>t.t.at(-1))):current()?.t.at(-1)||0;
  const middle=()=>Math.floor(current().q.length/2);
  function angles(){
    if(m==='cpp')return d.snapshots[choice];
    if(m==='action'&&choice!==1)return choice===0?d.before:d.after;
    return moving?sample(current(),clock):qLocal;
  }
  function view(name){
    cam=name;
    const close=replan?.active?replan.hand:kin.fk(live.active?live.q:angles()).p;
    const planning=replan?.active;
    const target=name==='detail'?centre:name==='close'?close:name==='fit'?[.15,0,far[2]/2]:planning?[.13,.08,.43]:[.13,0,.44];
    const dir={top:[0,-.0001,1],side:[1,0,0],fit:[1,-2,.25],detail:[1,-.26,.42]}[name]||(planning?[1.7,.85,1.5]:[1.45,-1.9,1.05]);
    const dist=name==='detail'?span*2.23:name==='close'?.62:name==='fit'?far[2]*1.9:name==='top'?2.18:2.05;
    controls.minDistance=name==='detail'?.016:.08;
    if(name==='detail')$('trail').checked=true;
    $('gl').hidden=name==='detail';
    $('xray').parentElement.hidden=name==='detail';
    $('ghost').parentElement.hidden=name==='detail'||(!moving&&!canEdit&&m!=='cpp');
    controls.target.copy(vec(target));
    camera.position.copy(vec(dir).normalize().multiplyScalar(dist*Math.max(1,.84/camera.aspect)).add(controls.target));
    controls.update();
    buttons('[data-cam]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.cam===name));
    request();
  }
  function stop(){playing=false;$('play').textContent='▶ 播放';}
  function seek(t){
    stop();
    if(m==='action')choice=1;
    if(m==='cross'&&t<end())choice=0;
    clock=Math.max(0,Math.min(t,end()));request();
  }
  function button(id,text,fn){
    const b=document.createElement('button');b.textContent=text;b.onclick=fn;$(id).append(b);return b;
  }
  const opts=choices.map((text,i)=>button('choices',text,()=>{
    const fraction=end()?clock/end():0;
    stop();choice=i;
    if(m==='action')clock=i===0?0:i===2?end():clock;
    else if(m==='cross'||m==='linear')clock=i?end():0;
    else if(m!=='timing')clock=fraction*end();
    request();
  }));
  const joints=ready.map((_,i)=>{
    const b=button('joint','J'+(i+1),()=>{joint=i;request();});
    b.append(document.createElement('b'));return b;
  });
  if(m==='frames'){
    for(const [id,name] of [['flange','法兰轴'],['hand','手爪轴']]){
      const l=document.createElement('label'),el=document.createElement('input');
      el.type='checkbox';el.id=id;el.checked=true;l.append(el,name);$('choices').append(l);
    }
  }
  if(m==='blocked') ['起点','中点','终点'].forEach((name,i)=>button('seek',name,()=>seek([0,current().t[middle()],end()][i])));
  if(m==='detour') ['收臂','转向','恢复'].forEach((name,i)=>button('seek',name,()=>{choice=1;seek(seams[i]);}));
  $('tune').hidden=!canEdit;
  $('angle').oninput=e=>{qLocal[joint]=+e.target.value;request();};
  $('trail').parentElement.hidden=!moving;
  $('ghost').parentElement.hidden=!moving&&!canEdit&&m!=='cpp';
  $('box').parentElement.hidden=!d.box;
  document.querySelector('footer').hidden=!moving;
  document.querySelector('[data-cam="fit"]').hidden=!far;
  if(moving){
    const b=document.createElement('button');
    b.dataset.cam='detail';b.textContent='路径特写';
    document.querySelector('.tools').append(b);
  }
  buttons('[data-cam]').forEach(b=>b.onclick=()=>view(b.dataset.cam));
  buttons('input[type=checkbox]').forEach(el=>el.onchange=request);
  $('scrub').oninput=e=>seek(+e.target.value);
  $('prev').onclick=()=>seek(current().t.findLast(v=>v<clock-1e-7)??0);
  $('next').onclick=()=>seek(current().t.find(v=>v>clock+1e-7)??end());
  $('play').onclick=()=>{
    if(playing)return stop();
    if(clock>=end())clock=0;
    if(m==='action')choice=1;
    if(m==='cross')choice=0;
    last=performance.now();playing=true;$('play').textContent='Ⅱ 暂停';request();
  };
  $('reset').onclick=()=>{
    if(replan?.active){replan.reset();view('home');return;}
    live.reset();
    stop();choice=initial;clock=0;joint=m==='model'?3:0;qLocal=[...(d.q||ready)];
    buttons('input[type=checkbox]').forEach(el=>el.checked=el.id!=='xray');
    $('rate').value='1';view(m==='far'?'fit':'home');
  };
  const reads=[red,green,blue].map((color,i)=>{
    const box=document.createElement('span'),key=document.createElement('small'),v=document.createTextNode('');
    key.textContent='XYZ'[i];key.style.color=color;box.append(key,v);$('xyz').append(box);return v;
  });
  function request(){
    if(!pending){pending=true;requestAnimationFrame(draw);}
  }
  function renderRobot(f,ref){
    ctx.clearRect(0,0,width,height);
    camera.updateMatrixWorld();
    if(cam==='detail'){
      const origin=current().line[0], s=span/10;
      for(let i=-7;i<=7;i++){
        for(const j of [1,2]){
          const a=[...origin],b=[...origin];
          a[j]+=i*s;b[j]+=i*s;a[3-j]-=7*s;b[3-j]+=7*s;
          stroke([a,b],'#cedeef',1);
        }
      }
      if($('axes').checked)axes(new T.Matrix4().setPosition(vec(origin)),s*1.35);
      return;
    }
    if(renderer){
      paint.transparent=$('xray').checked;paint.opacity=paint.transparent?.28:1;
      place(body,f);place(ghost,ref);
      renderer.render(scene,camera);
    }else{
      for(let i=-10;i<=10;i++){
        stroke([[-1,.1*i,0],[1,.1*i,0]],'#ceddec',1);
        stroke([[.1*i,-1,0],[.1*i,1,0]],'#ceddec',1);
      }
      if(ref)skeleton(ref,true);
      skeleton(f);
    }
    if($('xray').checked)stroke([zero,...f.jointPos,f.ee.p],'#294a7e',2,[3,4]);
    if($('axes').checked){
      axes(new T.Matrix4(),.16);
      if(m==='frames'){
        if(live.active||$('flange').checked)axes(live.active?pose({p:f.ee.p,R:f.links[7].R}):ros(d.flange),.105,'法');
        if(live.active||$('hand').checked)axes(live.active?pose(f.ee):ros(d.hand),.18,'手');
      }else axes(pose(f.ee),.092);
      if(m!=='frames'){
        const j=live.active?live.joint:joint;
        const p=f.jointPos[j],axis=f.jointAxis[j];
        arrow(plus(p,axis,-.07),plus(p,axis,.145),purple,'J'+(j+1));
        dot(p,purple);
      }
    }
  }
  function draw(now){
    pending=false;
    if(replan?.active){replan.draw(now);$('space').dataset.ready='true';return;}
    if(live.active){
      const f=kin.frames(live.q);
      renderRobot(f,null);
      if(live.goal){
        const p=live.goal.p;
        stroke([f.ee.p,p],live.ok?orange:red,2,[4,3]);
        dot(p,live.ok?orange:red,9,false);
        if(!live.ok)label(p,'未收敛',red);
      }
      if(m==='jac'){
        const j=live.joint,J=kin.jacobian(live.q).J;
        const v=[J[j],J[j+7],J[j+14]];
        if(Math.hypot(...v)>1e-8)arrow(f.ee.p,plus(f.ee.p,v,.5),orange,'Δp');
      }
      dot(f.ee.p,blue,4.5);
      live.update(live.q,f.ee,null,m);
      $('space').dataset.ready='true';
      return;
    }
    if(playing){
      clock=Math.min(end(),clock+Math.max(0,now-last)*.001*Number($('rate').value));last=now;
      if(clock>=end())stop();else request();
    }
    const q=angles(), f=kin.frames(q), hand=f.ee.p, tr=current(), index=trackIndex();
    live.update(q,f.ee,moving?clock:null,m);
    let ref=tr?.q[0]||d.snapshots?.[0]||d.q||ready;
    if(m==='timing')ref=sample(tracks[1-index],clock);
    if(m==='action')ref=d.before;
    renderRobot(f,$('ghost').checked && (moving||canEdit||m==='cpp') && q.some((v,j)=>Math.abs(v-ref[j])>1e-5)?kin.frames(ref):null);
    opts.forEach((b,i)=>b.setAttribute('aria-pressed',choice===i));
    joints.forEach((b,i)=>{
      b.setAttribute('aria-pressed',joint===i);
      b.lastChild.textContent=q[i].toFixed(2);
    });
    const [low,high]=d.limits?.[joint]||[spec.lower[joint],spec.upper[joint]];
    if(canEdit){
      $('angle').min=Math.ceil(low*1000)/1000;$('angle').max=Math.floor(high*1000)/1000;$('angle').value=q[joint];
      $('tuneLabel').textContent='J'+(joint+1)+' · '+q[joint].toFixed(3)+' rad';
    }
    const color=m==='detour'?(choice?green:red):palette[index];
    const n=moving?Math.max(0,tr.t.findLastIndex(t=>t<=clock+1e-8)):0;
    const exact=moving&&Math.abs(tr.t[n]-clock)<1e-6;
    let metric='',warn=false,readout=hand;
    if(moving){
      $('scrub').max=end();$('scrub').value=clock;
      $('prev').disabled=clock<=0;$('next').disabled=clock>=end();
      $('time').textContent=demo?Math.round(clock/end()*100)+'%':clock.toFixed(2)+' / '+end().toFixed(2)+' s';
      $('eye').textContent=demo?'关节插值示意':(exact?'采样 ':'插值 · 已过 ')+(n+1)+' / '+tr.q.length;
      if(m==='action'&&choice!==1)$('eye').textContent='反馈快照';
      $('pathLabel').textContent=demo?'示意路径':'手爪轨迹';
      if(cam==='detail')$('pathLabel').textContent='起点网格 · 每格 '+(span*100).toPrecision(3)+' mm';
      $('pathLabel').style.color=color;
      if($('trail').checked){
        tracks.forEach((other,j)=>{if(j!==index)stroke(other.line,m==='detour'?(j?green:red):palette[j],1.8,[5,3]);});
        stroke(tr.line,'#ffffff88',cam==='detail'?4:6);stroke(tr.line,color,cam==='detail'?2.4:3.4);
        const step=Math.max(1,Math.floor(tr.line.length/14));
        tr.line.forEach((p,i)=>{if(i%step===0)dot(p,color,2.3);});
        dot(tr.line.at(-1),color,6,false);
        if(cam==='detail'){
          label(tr.line[0],'起点',blue,-34,14);
          label(tr.line.at(-1),'末点',color,-34,-10);
        }
      }
      metric=demo?'起点至终点 · 无规划请求':'轨迹时长 '+tr.t.at(-1).toFixed(3)+' s\n'+tr.q.length+' 个关节样本';
    }
    if(d.box&&$('box').checked){
      if(m==='payload'&&choice)drawBox(d.attached,pose(f.ee));
      else drawBox(d.box);
    }
    if(far){
      const last=tr?.line.at(-1)||hand;
      stroke([last,far],red,2,[6,4]);dot(far,red,7,false);label(far,'目标 '+far[2].toFixed(1)+' m',red);
    }
    const error=()=>distance(points[0],points[1]).toPrecision(3)+' mm';
    switch(m){
      case 'ease':metric='J1 速度 '+d.speed[n].toFixed(3)+' rad/s\n曲线样本 '+(n+1);break;
      case 'axes':metric=d.group+' · 7 个关节\n紫色箭头标出选中轴';break;
      case 'model':metric='URDF 范围 / rad\n'+low+' 至 '+high;break;
      case 'feedback':metric='panda_joint'+(joint+1)+'\n原消息下标 '+d.order.indexOf('panda_joint'+(joint+1));break;
      case 'frames':{
        const relative=d.relative;
        readout=xyz(choice?relative.position:d.hand.position);
        $('xyzlabel').textContent='手爪原点 · '+choices[choice]+' / mm';
        metric='法兰 → 手爪\n相对转角 '+(360/Math.PI*Math.acos(Math.min(1,Math.abs(relative.orientation.w)))).toFixed(2)+'°';
        break;
      }
      case 'shift':points.forEach(p=>dot(p,orange,6,false));metric='两次 FK 位置相距\n'+error();break;
      case 'ik':dot(points[0],orange,9,false);metric='目标与回代位置误差\n'+error()+'\n当前距目标 '+distance(hand,points[0]).toPrecision(3)+' mm';break;
      case 'far':metric='IK 错误码 '+d.code+'\n目标距手爪 '+mm(distance(hand,far))+' mm';warn=true;break;
      case 'goal':metric='J1 目标 '+d.goal[0].toFixed(3)+' rad\n剩余 '+(d.goal[0]-q[0]).toFixed(3)+' rad';break;
      case 'cart':case 'partial':
        points.forEach((p,i)=>{dot(p,orange,7,false);if(!far||!i)label(p,'P'+(i+1),orange,9,i?17:-9);});
        metric='完成比例 '+(100*d.fraction).toFixed(2)+'%\n返回末点距目标 '+mm(distance(tr.line.at(-1),points.at(-1)))+' mm';
        warn=d.fraction<.99999;break;
      case 'window':case 'bounded':{
        const [center,below,above]=d.bounds;
        const a=center-below,b=center+(m==='window'&&!choice?d.narrow:above);
        const v=t=>[.49*Math.cos(t),.49*Math.sin(t),.01];
        const margin=Math.min(q[0]-a,b-q[0]);warn=margin< -1e-8;
        if(cam!=='detail'){
          stroke([zero,...Array.from({length:41},(_,i)=>v(a+(b-a)*i/40)),zero],green,1.6,[],'#07977033');
          arrow(zero,v(q[0]),warn?red:blue,'J1');
        }
        metric='J1 ∈ ['+a.toFixed(2)+', '+b.toFixed(2)+'] rad\n'+(warn?'越界 ':'边界余量 ')+Math.abs(margin).toFixed(3)+' rad';break;
      }
      case 'collision':
        d.contacts.forEach(p=>dot(p,red,5));warn=!!d.contacts.length;
        metric=d.contacts.length+' 个接触点\n'+[...new Set(d.pairs.flat())].join(' · ');break;
      case 'payload':metric='物体参考系\n'+(choice?d.parent:'panda_link0');break;
      case 'compare':metric+='\n规划计算 '+(1000*d.cost[choice]).toFixed(2)+' ms';break;
      case 'only':metric+='\n仅回放计划';break;
      case 'action':metric=choices[choice]+' · J1 '+q[0].toFixed(4)+' rad\n反馈终点与计划末点相距 '+distance(kin.fk(d.after).p,tr.line.at(-1)).toFixed(3)+' mm';break;
      case 'timing':metric=tracks.map((a,i)=>choices[i]+' · '+a.t.at(-1).toFixed(3)+' s'+(clock>=a.t.at(-1)?' 已到达':'')).join('\n');break;
      case 'cpp':metric=choices[choice]+' · J1 '+q[0].toFixed(4)+' rad\n相对起点 '+(q[0]-d.snapshots[0][0]).toFixed(4)+' rad';break;
      case 'jac':{
        const v=d.jac.map(row=>row[joint]);
        if(Math.hypot(...v)>1e-8)arrow(hand,plus(hand,v,.5),orange,'Δp');
        metric='第 '+(joint+1)+' 列 · '+Math.hypot(...v).toFixed(4)+' m/rad\n正转 0.01 rad 的一阶位移 ×50';break;
      }
      case 'linear':{
        const [pred,actual]=points,p=mix(actual,pred,choice?1000:1);
        dot(actual,green,7,false);dot(p,orange,5);
        if(choice)arrow(actual,p,orange,'预测');
        metric='预测与 FK 末点误差\n'+error();break;
      }
      case 'cross':{
        const a=d.reference[n],b=choice?d.wrong:d.measured[n];
        dot(a,green,8,false);dot(b,choice?red:orange,4);stroke([a,b],red);
        metric='第 '+(n+1)+' 点 · '+(choice?'错序':'同序')+'\n位置差 '+distance(a,b).toPrecision(3)+' mm';warn=!!choice;break;
      }
      case 'blocked':{
        const probe=[0,middle(),tr.q.length-1];
        probe.forEach((i,j)=>dot(tr.line[i],d.probe[j]?green:red,6));
        const valid=exact?d.probe[probe.indexOf(n)]:undefined;
        metric='起点、中点、终点\n'+(valid==null?'当前帧没有检测结果':valid?'当前样本有效':'当前样本无效');warn=valid===false;break;
      }
      case 'detour':
        warn=!choice||!d.validity.every(Boolean);
        metric=choice?'有效样本 '+d.validity.filter(Boolean).length+' / '+d.validity.length+'\n'+['收臂','转向','恢复'][clock<=seams[0]?0:clock<=seams[1]?1:2]+' · 分段时间累加':'原路径经过障碍\n虚线为绕行方案';
        break;
    }
    if(cam==='detail'){
      dot(hand,color,10,false);
      if(m==='timing'&&$('ghost').checked)dot(kin.fk(ref).p,palette[1-index],7,false);
    }
    dot(hand,color,4.5);
    reads.forEach((v,i)=>v.nodeValue=mm(readout[i]*1000));
    $('metric').textContent=metric;$('metric').classList.toggle('warn',warn);
    $('metric').style.color=m==='detour'&&!warn?green:'';
    $('space').dataset.ready='true';
  }
  const live=interactive({
    kin,angles,request,sample:d.sample,
    onRoute:r=>replan?.receive(r),
    limits:d.limits||spec.lower.map((v,i)=>[v,spec.upper[i]]),
    enter(){
      replan?.close();
      stop();$('eye').textContent='自由构型';
      view('home');
    },
    exit(){
      $('eye').textContent='';
      view(m==='far'?'fit':'home');
    },
    curve(positions,times,speeds){
      if(m!=='ease'||times.at(-1)<=0)return;
      const fraction=clock/end();
      const changed=Math.abs(d.time.at(-1)-times.at(-1))>1e-9||Math.abs(d.j1.at(-1)-positions.at(-1))>1e-9;
      d.time=times;d.j1=positions;d.speed=speeds;
      tracks[0]=tracksFor(d).tracks[0];
      const box=new T.Box3().setFromPoints(tracks[0].line.map(vec));
      centre=box.getCenter(new T.Vector3()).toArray();
      span=Math.max(.012,box.getSize(new T.Vector3()).length());
      clock=(changed&&!playing&&fraction===0?1:fraction)*end();
      if(live.active)live.reset();
      if(cam==='detail')view('detail');
      request();
    }
  });
  if(lesson.planning){
    replan=replanning({
      kin,start:tracks[0]?.q[0]||d.q||ready,chapter:d.goal||tracks[0]?.q.at(-1),
      preview:!!d.sample,camera,controls,canvas:glass,project,request,
      send:s=>live.query(s),sample,renderRobot,stroke,dot,drawBox,
      enter(){live.reset();stop();view('home');},
      leave(){$('lessonTab').setAttribute('aria-pressed','true');view('home');}
    });
  }
  try {await setup();} catch {renderer=null;}
  $('load').hidden=true;
  if(!renderer)$('source').textContent+=' · 骨架';
  controls.addEventListener('change',request);
  function resize(){
    width=glass.clientWidth;height=glass.clientHeight;
    if(!width||!height)return;
    const ratio=Math.min(2,window.devicePixelRatio);
    glass.width=width*ratio;glass.height=height*ratio;
    ctx.scale(ratio,ratio);ctx.font='bold 11px system-ui';
    renderer?.setPixelRatio(ratio);renderer?.setSize(width,height,false);
    camera.aspect=width/height;camera.updateProjectionMatrix();
    request();
  }
  resize();
  new ResizeObserver(resize).observe($('space'));
  view(m==='far'?'fit':'home');
  if(d.sample&&replan&&new URLSearchParams(location.search).get('practice')==='plan')
    $('planTab').click();
}
main().catch(e=>{$('load').hidden=false;$('load').textContent='数据读取失败，请重新运行本节。';console.error(e);});
