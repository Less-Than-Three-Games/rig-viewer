// Fixelate's wings, dress and cuffs: 184 separate squares cut from one picture of five. A port of Scripts/Rig/RigTiles.cs;
// when that changes, change this to match and run the self-check (index.html?check&c=Fixelate).
// Left out: the thrown panel (the squares stay on her) and the jolt of a blow.
import { add, sub, mul, dot, cross, len, norm, qrot } from './rig.js?v=848bfeddaf';

const Size = 1.2, Lift = 0.12, Thick = 0.028, Turn = Math.PI * 2;
const RowCount = [7, 9, 11, 13, 13, 13];
const RowRadius = [0.130, 0.200, 0.270, 0.335, 0.390, 0.430], RowHigh = [0.830, 0.725, 0.610, 0.490, 0.380, 0.285],
  RowTile = [0.135, 0.140, 0.145, 0.140, 0.115, 0.080], FloorRadius = [0.17, 0.31, 0.45, 0.59, 0.72, 0.83];
const RowWay = [1, -1, 1, -1, 1, -2];
const RowColour = [0, 1, 2, 2, 3, 3], RowAccent = [1, 2, 4, 3, 2, 4], WingColour = [0, 1, 2, 2, 3];
const WingRows = [[1, 2, 3, 4, 5, 4, 3, 2, 1], [1, 2, 3, 4, 3, 2, 1]];
const WingAngle = [48, -24], WingTile = [0.128, 0.108], CuffRadius = [0.042, 0.055, 0.068], CuffAt = [0.20, 0.48, 0.76], CuffTile = [0.056, 0.062, 0.068];
const Gown = 66;
const Back = 0, CuffL0 = 1, CuffL1 = 2, CuffR0 = 3, CuffR1 = 4, Middle = 5, Front = 6;

const { sin, cos, PI, hypot, max, min, abs } = Math;
const clamp = (v, a, b) => min(b, max(a, v)), clamp01 = v => clamp(v, 0, 1);
const repeat = (t, l) => t - Math.floor(t / l) * l;
// single precision where Unity's own sums turn out to have it: the last digits decide where a square goes
const F = Math.fround, H1 = F(12.9898), H2 = F(25.9796), H3 = F(38.9694), H4 = F(4.1), H5 = F(437.585453);
const Hash = (a, b, c = 0) => { const s = sin(F(a * H1 + b * H2 + c * H3 + H4)) * H5; return s - Math.floor(s); };
const Ease = x => { x = clamp01(x); return x * x * (3 - 2 * x); };
const Own = (k, h) => Ease((k * 0.85 - h * 0.40) / 0.45);
const Place = m => [-m[1] * Size, m[0] * Size, -(m[2] + Lift) * Size];          // the design's space -> the skeleton's
const Way = m => [-m[1], m[0], -m[2]];
const mix = (a, b, t) => add(a, mul(sub(b, a), t));

const Loose = (w, i, j) => { const n = WingRows[w].length; return i >= n - 2 || (i === n - 3 && abs(j - (WingRows[w][i] - 1) / 2) > 0.6); };

// the shield's places, nearest its middle first, and which wing square goes to each
const shield = [], shieldOf = {};
for (const [z, m] of [[2.5, 2], [1.5, 4], [0.5, 4], [-0.5, 4], [-1.5, 4], [-2.5, 2]]) for (let i = 0; i < m; i++) shield.push([i - (m - 1) / 2, z]);
shield.sort((a, b) => (a[0] * a[0] + a[1] * a[1]) - (b[0] * b[0] + b[1] * b[1]) || a[0] - b[0] || a[1] - b[1]);
{
  const outer = [];
  let k = 0;
  for (let side = 0; side < 2; side++) for (let w = 0; w < 2; w++) WingRows[w].forEach((n, i) => {
    for (let j = 0; j < n; j++, k++) if (w === 0 && i >= 5) outer.push([Loose(w, i, j) ? 1 : 0, i, k]);
  });
  outer.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  outer.slice(0, 20).forEach((o, i) => { shieldOf[o[2]] = i; });
}

// ---------------------------------------------------------------- turning a square from one way to another

