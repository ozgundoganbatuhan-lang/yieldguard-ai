// Honest evaluation sweep: full detector vs a plain per-batch tolerance threshold, plus an
// ablation (the full detector with one signal switched off). All data is synthetic.
// Usage: npm run eval:seeds [-- <driftMaxPct>]
import { generateDemoBatches, DRIFT_MAX_PCT } from '../src/lib/synthetic';
import { analyze, DEFAULT_SETTINGS, type Score } from '../src/lib/analyze';
import { defaultModel } from '../src/lib/classifier';

const model = defaultModel().model;
const slope = process.argv[2] ? Number(process.argv[2]) : DRIFT_MAX_PCT;
const stats = (xs: number[]) => ({ mean: xs.reduce((a, b) => a + b, 0) / xs.length, min: Math.min(...xs), max: Math.max(...xs) });
const f = (x: number) => x.toFixed(3);
const one = (s: Score) => `F1 ${f(s.f1)} (P ${f(s.precision)} R ${f(s.recall)}; ${s.tp} TP ${s.fp} FP ${s.fn} FN)`;

const demo = analyze(generateDemoBatches(undefined, slope), DEFAULT_SETTINGS, model);
const d = demo.detector!;
const drift = demo.results.filter((r) => r.flags.includes('drift'));
const lead = drift.findIndex((r) => r.flags.includes('threshold'));
console.log(`drift max +${slope} pp of input`);
console.log(`\nDEMO PLANT (default seed), ${demo.totals.batches} batches, ${demo.totals.flagged} flagged`);
console.log(`  full detector        ${one(d)}`);
console.log(`  tolerance only       ${one(d.baseline)}`);
console.log(`  full, no CUSUM       ${one(d.ablation.noCusum)}`);
console.log(`  full, no spike (z)   ${one(d.ablation.noSpike)}`);
console.log(`  full, no data check  ${one(d.ablation.noDataQuality)}`);
console.log(`  drift: ${drift.length} batches flagged from ${drift[0]?.batch.id}; first batch over tolerance is #${lead + 1} of the run (CUSUM lead: ${lead} batches)`);
const spikeOnly = demo.results.filter((r) => r.flags.length === 1 && r.flags[0] === 'spike').map((r) => `${r.batch.id} ${r.unaccountedPct.toFixed(2)}% z=${r.z.toFixed(1)} truth=${r.batch.truth?.cause ?? 'normal'}`);
console.log(`  caught by the spike signal alone: ${spikeOnly.length ? spikeOnly.join(' | ') : 'none'}`);

for (const n of [15, 100]) {
  const runs = Array.from({ length: n }, (_, i) => analyze(generateDemoBatches(1000 + i, slope), DEFAULT_SETTINGS, model).detector!);
  const row = (name: string, pick: (r: (typeof runs)[number]) => Score) => {
    const s = stats(runs.map((r) => pick(r).f1));
    console.log(`  ${name.padEnd(20)} mean ${f(s.mean)}  min ${f(s.min)}  max ${f(s.max)}`);
  };
  console.log(`\n${n} OTHER SEEDED PLANTS (seeds 1000-${999 + n}), F1`);
  row('full detector', (r) => r);
  row('tolerance only', (r) => r.baseline);
  row('full, no CUSUM', (r) => r.ablation.noCusum);
  row('full, no spike (z)', (r) => r.ablation.noSpike);
  row('full, no data check', (r) => r.ablation.noDataQuality);
}
