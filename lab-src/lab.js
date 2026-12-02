import * as THREE from 'three';
import { RobotScene } from './upstream/robotScene.ts';
import { solveIK } from './upstream/solvers.ts';
import { centerline, edgeSamples, hitsBox, lerp, planPath, readTrajectory, sampleTrajectory, timePath } from './planning.js';

const models = { panda: 'Franka Panda', sr3: '珞石 xMate SR3-C' };
const modes = ['fk', 'ik', 'plan', 'trajectory'];
const $ = (id) => document.getElementById(id);
const axes = ['x', 'y', 'z'];
const colors = ['#2a705b', '#5e52a8', '#b74734', '#305d9f', '#9a580d', '#147579', '#a63c7b'];
const byMode = (items, field) => document.querySelectorAll(`[data-${items}]`).forEach((el) => {
  el.hidden = el.dataset[field] !== mode;
});

let mode = modes.find((item) => location.hash === '#' + item) ?? 'fk';
let robot;
let view;
let decoration;
let generation = 0;
let start;
let goal;
let box;
let target;
let points = [];
let trajectorySource = '';
let trajectoryTime = 0;
let playbackFrame = 0;
let referenceVisible = false;

function showMode() {
  mode = modes.find((item) => location.hash === '#' + item) ?? mode;
  byMode('panel', 'panel');
  byMode('note', 'note');
  for (const tab of document.querySelectorAll('[data-mode]')) {
    if (tab.dataset.mode === mode) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  if (view) {
    view.setGizmoEnabled(mode === 'ik');
    redrawLayers();
    if (mode === 'trajectory') requestAnimationFrame(drawChart);
  }
}
window.addEventListener('hashchange', showMode);

function goToMode(value) {
  location.hash = value;
  mode = value;
  showMode();
}

function status(id, message, tone = '') {
  $(id).textContent = message;
  $(id).dataset.tone = tone;
}

function makeDecorations() {
  const marker = (color, radius) => new THREE.Mesh(
    new THREE.SphereGeometry(radius, 16, 12), new THREE.MeshBasicMaterial({ color }),
  );
  const line = (material) => new THREE.Line(new THREE.BufferGeometry(), material);
  const startMarker = marker(0x4b9c60, 0.019);
  const goalMarker = marker(0x325ac8, 0.019);
  const obstacle = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({
    color: 0xe08127, opacity: 0.57, transparent: true, depthWrite: false, roughness: 0.5,
  }));
  obstacle.add(new THREE.LineSegments(new THREE.EdgesGeometry(obstacle.geometry), new THREE.LineBasicMaterial({
    color: 0x6a4023, transparent: true, opacity: 0.85,
  })));
  const path = line(new THREE.LineBasicMaterial({ color: 0x008b79, depthTest: false }));
  const reference = line(new THREE.LineDashedMaterial({
    color: 0xc74b52, dashSize: 0.028, gapSize: 0.018, depthTest: false,
  }));
  const skeleton = line(new THREE.LineBasicMaterial({ color: 0x6649ca, depthTest: false }));
  for (const edge of [path, reference, skeleton]) edge.renderOrder = 9;
  const group = new THREE.Group();
  group.add(startMarker, goalMarker, obstacle, path, reference, skeleton);
  view.scene.add(group);
  return { group, startMarker, goalMarker, obstacle, path, reference, skeleton };
}

function disposeDecorations() {
  decoration.group.traverse((item) => {
    item.geometry?.dispose();
    item.material?.dispose();
  });
}

function populateJoints() {
  $('joints').replaceChildren();
  const { kin } = view;
  for (let i = 0; i < kin.n; i++) {
    const wrapper = document.createElement('div');
    wrapper.className = 'joint';
    const label = document.createElement('label');
    label.htmlFor = `joint-${i}`;
    label.textContent = `J${i + 1} · ${kin.spec.joint_names[i]}`;
    const readout = document.createElement('output');
    readout.id = `joint-value-${i}`;
    readout.setAttribute("for", label.htmlFor);
    const slider = Object.assign(document.createElement('input'), {
      id: label.htmlFor, type: 'range', min: kin.lower[i], max: kin.upper[i], step: 'any',
    });
    slider.addEventListener('input', () => {
      stopPlayback();
      const q = view.q;
      q[i] = Number(slider.value);
      setJoints(q);
    });
    wrapper.append(label, readout, slider);
    $('joints').append(wrapper);
  }
  updateLegend();
}

