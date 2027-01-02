// The game's rig, in the browser: a port of Scripts/Rig/CreatureRig.cs (Resolve) over poses baked by
// Tests/RigViewerExport.cs. Same axes as Unity: X and Y are the ground, up is -Z. When CreatureRig changes,
// change this to match and run the self-check (index.html?check).
import { tileState, advanceTiles, drawTiles } from './tiles.js?v=eac5f14ab9';
import { drawStems } from './stems.js?v=eac5f14ab9';
import { layWyrm, drawSheets, advanceWyrm } from './sheets.js?v=eac5f14ab9';

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = a => Math.hypot(a[0], a[1], a[2]);
export const norm = a => { const l = len(a); return l > 1e-9 ? mul(a, 1 / l) : [0, 0, 0]; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const repeat = (t, l) => t - Math.floor(t / l) * l;
const RAD = Math.PI / 180;

// quaternions as [x, y, z, w]
const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const qrot = (q, v) => {
  const t = mul(cross(q, v), 2);
  return add(add(v, mul(t, q[3])), cross(q, t));
};
const qz = deg => [0, 0, Math.sin(deg * RAD / 2), Math.cos(deg * RAD / 2)];

/** The game camera (CreatureRig.TiltedBillboard): right, up on screen, and the way it looks. */
export function camera(elevation) {
  const e = elevation * RAD, c = Math.cos(e) * Math.SQRT1_2;
  const f = [c, c, Math.sin(e)], r = norm(cross([0, 0, -1], f)), u = cross(f, r);
  return { r, u, f };
}

const VIEW_OF = [2, 3, 4, 3, 2, 1, 0, 1];                                       // 8-way facing -> drawn view
const FLIP_OF = [false, false, false, true, true, true, false, false];          // ... and whether it is mirrored

function quantise(degrees, current, hysteresis) {
  const d = Math.abs(repeat(degrees - current * 45 + 180, 360) - 180);
  return d <= 22.5 + hysteresis ? current : Math.round(repeat(degrees, 360) / 45) % 8;
}

// ---------------------------------------------------------------- poses

function sample(track, frame, next, t) {
  const a = track.length === 1 ? track[0] : track[frame];
  if (track.length === 1 || t <= 0) return a;
  const b = track[next];
  if (typeof a === 'number') return a + (b - a) * t;
  const out = a.map((v, i) => v + (b[i] - v) * t);
  if (a.length === 11) {                                                          // a joint: blend the turn the short way round
    const s = a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6] < 0 ? -1 : 1;
    let n = 0;
    for (let i = 3; i < 7; i++) { out[i] = a[i] + (b[i] * s - a[i]) * t; n += out[i] * out[i]; }
    for (let i = 3; i < 7; i++) out[i] /= Math.sqrt(n);
  }
  return out;
}

/** The pose of a clip at a time: joints, each part's hidden / alpha / frame, and spinner speeds. */
export function poseAt(clip, time) {
  let f = time * clip.rate;
  f = clip.loop ? repeat(f, clip.frames) : clamp(f, 0, clip.frames - 1);
  const i = Math.floor(f), next = clip.loop ? (i + 1) % clip.frames : Math.min(i + 1, clip.frames - 1), t = f - i;
  return {
    state: clip.state, time, move: clip.move,
    joints: clip.joints.map(tr => sample(tr, i, next, t)),
    parts: clip.parts.map(tr => tr.length === 1 ? tr[0] : tr[t < 0.5 ? i : next]),
    spin: clip.spin.map(tr => sample(tr, i, next, t)),
  };
}

// the game's Emotion order, and the mood RigFace gives each state
const MOOD = {
  Angry: /^(Attack|Thrust|Flurry|Cyclone|Throw|Whirl|Chop|SparkBurst|Lunge|Cast|HeavyAttack|Charge|TailSweep|PawSlam|BrambleSlam|QuickCurl|LidBeam|LidShot|WallPush|Scatter|PanelThrow|JackOut)$/,
  Focused: /^(ChargeUp|RolloutCharge|WallHold|Dig|Shield)$/, Dizzy: /^(Stunned|Stall)$/, Dead: /^Death$/, Joy: /^(Call|PixelFloor)$/, Happy: /^Run$/,
};
const moodOf = (emotions, st) => Math.max(0, emotions.indexOf(Object.keys(MOOD).find(k => MOOD[k].test(st)) || 'Neutral'));

// ---------------------------------------------------------------- resolve

