import { Investigation, ALPHA, type TraceEvent, type Report } from './agent.js';
import { applyFilter, describeFilter, type Dataset, type Filter, type CompareResult, type CorrelateResult, type CounterfactualResult, type NotesResult } from './tools.js';
import type { Case } from './cases.js';

/**
 * The deterministic detective: the investigator's own tools and code-side guards, driven by a fixed
 * falsification script instead of a model. No API key, no cost, same answer every time.
 *
 * It does what the Claude prompt asks Claude to do, as code:
 *   1. look: query the line, screen every context variable, screen operators inside changeover shifts
 *      (routines), read the shift log for lot ids (leads only, never evidence);
 *   2. test every lead with a two-sample test: Mann-Whitney p below alpha / (all levels screened), Bonferroni over
 *      the whole family because the leads were picked after seeing the data, AND Welch p below alpha, higher loss;
 *   3. falsify: the process variable is tested first, and once it is confirmed every other lead is re-tested on
 *      loss matched on it (each batch against the 7 reference batches nearest in that variable); a supplier lot
 *      must lose on every shift it fed; a routine must lose more on the operator's changeover shifts than on
 *      their other shifts; and survivors are tested pairwise for explaining-away (X is rejected when its excess
 *      vanishes once Y's batches are removed while Y's does not, or Y is the narrower explanation);
 *   4. size the survivors with the counterfactual tool and submit a report built by the same code as Claude's.
 * The whole line is investigated, both shifts, so the detective does not depend on the detector's case framing.
 */
type Kind = 'supplier_lot' | 'operator' | 'routine' | 'changeover' | 'process_var';
interface Cand {
  id: string; kind: Kind; statement: string; variable: string; vars: string[]; values: string[];
  a: Filter; b: Filter; ids: Set<string>;
  test?: string; p?: number; diff?: number; topIds?: string[];
  rejected?: string;
}

/** Smallest group the detective will call a pattern. */
export const MIN_N = 5;
const LOT_RE = /\b[A-Z]{2}-\d{4}\b/g;
const pct = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(q * (s.length - 1))]; };