function setLine(line, pointsArray) {
  line.geometry.dispose();
  line.geometry = new THREE.BufferGeometry().setFromPoints(
    pointsArray.map((point) => new THREE.Vector3(...point)),
  );
}

function refreshCollision() {
  const colliding = hitsBox(view.kin, view.q, box);
  decoration.obstacle.material.color.set(colliding ? 0xc43c46 : 0xe08127);
  status('collision', !box.enabled ? '无障碍物' : colliding ? '碰撞' : '通过', colliding ? 'error' : '');
  if (decoration.skeleton.visible) setLine(decoration.skeleton, centerline(view.kin, view.q));
  view.invalidate();
}

function setJoints(q) {
  view.setQ(q);
  q.forEach((angle, i) => {
    $(`joint-${i}`).value = angle;
    $(`joint-value-${i}`).textContent = `${angle.toFixed(3)} rad`;
  });
  const p = view.kin.fk(q).p;
  axes.forEach((axis, i) => { $(`tcp-${axis}`).textContent = p[i].toFixed(3); });
  refreshCollision();
}

function selectTarget(pose) {
  target = pose;
  view.setTarget(pose);
  axes.forEach((axis, i) => { $(`target-${axis}`).value = pose.p[i].toFixed(4); });
}

function examplePose() {
  const q = view.kin.home.slice();
  q[0] = Math.min(view.kin.upper[0], q[0] + 1.2);
  return q;
}

function scenario() {
  start = view.kin.home.slice();
  goal = examplePose();
  const { kin } = view;
  const center = kin.fk(lerp(start, goal, 0.5)).p;
  box = { enabled: false, center, size: 0.12 };
  $('box-enabled').checked = box.enabled;
  axes.forEach((axis, i) => { $(`box-${axis}`).value = center[i].toFixed(3); });
  $('box-size').value = box.size;
  clearTrajectory();
  selectTarget(kin.fk(goal));
  setJoints(start);
  redrawLayers();
  status('plan-result', '已设置相同起终点。先规划一次，再开启盒子对照。');
}

function syncBox() {
  const values = axes.map((axis) => $(`box-${axis}`).valueAsNumber);
  const size = $('box-size').valueAsNumber;
  if (values.some((value) => !Number.isFinite(value)) || !Number.isFinite(size) || size < 0.02 || size > 0.8) {
    status('plan-result', '请输入有效盒子坐标，边长为 0.02–0.80 m。', 'error');
    return;
  }
  box = { center: values, size, enabled: $('box-enabled').checked };
  clearTrajectory();
  redrawLayers();
  status('plan-result', '场景已更新。重新规划以检验当前起点和终点。');
}

function redrawLayers() {
  if (!decoration || !box) return;
  const planning = mode === 'plan';
  const playback = mode === 'trajectory';
  const { kin } = view;
  decoration.startMarker.position.set(...kin.fk(start).p);
  decoration.goalMarker.position.set(...kin.fk(goal).p);
  decoration.startMarker.visible = planning;
  decoration.goalMarker.visible = planning;
  decoration.obstacle.position.set(...box.center);
  decoration.obstacle.scale.setScalar(box.size);
  decoration.obstacle.visible = box.enabled;
  decoration.skeleton.visible = (planning || playback) && $('show-geometry').checked;
  decoration.reference.visible = planning && referenceVisible;
  decoration.path.visible = points.length > 0 && (planning || playback);
  refreshCollision();
}