/** The pictures a part is drawn with now: its own, or those of the shape worn, which has its own for the other side of a pair (twin) and the outside of a limb (outer). */
export function pictures(data, p, worn) {
  const v = worn[p.set];
  if (!v) return { sprites: p.sprites, blur: p.blur, twin: p.twin, outer: p.outer, bend: p.bend };
  const of = set => set ? data.variants.find(x => x.name === v.name && x.set === set)?.sprites || null : null;
  return { sprites: v.sprites, blur: v.blur, twin: of(p.twinName), outer: of(p.outerName), bend: [] };
}

/** RigPart.Paint: a part is shown in a painted colour only when every picture it can show is painted. Returns the pictures it needs. */
export function toPaint(data, p, worn) {
  const { sprites, blur, twin, outer, bend } = pictures(data, p, worn);
  return sprites.length ? [...new Set([...sprites, blur, ...twin || [], ...outer || [], ...bend])].filter(i => i >= 0) : [];
}

export function makeState(data) {
  return { facing: data.parts.map(() => -1), far: data.parts.map(() => false), behindArm: [], angle: [], ballTurns: 0, rev: 0, variant: {}, face: null, order: [], yaw: 0, tiles: tileState(), stems: [], out: [], sheets: { pod: -1, phase: 0, tips: [] } };
}

/**
 * What to draw for a pose at a heading: one quad per visible part, in the order Unity draws them.
 * A quad is { part, sprite, pos, x, y, alpha, order, nudge }: x and y are the world axes of the sprite (flips and scale in).
 */