export async function runDetective(ds: Dataset, kase: Case, opts: { onEvent?: (e: TraceEvent) => void } = {}): Promise<Report> {
  const inv = new Investigation(ds, kase, 'detective', opts.onEvent);
  const line = kase.line;
  const scope: Filter = { line };
  const lineRows = applyFilter(ds.rows, scope);
  const exec = async <T>(name: string, input: Record<string, unknown>) => JSON.parse((await inv.exec(name, input)).content) as T & { test_id: string };

  // ---- 1. look ----
  inv.turns = 1;
  await exec('query_batches', { filter: scope, limit: 10 });
  const screen = await exec<CorrelateResult>('correlate', { filter: scope });
  const coScreen = await exec<CorrelateResult>('correlate', { filter: { ...scope, changeover: true }, variables: ['operator'] });
  const notes = await exec<NotesResult>('read_operator_notes', { filter: scope, limit: 40 });

  // ---- candidates ----
  inv.turns = 2;
  const cands: Cand[] = [];
  const add = (c: Omit<Cand, 'id' | 'ids'>) => {
    if (cands.some((x) => x.kind === c.kind && x.values[0] === c.values[0])) return;
    const ids = new Set(applyFilter(ds.rows, c.a).map((r) => r.id));
    if (ids.size < MIN_N) return; // a pattern needs at least 5 batches; 3-4 lucky batches are how chance looks
    cands.push({ ...c, id: `H${cands.length + 1}`, ids });
  };
  const shiftOf = (op: string) => lineRows.find((r) => r.operator === op)?.shift;
  // Every level with higher loss in a screen is a lead; the significance bar is set below for the whole family screened.
  const routines = coScreen.categorical.filter((c) => c.variable === 'operator' && (c.diff_pp ?? 0) > 0).slice(0, 2);
  for (const c of routines) {
    const shift = shiftOf(c.level);
    add({ kind: 'routine', statement: `${c.level}'s changeover routine loses more than other ${shift} shifts on ${line}`, variable: 'interaction', vars: ['operator', 'changeover'], values: [c.level], a: { line, shift, operator: c.level, changeover: true }, b: { line, shift } });
  }
  const pvName = lineRows.find((r) => r.processVarName)?.processVarName ?? null;
  const num = pvName ? screen.numeric.find((n) => n.variable === pvName) : undefined;
  if (pvName && num && (num.spearman_rho ?? 0) > 0 && (num.p_spearman ?? 1) < ALPHA) {
    const cut = pct(lineRows.filter((r) => r.processVar !== null).map((r) => r.processVar!), 0.75);
    add({ kind: 'process_var', statement: `High ${pvName} (≥ ${cut}) drives the extra loss on ${line}`, variable: 'process_var', vars: ['process_var'], values: [pvName], a: { ...scope, process_var_min: cut }, b: { ...scope, process_var_max: cut - 1e-9 } });
  }
  for (const c of screen.categorical.filter((c) => (c.diff_pp ?? 0) > 0).slice(0, 6)) {
    if (c.variable === 'supplier_lot') add({ kind: 'supplier_lot', statement: `Supplier lot ${c.level} loses more than the other lots on ${line}`, variable: 'supplier_lot', vars: ['supplier_lot'], values: [c.level], a: { ...scope, supplier_lot: c.level }, b: scope });
    else if (c.variable === 'operator') { const shift = shiftOf(c.level); add({ kind: 'operator', statement: `${c.level} loses more than the other ${shift} operator on ${line}`, variable: 'operator', vars: ['operator'], values: [c.level], a: { line, shift, operator: c.level }, b: { line, shift } }); }
    else if (c.variable === 'changeover' && c.level === 'yes') add({ kind: 'changeover', statement: `Changeover shifts lose more on ${line}`, variable: 'changeover', vars: ['changeover'], values: ['yes'], a: { ...scope, changeover: true }, b: { ...scope, changeover: false } });
  }
  // Leads from the shift log: a lot id written in a note becomes a candidate (it still has to pass every test).
  const lots = new Set(lineRows.map((r) => r.supplierLot));
  const mentioned = [...new Set(notes.notes.flatMap((n) => n.note.match(LOT_RE) ?? []))].filter((l) => lots.has(l));
  for (const lot of mentioned) add({ kind: 'supplier_lot', statement: `Supplier lot ${lot} (named in the shift log) loses more on ${line}`, variable: 'supplier_lot', vars: ['supplier_lot'], values: [lot], a: { ...scope, supplier_lot: lot }, b: scope });

  if (!cands.length) {
    inv.turns = 3;
    return finish(inv, [], `No context variable stands out on ${line} after correction for the ${screen.levels_tested} levels screened. The extra loss here is not explained by operator, lot, changeover or ${pvName ?? 'the process variable'}: look for an equipment fault the plant does not record.`);
  }
  await inv.exec('propose_hypotheses', { hypotheses: cands.map(({ id, statement, variable }) => ({ id, statement, variable })) });

  // ---- 2. primary tests, Bonferroni over the script's own hypotheses ----
  inv.turns = 3;
  // Bonferroni over everything the screens looked at (the leads were picked AFTER seeing the data), not just the k leads.
  const family = Math.max(cands.length, screen.levels_tested + coScreen.levels_tested + 1);
  const alpha = ALPHA / family;
  // Rank-based (Mann-Whitney) so that a few huge outliers (the dairy valve leak) neither make nor break a verdict.
  const sig = (t: CompareResult, a = ALPHA) => t.n_a >= 3 && t.n_b >= 3 && t.p_mann_whitney !== null && t.p_mann_whitney < a && (t.diff_pp ?? 0) > 0;
  const live: Cand[] = [];
  const reject = (c: Cand, reason: string, tests: string[]) => { c.rejected = reason; inv.conclude({ id: c.id, verdict: 'rejected', reason, test_ids: tests }); };
  // The process variable is tested first. Once it is confirmed, every other lead is tested on loss MATCHED on it
  // (each batch against the reference batches nearest in that variable): a drift drags everything that runs at the same time with it, and a real second
  // cause must still show against batches at the same process-variable level.
  let strat: { k: number; name?: string } | undefined;
  let pvId = '';
  for (const c of [...cands].sort((x, y) => Number(y.kind === 'process_var') - Number(x.kind === 'process_var'))) {
    let t: CompareResult & { test_id: string };
    if (!strat || c.kind === 'process_var') {
      t = await exec<CompareResult>('compare_groups', { group_a: c.a, group_b: c.b, hypothesis_id: c.id });
      if (!(sig(t, alpha) && (t.p_welch ?? 1) < ALPHA)) {
        reject(c, `${t.test_id}: no loss increase that survives Mann-Whitney p < ${alpha.toFixed(4)} (Bonferroni over the ${family} levels screened) and Welch p < ${ALPHA}.`, [t.test_id]);
        continue;
      }
    } else {
      // One test on loss matched on the confirmed process variable (centred on the 7 nearest reference batches).
      t = await exec<CompareResult>('compare_groups', { group_a: c.a, group_b: c.b, match: strat, hypothesis_id: c.id });
      if (!(sig(t, alpha) && (t.p_welch ?? 1) < ALPHA)) {
        reject(c, `${t.test_id}: against batches at the same ${pvName} level (each batch matched to the 7 reference batches nearest in ${pvName}) no excess survives Mann-Whitney p < ${alpha.toFixed(4)} and Welch p < ${ALPHA}. Explained by ${pvId}.`, [t.test_id]);
        continue;
      }
    }
    Object.assign(c, { test: t.test_id, p: t.p_welch ?? 1, diff: t.diff_pp ?? 0, topIds: t.top_batches_a });
    if (c.kind === 'process_var') {
      pvId = c.id;
      strat = { k: 7, name: pvName ?? undefined };
    }
    // A supplier lot feeds both shifts: the excess has to show on each shift it ran, at a comparable size.
    if (c.kind === 'supplier_lot') {
      const shifts = [...new Set(applyFilter(ds.rows, c.a).map((r) => r.shift))];
      for (const s of shifts) {
        if (applyFilter(ds.rows, { ...c.a, shift: s }).length < 3) continue;
        const ts = await exec<CompareResult>('compare_groups', { group_a: { ...c.a, shift: s }, group_b: { ...c.b, shift: s }, match: strat, hypothesis_id: c.id });
        if (ts.n_b >= 3 && (ts.diff_pp ?? 0) < 0.5 * (c.diff ?? 0)) {
          reject(c, `${ts.test_id}: on the ${s} shift the lot loses only ${ts.diff_pp ?? 'n/a'} pp (overall ${c.diff} pp). A lot effect would show on every shift; this one rides on a shift-specific problem.`, [c.test!, ts.test_id]);
          break;
        }
      }
      if (c.rejected) continue;
    }
    // A changeover routine is an interaction: the same operator must lose more on changeover shifts than on their other shifts.
    if (c.kind === 'routine') {
      const ti = await exec<CompareResult>('compare_groups', { group_a: c.a, group_b: { ...c.a, changeover: false }, match: strat, hypothesis_id: c.id });
      if (!sig(ti)) {
        reject(c, `${ti.test_id}: ${c.values[0]} loses no more on changeover shifts than on their other shifts (${ti.diff_pp ?? 'n/a'} pp, Mann-Whitney p ${ti.p_mann_whitney ?? 'n/a'}). Not a routine.`, [c.test!, ti.test_id]);
        continue;
      }
    }
    live.push(c);
  }
  inv.turns = 4;

  // ---- 3b. explaining-away between the survivors ----
  const given = new Map<string, { t: CompareResult & { test_id: string }; small: boolean }>();
  const cond = async (x: Cand, y: Cand) => {
    const k = `${x.id}|${y.id}`;
    if (!given.has(k)) {
      const ex = [...y.ids];
      const t = await exec<CompareResult>('compare_groups', { group_a: { ...x.a, exclude_batch_ids: ex }, group_b: { ...x.b, exclude_batch_ids: ex }, hypothesis_id: x.id });
      given.set(k, { t, small: [...x.ids].filter((id) => !y.ids.has(id)).length < 3 });
    }
    return given.get(k)!;
  };
  const explainedBy = async (x: Cand, y: Cand) => {
    const xy = await cond(x, y), yx = await cond(y, x);
    return !sig(xy.t) && (sig(yx.t) || yx.small) ? { xy, yx } : null;
  };
  const verdicts = new Map<string, string>();
  const alive = live.filter((c) => !c.rejected);
  for (const x of alive) for (const y of alive) {
    if (x === y || verdicts.has(x.id)) continue;
    const e = await explainedBy(x, y);
    if (!e) continue;
    // Both explain each other (near-identical batch sets): keep the one with the stronger primary test.
    if (await explainedBy(y, x) && (x.p ?? 1) <= (y.p ?? 1)) continue;
    const reason = e.yx.small
      ? `${e.xy.t.test_id}: without ${y.id}'s batches the excess is gone (${e.xy.t.diff_pp ?? 'n/a'} pp, Mann-Whitney p ${e.xy.t.p_mann_whitney ?? 'n/a'}), and ${y.id} is the narrower explanation. Explained by ${y.id}.`
      : `${e.xy.t.test_id}: without ${y.id}'s batches the excess is gone (${e.xy.t.diff_pp ?? 'n/a'} pp, Mann-Whitney p ${e.xy.t.p_mann_whitney ?? 'n/a'}), while ${y.id} holds without ${x.id}'s (${e.yx.t.test_id}). Explained by ${y.id}.`;
    verdicts.set(x.id, reason);
    x.rejected = reason;
    inv.conclude({ id: x.id, verdict: 'rejected', reason, test_ids: [e.xy.t.test_id, x.test!] });
  }
  const confirmed = alive.filter((c) => !c.rejected);

  // ---- 4. verdicts, size, report ----
  inv.turns = 5;
  const sized: { c: Cand; cf: string; kg: number }[] = [];
  for (const c of confirmed) {
    inv.conclude({ id: c.id, verdict: 'confirmed', reason: `${c.test}: +${c.diff} pp, Mann-Whitney p below ${alpha.toFixed(4)} (Bonferroni) and Welch below ${ALPHA}; survived the falsification tests.`, test_ids: [c.test!] });
    const cf = await exec<CounterfactualResult>('counterfactual', { target: c.a, reference: c.b, hypothesis_id: c.id });
    sized.push({ c, cf: cf.test_id, kg: cf.kg_saved_per_month });
  }
  sized.sort((a, b) => b.kg - a.kg);
  const rej = cands.filter((c) => c.rejected).length;
  return finish(inv, sized.map(({ c, cf }, i) => ({
    rank: i + 1, hypothesis_id: c.id, title: c.statement, variables: c.vars, values: c.values, confidence_pct: 60,
    evidence_test_ids: [c.test!], counterfactual_test_id: cf, batch_ids: c.topIds ?? [], recommended_action: ACTION[c.kind](c.values[0], line),
  })), sized.length
    ? `Detective (deterministic, no model): ${cands.length} hypotheses on ${line}, ${sized.length} confirmed, ${rej} rejected by tests or falsification.`
    : `Detective (deterministic, no model): ${cands.length} hypotheses on ${line}, none survived testing and falsification. Not explained by the context data.`);
}

