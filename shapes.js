// Part shapes the artist has still to design (Asith, 2026-12-29): the template sheet has boxes for them, but the game has no pictures yet,
// so the exported rig does not know them. They are made here from the sheet's layout, to be seen on the moving rig before they go in.
// A box for such a shape says which original it stands in for ("like") and has room round it: its size and pivot are its own.

/** Adds the sheet's undrawn shapes to the rig's data. Each new sprite has 'like', the sprite it stands in for. */
export function addShapes(data, layout) {
  const spriteOf = new Map(data.sprites.map((s, i) => [s.cell, i])), have = new Set(data.variants.map(v => `${v.name}/${v.set}`));
  const groups = new Map();
  for (const c of layout?.cells || []) {
    const key = `${c.variant}/${c.sprite}`;
    if (!c.like || !spriteOf.has(c.like) || have.has(key)) continue;
    const like = spriteOf.get(c.like), scale = layout.scale || 1;
    const sprite = { cell: c.file, w: c.srcW, h: c.srcH, px: c.pivotPx[0] / scale, py: c.srcH - c.pivotPx[1] / scale, ppu: data.sprites[like].ppu, like };
    if (!groups.has(key)) groups.set(key, { name: c.variant, set: c.sprite, by: new Map() });
    groups.get(key).by.set(like, data.sprites.push(sprite) - 1);
  }
  for (const { name, set, by } of groups.values()) {
    const own = originals(data, set);
    if (own) data.variants.push({ name, set, ...own, boxes: own.sprites.map(i => by.get(i) ?? -1), blurBox: by.get(own.blur) ?? -1, like: own });
  }
}

/** The creature's own pictures of a sprite set, wherever its parts use it. Null: none does. */
function originals(data, set) {
  for (const p of data.parts) {
    if (p.set === set) return { sprites: p.sprites, blur: p.blur };
    if (p.twinName === set && p.twin?.length) return { sprites: p.twin, blur: -1 };
    if (p.outerName === set && p.outer?.length) return { sprites: p.outer, blur: -1 };
  }
  return null;
}

/** Puts each shape's drawn pictures in, and the original's where a box is still empty. drawn(cell) says whether there is a drawing. */
export function fillShapes(data, drawn) {
  const pick = (box, like) => box >= 0 && drawn(data.sprites[box].cell) ? box : like;
  for (const v of data.variants) if (v.boxes) {
    v.sprites = v.boxes.map((b, i) => pick(b, v.like.sprites[i]));
    v.blur = pick(v.blurBox, v.like.blur);
  }
}

/** How much of a shape is drawn: { done, of }, or null for one the game has already. */
export function progress(data, name) {
  const boxes = data.variants.filter(v => v.name === name && v.boxes).flatMap(v => [...v.boxes, v.blurBox]).filter(b => b >= 0);
  const shown = new Set(data.variants.filter(v => v.name === name && v.boxes).flatMap(v => [...v.sprites, v.blur]));
  return boxes.length ? { done: boxes.filter(b => shown.has(b)).length, of: boxes.length } : null;
}

/**
 * The original's depth map for a bigger picture of another shape: laid on the same pivot, and carried outwards from the
 * original's outline, since the new one can reach further. (The game needs a real one; this is near enough to judge the drawing.)
 * depth, picture: canvases or bitmaps of the original. Returns ImageData the size of 'to'.
 */
export function widerDepth(depth, picture, from, to, canvasFor) {
  const read = image => {
    const ctx = canvasFor(to.w, to.h).getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, Math.round(to.px - from.px), Math.round((to.h - to.py) - (from.h - from.py)));
    return ctx.getImageData(0, 0, to.w, to.h);
  };
  const out = read(depth), solid = read(picture).data, d = new Uint32Array(out.data.buffer), n = to.w * to.h;
  const seen = new Uint8Array(n), queue = new Int32Array(n);
  let end = 0;
  for (let i = 0; i < n; i++) if (solid[i * 4 + 3] > 127) { seen[i] = 1; queue[end++] = i; }
  for (let at = 0; at < end; at++) {
    const i = queue[at], x = i % to.w;
    for (const k of [x > 0 ? i - 1 : -1, x < to.w - 1 ? i + 1 : -1, i - to.w, i + to.w])
      if (k >= 0 && k < n && !seen[k]) { seen[k] = 1; d[k] = d[i]; queue[end++] = k; }
  }
  return out;
}
