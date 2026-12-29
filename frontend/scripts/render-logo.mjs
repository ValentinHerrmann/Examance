/** Renders every logo PNG from `static/logo.svg` and `scripts/logo-app-icon.svg` (full bleed, safe margin for maskable icons). Run by hand after a logo change: `node scripts/render-logo.mjs`. */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));

const LOGO = '../static/logo.svg';
const APP_ICON = './logo-app-icon.svg';
/** [source, size in pixels, target] */
const FILES = [
  [LOGO, 32, '../static/favicon-32.png'],
  [LOGO, 64, '../static/logo-64.png'],
  [LOGO, 128, '../static/logo-128.png'],
  [APP_ICON, 180, '../static/apple-touch-icon.png'],
  [APP_ICON, 192, '../static/icon-192.png'],
  [APP_ICON, 512, '../static/icon-512.png'],
  [LOGO, 256, '../../docs/public/logo.png'],
  [LOGO, 256, '../../docs/screenshots/pitch/examance-logo.png'],
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [source, size, target] of FILES) {
  const svg = await readFile(at(source), 'utf8');
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  await page.screenshot({ path: at(target), omitBackground: true });
}
await browser.close();
