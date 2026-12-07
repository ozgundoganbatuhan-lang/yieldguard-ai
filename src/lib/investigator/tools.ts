import type { Analysis, BatchResult } from '../analyze.js';
import { mean, median, sd, twoSample, pearson, spearman, correlationP } from '../stats.js';

/**
 * The investigator's tools. Pure functions over the analysed batches: same input, same numbers.
 * The model decides WHICH test to run; every p-value, effect size and kilogram comes from here.
 */
export interface Row {
  id: string; date: string; dayIndex: number; weekday: string; line: string; shift: string; product: string;
  operator: string | null; supplierLot: string | null; changeover: boolean | null;
  processVar: number | null; processVarName: string | null;
  shiftNote: string | null;
  inputKg: number; unaccountedPct: number; unaccountedKg: number; yieldPct: number; costPerKg: number;
  flags: string[];
}

export interface Filter {
  line?: string; shift?: string; product?: string; date_from?: string; date_to?: string;
  operator?: string; supplier_lot?: string; changeover?: boolean;
  process_var_min?: number; process_var_max?: number; flagged_only?: boolean;
  batch_ids?: string[]; exclude_batch_ids?: string[];
}

export interface Dataset { rows: Row[]; periodDays: number; excludedDataQuality: string[] }

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const round = (x: number, d = 3) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : null);
/** p-values keep 2 significant digits so that 3e-9 does not print as 0. */
const pv = (p: number) => (Number.isFinite(p) ? (p < 1e-12 ? 1e-12 : Number(p.toPrecision(2))) : null);

/** Batches with a data-entry problem (product heavier than input) are kept out of all statistics. */
export function toDataset(a: Analysis): Dataset {
  const t0 = Math.min(...a.results.map((r) => Date.parse(r.batch.date)));
  const toRow = (r: BatchResult): Row => ({
    id: r.batch.id, date: r.batch.date, dayIndex: Math.round((Date.parse(r.batch.date) - t0) / 86_400_000),
    weekday: WEEKDAYS[new Date(r.batch.date + 'T00:00:00Z').getUTCDay()], line: r.batch.line, shift: r.batch.shift, product: r.batch.product,
    operator: r.batch.ctx?.operator ?? null, supplierLot: r.batch.ctx?.supplierLot ?? null, changeover: r.batch.ctx?.changeover ?? null,
    processVar: r.batch.ctx?.processVar.value ?? null, processVarName: r.batch.ctx?.processVar.name ?? null,
    shiftNote: r.batch.ctx?.shiftNote ?? null,
    inputKg: r.batch.inputKg, unaccountedPct: r.unaccountedPct, unaccountedKg: r.unaccountedKg, yieldPct: r.yieldPct, costPerKg: r.batch.costPerKg,
    flags: r.flags,
  });
  return {
    rows: a.results.filter((r) => !r.flags.includes('data_quality')).map(toRow),
    periodDays: a.periodDays,
    excludedDataQuality: a.results.filter((r) => r.flags.includes('data_quality')).map((r) => r.batch.id),
  };
}

const eq = (a: string | null, b: string) => a !== null && a.toLowerCase() === b.toLowerCase();

export function applyFilter(rows: Row[], f: Filter = {}): Row[] {
  const ids = f.batch_ids?.length ? new Set(f.batch_ids) : null;
  const ex = f.exclude_batch_ids?.length ? new Set(f.exclude_batch_ids) : null;
  return rows.filter((r) =>
    (!f.line || eq(r.line, f.line)) && (!f.shift || eq(r.shift, f.shift)) && (!f.product || eq(r.product, f.product)) &&
    (!f.date_from || r.date >= f.date_from) && (!f.date_to || r.date <= f.date_to) &&
    (!f.operator || eq(r.operator, f.operator)) && (!f.supplier_lot || eq(r.supplierLot, f.supplier_lot)) &&
    (f.changeover === undefined || f.changeover === null || r.changeover === f.changeover) &&
    (f.process_var_min === undefined || f.process_var_min === null || (r.processVar !== null && r.processVar >= f.process_var_min)) &&
    (f.process_var_max === undefined || f.process_var_max === null || (r.processVar !== null && r.processVar <= f.process_var_max)) &&
    (!f.flagged_only || r.flags.length > 0) && (!ids || ids.has(r.id)) && (!ex || !ex.has(r.id)));
}

