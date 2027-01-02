import { camera, poseAt, resolve, advance, makeState, toPaint, add, mul, sub, dot } from './rig.js?v=0f726f7e92';
import { Renderer } from './render.js?v=0f726f7e92';
import { cutSheet, partImage, canvasFor } from './sheet.js?v=0f726f7e92';
import { addShapes, fillShapes, progress, widerDepth } from './shapes.js?v=0f726f7e92';
import * as store from './store.js?v=0f726f7e92';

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
    let depth = null, depthImage = null;
    if (s.depth) {
      const d = await createImageBitmap(await blobOf(base + s.depth), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      depth = renderer.texture(d, false);
      depthImage = d;
    }
    return { ...s, tex, depth, image: bmp, placeholder: tex, placeholderImage: bmp, depthImage };
  }));
  return { sprites, custom: new Map(), saved: new Map() };       // custom: colour name ('' = its own colours) -> Map(cell -> her picture)
}

function freeArt() {
  if (!art) return;
  for (const s of art.sprites) { renderer.free(s.placeholder); renderer.free(s.depth); }
  for (const set of art.custom.values()) for (const c of set.values()) renderer.free(c.tex);
}

const colour = () => app.swatch?.name || '';
const shortName = name => name.replace(/^.*Colour(\d+)$/, 'Colour $1');      // PixieColour2: saves hold that name, the artist only needs the number

/**
 * Her pictures for the colour picked. As in the game, a part shows them only once all of it is painted (every view and
 * frame of the shape it wears); until then the whole part is the original, recoloured by the swatch.
 */
function showArt() {
  const own = art.custom.get(''), painted = colour() ? art.custom.get(colour()) : null;
  for (const s of art.sprites) {
    const c = app.mine ? own?.get(s.cell) : null;
    s.paint = app.mine ? painted?.get(s.cell) : null;
    const from = c || (s.like === undefined ? null : s.paint);         // a new shape drawn only in this colour
    s.tex = from ? from.tex : s.placeholder;
    s.image = from ? from.image : s.placeholderImage;
    if (s.like !== undefined && from && !s.depth && art.sprites[s.like].depthImage) {
      const o = art.sprites[s.like];
      s.depth = renderer.texture(widerDepth(o.depthImage, o.placeholderImage, o, s, canvasFor), false);
    }
  }
  fillShapes(app.data, cell => !!(app.mine && (own?.has(cell) || painted?.has(cell))));
  for (const o of document.querySelectorAll('#variants option')) if (o.value) o.textContent = shapeLabel(o.dataset.part, o.value);
}

/** "Star: Shape 3 (1 of 2 drawn)": how far a shape she designs herself has come. */
function shapeLabel(part, name) {
  const p = progress(app.data, name);
  return `${part}: ${name.replace(/^Shape(\d+)$/, 'shape $1')}${!p || p.done === p.of ? '' : p.done ? ` (${p.done} of ${p.of} drawn)` : ' (not drawn yet)'}`;
}

/** Which parts are drawn in the painted colour, and which are only partly painted: { painted: Set(part), partly: ['Head (2 of 5)'] }. */
function paintState() {
  const painted = new Set(), partly = new Map();
  if (colour()) app.data.parts.forEach((p, i) => {
    const need = toPaint(app.data, p, state.variant), have = need.filter(k => art.sprites[k].paint).length;
    if (need.length && have === need.length) painted.add(i);
    else if (have) partly.set(p.set, `${p.set} (${have} of ${need.length})`);
  });
  return { painted, partly: [...partly.values()] };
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
  addShapes(data, sheet);
  joinRises(data);
  next.sprites.push(...data.sprites.slice(next.sprites.length).map(s => ({ ...s, tex: null, depth: null, image: null, placeholder: null, placeholderImage: null })));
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
  $('swatch').append(new Option('Own colours', ''), ...data.swatches.map((s, i) => new Option(shortName(s.name), i)));
  const face = data.extras.face;
  $('face').hidden = !face;
  if (face) {
    $('face').innerHTML = '';
    $('face').append(new Option('Face: auto', ''));
    face.emotions.forEach((e, i) => { if (face.frames[i] >= 0) $('face').append(new Option(e, i)); });
  }
  const box = $('variants');
  box.innerHTML = '';
  for (const { sets, names } of shapes(data)) {                   // one menu for each part that comes in several shapes
    const menu = document.createElement('select'), part = [...sets].join(' + ');
    menu.setAttribute('aria-label', `Shape of ${part}`);
    menu.append(new Option(`${part}: original`, ''), ...[...names].map(n => { const o = new Option('', n); o.dataset.part = part; return o; }));
    menu.value = [...sets].map(s => state.variant[s]?.name).find(Boolean) || '';
    menu.onchange = () => {
      for (const s of [state, ...allStates]) for (const set of sets) delete s.variant[set];
      if (menu.value) wear(menu.value);
    };
    box.append(menu);
  }
  $('template').hidden = !data.sheet;
  templateLink();

  fit = measure();
  setZoom(1);
  app.mine = true;
  await restore('');
  if (ticket !== loading) return;
  buttons();
  showArt();
  const url = new URL(location);
  url.searchParams.set('c', name);
  history.replaceState(null, '', url);
}

