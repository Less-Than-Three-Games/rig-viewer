// The map page: a whole planet from the game's camera, with the artist's sheet laid over it.
import { MapRenderer, KINDS } from './mapdraw.js?v=872e1e5c93';
import { MapAir, sky, BROKEN_DAY, CALM_DAY } from './mapair.js?v=872e1e5c93';
import { cutSheet, partImage, canvasFor } from './sheet.js?v=872e1e5c93';
import * as store from './store.js?v=872e1e5c93';

const $ = id => document.getElementById(id), stage = $('stage'), canvas = $('view');
const app = { data: null, layout: null, x: 0, y: 0, scale: 40, mine: true, moving: true, time: 0, flash: -1, flashGround: -1, own: new Map(), sharp: 1, gone: new Set(), chosen: null,       // gone: the pictures that are hidden, by file
 
  air: true, light: false, broken: 1, brokenTo: 1, day: 0.25, dayRuns: true };       // air: the game's light and weather; light: spare a slow machine; broken: the sky, on its way to brokenTo; day: 0 to 1
let renderer, air, plain, atlas, grounds = {}, bounds, dirty = true, flashUntil = 0;

const get = async (url, as) => { const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r[as](); };
const bitmap = async url => createImageBitmap(await get(url, 'blob'), { colorSpaceConversion: 'none' });
const label = file => file.replace(/^.*\//, '').replace('.png', '');
const say = text => { $('msg').hidden = !text; $('msg').textContent = text || ''; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---------------------------------------------------------------- the pictures

/** A copy of another picture, as Tools/assemble_art.py makes it. */
function copyOf(from, r) {
  let c = canvasFor(from.width, from.height), g = c.getContext('2d', { willReadFrequently: true });
  if (r.flip) { g.translate(c.width, 0); g.scale(-1, 1); }
  g.drawImage(from, 0, 0);
  if (r.recolour) {
    const [lo, hi, hue, sat, bright] = r.recolour, px = g.getImageData(0, 0, c.width, c.height), d = px.data;
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      const R = d[i] / 255, G = d[i + 1] / 255, B = d[i + 2] / 255, V = Math.max(R, G, B), n = V - Math.min(R, G, B), S = V ? n / V : 0;
      if (S <= 0.12) continue;
      const H = 60 * (V === R ? ((G - B) / n + 6) % 6 : V === G ? (B - R) / n + 2 : (R - G) / n + 4);
      if (H < lo || H > hi) continue;
      const s = Math.min(1, S * sat), v = Math.min(1, V * bright), f = k => { const q = (k + hue / 60) % 6; return v - v * s * Math.max(0, Math.min(q, 4 - q, 1)); };
      d[i] = Math.round(f(5) * 255); d[i + 1] = Math.round(f(3) * 255); d[i + 2] = Math.round(f(1) * 255);
    }
    g.putImageData(px, 0, 0);
  }
  if (r.size) { const to = canvasFor(...r.size); to.getContext('2d').drawImage(c, ...(r.at || [0, 0])); c = to; }
  return c;
}

/** Lays the artist's pictures (if they are to show) over the placeholders, and hands the lot to the graphics card. */
function dress() {
  const d = app.data, g = atlas.getContext('2d'), own = app.mine ? app.own : new Map();
  g.clearRect(0, 0, atlas.width, atlas.height);
  g.drawImage(plain, 0, 0);
  for (const s of d.sprites) {
    const recipe = app.layout.copies[s.file];
    if (app.gone.has(s.file)) { const m = s.wraps || 0; g.clearRect(s.x - m, s.y, s.w + 2 * m, s.h); continue; }       // an empty picture draws nothing, and throws no shadow
    const art = own.get(s.file) || (recipe && own.has(recipe.from) ? copyOf(own.get(recipe.from), recipe) : null);
    if (!art) continue;
    const m = s.wraps || 0;
    g.clearRect(s.x - m, s.y, s.w + 2 * m, s.h);
    g.drawImage(art, s.x, s.y);
    if (m) { g.drawImage(art, s.w - m, 0, m, s.h, s.x - m, s.y, m, s.h); g.drawImage(art, 0, 0, m, s.h, s.x + s.w, s.y, m, s.h); }
  }
  renderer.atlas(atlas);
  renderer.bare = KINDS.reduce((n, k, i) => n | (app.gone.has(d.surfaces[k]) ? 1 << i : 0), 0);
  renderer.surfaces(Object.fromEntries(Object.entries(d.surfaces).map(([k, file]) => [k, own.get(file) || grounds[k]])));
  dirty = true;
}

/** How far the two ends of a repeating picture are from meeting, against how much its neighbouring rows differ anyway. */
function seams(px, both) {
  const { data: d, width: w, height: h } = px, at = (x, y) => (y * w + x) * 4;
  const gap = (n, a, b) => { let s = 0; for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) s += Math.abs(d[a(i) + k] - d[b(i) + k]); return s / n; };
  const across = gap(h, i => at(0, i), i => at(w - 1, i)), usualX = gap(h, i => at(w >> 1, i), i => at((w >> 1) + 1, i));
  const down = both ? gap(w, i => at(i, 0), i => at(i, h - 1)) : 0, usualY = both ? gap(w, i => at(i, h >> 1), i => at(i, (h >> 1) + 1)) : 0;
  return [across > 24 + usualX * 3 && 'left and right', down > 24 + usualY * 3 && 'top and bottom'].filter(Boolean);
}