export function resolve(data, pose, yaw, cam, state) {
  const size = data.scale, turn = qz(yaw);
  state.yaw = yaw;
  const joints = pose.joints.map(j => {
    const q = qmul(turn, j.slice(3, 7));
    return { pos: mul(qrot(turn, j.slice(0, 3)), size), q, scale: j.slice(7, 10), lossy: j[10] };
  });
  state.sheets.turn = turn;
  if (data.extras.wyrm) layWyrm(data, pose, joints, turn, cam, state.sheets);          // (its head and its tail's end depend on the heading)
  const camF = cam.f, camU = cam.u;
  const gR = norm([cam.r[0], cam.r[1], 0]), gU = norm([cam.u[0], cam.u[1], 0]);
  const uprightLength = Math.sqrt(Math.max(1e-4, 1 - camF[2] * camF[2]));
  const forward = qrot(turn, [1, 0, 0]);

  // a face in a hollow slides away from the camera while the lid is open; right out of the box it comes forward, clear of the lid,
  // and side-on it turns a little toward the camera (RigFaceSlide)
  const slide = data.extras.slide;
  if (slide && slide.joint >= 0 && slide.lid >= 0) {
    const open = clamp(pose.joints[slide.lid][0], 0, 1);
    if (open >= 0.001) {
      const far = norm([camF[0], camF[1], 0]);
      const j = joints[slide.joint], up = slide.parent >= 0 ? joints[slide.parent] : null;
      let out = 0;
      if (up) {
        const grown = up.scale.map(v => up.lossy * v / up.scale[0] * size), back = [-up.q[0], -up.q[1], -up.q[2], up.q[3]];
        const own = qrot(back, sub(j.pos, up.pos)), high = -own[2] / grown[2];                 // its height in its parent, as the clip has it
        out = clamp((high - slide.inside) / (slide.out - slide.inside), 0, 1);
        const ahead = qrot(up.q, [1, 0, 0]), clear = out * (1 - 0.67 * clamp(-dot(norm([ahead[0], ahead[1], 0]), far), 0, 1));
        const local = qrot(back, mul(far, slide.distance * open * (1 - out) * size)).map((v, i) => v / grown[i]);
        local[0] += slide.pastLid * clear;
        local[2] = -slide.overLid * clear;
        j.pos = add(j.pos, qrot(up.q, local.map((v, i) => v * grown[i])));
      } else j.pos = add(j.pos, mul(far, slide.distance * open * size));
      if (out > 0) {
        const looks = qrot(j.q, [1, 0, 0]), off = Math.atan2(-far[0] * looks[1] + far[1] * looks[0], -far[0] * looks[0] - far[1] * looks[1]) / RAD;
        const most = clamp(1 - Math.abs(Math.abs(off) - 90) / 45, 0, 1);
        j.q = qmul(qz(-(off < 0 ? -1 : 1) * slide.sideTurn * most * out), j.q);
      }
    }
  }

  const maw = data.extras.maw ? layerMaw(data, pose, joints, forward, gR, gU, state) : null;
  const jointScale = (p, j) => p.ownScale ? j.scale[0] : j.lossy;
  const quads = [];

  data.parts.forEach((p, index) => {
    const j = joints[p.joint];
    if (!j) return;
    const [hidden, alpha, baked] = pose.parts[index];
    let on = !hidden && (!p.onlyIn || pose.state === p.onlyIn);
    let pos = j.pos, depthAt = j.pos, sprite = -1, flipX = false, flipY = false, x, y;
    const shown = pictures(data, p, state.variant), set = shown.sprites;
    let manualFrame = baked;
    const ex = data.extras;
    const face = ex.face && (ex.faces || [ex.face]).find(f => f.part === p.name);
    if (face) {
      let e = state.face;                                                           // one picked by hand is shown as it is
      if (e === null) { e = moodOf(ex.face.emotions, pose.state); e = face.feels?.[e] ?? e; }      // a temper of its own (the flytrap's two heads)
      const f = face.frames[e];
      manualFrame = f < 0 || f === undefined ? face.frames[0] : f;
    }
    if (ex.ball && p.name === ex.ball.part && p.frames > 1)
      manualFrame = Math.floor(repeat(state.ballTurns * Math.max(1, ex.ball.symmetry), 1) * p.frames) % p.frames;

    const spinner = p.spinner >= 0 ? { angle: state.angle[p.spinner] || 0, speed: pose.spin[p.spinner] } : null;

    if (p.kind === 0) {                                                            // upright
      const axis = mul(qrot(j.q, [0, 0, 1]), -1);
      const flat = sub(axis, mul(camF, dot(axis, camF)));
      const l = len(flat);
      y = l > 1e-3 ? mul(flat, 1 / l) : camU;
      x = norm(cross(y, camF));
      const jx = p.scaled ? Math.max(0, jointScale(p, j)) : Math.max(0.05, j.scale[1]);
      const jy = p.scaled ? jx : Math.max(0.05, j.scale[2]);
      x = mul(x, size * jx);
      y = mul(y, size * jy * clamp(l / uprightLength, 0.7, 1.12));
      if (p.scaled && jx < 0.01) on = false;

      let view = 0, other = false;
      if (p.views > 1) {
        const f = qrot(j.q, [1, 0, 0]);
        let degrees = Math.atan2(f[0] * gU[0] + f[1] * gU[1], f[0] * gR[0] + f[1] * gR[1]) / RAD;
        if (data.rollsOver && axis[2] > -0.5 * len(axis)) degrees = -90 - Math.atan2(-dot(camF, qrot(j.q, [0, 1, 0])), -dot(camF, f)) / RAD;      // tipped well over: the side the camera really sees
        state.facing[index] = state.facing[index] < 0 ? Math.round(repeat(degrees, 360) / 45) % 8 : quantise(degrees, state.facing[index], 4);
        view = VIEW_OF[state.facing[index]];
        flipX = other = FLIP_OF[state.facing[index]];
        if (p.foreAndAft && view > 2) { view = 4 - view; flipX = !flipX; }          // the same from behind: the front's drawing, mirrored
      }
      let frame = 0;
      if (p.frames > 1 && spinner) frame = Math.floor(repeat(spinner.angle, p.framePeriod) / p.framePeriod * p.frames) % p.frames;
      else if (p.frames > 1) frame = clamp(manualFrame, 0, p.frames - 1);
      const i = view * p.frames + frame;
      const pick = other && shown.twin && shown.twin.length === set.length ? shown.twin : set;      // a pair's other side, in the mirrored views
      sprite = i < pick.length ? pick[i] : pick[0];

      // the Thornback's ball, if drawn in one view only, is turned on screen to the way it rolls
      if (ex.ball && p.name === ex.ball.part && p.views <= 1) {
        const g = [Math.cos(yaw * RAD), Math.sin(yaw * RAD), 0];
        const a = Math.atan2(dot(g, camU), dot(g, cam.r)) + Math.PI / 2;
        x = mul(add(mul(cam.r, Math.cos(a)), mul(camU, Math.sin(a))), len(x));
        y = mul(add(mul(cam.r, -Math.sin(a)), mul(camU, Math.cos(a))), len(y));
      }
    } else if (p.kind === 1) {                                                     // stretched between two joints
      if (p.target < 0) return;
      depthAt = joints[p.target].pos;
      const d = sub(depthAt, pos);
      let flat = sub(d, mul(camF, dot(d, camF))), l = len(flat);
      if (p.hanging && !p.onlyIn) {
        const least = 0.55 * p.naturalLength * size;
        if (l < least) {
          const way = slerp(mul(camU, -1), l > 1e-4 ? mul(flat, 1 / l) : mul(camU, -1), l / least);
          flat = mul(way, least); l = least;
        }
      }
      y = l > 1e-3 ? mul(flat, (p.hanging ? -1 : 1) / l) : camU;
      x = norm(cross(y, camF));
      if (p.slant && l > 0.05 * size) { l = len(d); y = mul(d, 1 / l); }            // its card leans, each end as far from the camera as its joint: it looks the same
      const width = size * (p.scaled ? Math.max(0, jointScale(p, j)) : 1);
      x = mul(x, width);
      y = mul(y, Math.max(0.02, l / Math.max(0.01, p.naturalLength)));
      if (p.scaled && width < 0.01 * size) on = false;
      if (p.scaled && l < 0.04 * p.naturalLength) on = false;

      let view = 0, flip = false;
      if (p.hanging && p.views > 1) {
        const degrees = Math.atan2(forward[0] * gU[0] + forward[1] * gU[1], forward[0] * gR[0] + forward[1] * gR[1]) / RAD;
        state.facing[index] = state.facing[index] < 0 ? Math.round(repeat(degrees, 360) / 45) % 8 : quantise(degrees, state.facing[index], 4);
        view = VIEW_OF[state.facing[index]];
        flip = FLIP_OF[state.facing[index]];
      }
      const angled = view >= 1 && view <= 3;
      const list = angled && p.mirrored !== flip && shown.outer && shown.outer.length === p.views ? shown.outer : set;
      if (view < list.length) sprite = list[view];
      flipX = flip !== (p.mirrored && !angled);
    } else {                                                                       // flat, in the joint's own plane
      const spin = spinner ? spinner.angle : 0;
      const q = qmul(j.q, qz(spin));
      const grown = size * (p.scaled ? jointScale(p, j) : 1);
      x = mul(qrot(q, [1, 0, 0]), grown);
      y = mul(qrot(q, [0, 1, 0]), grown);
      const blurSprite = shown.blur;
      const blur = blurSprite >= 0 && spinner && Math.abs(spinner.speed) > p.blurAbove;
      sprite = blur ? blurSprite : (set.length ? set[0] : -1);
      if (!blur && spinner && shown.bend.length) {
        const f = Math.abs(spinner.speed) / Math.max(1, p.blurAbove);
        const level = Math.min(shown.bend.length, Math.floor(f * (shown.bend.length + 1)));
        if (level > 0) sprite = shown.bend[level - 1];
        flipX = spinner.speed < 0;
      }
      flipY = p.mirrored;
    }

    if (p.depthSorted && p.depthFrom >= 0) depthAt = joints[p.depthFrom].pos;
    else if (p.depthSorted && p.limb >= 0) depthAt = joints[p.limb].pos;
    const moved = maw?.[index], bias = p.depthBias + (moved?.bias || 0);
    let order = moved?.order ?? p.order;
    if (p.depthSorted) {
      let depth = depthAt[0] * gU[0] + depthAt[1] * gU[1];                          // above 0 = farther than the body
      if (p.depthSide >= 0) {                                                       // an arm: by its shoulder's side of the neck, and a little by where it reaches
        const shoulder = joints[p.depthSide].pos, d = add(sub(shoulder, joints[p.depthNeck].pos), mul(sub(depthAt, shoulder), 0.35));
        depth = d[0] * gU[0] + d[1] * gU[1];
      }
      depth -= p.liftNear * (0 - depthAt[2]);
      if (Math.abs(depth) > 0.025 * size) state.far[index] = depth > 0;
      else if (p.levelNear) state.far[index] = false;
      if (p.onBack) {
        const at = mul(pose.joints[p.joint].slice(0, 3), 1);
        if (at[0] < 0 && Math.hypot(at[0], at[1]) < 0.4) {
          const f = norm([forward[0], forward[1], 0]);
          const away = f[0] * gU[0] + f[1] * gU[1];
          if (Math.abs(away - 0.4) > 0.04) state.far[index] = away < 0.4;
        }
      }
      const far = state.far[index];
      order = p.keepOrder ? bias + (far ? -p.farKeep : 50) + p.order
        : p.limb >= 0 ? p.depthBias + p.order - (far ? p.limbSpan : 0)
          : p.depthBias + (far ? -p.order : p.order);
      if (p.holder >= 0) {                                                          // a blade held in a hand: over its arm or under it, by which of its faces the arm is on
        let face = norm(cross(x, y));
        if (dot(face, camF) > 0) face = mul(face, -1);
        const side = dot(sub(joints[p.holder].pos, pos), face);                      // above 0 = the elbow is on the camera's side of the blade
        if (Math.abs(side) > 0.05 * size) state.behindArm[index] = side > 0;
        if (!!state.behindArm[index] !== far) order = p.depthBias + (far ? 1 - p.holderLow : p.holderLow - 1);
      }
    }

    state.order[index] = order;
    if (!on || sprite < 0) return;
    if (flipX) x = mul(x, -1);
    if (flipY) y = mul(y, -1);
    quads.push({
      part: index, sprite, pos, x, y, flipX, flipY, alpha, order,
      nudge: order * 0.001 + (state.far[index] ? 0 : p.depthPull) - (p.sink || 0),
    });
  });

  if (data.extras.tiles) quads.push(...drawTiles(data, pose, turn, cam, state.tiles, state.order));
  if (data.extras.stems) quads.push(...drawStems(data, pose, joints, cam, state.stems, state.order, state.far));
  if (data.extras.sheets) quads.push(...drawSheets(data, pose, joints, cam, state.sheets, quads, state.order, (i, all) => { const set = pictures(data, data.parts[i], state.variant).sprites; return all ? set : set[0]; }));
  quads.sort((a, b) => a.order - b.order || dot(b.pos, camF) - dot(a.pos, camF));
  return quads;
}

