// Draws a planet as the game does. The ground is a port of Shaders/GroundBlend.shader (without what an element does to it), the wind of
// Shaders/FoliageSway.shader, the light and mist on water of Shaders/WaterLight.shader: change them together. Everything else is one long list of flat pictures, already in the game's order
// (Tests/MapViewerExport.cs), cut from one atlas.
// Lit by one even white light; mapair.js adds the game's own light, its air and its weather.

export const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArray;
`;
const THING_VERT = HEAD + `
in vec2 aPos; in vec2 aUv; in vec4 aTint; in vec4 aRect; in vec4 aFoot;     // aRect: its place in the atlas; aFoot: its foot on the ground, its way across, 1 = sways
uniform vec4 uView; uniform vec2 uSway; uniform float uTime; uniform vec4 uGround;
in float aId, aKind; uniform float uGust, uLive; flat out float vId, vLit;      // aKind: 0 lit, 1 sways, 2 shines by itself, 3 shines and moves (mapair.js draws it)
 flat out vec4 vRect; out vec2 vUv; out vec4 vTint;
void main() {
  vec2 at = aPos;
  if (aFoot.w > 0.0) {
    // the shader's phase goes by where its foot and this corner are on the ground plane
    float phase = uTime * uSway.y + (aFoot.x + aFoot.y + aFoot.z * 0.3) * 0.7;
    float top = 1.0 - aUv.y;
    at.x += ((sin(phase) + 0.4 * sin(phase * 2.3)) * (1.0 + 2.5 * uGust) + sin(uTime * 7.0 + aFoot.x * 2.0) * 1.5 * uGust) * uSway.x * top * top * aFoot.w;
  }
  vUv = aUv; vTint = aTint; vRect = aRect; vId = aId; vLit = aKind < 2.0 ? 1.0 : 0.0;
  gl_Position = aKind == 3.0 && uLive > 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(at * uView.xy + uView.zw, 0.0, 1.0);
}`;
const THING_FRAG = HEAD + `
flat in vec4 vRect; flat in float vId, vLit; uniform vec3 uLight; in vec2 vUv; in vec4 vTint; out vec4 o;
uniform sampler2D uAtlas; uniform float uFlash;
void main() {
  vec2 way = vRect.zw, x = dFdx(vUv) * way, y = dFdy(vUv) * way;
  vec4 t = textureGrad(uAtlas, vRect.xy + vec2(vUv.x > 1.0 || vUv.x < 0.0 ? fract(vUv.x) : vUv.x, vUv.y) * way, x, y);      // a stem goes round and round
  vec3 rgb = min(t.rgb * vTint.rgb * mix(vec3(1.0), uLight, vLit), vec3(t.a));
  if (uFlash == vId) rgb = mix(rgb, vec3(1.0, 0.25, 0.8) * t.a, 0.5);
  o = vec4(rgb, t.a) * vTint.a;
}`;
const GROUND_VERT = HEAD + `
in vec2 aAt; uniform vec4 uQuad; uniform vec2 uMiddle, uRight, uUp; uniform vec4 uView; out vec2 vWorld;
void main() {
  vec2 p = uQuad.xy + aAt * uQuad.zw;
  vWorld = p + uMiddle;
  gl_Position = vec4(vec2(dot(p, uRight), dot(p, uUp)) * uView.xy + uView.zw, 0.0, 1.0);
}`;
const GROUND_FRAG = HEAD + `
in vec2 vWorld; out vec4 o;
uniform sampler2D uA, uB, uC; uniform sampler2DArray uArt, uDice; uniform ivec2 uFrom[6]; uniform vec4 uRect; uniform vec2 uMiddle, uRight, uUp; uniform float uTime, uFlash; uniform vec3 uLight; uniform int uBare;       // uBare: one bit to a kind that is hidden
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
// The same noise with its dice thrown beforehand (dice() below): the sine of such large numbers comes out differently on every graphics card.
float die(ivec2 i, int k) { return texelFetch(uDice, ivec3((i - uFrom[k]) & 511, k), 0).r; }
float still(vec2 p, int k) {
  vec2 f = fract(p); ivec2 i = ivec2(floor(p)); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(die(i, k), die(i + ivec2(1, 0), k), f.x), mix(die(i + ivec2(0, 1), k), die(i + ivec2(1, 1), k), f.x), f.y);
}
void main() {
  vec2 world = vWorld;
  vec2 warp = vec2(still(world * 1.3, 0), still(world * 1.3 + 17.0, 0)) - 0.5;
  warp += (vec2(still(world * 4.1 + 5.0, 1), still(world * 4.1 + 29.0, 1)) - 0.5) * 0.35;
  vec2 at = (world + warp * 0.7 - uMiddle - uRect.xy) / uRect.zw;
  vec4 a = textureLod(uA, at, 0.0), b = textureLod(uB, at, 0.0);
  float w[8] = float[8](a.r, a.g, a.b, a.a, b.r, b.g, b.b, textureLod(uC, at, 0.0).r);
  int best = 5, second = 5; float top = -1.0, next = -1.0;
  for (int k = 0; k < 8; k++) {
    float v = w[k] > 0.0 ? w[k] + (still(world * 2.6 + float(k) * 13.0, 2) - 0.5) * 0.16 * step(0.001, w[k]) : 0.0;
    if (v > top) { next = top; second = best; top = v; best = k; }
    else if (v > next) { next = v; second = k; }
  }
  vec2 uv = world / 8.0, level = vec2(dot(world, uRight), dot(world, uUp)) / 8.0;       // level: along the screen, so the waves lie level
  vec2 dx = dFdx(uv), dy = dFdy(uv), lx = dFdx(level), ly = dFdy(level);
  if (best == 0) { uv = level + vec2(uTime * 0.012, sin(uTime * 0.5 + world.x) * 0.006); dx = lx; dy = ly; }
  uv.y = -uv.y; dx.y = -dx.y; dy.y = -dy.y;                          // (pictures are kept from the top down here)
  vec3 c = textureGrad(uArt, vec3(uv, float(best)), dx, dy).rgb;
  if (best == 0) c *= mix(vec3(1.22, 1.12, 1.02), vec3(0.70, 0.84, 0.94), smoothstep(0.62, 0.98, a.r + (still(world * 1.7, 3) - 0.5) * 0.12));
  if (best == 7) {
    float gleam = noise(vec2(world.x * 0.9 + uTime * 0.10, world.y * 1.8 - uTime * 0.06));
    c = mix(c, vec3(0.66, 0.56, 0.48), smoothstep(0.70, 0.76, gleam) * 0.55);
  }
  float margin = top - next;
  if (best == 7) c *= 1.0 - 0.30 * step(margin, 0.16) * step(0.05, next);
  else if (next > 0.05 && second > best && second != 7) {
    if (best == 0) c = mix(c, vec3(0.80, 0.96, 0.98), step(margin, 0.22 + 0.06 * sin(uTime * 1.6 + world.x * 2.0 + world.y * 2.0)) * 0.9);
    else if (!(best >= 5 && second >= 5)) c *= 1.0 - 0.16 * step(margin, 0.09);
  }
  c *= 0.92 + 0.16 * still(world * 0.16 + 3.0, 4);
  c = mix(c, c * vec3(0.90, 1.02, 0.86), clamp(still(world * 0.09 + 41.0, 5) * 2.0 - 0.8, 0.0, 1.0));
  c = mix(c, c * vec3(0.50, 0.66, 0.72), smoothstep(0.1, 0.9, b.a));
  if ((uBare >> best & 1) == 1) c = vec3(0.36, 0.37, 0.41);
  if (uFlash == float(best)) c = mix(c, vec3(1.0, 0.25, 0.8), 0.5);
  o = vec4(c * uLight, 1.0);
}`;

// The sheet over the water (WorldWater.cs). Its pictures are kept from the bottom up, as Unity has them.
const WATER_FRAG = HEAD + `
in vec2 vWorld; out vec4 o;
uniform sampler2D uA, uNet, uGlints, uClouds; uniform vec4 uRect; uniform vec2 uMiddle, uRight, uUp; uniform vec3 uMood, uSky; uniform float uTime;       // uMood: glitter, mist, daylight
vec4 over(vec4 under, vec3 colour, float a) { return vec4(colour * a + under.rgb * (1.0 - a), a + under.a * (1.0 - a)); }
void main() {
  float t = uTime, water = texture(uA, (vWorld - uMiddle - uRect.xy) / uRect.zw).r;
  vec2 level = vec2(dot(vWorld, uRight), dot(vWorld, uUp)), p = level * vec2(1.0, 1.7) / 5.5, q = level / 7.0;
  float web = min(texture(uNet, p + vec2(0.020, 0.013) * t).r, texture(uNet, p * 0.83 + vec2(-0.017, 0.021) * t + 0.37).r);
  float cloud = texture(uClouds, (vWorld - vec2(0.75, -0.30) * t) / 34.0, 3.0).r;
  float stroke = texture(uGlints, q + vec2(0.006, 0.0) * t).r;
  float a = texture(uClouds, (level * vec2(0.6, 1.5) - vec2(0.30, 0.04) * t) / 15.0, 2.0).r;
  float b = texture(uClouds, (level * vec2(0.5, 1.2) + vec2(0.17, 0.05) * t) / 24.0 + 0.4, 2.0).r;
  if (water < 0.02) discard;
  float inside = smoothstep(0.62, 0.74, water), shallow = 1.0 - smoothstep(0.86, 0.99, water);
  vec4 c = over(vec4(0.0), vec3(0.72, 0.98, 1.00), smoothstep(0.80, 0.86, web) * inside * mix(0.45, 1.0, shallow) * 0.38 * uMood.z);
  float wink = smoothstep(0.50, 0.95, sin(t * 1.5 + stroke * 40.0 + dot(floor(q * 3.0), vec2(1.7, 2.9))));
  float sunny = mix(0.12, 1.0, 1.0 - smoothstep(0.40, 0.58, cloud));
  c = over(c, vec3(1.00, 0.98, 0.88), step(0.15, stroke) * wink * sunny * inside * uMood.x * 0.80 * uMood.z);
  float bank = smoothstep(0.46, 0.80, a * 0.6 + b * 0.4) * smoothstep(0.15, 0.95, water);
  o = over(c, vec3(0.90, 0.97, 1.00), bank * 0.55 * uMood.y);
  o.rgb *= mix(vec3(1.0), uSky, 0.8);
}`;

// Pulses of old light in the joints of the stone floor (Shaders/StonePulse.shader).
const PULSE_FRAG = HEAD + `
in vec2 vWorld; out vec4 o;
uniform sampler2D uA, uTraces, uClouds; uniform vec4 uRect, uPulses[16]; uniform vec2 uMiddle; uniform float uBright;       // uPulses: where it set out, how far it has come, how far it goes
void main() {
  float stone = smoothstep(0.55, 0.75, texture(uA, (vWorld - uMiddle - uRect.xy) / uRect.zw).a), trace = min(1.0, texture(uTraces, vWorld / 8.0, -0.7).r * 1.3) * stone;
  float ragged = (texture(uClouds, vWorld / 9.0, 3.0).r - 0.5) * 3.0, alive = smoothstep(0.34, 0.50, texture(uClouds, vWorld / 21.0 + 0.31, 3.0).r), lit = 0.0, head = 0.0;
  for (int k = 0; k < 16; k++) {
    vec4 p = uPulses[k]; vec2 off = abs(vWorld - uMiddle - p.xy);
    float way = off.x + off.y, behind = p.z - way - ragged, here = smoothstep(0.0, 0.25, behind) * (1.0 - smoothstep(p.w * 0.45, max(p.w, 0.001), way)) * step(0.001, p.w);
    lit = max(lit, here * exp(-max(behind, 0.0) / 2.6)); head = max(head, here * exp(-max(behind, 0.0) * 1.8));
  }
  float a = trace * lit * alive * uBright;
  o = vec4(mix(vec3(0.42, 1.00, 0.90), vec3(0.86, 1.00, 0.97), head) * a, a * 0.7);
}`;

/** For each scale the ground's noise is used at: how many steps to a unit, and the least that is added to it. */
const SCALES = [[1.3, 0], [4.1, 5], [2.6, 0], [1.7, 0], [0.16, 3], [0.09, 41]];
/** hash() at the 512 x 512 whole numbers round a planet, for each scale. from: where each begins. */
function dice(x, y) {
  const f = Math.fround, out = new Float32Array(512 * 512 * SCALES.length), from = [];
  let n = 0;
  for (const [scale, plus] of SCALES) {
    const x0 = Math.floor(x * scale + plus) - 2, y0 = Math.floor(y * scale + plus) - 2;
    from.push(x0, y0);
    for (let j = 0; j < 512; j++) for (let i = 0; i < 512; i++) {
      const s = f(f(Math.sin(f(f(x0 + i) * f(127.1) + f(f(y0 + j) * f(311.7))))) * f(43758.5453));
      out[n++] = s - Math.floor(s);
    }
  }
  return { out, from };
}

export const KINDS = ['Water', 'Sand', 'Dirt', 'Stone', 'Path', 'Grass', 'Meadow', 'Mud'];
export const FLOATS = 18;

export class MapRenderer {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This browser has no WebGL 2.');
    this.canvas = canvas;
    this.things = this.program(THING_VERT, THING_FRAG);
    this.floor = this.program(GROUND_VERT, GROUND_FRAG);
    this.sheet = this.program(GROUND_VERT, WATER_FRAG); this.pulse = this.program(GROUND_VERT, PULSE_FRAG);
    this.square = gl.createVertexArray();
    gl.bindVertexArray(this.square);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.none = this.control({ w: 1, h: 1 }, new Uint8Array(4));
  }

  /** What each number of a thing's corner is, for the buffer now bound. */
  layout() {
    const gl = this.gl;
    let from = 0;
    for (const [name, wide] of [['aPos', 2], ['aUv', 2], ['aTint', 4], ['aRect', 4], ['aFoot', 4], ['aId', 1], ['aKind', 1]]) {
      gl.enableVertexAttribArray(this.things.at[name]); gl.vertexAttribPointer(this.things.at[name], wide, gl.FLOAT, false, FLOATS * 4, from * 4); from += wide;
    }
  }

  program(vert, frag) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    if (/\baAt;/.test(vert)) gl.bindAttribLocation(p, 0, 'aAt');          // several programs draw the same square
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const at = {}, u = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i++) { const n = gl.getActiveAttrib(p, i).name; at[n] = gl.getAttribLocation(p, n); }
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
    return { p, at, u };
  }

  /** Which ground is where: one byte to a kind, rows from the bottom up. */
  control({ w, h }, bytes) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    return t;
  }

  /** data: map.json. controls: for each ground { a, b, c } as bytes. */
  load(data, controls) {
    const gl = this.gl;
    this.data = data;
    // The file rounds these. That far from the world's middle the water would lie a tenth of a unit off, so: a square turn, seen from 30 degrees up.
    const long = Math.hypot(...data.right);
    this.right = data.right.map(v => v / long); this.up = [-this.right[1] / 2, this.right[0] / 2];
    this.grounds = data.grounds.map((g, i) => ({ area: g.area, rect: g.rect, quad: g.quad || g.rect, a: this.control(g.a, controls[i].a), b: this.control(g.b, controls[i].b), c: g.c ? this.control(g.c, controls[i].c) : this.none }));
    const size = data.things.reduce((n, t) => n + (Array.isArray(t) ? 6 : (t.at.length / 8 - 1) * 6), 0);
    const v = new Float32Array(size * FLOATS);
    let n = 0;
    this.split = 0; this.starts = [];                       // starts: at which corner each thing begins
    const thrown = dice(data.middle[0] + Math.min(...data.grounds.map(g => g.rect[0])), data.middle[1] + Math.min(...data.grounds.map(g => g.rect[1])));
    this.from = thrown.from;
    this.dice ||= gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.dice);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.R32F, 512, 512, SCALES.length, 0, gl.RED, gl.FLOAT, thrown.out);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, gl.NEAREST);
    const [rx, ry] = data.right, [ux, uy] = data.up, det = rx * uy - ry * ux;
    data.things.forEach((t, index) => {
      if (index === data.under) this.split = n;
      this.starts.push(n);
      const line = Array.isArray(t), s = data.sprites[line ? t[0] : t.sprite];
      const rect = [s.x / data.atlas.w, s.y / data.atlas.h, s.w / data.atlas.w, s.h / data.atlas.h];
      const put = (x, y, tu, tv, tint, foot) => { v.set([x, y, tu, tv, ...tint, ...rect, ...foot, line ? t[0] : t.sprite, line ? t[11] : 0], n * FLOATS); n++; };
      if (!line) {                                                     // a length of vine: pairs of corners, below and above
        const c = i => [t.at[i * 4], t.at[i * 4 + 1], t.at[i * 4 + 2], 1 - t.at[i * 4 + 3]];
        for (let i = 0; i + 3 < t.at.length / 4; i += 2) for (const k of [0, 1, 3, 0, 3, 2]) put(...c(i + k), t.tint, [0, 0, 0, 0]);
        return;
      }
      const [, x, y, xx, xy, yx, yy, r, g, b, a, kind] = t;
      // the foot's place on the ground, back from where it is seen
      const fx = (x * uy - y * ry) / det + data.middle[0], fy = (y * rx - x * ux) / det + data.middle[1];
      const x0 = -s.px / s.ppu, x1 = (s.w - s.px) / s.ppu, y0 = -s.py / s.ppu, y1 = (s.h - s.py) / s.ppu;
      for (const [lx, ly, tu, tv] of [[x0, y0, 0, 1], [x1, y0, 1, 1], [x1, y1, 1, 0], [x0, y0, 0, 1], [x1, y1, 1, 0], [x0, y1, 0, 0]])
        put(x + xx * lx + yx * ly, y + xy * lx + yy * ly, tu, tv, [r, g, b, a], kind === 1 ? [fx, fy, fx + rx * (xx * lx), Math.abs(xx)] : [0, 0, 0, 0]);
    });
    if (data.under >= data.things.length) this.split = n;
    this.starts.push(n);
    this.count = n;
    if (this.vao) gl.deleteVertexArray(this.vao);
    gl.bindVertexArray(this.vao = gl.createVertexArray());
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer = gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    this.layout();
    gl.bindVertexArray(null);
  }

  /** Sharp at a slant too: the game forces this on every picture (its quality settings). */
  slant(kind) {
    const gl = this.gl, e = gl.getExtension('EXT_texture_filter_anisotropic');
    if (e) gl.texParameterf(kind, e.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(9, gl.getParameter(e.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  }

  /** The atlas, a canvas. The gap round each picture is as wide as one pixel of the smallest copy kept, so none runs into the next. */
  atlas(canvas) {
    const gl = this.gl;
    this.pictures ||= gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.pictures);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 5);
    this.slant(gl.TEXTURE_2D);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  /** pictures: KINDS -> canvas or bitmap of 1024 x 1024 (or nothing, where the planet has none). */
  surfaces(pictures) {
    const gl = this.gl, size = 1024;
    gl.activeTexture(gl.TEXTURE0);
    if (!this.art) {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.art = gl.createTexture());
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 11, gl.RGBA8, size, size, KINDS.length);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      this.slant(gl.TEXTURE_2D_ARRAY);
    }
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.art);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    KINDS.forEach((k, i) => { if (pictures[k]) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, pictures[k]); });
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  }

  /** The light and mist on water: { net, glints, clouds: pictures, moods: area -> AreaMood } (water.py). */
  water({ net, glints, clouds, traces, moods }) { this.moods = moods; this.traces = this.grey(traces); this.over = [net, glints, clouds].map(picture => this.grey(picture)); }

  /** A repeating grey picture, kept from the bottom up. */
  grey(picture) {
      const gl = this.gl, t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      const c = document.createElement('canvas'); c.width = picture.width; c.height = picture.height;
      const x = c.getContext('2d'); x.translate(0, c.height); x.scale(1, -1); x.drawImage(picture, 0, 0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST);
      this.slant(gl.TEXTURE_2D); gl.generateMipmap(gl.TEXTURE_2D);
      return t;
  }

  view(look) { const sx = 2 * look.scale / this.canvas.width, sy = 2 * look.scale / this.canvas.height; return [sx, sy, -look.x * sx, -look.y * sy]; }

  /** Things, from one corner in the list to another. how: the sky's light, how hard the wind blows, live: leave out what mapair.js moves; vao: another list. */
  list(from, to, look, how = {}) {
    if (to <= from) return;
    const gl = this.gl, { p, u } = this.things;
    gl.useProgram(p); gl.bindVertexArray(how.vao || this.vao);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.pictures);
    gl.uniform1i(u.uAtlas, 0); gl.uniform4fv(u.uView, this.view(look)); gl.uniform2fv(u.uSway, this.data.sway); gl.uniform1f(u.uTime, look.time);
    gl.uniform3fv(u.uLight, how.light || [1, 1, 1]); gl.uniform1f(u.uGust, how.gust || 0); gl.uniform1f(u.uLive, how.live || 0);
    gl.uniform1f(u.uFlash, look.flash ?? -1);
    gl.drawArrays(gl.TRIANGLES, from, to - from);
  }

  ground(look, light = [1, 1, 1]) {
    const gl = this.gl, { p, u } = this.floor;
    gl.useProgram(p); gl.bindVertexArray(this.square); gl.disable(gl.BLEND);
    gl.uniform2fv(u.uMiddle, this.data.middle); gl.uniform2fv(u.uRight, this.right); gl.uniform2fv(u.uUp, this.up); gl.uniform4fv(u.uView, this.view(look));
    gl.uniform1f(u.uTime, look.time); gl.uniform1f(u.uFlash, look.flashGround ?? -1); gl.uniform3fv(u.uLight, light); gl.uniform1i(u.uBare, this.bare || 0);
    gl.uniform1i(u.uA, 0); gl.uniform1i(u.uB, 1); gl.uniform1i(u.uC, 2); gl.uniform1i(u.uArt, 3); gl.uniform1i(u.uDice, 4); gl.uniform2iv(u['uFrom[0]'], this.from);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.dice);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.art);
    for (const g of this.grounds) {
      [g.a, g.b, g.c].forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
      gl.uniform4fv(u.uRect, g.rect); gl.uniform4fv(u.uQuad, g.quad);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  /** The light and mist on water. day: how light it is, 0 to 1; sky: the colour of its light (WorldAir.Water). */
  waterLight(look, day = 1, sky = [1, 1, 1]) {
    if (!this.over || this.bare & 1) return;                // (no water, no light on it)
    const gl = this.gl, { p, u } = this.sheet, d = this.data;
    gl.useProgram(p); gl.bindVertexArray(this.square); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform2fv(u.uMiddle, d.middle); gl.uniform2fv(u.uRight, this.right); gl.uniform2fv(u.uUp, this.up); gl.uniform4fv(u.uView, this.view(look)); gl.uniform1f(u.uTime, look.time);
    gl.uniform1i(u.uA, 0); gl.uniform1i(u.uNet, 1); gl.uniform1i(u.uGlints, 2); gl.uniform1i(u.uClouds, 3); gl.uniform3fv(u.uSky, sky);
    this.over.forEach((t, i) => { gl.activeTexture(gl.TEXTURE1 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
    gl.activeTexture(gl.TEXTURE0);
    for (const g of this.grounds) {
      const m = this.moods[g.area] || this.moods[d.planet] || { glitter: 0, mist: 0 };
      gl.bindTexture(gl.TEXTURE_2D, g.a);
      gl.uniform4fv(u.uRect, g.rect); gl.uniform4fv(u.uQuad, g.quad); gl.uniform3f(u.uMood, m.glitter, Math.min(1, m.mist * (1.6 - 0.6 * day)), day);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  /** Pulses of old light along the stone's joints, from the planet's old machines (WorldPulse.cs). */
  pulses(look, day) {
    const gl = this.gl, { p, u } = this.pulse, d = this.data, SPEED = 5.5, REACH = 15, now = [], wrap = (v, n) => ((v % n) + n) % n;
    if (!this.traces || !d.old || this.bare & 8) return;    // (nor pulses without the stone)
    for (const [x, y] of d.old) {
      const own = wrap((x + d.middle[0]) * 0.731 + (y + d.middle[1]) * 0.417, 1), come = wrap(look.time + own * 97, 15 + 11 * own) * SPEED;
      if (come < REACH + 8) now.push([Math.hypot(x * this.right[0] + y * this.right[1] - look.x, x * this.up[0] + y * this.up[1] - look.y), x, y, come, REACH]);
    }
    if (!now.length) return;
    const all = new Float32Array(64);
    now.sort((a, b) => a[0] - b[0]).slice(0, 16).forEach((v, i) => all.set(v.slice(1), i * 4));
    gl.useProgram(p); gl.bindVertexArray(this.square); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform2fv(u.uMiddle, d.middle); gl.uniform2fv(u.uRight, this.right); gl.uniform2fv(u.uUp, this.up); gl.uniform4fv(u.uView, this.view(look)); gl.uniform4fv(u['uPulses[0]'], all);
    gl.uniform1i(u.uA, 0); gl.uniform1i(u.uTraces, 1); gl.uniform1i(u.uClouds, 2);
    [this.traces, this.over[2]].forEach((t, i) => { gl.activeTexture(gl.TEXTURE1 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
    gl.activeTexture(gl.TEXTURE0);
    for (const g of this.grounds) {
      const m = this.moods[g.area] || this.moods[d.planet] || {};
      if (!m.pulses) continue;
      gl.bindTexture(gl.TEXTURE_2D, g.a);
      gl.uniform4fv(u.uRect, g.rect); gl.uniform4fv(u.uQuad, g.quad); gl.uniform1f(u.uBright, m.pulses * (1 - 0.2 * day));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  /** The plain map, without light, air or weather. look: { x, y: the middle of the view, scale: pixels to a unit, time, flash: a sprite's number or -1, flashGround } */
  draw(look) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0.055, 0.10, 0.07, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.list(0, this.split, look);
    this.ground(look);
    this.list(this.split, this.count, look);
    gl.bindVertexArray(null);
  }
}