/** The sheet to draw on: each colour has a copy of its own. */
function templateLink() {
  const name = app.data.name, tint = app.swatch?.sheet ? `_${colour()}` : '';
  $('template').href = `data/${name}/template${tint}.png`;
  $('template').download = `${name}${tint}_template.png`;
}

function wear(variant) {
  for (const v of app.data.variants) if (v.name === variant) for (const s of [state, ...allStates]) s.variant[v.set] = v;      // a shape can cover several sprite sets
}

/** The shapes to choose between: variants that share a sprite set are choices for the same part. */
function shapes(data) {
  const groups = [];
  for (const name of new Set(data.variants.map(v => v.name))) {
    const group = { sets: new Set(data.variants.filter(v => v.name === name).map(v => v.set)), names: new Set([name]) };
    for (const g of groups.filter(g => [...g.sets].some(s => group.sets.has(s)))) {
      group.sets = new Set([...g.sets, ...group.sets]); group.names = new Set([...g.names, ...group.names]);
      groups.splice(groups.indexOf(g), 1);
    }
    groups.push(group);
  }
  return groups.filter(g => data.parts.some(p => g.sets.has(p.set) || g.sets.has(p.twinName) || g.sets.has(p.outerName)));      // add-ons (RigStuds) are not drawn here yet: no menu for them
}

/** The human's roll ends down in a crouch and the game goes straight on into a clip of getting up: XUp to a stand, XRun into the run. Shown here as he does them, in one. */
function joinRises(data) {
  const by = Object.fromEntries(data.clips.map(c => [c.state, c])), gone = new Set();
  const join = (a, b, state) => {
    const at = (track, n) => track.length === 1 ? Array(n).fill(track[0]) : track;
    const both = k => a[k].map((t, i) => t.length === 1 && b[k][i].length === 1 && JSON.stringify(t) === JSON.stringify(b[k][i]) ? t : [...at(t, a.frames), ...at(b[k][i], b.frames).slice(1)]);
    return { ...a, state, length: a.length + b.length, frames: a.frames + b.frames - 1, joints: both('joints'), parts: both('parts'), spin: both('spin') };
  };
  data.clips = data.clips.map(c => {
    const from = by[c.state.replace(/Run$/, '')];
    if (c.state.endsWith('Run') && from && from !== c && by[from.state + 'Up']) return join(from, c, c.state);
    if (by[c.state + 'Up'] && by[c.state + 'Run']) { gone.add(c.state + 'Up'); return join(c, by[c.state + 'Up'], c.state); }
    return c;
  }).filter(c => !gone.has(c.state));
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

const shelf = (name, tint) => tint ? `${name}@${tint}` : name;      // where one colour's files are kept on the device

/** Brings back what she loaded before for one colour, once. */
function restore(tint) {
  const mine = art, name = app.data.name;
  if (!mine.saved.has(tint)) mine.saved.set(tint, store.load(shelf(name, tint)).then(files => { if (files?.length && art === mine) return importFiles(files, false, tint); }));
  return mine.saved.get(tint);
}

/** The picture of what the body hides, for the robots listed in hidden/index.json; null for the others. */
async function helperFor(name) {
  try {
    const list = await (await fetch('hidden/index.json')).json();
    if (!list.includes(name)) return null;
    const got = await fetch(`hidden/${name}.png`);
    return got.ok ? await got.blob() : null;
  } catch { return null; }
}

/** The pictures go to the colour picked on screen: 'tint' is its name, '' for the robot's own colours. */
async function importFiles(files, keep = true, tint = colour()) {
  const name = app.data.name, data = app.data, warnings = [], mine = art, sheetLayout = layout;
  if (keep) await restore(tint);
  if (art !== mine) return;
  if (!mine.custom.has(tint)) mine.custom.set(tint, new Map());
  const set = mine.custom.get(tint);
  let taken = 0;
  const put = (cell, image) => {
    const old = set.get(cell);
    if (old) renderer.free(old.tex);
    const alpha = new Uint8Array(image.width * image.height);         // all a tap needs of it: whole pictures would fill a phone's memory
    for (let i = 0; i < alpha.length; i++) alpha[i] = image.data[i * 4 + 3];
    set.set(cell, { tex: renderer.texture(image, true), image: { alpha } });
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
      if (!sheetLayout) throw new Error(`${name} has no template sheet.`);
      $('info').textContent = 'Cutting the sheet…';
      const result = await cutSheet(file, sheetLayout, await helperFor(name));
      if (art !== mine) return;
      for (const [cell, image] of result.images) put(cell, image);
      warnings.push(...result.warnings);
      if (result.images.size) used.push(file);
      if (result.blank) warnings.push(`${result.blank} empty boxes ${tint ? 'show the original, recoloured' : 'keep the placeholder art'}.`);
    } catch (e) {
      warnings.push(e.message || String(e));
    }
  }
  if (keep && used.length) {
    // a whole sheet replaces what was kept; single parts are added over it
    const before = (await store.load(shelf(name, tint))) || [];
    const names = new Set(used.map(f => f.name));
    const sheets = used.some(f => !data.sprites.some(s => s.cell.endsWith('/' + f.name)));
    await store.save(shelf(name, tint), [...(sheets ? [] : before.filter(f => !names.has(f.name))), ...used]);
  }
  app.mine = true;
  if (art === mine) showArt();
  const unfinished = keep && tint && tint === colour() ? paintState().partly : [];
  if (unfinished.length) warnings.push(`Not finished, so the game shows them recoloured: ${unfinished.join(', ')}.`);
  if (keep) say([taken ? `Loaded ${taken} pictures${tint ? ` for ${shortName(tint)}` : ''}.` : '', ...warnings, '(tap to close)'].filter(Boolean).join('\n'));
  buttons();
  showArt();
}

