import { expect, test } from '@playwright/test';

test('dashboard renders the synthetic plant analysis', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Synthetic demo data')).toBeVisible();
  await expect(page.locator('.kpis')).toBeVisible();
  await expect(page.locator('#flags tbody tr').first()).toBeVisible();
});

test('daily cost cap: real /api/brief skips Claude and the UI shows the deterministic brief with the reason', async ({ page }) => {
  await page.goto('/');
  const resp = page.waitForResponse((r) => r.url().endsWith('/api/brief'));
  await page.locator('#gen').click();
  const body = await (await resp).json();
  expect(body).toMatchObject({ source: 'deterministic', limit: 'daily' });
  await expect(page.locator('#brief')).not.toHaveClass(/empty/);
  await expect(page.locator('#bsrc')).toContainText('Source: deterministic');
  await expect(page.locator('#bsrc')).toContainText('AI is switched off on this deployment (AI_DAILY_CAP=0)');
});

test('daily budget used up / per-IP limit: the reason from the server is shown', async ({ page }) => {
  let n = 0;
  await page.route('**/api/brief', (r) =>
    r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(
        n++ === 0
          ? { source: 'deterministic', text: 'Fallback brief A', limit: 'daily', note: 'Daily AI budget for this public demo is used up (40 AI calls per UTC day, resets 00:00 UTC). Deterministic brief shown' }
          : { source: 'deterministic', text: 'Fallback brief B', limit: 'ip', note: 'Per-visitor AI limit reached (6 briefs per 10 minutes), deterministic brief shown' },
      ),
    }),
  );
  await page.goto('/');
  await page.locator('#gen').click();
  await expect(page.locator('#bsrc')).toContainText('Daily AI budget for this public demo is used up');
  await page.locator('#gen').click();
  await expect(page.locator('#bsrc')).toContainText('Per-visitor AI limit reached');
});

test('one-click demo: from "Your CSV" back to full results in about 2 s, no upload and no AI call', async ({ page }) => {
  let briefCalls = 0;
  page.on('request', (r) => { if (r.url().includes('/api/brief')) briefCalls++; });
  await page.goto('/');
  await expect(page.getByTestId('demo')).toBeVisible();
  await page.getByRole('button', { name: 'Your CSV' }).click();
  await expect(page.locator('.kpis')).toHaveCount(0);
  const t0 = Date.now();
  await page.getByTestId('demo').click();
  await expect(page.locator('.kpis')).toBeVisible();
  await expect(page.locator('#flags tbody tr').first()).toBeVisible();
  expect(Date.now() - t0).toBeLessThan(2_000);
  await expect(page.getByText('Synthetic demo data')).toBeVisible();
  expect(briefCalls).toBe(0);
});

test('model card shows the baseline-vs-ours line, the 100-seed sweep and the held-out note score', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('baseline')).toContainText(/Baseline vs ours: a plain 2\.5% per-batch tolerance gets F1 0\.\d{3} \(\d+ missed\); the full detector gets 0\.\d{3}\./);
  await expect(page.locator('#model')).toContainText('100 other seeded plants');
  await expect(page.getByTestId('note-acc')).toHaveText('89%');
  await expect(page.getByTestId('note-card')).toContainText('100 held-out off-template notes, scored once');
  await expect(page.getByTestId('note-card')).toContainText('Unsafe recall 16 of 16');
  await expect(page.getByTestId('note-card')).toContainText('With Claude Haiku as second reader on every note: 92% and 16 of 16');
  await expect(page.getByTestId('note-card')).toContainText('Naive Bayes alone scored 34% on the first 64 hand-written notes (unsafe 1 of 8)');
  await expect(page.locator('#model')).toContainText('written while looking at them, so that is not a test');
  await expect(page.locator('#model')).toContainText('not tested on real operator notes');
});

test('a failed model call is visible: the label reads "rules (model error)"', async ({ page }) => {
  await page.route('**/api/brief', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ source: 'deterministic', text: 'Rule-based brief', note: 'LLM unavailable (HTTP 529)', reason: 'model_error' }) }),
  );
  await page.goto('/');
  await page.locator('#gen').click();
  await expect(page.locator('#bsrc')).toContainText('Source: rules (model error) · LLM unavailable (HTTP 529)');
  await expect(page.locator('#bsrc')).toHaveClass(/warn/);
  await expect(page.locator('#brief')).toHaveText('Rule-based brief');
});

test('an unreachable API is visible too', async ({ page }) => {
  await page.route('**/api/brief', (r) => r.abort());
  await page.goto('/');
  await page.locator('#gen').click();
  await expect(page.locator('#bsrc')).toContainText('Source: rules (API not reachable)');
  await expect(page.locator('#bsrc')).toHaveClass(/warn/);
});