function quat(r, u) {                                                              // Quaternion.LookRotation(cross(r, u), u)
  const f = norm(cross(r, u)); u = norm(u); r = cross(u, f);
  const [a, d, g] = r, [b, e, h] = u, [c, k, i] = f, tr = a + e + i;
  let q, s;
  if (tr > 0) { s = Math.sqrt(tr + 1) * 2; q = [(h - k) / s, (c - g) / s, (d - b) / s, s / 4]; }
  else if (a > e && a > i) { s = Math.sqrt(1 + a - e - i) * 2; q = [s / 4, (b + d) / s, (c + g) / s, (h - k) / s]; }
  else if (e > i) { s = Math.sqrt(1 + e - a - i) * 2; q = [(b + d) / s, s / 4, (k + h) / s, (c - g) / s]; }
  else { s = Math.sqrt(1 + i - a - e) * 2; q = [(c + g) / s, (k + h) / s, s / 4, (d - b) / s]; }
  return q;
}

function slerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) { b = b.map(v => -v); d = -d; }
  let x = 1 - t, y = t;
  if (d < 0.9995) { const o = Math.acos(d), s = sin(o); x = sin(x * o) / s; y = sin(y * o) / s; }
  const q = a.map((v, i) => v * x + b[i] * y), l = hypot(...q);
  return q.map(v => v / l);
}

function Fly(t, g, to, right, up, lift) {
  if (g <= 0) return;
  t.at = mix(t.at, to, g);
  if (lift) t.at = add(t.at, mul(lift, sin(PI * g)));
  if (dot(cross(t.right, t.up), cross(right, up)) < 0) right = mul(right, -1);     // a square is the same on both sides: the short way round
  const q = slerp(quat(t.right, t.up), quat(right, up), g);
  t.right = qrot(q, [1, 0, 0]); t.up = qrot(q, [0, 1, 0]);
}

function Scatter(t, burst, round, k) {
  const h = Hash(k, 5), far = (1.45 + 0.45 * Hash(k, 6)) * Size, e = Way([cos(round), sin(round), 0]), o = cross(e, [0, 0, 1]);
  const to = mul(e, far);
  to[2] = -(0.45 + 0.55 * Hash(k, 7)) * Size;
  Fly(t, Own(burst, h * 0.5), to, o, sub([0, 0, -1], mul(e, 0.2)));
}

// ---------------------------------------------------------------- time

export const tileState = () => ({ time: 0, orbit: 0, drift: [0, 0], lag: 0, lastYaw: null });

function controls(data, pose) {
  const at = n => { const i = data.joints.indexOf(n); return i < 0 ? [0, 0, 0] : pose.joints[i]; };
  const c = at('TileCtl'), p = at('TilePose');
  return { shield: clamp01(c[0]), floor: clamp01(c[1]), burst: clamp01(-c[2]), flare: max(0, p[0]), fold: clamp01(p[1]) };
}

export function advanceTiles(data, pose, s, dt, yaw) {
  const c = controls(data, pose), pace = pose.state === 'Death' ? 0 : pose.state === 'Stunned' ? 0.35 : 1;
  s.time = repeat(s.time + dt * pace / 4, 1000);
  s.orbit = repeat(s.orbit + dt * pace * (1 + 1.5 * c.flare + 1.2 * c.burst) / max(0.5, data.extras.tiles.orbitSeconds), 1000);
  const k = 1 - Math.exp(-dt / 0.12), v = pose.move || [0, 0];
  s.drift = s.drift.map((d, i) => d + (v[i] / data.scale - d) * k);
  const turned = s.lastYaw === null ? 0 : repeat(yaw - s.lastYaw + 180, 360) - 180;
  s.lag = clamp(s.lag - turned, -70, 70) * Math.exp(-dt / 0.16);
  s.lastYaw = yaw;
}

// ---------------------------------------------------------------- where every square is (the skeleton's space, before the heading)