async function take(files, keep) {
  const notes = [], cells = new Map(app.layout.cells.map(c => [c.file, c]));
  let drawn = 0;
  for (const file of files) {
    try {
      const cell = app.layout.cells.find(c => label(c.file).toLowerCase() === file.name.replace(/\.png$/i, '').toLowerCase());
      let images;
      if (cell) {
        const px = await partImage(file);
        if (px.width !== cell.srcW || px.height !== cell.srcH) throw new Error(`${file.name} is ${px.width}×${px.height}; ${label(cell.file)} is ${cell.srcW}×${cell.srcH}.`);
        images = new Map([[cell.file, px]]);
      } else {
        const cut = await cutSheet(file, app.layout);
        images = cut.images; notes.push(...cut.warnings);
      }
      for (const [name, px] of images) {
        const tiles = cells.get(name).tiles, open = tiles ? seams(px, tiles === 'xy') : [];
        if (open.length) notes.push(`${label(name)}: ${open.join(', and ')} do not meet, so a line will show where it repeats.`);
        if (tiles === 'xy' && px.data.some((v, i) => i % 4 === 3 && v < 250)) notes.push(`${label(name)}: ground has to fill its whole box.`);
        const c = canvasFor(px.width, px.height);
        c.getContext('2d').putImageData(px, 0, 0);
        app.own.set(name, c); drawn++;
      }
    } catch (e) { notes.push(e.message); }
  }
  if (drawn) { app.mine = true; if (keep) await store.save(`map:${app.data.planet}`, [...(await store.load(`map:${app.data.planet}`) || []), ...files].slice(-12)); }
  dress(); buttons();
  if (keep || notes.length) say([drawn ? `${app.own.size} of ${app.layout.cells.length} pictures are yours.` : '', ...notes].filter(Boolean).join('\n'));
}

function buttons() {
  $('mine').disabled = $('forget').disabled = !app.own.size;
  $('mine').setAttribute('aria-pressed', app.mine && app.own.size > 0);
  $('move').setAttribute('aria-pressed', app.moving);
  $('air').setAttribute('aria-pressed', app.air); $('run').setAttribute('aria-pressed', app.dayRuns);
  $('clock').hidden = !app.air;
  $('sky').disabled = $('day').disabled = $('run').disabled = !app.air;
}

// ---------------------------------------------------------------- hiding

const files = () => [...app.data.sprites.map(s => s.file), ...Object.values(app.data.surfaces)];
const family = file => { const stem = file.replace(/_[A-Za-z0-9]+\.png$/, ''); return stem === file ? [file] : files().filter(f => f.replace(/_[A-Za-z0-9]+\.png$/, '') === stem); };
/** The picture the buttons are about, with its variants (Tree_A, Tree_B...) if they are to go along. */
const set = () => !app.chosen ? [] : $('variants').checked ? family(app.chosen) : [app.chosen];
const onlySet = () => { const s = set(); return s.length > 0 && files().every(f => app.gone.has(f) !== s.includes(f)); };

