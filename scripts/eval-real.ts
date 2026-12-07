// REAL-DATA evaluation on USDA NASS soybean crush statistics (public domain). No key, no network.
// One batch = one region-month of the US soybean crushing industry (see src/lib/realData.ts).
//   calibration  first 12 months per region (2017-08..2018-07): only used to learn the expected gap
//   development  2018-08..2021-12: the only period used to choose the "monthly aggregate" profile
//   held-out     2022-01..2026-10: every number in docs/REAL_DATA.md comes from here
// Two questions, because NASS publishes no incidents (no ground truth):
//   1) untouched real data: how often does the detector alarm? (an upper bound on its false-alarm rate)
//   2) real noise + hidden losses: injected losses on real months, scored against the injected labels
// Usage: npm run eval:real   -> prints a report and writes docs/real-eval.json
import { readFileSync, writeFileSync } from 'node:fs';
import { parseCrushCsv, crushToBatches, injectLosses, rollExpected, rawGapPct, DEFAULT_REAL } from '../src/lib/realData';
import { analyze, DEFAULT_SETTINGS, type Score } from '../src/lib/analyze';
import { runLive, scoreLive, DEFAULT_LIVE, type LiveSettings } from '../src/lib/live';
import { defaultModel } from '../src/lib/classifier';
import type { Batch } from '../src/lib/types';

const DEV_END = '2021-12-31';
const rows = parseCrushCsv(readFileSync(new URL('../data/real/usda-soy-crush.csv', import.meta.url), 'utf8'));
const { regions, expected, calibration, evaluation } = crushToBatches(rows, DEFAULT_REAL);
const dev = evaluation.filter((b) => b.date <= DEV_END);
const held = evaluation.filter((b) => b.date > DEV_END);
const model = defaultModel().model;
const months = [...new Set(rows.map((r) => r.month))].sort();
const r3 = (x: number) => Math.round(x * 1000) / 1000;

type Mode = 'fixed' | 'rolling';
interface Variant { name: string; mode: Mode; settings: LiveSettings }
const prep = (bs: Batch[], mode: Mode) => (mode === 'rolling' ? rollExpected(bs, DEFAULT_REAL.calibrationMonths) : bs);
const others = (target: Batch[]) => { const ids = new Set(target.map((b) => b.id)); return evaluation.filter((b) => !ids.has(b.id)); };

/** Untouched data: live alarms on the target months. */
function untouched(v: Variant, target: Batch[]) {
  const ids = new Set(target.map((b) => b.id));
  const lv = runLive(prep([...calibration, ...evaluation], v.mode), v.settings);
  const alarms = lv.alarms.filter((s) => ids.has(s.batch.id));
  const retro = analyze(prep([...calibration, ...evaluation], v.mode), v.settings, model).results.filter((r) => r.flagged && ids.has(r.batch.id));
  const kinds: Record<string, number> = {};
  for (const a of alarms) for (const k of a.kinds) kinds[k] = (kinds[k] ?? 0) + 1;
  return { evaluated: target.length, liveAlarms: alarms.length, liveAlarmRate: r3(alarms.length / target.length), retrospectiveFlagged: retro.length, kinds,
    alarms: alarms.map((a) => ({ id: a.batch.id, region: a.batch.line, month: a.batch.date.slice(0, 7), unaccountedOverExpectedPct: r3(a.unaccountedPct), z: a.z == null ? null : r3(a.z), kinds: a.kinds })) };
}

/** Hidden losses on the target months only; every other month is present but unlabelled. */
function injected(v: Variant, target: Batch[], spikePct: number, seeds: number, seed0: number) {
  const acc = { retro: [] as Score[], tol: [] as Score[], live: [] as Score[], drift: 0, spike: 0 };
  for (let s = 0; s < seeds; s++) {
    const { batches, injections } = injectLosses(target, seed0 + s, { spikes: 6, spikePct, driftLen: 4, driftStepPct: 0.75 });
    const input = prep([...calibration, ...others(target), ...batches], v.mode);
    const a = analyze(input, v.settings, model);
    acc.retro.push(a.detector!); acc.tol.push(a.detector!.baseline);
    const lv = runLive(input, v.settings);
    acc.live.push(scoreLive(lv));
    const alarmed = new Set(lv.alarms.map((x) => x.batch.id));
    if (injections.some((i) => i.kind === 'drift' && alarmed.has(i.id))) acc.drift++;
    acc.spike += injections.filter((i) => i.kind === 'spike' && alarmed.has(i.id)).length;
  }
  const m = (xs: Score[], k: keyof Score) => r3(xs.reduce((t, x) => t + (x[k] as number), 0) / xs.length);
  const sum = (xs: Score[]) => ({ f1: m(xs, 'f1'), precision: m(xs, 'precision'), recall: m(xs, 'recall'), fpPerRun: m(xs, 'fp') });
  return { spikePct, live: sum(acc.live), retrospective: sum(acc.retro), toleranceOnly: sum(acc.tol),
    liveSpikesCaughtPct: r3((acc.spike / (6 * seeds)) * 100), liveDriftCaught: `${acc.drift}/${seeds}` };
}

