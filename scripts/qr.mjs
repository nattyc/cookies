// QR code for the site, drawn in the zine's style: halftone dots in the one
// green ink, rounded corner markers, and a cranberry-star cookie in the middle.
// Text is converted to outlines, so the SVGs need no fonts installed.
//
//   npm run qr      → qr/  (SVG + PNG, each checked by decoding it back)

import QRCode from 'qrcode';
import jsQR from 'jsqr';
import opentype from 'opentype.js';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'qr');
const URL_ = process.env.QR_URL || 'https://nattyc.github.io/cookies/';
const INK = '#184c27';
const PAPER = '#e3ead6';

const font = (f) => opentype.loadSync(path.join(ROOT, 'node_modules/@fontsource', f));
const jost = font('jost/files/jost-latin-500-normal.woff');
const bodoniItalic = font('bodoni-moda/files/bodoni-moda-latin-400-italic.woff');

// ------------------------------------------------------------ the code itself
const qr = QRCode.create(URL_, { errorCorrectionLevel: 'H' });
const N = qr.modules.size;
const dark = (r, c) => qr.modules.get(r, c) === 1;
const Q = 4; // quiet zone, in modules
const mid = (N - 1) / 2;
const CLEAR = 4.9; // radius of the cookie's clear zone, in modules

const inFinder = (r, c) =>
  (r < 7 && c < 7) || (r < 7 && c >= N - 7) || (r >= N - 7 && c < 7);

// Alignment patterns (5×5) must stay solid shapes for scanners to lock on.
const ALIGN_TABLE = { 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50] };
const alignCentres = [];
for (const r of ALIGN_TABLE[qr.version] || []) for (const c of ALIGN_TABLE[qr.version] || []) {
  if (inFinder(r, c)) continue;
  alignCentres.push([r, c]);
}
const inAlign = (r, c) => alignCentres.some(([ar, ac]) => Math.abs(r - ar) <= 2 && Math.abs(c - ac) <= 2);

function rrect(x, y, w, h, rad) {
  return `M${x + rad},${y}h${w - 2 * rad}a${rad},${rad} 0 0 1 ${rad},${rad}v${h - 2 * rad}a${rad},${rad} 0 0 1 -${rad},${rad}h-${w - 2 * rad}a${rad},${rad} 0 0 1 -${rad},-${rad}v-${h - 2 * rad}a${rad},${rad} 0 0 1 ${rad},-${rad}z`;
}
function star(cx, cy, R, r, points = 5) {
  const p = [];
  for (let i = 0; i < points * 2; i++) {
    const rad = i % 2 ? r : R;
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    p.push(`${(cx + rad * Math.cos(a)).toFixed(3)},${(cy + rad * Math.sin(a)).toFixed(3)}`);
  }
  return `M${p.join('L')}z`;
}

// Returns SVG markup for the code, in module units, origin at the quiet zone corner.
function codeMarkup() {
  const dots = [];
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      if (!dark(r, c) || inFinder(r, c) || inAlign(r, c)) continue;
      if (Math.hypot(r - mid, c - mid) < CLEAR) continue;
      dots.push(`<circle cx="${c + 0.5 + Q}" cy="${r + 0.5 + Q}" r="0.43"/>`);
    }
  }
  const finders = [[0, 0], [0, N - 7], [N - 7, 0]].map(([r, c]) => {
    const x = c + Q, y = r + Q;
    return `<path fill-rule="evenodd" d="${rrect(x, y, 7, 7, 2.1)}${rrect(x + 1, y + 1, 5, 5, 1.3)}"/><path d="${rrect(x + 2, y + 2, 3, 3, 0.9)}"/>`;
  }).join('');
  const aligns = alignCentres.map(([r, c]) => {
    const x = c - 2 + Q, y = r - 2 + Q;
    return `<path fill-rule="evenodd" d="${rrect(x, y, 5, 5, 1.5)}${rrect(x + 1, y + 1, 3, 3, 0.8)}"/><circle cx="${c + 0.5 + Q}" cy="${r + 0.5 + Q}" r="0.5"/>`;
  }).join('');
  // The cookie: a round cookie with a star cut out, like the Cranberry Stars.
  const cx = mid + 0.5 + Q, cy = mid + 0.5 + Q;
  const cookie = `<path fill-rule="evenodd" d="M${cx - 3.9},${cy}a3.9,3.9 0 1 0 7.8,0a3.9,3.9 0 1 0 -7.8,0z${star(cx, cy + 0.15, 2.45, 1.05)}"/>`;
  // little crimped edge dots around the cookie
  const crimp = [];
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    crimp.push(`<circle cx="${(cx + 3.9 * Math.cos(a)).toFixed(3)}" cy="${(cy + 3.9 * Math.sin(a)).toFixed(3)}" r="0.42"/>`);
  }
  return `<g fill="${INK}">${dots.join('')}${finders}${aligns}${cookie}${crimp.join('')}</g>`;
}

