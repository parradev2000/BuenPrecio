import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ASSETS = resolve(__dirname, '../assets');

const GREEN = '#0b7a4b';
const GREEN_DARK = '#0a5f3c';

function dollarSvg(size, fill = '#ffffff') {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <text x="512" y="530" text-anchor="middle" dominant-baseline="central"
        fill="${fill}"
        font-family="Helvetica, Arial, 'DejaVu Sans', system-ui, sans-serif"
        font-weight="700" font-size="${size}">$</text>
</svg>`;
}

function iconSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <defs>
    <radialGradient id="bg" cx="38%" cy="32%" r="85%">
      <stop offset="0%" stop-color="${GREEN}"/>
      <stop offset="100%" stop-color="${GREEN_DARK}"/>
    </radialGradient>
  </defs>
  <rect width="1024" height="1024" fill="url(#bg)"/>
  <text x="512" y="530" text-anchor="middle" dominant-baseline="central"
        fill="#ffffff"
        font-family="Helvetica, Arial, 'DejaVu Sans', system-ui, sans-serif"
        font-weight="700" font-size="720">$</text>
</svg>`;
}

async function render(svg, file, size) {
  await sharp(Buffer.from(svg)).resize(size, size).png().toFile(file);
  const { width, height, channels } = await sharp(file).metadata();
  const stats = await sharp(file).stats();
  const white = stats.channels?.map((c) => c.max ?? 0) ?? [];
  console.log(`${file.split('/').pop()}: ${width}x${height} (channels=${channels}, white=max${JSON.stringify(white)})`);
}

mkdirSync(ASSETS, { recursive: true });

await render(iconSvg(), resolve(ASSETS, 'icon.png'), 1024);
await render(dollarSvg(640), resolve(ASSETS, 'adaptive-icon.png'), 1024);
await render(dollarSvg(300), resolve(ASSETS, 'splash-icon.png'), 1024);

console.log('Assets generados en', ASSETS);