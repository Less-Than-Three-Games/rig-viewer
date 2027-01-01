// The map's light, air and weather, as in the game: thrown shadows, clouds, haze, sunbeams, petals, fireflies,
// dig sites, small lights, and each area's colours. Ports of Scripts/World/{WorldShadows,WorldAir,PlanetWeather,WorldEffect,
// DigGlow,PadBeam,AreaAmbience}.cs and Shaders/{CastShadow,Air}.shader: change them together. The colours (AreaMood) are
// copied by water.py. Only drawn when the page asks for it; without it mapdraw.js draws the plain map.
import { HEAD, FLOATS } from './mapdraw.js';

const SHADOW_VERT = HEAD + `
in vec4 aAt; in vec3 aUv; in vec4 aRect; uniform vec4 uView; uniform vec2 uSun; out vec3 vUv; flat out vec4 vRect;      // aAt: on the ground as seen, how high above it
void main() { vUv = aUv; vRect = aRect; gl_Position = vec4((aAt.xy + uSun * aAt.z) * uView.xy + uView.zw, 0.0, 1.0); }`;
const SHADOW_FRAG = HEAD + `
in vec3 vUv; flat in vec4 vRect; uniform sampler2D uAtlas; uniform float uDark; out vec4 o;
void main() {
  if (texture(uAtlas, vRect.xy + vUv.xy * vRect.zw).a < 0.6) discard;
  o = vec4(mix(vec3(1.0), vec3(0.42, 0.50, 0.74), uDark * mix(1.0, 0.6, clamp(vUv.z, 0.0, 1.0))), 1.0);
}`;
const LAMP_VERT = HEAD + `
in vec2 aAt; uniform vec4 uView, uLamp; uniform vec2 uRight, uUp; out vec2 vOff;       // uLamp: where on the ground, its reach, and from where it fades
void main() { vOff = (aAt * 2.0 - 1.0) * uLamp.z; vec2 p = uLamp.xy + vOff; gl_Position = vec4(vec2(dot(p, uRight), dot(p, uUp)) * uView.xy + uView.zw, 0.0, 1.0); }`;
const LAMP_FRAG = HEAD + `
in vec2 vOff; uniform vec4 uLamp; uniform vec3 uColour; out vec4 o;       // laid over the picture by multiplying, as light does. In the game it catches what faces it and hardly
// touches the flat ground (normal maps, which are not drawn here): so, a faint one.
void main() { float d = length(vOff), k = clamp((uLamp.z - d) / (uLamp.z - uLamp.w), 0.0, 1.0); o = vec4(uColour * k * k * 0.16, 1.0); }`;
const FULL_VERT = HEAD + `
in vec2 aAt; out vec2 vAt;       // the whole canvas, 0 to 1
void main() { vAt = aAt; gl_Position = vec4(aAt * 2.0 - 1.0, 0.0, 1.0); }`;
// (the ground under a spot of the picture: x and y as seen, turned back)
const SEEN = `
in vec2 vAt; out vec4 o; uniform vec4 uLook; uniform vec2 uRight, uUp, uMiddle; uniform float uTime; uniform sampler2D uClouds;      // uLook: the middle, and half the width and height
vec2 screen() { return (vAt * 2.0 - 1.0) * uLook.zw; }
vec2 land(vec2 s) { vec2 p = s + uLook.xy; return vec2(p.x * uUp.y - p.y * uRight.y, p.y * uRight.x - p.x * uUp.x) / (uRight.x * uUp.y - uRight.y * uUp.x); }`;
const LAND_FRAG = HEAD + SEEN + `
uniform vec4 uShade, uSun, uEnds, uSpots[8];
void main() {
  vec2 at = land(screen()); float cloud = texture(uClouds, (at + uMiddle - vec2(0.75, -0.30) * uTime) / 34.0, 3.0).r;
  float shade = smoothstep(0.51, 0.61, cloud), gap = 1.0 - smoothstep(0.20, 0.46, cloud), clear = 1.0;
  for (int k = 0; k < 8; k++) if (uSpots[k].z > 0.0) clear *= smoothstep(0.35, 1.0, length(at - uSpots[k].xy) / uSpots[k].z);
  shade *= mix(0.25, 1.0, clear);
  // halved, and doubled again by the blend: the sun in the gaps is brighter than the plain picture
  vec2 w = at + uMiddle, past = max(uEnds.xy - w, w - uEnds.zw); float here = 1.0 - smoothstep(-2.0, 2.0, max(past.x, past.y));
  o = vec4(mix(vec3(1.0), mix(mix(vec3(1.0), uSun.rgb, gap * uSun.a), uShade.rgb, shade * uShade.a), here) * 0.5, 1.0);
}`;
const AIR_FRAG = HEAD + SEEN + `
uniform sampler2D uBeams; uniform vec4 uHaze, uRays, uEnds; uniform float uBelow; uniform vec2 uSlant;
float beams(float x) { return texture(uBeams, vec2(x, 0.5)).r; }
void main() {
  float t = uTime; vec2 s = screen(), at = land(s) + uMiddle, off = s / uLook.zw;
  float a = texture(uClouds, (at - vec2(0.22, -0.10) * t) / 13.0).r, b = texture(uClouds, (at.yx + vec2(-0.10, 0.22) * t * 0.6) / 22.1).r;
  float shape = smoothstep(0.39, 0.61, (a + b) * 0.5), away = smoothstep(0.45, 1.35, length(off * vec2(0.8, 1.0)));
  float haze = uHaze.a * away * mix(uBelow, 1.0, clamp(off.y * 0.5 + 0.5, 0.0, 1.0)) * mix(0.10, 1.0, shape);
  vec2 fall = normalize(uSlant), still = vec2(dot(at, vec2(0.7071, -0.7071)), s.y);
  float across = (still.x - still.y * fall.x / fall.y) * 0.87 / 17.0;      // they turn about the middle of the screen
  float beam = beams(across + t * 0.004) * (0.55 + 0.9 * beams(across * 0.61 - t * 0.007));
  float rays = uRays.a * beam * smoothstep(-0.75, 1.0, dot(off, vec2(-fall.x, 0.75))) * mix(0.35, 1.0, clamp(length(off), 0.0, 1.0));
  vec2 past = max(uEnds.xy - at, at - uEnds.zw); float here = 1.0 - smoothstep(-2.0, 2.0, max(past.x, past.y));
  o = vec4(uHaze.rgb * haze + uRays.rgb * rays, haze) * here;
}`;
// ---- the camera's own effects, as Unity's with the world's settings (PrototypeBuilder.WorldPost): what is very bright glows, then the colours are graded, then the edges darken
const GLOW_FRAG = HEAD + `
in vec2 vAt; out vec4 o; uniform sampler2D uFrom, uWide; uniform vec2 uStep; uniform int uJob;       // light kept as its square root: a byte is too coarse for the dark. (Measured on the picture as it is stored, as Unity does in this project.)
vec3 four(vec2 d) { return (texture(uFrom, vAt + d).rgb + texture(uFrom, vAt - d).rgb + texture(uFrom, vAt + vec2(d.x, -d.y)).rgb + texture(uFrom, vAt + vec2(-d.x, d.y)).rgb) * 0.25; }
void main() {
  if (uJob == 0) {
    vec3 c = four(uStep * 0.5); float b = max(c.r, max(c.g, c.b)), soft = clamp(b - 1.113 + 0.557, 0.0, 1.113);
    soft = soft * soft / (4.0 * 0.557 + 1e-4);
    o = vec4(sqrt(c * max(b - 1.113, soft) / max(b, 1e-4)), 1.0);
  } else if (uJob == 1) o = vec4(four(uStep), 1.0);
  else o = vec4(mix(texture(uFrom, vAt).rgb, (texture(uWide, vAt + uStep).rgb + texture(uWide, vAt - uStep).rgb + texture(uWide, vAt + vec2(uStep.x, -uStep.y)).rgb + texture(uWide, vAt + vec2(-uStep.x, uStep.y)).rgb) * 0.25, 0.59), 1.0);
}`;
const GRADE_FRAG = HEAD + `
in vec2 vAt; out vec4 o; uniform sampler2D uFrom, uGlow; uniform vec3 uTint, uDarks, uBrights; uniform vec4 uGrade;       // uGrade: contrast, saturation, vignette, bloom
float bright(vec3 c) { return dot(c, vec3(0.2126729, 0.7151522, 0.0721750)); }
vec3 soften(vec3 a, vec3 b) { return mix(2.0 * a * b + a * a * (1.0 - 2.0 * b), sqrt(a) * (2.0 * b - 1.0) + 2.0 * a * (1.0 - b), step(0.5, b)); }
void main() {
  vec3 c = pow(texture(uFrom, vAt).rgb, vec3(2.2));
  if (uGrade.w > 0.0) { vec3 g = texture(uGlow, vAt).rgb; c += g * g * uGrade.w; }
  vec2 d = abs(vAt - 0.5) * uGrade.z * 3.0;
  c *= pow(clamp(1.0 - dot(d, d), 0.0, 1.0), 2.5);
  vec3 l = 0.244161 * log2(5.555556 * clamp(c, 0.0, 1.0) + 0.047996) / log2(10.0) + 0.386036;
  l = (l - 0.4135884) * uGrade.x + 0.4135884;
  c = max(vec3(0.0), (pow(vec3(10.0), (l - 0.386036) / 0.244161) - 0.047996) / 5.555556 * pow(uTint, vec3(2.2)));
  vec3 g = pow(c, vec3(1.0 / 2.2)); float tone = clamp(bright(clamp(g, 0.0, 1.0)), 0.0, 1.0);
  g = soften(g, mix(vec3(0.5), uDarks, 1.0 - tone)); g = soften(g, mix(vec3(0.5), uBrights, tone));
  c = pow(max(g, 0.0), vec3(2.2)); float grey = bright(c);
  c = max(vec3(0.0), grey + uGrade.y * (c - grey));
  o = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
}`;

