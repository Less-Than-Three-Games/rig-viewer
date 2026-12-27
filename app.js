import { camera, poseAt, resolve, advance, makeState, add, mul, sub, dot } from './rig.js';
import { Renderer } from './render.js';
import { cutSheet, partImage, canvasFor } from './sheet.js';
import * as store from './store.js';

const $ = id => document.getElementById(id);
const stage = $('stage'), canvas = $('view');
const DIRS = [['S', -135], ['SW', 180], ['W', 135], ['NW', 90], ['N', 45], ['NE', 0], ['E', -45], ['SE', -90]];
// ^ the camera looks toward +X +Y, so "toward the viewer" (S) is heading -135, and screen-right (E) is -45.

const app = { index: null, data: null, clip: null, time: 0, playing: true, speed: 1, yaw: -135, spin: false, all: false, zoom: 1, mine: true, swatch: null, flash: -1 };
let renderer, cam, art, layout, state, allStates, fit, loading = 0;

const json = async url => {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
};
const blobOf = async url => {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.blob();
};

function say(text) {
  $('msg').hidden = !text;
  $('msg').textContent = text || '';
}

// ---------------------------------------------------------------- loading

async function loadArt(data, base) {
  const sprites = await Promise.all(data.sprites.map(async s => {
    const bmp = await createImageBitmap(await blobOf(base + s.file), { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' });
    const tex = renderer.texture(bmp, true);
    let depth = null;
    if (s.depth) {
      const d = await createImageBitmap(await blobOf(base + s.depth), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      depth = renderer.texture(d, false);
      d.close();
    }
    return { ...s, tex, depth, image: bmp, placeholder: tex, placeholderImage: bmp };
  }));
  return { sprites, custom: new Map() };
}

function freeArt() {
  if (!art) return;
  for (const s of art.sprites) { renderer.free(s.placeholder); renderer.free(s.depth); }
  for (const c of art.custom.values()) renderer.free(c.tex);
}

function showArt() {
  for (const s of art.sprites) {
    const c = app.mine ? art.custom.get(s.cell) : null;
    s.tex = c ? c.tex : s.placeholder;
    s.image = c ? c.image : s.placeholderImage;
  }
}

async function choose(name) {
  const ticket = ++loading;
  $('info').textContent = `Loading ${name}…`;
  say('');
  const base = `data/${name}/`;
  const data = await json(base + 'rig.json');
  const next = await loadArt(data, base);
  const sheet = data.sheet ? await json(base + 'layout.json') : null;
  if (ticket !== loading) return;
  freeArt();
  art = next; app.data = data; layout = sheet; app.swatch = null; app.flash = -1;
  state = makeState(data);
  allStates = DIRS.map(() => makeState(data));
  for (const v of data.startVariants) wear(v);

  // the animation menu: the creature's formal set first, then whatever else it has
  const sel = $('clip');
  sel.innerHTML = '';
  const have = new Set(data.clips.map(c => c.state)), listed = new Set();
  const group = (label, items) => {
    const g = document.createElement('optgroup');
    g.label = label;
    for (const [text, value] of items) if (have.has(value)) { g.append(new Option(text, value)); listed.add(value); }
    if (g.children.length) sel.append(g);
  };
  for (const s of data.slots) group(s.slot, s.states.map(x => [x, x]));
  group('Fidgets', data.fidgets.map(f => [f.name, f.state]));
  group('Other', data.clips.filter(c => !listed.has(c.state)).map(c => [c.state, c.state]));
  setClip(have.has('Idle') ? 'Idle' : data.clips[0].state);

  $('swatch').innerHTML = '';
  $('swatch').append(new Option('Own colours', ''), ...data.swatches.map((s, i) => new Option(s.name, i)));
  const face = data.extras.face;
  $('face').hidden = !face;
  if (face) {
    $('face').innerHTML = '';
    $('face').append(new Option('Face: auto', ''));
    face.emotions.forEach((e, i) => { if (face.frames[i] >= 0) $('face').append(new Option(e, i)); });
  }
  const box = $('variants');
  box.innerHTML = '';
  for (const v of data.variants) {
    const label = document.createElement('label');
    label.className = 'check';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = state.variant[v.set]?.name === v.name;
    input.onchange = () => {
      if (input.checked) wear(v.name);
      else for (const s of [state, ...allStates]) delete s.variant[v.set];
    };
    label.append(input, `${v.set}: ${v.name}`);
    box.append(label);
  }
  $('template').hidden = !data.sheet;
  $('template').href = base + 'template.png';
  $('template').download = `${name}_template.png`;

  fit = measure();
  setZoom(1);
  app.mine = true;
  const saved = await store.load(name);
  if (ticket !== loading) return;
  if (saved?.length) await importFiles(saved, false);
  buttons();
  showArt();
  const url = new URL(location);
  url.searchParams.set('c', name);
  history.replaceState(null, '', url);
}

function wear(variant) {
  const v = app.data.variants.find(x => x.name === variant);
  if (v) for (const s of [state, ...allStates]) s.variant[v.set] = v;
}

function setClip(name) {
  app.clip = app.data.clips.find(c => c.state === name);
  app.time = 0;
  $('clip').value = name;
}

/** The space the creature takes at rest, over all headings: { w, h } in units and how high its middle sits. */
function measure() {
  const data = app.data, clip = data.clips.find(c => c.state === 'Idle') || data.clips[0];
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const [, yaw] of DIRS) {
    for (const q of resolve(data, poseAt(clip, 0), yaw, cam, makeState(data))) {
      const grow = p => { const x = dot(p, cam.r), y = dot(p, cam.u); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
      if (q.mesh) { for (let i = 0; i < q.mesh.length; i += 8) grow(q.mesh.subarray(i, i + 3)); continue; }
      const s = art.sprites[q.sprite];
      for (const lx of [-s.px / s.ppu, (s.w - s.px) / s.ppu])
        for (const ly of [-s.py / s.ppu, (s.h - s.py) / s.ppu]) {
          grow(add(q.pos, add(mul(q.x, lx), mul(q.y, ly))));
        }
    }
  }
  if (x0 > x1) return { w: 3, h: 3, mid: 0.8 };
  return { w: Math.max(-x0, x1) * 2, h: y1 - y0, mid: (y0 + y1) / 2 };
}

// ---------------------------------------------------------------- the artist's files

async function importFiles(files, keep = true) {
  const name = app.data.name, data = app.data, warnings = [], mine = art;
  let taken = 0;
  const put = (cell, image) => {
    const old = mine.custom.get(cell);
    if (old) renderer.free(old.tex);
    mine.custom.set(cell, { tex: renderer.texture(image, true), image });
    taken++;
  };
  const used = [];
  for (const file of files) {
    try {
      const base = file.name.replace(/\.png$/i, '').toLowerCase();
      const sprite = data.sprites.find(s => s.cell.split('/').pop().replace(/\.png$/i, '').toLowerCase() === base);
      if (sprite) {
        const image = await partImage(file);
        if (art !== mine) return;
        if (image.width !== sprite.w || image.height !== sprite.h)
          warnings.push(`${file.name} is ${image.width}×${image.height}; the game's is ${sprite.w}×${sprite.h}. It would break the pivot, so it was not used.`);
        else { put(sprite.cell, image); used.push(file); }
        continue;
      }
      if (!layout) throw new Error(`${name} has no template sheet.`);
      const result = await cutSheet(file, layout, (i, n) => { if (art === mine) $('info').textContent = `Cutting the sheet: ${i} of ${n}`; });
      if (art !== mine) return;
      for (const [cell, image] of result.images) put(cell, image);
      warnings.push(...result.warnings);
      if (result.images.size) used.push(file);
      if (result.blank) warnings.push(`${result.blank} empty boxes keep the placeholder art.`);
    } catch (e) {
      warnings.push(e.message || String(e));
    }
  }
  if (keep && used.length) {
    // a whole sheet replaces what was kept; single parts are added over it
    const before = (await store.load(name)) || [];
    const names = new Set(used.map(f => f.name));
    const sheets = used.some(f => !data.sprites.some(s => s.cell.endsWith('/' + f.name)));
    await store.save(name, [...(sheets ? [] : before.filter(f => !names.has(f.name))), ...used]);
  }
  if (keep) say([taken ? `Loaded ${taken} pictures.` : '', ...warnings, '(tap to close)'].filter(Boolean).join('\n'));
  app.mine = true;
  buttons();
  showArt();
}

function buttons() {
  const has = !!art?.custom.size;
  $('mine').disabled = $('forget').disabled = !has;
  $('mine').setAttribute('aria-pressed', has && app.mine);
  $('mine').textContent = !has || app.mine ? 'My art' : 'Placeholder';
}

// ---------------------------------------------------------------- drawing

const dpr = () => Math.min(window.devicePixelRatio || 1, 3);

function layoutCells() {
  const w = canvas.width, h = canvas.height;
  if (!app.all) return [{ x: 0, y: 0, w, h, yaw: app.yaw, state, label: '' }];
  const scaleWith = c => Math.min(w / c / fit.w, h / (8 / c) / fit.h);
  const cols = [2, 4, 8].reduce((a, b) => scaleWith(b) > scaleWith(a) ? b : a), rows = 8 / cols, cw = Math.floor(w / cols), ch = Math.floor(h / rows);
  return DIRS.map(([label, yaw], i) => ({ x: (i % cols) * cw, y: Math.floor(i / cols) * ch, w: cw, h: ch, yaw, state: allStates[i], label }));
}

function viewFor(cell) {
  const base = app.all ? Math.min(cell.w / fit.w, cell.h * 0.85 / fit.h) : Math.min(cell.w * 0.8 / fit.w, cell.h * 0.65 / fit.h);
  const ppu = base * app.zoom;
  return { ppu, x: cell.w / 2, y: cell.h / 2 + fit.mid * ppu };
}

let drawn = [];
let last = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000 || 0);
  last = now;
  const r = stage.getBoundingClientRect(), w = Math.round(r.width * dpr()), h = Math.round(r.height * dpr());
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  if (!app.data || !app.clip) return;

  if (app.spin) setYaw(app.yaw + 60 * dt, false);
  const clip = app.clip, length = clip.frames / clip.rate;
  if (app.playing) {
    app.time += dt * app.speed;
    if (clip.loop) app.time %= length;
    else if (app.time > length + 0.6) app.time = 0;                        // a one-off plays again after a moment
  }
  $('time').value = Math.round(Math.min(1, app.time / length) * 1000);
  const pose = poseAt(clip, app.time);
  if (app.playing) for (const s of app.all ? allStates : [state]) advance(app.data, pose, s, dt * app.speed);

  renderer.clear();
  drawn = [];
  const cells = layoutCells();
  label(cells);
  for (const cell of cells) {
    cell.state.face = state.face;
    const quads = resolve(app.data, pose, cell.yaw, cam, cell.state), view = viewFor(cell);
    renderer.draw(quads, cam, view, cell, art, { depth: app.data.depth, swatch: app.swatch, time: now / 1000, flash: app.flash });
    drawn.push({ cell, view, quads });
  }
  const dir = DIRS.reduce((a, b) => Math.abs(wrap(b[1] - app.yaw)) < Math.abs(wrap(a[1] - app.yaw)) ? b : a);
  $('info').textContent = `${app.data.name} · ${clip.state}${app.all ? '' : ` · facing ${dir[0]}`}${art.custom.size && app.mine ? ' · your art' : ''}`;
}

let labelled = '';
function label(cells) {
  const key = app.all ? cells.map(c => `${c.x},${c.y}`).join() : '';
  if (key === labelled) return;
  labelled = key;
  $('labels').innerHTML = '';
  if (app.all) for (const c of cells) {
    const s = document.createElement('span');
    s.textContent = c.label;
    s.style.left = `${(c.x + c.w / 2) / dpr()}px`;
    s.style.top = `${(c.y + c.h) / dpr() - 18}px`;
    $('labels').append(s);
  }
}

const wrap = a => ((a + 180) % 360 + 360) % 360 - 180;

function setYaw(yaw, stopSpin = true) {
  app.yaw = wrap(yaw);
  if (stopSpin) { app.spin = false; $('spin').setAttribute('aria-pressed', false); }
  $('yaw').value = app.yaw;
}

function setZoom(z) {
  app.zoom = Math.min(8, Math.max(0.4, z));
  $('zoom').value = Math.round(Math.log2(app.zoom) * 100 / 1.5);
}

function inMesh(m, x, y) {
  for (let i = 0; i < m.length; i += 24) {
    const p = [0, 8, 16].map(k => { const v = m.subarray(i + k, i + k + 3); return [dot(v, cam.r) - x, dot(v, cam.u) - y]; });
    const s = p.map((a, k) => { const b = p[(k + 1) % 3]; return a[0] * b[1] - a[1] * b[0]; });
    if (s.every(v => v >= 0) || s.every(v => v <= 0)) return true;
  }
  return false;
}

/** Which part is under a tap: the topmost one with paint there. */
function pick(px, py) {
  for (const { cell, view, quads } of drawn) {
    if (px < cell.x || py < cell.y || px >= cell.x + cell.w || py >= cell.y + cell.h) continue;
    const sx = (px - cell.x - view.x) / view.ppu, sy = (view.y - (py - cell.y)) / view.ppu;
    for (let i = quads.length - 1; i >= 0; i--) {
      const q = quads[i], s = art.sprites[q.sprite];
      if (q.mesh) { if (inMesh(q.mesh, sx, sy)) return q; continue; }
      const o = [dot(q.pos, cam.r), dot(q.pos, cam.u)], x = [dot(q.x, cam.r), dot(q.x, cam.u)], y = [dot(q.y, cam.r), dot(q.y, cam.u)];
      const det = x[0] * y[1] - x[1] * y[0];
      if (Math.abs(det) < 1e-6) continue;
      const dx = sx - o[0], dy = sy - o[1];
      const tx = Math.floor((dx * y[1] - dy * y[0]) / det * s.ppu + s.px), ty = Math.floor(s.h - ((x[0] * dy - x[1] * dx) / det * s.ppu + s.py));
      if (tx < 0 || ty < 0 || tx >= s.w || ty >= s.h) continue;
      let alpha;
      if (s.image.data) alpha = s.image.data[(ty * s.w + tx) * 4 + 3];
      else {
        const c = canvasFor(1, 1).getContext('2d');
        c.drawImage(s.image, tx, ty, 1, 1, 0, 0, 1, 1);
        alpha = c.getImageData(0, 0, 1, 1).data[3];
      }
      if (alpha < 20) continue;
      return q;
    }
  }
  return null;
}

// ---------------------------------------------------------------- controls

function wire() {
  for (const [label, yaw] of DIRS.slice().sort((a, b) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].indexOf(a[0]) - ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].indexOf(b[0]))) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => { setYaw(yaw); app.all = false; $('all').setAttribute('aria-pressed', false); };
    $('dirs').append(b);
  }
  $('creature').onchange = e => choose(e.target.value).catch(fail);
  $('clip').onchange = e => { setClip(e.target.value); app.playing = true; $('play').setAttribute('aria-pressed', true); };
  $('file').onchange = async e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) await importFiles(files); };
  $('mine').onclick = () => { app.mine = !app.mine; showArt(); buttons(); };
  $('forget').onclick = async () => {
    if (!confirm('Remove your pictures for this creature from this device?')) return;
    await store.forget(app.data.name);
    for (const c of art.custom.values()) renderer.free(c.tex);
    art.custom.clear();
    showArt(); buttons(); say('');
  };
  $('msg').onclick = () => say('');
  $('yaw').oninput = e => setYaw(+e.target.value);
  $('spin').onclick = () => { app.spin = !app.spin; $('spin').setAttribute('aria-pressed', app.spin); };
  $('all').onclick = () => { app.all = !app.all; $('all').setAttribute('aria-pressed', app.all); };
  $('play').onclick = () => { app.playing = !app.playing; $('play').setAttribute('aria-pressed', app.playing); };
  $('time').oninput = e => { app.playing = false; $('play').setAttribute('aria-pressed', false); app.time = e.target.value / 1000 * (app.clip.frames - (app.clip.loop ? 0 : 1)) / app.clip.rate; if (app.clip.loop) app.time = Math.min(app.time, (app.clip.frames - 0.01) / app.clip.rate); };
  $('speed').onchange = e => { app.speed = +e.target.value; };
  $('zoom').oninput = e => { app.zoom = 2 ** (e.target.value * 1.5 / 100); };
  // the game shows 11.25 units down the screen: at 1080p that is 96 screen pixels to the unit
  $('actual').onclick = () => { const cell = layoutCells()[0]; app.zoom = 96 / Math.min(cell.w * 0.8 / fit.w, cell.h * 0.65 / fit.h); $('zoom').value = Math.round(Math.log2(app.zoom) * 100 / 1.5); };
  $('bg').onchange = e => { stage.className = e.target.value; localStorage.setItem('rigviewer.bg', e.target.value); };
  const bg = localStorage.getItem('rigviewer.bg');
  if (bg) { $('bg').value = bg; stage.className = bg; }
  $('swatch').onchange = e => { app.swatch = e.target.value === '' ? null : app.data.swatches[+e.target.value]; };
  $('face').onchange = e => { state.face = e.target.value === '' ? null : +e.target.value; };

  // drag to turn, pinch or wheel to zoom, tap to name a part
  const pointers = new Map();
  let moved = 0, pinch = 0;
  stage.addEventListener('pointerdown', e => {
    if (e.target !== canvas) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved = pointers.size > 1 ? 100 : 0;
    pinch = 0;
  });
  stage.addEventListener('pointermove', e => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    moved += Math.abs(dx) + Math.abs(e.clientY - p.y);
    p.x = e.clientX; p.y = e.clientY;
    if (pointers.size === 1) { if (moved > 6 && !app.all) setYaw(app.yaw + dx * 0.8); }
    else {
      const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) setZoom(app.zoom * d / pinch);
      pinch = d;
    }
  });
  const up = e => {
    if (!pointers.delete(e.pointerId) || pointers.size || moved > 6 || e.type !== 'pointerup') return;
    const r = canvas.getBoundingClientRect();
    const q = pick((e.clientX - r.left) * dpr(), (e.clientY - r.top) * dpr());
    if (!q) { say(''); return; }
    const s = art.sprites[q.sprite], part = app.data.parts[q.part];
    app.flash = q.part;
    setTimeout(() => { app.flash = -1; }, 700);
    say(`${part.name}: box ${s.cell.replace(/^\.\.\//, '').replace('Parts/', '').replace('.png', '')}${q.flipX ? ' (shown mirrored)' : ''}`);
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
  stage.addEventListener('wheel', e => { e.preventDefault(); setZoom(app.zoom * Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
}

function fail(e) {
  console.error(e);
  $('info').textContent = 'Something went wrong.';
  say(e.message || String(e));
}

async function start() {
  renderer = new Renderer(canvas);
  app.index = await json('data/index.json');
  cam = camera(app.index.elevation);
  wire();
  const names = app.index.creatures;
  $('creature').append(...names.map(n => new Option(n, n)));
  const params = new URLSearchParams(location.search);
  const first = names.includes(params.get('c')) ? params.get('c') : names.includes('Spintop') ? 'Spintop' : names[0];
  $('creature').value = first;
  if (params.has('check')) { (await import('./check.js')).run(renderer, app.index); return; }
  setYaw(params.has('yaw') ? +params.get('yaw') : -135);
  requestAnimationFrame(frame);
  await choose(first);
  if (params.has('clip')) setClip(params.get('clip'));
  if (params.has('all')) $('all').click();
}

start().catch(fail);
