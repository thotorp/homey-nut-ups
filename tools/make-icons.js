'use strict';

// Draws the app icons without external dependencies. The shapes are defined as
// distance functions and sampled 4x4 per pixel, which gives soft edges without
// a rasterisation library, and zlib for PNG ships with Node.
//
//   App:     250x175, 500x350, 1000x700
//   Driver:   75x75,  500x500, 1000x1000

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const MERKE = [0x1f, 0x6f, 0xb2];   // brandColor #1F6FB2
const LYS   = [0xff, 0xff, 0xff];
const DYP   = [0x14, 0x466, 0x77].map((v) => Math.min(v, 255));

// ------------------------------------------------------------------ PNG
function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(w, h, rgb) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit, truecolor
  const raw = Buffer.alloc(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0; // filter: none
    rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// -------------------------------------------------------------- geometry
const blandt = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

function rundetRekt(x, y, w, h, r) {
  return (px, py) => {
    const dx = Math.max(Math.abs(px - (x + w / 2)) - (w / 2 - r), 0);
    const dy = Math.max(Math.abs(py - (y + h / 2)) - (h / 2 - r), 0);
    return Math.hypot(dx, dy) - r;
  };
}

// The lightning symbol as a polygon; the point is inside if the ray crossings are odd.
function polygon(pts) {
  return (px, py) => {
    let inne = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inne = !inne;
    }
    return inne ? -1 : 1;
  };
}

function lyn(cx, cy, s) {
  // Classic zigzag, drawn around the centre and scaled by s.
  // Symmetric about the centre: the upper half is mirrored in the lower, so the
  // bolt does not appear to lean. The middle band sits at +-0.14 of the height.
  const p = [[0.30, -0.94], [-0.48, 0.16], [-0.02, 0.16], [-0.26, 0.94],
             [0.48, -0.16], [0.02, -0.16]];
  return polygon(p.map(([x, y]) => [cx + x * s, cy + y * s]));
}

// -------------------------------------------------------------- drawing
function tegn(w, h, motiv) {
  const buf = Buffer.alloc(w * h * 3);
  const N = 4; // supersampling
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < N; sy++) {
        for (let sx = 0; sx < N; sx++) {
          const c = motiv(x + (sx + 0.5) / N, y + (sy + 0.5) / N, w, h);
          r += c[0]; g += c[1]; b += c[2];
        }
      }
      const i = (y * w + x) * 3, n = N * N;
      buf[i] = Math.round(r / n); buf[i + 1] = Math.round(g / n); buf[i + 2] = Math.round(b / n);
    }
  }
  return buf;
}

/** The UPS: a cabinet with a lightning symbol and two outlet dots. */
function motivUps(bakgrunn) {
  return (px, py, w, h) => {
    const k = Math.min(w, h);
    const bw = k * 0.42, bh = k * 0.62;
    const bx = w / 2 - bw / 2, by = h / 2 - bh / 2;

    const kabinett = rundetRekt(bx, by, bw, bh, k * 0.06)(px, py);
    if (kabinett > 1) return bakgrunn(px, py, w, h);

    const kant = Math.max(0, Math.min(1, 1 - kabinett));
    let farge = blandt(bakgrunn(px, py, w, h), LYS, kant);

    // The bolt cuts through the cabinet in the brand colour.
    if (lyn(w / 2, h / 2 - k * 0.07, k * 0.215)(px, py) < 0) farge = MERKE;

    // Two outlets at the bottom: what sets a UPS apart from a battery.
    for (const dx of [-0.09, 0.09]) {
      const d = Math.hypot(px - (w / 2 + k * dx), py - (h / 2 + k * 0.225)) - k * 0.028;
      if (d < 0) farge = MERKE;
    }
    return farge;
  };
}

const flate = (c) => () => c;
const stigning = (px, py, w, h) => blandt(MERKE, [0x0e, 0x3d, 0x66], py / h);

// -------------------------------------------------------------- run
const R = path.join(__dirname, '..');
const jobber = [
  ['assets/images/small.png',            250,  175, motivUps(stigning)],
  ['assets/images/large.png',            500,  350, motivUps(stigning)],
  ['assets/images/xlarge.png',          1000,  700, motivUps(stigning)],
  ['drivers/ups/assets/images/small.png', 75,   75, motivUps(flate(MERKE))],
  ['drivers/ups/assets/images/large.png',500,  500, motivUps(flate(MERKE))],
  ['drivers/ups/assets/images/xlarge.png',1000,1000, motivUps(flate(MERKE))],
];

for (const [rel, w, h, motiv] of jobber) {
  const ut = path.join(R, rel);
  fs.mkdirSync(path.dirname(ut), { recursive: true });
  fs.writeFileSync(ut, encodePng(w, h, tegn(w, h, motiv)));
  console.log(`${rel}  ${w}x${h}`);
}
