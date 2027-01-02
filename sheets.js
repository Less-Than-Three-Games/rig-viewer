// The flower robots: petals, leaves and a face drawn once, flat, and bent in 3D; and the evolution's long body laid along a line.
// A port of Scripts/Rig/RigSheets.cs, RigPetals.cs (Sola), RigWyrm.cs and RigWyrmLook.cs (her evolution); when one changes, change
// this to match and run the self-check (index.html?check&c=Sola, &c=SolaEvo).
import { add, sub, mul, dot, cross, len, norm, qrot } from './rig.js?v=eac5f14ab9';
import { bearings } from './stems.js?v=eac5f14ab9';

const { sin, cos, atan2, min, max, abs, PI } = Math, TAU = 2 * PI, RAD = PI / 180;
const Rows = 12, Columns = 6, Half = 0.004, Over = 0.03; const Margin = 60 / 288;
const clamp = (v, a, b) => min(b, max(a, v)), lerp = (a, b, t) => a + (b - a) * t, mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
const ease = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const sum = (...v) => v.reduce(add), flatTo = (v, n) => norm(sub(v, mul(n, dot(v, n))));
function slerp(a, b, t) {
  a = norm(a); b = norm(b);
  const c = clamp(dot(a, b), -1, 1), angle = Math.acos(c) * clamp(t, 0, 1), side = sub(b, mul(a, c));
  return len(side) < 1e-6 ? a : add(mul(a, cos(angle)), mul(norm(side), sin(angle)));
}

// ---------------------------------------------------------------- the wyrm's line (RigWyrm.cs); in its own space: x forward, y left, z up

export const Length = 5.194, Radius = (Length + 0.16) / TAU, Steps = 48;
const Shut = 1.25, Back = 0.44, Lower = 0.35, Mid = [0.72 - Back, -Radius, 1.80 - Lower], Centre = [0, 0, 1.62], Reared = 1.95, Fine = 241, Up = [0, 0, 1];
const even = through => {
  const Many = 3000, line = [], run = [0], n = through.length;
  for (let i = 0; i <= Many; i++) {
    let f = min(i / Many * (n - 1), n - 1 - 1e-4);
    const k = Math.floor(f); f -= k;
    const b = through[k], c = through[k + 1], a = k > 0 ? through[k - 1] : sub(mul(b, 2), c), d = k + 2 < n ? through[k + 2] : sub(mul(c, 2), b);
    line.push(b.map((_, x) => 0.5 * (2 * b[x] + (c[x] - a[x]) * f + (2 * a[x] - 5 * b[x] + 4 * c[x] - d[x]) * f * f + (3 * b[x] - a[x] - 3 * c[x] + d[x]) * f * f * f)));
    if (i) run.push(run[i - 1] + len(sub(line[i], line[i - 1])));
  }
  const out = [];
  for (let j = 0, i = 1; j < Fine; j++) { const s = Length * j / (Fine - 1); while (i < Many && run[i] < s) i++; out.push(mix(line[i - 1], line[i], (s - run[i - 1]) / max(1e-6, run[i] - run[i - 1]))); }
  return out;
};
const on = (line, s) => { const f = clamp(s / Length, 0, 1) * (Fine - 1), i = min(Fine - 2, Math.floor(f)); return mix(line[i], line[i + 1], f - i); };
let rest, stand;
function lines() {
  rest ??= even([[0.72, 0, 1.80], [0.46, 0, 1.74], [0.28, -0.16, 1.40], [-0.02, -0.20, 1.06], [-0.34, 0.04, 1.02], [-0.64, 0.26, 1.28], [-0.94, 0.12, 1.52], [-1.20, -0.20, 1.34], [-1.48, -0.24, 1.02], [-1.78, -0.02, 1.04],
    [-2.06, 0.24, 1.26], [-2.36, 0.16, 1.46], [-2.60, -0.08, 1.34], [-2.82, -0.14, 1.20]]);
  stand ??= even([[0.36, 0, 1.98], [0.13, 0, 1.99], [-0.08, -0.01, 1.80], [-0.17, -0.01, 1.46], [-0.17, 0, 1.10], [-0.10, 0.02, 0.74], [-0.03, 0.06, 0.42], [-0.10, 0.06, 0.18], [-0.27, -0.05, 0.11], [-0.38, -0.25, 0.10], [-0.38, -0.48, 0.10],
    [-0.25, -0.69, 0.10], [-0.02, -0.80, 0.10], [0.24, -0.79, 0.10], [0.49, -0.66, 0.10], [0.68, -0.43, 0.10], [0.77, -0.14, 0.10], [0.77, 0.17, 0.11], [0.67, 0.46, 0.14], [0.48, 0.70, 0.20], [0.25, 0.85, 0.29]]);
}
const stood = (s, phase) => {          // it bobs, and a slow wave runs out along the free end of its tail
  const q = on(stand, s), h = clamp((q[2] - 0.12) / 1.9, 0, 1), tail = ease((s - 3.3) / 1.9);
  return add(q, [-0.05 * h * sin(phase - 0.6) + 0.20 * tail * sin(phase - 2.6), -0.03 * h * sin(phase - 1.2) - 0.26 * tail * sin(phase - 1.6), 0.07 * h * sin(phase) + tail * (0.10 + 0.15 * sin(phase - 2))]);
};