export function placeTiles(data, pose, s) {
  const { shield: gather, floor, burst, flare, fold } = controls(data, pose), set = data.extras.tiles, stunned = pose.state === 'Stunned';
  const joint = n => pose.joints[data.joints.indexOf(n)];
  const from = (j, rest) => {
    const pos = j.slice(0, 3), q = j.slice(3, 7), k = j[10];
    return { point: p => add(pos, qrot(q, mul(sub(p, rest), k))), way: v => qrot(q, mul(v, k)) };
  };
  const out = [], t = Turn * s.time, drift = s.drift;

  // the dress
  let body = from(joint('Hips'), set.hips), k = 0;
  let back = [-drift[1] * set.trail, drift[0] * set.trail, 0];
  const bl = len(back);
  if (bl > set.trailMost) back = mul(back, set.trailMost / bl);
  const backLen = len(back);
  for (let j = 0; j < 6; j++) {
    const w = j / 5, n = RowCount[j], far = w ** 1.4;
    const sway = add([0.050 * w * sin(t - 0.6 * j), 0.035 * w * cos(t - 0.6 * j), 0], mul(back, far));
    for (let i = 0; i < n; i++, k++) {
      const round = Turn * (i + 0.5 * (j % 2)) / n - PI / 2 + Turn * RowWay[j] * s.orbit, a = round + s.lag * PI / 180 * far;
      const wave = sin(2 * t - 0.95 * j + 2 * a), flick = sin(3 * t + 3 * a + 1.7 * j);
      let r = RowRadius[j] * (1 + 0.10 * w * wave + 0.45 * w * flare), z = RowHigh[j] + 0.022 * w * flick + 0.16 * w * w * flare + 0.25 * far * backLen, loose = 0;
      if (j >= 4) { loose = max(0, sin(t + (j === 5 ? 3 : 2) * a + j) - 0.35) * (j === 5 ? 0.16 : 0.07); r += loose * 0.8; z -= loose * 0.5; }
      const e = [cos(a), sin(a), 0], o = [-e[1], e[0], 0];
      const up = norm(sub([0, 0, 1], mul(e, 0.55 + (0.12 + 0.45 * w) * wave + 3 * loose + 0.8 * w * flare)));
      const tw = 0.10 * w * flick + 2.5 * loose * flick, c = cos(tw), sn = sin(tw);
      const tile = {
        size: RowTile[j] * Size, colour: (i * 5 + 2 * j) % n < 3 ? RowAccent[j] : RowColour[j],
        at: body.point(Place(add(add(mul(e, r), sway), [0, 0, z]))),
        right: body.way(Way(add(mul(o, c), mul(up, sn)))), up: body.way(Way(sub(mul(up, c), mul(o, sn)))), layer: Middle, depth: 0,
      };
      out.push(tile);
      if (floor > 0) {
        const g = Own(floor, 0.75 * w + 0.25 * Hash(k, 9)), e0 = [cos(round), sin(round), 0], on = mul(Way(e0), FloorRadius[j] * Size);
        on[2] = -0.03 - 0.02 * (1 + sin(2 * t - 1.2 * j));
        Fly(tile, g, on, Way([-e0[1], e0[0], 0]), Way([-e0[0], -e0[1], 0.1]));
        if (g > 0.5) tile.depth = -9;
      }
      if (burst > 0 && j >= 2) Scatter(tile, burst, round, k);
    }
  }

  // the wings
  body = from(joint('Chest'), set.chest);
  const forward = clamp(drift[0] * 0.045, -0.15, 0.40);
  for (let side = 0; side < 2; side++) {
    const sg = side === 0 ? 1 : -1, aside = clamp(sg * drift[1] * 0.03, -0.15, 0.25);
    for (let w = 0; w < 2; w++) {
      const rows = WingRows[w], n = rows.length, q = WingTile[w];
      let pos = [sg * 0.06, 0.13, 1.13 - w * 0.10];
      for (let i = 0; i < n; i++) {
        const f = i / (n - 1), beat = sin(4 * t - 0.42 * i - 0.7 * w);
        const sweep = 0.42 + 0.34 * beat * (0.35 + 0.65 * f) * (1 - 0.7 * fold) + 1.1 * fold + (forward + aside) * (0.4 + 0.6 * f);
        const a = (WingAngle[w] * (1 - 0.35 * fold) + (w === 0 ? 5 : -4) * beat) * PI / 180;
        const u = norm([sg, sweep, 0]);
        let v = [0, 0.12, 1];
        v = norm(sub(v, mul(u, dot(v, u))));
        const d = add(mul(u, cos(a)), mul(v, sin(a))), p = sub(mul(v, cos(a)), mul(u, sin(a))), nn = cross(d, p);
        pos = add(pos, mul(d, q * (i === 0 ? 1.28 : 1)));
        for (let j = 0; j < rows[i]; j++, k++) {
          const y = j - (rows[i] - 1) / 2, loose = Loose(w, i, j), h = Hash(w, i, j);
          let c = add(sub(pos, mul(d, q * 0.5)), mul(p, y * q)), dd = d, pp = p;
          if (loose) {
            c = add(add(add(c, mul(d, 0.02 + 0.10 * (f - 0.6) + 0.030 * sin(2 * t + Turn * h))), mul(p, 0.030 * sin(t + Turn * h * 3))), mul(nn, 0.05 * sin(t + Turn * h * 7)));
            const g = 0.35 * sin(t + Turn * h * 5);
            dd = add(mul(d, cos(g)), mul(p, sin(g))); pp = sub(mul(p, cos(g)), mul(d, sin(g)));
          }
          const tile = {
            size: q * Size * (loose ? 0.66 : 0.94),
            colour: abs(i - (n >> 1)) < 2 && abs(y) < 0.6 ? 4 : abs(y) > (rows[i] - 1) / 2 - 0.1 && f > 0.35 ? 3 : WingColour[min(4, Math.floor(f * 5))],
            at: body.point(Place(c)), right: body.way(Way(pp)), up: body.way(Way(dd)), layer: Front, depth: 0,
          };
          out.push(tile);
          const m = shieldOf[k - Gown];
          if (m === undefined) continue;
          if (gather > 0) {
            const sh = shield[m], hs = Hash(m, 3);
            const to = [sh[0] * 0.128, -0.62 + 0.022 * (sh[0] * sh[0] + sh[1] * sh[1]) + 0.012 * sin(6 * t + Turn * hs), 1.12 + sh[1] * 0.128];
            Fly(tile, Own(gather, hs), Place(to), Way([1, 0.10 * sh[0], 0]), Way([0, 0.10 * sh[1], 1]), mul(Way([sg * 0.45, -0.15, 0.20]), Size));
          }
          if (burst > 0) Scatter(tile, burst, Turn * m / 20 + Turn * s.orbit, k);
        }
      }
    }
  }

  // the cuffs, in each elbow's own space
  for (let side = 0; side < 2; side++) {
    const elbow = joint(side ? 'ElbowR' : 'ElbowL'), hand = joint(side ? 'HandR' : 'HandL'), arm = from(elbow, [0, 0, 0]);
    const inv = [-elbow[3], -elbow[4], -elbow[5], elbow[6]], to = mul(qrot(inv, sub(hand.slice(0, 3), elbow.slice(0, 3))), 1 / elbow[10]);
    const d = norm(to), x = norm(cross(d, [0.3, 0.2, 1])), y = cross(d, x);
    for (let j = 0; j < 3; j++) for (let i = 0; i < 6; i++, k++) {
      const a = Turn * (i + 0.5 * (j % 2)) / 6 + Turn * (j % 2 === 0 ? -1 : 1) * s.orbit;
      const e = add(mul(x, cos(a)), mul(y, sin(a))), o = cross(d, e);
      out.push({
        size: CuffTile[j] * Size, colour: i % 3 !== 0 ? j : j === 2 ? 4 : j + 1,
        at: arm.point(add(mul(to, CuffAt[j]), mul(e, (CuffRadius[j] + 0.006 * sin(2 * t - j + a)) * Size))),
        right: arm.way(o), up: arm.way(norm(sub(mul(d, -1), mul(e, 0.5 + 0.35 * sin(2 * t - j + 2 * a))))), layer: side ? CuffR0 : CuffL0, depth: 0,
      });
    }
  }

  // what happens to every square whatever it was doing
  const push = stunned ? 0.03 : 0, fallen = pose.state === 'Death' ? pose.time : 0;
  if (push > 0 || fallen > 0) out.forEach((tile, n) => {
    const way = [Hash(n, 1) - 0.5, Hash(n, 2) - 0.5, 0], flat = norm([tile.at[0], tile.at[1], 0]);
    if (push > 0) tile.at = add(tile.at, mul(add(add(mul(flat, 0.6), mul(way, 1.4)), [0, 0, Hash(n, 4) - 0.5]), push));
    if (fallen <= 0) return;
    let g = clamp01((fallen - 0.15 - 0.45 * Hash(n, 8)) / 0.5);
    g *= g;
    Fly(tile, g, [tile.at[0] + way[0] * 0.7, tile.at[1] + way[1] * 0.7, -0.02], [cos(n), sin(n), 0], [-sin(n), cos(n), 0]);
    if (g > 0.98) { tile.depth = -9; tile.layer = Middle; }
  });
  return out;
}