test('column mapping: a CSV with foreign headers is mapped by hand and analysed', async ({ page }) => {
  const rows = ['Charge,Tag,Anlage,Einsatz,Ausbringung'];
  for (let i = 1; i <= 12; i++) rows.push(`C${i},2026-03-${String(i).padStart(2, '0')},Linie 1,1000,${i === 7 ? 880 : 940 + (i % 3)}`);
  await page.goto('/');
  await page.getByRole('button', { name: 'Your CSV' }).click();
  await page.setInputFiles('#file', { name: 'werk.csv', mimeType: 'text/csv', buffer: Buffer.from(rows.join('\n') + '\n') });
  await expect(page.getByTestId('mapping')).toBeVisible();
  await expect(page.getByTestId('mapping')).toContainText('5 required columns were not found by name');
  await expect(page.locator('.kpis')).toHaveCount(0);
  await page.getByTestId('map-batch_id').selectOption({ label: 'Charge' });
  await page.getByTestId('map-date').selectOption({ label: 'Tag' });
  await page.getByTestId('map-line').selectOption({ label: 'Anlage' });
  await page.getByTestId('map-input_kg').selectOption({ label: 'Einsatz' });
  await page.getByTestId('map-apply').click();
  await expect(page.locator('#errors')).toContainText('Still unmapped: output_kg.');
  await page.getByTestId('map-batch_id').selectOption({ label: 'Charge' });
  await page.getByTestId('map-date').selectOption({ label: 'Tag' });
  await page.getByTestId('map-line').selectOption({ label: 'Anlage' });
  await page.getByTestId('map-input_kg').selectOption({ label: 'Einsatz' });
  await page.getByTestId('map-output_kg').selectOption({ label: 'Ausbringung' });
  await page.getByTestId('map-apply').click();
  await expect(page.locator('.kpis')).toBeVisible();
  await expect(page.getByText('Your data · werk.csv')).toBeVisible();
  await expect(page.locator('#flags tbody tr[data-id="C7"]')).toBeVisible();
});

test('aliased headers (in_kg / out_kg / lot) load without the mapping step', async ({ page }) => {
  const rows = ['lot;production date;line;in_kg;out_kg'];
  for (let i = 1; i <= 8; i++) rows.push(`A${i};2026-04-${String(i).padStart(2, '0')};Line 1;500;${470 + (i % 2)}`);
  await page.goto('/');
  await page.getByRole('button', { name: 'Your CSV' }).click();
  await page.setInputFiles('#file', { name: 'aliases.csv', mimeType: 'text/csv', buffer: Buffer.from(rows.join('\n')) });
  await expect(page.locator('.kpis')).toBeVisible();
  await expect(page.getByTestId('mapping')).toHaveCount(0);
});

test('note second reader: real /api/classify under the cost cap keeps the rule routing and says why', async ({ page }) => {
  await page.goto('/');
  const before = await page.getByTestId('review-line').textContent();
  const resp = page.waitForResponse((r) => r.url().endsWith('/api/classify'));
  await page.getByTestId('llm-notes').click();
  const body = await (await resp).json();
  expect(body).toMatchObject({ source: 'rules', labels: null, reason: 'limit', limit: 'daily' });
  await expect(page.getByTestId('nsrc')).toContainText('Source: rules');
  await expect(page.getByTestId('nsrc')).toContainText('AI is switched off on this deployment (AI_DAILY_CAP=0)');
  await expect(page.getByTestId('review-line')).toHaveText(before!);
});

test('note second reader: Haiku answers are applied to the review queue and the source is shown', async ({ page }) => {
  let sent: string[] = [];
  await page.route('**/api/classify', async (r) => {
    const notes = (r.request().postDataJSON() as { notes: string[] }).notes;
    sent = sent.concat(notes);
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ source: 'claude-haiku-5-5', labels: notes.map(() => ({ category: 'off_spec', hazard: false })) }) });
  });
  await page.goto('/');
  const n = (t: string | null) => Number(/^(\d+) notes/.exec(t ?? '')?.[1] ?? 0);
  const before = n(await page.getByTestId('review-line').textContent());
  expect(before).toBeGreaterThan(0);
  await page.getByTestId('llm-notes').click();
  await expect(page.getByTestId('nsrc')).toContainText('Source: claude-haiku-5-5');
  await expect(page.getByTestId('nsrc')).toContainText('different notes re-read');
  expect(sent.length).toBeGreaterThan(0);
  expect(sent.length).toBeLessThanOrEqual(40);
  expect(n(await page.getByTestId('review-line').textContent())).toBeLessThan(before);
});