/**
 * Its two jabs and the whip, pose by pose (RigWyrm.Lashes). A pose: when (seconds), where the neck is, and ten directions, each as degrees to its left and up:
 * the way it looks, its crown, and the way the body runs toward the tail at the places of LashAt (shares of its length).
 */
const LashAt = [0.03, 0.14, 0.27, 0.40, 0.53, 0.66, 0.80, 0.95], Lashes = [
  [0.1, 0.1, 0, 1.8, 0, 0, -110, 90, 180, -30, -150, -80, 50, -70, -130, -30, -50, 0, 10, 10, 70, 0, 120, 0],
  [0.2, 0.1, 0, 1.9, 10, 0, 160, 90, -170, -20, -160, -60, 110, -70, -150, -80, -60, 0, -20, 10, 50, 0, 100, 0],
  [0.28, 0.1, 0, 2, 10, 10, 150, 80, -160, -10, -150, -30, -180, -40, 150, -50, 60, -50, -20, -20, -40, 0, 0, 0],
  [0.35, -0.1, -0.1, 2.1, 20, 10, 150, 70, -160, 10, -150, -10, -160, -10, 180, 10, 130, -10, 80, -40, -10, -50, -20, -30],
  [0.42, -0.3, -0.3, 2.1, 30, 20, 180, 70, -150, 20, -160, 10, -170, 0, 160, -10, 140, 0, 40, -20, -30, -30, -20, -30],
  [0.48, -0.4, -0.6, 2.2, 20, 10, 180, 80, -160, 20, -180, 20, 170, -20, 160, -40, 150, 30, 60, 50, 0, -20, 0, -30],
  [0.53, -0.4, -0.7, 2.2, 10, -10, 10, 80, -160, 30, 180, 30, 160, -10, 130, -10, 30, 30, 10, -20, 0, -30, -10, -30],
  [0.58, -0.5, -0.7, 2.2, 10, -10, 0, 80, -170, 30, 180, 30, 150, 0, 40, -30, 10, -30, 10, -20, 0, -20, -10, -20],
  [0.65, -0.5, -0.7, 2.2, 10, -20, 0, 70, -170, 30, 180, 30, 140, 0, 30, -30, 0, -30, 0, -30, 0, -40, 10, -40],
  [0.72, -0.5, -0.7, 2.2, 10, -20, 0, 70, -170, 30, 180, 30, 140, 0, 30, -30, 10, -30, 10, -20, 0, -20, -10, -20],
  [0.8, -0.4, -0.7, 2.2, 10, -10, 10, 80, -160, 30, 180, 30, 160, -10, 130, -10, 30, 30, 10, -20, 0, -30, -10, -30],
  [0.86, -0.4, -0.6, 2.2, 20, 10, 180, 80, -160, 20, -180, 20, 170, -20, 160, -40, 150, 30, 60, 50, 0, -20, 0, -30],
  [0.91, -0.4, -0.7, 2.2, 10, -10, 10, 80, -160, 30, 180, 30, 160, -10, 130, -10, 30, 30, 10, -20, 0, -30, -10, -30],
  [0.96, -0.5, -0.7, 2.2, 10, -10, 0, 80, -170, 30, 180, 30, 150, 0, 40, -30, 10, -30, 10, -20, 0, -20, -10, -20],
  [1.03, -0.5, -0.7, 2.2, 10, -20, 0, 70, -170, 30, 180, 30, 140, 0, 30, -30, 0, -30, 0, -30, 0, -40, 10, -40],
  [1.1, -0.5, -0.7, 2.2, 10, -20, 0, 70, -170, 30, 180, 30, 140, 0, 30, -30, 10, -30, 10, -20, 0, -20, -10, -20],
  [1.18, -0.5, -0.8, 2, 10, -40, 10, 50, -170, 40, 180, 30, 170, 10, 140, 0, 30, -20, 10, -30, 0, -30, 0, -30],
  [1.25, -0.6, -0.8, 1.2, 30, -60, 20, 30, -170, 60, -180, 50, -180, 30, 180, 30, 150, 30, 100, 0, 10, -30, 0, -40],
  [1.33, -0.1, -0.9, 0.4, 30, -20, 80, 60, -180, 40, -180, 50, 180, 50, 180, 40, -170, 40, 170, 40, 90, 20, 30, -30],
  [1.41, 0.5, -0.1, 0.6, 70, 10, 170, 40, -140, 0, -150, 10, -160, 30, -150, 40, -160, 50, -170, 40, 140, 40, 80, 30],
  [1.48, -0.4, 0.8, 1.1, 140, 20, -130, 20, -70, -20, -80, -10, -90, -10, -130, 20, -160, 40, 180, 40, 160, 40, 140, 40],
  [1.55, -1.8, 0.7, 1.5, -150, 20, -60, 10, 0, -20, -10, -20, -30, -20, -60, -10, -110, 10, -150, 20, -180, 30, 160, 30],
  [1.62, -2.3, 0.2, 1.9, -90, 10, 0, 0, 70, -20, 50, -20, 30, -20, 0, -20, -30, -20, -30, -10, -40, -10, -40, -10],
  [1.68, -2, -0.1, 1.9, -60, 0, 30, 10, 100, -10, 90, -10, 70, -10, 30, -20, 10, -20, -10, -20, -20, -30, -30, -10],
  [1.74, -1.6, -0.2, 1.7, -30, 0, 60, 40, 130, 0, 120, 0, 110, 0, 110, -10, 90, -20, 70, -30, 20, -40, 0, -30],
  [1.79, -1.3, -0.2, 1.5, -10, -10, 60, 60, 150, 10, 140, 10, 160, 10, 170, 0, 140, -10, 100, -20, 50, -10, 30, 0],
  [1.84, -1.1, -0.2, 1.5, 0, 0, 40, 80, 160, 0, 150, 10, 130, 10, 170, -10, -140, -20, -130, -20, 130, 10, 60, 20],
  [1.9, -0.8, -0.1, 1.7, 0, 0, -100, 90, 170, -10, 160, -10, 160, 0, 140, -10, -130, -30, -80, -20, -100, -10, -170, 10],
  [1.98, -0.5, 0, 1.9, 0, 10, -150, 80, -180, -40, 170, -40, -180, -30, -160, -40, -80, -30, -30, -20, -80, 0, -140, 20],
  [2.06, -0.3, 0, 1.9, 0, 0, -70, 80, -180, -50, -180, -60, -160, -50, -110, -40, -80, -20, -50, -10, -30, 0, -20, 10],
  [2.14, 0, 0, 1.9, 0, -10, -40, 80, 180, -40, -160, -70, -130, -70, -100, -30, -60, -10, -30, 0, 0, 10, 40, 20],
  [2.23, 0.1, 0, 1.8, 0, 0, -50, 90, 180, -40, -140, -80, -40, -80, -130, -30, -50, -10, 0, 10, 50, 20, 90, 10]];