// ---------------------------------------------------------------- the sky (PlanetWeather.cs)

const SKY = [[1, 0.86, 0.80], [1.05, 1.03, 0.98], [1, 0.80, 0.66], [0.78, 0.82, 0.95]];      // dawn, noon, dusk, night
export const BROKEN_DAY = 20, CALM_DAY = 600;
const mix = (a, b, t) => a + (b - a) * t, mix3 = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
const clamp01 = v => Math.min(1, Math.max(0, v)), smooth = t => t * t * (3 - 2 * t), wrap = (v, n) => ((v % n) + n) % n;

// where the shadow of something 1 high ends: in the middle of the night, at dawn, noon, dusk, and in the middle of the next night
const FALLS = [[1.75, -0.90], [1.15, -0.95], [0.60, -1.00], [-0.45, -1.45], [-1.25, -1.85]];
const two = (a, b, k) => [mix(a[0], b[0], k), mix(a[1], b[1], k)];

/** broken: 1 as the game begins, 0 once the regulator runs again. day: how far through the day it is, 0 to 1. */
export function sky(broken, day) {
  const t = wrap(day, 1) * 4, at = Math.floor(t) % 4;
  const racing = mix3(SKY[at], SKY[(at + 1) % 4], smooth(t % 1)), evening = smooth(-Math.cos(day * Math.PI * 2) * 0.5 + 0.5), calm = mix3([1, 1, 1], [1, 0.88, 0.74], evening);
  const light = mix3(calm, racing, broken), daylight = light[0] * 0.299 + light[1] * 0.587 + light[2] * 0.114;
  // the sun (PlanetWeather.SunFall): n goes from one midnight, -1, to the next, 3
  const n = t > 3 ? t - 4 : t, from = Math.min(3, Math.floor(n) + 1), swing = two(FALLS[from], FALLS[from + 1], n + 1 - from);
  const left = clamp01(Math.min(n + 1, 3 - n));                         // no shadows in the middle of the night, when they change sides
  return { broken, light, daylight, sun: two(two(FALLS[2], FALLS[3], evening), swing, broken), dark: 0.9 * mix(1, left, broken), haste: 1 + 5 * broken, day: clamp01((daylight - 0.76) * 5), night: clamp01((0.95 - daylight) * 6) };
}