/**
 * Bicarnivore's big trap (a port of Scripts/Rig/RigMaw.cs): the half on the camera's side is drawn over the necks and heads, but not over
 * a head that has reached out past it. How far it is shut, and what that hides, is in the pose already. Gives { order } or { bias } by part.
 */
function layerMaw(data, pose, joints, forward, gR, gU, state) {
  const m = data.extras.maw, by = {}, left = [-forward[1], forward[0]];
  const near = -(left[0] * gU[0] + left[1] * gU[1]), front = -(forward[0] * gU[0] + forward[1] * gU[1]);      // above 0: its left side (its front) is nearer the camera
  let nearest = -1;
  m.shells.forEach((part, i) => {
    const f = qrot(joints[data.parts[part].joint].q, [1, 0, 0]), degrees = Math.atan2(f[0] * gU[0] + f[1] * gU[1], f[0] * gR[0] + f[1] * gR[1]) / RAD;
    const facing = state.facing[part] = state.facing[part] < 0 ? Math.round(repeat(degrees, 360) / 45) % 8 : quantise(degrees, state.facing[part], 4);
    const isNear = facing !== 2 && facing !== 6 && (i === 0 ? near : -near) > 0;      // (seen from straight ahead or behind, neither half is in front)
    by[part] = { order: isNear ? m.nearOrder : m.farOrder };
    if (isNear) nearest = i;
  });
  m.heads.forEach((part, i) => {
    const at = pose.joints[data.parts[part].joint];
    const ahead = nearest < 0 ? -1 : Math.max((nearest === 0 ? at[1] : -at[1]) - m.rim[0], Math.abs(front) > 0.3 ? at[0] * Math.sign(front) - m.rim[1] : -1);
    state.out[i] = ahead > (state.out[i] ? -0.05 : 0.05);
    if (state.out[i]) by[part] = by[m.faces[i]] = { bias: m.reachedOut };
  });
  return by;
}

