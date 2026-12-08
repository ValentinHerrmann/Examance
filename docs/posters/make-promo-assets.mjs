// Writes the icons and the QR code of the promotional posters into docs/posters/promo/ (generated, committed).
// Usage: node docs/posters/make-promo-assets.mjs  (needs `npm install` in frontend/: Font Awesome Free and qrcode come from there).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, '../../frontend/package.json'));
const fa = require('@fortawesome/free-solid-svg-icons');
const QRCode = require('qrcode');

const OUT = path.join(here, 'promo');
// Colours of the promo palette (examance-promo.css): pain, good, brand, ink, sun.
const C = { pain: '#b4533c', good: '#0f7a60', brand: '#1f5c9a', ink: '#1e293b', sun: '#e9a21c' };
// [file, Font Awesome icon, colour]
const ICONS = [
  ['name', 'faIdCard', 'pain'],
  ['calculator', 'faCalculator', 'pain'],
  ['keyboard', 'faKeyboard', 'pain'],
  ['clock', 'faClock', 'pain'],
  ['incognito', 'faUserSecret', 'good'],
  ['check', 'faCircleCheck', 'good'],
  ['chart', 'faChartLine', 'good'],
  ['sun', 'faSun', 'sun'],
  ['bicycle', 'faBicycle', 'good'],
  ['lock', 'faLock', 'good'],
  // The fact band shared by all three posters.
  ['f-lock', 'faLock', 'brand'],
  ['f-incognito', 'faUserSecret', 'brand'],
  ['f-wand', 'faWandMagicSparkles', 'brand'],
  ['f-book', 'faBookOpen', 'brand'],
  ['f-mc', 'faSquareCheck', 'brand'],
  ['f-link', 'faLink', 'brand'],
  ['f-chart', 'faChartLine', 'brand'],
  ['f-phone', 'faMobileScreen', 'brand'],
];

mkdirSync(OUT, { recursive: true });
for (const [file, name, colour] of ICONS) {
  const [w, h, , , d] = fa[name].icon;
  const paths = (Array.isArray(d) ? d : [d]).map((p) => `<path d="${p}"/>`).join('');
  writeFileSync(path.join(OUT, `${file}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" fill="${C[colour]}">${paths}</svg>\n`);
}
const qr = await QRCode.toString('https://examance.de', { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: C.ink, light: '#0000' } });
writeFileSync(path.join(OUT, 'qr-examance.svg'), qr);
console.log('promo assets', ICONS.length + 1);