// ---------------------------------------------------------------- drawing

const SUN = 0.95;                        // the world's own light, before the sky's colour (PrototypeBuilder.Game)
const GOLD = [1, 0.82, 0.18];
/** The same scatter every time. */
const chance = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

export class MapAir {
  /** beams: the sunbeams' picture. The clouds are the water's. */
  constructor(map, beams) {
    this.map = map; this.beams = map.grey(beams); this.clouds = map.over[2];
    const gl = this.gl = map.gl;
    this.shadow = map.program(SHADOW_VERT, SHADOW_FRAG);
    this.lamp = map.program(LAMP_VERT, LAMP_FRAG);
    this.land = map.program(FULL_VERT, LAND_FRAG);
    this.air = map.program(FULL_VERT, AIR_FRAG);
    this.glow = map.program(FULL_VERT, GLOW_FRAG);
    this.grade = map.program(FULL_VERT, GRADE_FRAG);
    this.bits = gl.createBuffer(); this.bitsVao = gl.createVertexArray();
    gl.bindVertexArray(this.bitsVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.bits); map.layout(); gl.bindVertexArray(null);
    this.deep = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');      // can it keep what is brighter than white?
    this.room = new Float32Array(6 * FLOATS * 2048);
    this.steps = [];
  }

  load(data) {
    const gl = this.gl, corners = [];
    this.data = data;
    this.moodOf = a => this.map.moods['Area_' + a.name] || this.map.moods[data.planet];
    // ---- every shadow, cut at its thing's ground line (WorldShadows.Add)
    for (const t of data.things) {
      if (!Array.isArray(t) || !t[13]) continue;
      const [id, x, y, xx, xy, yx, yy] = t, drop = t[14] || 0, s = data.sprites[id], size = Math.hypot(yx, yy), fy = y - drop;
      const lift = (s.foot ? s.foot[0] : 0) * size, slope = s.foot ? s.foot[1] * Math.sign(xx || 1) : 0;
      const rect = [s.x / data.atlas.w, s.y / data.atlas.h, s.w / data.atlas.w, s.h / data.atlas.h], tall = Math.max(0.1, (s.h - s.py) / s.ppu * size);
      const x0 = -s.px / s.ppu, x1 = (s.w - s.px) / s.ppu, y0 = -s.py / s.ppu, y1 = (s.h - s.py) / s.ppu;
      const four = [[x0, y0, 0, 1], [x1, y0, 1, 1], [x1, y1, 1, 0], [x0, y1, 0, 0]].map(([lx, ly, u, v]) => {
        const along = xx * lx + yx * ly, line = lift + slope * along;
        return [along, y + xy * lx + yy * ly - fy - line, line, u, v];
      });
      const cut = [];
      four.forEach((p, i) => {
        const q = four[(i + 1) % 4];
        if (p[1] >= 0) cut.push(p);
        if (p[1] >= 0 !== q[1] >= 0) { const k = p[1] / (p[1] - q[1]); cut.push(p.map((v, n) => mix(v, q[n], k))); }
      });
      const put = p => { const high = Math.max(0, p[1]); corners.push(x + p[0], fy + p[2], high, 0, p[3], p[4], high / tall, ...rect); };
      for (let i = 2; i < cut.length; i++) { put(cut[0]); put(cut[i - 1]); put(cut[i]); }
    }
    this.shadows = corners.length / 11;
    if (this.shadowVao) { gl.deleteVertexArray(this.shadowVao); gl.deleteBuffer(this.shadowBuffer); }
    gl.bindVertexArray(this.shadowVao = gl.createVertexArray());
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shadowBuffer = gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(corners), gl.STATIC_DRAW);
    let from = 0;
    for (const [name, wide] of [['aAt', 4], ['aUv', 3], ['aRect', 4]]) { gl.enableVertexAttribArray(this.shadow.at[name]); gl.vertexAttribPointer(this.shadow.at[name], wide, gl.FLOAT, false, 44, from * 4); from += wide; }
    gl.bindVertexArray(null);

