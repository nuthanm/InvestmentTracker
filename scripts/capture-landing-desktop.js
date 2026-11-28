// Captures the landing page for the README. Needs the dev server on http://localhost:3000.
//   node scripts/capture-landing-desktop.js
// Writes screenshots/00-landing-page-desktop.jpg (hero, first screen) and
// screenshots/00-landing-page.png (full page). Only sample figures appear on the landing page.
const { chromium } = require('playwright');
const path = require('path');

const shots = path.resolve(__dirname, '..', 'screenshots');

(async () => {
  // Uses an installed Edge/Chrome when Playwright's own browser isn't downloaded (BROWSER_CHANNEL=chrome to switch).
  const browser = await chromium.launch({ headless: true, channel: process.env.BROWSER_CHANNEL || 'msedge' });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    colorScheme: 'light',
    reducedMotion: 'reduce',
  });
  await page.goto('http://localhost:3000/', { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);

  const hero = path.join(shots, '00-landing-page-desktop.jpg');
  await page.screenshot({ path: hero, type: 'jpeg', quality: 85 });

  const full = path.join(shots, '00-landing-page.png');
  await page.screenshot({ path: full, fullPage: true });

  await browser.close();
  console.log(`saved ${hero}\nsaved ${full}`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