export function describeFilter(f: Filter = {}): string {
  const parts: string[] = [];
  if (f.line) parts.push(f.line);
  if (f.shift) parts.push(`${f.shift} shift`);
  if (f.operator) parts.push(`operator ${f.operator}`);
  if (f.supplier_lot) parts.push(`lot ${f.supplier_lot}`);
  if (f.changeover === true) parts.push('changeover shifts');
  if (f.changeover === false) parts.push('no changeover');
  if (f.process_var_min !== undefined && f.process_var_min !== null) parts.push(`process var ≥ ${f.process_var_min}`);
  if (f.process_var_max !== undefined && f.process_var_max !== null) parts.push(`process var ≤ ${f.process_var_max}`);
  if (f.date_from || f.date_to) parts.push(`${f.date_from ?? '…'} → ${f.date_to ?? '…'}`);
  if (f.product) parts.push(f.product);
  if (f.flagged_only) parts.push('flagged only');
  if (f.batch_ids?.length) parts.push(`${f.batch_ids.length} listed batches`);
  if (f.exclude_batch_ids?.length) parts.push(`minus ${f.exclude_batch_ids.length} batches`);
  return parts.join(' · ') || 'all batches';
}

const summary = (rows: Row[]) => {
  const xs = rows.map((r) => r.unaccountedPct);
  return { n: rows.length, mean_unaccounted_pct: round(mean(xs)), median_unaccounted_pct: round(median(xs)), sd: round(sd(xs)), total_unaccounted_kg: Math.round(rows.reduce((s, r) => s + r.unaccountedKg, 0)) };
};
const brief = (r: Row) => ({ id: r.id, date: r.date, shift: r.shift, operator: r.operator, supplier_lot: r.supplierLot, changeover: r.changeover, [r.processVarName ?? 'process_var']: r.processVar, unaccounted_pct: round(r.unaccountedPct, 2), flags: r.flags.join('+') || '-' });
const topIds = (rows: Row[], n = 12) => [...rows].sort((a, b) => b.unaccountedPct - a.unaccountedPct).slice(0, n).map((r) => r.id);

export function queryBatches(ds: Dataset, input: { filter?: Filter; sort?: 'loss_desc' | 'date'; limit?: number }) {
  const rows = applyFilter(ds.rows, input.filter);
  const limit = Math.max(1, Math.min(40, input.limit ?? 15));
  const sorted = input.sort === 'date' ? [...rows].sort((a, b) => (a.date + a.shift).localeCompare(b.date + b.shift)) : [...rows].sort((a, b) => b.unaccountedPct - a.unaccountedPct);
  return { filter: describeFilter(input.filter), ...summary(rows), rows_shown: Math.min(limit, rows.length), rows: sorted.slice(0, limit).map(brief), excluded_data_quality: ds.excludedDataQuality };
}

export interface CompareResult {
  kind: 'compare';
  a: string; b: string; n_a: number; n_b: number; mean_a: number | null; mean_b: number | null; diff_pp: number | null;
  welch_t: number | null; df: number | null; p_welch: number | null; p_mann_whitney: number | null; cohen_d: number | null;
  top_batches_a: string[]; note?: string;
}

/**
 * Two-sample comparison of unaccounted loss (% of input): Welch's t-test, Mann-Whitney U, Cohen's d.
 * Optional `match` (used by the deterministic detective, not offered to the model): each batch's loss is first
 * centred on the median loss of the k REFERENCE batches nearest to it in the process variable (itself excluded),
 * so a drift in that variable cannot make a group look bad just because it ran at the same time.
 */
