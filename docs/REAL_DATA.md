# YieldGuard on real data: US soybean crushing, 2017–2026

Every number below comes from `npm run eval:real` (offline, no key, about 40 s) and is stored in
[`real-eval.json`](real-eval.json). The data is public domain (see [`data/real/SOURCE.md`](../data/real/SOURCE.md)).

## Why this dataset

We found no public, openly licensed per-batch dataset from a food plant that has input and output weights. The closest
real mass balance we found is the USDA NASS monthly crush report. It gives soybeans in, and crude oil and meal out, for
6 US regions every month. It is a real food-processing step, measured by an official statistics agency, for 110 months
(2017-08 to 2026-10, 2017-09 missing). In 2025 the US crushed 75.2 million short tons (68.2 Mt) of soybeans
(sum of the 12 monthly national figures).

**Mapping.** One batch is one region-month: input = soybeans crushed, output = crude oil + cake and meal. The gap
(input − output) holds hulls, moisture and shrink. NASS publishes hulls (millfeed) only nationally: median 5.07 % of
input, against a total median gap of 6.86 %, so about 1.8 % is moisture and shrink. Expected loss per region is learnt
from data (below), not typed in.

**What this is not.** It is an aggregate of many plants per region, not one line, and it has **no ground truth**:
NASS publishes no incidents. So we ask two separate questions.

## Protocol (fixed before looking at the held-out years)

| Period | Months | Use |
|---|---|---|
| Calibration | first 12 per region (2017-08 … 2018-08) | learn the expected gap |
| Development | 2018-09 … 2021-12 (240 region-months) | choose one "monthly-aggregate" settings profile |
| **Held-out** | **2022-01 … 2026-10 (348 region-months)** | **every result below** |

1. **Untouched data:** how often does the live detector (no look-ahead) alarm? With no ground truth, each alarm is
   listed for a spot check, and the rate is an upper bound on the false-alarm rate.
2. **Real noise, hidden losses:** on the held-out months, hide 6 one-month losses (1, 2 or 3 % of input) and one
   4-month drift (+0.75, 1.5, 2.25, 3 pp) per run, 100 seeded runs per size, and score against those labels. Every
   untouched month counts as normal, so an alarm on it is a false alarm even if something real happened then.

## Results (held-out 2022-01 … 2026-10)

| Variant | Alarms on untouched data | F1 at 1 % / 2 % / 3 % hidden loss | False alarms per run | Drift caught |
|---|---|---|---|---|
| Shipped plant defaults, fixed expected loss | **88 of 348 (25.3 %)** | 0.049 / 0.076 / 0.126 | 85.5 | 85/100 |
| Shipped defaults, rolling 12-month expected loss | 59 of 348 (17.0 %) | 0.095 / 0.144 / 0.196 | 58.7 | 92/100 |
| **Monthly-aggregate profile, rolling** | **2 of 348 (0.6 %)** | **0.231 / 0.428 / 0.647** | **1.9** | 74/100 |
| Tolerance only (2.5 %), rolling, for comparison | 0 | 0.219 / 0.397 / 0.678 | 0 | n/a |

Live mode, one-month losses caught with the profile: 7 % at 1 %, 37 % at 2 %, 78 % at 3 % of input.

**Honest reading.**

* **The shipped defaults fail on this data.** They were tuned on our synthetic plant, where batch noise is small and
  independent. Here 78 of the 88 alarms are "output exceeds input" checks: a monthly regional total moves more than our
  synthetic batches (NASS does not say why; it is many plants added up), and the median gap fell by 0.9–1.6 pp from
  2018 to 2025 in three of six regions (Iowa, North Central, West Central; national −0.97 pp), so a frozen expected
  loss goes stale.
* **Two changes fix the false alarms:** re-learn the expected loss each month from the previous 12 (`rollExpected`, no
  look-ahead), and widen the limits on development data only (data-quality limit 4 % instead of 1 %, CUSUM k 1.0 and
  h 12 instead of 0.5 and 5; the search hit the edge of its grid for both). On the held-out years that gives 2 alarms in
  348 region-months.
* **The gain over a plain tolerance is small on this data.** For one-month losses the profile is about as good as a
  2.5 % tolerance (F1 0.43 vs 0.40 at 2 %; 0.65 vs 0.68 at 3 %). Monthly aggregates over dozens of plants hide a 1 %
  loss in normal noise. The detector's edge here is the drift alarm: it caught 74 of 100 hidden 4-month drifts
  (an alarm on at least one of their months), and it does so with 1.9 false alarms per 348 region-months.
* **The 2 alarms on untouched data** (North and East 2022-01, +1.90 pp, z 3.8; South, West and Pacific 2022-09,
  +2.29 pp, z 4.3) have no published cause. We cannot tell whether they are real losses, timing or revisions.

**What this means for a plant.** A single line's batch weights are far less noisy than a regional monthly total, so a
real plant should sit between this and the synthetic results. The method transfers: re-learn expected loss from the
line's own history, choose limits on old data, and test on newer data. The 12-week pilot in SUBMISSION.md is still
the real test.

## Reproduce

```bash
npm run eval:real      # results above, writes docs/real-eval.json
npm run fetch:real     # optional: re-download all 97 NASS releases and rebuild data/real/usda-soy-crush.csv
npm run sample:real    # writes public/sample-real-usda-soy-crush.csv (YieldGuard CSV format, rolling expected loss)
```

`public/sample-real-usda-soy-crush.csv` loads in the app's "Your CSV" tab. The app runs it with its plant defaults,
so expect the over-alarming described above.