const ACTION: Record<Kind, (v: string, line: string) => string> = {
  supplier_lot: (v) => `Quarantine what is left of lot ${v}, check its moisture/spec certificate and raise a claim with the supplier.`,
  operator: (v) => `Watch one of ${v}'s shifts with the line lead; compare the steps with the other operator before blaming anyone.`,
  routine: (v) => `Walk through ${v}'s changeover with the checklist: weigh the flush and the first-offs, then retrain if the steps differ.`,
  changeover: (_v, line) => `Weigh every changeover flush on ${line} for two weeks to find which step loses the mass.`,
  process_var: (v, line) => `Check and recalibrate ${v} on ${line}; add an alarm at the setpoint limit.`,
};

function finish(inv: Investigation, root_causes: Record<string, unknown>[], summary: string): Report {
  inv.report = inv.buildReport({ summary, root_causes }, 'detective');
  inv.emit({ t: 'report', report: inv.report });
  return inv.report;
}

/** A case for a line the detector did not open one on: the duel sweeps every line. */
export function sweepCase(ds: Dataset, line: string): Case {
  const rows = applyFilter(ds.rows, { line });
  const dates = rows.map((r) => r.date).sort();
  const med = [...rows.map((r) => r.unaccountedPct)].sort((a, b) => a - b)[Math.floor(rows.length / 2)] ?? 0;
  return {
    id: `sweep-${line.split(' ')[1] ?? line}`, line, kind: 'cluster', title: `${line} · sweep (no case opened)`,
    signal: `No case was opened on ${line}; the detective sweeps it anyway (${rows.length} batches, ${describeFilter({ line })}).`,
    from: dates[0] ?? '', to: dates[dates.length - 1] ?? '', flaggedIds: [], flaggedKg: 0, lineMedianPct: Math.round(med * 100) / 100,
  };
}