// Profile search on the DEVELOPMENT period only (30 seeds, 2 % losses, objective = live F1).
const grid: LiveSettings[] = [];
for (const dataQualityPct of [1, 2, 3, 4]) for (const cusumK of [0.5, 1, 1.5]) for (const cusumH of [5, 8, 12]) for (const zThreshold of [3, 3.5])
  grid.push({ ...DEFAULT_LIVE, dataQualityPct, cusumK, cusumH, zThreshold });
let best = { s: grid[0], f1: -1 };
for (const s of grid) {
  const f1 = injected({ name: 'grid', mode: 'rolling', settings: s }, dev, 2, 30, 9000).live.f1;
  if (f1 > best.f1) best = { s, f1 };
}
const profile = { dataQualityPct: best.s.dataQualityPct, cusumK: best.s.cusumK, cusumH: best.s.cusumH, zThreshold: best.s.zThreshold };

const variants: Variant[] = [
  { name: 'shipped defaults, fixed expected loss', mode: 'fixed', settings: DEFAULT_LIVE },
  { name: 'shipped defaults, rolling expected loss', mode: 'rolling', settings: DEFAULT_LIVE },
  { name: 'monthly-aggregate profile (chosen on 2018-21), rolling', mode: 'rolling', settings: { ...DEFAULT_LIVE, ...profile } },
];

console.log(`USDA NASS soybean crush, ${months[0]}..${months.at(-1)} (${months.length} months), ${regions.length} regions`);
console.log(`calibration 12 months/region; development ${dev.length} region-months (to ${DEV_END}); held-out ${held.length} region-months`);
for (const r of regions) console.log(`  ${r.padEnd(24)} calibrated gap (hulls + moisture + shrink) ${expected.get(r)!.toFixed(2)}% of input`);
const us = rows.filter((r) => r.region === 'US total');
const q = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1];
const usGap = q(us.map(rawGapPct)), usMill = q(us.map((r) => (r.millfeedTons! / r.crushedTons) * 100));
console.log(`  US total: median gap ${usGap.toFixed(2)}% of input; published millfeed (hulls) ${usMill.toFixed(2)}%`);
console.log(`profile chosen on development data: ${JSON.stringify(profile)} (dev live F1 ${best.f1})`);

const SEEDS = 100;
const results = variants.map((v) => {
  const u = untouched(v, held);
  const sweep = [1, 2, 3].map((p) => injected(v, held, p, SEEDS, 5000));
  console.log(`\n=== ${v.name} ===`);
  console.log(`  untouched held-out: ${u.liveAlarms}/${u.evaluated} live alarms (${(u.liveAlarmRate * 100).toFixed(1)}%) ${JSON.stringify(u.kinds)}; retrospective ${u.retrospectiveFlagged}`);
  for (const s of sweep) console.log(`  hidden loss ${s.spikePct}%: live F1 ${s.live.f1} (P ${s.live.precision} R ${s.live.recall}, ${s.live.fpPerRun} FP/run), spikes ${s.liveSpikesCaughtPct}%, drift ${s.liveDriftCaught} | retro F1 ${s.retrospective.f1} | tolerance-only F1 ${s.toleranceOnly.f1} (R ${s.toleranceOnly.recall})`);
  return { ...v, untouched: u, injected: { seeds: SEEDS, spikesPerRun: 6, drift: { months: 4, stepPct: 0.75 }, sweep } };
});
const prof = results[2].untouched.alarms;
if (prof.length) { console.log('\n  profile alarms on untouched held-out data (spot-check list):'); for (const a of prof) console.log(`    ${a.id.padEnd(24)} ${a.unaccountedOverExpectedPct.toFixed(2)}% vs expected, z=${a.z?.toFixed(1)} [${a.kinds.join(',')}]`); }

writeFileSync(new URL('../docs/real-eval.json', import.meta.url), JSON.stringify({
  source: 'USDA NASS, Fats and Oils: Oilseed Crushings, Production, Consumption and Stocks (public domain, US Government work)',
  sourceUrl: 'https://esmis.nal.usda.gov/publication/fats-and-oils-oilseed-crushings-production-consumption-and-stocks',
  months: { first: months[0], last: months.at(-1), count: months.length }, regions,
  split: { calibrationMonthsPerRegion: DEFAULT_REAL.calibrationMonths, developmentEnd: DEV_END, development: dev.length, heldOut: held.length },
  calibratedGapPct: Object.fromEntries([...expected].map(([k, v]) => [k, r3(v)])),
  usTotal: { medianGapPct: r3(usGap), medianMillfeedPct: r3(usMill) },
  profile, profileDevF1: best.f1, variants: results,
}, null, 2) + '\n');