async function switchRobot(id) {
  const currentGeneration = ++generation;
  stopPlayback();
  const url = new URL(location.href);
  if (id === 'panda') url.searchParams.delete('robot');
  else url.searchParams.set('robot', id);
  history.replaceState(null, '', url);
  $('robot').value = id;
  $('controls').disabled = true;
  $('camera').disabled = true;
  $('workspace').setAttribute('aria-busy', 'true');
  $('model-name').textContent = models[id];
  $('model-facts').textContent = id === 'panda' ? '7 自由度' : '6 自由度';
  $('load-state').hidden = false;
  $('load-state').textContent = `正在加载 ${models[id]} 的 3D 模型…`;
  if (view) {
    disposeDecorations();
    view.dispose();
    view = undefined;
    decoration = undefined;
  }
  try {
    const model = await RobotScene.create($('viewport'), {
      assetsUrl: new URL(`./models/${id}/`, location.href).href, gizmo: false, shadows: false,
      dark: document.documentElement.dataset.theme === 'dark',
    });
    if (currentGeneration !== generation) {
      model.dispose();
      return false;
    }
    view = model;
    view.setDark(document.documentElement.dataset.theme === 'dark');
    resetCamera();
    robot = id;
    decoration = makeDecorations();
    populateJoints();
    scenario();
    view.onTargetChange((pose) => {
      target = pose;
      axes.forEach((axis, i) => { $(`target-${axis}`).value = pose.p[i].toFixed(4); });
      status('ik-result', '目标已更新。点击求解验证是否可达。');
    });
    status('ik-result', '求解后显示位置误差、旋转误差与迭代数。');
    $('load-state').hidden = true;
    $('controls').disabled = false;
    $('camera').disabled = false;
    showMode();
    return true;
  } catch (error) {
    if (currentGeneration === generation) {
      $('load-state').textContent = '无法显示模型。请检查浏览器是否支持 WebGL 2 并启用图形加速，然后刷新。';
      console.error(error);
    }
    return false;
  } finally {
    if (currentGeneration === generation) $('workspace').setAttribute('aria-busy', 'false');
  }
}

function resetCamera() {
  view.resetCamera();
  view.camera.position.lerp(view.orbit.target, 0.17);
  view.orbit.update();
}

function applyIK() {
  stopPlayback();
  const position = axes.map((axis) => $(`target-${axis}`).valueAsNumber);
  if (position.some((value) => !Number.isFinite(value) || Math.abs(value) > 10)) {
    status('ik-result', '请输入 −10 到 10 m 之间的有限坐标。', 'error');
    return;
  }
  if (position.some((value, i) => Math.abs(value - target.p[i]) > 0.00006)) {
    selectTarget({ ...target, p: position });
  }
  const result = solveIK(view.kin, $('solver').value, target, view.q, {
    maxIters: 220, tolP: 0.0005, tolR: 0.001, record: false,
  });
  if (result.converged) setJoints(result.q);
  const outcome = result.converged ? '已收敛' : '未收敛 · 保留当前关节状态';
  status('ik-result', `${outcome}。位置误差 ${(result.pos * 1000).toFixed(2)} mm · 旋转误差 ${(result.rot * 180 / Math.PI).toFixed(2)}° · ${result.iters} 次迭代。`,
    result.converged ? 'success' : 'error');
}

function clearTrajectory() {
  stopPlayback();
  points = [];
  trajectoryTime = 0;
  referenceVisible = false;
  $('timeline').value = 0;
  $('timeline').max = 0;
  $('time-output').textContent = '0.00 / 0.00 s';
  for (const id of ['timeline', 'play', 'restart', 'download', 'plan-replay']) $(id).disabled = true;
  status('trajectory-source', '先载入录制，或去上一项生成路径。');
  if (decoration) {
    decoration.path.visible = false;
    decoration.reference.visible = false;
  }
  drawChart();
}

function plan() {
  clearTrajectory();
  const { kin } = view;
  const straight = edgeSamples(start, goal);
  const straightBlocked = box.enabled && straight.some((q) => hitsBox(kin, q, box));
  setLine(decoration.reference, straight.map((q) => kin.fk(q).p));
  decoration.reference.computeLineDistances();
  const result = planPath(kin, start, goal, box);
  if (!result.path) {
    referenceVisible = straightBlocked;
    redrawLayers();
    status('plan-result', result.reason + '。调整障碍物位置或起终点后再试。', 'error');
    return;
  }
  setTrajectory(timePath(result.path, 0.65), '浏览器 · ' + result.method);
  referenceVisible = straightBlocked;
  redrawLayers();
  status('plan-result', `${result.method} · ${result.path.length} 个关节航点 · ${result.expansions} 次树扩展 · ${points.at(-1).t.toFixed(2)} s。`, 'success');
}

function setTrajectory(next, source) {
  stopPlayback();
  points = next;
  trajectorySource = source;
  const { kin } = view;
  const preview = [];
  if (points.length < 1000) {
    for (let i = 1; i < points.length; i++) {
      for (const q of edgeSamples(points[i - 1].positions, points[i].positions)) preview.push(kin.fk(q).p);
    }
  } else {
    const first = points[0].t;
    const duration = points.at(-1).t - first;
    for (let i = 0; i < 1000; i++) preview.push(kin.fk(sampleTrajectory(points, first + duration * i / 999)).p);
  }
  setLine(decoration.path, preview);
  const last = points.at(-1).t;
  $('timeline').max = last;
  for (const id of ['timeline', 'play', 'restart', 'download', 'plan-replay']) $(id).disabled = false;
  status('trajectory-source', `${source} · ${points.length} 个点 · ${last.toFixed(2)} s`, 'success');
  seek(0);
  redrawLayers();
}