function slerp(a, b, t) {
  const c = clamp(dot(a, b), -1, 1), angle = Math.acos(c) * clamp(t, 0, 1);
  let side = sub(b, mul(a, c));
  if (len(side) < 1e-6) return a;
  side = norm(side);
  return add(mul(a, Math.cos(angle)), mul(side, Math.sin(angle)));
}

/** Moves spinners, the rolling ball and Fixelate's squares on by dt seconds. */
export function advance(data, pose, state, dt) {
  pose.spin.forEach((speed, i) => { state.angle[i] = repeat((state.angle[i] || 0) + speed * dt, 36000); });
  const ball = data.extras.ball;
  if (ball) {
    if (/^(Roll|RolloutRoll)$/.test(pose.state)) state.ballTurns += 3.5 * dt / (2 * Math.PI * ball.radius * data.scale);
    state.rev = ball.rev && pose.state === ball.rev ? Math.min(ball.revSpeed, state.rev + ball.revSpeed * dt) : 0;        // spinning on the spot, a second to full speed
    state.ballTurns += state.rev * dt;
    const joint = pose.joints[data.parts.find(p => p.name === ball.part)?.joint];
    if (ball.tumble && pose.state === ball.tumble && joint && Math.abs(joint[2]) > ball.radius + 0.3) state.ballTurns += ball.revSpeed * dt;
  }
  if (data.extras.tiles) advanceTiles(data, pose, state.tiles, dt, state.yaw);
  if (data.extras.wyrm) advanceWyrm(data, pose, state.sheets, dt);
}
