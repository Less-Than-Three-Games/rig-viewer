// Reads boxes out of a PNG row by row, without ever opening the whole picture: a big template sheet (Brotund's is about
// 80 megapixels, 300 MB opened) is more than a phone's browser may allow. Colours are taken as they are in the file.

const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** { w, h, read(boxes) }, or null when this is not a kind of PNG read here (interlaced, under 8 bits) or the browser cannot unpack it. */
export async function openPng(blob) {
  if (typeof DecompressionStream === 'undefined') return null;
  const file = new Uint8Array(await blob.arrayBuffer()), at = new DataView(file.buffer);
  if (file.length < 33 || at.getUint32(0) !== 0x89504e47 || at.getUint32(4) !== 0x0d0a1a0a) return null;
  const w = at.getUint32(16), h = at.getUint32(20), depth = file[24], type = file[25];
  if (!(depth === 8 || (depth === 16 && type !== 3)) || !(type in CHANNELS) || file[28] !== 0) return null;
  const parts = [];
  let colours = null, clear = null;
  for (let p = 8; p + 12 <= file.length;) {
    const n = at.getUint32(p), name = String.fromCharCode(...file.subarray(p + 4, p + 8)), body = file.subarray(p + 8, p + 8 + n);
    if (name === 'PLTE') colours = body;
    else if (name === 'tRNS') clear = body;
    else if (name === 'IDAT') parts.push(body);
    else if (name === 'IEND') break;
    p += 12 + n;
  }
  if (clear && type !== 3) return null;                             // one colour named as see-through: rare, left to the browser
  if (type === 3 && !colours) return null;
  return { w, h, read: boxes => read(parts, { w, h, depth, type, colours, clear }, boxes) };
}

/**
 * boxes: [{ x, y, w, h }], all inside the picture. Returns { images, corners }: images[i] is an ImageData, or null where
 * the box is empty; corners are the alphas of the picture's four corners.
 */
async function read(parts, { w, h, depth, type, colours, clear }, boxes) {
  const wide = depth / 8, bpp = CHANNELS[type] * wide, stride = w * bpp;
  const images = boxes.map(() => null), corners = [];
  const byTop = boxes.map((b, i) => i).sort((a, b) => boxes[a].y - boxes[b].y);
  let next = 0, open = [], row = new Uint8Array(stride), above = new Uint8Array(stride), filter = -1, filled = 0, y = 0;
  const alpha = x => type === 6 ? row[x * bpp + 3 * wide] : type === 4 ? row[x * bpp + wide] : type === 3 ? (clear && row[x] < clear.length ? clear[row[x]] : 255) : 255;

  const line = () => {
    unfilter(filter, row, above, bpp);
    if (y === 0 || y === h - 1) corners.push(alpha(0), alpha(w - 1));
    while (next < byTop.length && boxes[byTop[next]].y <= y) open.push(byTop[next++]);
    open = open.filter(i => boxes[i].y + boxes[i].h > y);
    for (const i of open) {
      const b = boxes[i];
      let out = images[i]?.data, o = (y - b.y) * b.w * 4;
      for (let x = b.x; x < b.x + b.w; x++, o += 4) {
        const a = alpha(x);
        if (!a) continue;
        if (!out) out = (images[i] = new ImageData(b.w, b.h)).data;      // made only once there is paint in it
        const k = x * bpp;
        if (type === 3) { const c = row[k] * 3; out[o] = colours[c]; out[o + 1] = colours[c + 1]; out[o + 2] = colours[c + 2]; }
        else if (type === 2 || type === 6) { out[o] = row[k]; out[o + 1] = row[k + wide]; out[o + 2] = row[k + 2 * wide]; }
        else out[o] = out[o + 1] = out[o + 2] = row[k];
        out[o + 3] = a;
      }
    }
    [row, above] = [above, row];
    y++;
  };

  let sent = 0;
  const reader = new ReadableStream({ pull(c) { if (sent < parts.length) c.enqueue(parts[sent++]); else c.close(); } })
    .pipeThrough(new DecompressionStream('deflate')).getReader();
  while (y < h) {
    const { done, value } = await reader.read();
    if (done) break;
    for (let p = 0; p < value.length && y < h;) {
      if (filter < 0) { filter = value[p++]; filled = 0; continue; }
      const n = Math.min(stride - filled, value.length - p);
      row.set(value.subarray(p, p + n), filled);
      filled += n; p += n;
      if (filled === stride) { line(); filter = -1; }
    }
  }
  reader.cancel().catch(() => {});
  if (y < h) throw new Error('This PNG is cut short: export it again.');
  return { images, corners };
}

function unfilter(kind, row, above, bpp) {
  const n = row.length;
  if (kind === 1) for (let i = bpp; i < n; i++) row[i] += row[i - bpp];
  else if (kind === 2) for (let i = 0; i < n; i++) row[i] += above[i];
  else if (kind === 3) {
    for (let i = 0; i < bpp; i++) row[i] += above[i] >> 1;
    for (let i = bpp; i < n; i++) row[i] += (row[i - bpp] + above[i]) >> 1;
  } else if (kind === 4) {
    for (let i = 0; i < bpp; i++) row[i] += above[i];
    for (let i = bpp; i < n; i++) {
      const a = row[i - bpp], b = above[i], c = above[i - bpp], pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
      row[i] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    }
  }
}