    // ---- petals and small clouds, scattered over each area (AreaAmbience)
    this.drift = [];
    data.areas.forEach((a, n) => {
      for (const [kind, what] of [['petal', a.petals], ['cloud', a.clouds]])
        for (let i = 0; what && i < what[1]; i++) { const k = n * 100 + i + (kind === 'cloud' ? 50 : 0); this.drift.push({ kind, i, sprite: what[0], rect: a.rect, wind: a.wind, x: chance(k) * a.rect[2], y: chance(k + 0.5) * a.rect[3], size: kind === 'cloud' ? 1 + 0.8 * chance(k + 0.25) : 1 }); }
    });
    this.dot = data.effects.find(e => e.kind !== 'Shaft' && e.kind !== 'Beam')?.sprite ?? -1;
    this.digs = data.effects.filter(e => e.kind === 'Dig');
    this.mood = null;
    // the wood goes on 14 past the outermost areas (PrototypeBuilder.Outskirts); past that there is nothing for the air to be over
    const edge = (i, pick, past) => pick(...data.areas.map(a => a.rect[i] + (past > 0 ? a.rect[i + 2] : 0))) + past + data.middle[i];
    this.ends = [edge(0, Math.min, -14), edge(1, Math.min, -14), edge(0, Math.max, 14), edge(1, Math.max, 14)];
  }

  // ---- where a place on the ground is seen, and back
  seen(x, y) { const { right: r, up: u } = this.map; return [x * r[0] + y * r[1], x * u[0] + y * u[1]]; }
  ground(x, y) { const { right: r, up: u } = this.map, det = r[0] * u[1] - r[1] * u[0]; return [(x * u[1] - y * r[1]) / det, (y * r[0] - x * u[0]) / det]; }

  /** Moves what is carried by the wind, and goes over to the colours of the places now in view. dt: seconds; at once if it is null. */
  step(look, dt) {
    const time = look.time, d = this.data;
    for (const p of this.drift) {
      const go = (dt || 0) * look.sky.haste;
      if (p.kind === 'petal') { p.x += (p.wind[0] + Math.sin(time * 2.1 + p.i) * 0.6) * go; p.y += (p.wind[1] + Math.cos(time * 1.7 + p.i * 2) * 0.6) * go; }
      else { p.x += p.wind[0] * 0.5 * go; p.y += p.wind[1] * 0.5 * go; }
      p.x = wrap(p.x, p.rect[2]); p.y = wrap(p.y, p.rect[3]);
    }
    // as much of each area's mood as there is of it in view
    const w = this.map.canvas.width / 2 / look.scale, h = this.map.canvas.height / 2 / look.scale, shares = new Map();
    let all = 0;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      const [x, y] = this.ground(look.x + i * 0.35 * w, look.y + j * 0.35 * h);
      const a = d.areas.find(({ rect: r }) => x >= r[0] && y >= r[1] && x < r[0] + r[2] && y < r[1] + r[3]);
      if (!a) continue;
      const near = 1 / (1 + i * i + j * j);
      shares.set(this.moodOf(a), (shares.get(this.moodOf(a)) || 0) + near); all += near;
    }
    if (!all) { if (this.mood) return; shares.set(this.moodOf(d.areas[0]), all = 1); }
    const to = {};
    for (const k of Object.keys([...shares.keys()][0])) for (const [m, s] of shares) {
      const v = m[k], part = s / all;
      to[k] = Array.isArray(v) ? v.map((c, i) => (to[k]?.[i] || 0) + c * part) : (to[k] || 0) + v * part;
    }
    const share = this.mood && dt !== null ? 1 - Math.exp(-dt * 3) : 1;
    this.settled = !this.mood || share === 1 || Math.abs(this.mood.hazeAmount - to.hazeAmount) + Math.abs(this.mood.contrast - to.contrast) * 0.01 < 0.002;
    this.mood = this.mood ? Object.fromEntries(Object.entries(to).map(([k, v]) => [k, Array.isArray(v) ? mix3(this.mood[k], v, share) : mix(this.mood[k], v, share)])) : to;
  }

  // ---- the moving pictures: [x, y] the way across and [x, y] the way up, as seen
  bit(sprite, x, y, xx, xy, yx, yy, r, g, b, a, lit) {
    if (a <= 0.01) return;
    const d = this.data, s = d.sprites[sprite], X = this.clip, reach = (Math.abs(xx) + Math.abs(yx) + Math.abs(xy) + Math.abs(yy)) * Math.max(s.w, s.h) / s.ppu;
    if (x + reach < X[0] || x - reach > X[1] || y + reach < X[2] || y - reach > X[3]) return;
    if ((this.used + 6) * FLOATS > this.room.length) { const more = new Float32Array(this.room.length * 2); more.set(this.room); this.room = more; }
    const x0 = -s.px / s.ppu, x1 = (s.w - s.px) / s.ppu, y0 = -s.py / s.ppu, y1 = (s.h - s.py) / s.ppu, rect = [s.x / d.atlas.w, s.y / d.atlas.h, s.w / d.atlas.w, s.h / d.atlas.h];
    for (const [lx, ly, u, v] of [[x0, y0, 0, 1], [x1, y0, 1, 1], [x1, y1, 1, 0], [x0, y0, 0, 1], [x1, y1, 1, 0], [x0, y1, 0, 0]])
      this.room.set([x + xx * lx + yx * ly, y + xy * lx + yy * ly, u, v, r, g, b, a, ...rect, 0, 0, 0, 0, sprite, lit ? 0 : 2], this.used++ * FLOATS);
  }

  effect(e, time, k) {
    const [ax, ay, bx, by] = e.axes || [1, 0, 0, 1], [x, y] = e.at;
    const show = (lx, ly, w, h, c, a) => this.bit(e.sprite, x + ax * lx + bx * ly, y + ay * lx + by * ly, ax * w, ay * w, bx * h, by * h, c[0], c[1], c[2], a, false);
    if (e.kind === 'Motes') {
      const broken = e.regulator ? k.broken : 0, dark = e.night ? k.night : 1, c = e.colour.map((v, i) => mix(v, e.broken[i], broken));
      // (the whole way it has come, not its speed now times the time: it must not jump when the regulator starts)
      for (let i = 0; i < e.count; i++) {
        const up = wrap(time * e.speed * (1 + broken * 3) + i * 0.618, 1), jx = broken * 0.18 * Math.sin(time * 23 + i * 5.1), jy = broken * 0.18 * Math.sin(time * 19 + i * 3.7);
        show(Math.sin(i * 2.4 + time * 0.7) * e.spread + jx, e.from + up * e.rise + jy, e.size, e.size, c, c[3] * Math.sin(up * Math.PI) * dark);
      }
    } else if (e.kind === 'Sparks') {
      const turn = 3.2 + 2.2 * chance(e.x), age = wrap(time + e.x, turn) * 1.8;
      if (age < 1) for (let i = 0; i < e.count; i++) {
        const angle = i * 2.4, out = 0.35 + i % 3 * 0.18;
        show(Math.cos(angle) * out * age, e.from + Math.abs(Math.sin(angle)) * out * 2 * age - 1.3 * age * age, e.size, e.size, e.colour, e.colour[3] * (1 - age));
      }
    } else if (e.kind === 'Glints') {
      const spots = e.spots.length / 2;
      for (let i = 0; i < e.count; i++) {
        const turn = time * e.speed + i * 0.618, at = (Math.floor(turn) * 7 + i * 13) % spots, shine = Math.sin(turn % 1 * Math.PI) ** 3, w = e.size * (0.6 + shine), h = e.size * 0.35;
        this.bit(e.sprite, e.spots[at * 2], e.spots[at * 2 + 1], ax * w, ay * w, bx * h, by * h, ...e.colour.slice(0, 3), e.colour[3] * shine, false);
      }
    } else if (e.kind === 'Shaft') show(0, e.from, e.size, e.size, e.colour, e.colour[3] * clamp01((k.daylight - 0.82) * 5) * (0.8 + 0.2 * Math.sin(time * 0.6 + e.x)));
    else if (e.kind === 'Beam') {
      const breath = Math.sin(time * 2.2);
      show(0, 0, 1 + 0.08 * breath, 1 + 0.05 * Math.sin(time * 1.3), [1, 1, 1], 0.85 + 0.15 * breath);
      for (let i = 0; i < 7; i++) { const up = wrap(time * 0.35 + i / 7, 1); show(Math.sin(i * 2.4 + time * 0.8) * 0.55, up * 3.4, 0.09, 0.07, [1, 1, 1], Math.sin(up * Math.PI)); }
    } else {
      const z = e.small ? 0.45 : 1, breath = 0.85 + 0.15 * Math.sin(time * 2 + e.x), put = (lx, ly, w, h, a) => show(lx * z, ly * z, w * z, h * z, GOLD, a);
      if (e.kind === 'DigPool') put(0, 0, 3.6, 2, 0.8 * breath);
      else {
        put(0, 0.7, 1.8, 3.2, 0.4 * breath);
        for (let i = 0; i < (e.small ? 3 : 8); i++) { const up = wrap(time * 0.3 + i * 0.618, 1); put(Math.sin(i * 2.4 + time * 0.6) * 0.6, up * 1.8, 0.22, 0.22, Math.sin(up * Math.PI)); }
      }
    }
  }

  flies(look, h) {
    if (this.dot < 0 || look.sky.night <= 0.01) return;
    // round the middle of the view, as many to a stretch of ground as the game has
    const span = Math.max(24, h * 5), n = Math.min(260, Math.round(40 * (span / 24) ** 2)), [mx, my] = this.ground(look.x, look.y), t = look.time;
    for (let i = 0; i < n; i++) {
      const gx = wrap(chance(i) * span - mx, span) - span / 2 + mx + Math.sin(t * 0.7 + i) * 0.5, gy = wrap(chance(i + 0.5) * span - my, span) - span / 2 + my + Math.cos(t * 0.9 + i * 1.7) * 0.5;
      const [x, y] = this.seen(gx, gy), size = (0.14 + 0.10 * chance(i + 0.25)) * 1.5;
      this.bit(this.dot, x, y + 0.35, size, 0, 0, size, 0.82, 1, 0.45, look.sky.night * (0.55 + 0.45 * Math.sin(t * 3 + i * 2.3)), false);
    }
  }

  full(program, look, set) {
    const gl = this.gl, { p, u, at } = program, d = this.data;
    gl.useProgram(p);
    gl.bindVertexArray(this.map.square);                  // (the ground's square: every program here has its one corner in the same slot)
    if (u.uLook) { gl.uniform4f(u.uLook, look.x, look.y, look.w, look.h); gl.uniform2fv(u.uRight, this.map.right); gl.uniform2fv(u.uUp, this.map.up); gl.uniform2fv(u.uMiddle, d.middle); gl.uniform1f(u.uTime, look.time); }
    set?.(u);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  use(slot, texture, where) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + slot); gl.bindTexture(gl.TEXTURE_2D, texture); if (where) gl.uniform1i(where, slot); }

  /** Somewhere to draw to before the camera's effects, and the ever smaller copies for the glow. */
  target(light) {
    const gl = this.gl, w = this.map.canvas.width, h = this.map.canvas.height;
    const at = `${w}x${h}${light ? ' light' : ''}`;
    if (this.at === at) return;
    this.at = at;
    for (const s of this.steps) { gl.deleteFramebuffer(s.frame); gl.deleteTexture(s.texture); if (s.depth) gl.deleteRenderbuffer(s.depth); }
    this.steps = [];
    const make = (w, h, stencil) => {
      const s = { w, h, frame: gl.createFramebuffer(), texture: gl.createTexture() };
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, s.texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, this.deep && !light ? gl.RGBA16F : gl.RGBA8, w, h);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
      gl.bindFramebuffer(gl.FRAMEBUFFER, s.frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, s.texture, 0);
      if (stencil) {
        gl.bindRenderbuffer(gl.RENDERBUFFER, s.depth = gl.createRenderbuffer()); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, w, h);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, s.depth);
      }
      return s;
    };
    this.steps.push(make(w, h, true));
    for (let i = 0, a = w, b = h; i < 11; i++) {
      if (i < 6) { a = Math.max(1, a >> 1); b = Math.max(1, b >> 1); if (Math.min(a, b) < 4) break; this.steps.push(make(a, b)); }
    }
    this.wide = this.steps.slice(1, -1).map(s => make(s.w, s.h));       // the way back up
    this.small = this.steps.slice(1);
    this.steps.push(...this.wide);
  }

  /** look: as mapdraw's, with sky (sky() above), and light: true on a machine that cannot keep up. */
  draw(look) {
    const { gl, map, data: d } = this, W = map.canvas.width, H = map.canvas.height, m = this.mood, k = look.sky;
    const view = map.view(look), w = W / 2 / look.scale, h = H / 2 / look.scale, seen = { ...look, w, h };
    this.target(look.light);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.steps[0].frame);
    gl.viewport(0, 0, W, H); gl.clearColor(0.055, 0.10, 0.07, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);

    // ---- what moves, in the order it is drawn
    this.used = 0; this.clip = [look.x - w, look.x + w, look.y - h, look.y + h];
    const runs = [];
    for (const e of d.effects) {
      const from = this.used;
      this.effect(e, look.time, k);
      if (this.used > from) runs.push([map.starts[e.before], from, this.used]);
    }
    const last = this.used;
    for (const kind of ['cloud', 'petal']) for (const p of this.drift) if (p.kind === kind) {
      const [x, y] = this.seen(p.x + p.rect[0], p.y + p.rect[1]), { right: r, up: u } = d;
      if (kind === 'cloud') this.bit(p.sprite, x, y, r[0] * p.size, u[0] * p.size, r[1] * p.size, u[1] * p.size, 1, 1, 1, 0.16, true);
      else this.bit(p.sprite, x, y, 1, 0, 0, 1, 1, 0.96, 0.82, 0.85, true);
    }
    this.flies(look, h);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bits); gl.bufferData(gl.ARRAY_BUFFER, this.room.subarray(0, this.used * FLOATS), gl.STREAM_DRAW);
    const sun = k.light.map(v => v * SUN), how = { light: sun, gust: k.broken, live: 1 }, bits = (from, to) => map.list(from, to, look, { ...how, vao: this.bitsVao });
    let done = 0;
    const upTo = n => {
      while (runs.length && runs[0][0] <= n) { const [at, from, to] = runs.shift(); map.list(done, at, look, how); bits(from, to); done = Math.max(done, at); }
      map.list(done, n, look, how); done = Math.max(done, n);
    };

    upTo(map.split);
    map.ground(look, sun);
    map.waterLight(look, k.day, k.light);
    map.pulses(look, k.day);
    upTo(map.starts[d.shadows]);
    // ---- the shadows: where two cross it is no darker
    if (k.dark > 0.01) {
      const { p, u } = this.shadow;
      gl.useProgram(p); gl.bindVertexArray(this.shadowVao);
      gl.enable(gl.BLEND); gl.blendFunc(gl.DST_COLOR, gl.ZERO);
      gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.NOTEQUAL, 1, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
      gl.uniform4fv(u.uView, view); gl.uniform2f(u.uSun, k.sun[0], k.sun[1] * Math.hypot(...d.up)); gl.uniform1f(u.uDark, k.dark);
      this.use(0, map.pictures, u.uAtlas);
      gl.drawArrays(gl.TRIANGLES, 0, this.shadows);
      gl.disable(gl.STENCIL_TEST);
    }
    upTo(map.count);
    bits(last, this.used);
    // ---- the lamps
    if (d.lights?.length) {
      const { p, u } = this.lamp;
      gl.useProgram(p); gl.bindVertexArray(map.square); gl.enable(gl.BLEND); gl.blendFunc(gl.DST_COLOR, gl.ONE);
      gl.uniform4fv(u.uView, view); gl.uniform2fv(u.uRight, map.right); gl.uniform2fv(u.uUp, map.up);
      for (const [x, y, reach, full, r, g, b, strong] of d.lights) { gl.uniform4f(u.uLamp, x, y, reach, full); gl.uniform3f(u.uColour, r * strong / sun[0], g * strong / sun[1], b * strong / sun[2]); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    }

    // ---- the air. From high up there is less of it: it is the air round someone standing there.
    const high = smooth(clamp01((h - 8) / 18));
    {
      gl.enable(gl.BLEND); gl.blendFunc(gl.DST_COLOR, gl.SRC_COLOR);      // twice what is there times what is drawn
      const near = this.digs.map(e => [...e.ground, e.small ? 1.8 : 3.4, Math.hypot(e.at[0] - look.x, e.at[1] - look.y)]).sort((a, b) => a[3] - b[3]).slice(0, 8).flatMap(([x, y, r]) => [x, y, r, 0]);
      while (near.length < 32) near.push(0);
      this.full(this.land, seen, u => {
        this.use(0, this.clouds, u.uClouds);
        gl.uniform4fv(u.uEnds, this.ends); gl.uniform4f(u.uShade, ...m.shade, m.shadeAmount * mix(0.3, 1, k.day)); gl.uniform4f(u.uSun, ...m.sun, m.sunAmount * k.day); gl.uniform4fv(u['uSpots[0]'], near);
      });
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      this.full(this.air, seen, u => {
        this.use(0, this.clouds, u.uClouds); this.use(1, this.beams, u.uBeams);
        gl.uniform4f(u.uHaze, ...m.haze.map((v, i) => v * k.light[i]), m.hazeAmount * mix(1, 0.45, high));
        gl.uniform4f(u.uRays, ...m.rays.map((v, i) => v * k.light[i]), m.rayAmount * clamp01((k.daylight - 0.80) * 8) * mix(1, 0.3, high));
        gl.uniform1f(u.uBelow, m.hazeBelow); gl.uniform2f(u.uSlant, k.sun[0], k.sun[1] * Math.hypot(...d.up) - 1); gl.uniform4fv(u.uEnds, this.ends);
      });
    }
    gl.disable(gl.BLEND);

    // ---- the camera's effects
    const bloom = look.light || !this.deep ? 0 : m.bloom, job = (to, n, from, wide, dx, dy) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.frame); gl.viewport(0, 0, to.w, to.h);
      this.full(this.glow, seen, u => { gl.uniform1i(u.uJob, n); this.use(0, from, u.uFrom); this.use(1, wide || from, u.uWide); gl.uniform2f(u.uStep, dx, dy); });
    };
    let lit = this.steps[0].texture;
    if (bloom > 0) {
      const s = this.small;
      s.forEach((to, i) => { const from = i ? s[i - 1] : this.steps[0]; job(to, i ? 1 : 0, from.texture, null, 1 / from.w, 1 / from.h); });
      lit = s[s.length - 1].texture;
      for (let i = s.length - 2; i >= 0; i--) { job(this.wide[i], 2, s[i].texture, lit, 0.5 / s[i + 1].w, 0.5 / s[i + 1].h); lit = this.wide[i].texture; }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
    const dim = k.night * 0.75;                             // in the dark the sky's own colour is enough
    this.full(this.grade, seen, u => {
      this.use(0, this.steps[0].texture, u.uFrom); this.use(1, lit, u.uGlow);
      gl.uniform3fv(u.uTint, mix3(m.tint, [1, 1, 1], dim)); gl.uniform3fv(u.uDarks, mix3(m.darks, [0.5, 0.5, 0.5], dim)); gl.uniform3fv(u.uBrights, mix3(m.brights, [0.5, 0.5, 0.5], dim));
      gl.uniform4f(u.uGrade, 1 + m.contrast / 100, 1 + m.saturation / 100, m.vignette, bloom);
    });
    gl.bindVertexArray(null);
  }
}