const hasArt = () => !!(art?.custom.get('')?.size || art?.custom.get(colour())?.size);

function buttons() {
  const has = hasArt();
  $('mine').disabled = !has;
  $('forget').disabled = !art?.custom.get(colour())?.size;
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
  const { painted } = paintState();
  const cells = layoutCells();
  label(cells);
  for (const cell of cells) {
    cell.state.face = state.face;
    const quads = resolve(app.data, pose, cell.yaw, cam, cell.state), view = viewFor(cell);
    renderer.draw(quads, cam, view, cell, art, { depth: app.data.depth, swatch: app.swatch, painted, time: now / 1000, flash: app.flash });
    drawn.push({ cell, view, quads, painted });
  }
  const dir = DIRS.reduce((a, b) => Math.abs(wrap(b[1] - app.yaw)) < Math.abs(wrap(a[1] - app.yaw)) ? b : a);
  $('info').textContent = `${app.data.name} · ${clip.state}${app.all ? '' : ` · facing ${dir[0]}`}${colour() ? ` · ${shortName(colour())}` : ''}${hasArt() && app.mine ? ' · your art' : ''}`;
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
  for (const { cell, view, quads, painted } of drawn) {
    if (px < cell.x || py < cell.y || px >= cell.x + cell.w || py >= cell.y + cell.h) continue;
    const sx = (px - cell.x - view.x) / view.ppu, sy = (view.y - (py - cell.y)) / view.ppu;
    for (let i = quads.length - 1; i >= 0; i--) {
      const q = quads[i], s = art.sprites[q.sprite], image = painted.has(q.part) && s.paint ? s.paint.image : s.image;
      if (q.mesh) { if (inMesh(q.mesh, sx, sy)) return q; continue; }
      const o = [dot(q.pos, cam.r), dot(q.pos, cam.u)], x = [dot(q.x, cam.r), dot(q.x, cam.u)], y = [dot(q.y, cam.r), dot(q.y, cam.u)];
      const det = x[0] * y[1] - x[1] * y[0];
      if (Math.abs(det) < 1e-6) continue;
      const dx = sx - o[0], dy = sy - o[1];
      const tx = Math.floor((dx * y[1] - dy * y[0]) / det * s.ppu + s.px), ty = Math.floor(s.h - ((x[0] * dy - x[1] * dx) / det * s.ppu + s.py));
      if (tx < 0 || ty < 0 || tx >= s.w || ty >= s.h) continue;
      let alpha;
      if (image.alpha) alpha = image.alpha[ty * s.w + tx];
      else {
        const c = canvasFor(1, 1).getContext('2d');
        c.drawImage(image, tx, ty, 1, 1, 0, 0, 1, 1);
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
    const tint = colour(), mine = art;
    if (!confirm(`Remove your pictures for ${app.data.name}${tint ? ` in ${shortName(tint)}` : ''} from this device?`)) return;
    await store.forget(shelf(app.data.name, tint));
    if (art !== mine) return;
    for (const c of mine.custom.get(tint)?.values() || []) renderer.free(c.tex);
    mine.custom.delete(tint);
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
  $('swatch').onchange = async e => {
    app.swatch = e.target.value === '' ? null : app.data.swatches[+e.target.value];
    const mine = art;
    showArt(); buttons(); templateLink();
    await restore(colour());
    if (art === mine) { showArt(); buttons(); }
  };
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
  if (params.has('check')) { (await import('./check.js?v=0f726f7e92')).run(renderer, app.index); return; }
  setYaw(params.has('yaw') ? +params.get('yaw') : -135);
  requestAnimationFrame(frame);
  await choose(first);
  if (params.has('clip')) setClip(params.get('clip'));
  if (params.has('all')) $('all').click();
}

start().catch(fail);
