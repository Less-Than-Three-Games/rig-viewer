// The flytrap's necks and vines: drawn once, straight, and bent along a smooth line through the rig's joints.
// A port of Scripts/Rig/RigStems.cs; when that changes, change this to match and run the self-check (index.html?check&c=Flytrap).
// Left out: the cracks where a vine digs in.
import { add, sub, mul, dot, len, norm, qrot } from './rig.js?v=7a8c6b68e4';

const Steps = 24, PieceSteps = 24, Over = 0.03;
const { sin, cos, atan2, floor, max, min, abs, PI } = Math;
const clamp = (v, a, b) => min(b, max(a, v));
const deltaAngle = d => { d -= floor(d / (2 * PI)) * 2 * PI; return d > PI ? d - 2 * PI : d; };

/** A smooth line through the points, u 0..1. */
function along(p, u) {
  const n = p.length;
  let f = min(u * (n - 1), n - 1 - 1e-4);
  const k = floor(f);
  f -= k;
  const b = p[k], c = p[k + 1], a = k > 0 ? p[k - 1] : sub(mul(b, 2), c), d = k + 2 < n ? p[k + 2] : sub(mul(c, 2), b);
  return b.map((_, i) => 0.5 * (2 * b[i] + (c[i] - a[i]) * f + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * f * f + (3 * b[i] - a[i] - 3 * c[i] + d[i]) * f * f * f));
}

/** A height of the drawing, folded back and forth between low and high below the low one. */
function fold(at, low, high) {
  if (at >= low) return at;
  const span = high - low, r = (low - at) % (2 * span);
  return low + (r > span ? 2 * span - r : r);
}

/** Which way the line goes on screen at each point, the turns spread out so the drawing goes round like a hose. */
export function bearings(way, cam, laysOver) {
  const last = way.length - 1;
  let turn = [], before = 0;
  for (let i = 0; i <= last; i++) {
    const x = dot(way[i], cam.r), y = dot(way[i], cam.u);
    let a = x * x + y * y > 1e-7 ? atan2(y, x) : i ? before : PI / 2;
    if (i) {
      let by = deltaAngle(a - before);
      if (laysOver && abs(by) > PI / 2) by -= PI * Math.sign(by);          // where it doubles back on itself it is laid back over itself, not turned round
      a = before + by;
    }
    turn.push(before = a);
  }
  for (let pass = 0; pass < 4; pass++) turn = turn.map((t, i) => 0.25 * turn[max(0, i - 1)] + 0.5 * t + 0.25 * turn[min(last, i + 1)]);
  return turn;
}

/** Folds a vine that is not in use at its middle, like a raptor's arm: its elbow and its tip are moved while the tip is near its rest place. p: the line's points. */
function foldUp(p, fold, joints, size) {
  const up = i => i < 0 ? { pos: [0, 0, 0], q: [0, 0, 0, 1], grown: [size, size, size] } : { ...joints[i], grown: joints[i].scale.map(v => joints[i].lossy * v / joints[i].scale[0] * size) };
  const tip = up(fold.parent), elbow = up(fold.elbowParent), n = p.length;
  const own = qrot([-tip.q[0], -tip.q[1], -tip.q[2], tip.q[3]], sub(p[n - 1], tip.pos)).map((v, i) => v / tip.grown[i]);
  const t = clamp((len(sub(own, fold.rest)) - 0.3) / 0.45, 0, 1), folded = 1 - t * t * (3 - 2 * t);
  if (folded <= 0) return;
  const move = (at, by, j) => add(at, qrot(j.q, by.map((v, i) => v * folded * j.grown[i])));
  p[n - 2] = move(p[n - 2], fold.elbow, elbow);
  p[n - 1] = move(p[n - 1], fold.tip, tip);
}

/** Ends the line where it goes into the ground (up is -z), so that what is below is not drawn. False: it is all above. */
function cut(line, run, turn) {
  if (line[Steps][2] <= 0) return false;
  let k = Steps;
  while (k > 1 && line[k - 1][2] > 0) k--;
  const u = clamp((0 - line[k - 1][2]) / (line[k][2] - line[k - 1][2] || 1), 0, 1), mix = (a, b) => a + (b - a) * u;
  const end = [line[k - 1].map((a, i) => mix(a, line[k][i])), mix(run[k - 1], run[k]), mix(turn[k - 1], turn[k])];
  for (let i = k; i <= Steps; i++) [line[i], run[i], turn[i]] = end;
  return true;
}

/**
 * The stems as meshes, as drawTiles gives them (tiles.js), with edge: the left and right edge points from foot to tip.
 * joints: posed and turned to the heading. orders: each part's draw order. far: which stems stand on the far side, kept from frame to frame.
 * partFar: the same for each part: a neck is on the side its head is on, all of it.
 */