export function compareGroups(ds: Dataset, input: { group_a: Filter; group_b: Filter; match?: { k?: number; name?: string } }): CompareResult {
  let A = applyFilter(ds.rows, input.group_a);
  const idsA = new Set(A.map((r) => r.id));
  let B = applyFilter(ds.rows, input.group_b).filter((r) => !idsA.has(r.id)); // groups never share a batch
  let ya = A.map((r) => r.unaccountedPct), yb = B.map((r) => r.unaccountedPct);
  let adj = '';
  if (input.match) {
    const k = Math.max(3, input.match.k ?? 7);
    A = A.filter((r) => r.processVar !== null);
    B = B.filter((r) => r.processVar !== null);
    const local = (r: Row) => median([...B].filter((x) => x.id !== r.id).sort((x, y) => Math.abs(x.processVar! - r.processVar!) - Math.abs(y.processVar! - r.processVar!)).slice(0, k).map((x) => x.unaccountedPct));
    ya = A.map((r) => r.unaccountedPct - local(r));
    yb = B.map((r) => r.unaccountedPct - local(r));
    adj = ` · matched on ${input.match.name ?? 'process var'} (${k} nearest reference batches)`;
  }
  const t = twoSample(ya, yb);
  const small = A.length < 5 || B.length < 5;
  return {
    kind: 'compare', a: describeFilter(input.group_a) + adj, b: describeFilter(input.group_b) + adj, n_a: A.length, n_b: B.length,
    mean_a: round(t.meanA), mean_b: round(t.meanB), diff_pp: round(t.diff), welch_t: round(t.t, 2), df: round(t.df, 1),
    p_welch: pv(t.p), p_mann_whitney: pv(t.pMannWhitney), cohen_d: round(t.cohenD, 2), top_batches_a: topIds(A),
    ...(A.length < 2 || B.length < 2 ? { note: 'A group has fewer than 2 batches: no test possible.' } : small ? { note: 'Small group (n < 5): treat the p-value with care.' } : {}),
  };
}

export type CorrelateVariable = 'operator' | 'supplier_lot' | 'changeover' | 'shift' | 'weekday' | 'process_var' | 'day_index';
export const ALL_VARIABLES: CorrelateVariable[] = ['operator', 'supplier_lot', 'changeover', 'shift', 'weekday', 'process_var', 'day_index'];

export interface CorrelateResult {
  kind: 'correlate';
  filter: string; n: number;
  categorical: { variable: string; level: string; n: number; mean_pct: number | null; rest_mean_pct: number | null; diff_pp: number | null; cohen_d: number | null; p_welch: number | null; p_bonferroni: number | null; top_batches: string[] }[];
  numeric: { variable: string; n: number; pearson_r: number | null; spearman_rho: number | null; p_spearman: number | null }[];
  levels_tested: number;
}

const level = (r: Row, v: CorrelateVariable): string | null =>
  v === 'operator' ? r.operator : v === 'supplier_lot' ? r.supplierLot : v === 'changeover' ? (r.changeover === null ? null : r.changeover ? 'yes' : 'no') : v === 'shift' ? r.shift : v === 'weekday' ? r.weekday : null;

/**
 * Screens loss against context variables inside a filter. Categorical: every level (n >= 3) against the
 * rest, Bonferroni-corrected over all levels tested in this call. Numeric: Pearson and Spearman.
 */
