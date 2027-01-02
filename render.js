// Draws the quads of rig.js with WebGL, the way the game's rig shaders do (Shaders/RigSwatch*.shader),
// lit by one even white light. Gamma colour space, as the project is.
import { dot, add, mul } from './rig.js?v=872e1e5c93';

const DEPTH_RANGE = 4;          // Settings/RigSwatchDepth.mat
const FAR = 50;                 // the depth buffer covers this far either side of the creature's feet

const VERT = `#version 300 es
in vec3 aPos; in vec2 aUv; in vec3 aTint;
uniform vec3 uR, uU, uF; uniform vec4 uView;      // view: scale x, scale y, offset x, offset y
uniform vec4 uLocal;                               // picture 0..1 -> the pattern space of rust and veins (rigLocal)
out vec2 vUv, vLocal; out vec3 vTint; out float vDepth;
void main() {
  vUv = aUv; vTint = aTint; vLocal = aUv * uLocal.xy + uLocal.zw; vDepth = dot(aPos, uF);
  gl_Position = vec4(dot(aPos, uR) * uView.x + uView.z, dot(aPos, uU) * uView.y + uView.w, vDepth / ${FAR}.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 vUv, vLocal; in vec3 vTint; in float vDepth; out vec4 o;
uniform sampler2D uTex, uDepth;
uniform bool uUseDepth, uRecolor;
uniform float uAlpha, uScale, uNudge, uTime, uOvercharge, uFlash;
uniform vec4 uOn, uHue, uWidth, uShift, uSat, uVal;
uniform vec3 uNeutral, uCharge;

vec3 rgb2hsv(vec3 c) {
  vec4 p = c.g < c.b ? vec4(c.bg, -1.0, 2.0 / 3.0) : vec4(c.gb, 0.0, -1.0 / 3.0);
  vec4 q = c.r < p.x ? vec4(p.xyw, c.r) : vec4(c.r, p.yzx);
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-4)), d / (q.x + 1e-4), q.x);
}
vec3 hsv2rgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
vec3 recolor(vec3 rgb) {
  vec3 hsv = rgb2hsv(rgb);
  float coloured = smoothstep(0.12, 0.25, hsv.y) * smoothstep(0.1, 0.25, hsv.z);
  vec4 d = abs(fract(hsv.x - uHue + 0.5) - 0.5);
  vec4 w = (1.0 - smoothstep(uWidth * 0.6, uWidth + 0.0001, d)) * coloured * uOn;
  hsv.x = fract(hsv.x + dot(w, uShift) + 1.0);
  hsv.y = clamp(hsv.y * (1.0 + dot(w, uSat - 1.0)), 0.0, 1.0);
  hsv.z = hsv.z * (1.0 + dot(w, uVal - 1.0));
  vec3 c = hsv2rgb(hsv);
  float neutral = (1.0 - smoothstep(0.12, 0.25, hsv.y)) * smoothstep(0.3, 0.5, hsv.z) * (1.0 - clamp(dot(w, vec4(1.0)), 0.0, 1.0));
  c = mix(c, c * uNeutral, neutral);
  float form = dot(c, vec3(0.299, 0.587, 0.114));
  return mix(c, uCharge * (0.55 + 0.45 * form), uOvercharge * 0.8 * smoothstep(0.16, 0.5, form));
}
void main() {
  vec4 t = texture(uTex, vUv);                      // premultiplied, so the edges do not darken when scaled
  float a = t.a * uAlpha;
  gl_FragDepth = gl_FragCoord.z;
  if (uUseDepth) {
    if (a < 0.06) discard;
    vec3 dt = texture(uDepth, vUv).rgb;
    float dm = (dt.r * 255.0 * 256.0 + dt.g * 255.0) / 65535.0;
    gl_FragDepth = 0.5 + 0.5 * (vDepth + (dm - 0.5) * ${DEPTH_RANGE}.0 * uScale - uNudge) / ${FAR}.0;
  } else if (a < 0.002) discard;
  vec3 rgb = t.a > 0.0 ? t.rgb / t.a : vec3(0.0);
  if (uRecolor) rgb = recolor(rgb);
  rgb *= vTint;
  if (uRecolor) {
    if (uOvercharge > 0.0) {
      vec3 base = rgb;
      float pulse = 0.5 + 0.5 * sin(uTime * 5.0 + vLocal.y * 6.0);
      float spark = smoothstep(0.045, 0.0, abs(noise(vLocal * 7.0 + uTime * vec2(2.1, -1.4)) - 0.5));
      float bright = dot(base, vec3(0.299, 0.587, 0.114));
      rgb += uOvercharge * a * (base * (0.2 + 0.1 * pulse) + uCharge * spark * 0.45 * smoothstep(0.2, 0.55, bright));
      rgb = min(rgb, max(base * 1.08, vec3(0.02)));
    }
  }
  rgb = mix(rgb, vec3(1.0, 0.25, 0.8), uFlash);
  o = vec4(rgb * a, a);
}`;

