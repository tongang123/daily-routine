// Generates the PWA raster icons from the vector logo.
// Usage: npm run icons
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = resolve(root, 'public');
const iconsDir = resolve(publicDir, 'icons');

const logo = await readFile(resolve(publicDir, 'logo.svg'), 'utf8');

// Full-bleed square version (no rounded corners) so iOS/Android masks stay clean.
const fullBleed = logo.replace('rx="116"', 'rx="0"');

// Maskable icon: keep the page inside the 80% safe zone.
const maskable = fullBleed
  .replace(
    '<rect x="112" y="98"',
    '<g transform="translate(256 256) scale(0.82) translate(-256 -256)"><rect x="112" y="98"',
  )
  .replace('</svg>', '</g></svg>');

// Notification badge: white planner-page silhouette with a clock cut-out.
const badge = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <mask id="page">
      <rect x="112" y="84" width="288" height="344" rx="48" fill="white"/>
      <circle cx="256" cy="196" r="62" fill="none" stroke="black" stroke-width="22"/>
      <path d="M256 156 V196 L288 212" fill="none" stroke="black" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>
    </mask>
  </defs>
  <rect width="512" height="512" fill="white" mask="url(#page)"/>
</svg>`;

await mkdir(iconsDir, { recursive: true });

async function render(svg, size, outPath) {
  await sharp(Buffer.from(svg), { density: 300 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toFile(outPath);
  console.log(`wrote ${outPath.replace(root + '\\', '').replace(root + '/', '')}`);
}

await render(logo, 192, resolve(iconsDir, 'icon-192.png'));
await render(logo, 512, resolve(iconsDir, 'icon-512.png'));
await render(maskable, 512, resolve(iconsDir, 'icon-maskable-512.png'));
await render(fullBleed, 180, resolve(publicDir, 'apple-touch-icon.png'));
await render(badge, 96, resolve(publicDir, 'badge-96.png'));

// Keep a copy of the badge source next to the generator for provenance.
await writeFile(resolve(publicDir, 'badge.svg'), badge, 'utf8');