export function drawStems(data, pose, joints, cam, far, orders, partFar) {
  const size = data.scale, out = [], ul = Math.hypot(cam.u[0], cam.u[1]), away = [cam.u[0] / ul, cam.u[1] / ul, 0];
  const maw = data.extras.maw, shut = maw && pose.parts[maw.shells[0]][2] === 0;          // the big trap is shut over the necks
  data.extras.stems.forEach((s, index) => {
    if (shut && maw.necks.includes(s.part)) return;
    const part = data.parts.findIndex(p => p.name === s.part), drawing = data.parts[part], sprite = drawing.sprites[0], sp = data.sprites[sprite];
    const through = s.through.map(i => joints[i]), last = through[through.length - 1], p = through.map(j => j.pos);
    if (len(s.arrive) > 0) p.splice(p.length - 1, 0, add(last.pos, qrot(last.q, mul(s.arrive, last.lossy * size))));
    if (s.fold) foldUp(p, s.fold, joints, size);

    const line = [], run = [0];
    for (let i = 0; i <= Steps; i++) { line.push(along(p, i / Steps)); if (i) run.push(run[i - 1] + len(sub(line[i], line[i - 1]))); }
    const way = line.map((_, i) => sub(line[min(Steps, i + 1)], line[max(0, i - 1)])), turn = bearings(way, cam, s.laysOver);
    const whole = run[Steps], length = whole / max(1e-4, size), drawn = max(0.05, drawing.naturalLength), partly = s.fromTip && length < drawn;
    const left = -sp.px / sp.ppu, right = (sp.w - sp.px) / sp.ppu, lowest = -sp.py / sp.ppu, highest = (sp.h - sp.py) / sp.ppu;

    const dug = s.dives && cut(line, run, turn);
    const holds = s.holds ? data.parts.findIndex(q => q.name === s.holds) : -1, looks = qrot(last.q, [1, 0, 0]);
    const upper = holds < 0 ? 0 : orders[holds] + (dot(norm([looks[0], looks[1], 0]), away) > 0.3 ? 2 : -1);
    const across = a => sub(mul(cam.r, sin(a)), mul(cam.u, cos(a)));
    // on a rig that hides by depth a stem stands where it really is, nearer the camera by its place in the pile; the end at a head is clearly behind it, or in front of one that faces away
    const nudge = (order, atHead) => mul(cam.f, data.depth ? -(order * 0.001 + (!atHead || holds < 0 ? 0 : order > orders[holds] ? 0.12 : -0.08) * size) : 0);
    const push = (edge, v, from, to, order, first) => {
      const mesh = [];
      for (let i = from; i < to; i++)
        for (const k of [0, 2, 3, 0, 3, 1]) { const n = i * 2 + k; mesh.push(...edge[n], k & 1, v[n >> 1], 1, 1, 1); }
      return { mesh: new Float32Array(mesh), count: mesh.length / 8, part, stem: index, sprite, order, pos: [0, 0, 0], alpha: 1, edge: first, flat: s.laysOver };
    };

    if (s.repeat) {
      // from the tip down, one whole drawing after another, the last one cut off at the foot
      if (holds >= 0) far[index] = partFar[holds];
      const split = s.split && holds >= 0;
      let first = null;
      for (const half of split ? [0, 1] : [0]) {
        const begin = split && half === 0 ? length * 0.5 : 0, end = split && half === 1 ? length * 0.5 : length;      // (this half, measured from the tip)
        const order = split && half === 0 ? (far[index] ? s.far : s.near) : holds >= 0 ? upper : s.near, edge = [], near = nudge(order, !split || half === 1);
        first ??= edge;
        for (let from = 0; from < length - 1e-3; from += drawn) {
          const to = min(end, from + drawn), start = max(begin, from), piece = [], v = [];
          if (to <= start) continue;
          for (let j = 0; j <= PieceSteps; j++) {
            const d = start + (to - start) * j / PieceSteps, on = clamp((length - d) * size, 0, whole);
            let i = 1;
            while (i < Steps && run[i] < on) i++;
            const u = clamp((on - run[i - 1]) / (run[i] - run[i - 1] || 1), 0, 1), mix = (a, b) => a + (b - a) * u;
            const c = add(near, line[i - 1].map((a, k) => mix(a, line[i][k]))), side = across(mix(turn[i - 1], turn[i]));
            piece.push(add(c, mul(side, left * size * s.width)), add(c, mul(side, right * size * s.width)));
            v.push(1 - (sp.py + clamp(drawn - (d - from), lowest, highest) * sp.ppu) / sp.h);
          }
          edge.push(...piece);
          out.push(push(piece, v, 0, PieceSteps, order, first));
        }
      }
      return;
    }

    const [low, high] = s.stalk || [0, 0], folds = s.fromTip && high > low && length > drawn;      // longer than its drawing: the foot end goes on with the stalk, down and up again
    const edge = [], v = [];
    for (let i = 0; i <= Steps; i++) {
      const side = across(turn[i]), t = run[i] / max(1e-5, whole);
      let at = partly ? drawn - length * (1 - t) : drawn * t, c = line[i];
      if (folds) at = fold(drawn - length * (1 - t), low, high);
      if (i === 0 && !partly) { c = sub(c, mul(norm(way[i]), Over * size)); if (!folds) at -= Over; }
      if (i === Steps && !dug) { c = add(c, mul(norm(way[i]), Over * size)); at += Over; }
      edge.push(add(c, mul(side, left * size * s.width)), add(c, mul(side, right * size * s.width)));
      v.push(1 - (sp.py + clamp(at, lowest, highest) * sp.ppu) / sp.h);
    }

    const depth = dot(sub(through[0].pos, s.sortBy >= 0 ? joints[s.sortBy].pos : [0, 0, 0]), away);
    if (holds >= 0) far[index] = partFar[holds];
    else if (abs(depth) > 0.025 * size) far[index] = depth > 0;
    const base = far[index] ? s.far : s.near;
    const halves = holds < 0 ? [[0, Steps, base]] : [[0, Steps / 2, base], [Steps / 2, Steps, upper]];
    const placed = halves.map(([, , order], h) => { const n = nudge(order, h === 1); return edge.map(e => add(e, n)); });
    halves.forEach(([from, to, order], h) => out.push(push(placed[h], v, from, to, order, placed[0])));
  });
  return out;
}