const turns = Lashes.map(r => [...Array(10)].map((_, k) => { const b = r[4 + 2 * k] * RAD, t = r[5 + 2 * k] * RAD; return [cos(b) * cos(t), sin(b) * cos(t), sin(t)]; }));
/** A smooth way through values at uneven steps (Catmull-Rom). at(i): where step i is; v(i): its value. */
function through(x, count, at, v) {
  let i = 0;
  while (i < count - 2 && at(i + 1) <= x) i++;
  const h = at(i + 1) - at(i), u = clamp((x - at(i)) / h, 0, 1), a = v(i), b = v(i + 1), way = k => mul(sub(v(k + 1), v(k)), 1 / (at(k + 1) - at(k)));
  const m = way(i), m0 = i ? mul(add(mul(way(i - 1), h), mul(m, at(i) - at(i - 1))), 1 / (at(i + 1) - at(i - 1))) : m, m1 = i + 2 < count ? mul(add(mul(m, at(i + 2) - at(i + 1)), mul(way(i + 1), h)), 1 / (at(i + 2) - at(i))) : m;
  const u2 = u * u, u3 = u2 * u;
  return sum(mul(a, 2 * u3 - 3 * u2 + 1), mul(m0, (u3 - 2 * u2 + u) * h), mul(b, 3 * u2 - 2 * u3), mul(m1, (u3 - u2) * h));
}
const lashed = (t, v) => through(t, Lashes.length, i => Lashes[i][0], v);

const Tail = 2.2, near = a => a - TAU * Math.round(a / TAU);          // Tail: this much of it, from the bud, comes out of the coil to wave

/** Its sway goes on by itself (RigWyrm's _phase). */
export function advanceWyrm(data, pose, state, dt) {
  const coil = pose.joints[data.extras.wyrm.coil];
  state.phase = (state.phase + dt * TAU * lerp(0.9, 0.5, ease(coil[0]))) % (20 * PI);
}