function seek(time) {
  trajectoryTime = time;
  $('timeline').value = time;
  $('time-output').textContent = `${time.toFixed(2)} / ${points.at(-1).t.toFixed(2)} s`;
  setJoints(sampleTrajectory(points, time));
  drawChart();
}

function stopPlayback() {
  cancelAnimationFrame(playbackFrame);
  playbackFrame = 0;
  $('play').textContent = '播放';
}

function play() {
  if (playbackFrame) {
    stopPlayback();
    return;
  }
  if (!points.length) return;
  const end = points.at(-1).t;
  if (trajectoryTime >= end) seek(0);
  let previous = performance.now();
  $('play').textContent = '暂停';
  function advance(now) {
    const rate = Number($('rate').value);
    seek(Math.min(end, trajectoryTime + (now - previous) / 1000 * rate));
    previous = now;
    if (trajectoryTime >= end) stopPlayback();
    else playbackFrame = requestAnimationFrame(advance);
  }
  playbackFrame = requestAnimationFrame(advance);
}

function chartColors() {
  return document.documentElement.dataset.theme === 'dark'
    ? ['#73d3ad', '#b5a3ff', '#ff9d87', '#86bdff', '#ffc57e', '#76d6db', '#ffa9d1']
    : colors;
}

function updateLegend() {
  $('joint-legend').replaceChildren(...view.kin.spec.joint_names.map((_, i) => {
    const item = document.createElement('span');
    const swatch = document.createElement('i');
    swatch.style.backgroundColor = chartColors()[i];
    item.append(swatch, 'J' + (i + 1));
    return item;
  }));
}

function drawChart() {
  if (mode !== 'trajectory' || !view) return;
  const canvas = $('joint-chart');
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const ratio = Math.min(devicePixelRatio || 1, 2);
  if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
    canvas.width = Math.floor(width * ratio);
    canvas.height = Math.floor(height * ratio);
  }
  const ctx = canvas.getContext('2d');
  const dark = document.documentElement.dataset.theme === 'dark';
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.font = '11px system-ui';
  ctx.textAlign = 'left';
  ctx.fillStyle = dark ? '#b9b9c2' : '#606069';
  if (!points.length) {
    ctx.fillText('载入轨迹后显示关节角曲线', 14, 25);
    return;
  }
  const left = 40;
  const right = width - 14;
  const top = 14;
  const bottom = height - 25;
  let low = Infinity;
  let high = -Infinity;
  const chartStep = Math.max(1, Math.floor(points.length / 800));
  const shown = points.filter((_, i) => i % chartStep === 0);
  if (shown.at(-1) !== points.at(-1)) shown.push(points.at(-1));
  for (const { positions } of shown) {
    low = Math.min(low, ...positions);
    high = Math.max(high, ...positions);
  }
  low = Math.floor((low - 0.05) * 2) / 2;
  high = Math.ceil((high + 0.05) * 2) / 2;
  const end = points.at(-1).t;
  const x = (time) => left + time / end * (right - left);
  const y = (angle) => bottom - (angle - low) / (high - low) * (bottom - top);
  ctx.strokeStyle = dark ? '#43434b' : '#e2e2e5';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const angle = low + (high - low) * i / 4;
    const py = y(angle);
    ctx.fillText(angle.toFixed(1), 5, py + 4);
    ctx.beginPath();
    ctx.moveTo(left, py);
    ctx.lineTo(right, py);
    ctx.stroke();
  }
  ctx.fillText('rad', 5, height - 6);
  ctx.fillText('0', left, height - 7);
  ctx.textAlign = 'right';
  ctx.fillText(end.toFixed(2) + ' s', right, height - 7);
  for (let joint = 0; joint < view.kin.n; joint++) {
    ctx.strokeStyle = chartColors()[joint];
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    shown.forEach((point, i) => {
      ctx[i === 0 ? 'moveTo' : 'lineTo'](x(point.t), y(point.positions[joint]));
    });
    ctx.stroke();
  }
  ctx.strokeStyle = dark ? '#dcdce2' : '#3c3c43';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x(trajectoryTime), top);
  ctx.lineTo(x(trajectoryTime), bottom);
  ctx.stroke();
}