// ---------------------------------------------------------------- drawing

/**
 * The squares as meshes, one for each layer between the drawn parts: { mesh, count, part, sprite, order, pos, alpha }.
 * mesh: x y z, u v, r g b for each corner of each triangle. orders: each part's draw order, as resolve worked it out.
 */
export function drawTiles(data, pose, turn, cam, s, orders) {
  const part = data.parts.findIndex(p => p.name === 'Tiles'), index = n => data.parts.findIndex(p => p.name === n);
  const armL = index('ForearmL'), armR = index('ForearmR');
  if (part < 0 || (pose.parts[armL][0] && pose.parts[armR][0])) return [];
  const size = data.scale, tiles = placeTiles(data, pose, s), spin = v => qrot(turn, v);
  const toEye = mul(cam.f, -1), light = norm(add(add(mul(cam.r, -0.5), mul(cam.u, 0.25)), mul(toEye, 0.9)));
  const nl = hypot(cam.u[0], cam.u[1]), near = [-cam.u[0] / nl, -cam.u[1] / nl, 0];
  const joint = n => pose.joints[data.joints.indexOf(n)], world = n => mul(spin(joint(n).slice(0, 3)), size);
  const cr = spin(qrot(joint('Chest').slice(3, 7), [1, 0, 0])), facing = dot(norm([cr[0], cr[1], 0]), near), away = facing < -0.4, towards = facing > 0.4;
  const elbow = [world('ElbowL'), world('ElbowR')], hand = [world('HandL'), world('HandR')];

  for (const t of tiles) {
    const at = t.world = spin(t.at);
    t.right = norm(spin(t.right)); t.up = spin(t.up); t.up = norm(sub(t.up, mul(t.right, dot(t.up, t.right))));
    let depth = dot(at, near) - 0.02 * at[2];
    if (t.layer >= CuffL0 && t.layer <= CuffR1) {
      const side = t.layer <= CuffL1 ? 0 : 1, d = sub(hand[side], elbow[side]);
      let off = sub(mul(at, size), elbow[side]);
      off = sub(off, mul(d, dot(off, d) / max(1e-6, dot(d, d))));
      t.layer = (side === 0 ? CuffL0 : CuffR0) + (dot(off, toEye) > 0 ? 1 : 0); t.depth = dot(at, toEye);
    } else {
      const wing = t.layer === Front, flat = t.depth < -1;
      if (wing && towards && depth < 0.42) depth -= 0.12;
      t.layer = flat || depth < 0 ? Back : wing && (away || depth > 0.42) ? Front : Middle;
      t.depth = flat ? -9 + dot(at, toEye) * 0.01 : depth;
    }
  }
  tiles.sort((a, b) => a.layer - b.layer || a.depth - b.depth);

  const order = [-60, orders[armL] - 1, orders[armL] + 1, orders[armR] - 1, orders[armR] + 1, 8, 36];
  const sets = order.map(() => []);
  for (const t of tiles) square(t, size, toEye, light, sets[t.layer]);
  return sets.map((v, i) => ({ mesh: new Float32Array(v), count: v.length / 8, part, sprite: data.parts[part].sprites[0], order: order[i], pos: [0, 0, 0], alpha: pose.parts[part][1] }))
    .filter(q => q.count);
}

