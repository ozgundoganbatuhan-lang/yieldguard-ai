// Live mode (no look-ahead) vs the retrospective detector vs a plain tolerance, on the demo plant and
// 100 other seeded plants. All data is synthetic. Writes docs/live-eval.json.
// Usage: npm run eval:live
import { writeFileSync } from 'node:fs';
import { generateDemoBatches } from '../src/lib/synthetic';
import { analyze } from '../src/lib/analyze';
import { defaultModel } from '../src/lib/classifier';
import { runLive, scoreLive, driftLead, DEFAULT_LIVE } from '../src/lib/live';

const model = defaultModel().model;
const f = (x: number) => Number(x.toFixed(3));
const q = (xs: number[], p: number) => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))];

const demoBatches = generateDemoBatches();
const demoLive = runLive(demoBatches);
const demoRetro = analyze(demoBatches, undefined, model).detector!;
const demo = {
  batches: demoBatches.length,
  live: scoreLive(demoLive),
  retrospective: { f1: demoRetro.f1, tp: demoRetro.tp, fp: demoRetro.fp, fn: demoRetro.fn },
  tolerance: { f1: demoRetro.baseline.f1, tp: demoRetro.baseline.tp, fp: demoRetro.baseline.fp, fn: demoRetro.baseline.fn },
  drift: driftLead(demoLive, 'Salad L2', 'night'),
  falseAlarms: demoLive.alarms.filter((s) => s.batch.truth && !s.batch.truth.anomaly).map((s) => ({ id: s.batch.id, kinds: s.kinds, pct: f(s.unaccountedPct) })),
};

const seeds = Array.from({ length: 100 }, (_, i) => 1000 + i);
const live: number[] = [], retro: number[] = [], tol: number[] = [], leads: number[] = [], fps: number[] = [];
let noDriftAlarm = 0;
for (const seed of seeds) {
  const b = generateDemoBatches(seed);
  const r = runLive(b);
  const s = scoreLive(r);
  const d = analyze(b, undefined, model).detector!;
  live.push(s.f1); retro.push(d.f1); tol.push(d.baseline.f1); fps.push(s.fp);
  const l = driftLead(r, 'Salad L2', 'night');
  if (l) leads.push(l.leadBatches); else noDriftAlarm++;
}
const mean = (xs: number[]) => f(xs.reduce((a, b) => a + b, 0) / xs.length);
leads.sort((a, b) => a - b);
const out = {
  note: 'Synthetic plants only. Live = every batch judged only on batches that closed before it (src/lib/live.ts).',
  settings: DEFAULT_LIVE,
  demo,
  seeds: { from: seeds[0], to: seeds[seeds.length - 1],
    f1: { live: mean(live), retrospective: mean(retro), tolerance: mean(tol), liveMin: f(Math.min(...live)) },
    falseAlarmsPerPlant: mean(fps), weeksPerPlant: 6,
    driftLeadBatches: { n: leads.length, noDriftAlarm, min: leads[0], p25: q(leads, 0.25), median: q(leads, 0.5), p75: q(leads, 0.75), max: leads[leads.length - 1], alarmFirstOrSame: leads.filter((x) => x >= 0).length } },
};
writeFileSync(new URL('../docs/live-eval.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log(`DEMO PLANT  live F1 ${f(demo.live.f1)} (${demo.live.tp} TP ${demo.live.fp} FP ${demo.live.fn} FN)  retrospective ${f(demo.retrospective.f1)}  tolerance ${f(demo.tolerance.f1)}`);
console.log(`  drift alarm ${demo.drift?.firstAlarm}, first batch over tolerance ${demo.drift?.firstOver}: ${demo.drift?.leadBatches} night batches earlier`);
console.log(`  false alarms: ${demo.falseAlarms.map((x) => `${x.id} ${x.kinds.join('+')} ${x.pct}%`).join(', ') || 'none'}`);
console.log(`100 SEEDED PLANTS  mean F1 live ${out.seeds.f1.live} (min ${out.seeds.f1.liveMin})  retrospective ${out.seeds.f1.retrospective}  tolerance ${out.seeds.f1.tolerance}`);
console.log(`  false alarms per plant (6 weeks): ${out.seeds.falseAlarmsPerPlant}`);
const L = out.seeds.driftLeadBatches;
console.log(`  drift alarm lead over the tolerance (batches): median ${L.median}, p25 ${L.p25}, p75 ${L.p75}, min ${L.min}, max ${L.max}; alarm first or same batch on ${L.alarmFirstOrSame}/${L.n} plants`);