test('note second reader: a failed model call is visible as "rules (model error)"', async ({ page }) => {
  await page.route('**/api/classify', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ source: 'rules', labels: null, note: 'LLM answer was not valid strict JSON for these notes', reason: 'model_error' }) }));
  await page.goto('/');
  await page.getByTestId('llm-notes').click();
  await expect(page.getByTestId('nsrc')).toContainText('Source: rules (model error) · LLM answer was not valid strict JSON');
  await expect(page.getByTestId('nsrc')).toHaveClass(/warn/);
});

test('investigator: Investigate replays the recorded Claude run with hypotheses, tests, verdicts and a report', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); // no replay delays
  await page.goto('/');
  await page.locator('#investigate').scrollIntoViewIfNeeded();
  await page.getByTestId('inv-run').click();
  await expect(page.getByTestId('inv-src')).toContainText('Replay');
  await expect(page.getByTestId('inv-report')).toBeVisible();
  await expect(page.getByTestId('hyp').first()).toBeVisible();
  await expect(page.getByTestId('trace')).toContainText('compare groups');
  await expect(page.getByTestId('inv-cost')).toContainText('turns');
  await expect(page.getByTestId('inv-truth')).toContainText('found');
});

test('investigator: Run live without AI budget falls back to the rules engine and says why', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.locator('#inv-live').click();
  await expect(page.getByTestId('inv-src')).toContainText('Rules engine');
  await expect(page.getByTestId('inv-src')).toContainText('AI_DAILY_CAP=0');
  await expect(page.getByTestId('inv-report')).toContainText('rules engine');
});

test('break the plant: the seal is shown before the run, the deterministic detective names the cause, the seal checks out', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.evaluate(() => localStorage.removeItem('yg-duels'));
  await page.getByTestId('duel-link').click();
  await page.locator('[data-dkind="supplier_lot"]').click();
  await page.selectOption('[data-testid="duel-line"]', 'Dairy L3');
  await page.getByTestId('duel-size').fill('2.5');
  await page.getByTestId('duel-seal').click();
  const commitment = (await page.getByTestId('duel-commitment').innerText()).replace(/\s+/g, '');
  expect(commitment).toMatch(/^[0-9a-f]{64}$/);
  await expect(page.getByTestId('duel-lanes')).toHaveCount(0); // nothing investigated yet
  await page.getByTestId('duel-run').click();
  await expect(page.getByTestId('duel-src')).toContainText('Deterministic detective · no model · $0');
  await expect(page.getByTestId('duel-accusation')).toContainText('Supplier lot MK-');
  await page.getByTestId('duel-reveal').click();
  await expect(page.getByTestId('duel-verdict')).toContainText('Caught.');
  await expect(page.getByTestId('duel-verdict')).toContainText('hash matches');
  await expect(page.locator('.rv-h')).toContainText(commitment);
  await expect(page.getByTestId('duel-scoreboard')).toContainText('caught');
});

test('break the plant: "Saboteur picks" hides the order until the seal is broken; Claude without budget falls back and says so', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.locator('#duel').scrollIntoViewIfNeeded();
  await page.getByTestId('duel-mode-saboteur').click();
  await page.getByTestId('duel-seal').click();
  await expect(page.locator('.d-q')).toBeVisible();
  await expect(page.getByTestId('duel-order')).toHaveCount(0);
  await page.locator('#duel-claude').click();
  await expect(page.getByTestId('duel-src')).toContainText('Deterministic detective');
  await expect(page.getByTestId('duel-src')).toContainText('AI_DAILY_CAP=0');
  await page.getByTestId('duel-reveal').click();
  await expect(page.getByTestId('duel-order')).toBeVisible();
  await expect(page.getByTestId('duel-verdict')).toContainText('hash matches');
});

test('live shift alarm: replay raises the alarms batch by batch and opens a batch from the log', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('live-count')).toHaveText('23 alarms');
  await expect(page.getByTestId('live-summary')).toContainText('Salad L2, night shift');
  await expect(page.getByTestId('live-summary')).toContainText('7 batches');
  await expect(page.getByTestId('live-f1')).toContainText('F1 0.933 (21 TP, 2 FP, 1 FN); mean 0.919 over 100 plants');
  await page.getByTestId('live-replay').click();
  await expect(page.getByTestId('live-replay')).toBeDisabled();
  await expect(page.getByTestId('live-replay')).toContainText('Replay again', { timeout: 20_000 });
  await expect(page.getByTestId('live-count')).toHaveText('23 alarms');
  const first = page.locator('#lv-log li').last();
  await expect(first).toContainText('L3-261014-D');
  await first.click();
  await expect(page.locator('#drawer')).toContainText('L3-261014-D');
});