function square(t, size, toEye, light, v) {
  let n = cross(t.right, t.up);
  if (dot(n, toEye) < 0) n = mul(n, -1);
  const h = t.size * size * 0.5, thick = Thick * Size * size, c = add(mul(t.world, size), mul(n, thick * 0.5));
  const mid = [(t.colour + 0.5) / 5, 0.5];
  const quad = (p, uv, k) => { for (const i of [0, 1, 2, 0, 2, 3]) v.push(p[i][0], p[i][1], p[i][2], uv[i][0], uv[i][1], k[0], k[1], k[2]); };
  // the sides that show: the square's own colour (from its middle), darker, so they read as its edge
  for (const [way, side] of [[t.right, t.up], [mul(t.right, -1), t.up], [t.up, t.right], [mul(t.up, -1), t.right]]) {
    if (dot(way, toEye) <= 0.02) continue;
    const along = mul(side, h * 0.96), k = 0.60 + 0.25 * max(0, dot(way, light)), at = add(c, mul(way, h * 0.98)), deep = mul(n, -thick);
    quad([sub(at, along), add(at, along), add(add(at, along), deep), add(sub(at, along), deep)], [mid, mid, mid, mid], [k, k * 0.86, min(1, k * 1.12)]);
  }
  const dark = 1 - (0.66 + 0.34 * clamp01((dot(n, light) - 0.15) / 0.45));
  const x = mul(t.right, h * 4 / 3), y = mul(t.up, h * 4 / 3), u0 = t.colour / 5, u1 = u0 + 0.2;
  quad([sub(sub(c, x), y), add(sub(c, x), y), add(add(c, x), y), sub(add(c, x), y)], [[u0, 1], [u0, 0], [u1, 0], [u1, 1]],
    [1 - dark * 0.85, 1 - dark * 1.12, 1 - dark * 0.55]);
}