/**
 * The line of its body for this pose and heading, kept in state.wyrm; the head and the tail's end are put at its ends.
 * joints: posed and turned to the heading, changed here. turn: the heading as a quaternion.
 */
export function layWyrm(data, pose, joints, turn, cam, state) {
  lines();
  const x = data.extras.wyrm, size = data.scale, ctl = pose.joints[x.coil], trail = pose.joints[x.trail], headAt = joints[x.head];
  const back = [-turn[0], -turn[1], -turn[2], turn[3]], flip = v => [v[0], v[1], -v[2]];
  const own = v => flip(qrot(back, v)), way = v => qrot(turn, flip(v)), world = p => mul(way(p), size);
  const m = ease(ctl[0]), u = max(0, ctl[1]), fall = ease(-ctl[2]), away = trail[0] * 100 * RAD, tip = clamp(trail[1], 0, 1), go = u * TAU * Radius, phase = state.phase;

  const up = own(cam.u), toward = own(mul(cam.f, -1)), k = ease(u), yaw = atan2(-up[1], -up[0]) * k, c = mix(Mid, Centre, k);
  let X = [cos(yaw), sin(yaw), 0], Z = Up;
  if (tip > 0) { Z = slerp(Z, toward, tip); X = flatTo(mix(X, mul(up, -1), tip), Z); }
  const Y = cross(Z, X), put = v => sum(c, mul(X, v[0]), mul(Y, v[1]), mul(Z, v[2]));

  let fore = own(qrot(headAt.q, [1, 0, 0])), crown = own(qrot(headAt.q, [0, 0, -1])), at = flip(pose.joints[x.head].slice(0, 3));
  const hold = ease(u / 0.25);
  if (hold > 0) {
    const a = go / Radius, outward = [sin(a), cos(a), 0], ahead = [cos(a), -sin(a), 0];
    const where = put(sum(mul(outward, Radius), mul(ahead, 0.16 * (1 - tip)), mul(Up, 0.02 + 0.17 * tip)));
    const looks = sub(put(norm(add(mul(ahead, 1 - tip), mul(Up, tip)))), c), top = flatTo(sub(put(sub(mul(Up, 1 - tip), mul(outward, tip))), c), looks);
    at = mix(at, where, hold); fore = slerp(fore, looks, hold); crown = slerp(crown, top, hold);
  }
  // the jabs and the whip: how much of it, and when in it (kept apart, so that changing over from another clip never runs through them)
  const lash = x.lash >= 0 ? pose.joints[x.lash] : [0, 0, 0], when = lash[0] > 1e-4 ? lash[1] / lash[0] : 0, lashes = lash[0] > 1e-4 ? clamp(lash[0], 0, 1) * ease((when - 0.08) / 0.16) * (1 - ease((when - 2.08) / 0.25)) * m : 0;
  let runs = null;
  if (lashes > 0) {
    const looks = norm(lashed(when, i => turns[i][0])), top = flatTo(lashed(when, i => turns[i][1]), looks), neck = add(lashed(when, i => Lashes[i].slice(1, 4)), [0.22, 0, 0.22]);
    at = mix(at, sum(neck, mul(looks, 0.16), mul(top, 0.02)), lashes); fore = slerp(fore, looks, lashes); crown = slerp(crown, top, lashes);
    runs = LashAt.map((_, k) => norm(lashed(when, i => turns[i][k + 2])));
  }
  crown = flatTo(crown, fore);
  const left = cross(crown, fore);

  const piece = Length / Steps, a = [], b = [], p = [];
  for (let i = 0; i <= Steps; i++) {
    const s = i * piece, d = go - s, q = TAU * 2 * s / Length - phase;
    if (d <= 0) { const e = 0.085 * min(1, s / 0.8); a.push(put(add(sub(sub(on(rest, -d), [Back, 0, Lower]), Mid), [0, -e * sin(q), e * cos(q)]))); }
    else { const t = d / Radius, w = 0.028 * min(1, d / 0.6) * min(1, s / 0.5), q5 = TAU * 5 * s / Length - phase; a.push(put(add(mul([sin(t), cos(t), 0], Radius + w * sin(q5)), [0, 0, w * cos(q5)]))); }
    b.push(stood(s, phase));
  }
  p.push(sub(sub(at, mul(fore, 0.16)), mul(crown, 0.02)));
  const trails = away * (1 - ease(u / 0.3));
  for (let i = 0; i < Steps; i++) {
    let da = sub(a[i + 1], a[i]), db = sub(b[i + 1], b[i]);
    const s = (i + 0.5) * piece;
    if (trails) { const t = trails * ease(s / 0.9); da = [da[0] * cos(t) - da[1] * sin(t), da[0] * sin(t) + da[1] * cos(t), da[2]]; }
    const lies = fall * (1 - ease((s - Reared + 0.4) / 0.8));
    if (lies > 0) db = slerp(db, [-0.95, 0.30 * cos(2.6 * s), 0], lies);
    let to = m <= 0 ? norm(da) : m >= 1 ? norm(db) : slerp(da, db, m);
    if (runs) to = slerp(to, through(s / Length, LashAt.length, k => LashAt[k], k => runs[k]), lashes);
    p.push(add(p[i], mul(to, piece)));
  }
  if (m > 0) {
    const foot = Math.round(Reared / piece), off = mul(sub(b[foot], p[foot]), m * (1 - lashes));
    for (let i = 1; i <= Steps; i++) p[i] = add(p[i], mul(off, ease(i / foot)));
  }
  // its tail comes out of the coil and waves: it turns level from the coil's way round to where it points, and climbs to the bud's height
  const wave = x.wave >= 0 ? pose.joints[x.wave] : [0, 0, 0], loose = ease(wave[0]) * m;
  if (loose > 0) {
    for (let i = 1; i <= Steps; i++) p[i][0] += 0.4 * loose * ease(i / Math.round(Reared / piece));          // the coil slides forward with it
    const from = Math.round((Length - Tail) / piece), aim = wave[1] * 100 * RAD, climb = (-wave[2] - p[from][2]) / (Tail - 0.3), was = p.map(v => [...v]);
    for (let i = from, round = 0; i < Steps; i++) {
      const old = norm(sub(was[i + 1], was[i])), t = ease((i - from + 0.5) * piece / 0.6), now = atan2(old[1], old[0]);
      round = i === from ? now : round + near(now - round);          // (always uncoils the same way round)
      const to = lerp(round, aim, t);
      p[i + 1] = add(p[i], mul(slerp(old, [cos(to), sin(to), climb * t], loose), piece));
    }
  }
  for (let i = 1; i <= Steps; i++) p[i][2] = max(p[i][2], lerp(0.14, 0.06, i / Steps));

  const point = share => { const f = clamp(share, 0, 1) * Steps, i = min(Steps - 1, Math.floor(f)); return mix(p[i], p[i + 1], f - i); };
  const along = share => norm(sub(point(share + 0.02), point(share - 0.02)));
  Object.assign(state, { line: p, standing: m, round: u, middle: c, face: Z, point, along, world, way });
  state.head = { at: world(at), fore: way(fore), left: way(left), up: way(crown) };
  // the head's joint: its axes are fore, left and down
  const h = joints[x.hips];
  joints[x.hips] = { ...h, pos: state.head.at, q: quaternion(state.head.fore, state.head.left, mul(state.head.up, -1)) };
  joints[x.tip] = { ...joints[x.tip], pos: world(add(p[Steps], mul(along(1), 0.05))) };
}

