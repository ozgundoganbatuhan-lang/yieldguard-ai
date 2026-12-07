// Takes the README / Devpost screenshots. Needs the app running: `npm run dev` (port 5173).
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const APP = process.env.YG_URL ?? 'http://localhost:5173/';
const out = new URL('../docs/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'light' });
await page.goto(APP, { waitUntil: 'networkidle' });
await page.screenshot({ path: out + '01-overview.png' });
await page.locator('#balance').scrollIntoViewIfNeeded();
await page.locator('#timeline').screenshot({ path: out + '02-timeline.png' });
await page.locator('#actions').screenshot({ path: out + '03-actions.png' });
// Section 04 is taller than the viewport: un-stick the header for this shot so it does not cover the text.
await page.evaluate(() => { (document.querySelector('header.top') as HTMLElement).style.position = 'static'; });
await page.locator('#routing').screenshot({ path: out + '04-routing.png' });
await page.evaluate(() => { (document.querySelector('header.top') as HTMLElement).style.position = ''; });
await page.locator('#flags tbody tr').first().click();
await page.waitForTimeout(400);
await page.screenshot({ path: out + '05-batch-drawer.png' });
await page.keyboard.press('Escape');
if (!process.env.YG_SKIP_BRIEF) {
  await page.locator('#gen').click();
  await page.waitForFunction(() => !document.querySelector('#brief')?.classList.contains('empty'), null, { timeout: 30000 });
  await page.waitForTimeout(300);
}
await page.locator('#brief-sec').screenshot({ path: out + '06-brief-and-flags.png' });
await page.locator('#model').screenshot({ path: out + '07-model-card.png' });
await page.screenshot({ path: out + '00-full-page.png', fullPage: true });
const dark = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'dark' });
await dark.goto(APP, { waitUntil: 'networkidle' });
await dark.screenshot({ path: out + '08-dark.png' });
const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true });
await mobile.goto(APP, { waitUntil: 'networkidle' });
await mobile.screenshot({ path: out + '09-mobile.png' });
// Upload flow: load the synthetic CSV through the real file input.
const up = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await up.goto(APP, { waitUntil: 'networkidle' });
await up.getByRole('button', { name: 'Your CSV' }).click();
await up.setInputFiles('#file', new URL('../public/sample-synthetic-plant.csv', import.meta.url).pathname);
await up.waitForSelector('.kpis');
console.log('upload flow OK, flagged batches:', await up.locator('#flags tbody tr').count());
await up.screenshot({ path: out + '10-upload.png' });
const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
console.log('mobile horizontal overflow px:', overflow);
await browser.close();
console.log('screenshots written to', out);
