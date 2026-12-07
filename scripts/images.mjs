// Makes web copies of the zine photos in ../images (read-only) → public/img.
//
// Every photo is re-inked into the site's single ink: luminance is mapped onto
// a ramp from solid ink to bare paper, so the web pages read as one-colour
// printing on green stock, exactly like the zine. Letterboxed photos are
// trimmed, and each image is written at a few widths as WebP.
// Writes content/images.json (sizes, for width/height attributes).
//
//   npm run images            (only re-renders what's missing)
//   npm run images -- --force (re-renders everything)

import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.resolve(ROOT, '../images');
const OUT = path.join(ROOT, 'public/img');
const MANIFEST = path.join(ROOT, 'content/images.json');
const FORCE = process.argv.includes('--force');

// Keep in step with --ink / --paper in src/site.css
const INK = [0x18, 0x4c, 0x27];
const PAPER = [0xe3, 0xea, 0xd6];

const zine = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/zine.json'), 'utf8'));

export const slugImage = (file) =>
  file.replace(/\.[a-z]+$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Collect every image the site uses, with the widths it needs.
const jobs = new Map();
const add = (file, widths, opts = {}) => jobs.set(file, { file, widths, ...opts });
add(zine.cover.image, [800, 1300, 2000], { halftone: true });
for (const r of zine.order) {
  for (const [i, p] of (r.photos || []).entries()) add(p.image, i === 0 ? [640, 1000, 1500, 2000] : [480, 800, 1200]);
  if (r.album) add(r.album.image, [480, 800, 1200, 1600]);
  if (r.card) add(r.card.image, [640, 1000, 1500, 2000]);
}

fs.mkdirSync(OUT, { recursive: true });
const manifest = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, 'utf8')) : {};

// Lookup table: grey level → ink-on-paper RGB.
function ramp(black, white) {
  const lut = new Uint8Array(256 * 3);
  for (let v = 0; v < 256; v++) {
    let t = (v - black) / Math.max(1, white - black);
    t = Math.min(1, Math.max(0, t));
    for (let c = 0; c < 3; c++) lut[v * 3 + c] = Math.round(INK[c] + (PAPER[c] - INK[c]) * t);
  }
  return lut;
}

for (const job of jobs.values()) {
  const slug = slugImage(job.file);
  const largest = path.join(OUT, `${slug}-${job.widths.at(-1)}.${job.halftone ? 'png' : 'webp'}`);
  if (!FORCE && manifest[slug] && fs.existsSync(largest)) { console.log('skip ', job.file); continue; }

  const src = path.join(SRC, job.file);
  // Flatten (alpha is opaque anyway), trim white letterboxing, go to grey.
  let base = sharp(src).flatten({ background: '#ffffff' });
  const trimmed = await base.clone().trim({ background: '#ffffff', threshold: 12 }).toBuffer({ resolveWithObject: true });
  const { width: tw, height: th } = trimmed.info;
  const grey = await sharp(trimmed.data).removeAlpha().toColourspace('b-w').raw().toBuffer({ resolveWithObject: true });
  if (grey.info.channels !== 1) throw new Error(`${job.file}: expected 1 grey channel, got ${grey.info.channels}`);

  // White point: the brightest 0.5% become bare paper, so halftone dots sit on
  // the page colour instead of a lighter or darker box. Shadows stay as solid ink.
  const hist = new Uint32Array(256);
  for (const v of grey.data) hist[v]++;
  let acc = 0, white = 255;
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > grey.data.length * 0.005) { white = v; break; } }
  white = Math.max(white, 150);
  const lut = ramp(0, white);
  const rgb = Buffer.alloc(grey.data.length * 3);
  for (let i = 0; i < grey.data.length; i++) {
    const o = grey.data[i] * 3;
    rgb[i * 3] = lut[o]; rgb[i * 3 + 1] = lut[o + 1]; rgb[i * 3 + 2] = lut[o + 2];
  }
  const inked = sharp(rgb, { raw: { width: tw, height: th, channels: 3 } });
  const master = await inked.png().toBuffer();

  const widths = job.widths.filter((w) => w <= tw);
  if (!widths.length) widths.push(tw);
  let ext = 'webp';
  if (job.halftone) {
    // Halftone: resize in grey, then snap the dots back to solid ink with a
    // steep curve and save as a tiny-palette PNG. Crisp dots, small files.
    ext = 'png';
    const steep = new Uint8Array(256);
    for (let v = 0; v < 256; v++) {
      const t = Math.min(1, v / white);
      steep[v] = Math.round(255 / (1 + Math.exp(-11 * (t - 0.5))));
    }
    const curve = ramp(0, 255);
    for (const w of widths) {
      const { data: small, info } = await sharp(grey.data, { raw: { width: grey.info.width, height: grey.info.height, channels: grey.info.channels } })
        .resize({ width: w, kernel: 'lanczos3' }).extractChannel(0).raw().toBuffer({ resolveWithObject: true });
      const h = info.height;
      const out = Buffer.alloc(info.width * h * 3);
      for (let i = 0; i < info.width * h; i++) {
        const o = steep[small[i * info.channels]] * 3;
        out[i * 3] = curve[o]; out[i * 3 + 1] = curve[o + 1]; out[i * 3 + 2] = curve[o + 2];
      }
      await sharp(out, { raw: { width: info.width, height: h, channels: 3 } })
        .png({ palette: true, colors: 6, dither: 0, compressionLevel: 9, effort: 10 })
        .toFile(path.join(OUT, `${slug}-${w}.png`));
    }
  } else {
    for (const w of widths) {
      await sharp(master)
        .resize({ width: w, kernel: 'lanczos3' })
        .sharpen({ sigma: 0.4 })
        .webp({ quality: 80, smartSubsample: true, effort: 5 })
        .toFile(path.join(OUT, `${slug}-${w}.webp`));
    }
  }
  manifest[slug] = { file: job.file, width: tw, height: th, widths, ext };
  console.log('made ', job.file, `${tw}×${th}`, widths.join(','), 'white', white);
}

// Small social/share image (Open Graph) from the cover.
const og = path.join(OUT, 'og-cover.jpg');
if (FORCE || !fs.existsSync(og)) {
  const c = manifest[slugImage(zine.cover.image)];
  await sharp(path.join(OUT, `${slugImage(zine.cover.image)}-${c.widths.at(-1)}.${c.ext}`))
    .resize(1200, 630, { fit: 'cover', position: 'centre' })
    .jpeg({ quality: 72, mozjpeg: true })
    .toFile(og);
}
// App icon: a cookie-cutter star knocked out of solid ink.
const icon = path.join(OUT, 'icon-512.png');
if (FORCE || !fs.existsSync(icon)) {
  const hex = (a) => '#' + a.map((v) => v.toString(16).padStart(2, '0')).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <rect width="512" height="512" fill="${hex(INK)}"/>
    <polygon points="256.0,80.0 304.2,203.7 436.7,211.3 334.0,295.3 367.7,423.7 256.0,352.0 144.3,423.7 178.0,295.3 75.3,211.3 207.8,203.7" fill="${hex(PAPER)}" stroke="${hex(PAPER)}" stroke-width="18" stroke-linejoin="round"/>
  </svg>`;
  await sharp(Buffer.from(svg)).png().toFile(icon);
  await sharp(Buffer.from(svg)).resize(180, 180).png().toFile(path.join(OUT, 'icon-180.png'));
  await sharp(Buffer.from(svg)).resize(192, 192).png().toFile(path.join(OUT, 'icon-192.png'));
}

fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 1));
console.log(`\n${Object.keys(manifest).length} images in public/img`);
