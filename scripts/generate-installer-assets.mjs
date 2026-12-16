import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('build');
fs.mkdirSync(outDir, { recursive: true });

const colors = {
  background: [11, 18, 14],
  backgroundAlt: [17, 29, 21],
  line: [39, 58, 43],
  lime: [199, 255, 0],
  white: [246, 249, 243],
  muted: [166, 184, 168],
};

const supersample = 4;

function makeCanvas(width, height, color) {
  return {
    width,
    height,
    rasterWidth: width * supersample,
    rasterHeight: height * supersample,
    pixels: new Uint8Array(width * height * supersample * supersample * 3).fill(0),
    color,
  };
}

function pixel(canvas, x, y, color) {
  if (x < 0 || y < 0 || x >= canvas.rasterWidth || y >= canvas.rasterHeight) return;
  const index = (y * canvas.rasterWidth + x) * 3;
  canvas.pixels[index] = color[0];
  canvas.pixels[index + 1] = color[1];
  canvas.pixels[index + 2] = color[2];
}

function rect(canvas, x, y, width, height, color) {
  const x0 = Math.max(0, Math.floor(x * supersample));
  const y0 = Math.max(0, Math.floor(y * supersample));
  const x1 = Math.min(canvas.rasterWidth, Math.ceil((x + width) * supersample));
  const y1 = Math.min(canvas.rasterHeight, Math.ceil((y + height) * supersample));
  for (let py = y0; py < y1; py += 1) {
    for (let px = x0; px < x1; px += 1) pixel(canvas, px, py, color);
  }
}

function circle(canvas, cx, cy, radius, color) {
  const rasterCx = cx * supersample;
  const rasterCy = cy * supersample;
  const rasterRadius = radius * supersample;
  for (let y = Math.floor(rasterCy - rasterRadius); y <= Math.ceil(rasterCy + rasterRadius); y += 1) {
    for (let x = Math.floor(rasterCx - rasterRadius); x <= Math.ceil(rasterCx + rasterRadius); x += 1) {
      if ((x - rasterCx) ** 2 + (y - rasterCy) ** 2 <= rasterRadius ** 2) pixel(canvas, x, y, color);
    }
  }
}

function line(canvas, x1, y1, x2, y2, thickness, color) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const steps = Math.max(Math.abs(dx), Math.abs(dy), 1) * supersample;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    circle(canvas, x1 + dx * t, y1 + dy * t, thickness / 2, color);
  }
}

function drawBitmap(canvas, filePath, xOffset, yOffset) {
  const bitmap = fs.readFileSync(filePath);
  if (bitmap.toString('ascii', 0, 2) !== 'BM' || bitmap.readUInt16LE(28) !== 24) {
    throw new Error(`Expected a 24-bit BMP bitmap at ${filePath}`);
  }
  const width = bitmap.readInt32LE(18);
  const signedHeight = bitmap.readInt32LE(22);
  const height = Math.abs(signedHeight);
  const topDown = signedHeight < 0;
  const dataOffset = bitmap.readUInt32LE(10);
  const rowBytes = Math.ceil((width * 3) / 4) * 4;
  for (let y = 0; y < height; y += 1) {
    const storedY = topDown ? y : height - y - 1;
    for (let x = 0; x < width; x += 1) {
      const index = dataOffset + storedY * rowBytes + x * 3;
      rect(canvas, xOffset + x, yOffset + y, 1, 1, [bitmap[index + 2], bitmap[index + 1], bitmap[index]]);
    }
  }
}

const glyphs = {
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  ' ': ['000', '000', '000', '000', '000', '000', '000'],
};

function drawText(canvas, text, x, y, scale, color, spacing = scale) {
  const glyphWidth = 5 * scale;
  const totalWidth = text.length * glyphWidth + Math.max(0, text.length - 1) * spacing;
  let startX = Math.round(x - totalWidth / 2);
  for (const char of text) {
    const glyph = glyphs[char];
    if (glyph) {
      glyph.forEach((row, rowIndex) => {
        [...row].forEach((value, columnIndex) => {
          if (value === '1') rect(canvas, startX + columnIndex * scale, y + rowIndex * scale, scale, scale, color);
        });
      });
    }
    startX += glyphWidth + spacing;
  }
}

