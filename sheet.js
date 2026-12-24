// Cuts the artist's drawn layer (a transparent PNG the size of the template sheet) into the creature's sprites.
// The same job as Editor/TraceArtImporter.cs, with the same rules: exact sheet size, an empty box keeps its
// sprite, each box is shrunk to the sprite's size weighting colour by alpha.

const BITMAP = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };

export function canvasFor(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

let scratch;
async function pixels(source, x, y, w, h) {
  const bmp = await createImageBitmap(source, x, y, w, h, BITMAP);
  scratch ||= canvasFor(1, 1);
  scratch.width = w; scratch.height = h;
  const ctx = scratch.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return ctx.getImageData(0, 0, w, h);
}

function shrink(src, tw, th) {
  const fx = Math.max(1, Math.floor(src.width / tw)), fy = Math.max(1, Math.floor(src.height / th));
  const out = new ImageData(tw, th), a = src.data, o = out.data;
  for (let y = 0; y < th; y++)
    for (let x = 0; x < tw; x++) {
      let r = 0, g = 0, b = 0, al = 0, n = 0;
      for (let j = 0; j < fy; j++)
        for (let i = 0; i < fx; i++) {
          // (rows are counted from the bottom in Unity; boxes are whole multiples, so this is the same grouping)
          const k = ((y * fy + j) * src.width + x * fx + i) * 4, w = a[k + 3];
          r += a[k] * w; g += a[k + 1] * w; b += a[k + 2] * w; al += w; n++;
        }
      if (al > 0) o.set([Math.round(r / al), Math.round(g / al), Math.round(b / al), Math.round(al / n)], (y * tw + x) * 4);
    }
  return out;
}

const one = bmp => {                                // (not the shared canvas: these run together)
  const ctx = canvasFor(1, 1).getContext('2d');
  ctx.drawImage(bmp, 0, 0);
  return ctx.getImageData(0, 0, 1, 1);
};

const size = async blob => {
  const bmp = await createImageBitmap(blob);
  const s = [bmp.width, bmp.height];
  bmp.close();
  return s;
};

/**
 * layout: <Name>_template_layout.json. Returns { images: Map(cell file -> ImageData), warnings: [], blank: n }.
 * Throws with a message for the artist when the file cannot be used.
 */
export async function cutSheet(blob, layout, progress) {
  const sheet = await createImageBitmap(blob, BITMAP);
  try { return await cut(sheet, layout, progress); }
  finally { sheet.close(); }
}

async function cut(sheet, layout, progress) {
  const W = sheet.width, H = sheet.height;
  if (W !== layout.sheet.w || H !== layout.sheet.h)
    throw new Error(`This picture is ${W}×${H} but the template sheet is ${layout.sheet.w}×${layout.sheet.h}. Export your drawing layer at the sheet's own size, without resizing or cropping.`);
  // the corners of the sheet are outside every box: paint there means the sheet itself was exported too
  const corners = await Promise.all([[0, 0], [W - 1, 0], [0, H - 1], [W - 1, H - 1]].map(([x, y]) => createImageBitmap(sheet, x, y, 1, 1, BITMAP).then(one)));
  if (corners.every(c => c.data[3] === 255))
    throw new Error('This picture has a solid background. Hide the template and background layers and export only your drawing, as a transparent PNG.');

  const images = new Map(), warnings = [], edge = [];
  let blank = 0, done = 0;
  for (const c of layout.cells) {
    const px = await pixels(sheet, c.x, c.y, c.w, c.h);
    let used = false;
    for (let i = 3; i < px.data.length; i += 4) if (px.data[i] > 0) { used = true; break; }
    progress?.(++done, layout.cells.length);
    if (!used) { blank++; continue; }
    const out = c.w !== c.srcW || c.h !== c.srcH ? shrink(px, c.srcW, c.srcH) : px;
    const d = out.data, w = out.width, h = out.height;
    let touches = false;
    for (let x = 0; x < w && !touches; x++) touches = d[x * 4 + 3] > 0 || d[((h - 1) * w + x) * 4 + 3] > 0;
    for (let y = 0; y < h && !touches; y++) touches = d[y * w * 4 + 3] > 0 || d[(y * w + w - 1) * 4 + 3] > 0;
    if (touches) edge.push(c.file);
    images.set(c.file, out);
  }
  if (edge.length) warnings.push(`Art touches the edge of its box (it may be cut off): ${edge.map(f => f.replace('Parts/', '').replace('.png', '')).join(', ')}`);
  if (blank === layout.cells.length) warnings.push('Every box is empty: is this the blank art layer?');
  return { images, warnings, blank };
}

/** Single part pictures named like the sprites (Head_S.png). */
export async function partImage(blob) {
  const [w, h] = await size(blob);
  return pixels(blob, 0, 0, w, h);
}