function hide(gone) { app.gone = new Set(gone); dress(); hiding(); }
function hiding() {
  const s = set(), hidden = s.length > 0 && s.every(f => app.gone.has(f));
  for (const o of $('which').options) if (o.value) o.textContent = label(o.value) + (app.gone.has(o.value) ? ' (hidden)' : '');
  $('which').value = app.chosen || '';
  $('hide').disabled = $('only').disabled = !s.length;
  $('hide').textContent = hidden ? 'Show these' : 'Hide these';
  $('only').setAttribute('aria-pressed', onlySet());
  $('all').disabled = !app.gone.size;
  $('variants').disabled = !app.chosen || family(app.chosen).length < 2;
}
$('which').onchange = () => { app.chosen = $('which').value || null; hiding(); };
$('variants').onchange = hiding;
$('hide').onclick = () => { const s = set(), hidden = s.every(f => app.gone.has(f)); hide(hidden ? [...app.gone].filter(f => !s.includes(f)) : [...app.gone, ...s]); };
$('only').onclick = () => { const s = set(); hide(onlySet() ? [] : files().filter(f => !s.includes(f))); };
$('all').onclick = () => hide([]);

// ---------------------------------------------------------------- the view

const ratio = () => Math.min(2, window.devicePixelRatio || 1) * app.sharp;
const box = () => stage.getBoundingClientRect();
const least = () => { const b = box(); return Math.min(b.width / (bounds.x1 - bounds.x0), b.height / (bounds.y1 - bounds.y0)); };
const gameScale = () => box().height / (2 * app.data.gameSize);          // as high a piece of the world as the game shows

function look(x, y, scale) {
  app.scale = clamp(scale ?? app.scale, least() * 0.9, 400);
  app.x = clamp(x, bounds.x0, bounds.x1); app.y = clamp(y, bounds.y0, bounds.y1);
  $('zoom').value = 1000 * Math.log(app.scale / (least() * 0.9)) / Math.log(400 / (least() * 0.9));
  dirty = true;
}
/** Zooms about a place on the stage (from its top left, in the page's pixels). */
function zoomAt(px, py, scale) {
  const b = box(), dx = px - b.width / 2, dy = b.height / 2 - py, before = app.scale;
  scale = clamp(scale, least() * 0.9, 400);
  look(app.x + dx / before - dx / scale, app.y + dy / before - dy / scale, scale);
}
const whole = () => look((bounds.x0 + bounds.x1) / 2, (bounds.y0 + bounds.y1) / 2, least() * 0.98);

function resize() {
  const b = box(), w = Math.max(1, Math.round(b.width * ratio())), h = Math.max(1, Math.round(b.height * ratio()));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; dirty = true; }
}

const mix = (a, b, t) => a + (b - a) * t;
const HOURS = ['Dawn', 'Morning', 'Noon', 'Afternoon', 'Dusk', 'Evening', 'Midnight', 'Late night'], two = n => String(Math.floor(n)).padStart(2, '0');
/** The slider follows the day, unless a hand is on it. */
function hours() {
  if (document.activeElement !== $('day') || app.dayRuns) $('day').value = app.day * 1000;
  // Broken sky: a day is 24 hours, from dawn at 6. Restored: the light goes from noon to evening and back, and there is no night.
  const broken = app.brokenTo > 0, h = broken ? (6 + app.day * 24) % 24 : 12 + 6 * (1 - Math.abs(1 - 2 * app.day)), long = broken ? BROKEN_DAY : CALM_DAY, s = app.day * long;
  const time = n => broken ? n.toFixed(1) : `${Math.floor(n / 60)}:${two(n % 60)}`;
  $('time').textContent = `${two(h)}:${two(h % 1 * 60)}`;
  $('hour').textContent = HOURS[Math.round((h + 18) % 24 / 3) % 8];
  $('real').textContent = broken ? `${time(s)} of ${long} s` : `${time(s)} of ${time(long)} min`;
  $('hand').setAttribute('transform', `rotate(${h * 15 + 180})`);
}

let last = 0, slow = 0, at = [1e9, 0, 1];
function frame(now) {
  requestAnimationFrame(frame);
  const real = Math.min(1, (now - last) / 1000), passed = Math.min(0.1, real);       // the day keeps real time, however slow the machine
  if (app.moving && !document.hidden) {
    // a phone that cannot keep up gets a slightly coarser picture instead of a jerky one
    slow = passed > 0.045 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 25 && (app.sharp > 0.5 || app.air && !app.light)) { if (app.air && !app.light && app.sharp < 0.9) app.light = true; else app.sharp *= 0.8; slow = 0; }
    app.time += passed; dirty = true;
    if (app.air && app.dayRuns) app.day = (app.day + real / mix(CALM_DAY, BROKEN_DAY, app.brokenTo)) % 1;
  }
  last = now;
  if (flashUntil && now > flashUntil) { flashUntil = 0; app.flash = app.flashGround = -1; dirty = true; }
  resize();
  if (!dirty || !app.data) return;
  dirty = false;
  if (app.air && app.broken !== app.brokenTo) { app.broken = clamp(app.broken + Math.sign(app.brokenTo - app.broken) * Math.max(passed, 0.01) / 2.5, 0, 1); dirty = true; }
  const look = { x: app.x, y: app.y, scale: app.scale * ratio(), time: app.time, flash: app.flash, flashGround: app.flashGround };
  if (!app.air) return renderer.draw(look);
  hours();
  Object.assign(look, { sky: sky(app.broken, app.day), light: app.light });
  // a jump to another place is a new place at once; dragging there goes over softly
  const far = Math.hypot(app.x - at[0], app.y - at[1]) > 30 || Math.abs(Math.log(app.scale / at[2])) > 1; at = [app.x, app.y, app.scale];
  air.step(look, far ? null : passed);
  if (!app.moving && !air.settled) dirty = true;
  air.draw(look);
}