/** The turn whose x, y and z axes are these. */
function quaternion(x, y, z) {
  const t = x[0] + y[1] + z[2];
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; return [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]; }
  if (x[0] > y[1] && x[0] > z[2]) { const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2; return [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; }
  if (y[1] > z[2]) { const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2; return [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; }
  const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2; return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s];
}

// ---------------------------------------------------------------- sheets (RigSheets.cs)

// The round head, in the drawing's pixels from its joint: [along, radius, along, radius] of each wall, [along, radius, radius] of what faces straight ahead, and straight back (with how far round it takes its picture from).
const HeadWalls = [[-96, 25, -70, 44], [-69, 56, -60, 56], [-60, 54, -36, 55], [-36, 64, 5, 73], [5, 73, 31, 64], [31, 53, 37, 53]];
const HeadFront = [[31, 53, 64], [37, 0, 53]], HeadBack = [[-36, 54, 64, 0.12], [-69, 44, 56, 0.12], [-96, 0, 25, 1]], BackAt = 150 * Math.PI / 180;          // BackAt: the angle the drawing from behind was made at

/** A point of a curled sheet, and the way it faces there. */
function pointOf(s, across, up) {
  const b = (abs(s.bend) < 0.05 ? 0.05 : s.bend) * RAD, a = b * up / s.length, e = clamp(across / s.width, -1, 1), n = sub(mul(s.face, cos(a)), mul(s.grow, sin(a)));
  return [add(s.root, mul(sum(mul(s.face, (1 - cos(a)) * s.length / b), mul(s.grow, sin(a) * s.length / b), mul(s.right, across), mul(n, s.cup * s.width * e * e)), s.size)), n];
}