export class Renderer {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error('This browser has no WebGL 2.');
    this.canvas = canvas;
    const shader = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = this.program = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    gl.useProgram(p);
    this.u = {};
    for (const n of ['uLocal', 'uR', 'uU', 'uF', 'uView', 'uTex', 'uDepth', 'uUseDepth', 'uRecolor', 'uAlpha', 'uScale', 'uNudge', 'uTime', 'uOvercharge', 'uFlash',
      'uOn', 'uHue', 'uWidth', 'uShift', 'uSat', 'uVal', 'uNeutral', 'uCharge']) this.u[n] = gl.getUniformLocation(p, n);
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    const aPos = gl.getAttribLocation(p, 'aPos'), aUv = gl.getAttribLocation(p, 'aUv'), aTint = gl.getAttribLocation(p, 'aTint');
    gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(aUv); gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(aTint); gl.vertexAttribPointer(aTint, 3, gl.FLOAT, false, 32, 20);
    gl.uniform1i(this.u.uTex, 0);
    gl.uniform1i(this.u.uDepth, 1);
    this.gray = this.texture({ width: 1, height: 1, data: new Uint8Array([128, 128, 128, 255]) }, false);
  }

  /**
   * source: an ImageBitmap, canvas or raw { width, height, data }. Depth maps are data: not premultiplied, no mipmaps.
   * WebGL ignores the premultiply setting for an ImageBitmap: a picture's bitmap must be made premultiplied.
   */
  texture(source, mips) {
    const gl = this.gl, t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, mips);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    if (source.data instanceof Uint8Array) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, source.width, source.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, source.data);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_NEAREST : gl.LINEAR);      // Unity's Bilinear
    if (mips) {
      gl.generateMipmap(gl.TEXTURE_2D);
      // without this a part seen at a slant (a wing, a blade) blurs until its outline is gone
      const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
      if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(16, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    }
    return t;
  }

  free(t) { if (t && t !== this.gray) this.gl.deleteTexture(t); }

  clear() {
    const gl = this.gl;
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  /**
   * box: the part of the canvas to draw in, in pixels from the top left. view: { ppu: pixels per unit, x, y: where the
   * creature's feet land in the box }. art: { sprites[i] = { tex, depth, w, h, px, py, ppu } }.
   */
  draw(quads, cam, view, box, art, look) {
    const gl = this.gl, u = this.u;
    gl.viewport(box.x, this.canvas.height - box.y - box.h, box.w, box.h);
    gl.useProgram(this.program);
    gl.uniform3fv(u.uR, cam.r); gl.uniform3fv(u.uU, cam.u); gl.uniform3fv(u.uF, cam.f);
    gl.uniform4f(u.uView, 2 * view.ppu / box.w, 2 * view.ppu / box.h, 2 * view.x / box.w - 1, 1 - 2 * view.y / box.h);
    gl.uniform1f(u.uTime, look.time || 0);
    const s = look.swatch;
    gl.uniform1f(u.uOvercharge, s ? s.overcharge : 0);
    if (s) {
      gl.uniform4fv(u.uOn, s.on); gl.uniform4fv(u.uHue, s.hue); gl.uniform4fv(u.uWidth, s.width); gl.uniform4fv(u.uShift, s.shift);
      gl.uniform4fv(u.uSat, s.sat); gl.uniform4fv(u.uVal, s.val); gl.uniform3fv(u.uNeutral, s.neutral.slice(0, 3)); gl.uniform3fv(u.uCharge, s.charge.slice(0, 3));
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (look.depth) { gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); }
    else gl.disable(gl.DEPTH_TEST);
    gl.uniform1i(u.uUseDepth, !!look.depth);

    const data = new Float32Array(48).fill(1);
    for (const q of quads) {
      const sp = art.sprites[q.sprite];
      if (!sp || !sp.tex) continue;
      const painted = look.painted?.has(q.part);                     // drawn in this colour by hand: its own picture, not recoloured
      const x0 = -sp.px / sp.ppu, x1 = (sp.w - sp.px) / sp.ppu, y0 = -sp.py / sp.ppu, y1 = (sp.h - sp.py) / sp.ppu;
      const corner = (i, lx, ly, tu, tv) => {
        const p = add(q.pos, add(mul(q.x, lx), mul(q.y, ly)));
        data.set([p[0], p[1], p[2], tu, tv], i * 8);
      };
      if (!q.mesh) {
      corner(0, x0, y0, 0, 1); corner(1, x1, y0, 1, 1); corner(2, x1, y1, 1, 0);
      corner(3, x0, y0, 0, 1); corner(4, x1, y1, 1, 0); corner(5, x0, y1, 0, 0);
      }
      gl.bufferData(gl.ARRAY_BUFFER, q.mesh || data, gl.STREAM_DRAW);
      if (q.mesh) gl.uniform4f(u.uLocal, 1, -1, 0, 1); else gl.uniform4f(u.uLocal, 2 * (x1 - x0), 2 * (y0 - y1), 2 * x0, 2 * y1);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, !q.flat && sp.depth || this.gray);          // (a flat sheet bent in 3D is where it is: no depth map)
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, painted ? sp.paint.tex : sp.tex);
      gl.uniform1i(u.uRecolor, !!s && !painted);
      gl.uniform1f(u.uAlpha, q.alpha);
      gl.uniform1f(u.uScale, q.mesh ? 1 : Math.hypot(...q.x));
      gl.uniform1f(u.uNudge, q.nudge || 0);
      gl.uniform1f(u.uFlash, look.flash === q.part ? 0.45 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, q.mesh ? q.count : 6);
    }
  }
}