/** What is drawn at this place: the topmost picture with paint there, or the ground. */
function pick(px, py) {
  const b = box(), x = app.x + (px - b.width / 2) / app.scale, y = app.y + (b.height / 2 - py) / app.scale, d = app.data;
  const one = canvasFor(1, 1).getContext('2d', { willReadFrequently: true });
  for (let i = d.things.length - 1; i >= d.under; i--) {
    const t = d.things[i];
    if (app.gone.has(d.sprites[Array.isArray(t) ? t[0] : t.sprite].file)) continue;
    if (!Array.isArray(t)) {
      for (let k = 0; k + 7 < t.at.length; k += 8) {
        const [ax, ay, , , , top] = t.at.slice(k, k + 8), bx = t.at[k + 8];
        if (bx !== undefined && x >= Math.min(ax, bx) && x <= Math.max(ax, bx) && y >= ay && y <= top) return { sprite: t.sprite, gate: t.gate };
      }
      continue;
    }
    const [id, ox, oy, xx, xy, yx, yy, , , , a, kind, gate] = t, s = d.sprites[id], det = xx * yy - xy * yx;
    if (!det || (kind === 2 && !gate && a < 0.5)) continue;
    const lx = ((x - ox) * yy - (y - oy) * yx) / det * s.ppu + s.px, ly = ((y - oy) * xx - (x - ox) * xy) / det * s.ppu + s.py;
    if (lx < 0 || ly < 0 || lx >= s.w || ly >= s.h) continue;
    one.clearRect(0, 0, 1, 1);
    one.drawImage(atlas, s.x + Math.floor(lx), s.y + s.h - 1 - Math.floor(ly), 1, 1, 0, 0, 1, 1);
    if (one.getImageData(0, 0, 1, 1).data[3] > 90) return { sprite: id, gate };
  }
  const [rx, ry] = d.right, [ux, uy] = d.up, det = rx * uy - ry * ux, gx = (x * uy - y * ry) / det, gy = (y * rx - x * ux) / det;
  const i = d.grounds.findIndex(({ rect: r }) => gx >= r[0] && gy >= r[1] && gx < r[0] + r[2] && gy < r[1] + r[3]);
  if (i < 0) return null;
  const g = d.grounds[i], c = app.controls[i], cx = Math.floor((gx - g.rect[0]) / g.rect[2] * g.a.w), cy = Math.floor((gy - g.rect[1]) / g.rect[3] * g.a.h), k = (cy * g.a.w + cx) * 4;
  const v = [c.a[k], c.a[k + 1], c.a[k + 2], c.a[k + 3], c.b[k], c.b[k + 1], c.b[k + 2], c.c ? c.c[k] : 0];
  const ground = v.indexOf(Math.max(...v));
  return app.gone.has(d.surfaces[KINDS[ground]]) ? null : { ground };
}

const OPENS = { 4: 'Nature', 2: 'Fire', 7: 'Flux' };
function tap(px, py) {
  const hit = pick(px, py);
  if (!hit) return;
  app.flash = hit.sprite ?? -1; app.flashGround = hit.ground ?? -1; flashUntil = performance.now() + 900; dirty = true;
  const file = hit.ground !== undefined ? app.data.surfaces[KINDS[hit.ground]] : app.data.sprites[hit.sprite].file, copy = app.layout.copies[file];
  const cell = app.layout.cells.find(c => c.file === (copy ? copy.from : file));
  app.chosen = file; hiding();
  $('info').textContent = `${label(file)}${copy ? `, made from ${label(copy.from)}` : ''}${cell ? ` · ${cell.srcW}×${cell.srcH}` : ''}${hit.gate ? ` · gate, opens to ${OPENS[hit.gate]}` : ''}${app.own.has(copy ? copy.from : file) ? ' · yours' : ''}`;
}

