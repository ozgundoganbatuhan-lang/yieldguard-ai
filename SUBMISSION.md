# Devpost submission: YieldGuard

Paste-ready text for every Devpost field. Deadline: **20 Dec 2026, 21:00 PST** (rules page). Theme Track only.

## Impact (read this first)

EU food processing and manufacturing wasted more than 11 Mt of food in 2024, 20 % of the EU total
([Eurostat](https://ec.europa.eu/eurostat/statistics-explained/index.php?title=Food_waste_and_food_waste_prevention_-_estimates)).
At FAO's global average of 2.06 t CO₂e per tonne of food wasted (3.3 Gt ÷ 1.6 Gt, [FAO 2013](https://www.fao.org/4/i3347e/i3347e.pdf)),
every 1 % of that is 110,000 t of food and about 227,000 t CO₂e. We tested YieldGuard on real data: 110 months of public-domain
[USDA NASS](https://esmis.nal.usda.gov/publication/fats-and-oils-oilseed-crushings-production-consumption-and-stocks)
soybean-crush mass balances. On the held-out 2022–2026 months it caught **74 of 100 hidden slow drifts with 1.9 false alarms
per 348 region-months**. For one-month losses it is no better than a plain tolerance there (F1 0.65 vs 0.68 at a hidden 3 %
loss); its edge is the drift alarm. Details and every alarm: `docs/REAL_DATA.md` in the repository.

**Track:** Theme Track, Rethinking Waste **only**. The rules allow one track per participant: do not also enter General.

**Project name:** YieldGuard: find the food your plant lost but never logged

**Tagline (≤ 200 chars):** A per-batch mass balance exposes unrecorded yield loss in food processing and routes recorded waste up the food recovery ladder, with a person confirming every unsafe or unsure call.

**Links:** live demo https://yieldguard-ai-roan.vercel.app (public deployment runs the deterministic investigator, no AI key, no model calls;
AI is available locally with a key: `ANTHROPIC_API_KEY=… npm start`). Repository and video: see "Founder fills before submit" at the end.
Offline: `npm install && npm start`, no key needed.

---

## Theme Track paragraph (paste as is)

Food that enters a production line but leaves as neither product nor logged waste never shows up in a waste
report. YieldGuard closes the mass balance on every batch to make those missing kilograms visible, raises a drift
alarm during the shift (7 batches before any batch breaches tolerance, synthetic plant), and routes each recorded
stream up the food recovery hierarchy: donation, feed, digestion, compost, landfill last. Judges can hide a cause,
seal it with SHA-256 and watch a blind detective find it (171 of 200 held-out sabotages, 2 false alarms). The demo plant is
synthetic; on 110 months of real USDA crush data it stays quiet (2 alarms in 348 region-months) and catches 74 of 100 hidden
drifts. **How we would measure success:** a 12-week single-plant pilot on unaccounted loss, landfill kg per tonne, diversion
rate, drift delay and the share of alarms the line lead confirms.

## Judge path (5 minutes, no key, no upload)

1. `npm install && npm start` → http://localhost:5173. KPI strip: **Unaccounted loss 2,458 kg** (0.85% of 289.5 t),
   **Batches flagged 20**, **Can leave landfill 12.7 t/mo**, under a **Synthetic demo data** badge.
2. **Break the plant yourself (09):** pick a cause, **Seal the order & build the plant** (SHA-256 shown first),
   **Release the detective**, **Break the seal** → Caught / Escaped, false alarms, *✓ hash matches*.
3. **LIVE shift alarm:** **Replay as live** → alarms appear as their batches close; click one for its mass balance.
4. **05 Flagged batches** → **L3-261104-N** (waterfall + evidence). **07 Model card**: F1 0.952 vs 0.743; note reader 89%.
5. `npm test` (146), `npm run e2e` (17), `npm run eval:real` (real USDA data), `npm run eval:live`, `npm run eval:duel`, `npm run eval:seeds`: offline, $0.

## Judging criteria → evidence

Weights from the rules page (Theme rubric, 100 points).

| Criterion (weight) | Evidence | Where |
|---|---|---|
| Impact on the waste problem (35 %) | Targets food loss at the source and makes the unrecorded part measurable in kg; a live alarm turns it into same-shift action. Synthetic demo: 2,458 kg unaccounted of 289.5 t (0.85 %); 12.7 t/month of recorded waste could leave landfill, 3.3 t of it fit to feed people, assuming everything goes to mixed waste today. No real-plant impact is claimed. **Real data:** USDA soybean crush 2017–2026 (public domain): 2 alarms in 348 held-out region-months and 74/100 hidden drifts caught; for one-month losses no better than a plain tolerance (F1 0.65 vs 0.68 at 3 %); scale from Eurostat (11 Mt/yr EU manufacturing food waste) and FAO (2.06 t CO₂e/t). | KPI strip; section 04; `docs/REAL_DATA.md`; pilot table below |
| Technical execution (25 %) | Mass balance; median/MAD z-score, clipped per-shift CUSUM with a run rule, output > input check: F1 0.952 (demo), 0.945 mean over 100 seeded plants, with baseline and ablation. Live mode with no look-ahead: F1 0.933 (demo), 0.919 (100 plants), 2.76 false alarms per plant per six weeks. Sealed sabotage duel: 171/200 held-out, 2 false alarms. Note reader: 89 % on 100 held-out notes, 16/16 unsafe. Root-cause agent (Claude Opus 5.5 + deterministic stats tools): 20/20 planted causes, 1 false cause. Real USDA crush data (held-out 2022–26): 0.6 % alarm rate, live F1 0.43 / 0.65 at hidden 2 % / 3 % losses. 146 unit + 17 e2e tests. | Model card; LIVE; section 09; `npm run eval:*` |
| Feasibility and deployability (20 %) | Runs in a browser on a CSV plants already export (Excel/MES), ~66 kB gzipped JS, no install, no upload, no key; LLM optional behind a daily cost cap; a person confirms every unsure or safety-flagged note. | "Your CSV" tab; `DEPLOY.md` |
| Presentation and demo clarity (20 %) | Every flag explains itself with its numbers; every AI output carries a source label; judges can attack the detector themselves. | Batch drawer; section 09; `docs/VIDEO_SCRIPT.md` |

## How we would measure success: 12-week pilot on one plant

Weeks 1–4 baseline (records collected, nothing changes), weeks 5–12 with YieldGuard. Targets are goals, not results.

| # | Metric | Target (weeks 9–12) | How it is measured |
|---|---|---|---|
| 1 | Unaccounted loss, % of input, on flagged lines | ≥ 30 % below baseline | mass balance per batch, same formula in both periods |
| 2 | Landfill-bound waste, kg per tonne of product | ≥ 20 % below baseline | weighbridge / hauler tickets |
| 3 | Diversion rate to rungs 2–5 of the food recovery hierarchy | +15 percentage points | receipts per destination |
| 4 | Drift detection delay (live mode) | flagged within 5 batches of the first elevated batch | alarm log vs maintenance findings |
| 5 | Flag precision: share of alarms the line lead confirms | ≥ 70 % | confirm / reject on each alarm |

## Inspiration

Most food-waste tools look at the end of the chain: fridges, restaurants, supermarkets. FAO puts post-harvest, pre-retail
loss at 13.2 % of food ([FAO](https://www.fao.org/policy-support/policy-themes/food-loss-and-food-waste)), and processing is
part of that stage (we claim no share of it). The project started from a tool taught in industrial engineering, the mass
balance: whatever goes into a line must come out as something. Waste logs only contain what someone wrote down, so we wanted a
tool that treats the **gap itself** as the signal. It has not been tested in a real plant yet.

## What it does

- **Balances every batch:** input = product + known process loss + recorded waste + *unaccounted loss*.
- **Finds the unaccounted loss:** a robust z-score catches spikes (a leaking valve), including small ones under the
  tolerance; a per-shift CUSUM catches slow drifts (a dulling blade); an impossibility check catches data-entry errors.
- **Alarms during the shift:** the live mode runs the same signals with no hindsight and writes one actionable line per
  alarm ("slow drift, 6 elevated batches in a row on this shift, now 1.72 %, still under the 2.5 % tolerance. Inspect
  cutting tools, seals, trim bins and weighing before the next batch").
- **Reads operators' free-text notes** (English and Turkish shop-floor words) into 8 waste streams: a food-safety lexicon
  decides first, Naive Bayes is the fallback, Claude Haiku is an optional second reader that may add an unsafe flag but never
  clear one. Unsure and safety-flagged notes go to a person.
- **Routes every stream up the EPA Food Recovery Hierarchy**; unsafe food never goes to people or animals.
- **Ranks actions** by rung and kg/month, e.g. *"Bakery L1: Friday overproduction is systematic, 10.4 % of input. Cut the
  Friday plan ~10 % and book a same-day food-bank pickup."*
- **Investigates why** with a Claude Opus 5.5 agent that tests hypotheses with code-computed statistics and is refused any
  "confirmed" without a significant cited test.
- **Lets the judge break the plant** with a sealed, hash-verified sabotage and a blind deterministic detective.
- **Writes a shift brief** with Claude Haiku from totals only; offline a rule engine writes it, and the label says so.
- **Works on your own CSV**, entirely in the browser, with header aliases and a column-mapping step.

## How we built it

TypeScript + Vite, no UI framework, hand-written SVG charts, ~66 kB gzipped JS (recorded traces and the duel engine load on
demand). Detection in `src/lib/analyze.ts` (retrospective) and `src/lib/live.ts` (no look-ahead: rolling 30-batch baseline of
non-alarmed batches, 8-batch warm-up). A seeded synthetic plant with ground-truth labels lets us *score* the detectors instead
of eyeballing them. Claude Haiku (`claude-haiku-5-5`) behind two serverless functions with validation, a timeout, a per-IP
limit and a global cap of 40 calls per UTC day, each with a labelled fallback. The investigator is a manual tool-use loop
(Claude Opus 5.5 plans, eight plain-TypeScript tools, 12-turn cap); every live response is cached by request hash, so tests and
evaluation replay offline (total live spend for development and evaluation: $4.07). The duel uses a canonical JSON order, a
128-bit nonce and SHA-256; its rules were tuned on 100 dev seeds, frozen, then scored once on 200 held-out seeds.
Tests: 146 Vitest + 17 Playwright (incl. a full sealed duel and the live replay).

## Challenges we ran into

- **Spikes vs drifts.** One huge leak "poisoned" the first CUSUM; resetting after spikes chopped real drifts into false
  spikes. Clipped increments plus a run-length rule fixed both, verified on 100 plants.
- **Honest ML metrics.** The first classifier scored 100 % on templates and 34 % on hand-written notes. We rebuilt it around a
  lexicon, then scored it once on 100 notes written by a separate session that never saw the lexicon: 89 %, 16 of 16 unsafe.
- **Hindsight.** Our first drift result used a baseline computed over the whole period, including the future. We built the
  live mode and report its lower score (0.919 vs 0.945) and higher false-alarm rate next to the retrospective one.
- **LLM grounding.** An early brief said the plant "lost 289 tonnes" when that was throughput; fields were renamed and the
  deterministic brief stays the reference.

## Accomplishments that we're proud of

- A demo judges can **attack**, with misses and false alarms on the scoreboard.
- A drift alarm that fires **during the shift**, measured without hindsight.
- Every detector **scored against ground truth** with a baseline, an ablation and 100 other plants, shown in the app.
- The whole core runs **offline, in a browser, on a CSV plants already have**.

## What we learned

- In waste problems, the most valuable data is often **what is missing**, and conservation of mass is a strong prior.
- Evaluate the version that would actually run: a retrospective score flatters a live alarm.
- If a model scores 100 % on synthetic data, the test is too easy; compare with the simplest baseline first.

## Honest limits

- **No real plant yet.** The demo numbers come from a generated plant. The only real data is USDA monthly soybean-crush
  totals per region (many plants added up, no ground truth, so its scores rely on hidden losses we inject). On it, the
  plant defaults over-alarm (25 % of months); a rolling baseline and limits chosen on 2018–21 bring that to 0.6 %, and
  for one-month losses the detector is then only about as good as a plain tolerance. No partner yet.
- The live mode replays recorded batches; it is not connected to a scale, a line or a MES feed.
- The note reader is tested on AI-written notes, not real operator notes; 16 unsafe notes is a small sample.
- CO₂e appears only in the Impact scale above, from FAO's global average (2.06 t CO₂e/t, all foods, no land-use change);
  the app itself still reports kilograms, not CO₂e.

## What's next

A pilot with a real food producer (table above), MES/checkweigher connectors so batches arrive on their own, per-line
process-loss baselines learned from history (done for the real-data test, `rollExpected`), food-bank pickup alerts, and tuning the note reader on
real operator notes.

## Built with

typescript · vite · vitest · playwright · svg · naive-bayes · cusum · anthropic-claude (claude-opus-5-5, claude-haiku-5-5) · tool-use agents · vercel-serverless-functions · html · css

---

## Founder fills before submit
- [ ] Public GitHub repository URL (MIT; required) → Devpost repository field.
- [ ] Video URL (2–3 min, own voice, YouTube/Vimeo; script `docs/VIDEO_SCRIPT.md`) → Devpost video field.
- [x] Live demo URL https://yieldguard-ai-roan.vercel.app (keyless: `YIELDGUARD_NO_LLM=1`, no `ANTHROPIC_API_KEY`; deterministic investigator; `DEPLOY.md`) → Links.

Also on the form: Theme Track only; gallery order `docs/14-duel-reveal.png`, `docs/15-live-alarm.png`, `docs/01-overview.png`, `docs/05-batch-drawer.png`, `docs/07-model-card.png`, `docs/09-mobile.png`, `docs/architecture.png`; eligibility (students only, 13+, no company): individual entrant, master's student.