/** Everything a flower robot adds to its parts; quads: the parts drawn so far, its head and its face among them, changed here. */
export function drawSheets(data, pose, joints, cam, state, quads, orders, drawnNow) {
  const size = data.scale, of = n => data.parts.findIndex(p => p.name === n), pod = of('Pod'), face = of('Face'), head = quads.find(q => q.part === pod && !q.mesh), hips = joints[data.parts[pod].joint];
  const shownFace = quads.findIndex(q => q.part === face && !q.mesh), faceQuad = shownFace < 0 ? null : quads.splice(shownFace, 1)[0];
  if (!head) return [];
  const at = hips.pos, fore = qrot(hips.q, [1, 0, 0]), left = qrot(hips.q, [0, 1, 0]), up = qrot(hips.q, [0, 0, -1]), out = [];

  const mesh = (part, sprite, verts, rows, columns, order) => {
    const m = new Float32Array(rows * columns * 48);
    let n = 0;
    for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
      const a = j * (columns + 1) + i, b = a + columns + 1;
      for (const k of [a, b, b + 1, a, b + 1, a + 1]) { m.set(verts[k], n); m.fill(1, n + 5, n + 8); n += 8; }
    }
    out.push({ mesh: m, count: n / 8, part, sprite, order, pos: at, alpha: 1, flat: true });
  };
  const sheet = (part, sprite, place, middle) => {          // place(x, y): x and y in units from the drawing's pivot
    const sp = data.sprites[sprite], verts = [];
    for (let j = 0; j <= Rows; j++) for (let i = 0; i <= Columns; i++) verts.push([...place((sp.w * i / Columns - sp.px) / sp.ppu, (sp.h * j / Rows - sp.py) / sp.ppu), i / Columns, 1 - j / Rows]);
    const o = Math.round(dot(sub(at, middle), cam.f) / size * 40);
    mesh(part, sprite, verts, Rows, Columns, orders[pod] + (o === 0 ? 1 : clamp(o, -45, 45)));
  };
  const lay = (name, s, side, scale = 1) => {
    const part = of(name), mirror = side < 0 ? -1 : 1;
    sheet(part, drawnNow(part), (x, y) => { const [p, n] = pointOf(s, x * scale * mirror, y * scale); return add(p, mul(n, side * Half * size)); }, pointOf(s, 0, s.length / 2)[0]);
  };
  const strip = (name, line, wide, order) => {
    const part = of(name), sprite = drawnNow(part), sp = data.sprites[sprite], n = line.length - 1, run = [0], verts = [];
    for (let i = 1; i <= n; i++) run.push(run[i - 1] + len(sub(line[i], line[i - 1])));
    const turn = bearings(line.map((_, i) => sub(line[min(n, i + 1)], line[max(0, i - 1)])), cam, true), whole = max(1e-5, run[n]), drawn = max(0.05, data.parts[part].naturalLength);
    const l = -sp.px / sp.ppu * size * wide, r = (sp.w - sp.px) / sp.ppu * size * wide;
    // On the inside of a bend there is only room as far as the middle it turns round: drawn wider, the edge would run back over itself.
    const half = max(0.02 * size, r - Margin * size * wide), room = [1, -1].map(hand => {
      let a = turn.map((_, i) => { const p = max(0, i - 1), q = min(n, i + 1), d = sub(line[q], line[p]), by = (turn[q] - turn[p]) * hand, go = dot(d, cam.r) * cos(turn[i]) + dot(d, cam.u) * sin(turn[i]); return by * go > 1e-6 ? abs(go / by) : 9; });
      a = a.map(v => min(1, v / half)); for (let k = 0; k < 2; k++) a = a.map((v, i) => 0.25 * a[max(0, i - 1)] + 0.5 * v + 0.25 * a[min(n, i + 1)]);
      return a;
    });
    for (let i = 0; i <= n; i++) {
      const side = sub(mul(cam.r, sin(turn[i])), mul(cam.u, cos(turn[i])));
      let c = line[i], a = drawn * run[i] / whole;
      if (i === 0) { c = sub(c, mul(norm(sub(line[1], line[0])), Over * size)); a -= Over; } else if (i === n) { c = add(c, mul(norm(sub(line[n], line[n - 1])), Over * size)); a += Over; }
      const v = 1 - (sp.py + clamp(a, -sp.py / sp.ppu, (sp.h - sp.py) / sp.ppu) * sp.ppu) / sp.h;
      const mid = -l / (r - l);
      verts.push([...add(c, mul(side, l * room[0][i])), 0, v], [...c, mid, v], [...add(c, mul(side, r * room[1][i])), 1, v]);
    }
    mesh(part, sprite, verts, n, 2, orders[pod] + order);
  };

  // ---- the head: a round solid that turns (its side, front and back are drawn once each), and the face on its screen
  if (orders[pod] > -1e9) {
    const c = mul(cam.f, -1), C = clamp(dot(fore, c), -1, 1), S = Math.sqrt(max(0, 1 - C * C)), px = size / 288, pics = drawnNow(pod, true);
    const near = S > 0.02 ? norm(sub(c, mul(fore, C))) : flatTo(cam.u, fore);          // round the head from the side nearest the camera
    let over = cross(fore, near);
    const lit = dot(over, cam.u) * 0.86 - dot(over, cam.r) * 0.5;          // the side drawing's top stays on the side the light comes from
    if (state.pod !== 1 && state.pod !== -2) state.pod = lit < 0 ? -2 : 1;
    if (lit * state.pod < -0.1) state.pod = state.pod === 1 ? -2 : 1;
    if (state.pod < 0) over = mul(over, -1);
    const uv = (sprite, x, y) => { const sp = data.sprites[sprite]; return [(sp.px + x / 288 * sp.ppu) / sp.w, 1 - (sp.py + y / 288 * sp.ppu) / sp.h]; };
    const spot = (along, r, phi) => add(at, mul(sum(mul(fore, along), mul(near, r * cos(phi)), mul(over, r * sin(phi))), px));
    const hull = (sprite, rows, columns, put) => { const v = []; for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) v.push(put(j / rows, i / columns * 2 - 1)); mesh(pod, sprite, v, rows, columns, orders[pod]); };
    for (const [a0, r0, a1, r1] of HeadWalls) {
      const k = S < 1e-3 ? Math.sign((r1 - r0) * C) * 2 : (r1 - r0) / (a1 - a0) * C / S;
      if (k >= 1) continue;          // it faces away all round
      const reach = Math.acos(max(-1, k)), inside = 1 - 0.1 * clamp((reach / PI - 0.72) / 0.2, 0, 1);          // seen all round it has no edge: then the drawn one is left out
      hull(pics[3], 1, 24, (j, i) => { const a = a0 + (a1 - a0) * j, r = r0 + (r1 - r0) * j, e = abs(i) > 0.99 && inside === 1 ? 2 : 0; return [...add(spot(a, r, i * reach), mul(over, e * Math.sign(i) * px)), ...uv(pics[3], a, (r * inside + e) * sin(i * PI / 2))]; });
    }
    if (C > 0) for (const [a, r0, r1] of HeadFront) hull(pics[0], 1, 32, (j, i) => { const r = r0 + (r1 - r0) * j, p = i * PI; return [...add(at, mul(sum(mul(fore, a), mul(left, r * sin(p)), mul(up, r * cos(p))), px)), ...uv(pics[0], r * sin(p), r * cos(p))]; });
    else for (const [a, r0, r1, turn] of HeadBack) hull(pics[5], 1, 32, (j, i) => { const r = r0 + (r1 - r0) * j, p = i * PI; return [...spot(a, r, p), ...uv(pics[5], r * sin(p * turn), a * sin(BackAt) - r * cos(p * turn) * cos(BackAt))]; });
    quads.splice(quads.indexOf(head), 1);
    if (faceQuad && C > 0.1045) {
      const middle = sub(add(at, mul(fore, data.extras.sheets.faceOut * size)), mul(cam.f, 0.02 * size));
      sheet(face, faceQuad.sprite, (x, y) => add(middle, mul(add(mul(left, x), mul(up, y)), size)), middle);
      out[out.length - 1].alpha = faceQuad.alpha;
    }
  }
  const around = (deg, lean) => { const a = deg * RAD, e = lean * RAD, away = add(mul(up, cos(a)), mul(left, sin(a))); return { away, grow: add(mul(away, cos(e)), mul(fore, sin(e))), face: sub(mul(fore, cos(e)), mul(away, sin(e))), right: sub(mul(left, cos(a)), mul(up, sin(a))), size }; };
  const both = (s, scale) => { lay('Petal', s, 1, scale); lay('PetalBack', s, -1, scale); };

  if (data.extras.petals) petals(); else wyrm();
  return out;

  function petals() {
    const x = data.extras.petals;
    state.tips = [];
    for (let i = 0; i < 4; i++) {
      const c = pose.joints[x.controls[i]], s = { ...around(45 + 90 * i, c[0] * 100), length: 0.72, width: 0.235, bend: c[1] * 100, cup: 0.35 };
      s.root = add(at, mul(sub(mul(s.away, x.rootOut), mul(fore, x.rootBack)), size));
      state.tips[i] = pointOf(s, 0, s.length)[0];
      both(s, 1);
    }
    for (let i = 0; i < 4; i++) { const s = around(90 * i, -30); lay('Leaf', { ...s, root: add(at, mul(sub(mul(s.away, x.rootOut), mul(fore, 0.08)), size)), length: 0.34, width: 0.095, bend: 16, cup: 0.25 }, 0); }
    const bodyLeft = qrot(state.turn, [0, 1, 0]), bodyFore = qrot(state.turn, [1, 0, 0]);
    for (const [n, big] of [[2, 1], [4, 0.75]]) {
      const j = i => joints[x.tail[i]].pos, along = norm(sub(j(n + 1), j(n - 1))), out1 = flatTo(add(bodyLeft, mul(bodyFore, abs(dot(along, bodyLeft)))), along);
      for (const s of [-1, 1]) { const grow = norm(add(mul(out1, 0.9 * s), mul(along, 0.8))), f = cross(out1, along); lay('Leaf', { root: add(j(n), mul(out1, 0.03 * s * size)), grow, face: f, right: cross(grow, f), length: 0.32 * big, width: 0.095 * big, bend: 24, cup: 0.25, size }, 0, big); }
    }
  }

  function wyrm() {
    const w = state, n = w.face;
    for (let i = 0; i < 6; i++) { const s = around(30 + 60 * i, -38); both({ ...s, root: add(at, mul(sub(mul(s.away, 0.18), mul(fore, 0.06)), size)), length: 0.50, width: 0.175, bend: 24, cup: 0.25 }, 0.50 / 0.72); }
    const shut = ease((w.round - 0.6) / 0.4), m = w.standing;
    [0.16, 0.28, 0.40, 0.52, 0.64, 0.76, 0.88].forEach((share, j) => {
      const q = w.point(share), d = w.along(share), o = flatTo(sub(q, w.middle), n), e = ease((w.round - share * 0.45) / 0.55), long = (0.46 - 0.030 * j) * (1 + (0.45 + 0.07 * j) * shut);
      const inside = add(mul(mix([0.3, 0, 1], [1, 0, 0.35], clamp(m * min(1, abs(d[2]) * 1.3), 0, 1)), 1 - e), mul(n, e));
      let across = cross(Up, mul(d, -1));
      across = dot(across, across) < 0.02 ? [0, 1, 0] : slerp(across, [0, across[1] < 0 ? -1 : 1, 0], m * abs(d[2]));
      for (const s of [-1, 1]) {
        let g = add(mul(across, s), [0, 0, 0.36]);
        g = norm(add(sub(g, mul(d, dot(g, d))), mul(d, 0.35)));
        const r = norm(add(o, mul(d, 0.46 * s)));
        g = norm(sum(mul(g, (1 - e) * (1 - e)), mul(d, 2.2 * e * (1 - e)), mul(r, e * e)));
        const gw = w.way(g), fw = w.way(flatTo(inside, g));
        both({ root: w.world(add(q, mul(n, 0.05 * s * e))), grow: gw, face: fw, right: cross(gw, fw), length: long, width: long * 0.31, bend: 20 - 12 * e, cup: 0.25, size }, long / 0.72);
      }
    });
    const end = w.way(w.along(1)), e0 = cross(end, cam.f), e1 = norm(dot(e0, e0) < 1e-4 ? cross(end, cam.u) : e0), e2 = cross(end, e1), last = w.world(w.line[Steps]);
    for (let i = 0; i < 4; i++) {
      const a = (45 + 90 * i) * RAD, away = add(mul(e1, cos(a)), mul(e2, sin(a))), c = cos(24 * RAD), s = sin(24 * RAD), grow = add(mul(end, c), mul(away, s)), f = sub(mul(end, s), mul(away, c));
      lay('PetalBack', { root: add(last, mul(away, 0.05 * size)), grow, face: f, right: cross(grow, f), length: 0.30, width: 0.10, bend: 40, cup: 0.25, size }, 0, 0.30 / 0.72);
    }
    strip('Body', w.line.map(w.world), 1, -30);
    for (const [through, wide] of [[[[-0.08, 0.13, 0.14], [-0.176, 0.20, 0.344], [-0.32, 0.24, 0.48]], 1], [[[0.02, 0.17, -0.12], [0.12, 0.42, -0.16], [-0.10, 0.67, -0.34]], 0.58]])
      for (const side of [1, -1]) {
        const [a, b, c] = through.map(v => add(at, mul(sum(mul(fore, v[0]), mul(left, v[1] * side), mul(up, v[2])), size))), mid = sub(mul(b, 2), mul(add(a, c), 0.5)), line = [];
        for (let i = 0; i <= 8; i++) { const t = i / 8; line.push(sum(mul(a, (1 - t) * (1 - t)), mul(mid, 2 * t * (1 - t)), mul(c, t * t))); }
        strip('Horn', line, wide, 8);
      }
  }
}
