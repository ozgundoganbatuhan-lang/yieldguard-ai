import { analyze } from '../analyze.js';
import { hiddenCause, type CasePlant, type PlantedCause } from '../rootCauses.js';
import { runClaudeInvestigation, type LlmClient, type Report, type RootCause, type TraceEvent } from './agent.js';
import { openCases, type Case } from './cases.js';
import { runDetective, sweepCase } from './detective.js';
import { names } from './scoring.js';
import { toDataset, type Dataset } from './tools.js';
import { sabotagedPlant, type SabotageSpec } from './saboteur.js';

/**
 * One duel: the sealed order is planted, the detector analyses the plant, the detective investigates every
 * line BLIND. Blindness is structural: `investigateBlind` only receives the dataset (batch numbers + shop-floor
 * context, no ground-truth fields) and the detector's cases; the plant's `planted` list never reaches it.
 */
export interface DuelBoard { ds: Dataset; cases: Case[]; lines: string[] }

export function duelBoard(plant: CasePlant): DuelBoard {
  const a = analyze(plant.batches);
  const ds = toDataset(a);
  return { ds, cases: openCases(a), lines: [...new Set(ds.rows.map((r) => r.line))] };
}

export type DuelEngine = 'detective' | 'claude';

/** Investigates every line (the detector's case where it opened one, a sweep otherwise). */
export async function investigateBlind(board: DuelBoard, opts: { engine?: DuelEngine; client?: LlmClient; onEvent?: (e: TraceEvent) => void } = {}): Promise<Report[]> {
  const engine = opts.engine ?? 'detective';
  if (engine === 'claude' && !opts.client) throw new Error('The Claude detective needs a model client.');
  const reports: Report[] = [];
  for (const line of board.lines) {
    const kase = board.cases.find((c) => c.line === line) ?? sweepCase(board.ds, line);
    reports.push(engine === 'claude' ? await runClaudeInvestigation(board.ds, kase, opts.client!, { onEvent: opts.onEvent }) : await runDetective(board.ds, kase, { onEvent: opts.onEvent }));
  }
  return reports;
}

export interface DuelScore {
  /** The sealed cause is a confirmed root cause in the detective's report for its line. */
  found: boolean;
  /** …and ranked first there. */
  top1: boolean;
  /** The detective's confirmed cause that names the sealed one. */
  answer: (RootCause & { line: string }) | null;
  /** Confirmed causes that match neither the sealed cause nor the plant's known background cause. */
  falseAlarms: (RootCause & { line: string })[];
  /** The background blade-wear drift every plant carries (not part of the duel score). */
  backgroundFound: boolean;
  /** Did the detector open a case on the sabotaged line at all? */
  detectorCase: boolean;
  usd: number;
}

export function scoreDuel(plant: CasePlant, board: DuelBoard, reports: Report[]): DuelScore {
  const sealed = hiddenCause(plant)!;
  const bg = plant.planted.filter((c) => c !== sealed);
  // investigateBlind returns one report per line, in board.lines order.
  const confirmed = reports.flatMap((r, i) => r.root_causes.filter((c) => c.status === 'confirmed').map((c) => ({ ...c, line: board.lines[i] })));
  const on = (c: { line: string }, p: PlantedCause) => c.line === p.line;
  const answer = confirmed.find((c) => on(c, sealed) && names(c, sealed)) ?? null;
  return {
    found: !!answer, top1: !!answer && answer.rank === 1, answer,
    falseAlarms: confirmed.filter((c) => !plant.planted.some((p) => on(c, p) && names(c, p))),
    backgroundFound: bg.every((p) => confirmed.some((c) => on(c, p) && names(c, p))),
    detectorCase: board.cases.some((c) => c.line === sealed.line),
    usd: Math.round(reports.reduce((s, r) => s + r.usage.usd, 0) * 10000) / 10000,
  };
}

/** Full offline duel (used by the eval script and the tests): plant, investigate blind, score. */
export async function duel(seed: number, spec: SabotageSpec, opts: { engine?: DuelEngine; client?: LlmClient } = {}) {
  const plant = sabotagedPlant(seed, spec);
  const board = duelBoard(plant);
  const reports = await investigateBlind(board, opts);
  return { plant, board, reports, score: scoreDuel(plant, board, reports) };
}
