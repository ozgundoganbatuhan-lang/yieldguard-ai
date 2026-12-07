/** Shared by scripts/eval-duel.ts, the tests and the UI scoreboard. */
export const DUEL_HELDOUT_SEEDS = Array.from({ length: 200 }, (_, i) => 9001 + i);
export const DUEL_DEV_SEEDS = Array.from({ length: 100 }, (_, i) => 7001 + i);

export interface DuelTrial { seed: number; kind: string; line: string; magnitudePp: number; clue: number; found: boolean; top1: boolean; falseAlarms: number; detectorCase: boolean }
export interface Tally { n: number; found: number; falseAlarms: number }

const tally = (xs: DuelTrial[]): Tally => ({ n: xs.length, found: xs.filter((x) => x.found).length, falseAlarms: xs.reduce((s, x) => s + x.falseAlarms, 0) });
const by = (xs: DuelTrial[], key: (x: DuelTrial) => string) => {
  const m: Record<string, Tally> = {};
  for (const k of [...new Set(xs.map(key))].sort()) m[k] = tally(xs.filter((x) => key(x) === k));
  return m;
};

export function summariseDuels(xs: DuelTrial[]) {
  return {
    overall: { ...tally(xs), top1: xs.filter((x) => x.top1).length, trialsWithFalseAlarm: xs.filter((x) => x.falseAlarms > 0).length, detectorMissedLine: xs.filter((x) => !x.detectorCase).length },
    byMagnitude: by(xs, (x) => x.magnitudePp.toFixed(1)),
    byKind: by(xs, (x) => x.kind),
    byClue: by(xs, (x) => String(x.clue)),
    byLine: by(xs, (x) => x.line),
  };
}
