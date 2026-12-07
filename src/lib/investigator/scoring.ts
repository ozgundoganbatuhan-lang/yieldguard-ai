import { analyze } from '../analyze.js';
import { generateCasePlant, type CasePlant, type PlantedCause } from '../rootCauses.js';
import { openCases, type Case } from './cases.js';
import { toDataset, type Dataset } from './tools.js';
import type { Report, RootCause } from './agent.js';

/** A plant ready for investigation: analysed batches, open cases, the tool dataset. */
export interface Scenario { plant: CasePlant; ds: Dataset; cases: Case[] }

export function scenario(seed?: number): Scenario {
  const plant = generateCasePlant(seed);
  const a = analyze(plant.batches);
  return { plant, ds: toDataset(a), cases: openCases(a) };
}

/** The case a planted cause should be found in: the detector's case on that line (none = detector miss). */
export function caseFor(s: Scenario, cause: PlantedCause): Case | undefined {
  return s.cases.find((c) => c.line === cause.line);
}

const lc = (x: string) => x.toLowerCase();

/** Does a reported root cause name the planted one? Same carrier variable AND the exact value. */
export function names(rc: RootCause, cause: PlantedCause): boolean {
  const text = lc([rc.title, ...rc.values].join(' | '));
  const v = lc(cause.value);
  if (cause.kind === 'supplier_lot') return rc.variables.includes('supplier_lot') && rc.values.some((x) => lc(x) === v);
  if (cause.kind === 'operator_changeover') return rc.variables.includes('operator') && rc.values.some((x) => lc(x).includes(v));
  // Process-variable causes: the variable itself (oven_temp_c / blade_hours) must be named.
  return rc.variables.includes('process_var') && (rc.values.some((x) => lc(x).includes(v)) || text.includes(v));
}

export interface CauseScore {
  seed: number; kind: string; value: string; caseId: string | null;
  /** The cause is a confirmed root cause ranked 1. */
  top1: boolean;
  /** The cause is a confirmed root cause ranked 1 or 2. */
  hit: boolean;
  /** Share of the batches the report cites for the matching cause that are truly affected. */
  batchPrecision: number | null;
  /** Confirmed root causes in the report that match no planted cause. */
  extraConfirmed: number;
  usd: number; turns: number; toolCalls: number;
}

export function scoreReport(seed: number, cause: PlantedCause, report: Report | null, plantCauses: PlantedCause[]): CauseScore {
  const base = { seed, kind: cause.kind, value: cause.value, caseId: report?.caseId ?? null };
  if (!report) return { ...base, top1: false, hit: false, batchPrecision: null, extraConfirmed: 0, usd: 0, turns: 0, toolCalls: 0 };
  const conf = report.root_causes.filter((r) => r.status === 'confirmed');
  const match = conf.find((r) => names(r, cause));
  const truth = new Set(cause.batchIds);
  const prec = match && match.batch_ids.length ? match.batch_ids.filter((id) => truth.has(id)).length / match.batch_ids.length : null;
  return {
    ...base,
    top1: !!match && match.rank === 1,
    hit: !!match && match.rank <= 2,
    batchPrecision: prec === null ? null : Math.round(prec * 100) / 100,
    extraConfirmed: conf.filter((r) => !plantCauses.some((c) => names(r, c))).length,
    usd: report.usage.usd, turns: report.turns, toolCalls: report.toolCalls,
  };
}
