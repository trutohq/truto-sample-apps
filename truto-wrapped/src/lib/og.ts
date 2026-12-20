// A shared story's link preview, drawn on the server: Slack, LinkedIn and the rest fetch the image and never run the page.
// Workers have no canvas, so this is a small one: rectangles, a circle, the pixel character (the engine's own drawChar)
// and text copied from glyph strips of the site's font (og-font.ts), saved as a PNG.
import { drawChar, finish, SW, SH, INK } from '../engine/sprites.js';
import { OUTFIT } from '../player/outfits.js';
import { CREW, DEFAULT_LOOK, lookSprite } from './look.ts';
import { TYPES } from './types.ts';
import { FONT, META } from './og-font.ts';

const W = 1200, H = 630, C = { lime: '#d4ff3a', cobalt: '#2c46ff', pink: '#ff8fd0', white: '#ffffff' };
type Spec = keyof typeof META.specs;
const rgbOf = (c: string) => { const h = c.length === 4 ? c.replace(/\w/g, x => x + x) : c, n = parseInt(h.slice(1, 7), 16); return [n >> 16, n >> 8 & 255, n & 255]; };

// Just enough of a 2D context for drawChar and finish: fillStyle, fillRect, getImageData and putImageData.
export class Pixels {
  width: number; height: number; data: Uint8ClampedArray; fill = [0, 0, 0];
  constructor(width: number, height: number) { this.width = width; this.height = height; this.data = new Uint8ClampedArray(width * height * 4); }
  set fillStyle(c: string) { this.fill = rgbOf(c); }
  fillRect(x: number, y: number, w: number, h: number, a = 1) {
    const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y)), x1 = Math.min(this.width, Math.round(x + w)), y1 = Math.min(this.height, Math.round(y + h));
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) this.blend(xx, yy, this.fill, a);
  }
  blend(x: number, y: number, [r, g, b]: number[], a: number) {
    const i = (y * this.width + x) * 4, d = this.data, k = 1 - a;
    d[i] = r * a + d[i] * k; d[i + 1] = g * a + d[i + 1] * k; d[i + 2] = b * a + d[i + 2] * k; d[i + 3] = 255 * a + d[i + 3] * k;
  }
  getImageData() { return { data: new Uint8ClampedArray(this.data) }; }
  putImageData(im: { data: Uint8ClampedArray }) { this.data.set(im.data); }
}