export function correlate(ds: Dataset, input: { filter?: Filter; variables?: CorrelateVariable[] }): CorrelateResult {
  const rows = applyFilter(ds.rows, input.filter);
  const vars = input.variables?.length ? input.variables : ALL_VARIABLES;
  const cat: CorrelateResult['categorical'] = [];
  const num: CorrelateResult['numeric'] = [];
  for (const v of vars) {
    if (v === 'process_var' || v === 'day_index') {
      const pts = rows.filter((r) => (v === 'day_index' ? true : r.processVar !== null));
      const x = pts.map((r) => (v === 'day_index' ? r.dayIndex : r.processVar!));
      const y = pts.map((r) => r.unaccountedPct);
      const rho = spearman(x, y);
      num.push({ variable: v === 'process_var' ? pts[0]?.processVarName ?? 'process_var' : v, n: pts.length, pearson_r: round(pearson(x, y)), spearman_rho: round(rho), p_spearman: pv(correlationP(rho, pts.length)) });
      continue;
    }
    const levels = [...new Set(rows.map((r) => level(r, v)).filter((x): x is string => x !== null))];
    if (levels.length < 2) continue;
    for (const lv of levels) {
      const A = rows.filter((r) => level(r, v) === lv);
      const B = rows.filter((r) => level(r, v) !== lv && level(r, v) !== null);
      if (A.length < 3 || B.length < 3) continue;
      const t = twoSample(A.map((r) => r.unaccountedPct), B.map((r) => r.unaccountedPct));
      cat.push({ variable: v, level: lv, n: A.length, mean_pct: round(t.meanA), rest_mean_pct: round(t.meanB), diff_pp: round(t.diff), cohen_d: round(t.cohenD, 2), p_welch: pv(t.p), p_bonferroni: t.p, top_batches: topIds(A, 6) });
    }
  }
  const m = cat.length;
  for (const c of cat) c.p_bonferroni = pv(Math.min(1, (c.p_bonferroni as number) * m));
  // A two-level variable gives the same test twice (yes vs no, no vs yes): keep the level with the higher loss.
  const seen = new Set<string>();
  const ranked = cat.filter((c) => (c.diff_pp ?? 0) > 0).sort((a, b) => (a.p_welch ?? 1) - (b.p_welch ?? 1)).filter((c) => { const k = `${c.variable}|${c.level}`; if (seen.has(k)) return false; seen.add(k); return true; });
  return { kind: 'correlate', filter: describeFilter(input.filter), n: rows.length, categorical: ranked.slice(0, 8), numeric: num.sort((a, b) => Math.abs(b.spearman_rho ?? 0) - Math.abs(a.spearman_rho ?? 0)), levels_tested: m };
}

export interface CounterfactualResult {
  kind: 'counterfactual';
  target: string; reference: string; n_target: number; n_reference: number;
  target_mean_pct: number | null; reference_mean_pct: number | null; excess_pp: number | null;
  kg_saved_in_period: number; kg_saved_per_month: number; eur_saved_per_month: number; period_days: number;
}

/** "If the target batches had lost what the reference batches lose on average": kg and EUR per 30 days. */
export function counterfactual(ds: Dataset, input: { target: Filter; reference: Filter }): CounterfactualResult {
  const T = applyFilter(ds.rows, input.target);
  const idsT = new Set(T.map((r) => r.id));
  const R = applyFilter(ds.rows, input.reference).filter((r) => !idsT.has(r.id));
  const mT = mean(T.map((r) => r.unaccountedPct)), mR = mean(R.map((r) => r.unaccountedPct));
  const perMonth = 30 / ds.periodDays;
  let kg = 0, eur = 0;
  if (Number.isFinite(mR)) for (const r of T) { const d = Math.max(0, r.unaccountedPct - mR) * r.inputKg / 100; kg += d; eur += d * r.costPerKg; }
  return {
    kind: 'counterfactual', target: describeFilter(input.target), reference: describeFilter(input.reference), n_target: T.length, n_reference: R.length,
    target_mean_pct: round(mT), reference_mean_pct: round(mR), excess_pp: round(mT - mR),
    kg_saved_in_period: Math.round(kg), kg_saved_per_month: Math.round(kg * perMonth), eur_saved_per_month: Math.round(eur * perMonth), period_days: Math.round(ds.periodDays),
  };
}

export interface NotesResult {
  filter: string; n: number;
  notes: { id: string; date: string; shift: string; operator: string | null; unaccounted_pct: number | null; note: string }[];
  /** Distinct note texts with how often they occur and the mean loss of the batches carrying them. */
  by_text: { note: string; n: number; mean_unaccounted_pct: number | null }[];
  digest?: string; digest_by?: string;
}

