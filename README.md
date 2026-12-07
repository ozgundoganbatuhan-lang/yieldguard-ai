# YieldGuard: find the food your plant lost but never logged

**Arbiter Hacks V1 · Theme Track "Rethinking Waste"** · MIT licensed · all plant data in the demo is synthetic and labelled so

YieldGuard runs a **mass balance on every production batch** (input = product + known process loss + recorded waste +
**unaccounted loss**), raises an alarm on the missing kilograms during the shift, and routes each recorded waste stream up the
food recovery hierarchy. It runs in the browser on a CSV, with no key and no upload.

**Live demo:** https://yieldguard-ai-roan.vercel.app · the public deployment runs keyless: the brief, note routing and investigator use the deterministic engines (no AI key, no model calls, $0). The Claude path (Opus 5.5 investigator, Haiku note reader) is available locally with your own key (`ANTHROPIC_API_KEY=… npm start`).

## Why this matters

Waste reports only contain what someone wrote down. Food that enters a line but leaves as neither product nor logged waste,
a leaking valve, a dulling blade, an unweighed trim bin, never shows up, so nobody fixes it and it ends up in mixed waste.
EU food processing and manufacturing wasted more than 11 Mt of food in 2024, 20 % of the EU total
([Eurostat](https://ec.europa.eu/eurostat/statistics-explained/index.php?title=Food_waste_and_food_waste_prevention_-_estimates));
at FAO's global average of 2.06 t CO₂e per tonne ([FAO 2013](https://www.fao.org/4/i3347e/i3347e.pdf)), every 1 % of that is
about 227,000 t CO₂e. YieldGuard treats the **gap itself** as the signal, catches slow drifts while each batch is still under
the plant's tolerance, and lets you attack the detector to see whether it really works.

| Attack it | Catch it live | See the balance |
|---|---|---|
| ![Sealed sabotage, caught](docs/14-duel-reveal.png) | ![Live shift alarm log](docs/15-live-alarm.png) | ![Overview](docs/01-overview.png) |

## Try it in 5 minutes (no key, no upload)

1. `npm install && npm start` → http://localhost:5173. The KPI strip shows **Unaccounted loss 2,458 kg** (0.85% of 289.5 t
   input), **Batches flagged 20**, **Can leave landfill 12.7 t/mo**, under a **Synthetic demo data** badge.
2. **Break the plant yourself (09):** pick a cause (e.g. *Bad supplier lot*, Bakery L1, +1.5 pp), press **Seal the order &
   build the plant** → a SHA-256 commitment appears before anything is investigated. **Release the detective**
   (*deterministic, no model, $0*), then **Break the seal** → **Caught.** or **Escaped.**, false alarms, and *✓ hash matches*
   recomputed in your browser.
3. **LIVE shift alarm:** **Replay as live** → 23 alarms over 216 batches, each raised when its batch closes using only earlier
   batches. The salad night-shift drift alarm comes **7 batches before** that shift's first batch over the tolerance.
4. **05 Flagged batches:** **L3-261104-N** opens the mass-balance waterfall and its evidence ("7.09% of input unaccounted,
   z = 16.5 …"). **07 Model card:** baseline, ablation and held-out numbers.
5. **06 Shift brief → Write shift brief:** labelled **Source: deterministic** without a key.

## Proof: the numbers

| Claim | Number | Re-run with |
|---|---|---|
| Detector on the demo plant (22 injected anomalies) | 20 found, 0 false alarms: **F1 0.952** vs 0.743 for a plain tolerance | `npm run eval:seeds` |
| Same, mean over 100 seeded plants | F1 0.945 retrospective; **0.919 live** (no look-ahead), 2.76 false alarms per plant per six weeks | `npm run eval:live` |
| Sealed sabotage duel, rules frozen on 100 dev seeds | **171 of 200** held-out sabotages caught, 2 false alarms | `npm run eval:duel` |
| **Real data:** 110 months of USDA soybean-crush mass balances, held out 2022–26 | **74 of 100** hidden slow drifts caught with 1.9 false alarms per 348 region-months; for one-month losses no better than a plain tolerance (F1 0.65 vs 0.68 at 3 %) | `npm run eval:real` |
| Note reader, 100 held-out notes written by a separate session | 89 % correct, 16 of 16 unsafe notes caught | `npx tsx scripts/eval-notes.ts report` |
| Root-cause agent (Claude Opus 5.5 + deterministic stats tools), 10 plants | 20 of 20 planted causes, 1 false cause | recorded runs replay offline |
| Tests | **146** unit (Vitest) + **17** end-to-end (Playwright) | `npm test`, `npm run e2e` |

All evaluations run offline for $0 (recorded model answers are replayed). Real-data method and every alarm:
[docs/REAL_DATA.md](docs/REAL_DATA.md).

## How it works

1. **Detect unaccounted loss.** A robust z-score (median/MAD) for sudden spikes, a per-line, per-shift **CUSUM** with clipped
   increments and a run rule for slow drifts, a tolerance threshold, and an output-exceeds-input check for data-entry
   errors. Every flag says which signal fired, where, and with which numbers.
2. **Alarm live.** The same signals with no hindsight: each batch is judged against the last 30 normal batches of its line
   (8-batch warm-up), and every alarm is one actionable line for the shift lead.
3. **Read the operators' notes** (English and Turkish shop-floor words) into 8 waste streams. A food-safety lexicon decides
   first, Naive Bayes is the fallback, Claude Haiku is an optional second reader that may add an unsafe flag but never clear
   one. Unsure and safety-flagged notes go to a person.
4. **Route every stream up the EPA Food Recovery Hierarchy:** prevent, feed people, feed animals, digestion, compost,
   landfill last. Unsafe food never goes to people or animals. Actions are ranked by rung and kg per month.
5. **Investigate why** with a Claude Opus 5.5 agent that tests hypotheses with code-computed statistics and is refused any
   "confirmed" without a significant cited test.
6. **Let judges break it:** one sealed cause in a fresh synthetic plant, a blind deterministic detective, and a SHA-256 seal
   your browser verifies.

Stack: TypeScript + Vite, no UI framework, hand-written SVG charts, ~66 kB gzipped JS. Claude Haiku and Opus sit behind
serverless functions with validation, a timeout, a per-IP limit and a daily cap; every model output carries a source label
and has a labelled rule-based fallback.

![Architecture](docs/architecture.png)

## Honest limits

- **No real plant yet.** The demo numbers come from a generated plant. The only real data is USDA monthly soybean-crush totals
  per region: many plants added up, no ground truth, so its scores rely on losses we inject.
- **The shipped plant defaults over-alarm on real data** (25 % of held-out months, mostly output-exceeds-input checks on
  regional totals). A rolling 12-month expected loss and limits chosen on 2018–21 bring that to 0.6 %; with those, the
  detector is only about as good as a plain tolerance for one-month losses. Its edge there is drifts.
- The "12.7 t/month could leave landfill" figure assumes all recorded waste goes to mixed waste today.
- The live mode replays recorded batches; it is not connected to a scale, a line or an MES feed.
- The note reader is tested on AI-written notes, not real operator notes; 16 unsafe notes is a small sample.

## Details

- Everything else (all commands, every table, the investigator, the duel, the live alarm, CSV format, cost shield,
  assumptions to replace in a real deployment): [docs/DETAILS.md](docs/DETAILS.md)
- Real-data test: [docs/REAL_DATA.md](docs/REAL_DATA.md) · Video script: [docs/VIDEO_SCRIPT.md](docs/VIDEO_SCRIPT.md) ·
  Deployment: [DEPLOY.md](DEPLOY.md) · Devpost text and pilot plan: [SUBMISSION.md](SUBMISSION.md)

```bash
npm install && npm start   # http://localhost:5173
npm test && npm run e2e    # 146 unit + 17 end-to-end tests
```

Claude is optional: set `ANTHROPIC_API_KEY` server-side; without it every AI feature falls back to a labelled rule engine.

## License

MIT, see [LICENSE](LICENSE). USDA NASS data is a US Government work in the public domain.