// Text → outlined path, centred on x.
function text(str, f, size, cx, baseline, { tracking = 0, fill = INK } = {}) {
  const glyphs = f.stringToGlyphs(str);
  const scale = size / f.unitsPerEm;
  const advances = glyphs.map((g) => g.advanceWidth * scale + tracking);
  const width = advances.reduce((a, b) => a + b, 0) - tracking;
  let x = cx - width / 2;
  const d = glyphs.map((g, i) => { const p = g.getPath(x, baseline, size).toPathData(2); x += advances[i]; return p; }).join('');
  return `<path fill="${fill}" d="${d}"/>`;
}

const S = N + 2 * Q; // code size incl. quiet zone, in modules

// 1. Just the code (square), on paper and on transparent (for the print file).
const codeSvg = (bg) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}" width="${S * 20}" height="${S * 20}" shape-rendering="geometricPrecision">
${bg ? `<rect width="${S}" height="${S}" fill="${PAPER}"/>` : ''}${codeMarkup()}
</svg>`;

// 2. A little card: label, code, sign-off, address.
function cardSvg() {
  const W = 1000, pad = 70;
  const codePx = W - pad * 2;
  const k = codePx / S;
  const top = 150;
  const shift = Q * k * 0.55;                 // pull the code up into its own quiet zone
  const codeBottom = top - shift + codePx - Q * k; // visible bottom edge of the dots
  const scanY = codeBottom + 118;
  const urlY = scanY + 72;
  const H = urlY + 74;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<rect width="${W}" height="${H}" rx="36" fill="${PAPER}"/>
<rect x="18" y="18" width="${W - 36}" height="${H - 36}" rx="24" fill="none" stroke="${INK}" stroke-width="3"/>
${text('COLEMAN CHRISTMAS COOKIES', jost, 30, W / 2, 96, { tracking: 6.5 })}
<g transform="translate(${pad} ${top - shift}) scale(${k})">${codeMarkup()}</g>
${text('Scan for the recipes', bodoniItalic, 64, W / 2, scanY)}
${text('NATTYC.GITHUB.IO/COOKIES', jost, 24, W / 2, urlY, { tracking: 5 })}
</svg>`;
}

// ------------------------------------------------------------ write + verify
fs.mkdirSync(OUT, { recursive: true });
const files = {
  'cookies-qr.svg': codeSvg(true),
  'cookies-qr-transparent.svg': codeSvg(false),
  'cookies-qr-card.svg': cardSvg(),
};
for (const [name, svg] of Object.entries(files)) fs.writeFileSync(path.join(OUT, name), svg);

async function check(svgName, pngName, width) {
  const buf = await sharp(Buffer.from(files[svgName]), { density: 300 }).resize({ width }).flatten({ background: '#ffffff' }).png().toBuffer();
  if (pngName) await sharp(Buffer.from(files[svgName]), { density: 300 }).resize({ width }).png().toFile(path.join(OUT, pngName));
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const res = jsQR(new Uint8ClampedArray(data), info.width, info.height);
  const ok = res?.data === URL_;
  console.log(`${ok ? 'scans ' : 'FAILS '} ${svgName} @ ${width}px${pngName ? ` → qr/${pngName}` : ''}${ok ? '' : `  (read: ${res?.data ?? 'nothing'})`}`);
  return ok;
}

let ok = true;
ok &= await check('cookies-qr.svg', 'cookies-qr.png', 1600);
ok &= await check('cookies-qr-transparent.svg', 'cookies-qr-transparent.png', 1600);
ok &= await check('cookies-qr-card.svg', 'cookies-qr-card.png', 1500);
for (const w of [160, 240, 400]) ok &= await check('cookies-qr.svg', null, w); // small sizes too
console.log(`\n${N}×${N} modules, error correction H, ${URL_}`);
if (!ok) process.exit(1);
