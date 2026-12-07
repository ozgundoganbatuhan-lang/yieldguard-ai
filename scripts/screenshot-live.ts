// Screenshot of the LIVE shift alarm section (desktop, after the replay finishes) + mobile overflow check.
// Needs the app running: `npm run dev` (port 5173).
import { chromium } from 'playwright';

const APP = process.env.YG_URL ?? 'http://localhost:5173/';
const out = new URL('../docs/', import.meta.url).pathname;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'light' });
await page.goto(APP, { waitUntil: 'networkidle' });
await page.evaluate(() => { (document.querySelector('header.top') as HTMLElement).style.position = 'static'; });
await page.locator('#live').scrollIntoViewIfNeeded();
await page.getByTestId('live-replay').click();
// Wait for the replay to finish, so the counter, the log and the summary all show the same number of alarms.
await page.waitForFunction(() => !(document.getElementById('lv-play') as HTMLButtonElement).disabled, null, { timeout: 30000 });
await page.waitForTimeout(300);
await page.locator('#live').screenshot({ path: out + '15-live-alarm.png' });
const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true });
await mobile.goto(APP, { waitUntil: 'networkidle' });
await mobile.locator('#live').scrollIntoViewIfNeeded();
await mobile.locator('#live').screenshot({ path: out + '16-live-alarm-mobile.png' });
console.log('mobile horizontal overflow px:', await mobile.evaluate(() => document.documentElement.scrollWidth - window.innerWidth));
await browser.close();
