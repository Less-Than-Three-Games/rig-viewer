// Cuts away what the body covers from an uploaded sheet, for a robot whose parts lie over its body (Blazik's guns and fins), so it looks as it
// will in the game. The same job, with the same rules, as .claude/skills/apply-art/hide_covered.py: change both together. The helper picture
// hidden/<Name>.png is written by that script: red where the sculpt's part shows, blue on the lines of the body.

const SLACK = 2, SMALLEST = 12, LINE = 4;

/** A mask grown by one pixel up, down, left and right. */
function spread(a, w, h) {
  const o = a.slice();
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++)
      if (!a[i] && ((x && a[i - 1]) || (x < w - 1 && a[i + 1]) || (y && a[i - w]) || (y < h - 1 && a[i + w]))) o[i] = 1;
  return o;
}

/** The separate patches of a mask, each a list of pixels. */
function pieces(a, w, h) {
  const left = a.slice(), all = [];
  for (let i = 0; i < a.length; i++) {
    if (!left[i]) continue;
    const one = [i]; left[i] = 0;
    for (let k = 0; k < one.length; k++) {
      const p = one[k], x = p % w, go = q => { if (left[q]) { left[q] = 0; one.push(q); } };
      if (x) go(p - 1); if (x < w - 1) go(p + 1); if (p >= w) go(p - w); if (p < a.length - w) go(p + w);
    }
    all.push(one);
  }
  return all;
}

/** cells: the boxes of the sheet; cuts and helps: their pictures (null: empty) from the sheet and from the helper. Changes the pictures in cuts. Returns the names of the parts cut. */
export function hideCovered(cells, cuts, helps) {
  const done = [], name = c => c.file.split('/').pop().replace('.png', '');
  const bodies = new Map(cells.map((c, i) => [name(c).slice(4), i]).filter(([, i]) => cells[i].sprite === 'Body'));
  const cutHere = new Set(cells.filter((c, i) => helps[i]?.data.some((v, k) => k % 4 === 0 && v)).map(c => c.sprite));
  const before = new Map([...bodies.values()].map(i => [i, cuts[i]]));
  for (const [n, c] of cells.entries()) {
    const at = bodies.get(name(c).slice(c.sprite.length)), art = cuts[n];
    if (c.sprite === 'Body' || 'like' in c || at === undefined || !cutHere.has(c.sprite) || !art || !before.get(at)) continue;
    const b = cells[at], under = before.get(at).data, ruled = helps[at]?.data, show = helps[n]?.data, d = art.data, { w, h } = c, size = w * h;
    const dx = Math.round(b.pivotPx[0] - c.pivotPx[0]), dy = Math.round(b.pivotPx[1] - c.pivotPx[1]);
    const part = new Uint8Array(size), covers = new Uint8Array(size), ink = new Uint8Array(size), shown = new Uint8Array(size), from = new Int32Array(size).fill(-1);
    for (let y = 0, i = 0; y < h; y++)
      for (let x = 0; x < w; x++, i++) {
        const bx = x + dx, by = y + dy;
        if (bx >= 0 && by >= 0 && bx < b.w && by < b.h) {
          const k = from[i] = (by * b.w + bx) * 4;
          covers[i] = under[k + 3] > 0; ink[i] = ruled ? ruled[k + 2] > 0 : 0;
        }
        part[i] = d[i * 4 + 3] > 0; shown[i] = show ? show[i * 4] > 0 : 0;
      }
    let seen = shown;
    for (let k = 0; k < SLACK; k++) seen = spread(seen, w, h);
    const open = () => covers.map((v, i) => v && !ink[i]);
    for (const bit of pieces(open(), w, h)) if (bit.length <= SMALLEST) for (const i of bit) ink[i] = 1;      // a fleck between two lines
    const panels = pieces(open(), w, h), gone = new Uint8Array(size);
    for (const bit of pieces(part, w, h)) {                          // each fin or gun by itself: a line that hides one may lie behind the other
      const own = new Uint8Array(size);
      let mine = new Uint8Array(size), any = false;
      for (const i of bit) own[i] = 1;
      for (const panel of panels) {                                  // each panel of the body, between its lines, is in front of it or behind it
        let both = 0, unseen = 0;
        for (const i of panel) if (own[i]) { both++; if (!seen[i]) unseen++; }
        if (both && both >= Math.min(SMALLEST, bit.length) && unseen > both * 0.6) { any = true; for (const i of panel) mine[i] = 1; }
      }
      if (!any) continue;
      for (let k = 0; k < LINE; k++) { const more = spread(mine, w, h); for (let i = 0; i < size; i++) if (more[i] && covers[i] && ink[i]) mine[i] = 1; }
      for (let grew = true; grew;) {                                 // and any more of that line the sculpt's body hid
        grew = false;
        const more = spread(mine, w, h);
        for (let i = 0; i < size; i++) if (more[i] && !mine[i] && covers[i] && ink[i] && own[i] && !shown[i]) { mine[i] = 1; grew = true; }
      }
      for (const i of bit) if (mine[i]) gone[i] = 1;
    }
    let cut = false;
    for (let i = 0; i < size; i++) {
      if (!gone[i]) continue;
      const k = i * 4, u = from[i], a = under[u + 3] / 255;
      cut = true;
      if (a < 1) for (let j = 0; j < 3; j++) d[k + j] = Math.round(d[k + j] * (1 - a) + under[u + j] * a);      // the body's soft edge stays soft
      else d[k] = d[k + 1] = d[k + 2] = d[k + 3] = 0;
    }
    if (cut) done.push(name(c));
  }
  return done;
}