/** Shift log entries inside a filter, highest-loss batches first. Leads, not evidence. */
export function readOperatorNotes(ds: Dataset, input: { filter?: Filter; limit?: number }): NotesResult {
  const rows = applyFilter(ds.rows, input.filter).filter((r) => r.shiftNote);
  const limit = Math.max(1, Math.min(40, input.limit ?? 20));
  const groups = new Map<string, Row[]>();
  for (const r of rows) groups.set(r.shiftNote!, [...(groups.get(r.shiftNote!) ?? []), r]);
  return {
    filter: describeFilter(input.filter), n: rows.length,
    notes: [...rows].sort((a, b) => b.unaccountedPct - a.unaccountedPct).slice(0, limit).map((r) => ({ id: r.id, date: r.date, shift: r.shift, operator: r.operator, unaccounted_pct: round(r.unaccountedPct, 2), note: r.shiftNote! })),
    by_text: [...groups.entries()].map(([note, g]) => ({ note, n: g.length, mean_unaccounted_pct: round(mean(g.map((r) => r.unaccountedPct)), 2) })).sort((a, b) => (b.mean_unaccounted_pct ?? 0) - (a.mean_unaccounted_pct ?? 0)).slice(0, 10),
  };
}

// ---------- JSON schemas the model sees ----------
const FILTER_SCHEMA = {
  type: 'object',
  description: 'Batch filter. All fields optional and combined with AND. Names are case-insensitive exact matches.',
  properties: {
    line: { type: 'string', description: 'e.g. "Salad L2"' },
    shift: { type: 'string', enum: ['day', 'night'] },
    product: { type: 'string' },
    date_from: { type: 'string', description: 'YYYY-MM-DD, inclusive' },
    date_to: { type: 'string', description: 'YYYY-MM-DD, inclusive' },
    operator: { type: 'string' },
    supplier_lot: { type: 'string' },
    changeover: { type: 'boolean' },
    process_var_min: { type: 'number', description: "Lower bound on the line's process variable" },
    process_var_max: { type: 'number' },
    flagged_only: { type: 'boolean' },
    batch_ids: { type: 'array', items: { type: 'string' } },
    exclude_batch_ids: { type: 'array', items: { type: 'string' } },
  },
  additionalProperties: false,
} as const;
const HYP = { type: 'string', description: 'Id of the hypothesis this call tests, e.g. "H2". Omit for exploration.' } as const;