function exportTrajectory() {
  const data = {
    robot, joint_names: view.kin.spec.joint_names, source: trajectorySource, points,
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${robot}-trajectory.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function disableBoxForReplay() {
  box.enabled = false;
  $('box-enabled').checked = false;
  referenceVisible = false;
}

async function loadRecording() {
  if (robot !== 'panda' && !await switchRobot('panda')) return;
  const activeGeneration = generation;
  try {
    const response = await fetch(new URL('./data/panda-moveit.json', location.href));
    if (!response.ok) throw new Error('无法读取 Panda Jazzy 录制文件。');
    const data = await response.json();
    if (activeGeneration !== generation) return;
    const recording = readTrajectory(data, robot, view.kin);
    disableBoxForReplay();
    setTrajectory(recording, data.source);
  } catch (error) {
    if (activeGeneration === generation) status('trajectory-source', error.message, 'error');
  }
}

$('robot').addEventListener('change', (event) => switchRobot(event.target.value));
$('camera').addEventListener('click', resetCamera);
$('home').addEventListener('click', () => { stopPlayback(); setJoints(view.kin.home); });
$('pose-demo').addEventListener('click', () => { stopPlayback(); setJoints(examplePose()); });
$('target-here').addEventListener('click', () => selectTarget(view.kin.fk(view.q)));
$('target-demo').addEventListener('click', () => {
  const demo = view.q;
  demo[0] += demo[0] + 0.18 <= view.kin.upper[0] ? 0.18 : -0.18;
  selectTarget(view.kin.fk(demo));
  status('ik-result', '已用另一组关节角生成可达目标。');
});
$('solve').addEventListener('click', applyIK);
for (const variant of ['translate', 'rotate']) {
  $(variant).addEventListener('click', () => {
    view.setGizmoMode(variant);
    for (const id of ['translate', 'rotate']) $(id).setAttribute('aria-pressed', id === variant);
  });
}
$('set-start').addEventListener('click', () => {
  start = view.q;
  clearTrajectory();
  redrawLayers();
  status('plan-result', '已记录当前关节角为起点。');
});
$('set-goal').addEventListener('click', () => {
  goal = view.q;
  clearTrajectory();
  redrawLayers();
  status('plan-result', '已记录当前关节角为终点。');
});
$('show-start').addEventListener('click', () => { stopPlayback(); setJoints(start); });
$('show-goal').addEventListener('click', () => { stopPlayback(); setJoints(goal); });
$('scenario').addEventListener('click', scenario);
for (const id of ['box-enabled', 'box-x', 'box-y', 'box-z', 'box-size']) $(id).addEventListener('change', syncBox);
$('show-geometry').addEventListener('change', redrawLayers);
$('plan').addEventListener('click', plan);
$('plan-replay').addEventListener('click', () => { goToMode('trajectory'); play(); });
$('play').addEventListener('click', play);
$('timeline').addEventListener('input', () => { stopPlayback(); seek(Number($('timeline').value)); });
$('restart').addEventListener('click', () => { stopPlayback(); seek(0); });
$('download').addEventListener('click', exportTrajectory);
$('recording').addEventListener('click', loadRecording);
$('import').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  const activeGeneration = generation;
  try {
    if (file.size > 8 * 1024 * 1024) throw new Error('文件超过 8 MB。');
    const data = JSON.parse(await file.text());
    if (generation !== activeGeneration) return;
    const imported = readTrajectory(data, robot, view.kin);
    disableBoxForReplay();
    setTrajectory(imported, '导入 · ' + file.name);
  } catch (error) {
    status('trajectory-source', error.message, 'error');
  }
});
window.addEventListener('guide-theme-change', ({ detail }) => {
  if (!view) return;
  view.setDark(detail === 'dark');
  updateLegend();
  drawChart();
});
new ResizeObserver(drawChart).observe($('joint-chart'));

showMode();
const initial = new URLSearchParams(location.search).get('robot');
switchRobot(Object.hasOwn(models, initial) ? initial : 'panda');

if (window.parent !== window && new URLSearchParams(location.search).get('embed') === '1') {
  document.body.classList.add('lab-embedded');
  const embedded = document.querySelector('.lab-shell');
  new ResizeObserver(() => {
    window.parent.postMessage({
      type: 'moveit-lab-height', height: embedded.getBoundingClientRect().height + 18,
    }, location.origin);
  }).observe(embedded);
}
