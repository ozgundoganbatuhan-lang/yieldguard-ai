/**
 * "Break the plant yourself" benchmark: the seeded saboteur plants one sealed cause per trial, the deterministic
 * detective investigates every line blind, the referee (scoreDuel) compares. Offline, no model, $0.
 *
 *   npm run eval:duel            writes docs/duel-eval.json (held-out seeds 9001-9200 + dev seeds 7001-7100)
 *
 * The detective's rules were tuned while looking at the DEV seeds only. The HELD-OUT seeds were run once
 * the rules were frozen; those are the numbers the README and the UI quote.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { duel } from '../src/lib/investigator/duel';
import { randomSabotage } from '../src/lib/investigator/saboteur';
import { runDetective } from '../src/lib/investigator/detective';
import { scenario, caseFor, scoreReport } from '../src/lib/investigator/scoring';
import { DUEL_DEV_SEEDS, DUEL_HELDOUT_SEEDS, summariseDuels, type DuelTrial } from '../src/lib/investigator/duelEval';

async function trials(seeds: number[]): Promise<DuelTrial[]> {
  const out: DuelTrial[] = [];
  for (const seed of seeds) {
    const spec = randomSabotage(seed);
    const { score } = await duel(seed, spec);
    out.push({ seed, kind: spec.kind, line: spec.line, magnitudePp: spec.magnitudePp, clue: spec.clue, found: score.found, top1: score.top1, falseAlarms: score.falseAlarms.length, detectorCase: score.detectorCase });
  }
  return out;
}

const held = await trials(DUEL_HELDOUT_SEEDS);
const dev = await trials(DUEL_DEV_SEEDS);

// The same detective on the 10 evaluation plants of the investigator benchmark (Claude 20/20 with 1 false cause, rules 20/20 with 27).
let hit = 0, n = 0, extra = 0;
for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
  const s = scenario(seed);
  const done = new Map<string, Awaited<ReturnType<typeof runDetective>>>();
  for (const c of s.plant.planted) {
    const k = caseFor(s, c);
    n++;
    if (!k) continue;
    if (!done.has(k.id)) { const r = await runDetective(s.ds, k); done.set(k.id, r); extra += scoreReport(seed, c, r, s.plant.planted).extraConfirmed; }
    hit += Number(scoreReport(seed, c, done.get(k.id)!, s.plant.planted).hit);
  }
}

const out = { generatedAt: new Date().toISOString().slice(0, 10), heldout: summariseDuels(held), dev: summariseDuels(dev), evalPlants: { causes: { k: hit, n }, extraConfirmed: extra }, heldoutTrials: held };
writeFileSync(join(process.cwd(), 'docs', 'duel-eval.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify({ heldout: out.heldout.overall, byMagnitude: out.heldout.byMagnitude, byKind: out.heldout.byKind, byClue: out.heldout.byClue, dev: out.dev.overall, evalPlants: out.evalPlants }, null, 2));
