#!/usr/bin/env node
// Dependency-free icon generator: rasterises a simple train-front glyph on a brand-blue rounded square
// into icons/icon-{16,32,48,128}.png using signed-distance shapes, 8x8 supersampling and node:zlib.
//   node scripts/generate-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const BLUE = [0x0b, 0x57, 0xd0];
const WHITE = [0xff, 0xff, 0xff];
const SIZES = [16, 32, 48, 128];
const SS = 8; // supersamples per axis

// --- signed distance helpers (design space 0..128, negative = inside) ---
const roundRect = (x0, y0, x1, y1, r) => (x, y) => {
  const cx = (x0 + x1) / 2,
    cy = (y0 + y1) / 2;
  const qx = Math.abs(x - cx) - ((x1 - x0) / 2 - r);
  const qy = Math.abs(y - cy) - ((y1 - y0) / 2 - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
const circle = (cx, cy, r) => (x, y) => Math.hypot(x - cx, y - cy) - r;
const capsule = (ax, ay, bx, by, r) => (x, y) => {
  const px = x - ax,
    py = y - ay,
    dx = bx - ax,
    dy = by - ay;
  const h = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - dx * h, py - dy * h) - r;
};

/** Layers painted in order: [sdf, rgb]. Small sizes get a simplified, bolder glyph. */
function layers(size) {
  const bg = [roundRect(0, 0, 128, 128, 28), BLUE];
  if (size <= 16) {
    return [
      bg,
      [roundRect(30, 18, 98, 100, 16), WHITE],
      [roundRect(41, 30, 87, 62, 6), BLUE],
      [roundRect(56, 74, 72, 86, 4), BLUE],
    ];
  }
  return [
    bg,
    [capsule(50, 92, 38, 110, 5), WHITE], // left leg
    [capsule(78, 92, 90, 110, 5), WHITE], // right leg
    [capsule(30, 111, 98, 111, 3.5), WHITE], // rail
    [roundRect(34, 18, 94, 96, 15), WHITE], // body
    [roundRect(43, 29, 85, 57, 6), BLUE], // windshield
    [roundRect(54, 21.5, 74, 25, 1.75), BLUE], // destination board
    [circle(50, 77, 6), BLUE], // headlights
    [circle(78, 77, 6), BLUE],
  ];
}

function render(size) {
  const ls = layers(size);
  const px = Buffer.alloc(size * size * 4);
  const scale = 128 / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const dx = (x + (sx + 0.5) / SS) * scale;
          const dy = (y + (sy + 0.5) / SS) * scale;
          let col = null;
          for (const [sdf, c] of ls) if (sdf(dx, dy) <= 0) col = c;
          if (col) {
            r += col[0];
            g += col[1];
            b += col[2];
            a += 1;
          }
        }
      }
      const i = (y * size + x) * 4;
      if (a) {
        px[i] = Math.round(r / a);
        px[i + 1] = Math.round(g / a);
        px[i + 2] = Math.round(b / a);
      }
      px[i + 3] = Math.round((a / (SS * SS)) * 255);
    }
  }
  return encodePng(size, size, px);
}

// --- minimal PNG encoder (RGBA8, filter 0) ---
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const outDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'icons');
mkdirSync(outDir, { recursive: true });
for (const s of SIZES) {
  const file = join(outDir, `icon-${s}.png`);
  writeFileSync(file, render(s));
  console.log(`wrote ${file}`);
}
