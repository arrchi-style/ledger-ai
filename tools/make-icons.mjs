// Renders the PWA icons from apps/web/public/icons/icon.svg. Run after changing the SVG:
//   node tools/make-icons.mjs
// The PNGs are committed, so the build does not need this script.
import { Resvg } from '@resvg/resvg-js';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(import.meta.dirname, '../apps/web/public/icons');
const svg = readFileSync(join(dir, 'icon.svg'), 'utf8');

// Square corners: iOS and Android cut the shape themselves, a rounded one would show corners.
const fullBleed = svg.replace(/ rx="112"/, '');

// Maskable: the OS may crop to a circle of 80% of the size, so the rows shrink into that safe
// zone around the centre while the background still fills the square.
const maskable = fullBleed.replace(
  '<g fill="#ffffff">',
  '<g fill="#ffffff" transform="translate(256 256) scale(0.8) translate(-256 -256)">',
);

const icons = [
  { file: 'icon-192.png', svg, size: 192 },
  { file: 'icon-512.png', svg, size: 512 },
  { file: 'icon-maskable-512.png', svg: maskable, size: 512 },
  { file: 'apple-touch-icon.png', svg: fullBleed, size: 180 },
];

for (const { file, svg: source, size } of icons) {
  const png = new Resvg(source, { fitTo: { mode: 'width', value: size } })
    .render()
    .asPng();
  writeFileSync(join(dir, file), png);
  console.log(`${file} ${size}×${size}, ${png.length} bytes`);
}
