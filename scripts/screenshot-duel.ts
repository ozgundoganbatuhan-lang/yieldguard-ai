// Screenshots of section 09 "Break the plant yourself". Needs the app running (YG_URL, default http://localhost:5173/).
import { chromium } from 'playwright';

const APP = process.env.YG_URL ?? 'http://localhost:5173/';
const out = new URL('../docs/', import.meta.url).pathname;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, colorScheme: (process.env.YG_SCHEME as 'light' | 'dark') ?? 'light', reducedMotion: 'reduce' });
page.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text()); });
page.on('pageerror', (e) => console.log('page error:', e.message));
// Plant seed pinned so the shot is reproducible (any seed works; this one is the demo-video take).
await page.goto(APP + '?duelSeed=1205', { waitUntil: 'networkidle' });
await page.evaluate(() => { localStorage.removeItem('yg-duels'); (document.querySelector('header.top') as HTMLElement).style.position = 'static'; });
await page.locator('#duel').scrollIntoViewIfNeeded();
await page.locator('[data-dkind="supplier_lot"]').click();
await page.selectOption('[data-testid="duel-line"]', 'Bakery L1'); // first line in the detective's list, so the sealed cause is named first
await page.locator('[data-dclue="0"]').click();
await page.locator('#duel').screenshot({ path: out + '12-duel-arm.png' });
await page.getByTestId('duel-seal').click();
await page.getByTestId('duel-commitment').waitFor();
await page.locator('#duel-stage').screenshot({ path: out + '13-duel-sealed.png' });
await page.getByTestId('duel-run').click();
await page.getByTestId('duel-reveal').waitFor({ timeout: 30000 });
await page.getByTestId('duel-reveal').click();
await page.getByTestId('duel-verdict').waitFor();
await page.waitForTimeout(300);
await page.locator('#duel').screenshot({ path: out + '14-duel-reveal.png' });
console.log('verdict:', (await page.locator('.rv-word').textContent()), '| seal check:', await page.locator('.rv-proof .env-k').textContent());
await browser.close();
