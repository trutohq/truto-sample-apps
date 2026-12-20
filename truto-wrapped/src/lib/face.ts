// A profile photo (a data: URI) as a small pixel portrait (a PNG data: URI). It runs on the server while a Wrapped is
// built, so it works from the page and from Claude alike. Only the pixels are kept, never the photo.
import jpeg from 'jpeg-js';
import { convertIndexedToRgb, decode, encode } from 'fast-png';
export const FACE = 36; // pixels across

type Img = { width: number; height: number; at(x: number, y: number): [number, number, number] };

function read(photo: string): Img | null {
  const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(photo);
  if (!m) return null; // shortcut: GIF and WebP photos get no portrait, add a decoder if people ask
  const bytes = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0));
  let width: number, height: number, data: ArrayLike<number>, ch = 4, shift = 0;
  if (m[1] === 'jpeg') ({ width, height, data } = jpeg.decode(bytes, { useTArray: true, maxResolutionInMP: 4, maxMemoryUsageInMB: 64 }));
  else {
    // The size is in the header: check it before unpacking, so a tiny file can't fill the Worker's memory.
    const v = new DataView(bytes.buffer);
    if (v.getUint32(16) * v.getUint32(20) > 4e6) return null;
    const p = decode(bytes);
    ({ width, height } = p); shift = p.depth === 16 ? 8 : 0;
    if (p.palette) { data = convertIndexedToRgb(p); ch = p.palette[0].length; } else { if (p.depth < 8) return null; data = p.data; ch = p.channels; }
  }
  return { width, height, at: (x, y) => {
    const i = (y * width + x) * ch, a = ch === 2 || ch === 4 ? (data[i + ch - 1] >> shift) / 255 : 1;
    return [0, 1, 2].map(k => (data[i + (ch < 3 ? 0 : k)] >> shift) * a + 255 * (1 - a)) as [number, number, number]; // clear parts become white
  } };
}

// clean: the wall came off, so the head stands free and reads well even when small.
export function pixelFace(photo: string): { img: string; clean: boolean } | null {
  const im = read(photo);
  if (!im) return null;
  if (drawn(im)) return null;
  // Profile photos sit a little above centre; losing the edges keeps the face big enough to read.
  const s = Math.min(im.width, im.height) * .68, left = (im.width - s) / 2, top = (im.height - s) * .28, p = new Uint8Array(FACE * FACE * 4), step = 255 / 9;
  for (let y = 0; y < FACE; y++) for (let x = 0; x < FACE; x++) {
    // Every photo pixel under this one is averaged, so no detail is skipped.
    const sum = [0, 0, 0], x0 = Math.floor(left + x * s / FACE), y0 = Math.floor(top + y * s / FACE);
    const x1 = Math.max(x0 + 1, Math.floor(left + (x + 1) * s / FACE)), y1 = Math.max(y0 + 1, Math.floor(top + (y + 1) * s / FACE));
    for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) im.at(u, v).forEach((c, k) => { sum[k] += c; });
    const c = sum.map(v => v / ((x1 - x0) * (y1 - y0))), l = c[0] * .3 + c[1] * .59 + c[2] * .11, i = (y * FACE + x) * 4;
    // Fewer, stronger colours: what makes it read as pixel art and not a blurry photo.
    for (let k = 0; k < 3; k++) p[i + k] = Math.round(Math.max(0, Math.min(255, (l + (c[k] - l) * 1.2 - 128) * 1.15 + 128)) / step) * step;
    p[i + 3] = 255;
  }
  const clean = cutOut(p);
  return { clean, img: 'data:image/png;base64,' + btoa(String.fromCharCode(...encode({ width: FACE, height: FACE, data: p, channels: 4 }))) };
}

// GitHub's default pattern and a name's initials are one or two flat colours. They aren't a face, so they get no portrait.
function drawn(im: Img) {
  const n = new Map<string, number>();
  for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) { const k = im.at(Math.floor((x + .5) * im.width / 40), Math.floor((y + .5) * im.height / 40)).map(c => c >> 3).join(); n.set(k, (n.get(k) || 0) + 1); }
  const [a = 0, b = 0] = [...n.values()].sort((x, y) => y - x);
  return a + b > 1600 * .9;
}

// A plain background comes off, so the head stands free. A busy one stays, and the portrait is framed instead.
function cutOut(p: Uint8Array) {
  const N = FACE, at = (i: number) => [p[i * 4], p[i * 4 + 1], p[i * 4 + 2]], far = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const l = at(0), r = at(N - 1);
  if (far(l, r) > 70) return false;
  const next = (i: number) => { const x = i % N; return [x ? i - 1 : -1, x < N - 1 ? i + 1 : -1, i - N, i < N * (N - 1) ? i + N : -1].filter(j => j >= 0); };
  const flood = (from: number[], ok: (i: number) => boolean) => { const seen = new Set<number>(), q = [...from]; while (q.length) { const i = q.pop()!; if (!seen.has(i) && ok(i)) { seen.add(i); q.push(...next(i)); } } return seen; };
  const edge = Array.from({ length: N }, (_, k) => [k, k * N, k * N + N - 1]).flat();
  const wall = flood(edge, i => Math.min(far(at(i), l), far(at(i), r)) <= 62);
  const middle = [...wall].filter(i => { const x = i % N, y = i / N | 0; return x > N * .36 && x < N * .64 && y > N * .36 && y < N * .64; }).length;
  if (wall.size < N * N * .15 || middle > N * N * .01) return false; // too little came off, or it ate into the face
  // Keep only the biggest piece left: the person, not specks of the wall.
  let best = new Set<number>();
  const used = new Set<number>();
  for (let i = 0; i < N * N; i++) if (!wall.has(i) && !used.has(i)) { const part = flood([i], j => !wall.has(j)); part.forEach(j => used.add(j)); if (part.size > best.size) best = part; }
  for (let i = 0; i < N * N; i++) if (!best.has(i)) p[i * 4 + 3] = 0;
  return true;
}