// ---------------------------------------------------------------- hands

const fingers = new Map();
let moved = 0;
stage.addEventListener('pointerdown', e => { if (e.target.closest('.chip')) return; stage.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.size === 1) moved = 0; else moved = 99; });
stage.addEventListener('pointermove', e => {
  const was = fingers.get(e.pointerId);
  if (!was || !app.data) return;
  const now = [e.clientX, e.clientY], b = box();
  if (fingers.size === 1) { moved += Math.hypot(now[0] - was[0], now[1] - was[1]); if (moved > 5) look(app.x - (now[0] - was[0]) / app.scale, app.y + (now[1] - was[1]) / app.scale); }
  else if (fingers.size === 2) {
    const other = [...fingers].find(([id]) => id !== e.pointerId)[1], span = p => Math.max(10, Math.hypot(p[0] - other[0], p[1] - other[1]));
    const mid = p => [(p[0] + other[0]) / 2 - b.left, (p[1] + other[1]) / 2 - b.top], [ax, ay] = mid(was), [bx, by] = mid(now);
    look(app.x - (bx - ax) / app.scale, app.y + (by - ay) / app.scale);
    zoomAt(bx, by, app.scale * span(now) / span(was));
  }
  fingers.set(e.pointerId, now);
});
for (const end of ['pointerup', 'pointercancel']) stage.addEventListener(end, e => {
  if (fingers.delete(e.pointerId) && end === 'pointerup' && !fingers.size && moved <= 5 && app.data) { const b = box(); tap(e.clientX - b.left, e.clientY - b.top); }
});
stage.addEventListener('wheel', e => { e.preventDefault(); if (!app.data) return; const b = box(); zoomAt(e.clientX - b.left, e.clientY - b.top, app.scale * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015))); }, { passive: false });
window.addEventListener('keydown', e => {
  if (!app.data || e.target.closest('select, input')) return;
  const step = 80 / app.scale, way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
  if (way) { look(app.x + way[0] * step, app.y + way[1] * step); e.preventDefault(); }
  else if (e.key === '+' || e.key === '=') look(app.x, app.y, app.scale * 1.2);
  else if (e.key === '-') look(app.x, app.y, app.scale / 1.2);
});
window.addEventListener('resize', () => { if (app.data) look(app.x, app.y); });
$('zoom').oninput = () => { const low = least() * 0.9; look(app.x, app.y, low * Math.exp($('zoom').value / 1000 * Math.log(400 / low))); };
$('actual').onclick = () => look(app.x, app.y, gameScale());
$('whole').onclick = whole;
$('go').onchange = () => {
  const [kind, i] = $('go').value.split(':'), d = app.data;
  if (kind === 'start') look(...d.start, gameScale());
  else if (kind === 'gate') look(...d.gates[i].at, gameScale());
  else { const r = d.areas[i].rect, x = r[0] + r[2] / 2, y = r[1] + r[3] / 2; look(x * d.right[0] + y * d.right[1], x * d.up[0] + y * d.up[1], Math.min(box().width / 54, box().height / 28)); }
  $('go').value = '';
};
$('move').onclick = () => { app.moving = !app.moving; buttons(); };
$('air').onclick = () => { app.air = !app.air; dirty = true; buttons(); };
$('sky').onchange = () => { app.brokenTo = $('sky').value === 'broken' ? 1 : 0; if (!app.moving) app.broken = app.brokenTo; dirty = true; };
$('run').onclick = () => { app.dayRuns = !app.dayRuns; buttons(); };
$('day').oninput = () => { app.dayRuns = false; app.day = $('day').value / 1000 % 1; dirty = true; buttons(); };
$('mine').onclick = () => { app.mine = !app.mine; dress(); buttons(); };
$('forget').onclick = async () => { if (!confirm('Remove your pictures from this device?')) return; app.own.clear(); await store.forget(`map:${app.data.planet}`); say(''); dress(); buttons(); };
$('file').onchange = async e => { const files = [...e.target.files]; e.target.value = ''; if (!files.length) return; say('Reading…'); await take(files, true); };
stage.addEventListener('dragover', e => e.preventDefault());
stage.addEventListener('drop', e => { e.preventDefault(); const files = [...e.dataTransfer.files].filter(f => /png$/i.test(f.name)); if (files.length && app.data) take(files, true); });
$('msg').onclick = () => say('');