let glyphs: Promise<Uint8Array> | undefined;
const font = () => glyphs ??= new Response(new Blob([Uint8Array.from(atob(FONT), ch => ch.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer().then(b => new Uint8Array(b));
const glyph = (s: Spec, ch: string) => (META.specs[s].glyphs as Record<string, readonly number[]>)[ch] ?? META.specs[s].glyphs['?'];
const measure = (s: Spec, t: string) => [...t].reduce((w, ch) => w + glyph(s, ch)[2], 0);
function text(p: Pixels, a: Uint8Array, s: Spec, t: string, x: number, base: number, colour: string, alpha = 1) {
  const m = META.specs[s], col = rgbOf(colour);
  for (const ch of t) {
    const [gx, gw, adv] = glyph(s, ch), left = Math.round(x) - m.pad, top = base - m.base;
    for (let y = 0; y < m.h; y++) for (let i = 0; i < gw; i++) {
      const v = a[m.off + y * m.w + gx + i], px = left + i, py = top + y;
      if (v && px >= 0 && py >= 0 && px < p.width && py < p.height) p.blend(px, py, col, v / 255 * alpha);
    }
    x += adv;
  }
}
// Lines no wider than w, or null when it takes more than `max` of them.
function wrap(s: Spec, t: string, w: number, max: number) {
  const lines: string[] = [];
  for (const word of t.split(' ')) {
    const last = lines.at(-1);
    if (last !== undefined && measure(s, `${last} ${word}`) <= w) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines.length <= max && lines.every(l => measure(s, l) <= w) ? lines : null;
}

// One person (or a crew member), standing, arms up, in the work type's outfit: the cast of the summary card.
function person(look: any, type: string) {
  const s = new Pixels(SW, SH), o = { arm: 'up', side: 1, ex: 'happy', mouth: 'open', blink: 0, hold: 0, singed: 0, look: 0 };
  drawChar(s, look, o); finish(s, o);
  const fit = OUTFIT[type] || [];
  for (const [x, y, w, h, , bare] of fit) if (!bare) { s.fillStyle = INK; s.fillRect(x - 1, y, w + 2, h); s.fillRect(x, y - 1, w, h + 2); }
  for (const [x, y, w, h, c] of fit) { s.fillStyle = c; s.fillRect(x, y, w, h); }
  return s;
}
function stamp(p: Pixels, s: Pixels, x: number, y: number, k: number) {
  for (let sy = 0; sy < s.height; sy++) for (let sx = 0; sx < s.width; sx++) {
    const i = (sy * s.width + sx) * 4;
    if (s.data[i + 3]) { p.fill = [s.data[i], s.data[i + 1], s.data[i + 2]]; p.fillRect(x + sx * k, y + sy * k, k, k); }
  }
}

async function png(p: Pixels) {
  const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = (b: Uint8Array) => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const chunk = (type: string, body: Uint8Array) => {
    const out = new Uint8Array(12 + body.length), v = new DataView(out.buffer);
    v.setUint32(0, body.length); out.set([...type].map(c => c.charCodeAt(0)), 4); out.set(body, 8); v.setUint32(8 + body.length, crc(out.subarray(4, 8 + body.length)));
    return out;
  };
  const raw = new Uint8Array((p.width * 3 + 1) * p.height); // RGB rows, each after a 0 (no filter)
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) { const i = (y * p.width + x) * 4, o = y * (p.width * 3 + 1) + 1 + x * 3; raw[o] = p.data[i]; raw[o + 1] = p.data[i + 1]; raw[o + 2] = p.data[i + 2]; }
  const ihdr = new Uint8Array(13), v = new DataView(ihdr.buffer); v.setUint32(0, p.width); v.setUint32(4, p.height); ihdr.set([8, 2, 0, 0, 0], 8);
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  return new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', z), chunk('IEND', new Uint8Array())], { type: 'image/png' });
}

// The story as publicCards gives it (hidden cards already gone). Null when there is no work type to show.
export async function preview(c: any) {
  const type = c?.genre && TYPES[c.genre] ? c.genre : null;
  if (!type) return null;
  const a = await font(), p = new Pixels(W, H);
  p.fillStyle = C.cobalt; p.fillRect(0, 0, W, H);
  // the square, as on the summary card: lime, a pink sun, the cast standing on its floor
  const sx = 70, sy = 70, sw = 490, cx = sx + sw / 2, cy = sy + sw * .62, r = sw * .34;
  p.fillStyle = C.lime; p.fillRect(sx, sy, sw, sw);
  p.fillStyle = C.pink; for (let y = Math.ceil(cy - r); y < Math.min(sy + sw, cy + r); y++) { const h = Math.sqrt(r * r - (y - cy) ** 2); p.fillRect(cx - h, y, h * 2, 1); }
  const cast = c.personal ? [lookSprite(c.look || DEFAULT_LOOK)] : CREW.slice(9, 13), k = c.personal ? 6 : 5, gap = c.personal ? 0 : 110, feet = sy + sw - 32;
  cast.forEach((look, i) => stamp(p, person(look, type), Math.round(cx + (i - (cast.length - 1) / 2) * gap - SW * k / 2), feet - SH * k, k));
  // the words: the year, the type and its line, then two numbers
  const x = 610, w = W - x - 60;
  text(p, a, 'label', `${c.personal ? 'My' : 'Our'} ${c.year} Wrapped`, x, 112, C.white, .8);
  const big = wrap('big', type, w, 2), [size, lh] = big ? ['big', 84] as const : ['num', 68] as const; // a long name goes a size down
  let y = 112 + lh;
  for (const line of big || wrap('num', type, w, 2) || [type]) { text(p, a, size, line, x, y, C.white); y += lh; }
  y += 2;
  for (const line of wrap('body', TYPES[type], w, 2) || [TYPES[type]]) { text(p, a, 'body', line, x, y, C.white, .85); y += 38; }
  const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
  const stats = [c.closed?.total && [c.personal ? 'Closed' : 'Closed together', fmt(c.closed.total) + (c.closed.more ? '+' : '')], c.meetings?.hours && ['Meeting hours', fmt(c.meetings.hours)],
    c.tools?.length && ['Tools', String(c.tools.length)]].filter(Boolean).slice(0, 2) as string[][];
  stats.forEach(([label, value], i) => { text(p, a, 'label', label, x + i * 270, 470, C.white, .8); text(p, a, 'num', value, x + i * 270, 536, C.lime); });
  const site = 'wrapped.builtwithtruto.dev';
  text(p, a, 'label', site, x, H - 34, C.white, .7);
  return png(p);
}
