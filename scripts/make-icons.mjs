// Rasterize public/icons/icon.svg into the PNG sizes the manifest + iOS need (uses Playwright's Chromium).
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';

const svg = readFileSync('public/icons/icon.svg', 'utf8');
const browser = await chromium.launch();
const page = await browser.newPage();
const shots = [
  ['public/icons/icon-192.png', 192, 0, false],
  ['public/icons/icon-512.png', 512, 0, false],
  ['public/icons/apple-touch-icon.png', 180, 0, true],
  ['public/icons/maskable-512.png', 512, 0.12, true],
];
for (const [file, size, pad, square] of shots) {
  const inner = Math.round(size * (1 - pad * 2));
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:${square ? '#0d0f14' : 'transparent'};display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px">
    <div style="width:${inner}px;height:${inner}px">${svg.replace('<svg ', `<svg width="${inner}" height="${inner}" `)}</div></body></html>`);
  await page.screenshot({ path: file, omitBackground: !square });
  console.log('wrote', file);
}
await browser.close();
