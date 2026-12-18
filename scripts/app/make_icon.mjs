// Render the Edit AI Video monochrome CapCut-style app icon to a 1024px transparent PNG.
// usage: node scripts/app/make_icon.mjs icon_1024.png
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { findChrome } from '../platform.mjs';

const out = process.argv[2] || 'icon_1024.png';
const CHROME = findChrome();

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <defs>
    <filter id="sh" x="-15%" y="-15%" width="130%" height="135%">
      <feDropShadow dx="0" dy="18" stdDeviation="24" flood-color="#000000" flood-opacity="0.32"/>
    </filter>
  </defs>
  <rect x="96" y="92" width="832" height="832" rx="196" fill="#FFFFFF" stroke="#DADCDE" stroke-width="6" filter="url(#sh)"/>
  <path d="M286 306H572M286 306V704H704V502" stroke="#09090A" stroke-width="82" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  <polygon points="435,402 435,612 610,507" fill="#09090A"/>
  <path d="M718 208L747 276L815 305L747 334L718 402L689 334L621 305L689 276Z" fill="#09090A"/>
</svg>`;

const html = `<html><body style="margin:0;background:transparent;display:flex;align-items:center;justify-content:center;width:1024px;height:1024px">${svg}</body></html>`;
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
const page = (await browser.pages())[0];
await page.setViewport({ width: 1024, height: 1024 });
await page.setContent(html);
fs.writeFileSync(out, await page.screenshot({ type: 'png', omitBackground: true }));
await browser.close();
console.log(out);