export const TOOL_DEFS = [
  {
    name: 'query_batches',
    description: 'List batches matching a filter with their context (operator, supplier lot, changeover, process variable) and unaccounted loss, plus n/mean/median/sd for the whole match. Use it to look at the data before forming hypotheses.',
    input_schema: { type: 'object', properties: { filter: FILTER_SCHEMA, sort: { type: 'string', enum: ['loss_desc', 'date'] }, limit: { type: 'integer', description: 'Rows to return, 1-40 (default 15)' } }, required: ['filter'], additionalProperties: false },
  },
  {
    name: 'correlate',
    description: 'Screen unaccounted loss against context variables inside a filter. Categorical variables: each level against the rest (Welch t-test, Cohen d, Bonferroni-corrected p). Numeric variables (process_var, day_index): Pearson r, Spearman rho and its p-value. Run it inside one line: lines have different baselines.',
    input_schema: { type: 'object', properties: { filter: FILTER_SCHEMA, variables: { type: 'array', items: { type: 'string', enum: ALL_VARIABLES }, description: 'Default: all' }, hypothesis_id: HYP }, required: ['filter'], additionalProperties: false },
  },
  {
    name: 'compare_groups',
    description: 'Two-sample test of unaccounted loss (% of input) between group A and group B: Welch t-test, Mann-Whitney U, Cohen d. Batches in A are removed from B. Use stratified groups to control confounders (same lot, other operator; same dates, other shift).',
    input_schema: { type: 'object', properties: { group_a: FILTER_SCHEMA, group_b: FILTER_SCHEMA, hypothesis_id: HYP }, required: ['group_a', 'group_b'], additionalProperties: false },
  },
  {
    name: 'read_operator_notes',
    description: 'Read the free-text shift log of the batches in a filter, highest loss first, with a digest of recurring remarks. Notes are leads for hypotheses, never evidence.',
    input_schema: { type: 'object', properties: { filter: FILTER_SCHEMA, limit: { type: 'integer', description: '1-40 (default 20)' } }, required: ['filter'], additionalProperties: false },
  },
  {
    name: 'counterfactual',
    description: 'Size the prize: if the target batches had the mean unaccounted loss of the reference batches, how many kg and EUR per month would be saved.',
    input_schema: { type: 'object', properties: { target: FILTER_SCHEMA, reference: FILTER_SCHEMA, hypothesis_id: HYP }, required: ['target', 'reference'], additionalProperties: false },
  },
  {
    name: 'propose_hypotheses',
    description: 'Register candidate root causes before testing them. Include rivals that would explain the same pattern. You may add more later.',
    input_schema: {
      type: 'object',
      properties: { hypotheses: { type: 'array', items: { type: 'object', properties: { id: { type: 'string', description: 'H1, H2, …' }, statement: { type: 'string', description: 'One sentence, falsifiable' }, variable: { type: 'string', enum: ['operator', 'supplier_lot', 'changeover', 'process_var', 'shift', 'calendar_time', 'interaction', 'other'] } }, required: ['id', 'statement', 'variable'], additionalProperties: false } } },
      required: ['hypotheses'], additionalProperties: false,
    },
  },
  {
    name: 'conclude_hypothesis',
    description: 'Record the verdict on a hypothesis. Requires at least one statistical test (correlate or compare_groups result id such as "T3") that was run for it.',
    input_schema: { type: 'object', properties: { id: { type: 'string' }, verdict: { type: 'string', enum: ['confirmed', 'rejected', 'inconclusive'] }, reason: { type: 'string', description: 'One or two sentences. Refer to tests by id; do not retype numbers.' }, test_ids: { type: 'array', items: { type: 'string' } } }, required: ['id', 'verdict', 'reason', 'test_ids'], additionalProperties: false },
  },
  {
    name: 'submit_report',
    description: 'End the investigation with the ranked root causes. The evidence table is built by code from the test ids you cite, so cite tests rather than numbers.',
    input_schema: {
      type: 'object',
      properties: {
        summary: { type: 'string', description: 'Two or three sentences for the plant manager.' },
        root_causes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              rank: { type: 'integer' },
              hypothesis_id: { type: 'string' },
              title: { type: 'string' },
              variables: { type: 'array', items: { type: 'string', enum: ['operator', 'supplier_lot', 'changeover', 'process_var', 'shift', 'calendar_time', 'other'] }, description: 'Context variable(s) that carry the cause; two for an interaction.' },
              values: { type: 'array', items: { type: 'string' }, description: 'Exact operator name, lot id or process variable name.' },
              confidence_pct: { type: 'integer', description: '0-100. Observational data: say less than you feel.' },
              evidence_test_ids: { type: 'array', items: { type: 'string' } },
              counterfactual_test_id: { type: 'string' },
              batch_ids: { type: 'array', items: { type: 'string' }, description: 'The batches that carry this cause, exactly as returned by the tools.' },
              recommended_action: { type: 'string' },
              caveats: { type: 'string' },
            },
            required: ['rank', 'hypothesis_id', 'title', 'variables', 'values', 'confidence_pct', 'evidence_test_ids', 'batch_ids', 'recommended_action'],
            additionalProperties: false,
          },
        },
      },
      required: ['summary', 'root_causes'], additionalProperties: false,
    },
  },
] as const;

export type ToolName = (typeof TOOL_DEFS)[number]['name'];
