import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { getBuiltInTheme } from '../src/shared/design-tokens/presets';
import { hexToRgb } from '../src/shared/design-tokens/color';

export interface GeneratedIcons {
  outDir: string;
  png512: string;
  icoPath: string;
  sizes: number[];
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

export function encodeRgbaPng(size: number, rgba: Uint8Array): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (stride + 1)] = 0; // filter none (deterministic)
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', new Uint8Array(0)),
  ]);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function roundedBoxSdf(px: number, py: number, cx: number, cy: number, hw: number, hh: number, r: number): number {
  const qx = Math.abs(px - cx) - (hw - r);
  const qy = Math.abs(py - cy) - (hh - r);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

function mixRgb(a: Rgb, b: Rgb, w: number): Rgb {
  const t = clamp01(w);
  return { r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t };
}

/** Maps a 40x40 SVG viewBox rounded rect into the icon's inner [0.20..0.80] mark region. */
function svgRectSdf(px: number, py: number, n: number, x: number, y: number, w: number, h: number, rx: number): number {
  const s = n * 0.6 / 40;
  const o = n * 0.2;
  return roundedBoxSdf(px, py, o + (x + w / 2) * s, o + (y + h / 2) * s, (w / 2) * s, (h / 2) * s, rx * s);
}

/**
 * Renders the local app mark: top-lit Midnight Black squircle, hairline inner rim, and a vertical
 * gold-gradient dumbbell matching BrandMark. Palette comes solely from centralized design tokens.
 */
export function renderIconPng(size: number): Buffer {
  const theme = getBuiltInTheme('midnight-black');
  const c = theme.colors;
  const baseTop = hexToRgb(c.surface);
  const baseBottom = hexToRgb(c.bg);
  const goldTop = hexToRgb(c.accent);
  const goldMid = hexToRgb(c.primary);
  const goldBottom = hexToRgb(c.primaryActive);
  const ss = size < 48 ? 3 : 2;
  const n = size * ss;
  const out = new Uint8Array(size * size * 4);
  const radius = n * 0.27;
  const aa = 1.15;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy += 1) {
        for (let sx = 0; sx < ss; sx += 1) {
          const px = (x + (sx + 0.5) / ss) * ss;
          const py = (y + (sy + 0.5) / ss) * ss;
          const v = py / n;
          const dBg = roundedBoxSdf(px, py, n / 2, n / 2, n * 0.47, n * 0.47, radius);
          const covBg = clamp01(0.5 - dBg / aa);

          // Base squircle: subtle vertical depth + soft top-center sheen from primary gold.
          let col = mixRgb(baseTop, baseBottom, v * 0.85);
          const sheen = Math.max(0, 1 - Math.hypot((px / n - 0.5) / 0.55, (v - 0.05) / 0.6)) * 0.09;
          col = mixRgb(col, goldMid, sheen);

          // Hairline top inner rim (non-textual bevel).
          const rimBand = Math.max(0, 1 - Math.abs(dBg + n * 0.014) / (n * 0.008));
          const rimWeight = rimBand * Math.max(0, 1 - v * 1.7) * 0.28;
          col = mixRgb(col, goldTop, rimWeight);

          // Dumbbell glyph aligned with BrandMark's 40x40 viewBox.
          const dOuterL = svgRectSdf(px, py, n, 5, 13.5, 4, 13, 1.6);
          const dOuterR = svgRectSdf(px, py, n, 31, 13.5, 4, 13, 1.6);
          const dInnerL = svgRectSdf(px, py, n, 10.5, 10, 4.2, 20, 1.8);
          const dInnerR = svgRectSdf(px, py, n, 25.3, 10, 4.2, 20, 1.8);
          const dBar = svgRectSdf(px, py, n, 14.7, 17.8, 10.6, 4.4, 1.6);
          const covOuter = clamp01(0.5 - Math.min(dOuterL, dOuterR) / aa) * 0.8;
          const covInner = clamp01(0.5 - Math.min(dInnerL, dInnerR, dBar) / aa);
          const glyphT = clamp01((v - 0.32) / 0.36);
          const gold = glyphT < 0.5 ? mixRgb(goldTop, goldMid, glyphT * 2) : mixRgb(goldMid, goldBottom, (glyphT - 0.5) * 2);
          col = mixRgb(col, gold, Math.max(covOuter, covInner) * covBg);

          r += col.r * covBg;
          g += col.g * covBg;
          b += col.b * covBg;
          a += covBg;
        }
      }
      const samples = ss * ss;
      const idx = (y * size + x) * 4;
      out[idx] = Math.round(r / samples);
      out[idx + 1] = Math.round(g / samples);
      out[idx + 2] = Math.round(b / samples);
      out[idx + 3] = Math.round((a / samples) * 255);
    }
  }
  return encodeRgbaPng(size, out);
}

export function encodeIco(entries: ReadonlyArray<{ size: number; png: Buffer }>): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // icon
  header.writeUInt16LE(entries.length, 4);
  const dir = Buffer.alloc(16 * entries.length);
  let offset = 6 + dir.length;
  entries.forEach((e, i) => {
    const at = i * 16;
    dir[at] = e.size >= 256 ? 0 : e.size;
    dir[at + 1] = e.size >= 256 ? 0 : e.size;
    dir[at + 2] = 0;
    dir[at + 3] = 0;
    dir.writeUInt16LE(1, at + 4);
    dir.writeUInt16LE(32, at + 6);
    dir.writeUInt32LE(e.png.length, at + 8);
    dir.writeUInt32LE(offset, at + 12);
    offset += e.png.length;
  });
  return Buffer.concat([header, dir, ...entries.map((e) => e.png)]);
}

export function generateIcons(outDir = path.resolve('build/icons'), rendererPublicDir = path.resolve('src/renderer/public')): GeneratedIcons {
  fs.mkdirSync(outDir, { recursive: true });
  const sizes = [16, 24, 32, 48, 64, 128, 256, 512];
  const pngs = new Map<number, Buffer>();
  for (const size of sizes) {
    const png = renderIconPng(size);
    pngs.set(size, png);
    fs.writeFileSync(path.join(outDir, `icon-${size}.png`), png);
  }
  const png512 = path.join(outDir, 'icon.png');
  fs.writeFileSync(png512, pngs.get(512)!);
  const icoPath = path.join(outDir, 'icon.ico');
  fs.writeFileSync(
    icoPath,
    encodeIco([16, 24, 32, 48, 64, 128, 256].map((s) => ({ size: s, png: pngs.get(s)! }))),
  );
  fs.mkdirSync(rendererPublicDir, { recursive: true });
  fs.writeFileSync(path.join(rendererPublicDir, 'app-icon.png'), pngs.get(128)!);
  return { outDir, png512, icoPath, sizes };
}

const invokedDirectly = process.argv[1] ? path.resolve(process.argv[1]).endsWith('generate-icons.ts') : false;
if (invokedDirectly) {
  const res = generateIcons();
  process.stdout.write(`Generated ${res.sizes.length} local PNG icons + multi-size ICO in ${path.relative(process.cwd(), res.outDir)}\n`);
}
