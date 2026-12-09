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

/**
 * Renders the local app mark: rounded-square Midnight Black surface with a Royal/Primary dumbbell glyph.
 * Palette comes from centralized design tokens (no independent brand color drift).
 */
export function renderIconPng(size: number): Buffer {
  const theme = getBuiltInTheme('midnight-black');
  const bg = hexToRgb(theme.colors.surface);
  const fg = hexToRgb(theme.colors.primary);
  const accent = hexToRgb(theme.colors.primaryForeground);
  const ss = size < 48 ? 3 : 2;
  const n = size * ss;
  const out = new Uint8Array(size * size * 4);
  const radius = n * 0.22;
  const aa = 1.1;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy += 1) {
        for (let sx = 0; sx < ss; sx += 1) {
          const px = (x + (sx + 0.5) / ss) * ss;
          const py = (y + (sy + 0.5) / ss) * ss;
          const dBg = roundedBoxSdf(px, py, n / 2, n / 2, n * 0.47, n * 0.47, radius);
          const covBg = clamp01(0.5 - dBg / aa);
          // Dumbbell: center bar + inner & outer weight plates on both ends.
          const dBar = roundedBoxSdf(px, py, n / 2, n / 2, n * 0.25, n * 0.045, n * 0.035);
          const dL1 = roundedBoxSdf(px, py, n * 0.31, n / 2, n * 0.045, n * 0.19, n * 0.035);
          const dR1 = roundedBoxSdf(px, py, n * 0.69, n / 2, n * 0.045, n * 0.19, n * 0.035);
          const dL2 = roundedBoxSdf(px, py, n * 0.215, n / 2, n * 0.035, n * 0.135, n * 0.028);
          const dR2 = roundedBoxSdf(px, py, n * 0.785, n / 2, n * 0.035, n * 0.135, n * 0.028);
          const dGlyph = Math.min(dBar, dL1, dR1, dL2, dR2);
          const covGlyph = clamp01(0.5 - dGlyph / aa) * covBg;
          const dCollar = roundedBoxSdf(px, py, n / 2, n / 2, n * 0.085, n * 0.052, n * 0.025);
          const covCollar = clamp01(0.5 - dCollar / aa) * covBg;

          const pr = fg.r * covGlyph + bg.r * (1 - covGlyph);
          const pg = fg.g * covGlyph + bg.g * (1 - covGlyph);
          const pb = fg.b * covGlyph + bg.b * (1 - covGlyph);
          const cr = accent.r * covCollar + pr * (1 - covCollar);
          const cg = accent.g * covCollar + pg * (1 - covCollar);
          const cb = accent.b * covCollar + pb * (1 - covCollar);
          r += cr * covBg;
          g += cg * covBg;
          b += cb * covBg;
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
  fs.writeFileSync(path.join(rendererPublicDir, 'app-icon.png'), pngs.get(64)!);
  return { outDir, png512, icoPath, sizes };
}

const invokedDirectly = process.argv[1] ? path.resolve(process.argv[1]).endsWith('generate-icons.ts') : false;
if (invokedDirectly) {
  const res = generateIcons();
  process.stdout.write(`Generated ${res.sizes.length} local PNG icons + multi-size ICO in ${path.relative(process.cwd(), res.outDir)}\n`);
}