function dumbbell(canvas, cx, cy, scale, color) {
  line(canvas, cx - 18 * scale, cy, cx + 18 * scale, cy, 4 * scale, color);
  rect(canvas, cx - 23 * scale, cy - 9 * scale, 5 * scale, 18 * scale, color);
  rect(canvas, cx - 30 * scale, cy - 13 * scale, 6 * scale, 26 * scale, color);
  rect(canvas, cx + 18 * scale, cy - 9 * scale, 5 * scale, 18 * scale, color);
  rect(canvas, cx + 24 * scale, cy - 13 * scale, 6 * scale, 26 * scale, color);
}

function saveBmp(filePath, canvas) {
  const rowBytes = Math.ceil((canvas.width * 3) / 4) * 4;
  const pixelBytes = rowBytes * canvas.height;
  const buffer = Buffer.alloc(54 + pixelBytes);
  buffer.write('BM', 0, 2, 'ascii');
  buffer.writeUInt32LE(buffer.length, 2);
  buffer.writeUInt32LE(54, 10);
  buffer.writeUInt32LE(40, 14);
  buffer.writeInt32LE(canvas.width, 18);
  buffer.writeInt32LE(canvas.height, 22);
  buffer.writeUInt16LE(1, 26);
  buffer.writeUInt16LE(24, 28);
  buffer.writeUInt32LE(0, 30);
  buffer.writeUInt32LE(pixelBytes, 34);
  buffer.writeInt32LE(2835, 38);
  buffer.writeInt32LE(2835, 42);

  for (let y = 0; y < canvas.height; y += 1) {
    const outputRow = canvas.height - y - 1;
    for (let x = 0; x < canvas.width; x += 1) {
      const sums = [0, 0, 0];
      for (let sampleY = 0; sampleY < supersample; sampleY += 1) {
        for (let sampleX = 0; sampleX < supersample; sampleX += 1) {
          const sourceIndex = ((y * supersample + sampleY) * canvas.rasterWidth + x * supersample + sampleX) * 3;
          sums[0] += canvas.pixels[sourceIndex];
          sums[1] += canvas.pixels[sourceIndex + 1];
          sums[2] += canvas.pixels[sourceIndex + 2];
        }
      }
      const samples = supersample * supersample;
      const targetIndex = 54 + outputRow * rowBytes + x * 3;
      buffer[targetIndex] = Math.round(sums[2] / samples);
      buffer[targetIndex + 1] = Math.round(sums[1] / samples);
      buffer[targetIndex + 2] = Math.round(sums[0] / samples);
    }
  }
  fs.writeFileSync(filePath, buffer);
}

const sidebar = makeCanvas(164, 314, colors.background);
rect(sidebar, 0, 0, sidebar.width, sidebar.height, colors.background);
rect(sidebar, 0, 0, sidebar.width, 4, colors.lime);
rect(sidebar, 0, 4, sidebar.width, 310, colors.background);
rect(sidebar, 0, 147, sidebar.width, 1, colors.line);
rect(sidebar, 0, 270, sidebar.width, 1, colors.line);

// Quiet geometric accents stay behind the brand and never compete with UI copy.
circle(sidebar, 164, 233, 78, colors.backgroundAlt);
circle(sidebar, 164, 233, 64, colors.background);
circle(sidebar, 0, 314, 55, colors.backgroundAlt);
circle(sidebar, 0, 314, 42, colors.background);
circle(sidebar, 82, 62, 32, colors.lime);
dumbbell(sidebar, 82, 62, 1, colors.background);
drawText(sidebar, 'GYMORA', 82, 108, 3, colors.white, 2);
rect(sidebar, 22, 139, 37, 3, colors.lime);
drawBitmap(sidebar, path.join(outDir, 'installerArabicLabels.bmp'), 0, 151);
rect(sidebar, 22, 284, 120, 1, colors.line);
rect(sidebar, 22, 284, 7, 7, colors.lime);
rect(sidebar, 36, 286, 97, 1, colors.line);
saveBmp(path.join(outDir, 'installerSidebar.bmp'), sidebar);

const header = makeCanvas(150, 57, colors.background);
rect(header, 0, 0, header.width, header.height, colors.background);
rect(header, 0, 0, 4, header.height, colors.lime);
circle(header, 31, 28, 19, colors.lime);
dumbbell(header, 31, 28, 0.58, colors.background);
drawText(header, 'GYMORA', 98, 23, 2, colors.white, 2);
rect(header, 57, 42, 55, 2, colors.lime);
saveBmp(path.join(outDir, 'installerHeader.bmp'), header);

console.log('Generated high-contrast GYMORA NSIS installer artwork (RTL-friendly, 24-bit BMP).');