// ---------------------------------------------------------------- start

async function open(planet) {
  $('info').textContent = `Loading ${planet}…`;
  const base = `maps/${planet}/`, [data, layout, picture] = await Promise.all([get(base + 'map.json', 'json'), get(base + 'layout.json', 'json'), bitmap(base + 'atlas.webp')]);
  const controls = await Promise.all(data.grounds.map(async g => Object.fromEntries(await Promise.all(['a', 'b', 'c'].filter(k => g[k]).map(async k => [k, new Uint8Array(await get(base + g[k].file, 'arrayBuffer'))])))));
  grounds = Object.fromEntries(await Promise.all(Object.keys(data.surfaces).map(async k => [k, await bitmap(`${base}ground/${k}.webp`)])));
  plain = picture; app.layout = layout; app.controls = controls; app.own = new Map(); app.time = 0; app.gone = new Set(); app.chosen = null;
  atlas = canvasFor(data.atlas.w, data.atlas.h);
  bounds = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 };
  for (const { rect: r } of data.areas) for (const [x, y] of [[r[0], r[1]], [r[0] + r[2], r[1]], [r[0], r[1] + r[3]], [r[0] + r[2], r[1] + r[3]]]) {
    const sx = x * data.right[0] + y * data.right[1], sy = x * data.up[0] + y * data.up[1];
    bounds = { x0: Math.min(bounds.x0, sx), x1: Math.max(bounds.x1, sx), y0: Math.min(bounds.y0, sy), y1: Math.max(bounds.y1, sy) };
  }
  renderer.load(data, controls);
  air.load(data);
  app.data = data;
  dress();
  const go = $('go');
  go.innerHTML = '';
  go.append(new Option('Go to…', ''), new Option('Start of the game', 'start:0'));
  const group = (name, items) => { const g = document.createElement('optgroup'); g.label = name; g.append(...items); go.append(g); };
  group('Closed gates', data.gates.map((g, i) => new Option(`${g.opens}: ${g.name}`, `gate:${i}`)));
  group('Map squares', data.areas.map((a, i) => new Option(a.name.replace(planet, '').replace(/([a-z])([A-Z])/g, '$1 $2'), `area:${i}`)));
  const which = $('which'), list = (name, items) => { const g = document.createElement('optgroup'); g.label = name; g.append(...[...new Set(items)].sort((a, b) => label(a).localeCompare(label(b))).map(f => new Option(label(f), f))); which.append(g); };
  which.innerHTML = ''; which.append(new Option('Tap a picture, or pick one…', ''));
  list('Things', data.sprites.map(s => s.file)); list('Ground', Object.values(data.surfaces));
  hiding();
  $('template').href = base + 'template.png'; $('template').download = `${planet}_map_template.png`;
  const q = new URLSearchParams(location.search);
  if (q.has('x')) look(+q.get('x'), +q.get('y'), box().height / (2 * +(q.get('size') || 5))); else whole();
  $('info').textContent = `${planet} · drag to move, pinch to zoom, tap a thing to see its box`;
  buttons();
  const saved = await store.load(`map:${planet}`);
  if (saved?.length) await take(saved, false);
}

window.mapViewer = { app, look, pick, draw: o => renderer.draw(o), dress, take,          // for the checks (Tools/RigViewer/check_map.py)
  weather: (o, broken, day) => { const look = { ...o, sky: sky(broken, day) }; air.step(look, null); air.draw(look); } };
try {
  renderer = new MapRenderer(canvas);
  const [net, glints, clouds, beams, traces, moods] = await Promise.all([...['net', 'glints', 'clouds', 'beams', 'traces'].map(n => bitmap(`water/${n}.png`)), get('water/moods.json', 'json')]);
  renderer.water({ net, glints, clouds, traces, moods });
  air = new MapAir(renderer, beams);
  const { planets } = await get('maps/index.json', 'json'), asked = new URLSearchParams(location.search).get('p');
  $('planet').append(...planets.map(p => new Option(p, p)));
  $('planet').hidden = planets.length < 2;
  $('planet').onchange = () => open($('planet').value);
  $('planet').value = planets.includes(asked) ? asked : planets[0];
  resize();
  await open($('planet').value);
  requestAnimationFrame(frame);
  document.body.dataset.ready = '1';
} catch (e) { $('info').textContent = 'Could not start'; say(e.message); throw e; }
