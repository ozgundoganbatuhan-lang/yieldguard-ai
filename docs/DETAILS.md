# YieldGuard: full details

The long-form reference that used to be the README: how every part works, all commands, every evaluation table, the root-cause investigator, the sabotage duel, the live alarm, real-data results and assumptions. Start with the [README](../README.md).

**The waste problem: food loss and waste in production.** Food that enters a production line but leaves as neither product nor logged waste never appears in a waste report, so nobody fixes it and it ends up in mixed waste. YieldGuard closes the mass balance on every batch to make those missing kilograms visible, raises an alarm on a slow drift while single batches are still under the plant's tolerance, and suggests the highest safe destination for each recorded stream: donation, animal feed, digestion, compost, landfill last. A person confirms every unsure or safety-flagged call.

**What makes it different.** (1) The signal is the *gap*, food nobody logged, found by conservation of mass, where most waste tools start from what was already recorded or from the consumer end. (2) It works **during the shift**: the live mode judges each batch when it closes, with no hindsight. (3) **You can attack it**: hide a cause, seal it with a hash, and watch a blind detective find it or miss it; misses and false alarms stay on the scoreboard.

For scale (public sources, not our result): FAO estimates that 13.2 % of food is lost after harvest and before retail, the stage that includes processing ([FAO](https://www.fao.org/policy-support/policy-themes/food-loss-and-food-waste)); UNEP estimates a further 1.05 billion tonnes wasted in 2022 at retail, food service and households ([UNEP Food Waste Index Report 2024](https://www.unep.org/resources/publication/food-waste-index-report-2024)). Neither figure isolates processing plants. How each judging criterion maps to evidence in the app: [SUBMISSION.md](../SUBMISSION.md#judging-criteria--evidence-in-the-app).

YieldGuard runs a **mass balance on every batch**:

```
input = product + known process loss + recorded waste + UNACCOUNTED LOSS
```

It then:

1. **Detects unaccounted loss**: a robust z-score (median/MAD) for sudden spikes, a per-line, per-shift **CUSUM** for slow drifts, a tolerance threshold, and a physical-impossibility check for data-entry errors. Every flag says which signal fired, on which line and shift, and with which numbers. Sections 01–02 are **retrospective** (each line's baseline uses the whole period); the **LIVE shift alarm** runs the same signals with no look-ahead, batch by batch (see [Live shift alarm](#live-shift-alarm-no-hindsight)).
2. **Reads the operators' free-text waste notes** ("TANK LEAK mopped up", "surplus loaves still in date", "ürün yere düştü") and sorts them into 8 waste streams. A food-safety lexicon decides first (floor contact, foreign bodies, temperature abuse, mould, contamination, pests, allergen cross-contact, detector rejects, recall), a small Naive Bayes model trained on synthetic notes is the fallback, and Claude Haiku is an optional second reader. The reader is deliberately biased: when unsure between unsafe and anything else it says unsafe and asks a person. Not tested on real operator notes. Unsure notes and safety hints go to a human review queue.
3. **Routes every stream up the EPA Food Recovery Hierarchy**: prevent, then feed people, feed animals, anaerobic digestion, compost, and landfill last. Unsafe food is never routed to people or animals.
4. **Ranks actions** by hierarchy rung and kg per month, e.g. "Bakery L1: Friday overproduction is systematic, cut the plan ~10% and book a same-day food-bank pickup".
5. **Investigates the root cause** of a flagged case with an autonomous agent: Claude Opus 5.5 (`claude-opus-5-5`) forms hypotheses, tests each one with deterministic statistics tools, rejects the ones the data falsify and returns a ranked report with exact batch ids, p-values, effect sizes and kg/€ saved per month. See [Root-cause investigator](#root-cause-investigator).
6. **Writes a shift-handover brief** with Claude Haiku (`claude-haiku-5-5`). Only totals and the top recommendations are sent, never the batch rows. If no key is set, the API is down or the site is hosted statically, a rule-based engine writes the brief instead, and the UI says which one wrote it: a failed model call is labelled **rules (model error)**, never passed off as a normal run.
7. **Lets you break the plant yourself**: hide one sealed cause in a fresh synthetic plant, watch a blind detective find it, then break the SHA-256 seal. 171 of 200 held-out sabotages caught with 2 false alarms, offline, no model. See [Break the plant yourself](#break-the-plant-yourself).

> **All plant data in the demo is synthetic** and is generated in the browser from a fixed seed. It describes a fictional plant with three lines (bakery, fresh-cut salad, yogurt), two shifts and six weeks of batches. Four problems are injected with ground-truth labels (a slow night-shift drift, a filler-valve leak, small filler-seal weeps and a data-entry error) so the detector can be scored honestly. No real company data is used.

![Overview](01-overview.png)

## Quick start

Fastest look: the demo plant loads on the opening screen; the **Load realistic sample demo** button (also shown on the "Your CSV" tab) reloads the full synthetic dashboard instantly, with no upload and no AI call.

```bash
npm install
npm start            # dev server on http://localhost:5173 (opens the browser)
```

Other commands:

| Command | What it does |
|---|---|
| `npm test` | 147 unit tests (incl. 11 for the real-data path: NASS table parser, vendored dataset totals, unit conversion, rolling baseline without look-ahead, loss injection, cited impact factors; 6 for the live shift alarm: no look-ahead, warm-up, baseline protection, run rule, the quoted demo and 100-plant numbers; 19 for “Break the plant yourself”: saboteur, seal, blind detective, held-out replay, Claude path with a mocked client, `/api/duel` handler; 15 for the investigator: tools, code-side guards, the agent loop with a mocked client, offline replay of all recorded Claude runs) — (mass balance, detectors, evidence texts, baseline and ablation, 100-seed sweep, note reader: lexicon, safety asymmetry, held-out numbers replayed from cached Haiku answers; CSV and column mapping, both LLM endpoints with visible fallback, cost cap) |
| `npm run e2e` | 17 Playwright end-to-end tests (live replay of the shift alarm; real `/api/brief`, `/api/classify` and `/api/duel`, cost cap forced on, no Anthropic call; column-mapping flow; model-error labels; Haiku second reader on the review queue; a full sealed duel) |
| `npm run eval:duel` | replays the “Break the plant yourself” benchmark offline (200 held-out + 100 dev sabotages, no model, $0) into `docs/duel-eval.json` |
| `npx tsx scripts/eval-notes.ts report` | prints the note-reader table below from the cached Haiku answers (offline) |
| `npm run eval:live` | live mode vs retrospective vs plain tolerance on the demo plant and 100 seeded plants, drift lead times, into `docs/live-eval.json` |
| `npm run eval:seeds` | prints the baseline, the ablation and the 15- and 100-seed sweeps quoted below |
| `npm run build` | type-check + production build into `dist/` |
| `npm run preview` | serve the production build on :4173 (with the `/api/brief` endpoint) |
| `npm run gen:sample` | regenerate `public/sample-synthetic-plant.csv` |
| `npm run screenshots` | Playwright screenshots into `docs/` (needs `npm run dev` running) |
| `npx tsx scripts/screenshot-live.ts` | screenshots of the LIVE section into `docs/15-16-live-alarm*.png` (needs `npm run dev`) |
| `npm run screenshots:duel` | screenshots of section 09 into `docs/12-14-duel-*.png` (needs `npm run dev`; set `YG_URL` for another port) |

### Claude (optional)

The shift brief uses the Anthropic Messages API from the server side only. The key is never bundled into the page.

* Local dev: set `ANTHROPIC_API_KEY`. A key file at `~/.config/anthropic/key` is read **only** when you also set `YIELDGUARD_USE_LOCAL_KEY=1`; without that variable `npm start` never touches it. To force the offline path, set `YIELDGUARD_NO_LLM=1`.
* Vercel: `api/brief.ts` is a serverless function. Set `ANTHROPIC_API_KEY` in the project settings.
* No key: the endpoint returns the deterministic brief, and the UI shows which source wrote it.
* Model call fails (HTTP error, timeout, empty answer): the rule-based brief is shown with the label **Source: rules (model error)** and the error next to it.

### Cost shield

Two limits sit in front of every Anthropic call (`src/server/briefHandler.ts`, `src/server/aiBudget.ts`). When either one trips, the endpoint returns the deterministic brief, and the UI shows the reason next to *Source: deterministic*.

| Limit | Default | Env var |
|---|---|---|
| Per IP | 6 AI briefs per 10 minutes | `YIELDGUARD_RATE_LIMIT` |
| Global, all visitors | 40 Anthropic calls per UTC day (`0` = AI off) | `AI_DAILY_CAP` |

A slot is reserved before the call, so failed calls count too. **Honest limits:** Vercel functions share no memory. Without an external store, each warm instance keeps its own counter, so the daily cap is best-effort: the worst case is roughly 40 × the number of instances alive that day, and a cold start resets that instance's count. To make the cap truly global, connect an Upstash Redis / Vercel KV store. When `KV_REST_API_URL` + `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`) are set, the counter lives there (atomic `INCR`). Any other store can be plugged in with `setCounterStore()`. If the store is down, the call is still counted in memory. The per-IP limit is always per instance. Set a spend limit in the Anthropic Console as the hard backstop. Deploy commands: [DEPLOY.md](../DEPLOY.md).

## Use your own data

Switch to **Your CSV** and drop a file with one row per batch. The file is analysed in your browser and never uploaded.

```
batch_id,date,line,shift,product,product_type,input_kg,output_kg,process_loss_pct,cost_per_kg,waste1_kg,waste1_note,…,waste6_kg,waste6_note
```

Required columns are `batch_id, date (YYYY-MM-DD), line, input_kg, output_kg`. `product_type` is optional and takes `liquid` or `solid`; it only changes the wording of the probable cause (leak vs reject). Without it, the text stays neutral and never guesses from the product name. The parser accepts `;` or `,` delimiters, decimal commas, quoted fields and a BOM, so an Excel export or a MES report works as is. A template and the demo plant can be downloaded from that screen.

**Differently named headers.** Common names are matched automatically (`in_kg`, `out_kg`, `lot`, `production date`, `machine`, `sku` …, see `ALIASES` in `src/lib/csv.ts`). If a required column still cannot be found, a **Match your columns** step appears: pick the file's column for each field and press *Analyse with this mapping*. Units are not converted: weights must be in kg.

## How it works

![Architecture](architecture.png)

Diagram: [docs/architecture.svg](architecture.svg) (vector) · [docs/architecture.png](architecture.png) (PNG).

```
src/lib/
  synthetic.ts   seeded fictional plant + injected problems with ground-truth labels
  notes.ts       phrase pools for realistic, noisy operator notes
  noteRules.ts   food-safety lexicon (EN + Turkish shop-floor words), all-clear phrases, unsafe-first decision
  classifier.ts  hybrid note reader: lexicon first, multinomial Naive Bayes (unigrams + bigrams) fallback; scoring with unsafe recall
  noteLlm.ts     Claude Haiku prompt, strict JSON parser, rule for combining lexicon and model
  analyze.ts     mass balance, median/MAD z, clipped CUSUM + run rule, evidence-tied causes and recommendations, detector scoring with baseline + ablation
  handwritten.ts 64 hand-written, off-template notes (now a development set: the lexicon was written while viewing them)
  heldout.ts     100 held-out notes, written blind, frozen, scored once
  evalResults.ts the 100-seed numbers and the Haiku note-reader numbers shown in the model card (checked by tests)
  routing.ts     food recovery hierarchy, category → destination
  csv.ts         robust CSV import/export, header aliases and manual column mapping
  brief.ts       brief input (totals + top recommendations, no batch rows), deterministic brief, source label, system prompt
src/server/briefHandler.ts   Claude call with timeout, validation, size cap and fallback
src/server/classifyHandler.ts  Claude Haiku note reader: strict JSON, same key gating and cost cap, visible fallback
api/brief.ts, api/classify.ts  Vercel serverless wrappers
src/lib/investigator/saboteur.ts  sabotage orders, the seeded saboteur, the SHA-256 seal (commit / reveal / verify)
src/lib/investigator/detective.ts deterministic detective: the investigator's tools and guards on a falsification script, no model
src/lib/investigator/duel.ts      blind investigation of every line + the referee (caught / escaped / false alarms)
src/server/duelHandler.ts    POST /api/duel: checks the seal, Claude behind the key flag and the daily cap, else the detective
src/main.ts, src/duelUi.ts   UI (vanilla TypeScript + hand-drawn SVG, no framework, ~66 kB gzip JS; recorded investigator traces and the duel engine load on demand)
```

**Detector logic.** For each line, the median and MAD of unaccounted-% give a robust baseline that the anomalies themselves cannot drag around. A CUSUM per line and shift adds up `min(z, z_max) − k`. Clipping means one huge spike can't fake a drift. A drift must also be a run of at least 3 consecutive elevated batches (z > 1). Isolated jumps are spikes. Output larger than input is flagged as a data-quality problem, not as a loss.

**Every flag carries its evidence.** Example from the demo: *"Drift signal on Salad L2, night shift: 13 consecutive elevated batches since 2026-10-31, CUSUM peaks at 38.2 (limit 5). This batch: 1.7% unaccounted vs 0.9% line median."* Recommendation cards repeat the signal, the line and shift and the batch counts, and link to the batches.

## Root-cause investigator

The detector says *where* mass went missing. The investigator (section 08 of the dashboard) asks *why*.

**Loop.** One case in, one ranked report out, at most **12 tool turns** (one turn = one Claude call; several tool calls per turn are allowed).

1. **Claude Opus 5.5 plans** (`src/lib/investigator/agent.ts`, Messages API tool use, adaptive thinking, effort `medium`, prompt caching, server-side refusal fallback). It looks at the case, screens the line, reads the shift log, registers 2-4 competing hypotheses (`propose_hypotheses`), tests them, records a verdict for each (`conclude_hypothesis`), sizes the confirmed ones and calls `submit_report`.
2. **The tools are deterministic code** (`src/lib/investigator/tools.ts`, `src/lib/stats.ts`): `query_batches` (line / shift / product / date / operator / lot / changeover / process-variable filters), `correlate` (every level of operator, supplier lot, changeover, shift, weekday against the rest with Bonferroni correction; Spearman for oven temperature, blade hours, fill temperature, calendar time), `compare_groups` (Welch t-test, Mann-Whitney U, Cohen's d on stratified groups), `read_operator_notes`, `counterfactual` (kg and € per month if the target batches lost what the reference batches lose).
3. **Claude Haiku 5.5 does the cheap step:** a two-sentence digest of the shift log returned with `read_operator_notes`.
4. **Code keeps the model honest.** `conclude_hypothesis(confirmed)` is refused unless a cited test has p < 0.05 *and* higher loss (the refusal is shown in the trace). The evidence table, p-values, effect sizes and savings in the report are copied from the tool results by test id, never from the model's text. Batch ids the model cites are checked against the data; unknown ids are dropped and counted. Confirmed causes are ranked before unverified ones.

**Live trace panel.** Hypothesis cards flip to CONFIRMED / REJECTED as verdicts arrive; the trace lists every test with its numbers and a green p-chip when significant; the footer shows turns, tokens and cost. Buttons: **Investigate** replays a recorded Claude run (offline, no key, no cost; labelled "Replay"), **Run live** streams a real run from the local dev server (`POST /api/investigate`, NDJSON), **Rules engine** runs the same tools on a fixed script with no model. If there is no key, the daily AI budget is used up, or the page is hosted statically, the panel falls back to the rules engine and the label says why.

**Ground truth.** `src/lib/rootCauses.ts` adds shop-floor context (operator rota, supplier lots, changeovers, one process variable per line, shift log with hints and red herrings) to the seeded plant without changing its mass numbers, and plants **two causes per evaluation plant**: the night cutter's blade wear on Salad L2 (`blade_hours`) and one hidden cause chosen by seed: a wet supplier lot, one operator's changeover routine, or oven thermostat drift (`oven_temp_c`). The agent never sees the labels.

### Results (10 seeded plants, 20 planted causes, scored once per recording)

`npm run eval:investigator` replays the recorded runs offline and prints these numbers; `npm test` checks that the replay reproduces them. A cause counts as **found** when a *confirmed* root cause ranked 1 or 2 names the right variable and the exact value (lot id, operator name, or process-variable name).

| | Claude Opus 5.5 agent | Rules engine (same tools, fixed script) |
|---|---|---|
| Planted causes found | **20 / 20** (hidden ones 10 / 10) | 20 / 20 |
| Ranked first | 20 / 20 | 19 / 20 |
| Confirmed causes that were **not** planted | **1** | 27 |
| Share of cited batches truly affected | 1.00 | 0.95 |
| Turns per investigation | 4-6 (cap 12) | 4 (scripted) |
| Cost per investigation | $0.159 mean (Opus 99.9 %; all Haiku digests together $0.004) | $0 |

**What the numbers mean.** Finding the planted cause is easy on this synthetic data: the effects are large (Cohen's d about 2-3), so a plain screen finds them too. The difference is falsification. The rules engine confirms every lot that happens to run during the blade or oven drift (27 false causes). The agent stratifies (same shift, matched blade hours, other dates) and rejects them. Its one false cause (seed 2) is salad lot LT-6451, confirmed from 4 batches per shift (p 0.01-0.02); the generator planted no lot effect on that line, so this is chance or a residue of blade wear the agent's strata did not remove.

**Honest limits.** (1) Synthetic plants written by the same author as the tools: one hidden cause per line, clean variable names. Real plants have overlapping causes, missing context and fewer batches. (2) On the demo plant the agent also investigated the dairy case, whose planted cause (a filler-valve leak) has **no** context variable. It "confirmed" a pattern ("first two days of new lots MK-7329 / MK-1163", built from 4 batches). That is a false positive, and the panel says so under the report. Unexplained-by-context should be a possible answer; the prompt does not yet push hard enough for it. The demo plant is not part of the score. (3) p < 0.05 per test, chosen by the agent after looking at the data, is not a corrected error rate over the whole investigation; read confidence as "worth checking on the floor", not proof. (4) 10 seeds, one recording each: the model is not deterministic, and a new recording can differ.

**Cost.** Live spend for all development and the evaluation: **$4.07** (ledger: `docs/investigator-spend.json`; budget guard stops live calls at $12). Every live response is cached by a hash of the exact request in `tests/fixtures/investigator-cache.json`, so `npm test` and `npm run eval:investigator` run offline. To record again: `YIELDGUARD_USE_LOCAL_KEY=1 npm run eval:investigator -- --live`.

![Investigator](11-investigator.png)

## Break the plant yourself

![Break the plant yourself](14-duel-reveal.png)

Section 09 turns the investigator into a duel. **You are the saboteur.**

1. **Sabotage.** Pick one hidden cause and its size: a wet supplier lot, one operator's changeover routine, or a thermostat drift (oven on Bakery L1, filler on Dairy L3), 0.6-2.5 pp of extra loss on the affected batches, and how loud the hints in the shift log are (none / faint / some / loud). Or press **Saboteur picks**: a seeded saboteur draws the order and nobody on the page sees it, you included. The order is constrained on purpose: every cause rides on a variable the plant records, so it is solvable in principle.
2. **Seal.** A fresh synthetic plant is built with the order planted (the base plant keeps its night-cutter blade drift on Salad L2 as background noise). The page shows the **SHA-256 commitment** of `{seed, order, 128-bit nonce}` (canonical JSON) **before** the detective sees a single batch. The nonce stops anyone from hashing every possible order to guess it.
3. **Detective.** It gets the batch rows only (numbers + operator, lot, changeover, process variable, shift log) and investigates **every line**, also lines where the detector opened no case. Blindness is structural: `investigateBlind(board)` receives the dataset and the detector's cases, never the plant's `planted` list; a test checks that nothing it receives mentions the sabotage or the labels.
4. **Break the seal.** The page re-hashes the revealed payload in the browser and shows ✓ or ✗ next to it, plus a one-line `shasum -a 256` command anyone can run. Then the referee (`scoreDuel`, deterministic) says **Caught** or **Escaped**, counts **false alarms** (confirmed causes that were not planted) and whether the background drift was also found. Each duel goes on a scoreboard kept in your browser.

**Which investigator runs, honestly labelled.** By default the **deterministic detective** (`src/lib/investigator/detective.ts`): no model, no key, $0, the same answer every time. It reuses the investigator's tools and code-side guards (every verdict cites a real test; "confirmed" needs a significant one) and turns the falsification steps of the Claude prompt into code: Bonferroni over every level it screened, rank-based tests (Mann-Whitney) so one leaking-valve outlier cannot make or break a verdict, a supplier lot must lose on every shift it fed, other leads are re-tested on loss **matched on the process variable** once a drift is confirmed (each batch against the 7 reference batches nearest in that variable), and explaining-away between survivors. Lot ids written in the shift log become leads, never evidence. **Use Claude · needs key** sends the sealed order to the local dev server (`POST /api/duel`), which checks the seal and runs Claude Opus 5.5 on every line through the same loop as section 08, behind the key flag and the daily AI cap; without a key, over budget or on static hosting the deterministic detective runs and the label says why. The Claude duel path is tested with a mocked client only; it was **not** run against the API (no spend), so there is no Claude duel score.

### Score (200 held-out sabotages, offline, $0)

`npm run eval:duel` · `docs/duel-eval.json` · the first 40 held-out duels are replayed by `npm test`.

| Sabotage size | Caught |
|---|---|
| +0.6 pp | 15 / 33 |
| +1.0 pp | 31 / 37 |
| +1.5 pp | 35 / 38 |
| +2.0 pp | 46 / 48 |
| +2.5 pp | 44 / 44 |
| **All** | **171 / 200 (85.5 %)**, false alarms: **2** in 200 duels |

By kind: process-variable drift 64/65, operator changeover routine 54/70, supplier lot 53/65. By clue level (none → loud): 46/54, 40/48, 38/47, 47/51; the detective does not need the hints. The detector opened no case on the sabotaged line in 13 of 200 duels; the sweep still investigates those lines.

**How the numbers were made.** The detective's rules were written and tuned while looking at **dev** seeds 7001-7100 (85/100 caught, 1 false alarm). The rules were then frozen and the **held-out** seeds 9001-9200 were run once; those are the numbers above. On the 10 evaluation plants of the investigator benchmark the same detective finds **20 / 20** planted causes with **0** false causes (Claude Opus: 20/20 with 1; the old rules script: 20/20 with 27).

**Honest limits.** The saboteur, the plant and the detective come from the same author, and the cause space is small (3 kinds on known variables, one sabotage per plant, clean variable names). Small sabotage (0.6 pp, about the line's own noise) escapes half the time; operator routines hiding under the Salad night-shift blade drift and lots on the dairy line with its leak outliers are the hardest. The page holds the order in memory while you play; the seal proves the order was not changed after the verdict, not that the page could not read it. The guarantee that the detective did not look is the code path (`investigateBlind`) and its tests.

## Live shift alarm (no hindsight)

`src/lib/live.ts`, section LIVE in the app, `npm run eval:live`. The retrospective detector computes each line's
median/MAD over the whole period and labels a drift run from its first batch once the run is over. A plant needs the
alarm when the batch closes, so the live mode judges every batch only against batches that closed before it:

* baseline: median/MAD of the last 30 batches of the same line that raised no alarm (a leak cannot raise its own baseline);
  no z-score until 8 such batches exist; tolerance and the output > input check work from the first batch;
* spike: z > 3.5; drift: CUSUM per line and shift > 5 **and** the 3rd elevated batch (z > 1) in a row on that shift,
  raised on the batch where both become true (earlier batches are not relabelled afterwards).

| | Demo plant F1 (TP / FP / FN) | 100 seeded plants: mean F1 |
|---|---|---|
| Plain tolerance threshold | 0.743 (13 / 0 / 9) | 0.775 |
| **Live mode, no look-ahead** | **0.933 (21 / 2 / 1)** | **0.919** (worst 0.667) |
| Retrospective detector (sections 01–02) | 0.952 (20 / 0 / 2) | 0.945 |

* **Drift lead.** On the demo plant the first live drift alarm on the salad night shift (L2-261028-N) comes **7 night
  batches before** that shift's first batch over the tolerance (L2-261105-N). The first two of those alarms fall on
  batches whose injected extra loss is still under the +1.0 pp labelling cut-off, so they score as the 2 false alarms;
  the first alarm on a labelled drift batch (L2-261030-N) is 5 batches before the tolerance. The live alarm comes earlier than
  the retrospective flag (4 batches) because the retrospective baseline includes the drifting batches themselves, which
  lifts the line's median; the live baseline keeps alarmed batches out. The price is more false alarms (below). Over 100 seeded plants the
  lead is median 3 batches (p25 1, p75 5, range −2 to 17); the alarm came first or on the same batch on 96 of 100.
* **Cost of no hindsight.** 2.76 false alarms per plant over six weeks (216 batches on 3 lines; about 0.9 per line in six
  weeks), against 1.31 for the retrospective detector and 0.02 for the plain tolerance, which in exchange misses every
  anomaly that stays under the tolerance. Figures: `docs/live-eval.json`.
* Works on an uploaded CSV too, with the same settings.

## Results on synthetic data

All numbers below are printed by `npm run eval:seeds` and checked by `npm test`.

**Baseline vs ours (demo plant, 216 batches, 22 labelled anomalies).** A plain 2.5% per-batch tolerance threshold gets **F1 0.743** (13 found, 9 missed). The full detector gets **F1 0.952** (20 found, 0 false alarms, 2 missed). The two misses are one small seal weep (1.8%, z = 3.2, just under the spike limit) and the first labelled batch of the drift.

**What each signal adds (ablation).** The full detector with one signal switched off:

| Detector | Demo plant F1 | 100 other seeded plants: mean F1 | worst plant |
|---|---|---|---|
| Plain tolerance threshold only (baseline) | 0.743 | 0.775 | 0.667 |
| Full detector | **0.952** | **0.945** | 0.842 |
| Full, without CUSUM (drift) | 0.842 | 0.875 | 0.778 |
| Full, without z-score (spike) | 0.900 | 0.891 | 0.780 |
| Full, without the output > input check | 0.927 | 0.921 | 0.811 |

* **CUSUM** is what finds the slow drift early. On the demo plant the drift flag on the salad night shift starts 4 batches before the first batch over the tolerance; 4 of the 13 drift batches stay under the tolerance.
* **The z-score** earns its place on low-noise lines: two filler-seal weeps on the yogurt line (about 2.0% unaccounted, under the 2.5% tolerance) are flagged by the spike signal alone. An earlier version of the demo had no such case, and there the spike signal added nothing over the tolerance; the weep scenario was added to test exactly that.
* On 15 seeds (1000–1014) the full detector averages 0.944 (worst 0.894).

**Note reader, scored on notes it had never seen.**

Unsafe recall is reported separately because the costs are not symmetric: a harmless note sent to the unsafe stream costs some food, an unsafe note sent to a food bank can hurt someone.

| Test set | Reader | Accuracy | Unsafe recall | Harmless notes sent to unsafe |
|---|---|---|---|---|
| **Held-out: 100 off-template notes** (`src/lib/heldout.ts`, 16 unsafe) | Naive Bayes alone (the old classifier) | 38 % | 6 of 16 | 23 |
| | **Lexicon + Naive Bayes (what runs in the browser)** | **89 %** | **16 of 16** | 6 |
| | **Lexicon + Claude Haiku on every note** | **92 %** | **16 of 16** | 7 |
| | Lexicon + Claude Haiku on the review queue only (the button in the app) | 91 % | 16 of 16 | 5 |
| | Claude Haiku alone, for reference | 96 % | 15 of 16 | 2 |
| First 64 hand-written notes (`src/lib/handwritten.ts`, 8 unsafe). **Development set, not a test** | Naive Bayes alone | 34 % | 1 of 8 | 5 |
| | Lexicon + Naive Bayes | 100 % (64 of 64) | 8 of 8 | 0 |
| | Lexicon + Claude Haiku on every note | 95 % (61 of 64) | 8 of 8 | 3 |

Chance is 12.5 %. Template hold-out (Naive Bayes, 480 notes from the same phrase pools): 100 %; template phrasings never seen in training: 68 %.

How the held-out number was kept honest:

* **History.** The first version was Naive Bayes alone and scored 34 % on 64 hand-written notes, with 1 of 8 unsafe notes caught. That was not good enough to route food, so we added the lexicon and the Haiku reader.
* **The lexicon was written while looking at those 64 notes**, so its 100 % on them is a development score and says nothing about new notes. We do not quote it as a result.
* **A new set of 100 notes** was written by a separate AI session that was given only the stream definitions and the old notes. It never saw the lexicon or the Haiku prompt and ran no classifier. The author of the lexicon and the prompt did not read those notes before scoring. The set includes mixed Turkish-English notes, typos and abbreviations, hazards described without an alarm word, and harmless notes that contain a safety word.
* **Scored once.** Neither the lexicon nor the prompt was changed after the held-out run. A test pins a hash of the set (`tests/noteEval.test.ts`).
* **Haiku calls:** 13 in total (20 notes per call, strict JSON; 4 for a development set, 4 for the old 64, 5 for the held-out 100). The answers are cached in `tests/fixtures/haiku-notes.json`, and the tests replay them offline. Reproduce the table with `npx tsx scripts/eval-notes.ts report`.
* **Why "lexicon + Haiku" scores below Haiku alone:** the combination never lets the model clear a hazard the lexicon found, and takes unsafe from either reader. That costs a few points of accuracy (more false alarms) and buys the one unsafe note Haiku missed. We kept the rule; we did not tune it on the held-out set.

What the numbers do not show: all of these notes are AI-written, imagining how operators write; none come from a real plant. The brief that defined the streams for the held-out writer and the lexicon come from the same author, so they share a view of what a hazard is. And 16 unsafe notes is a small sample: 16 of 16 means "no miss seen yet" (the 95 % interval still reaches down to about 80 %), not "never misses". A person still confirms every note in the review queue (19 of 100 on the held-out set).

## Results on real data (USDA soybean crushing, 2017–2026)

We found no openly licensed per-batch dataset from a food plant, so we used the closest real mass balance we could find:
USDA NASS monthly soybean crush statistics (public domain, US Government work), 6 regions × 110 months
(2017-08 … 2026-10), vendored in `data/real/` with its source note. One batch = one region-month: beans in, crude oil +
meal out. Calibration on the first 12 months, settings chosen on 2018-09 … 2021-12, **results on 2022-01 … 2026-10 only**
(348 region-months). There is no ground truth, so we count alarms on untouched data and score hidden losses that we
inject into the real months (100 seeds per size).

| Variant (held-out) | Alarms on untouched data | Live F1 at 1 / 2 / 3 % hidden loss | Drifts caught |
|---|---|---|---|
| Plant defaults, fixed expected loss | 88 / 348 (25.3 %) | 0.049 / 0.076 / 0.126 | 85/100 |
| Monthly-aggregate profile + rolling 12-month expected loss | 2 / 348 (0.6 %) | 0.231 / 0.428 / 0.647 | 74/100 |
| Plain 2.5 % tolerance, rolling | 0 | 0.219 / 0.397 / 0.678 | n/a |

Honest reading: the defaults tuned on synthetic data **fail** here (mostly "output exceeds input" alarms). Re-learning
the expected loss from the previous 12 months and widening the limits (chosen on older years only) fixes the false
alarms, but for one-month losses the detector is then only as good as a plain tolerance; its edge on this data is slow
drift. Full protocol, spot-check of the 2 alarms and caveats: [docs/REAL_DATA.md](REAL_DATA.md).
`npm run eval:real` reproduces it offline in about 40 s.

**Impact factors (cited, `src/lib/impactFactors.ts`, checked 2026-12-05):** EU processing and manufacturing food waste
> 11 Mt in 2024, 20 % of 58 Mt ([Eurostat](https://ec.europa.eu/eurostat/statistics-explained/index.php?title=Food_waste_and_food_waste_prevention_-_estimates));
2.06 t CO₂e per tonne of food wasted = 3.3 Gt CO₂e ÷ 1.6 Gt, global average, no land-use change
([FAO 2013, *Food wastage footprint*](https://www.fao.org/4/i3347e/i3347e.pdf)).

## Limits (read before trusting the numbers)

* **No real plant yet.** Every number outside "Results on real data" comes from a generated plant with injected effects. The real data are regional monthly totals of many plants, not one line, and have no ground truth. A real pilot (see SUBMISSION.md) is the honest next step.
* **Retrospective vs live.** Sections 01–02 compute each line's baseline over the whole period, including later batches, so "CUSUM flags the drift 4 batches before the tolerance would" is a statement about looking back. The LIVE section has no look-ahead and is evaluated separately (F1 0.919 mean over 100 plants, 2.76 false alarms per plant per six weeks). It replays recorded batches; it is not connected to a line, a scale or a MES feed.
* **Labelling cut-off.** A drift batch counts as an anomaly once the injected extra loss exceeds +1.0 pp. Earlier drift batches are labelled normal, so flagging them counts against precision on some seeds.
* **The note reader is not tested on real operator notes.** Its 89 % (and 16 of 16 unsafe) is on 100 AI-written held-out notes; the first version scored 34 % on hand-written notes (above). It over-flags on purpose: on the demo plant 59 of 549 notes go to the review queue, including every "QA hold".
* **CO₂e only as a cited scale.** An earlier version showed "CO₂e avoidable" from an unsourced 0.5 kg/kg factor; we removed it. The app reports kilograms. CO₂e appears only in the Impact text, from FAO's global average (2.06 t CO₂e/t), which is not specific to any product.

## Assumptions to replace in a real deployment

* Diversion figures assume that today all recorded waste goes to mixed waste / landfill (`ASSUMPTIONS.baselineDestination`). Replace this with the plant's real destinations.
* Known process loss per line (bake loss, hold-up) comes from the CSV column `process_loss_pct`. Plants already have this in their recipe standards.
* Routing follows general food-safety practice. Local feed and donation regulations apply.

## Screenshots

| | |
|---|---|
| ![Live shift alarm](15-live-alarm.png) | ![Reveal](14-duel-reveal.png) |
| ![Timeline](02-timeline.png) | ![Actions](03-actions.png) |
| ![Routing](04-routing.png) | ![Batch](05-batch-drawer.png) |
| ![Brief](06-brief-and-flags.png) | ![Dark](08-dark.png) |
| ![Sabotage form](12-duel-arm.png) | ![Sealed](13-duel-sealed.png) |

## License

MIT. See [LICENSE](../LICENSE).
