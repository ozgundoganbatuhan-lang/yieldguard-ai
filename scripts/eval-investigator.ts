/**
 * Evaluates the root-cause investigator on seeded case plants (ground truth: the planted causes).
 *
 *   npm run eval:investigator                 offline: replays recorded Claude runs + runs the rules engine
 *   YIELDGUARD_USE_LOCAL_KEY=1 npm run eval:investigator -- --live      records missing Claude runs (spends money)
 *   ... -- --seeds 1,2  limits the seeds
 *
 * Writes docs/investigator-eval.json (scores) and src/lib/investigator/recorded.json (traces the UI replays).
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEMO_SEED } from '../src/lib/synthetic';
import { runClaudeInvestigation, runRulesInvestigation, type Report, type TraceEvent } from '../src/lib/investigator/agent';
import { scenario, caseFor, scoreReport, type CauseScore } from '../src/lib/investigator/scoring';
import { anthropicClient, cachedClient, CacheMiss, logRun } from '../src/server/investigatorLlm';
import { devKey } from '../src/server/devKey';

const args = process.argv.slice(2);
const live = args.includes('--live');
const seedArg = args[args.indexOf('--seeds') + 1];
const SEEDS = args.includes('--seeds') ? seedArg.split(',').map(Number) : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const key = live ? devKey() : undefined;
if (live && !key) { console.error('--live needs a key (ANTHROPIC_API_KEY or YIELDGUARD_USE_LOCAL_KEY=1).'); process.exit(1); }
const client = cachedClient({ live: key ? anthropicClient(key) : undefined });

const claudeScores: CauseScore[] = [];
const rulesScores: CauseScore[] = [];
const recorded: Record<string, { seed: number; caseId: string; events: TraceEvent[] }> = {};
let notRecorded = 0;
let spent = 0;

async function investigate(seed: number, caseId: string, s: ReturnType<typeof scenario>): Promise<Report | null> {
  const kase = s.cases.find((c) => c.id === caseId)!;
  const events: TraceEvent[] = [];
  try {
    const rep = await runClaudeInvestigation(s.ds, kase, client, { onEvent: (e) => events.push(e) });
    if (events.some((e) => e.t === 'error' && /No recorded model response/.test(e.text))) throw new CacheMiss('-');
    recorded[`${seed}|${caseId}`] = { seed, caseId, events };
    spent += rep.usage.usd;
    return rep;
  } catch (e) {
    if (e instanceof CacheMiss) { notRecorded++; return null; }
    throw e;
  }
}

const runs = SEEDS.map((seed) => ({ seed, s: scenario(seed) }));
const demo = scenario(DEMO_SEED);
for (const { seed, s } of [...runs, { seed: DEMO_SEED, s: demo }]) {
  const done = new Map<string, { claude: Report | null; rules: Report }>();
  // The demo plant is not scored, but every case it opens gets a recorded run for the UI.
  if (seed === DEMO_SEED) for (const k of s.cases) done.set(k.id, { rules: await runRulesInvestigation(s.ds, k), claude: await investigate(seed, k.id, s) });
  for (const cause of s.plant.planted) {
    const kase = caseFor(s, cause);
    if (!kase) {
      if (seed !== DEMO_SEED) { claudeScores.push(scoreReport(seed, cause, null, s.plant.planted)); rulesScores.push(scoreReport(seed, cause, null, s.plant.planted)); }
      console.log(`seed ${seed} ${cause.kind}: detector opened no case on ${cause.line}`);
      continue;
    }
    if (!done.has(kase.id)) done.set(kase.id, { rules: await runRulesInvestigation(s.ds, kase), claude: await investigate(seed, kase.id, s) });
    const r = done.get(kase.id)!;
    if (seed === DEMO_SEED) continue; // the demo plant is not part of the score
    const cs = scoreReport(seed, cause, r.claude, s.plant.planted);
    const rs = scoreReport(seed, cause, r.rules, s.plant.planted);
    if (r.claude) claudeScores.push(cs);
    rulesScores.push(rs);
    console.log(`seed ${seed} ${cause.kind.padEnd(19)} ${cause.value.padEnd(12)} claude ${r.claude ? `${cs.hit ? 'HIT ' : 'miss'} top1=${cs.top1} extra=${cs.extraConfirmed} prec=${cs.batchPrecision} turns=${cs.turns} $${cs.usd.toFixed(3)}` : 'not recorded'} | rules ${rs.hit ? 'HIT ' : 'miss'} extra=${rs.extraConfirmed}`);
  }
}
client.flush(!args.includes('--seeds') && notRecorded === 0);
if (live) logRun(`eval-investigator seeds ${SEEDS.join(',')}`, client.runUsd);

const agg = (xs: CauseScore[]) => {
  const hidden = xs.filter((x) => x.kind !== 'blade_wear');
  const rate = (ys: CauseScore[], k: 'hit' | 'top1') => ({ n: ys.length, k: ys.filter((y) => y[k]).length });
  const precs = xs.map((x) => x.batchPrecision).filter((p): p is number => p !== null);
  return {
    causes: rate(xs, 'hit'), top1: rate(xs, 'top1'), hidden: rate(hidden, 'hit'), hiddenTop1: rate(hidden, 'top1'),
    extraConfirmed: xs.reduce((s, x) => s + x.extraConfirmed, 0),
    meanBatchPrecision: precs.length ? Math.round((precs.reduce((a, b) => a + b, 0) / precs.length) * 100) / 100 : null,
    meanUsdPerInvestigation: xs.length ? Math.round((xs.reduce((s, x) => s + x.usd, 0) / new Set(xs.map((x) => `${x.seed}|${x.caseId}`)).size) * 1000) / 1000 : 0,
    maxTurns: Math.max(0, ...xs.map((x) => x.turns)),
  };
};
const out = { seeds: SEEDS, generatedAt: new Date().toISOString().slice(0, 10), claude: agg(claudeScores), rules: agg(rulesScores), notRecorded, claudeRuns: claudeScores, rulesRuns: rulesScores };
console.log(JSON.stringify({ claude: out.claude, rules: out.rules, notRecorded, replayedUsd: Math.round(spent * 1000) / 1000, liveUsdThisRun: Math.round(client.runUsd * 1000) / 1000 }, null, 2));
if (!args.includes('--seeds')) {
  writeFileSync(join(process.cwd(), 'docs', 'investigator-eval.json'), JSON.stringify(out, null, 2));
  writeFileSync(join(process.cwd(), 'src', 'lib', 'investigator', 'recorded.json'), JSON.stringify(recorded));
}
