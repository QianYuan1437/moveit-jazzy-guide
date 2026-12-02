import { mulberry32 } from './upstream/kinematics.ts';

export const linkRadius = 0.045;
export const lerp = (a, b, f) => a.map((value, i) => value + (b[i] - value) * f);
const distance = (a, b) => Math.hypot(...a.map((value, i) => value - b[i]));

export function centerline(kin, q) {
  const frames = kin.frames(q);
  return [...frames.links.map((link) => link.p), frames.ee.p];
}

function segmentHitsBox(a, b, box) {
  let entry = 0;
  let exit = 1;
  for (let i = 0; i < 3; i++) {
    const margin = box.size / 2 + linkRadius;
    const low = box.center[i] - margin;
    const high = box.center[i] + margin;
    const delta = b[i] - a[i];
    if (Math.abs(delta) < 1e-9) {
      if (a[i] < low || a[i] > high) return false;
      continue;
    }
    const first = (low - a[i]) / delta;
    const last = (high - a[i]) / delta;
    entry = Math.max(entry, Math.min(first, last));
    exit = Math.min(exit, Math.max(first, last));
    if (entry > exit) return false;
  }
  return true;
}

export function hitsBox(kin, q, box) {
  if (!box.enabled) return false;
  const points = centerline(kin, q);
  return points.slice(1).some((point, i) => segmentHitsBox(points[i], point, box));
}

export function edgeSamples(a, b) {
  const steps = Math.max(1, Math.ceil(distance(a, b) / 0.045));
  return Array.from({ length: steps + 1 }, (_, i) => lerp(a, b, i / steps));
}

function edgeValid(kin, a, b, box) {
  return !box.enabled || edgeSamples(a, b).every((q) => !hitsBox(kin, q, box));
}

function extend(tree, target, kin, box) {
  let index = 0;
  let closest = Infinity;
  for (let i = 0; i < tree.length; i++) {
    const d = distance(tree[i].q, target);
    if (d < closest) {
      closest = d;
      index = i;
    }
  }
  if (closest < 1e-9) return { index, reached: true };
  const fraction = Math.min(1, 0.32 / closest);
  const next = lerp(tree[index].q, target, fraction);
  if (!edgeValid(kin, tree[index].q, next, box)) return null;
  tree.push({ q: next, parent: index });
  return { index: tree.length - 1, reached: fraction === 1 };
}

function branch(tree, index) {
  const path = [];
  while (index >= 0) {
    const node = tree[index];
    path.push(node.q);
    index = node.parent;
  }
  return path.reverse();
}

function simplify(path, kin, box) {
  const output = [path[0]];
  let index = 0;
  while (index < path.length - 1) {
    let next = path.length - 1;
    while (next > index + 1 && !edgeValid(kin, path[index], path[next], box)) next--;
    output.push(path[next]);
    index = next;
  }
  return output;
}

export function planPath(kin, start, goal, box) {
  if (hitsBox(kin, start, box)) return { reason: '起点与障碍物相交' };
  if (hitsBox(kin, goal, box)) return { reason: '终点与障碍物相交' };
  if (edgeValid(kin, start, goal, box)) {
    return { path: [start, goal], method: '关节直连', expansions: 0 };
  }

  let first = [{ q: start, parent: -1 }];
  let second = [{ q: goal, parent: -1 }];
  let reversed = false;
  const random = mulberry32(42);
  for (let i = 0; i < 650; i++) {
    const sample = i % 5 === 0 ? second[0].q : kin.sampleQ(random);
    const node = extend(first, sample, kin, box);
    if (node) {
      const waypoint = first[node.index].q;
      for (let step = 0; step < 65; step++) {
        const join = extend(second, waypoint, kin, box);
        if (!join) break;
        if (join.reached) {
          const joined = branch(first, node.index).concat(branch(second, join.index).reverse().slice(1));
          if (reversed) joined.reverse();
          return {
            path: simplify(joined, kin, box),
            method: '双向 RRT-Connect',
            expansions: first.length + second.length - 2,
          };
        }
      }
    }
    [first, second] = [second, first];
    reversed = !reversed;
  }
  return { reason: '采样预算内未找到避障路径' };
}

export function timePath(path, speed) {
  const points = [{ t: 0, positions: path[0] }];
  for (let i = 1; i < path.length; i++) {
    const maxDelta = Math.max(...path[i].map((value, j) => Math.abs(value - path[i - 1][j])));
    const t = points.at(-1).t + Math.max(0.1, maxDelta / speed);
    points.push({ t, positions: path[i] });
  }
  return points;
}

export function sampleTrajectory(points, time) {
  if (time <= points[0].t) return points[0].positions;
  if (time >= points.at(-1).t) return points.at(-1).positions;
  let low = 1;
  let high = points.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (points[middle].t < time) low = middle + 1;
    else high = middle;
  }
  const a = points[low - 1];
  const b = points[low];
  return lerp(a.positions, b.positions, (time - a.t) / (b.t - a.t));
}

export function readTrajectory(data, robot, kin) {
  if (data === null || typeof data !== 'object') throw new Error('需要一个包含轨迹字段的 JSON 对象。');
  if (data.robot && data.robot !== robot) throw new Error('轨迹与当前机械臂型号不匹配。');
  const raw = data.trajectory?.joint_trajectory ?? data.joint_trajectory ?? data;
  if (!Array.isArray(raw.joint_names) || !Array.isArray(raw.points) || raw.points.length < 2 ||
      raw.points.length > 20000) {
    throw new Error('需要包含 joint_names 和 2–20,000 个 points 的 JointTrajectory。');
  }
  const names = raw.joint_names.map((name) => typeof name === 'string'
    ? name.replace(robot === 'panda' ? /^panda_/ : /^(xmate_)?sr3_/i, '') : '');
  const indices = kin.spec.joint_names.map((name) => names.indexOf(name));
  if (new Set(names).size !== names.length || indices.includes(-1)) {
    throw new Error('关节名称重复或缺失，请检查当前型号和 joint_names。');
  }
  let previous = -1;
  return raw.points.map((point) => {
    const stamp = point?.time_from_start;
    const time = point?.t ?? (stamp ? stamp.sec + stamp.nanosec / 1e9 : NaN);
    const positions = indices.map((index) => point?.positions?.[index]);
    if (!Number.isFinite(time) || time < 0 || time <= previous ||
        positions.some((q, i) => !Number.isFinite(q) || q < kin.lower[i] - 1e-4 || q > kin.upper[i] + 1e-4)) {
      throw new Error('轨迹包含无效时间、缺失关节位置或超出模型限位的值。');
    }
    previous = time;
    return { t: time, positions };
  });
}
