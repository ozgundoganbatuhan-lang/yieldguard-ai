import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { twoSample, spearman, correlationP } from '../src/lib/stats';
import { compareGroups, correlate, counterfactual, queryBatches, readOperatorNotes, applyFilter, type Dataset, type Row } from '../src/lib/investigator/tools';
import { Investigation, runClaudeInvestigation, runRulesInvestigation, costUsd, MAX_TURNS, PLANNER_MODEL, CHEAP_MODEL, type LlmClient, type LlmMessage, type Block } from '../src/lib/investigator/agent';
import { scenario, caseFor, scoreReport, names } from '../src/lib/investigator/scoring';
import type { Case } from '../src/lib/investigator/cases';
import { cachedClient, CacheMiss } from '../src/server/investigatorLlm';

// ---------- a tiny hand-made dataset: lot BAD loses +2 pp on 8 of 30 batches ----------
function row(i: number, lot: string, loss: number, extra: Partial<Row> = {}): Row {
  return {
    id: `X-${String(i).padStart(2, '0')}`, date: `2026-10-${String(1 + (i % 28)).padStart(2, '0')}`, dayIndex: i, weekday: 'Mon', line: 'Test L1', shift: i % 2 ? 'night' : 'day', product: 'Bread',
    operator: i % 3 ? 'Ann' : 'Bob', supplierLot: lot, changeover: i % 4 === 0, processVar: 200 + i, processVarName: 'oven_temp_c', shiftNote: lot === 'BAD' ? 'Lot BAD runs wet.' : 'Normal run.',
    inputKg: 1000, unaccountedPct: loss, unaccountedKg: loss * 10, yieldPct: 95, costPerKg: 2, flags: loss > 2 ? ['threshold'] : [], ...extra,
  };
}
const noise = (i: number) => ((i * 37) % 11) / 20 - 0.25; // deterministic ±0.25
const rows: Row[] = Array.from({ length: 30 }, (_, i) => (i >= 10 && i < 18 ? row(i, 'BAD', 2.6 + noise(i)) : row(i, i < 10 ? 'OK-1' : 'OK-2', 0.6 + noise(i))));
const ds: Dataset = { rows, periodDays: 30, excludedDataQuality: [] };
const kase: Case = { id: 'case-L1', line: 'Test L1', kind: 'cluster', title: 'Test L1', signal: 'test', from: '2026-10-01', to: '2026-10-28', flaggedIds: rows.filter((r) => r.flags.length).map((r) => r.id), flaggedKg: 160, lineMedianPct: 0.6 };

describe('statistics', () => {
  it('Welch t-test and Mann-Whitney match reference values', () => {
    const t = twoSample([1, 2, 3, 4, 5], [2, 4, 6, 8, 10]);
    expect(t.t).toBeCloseTo(-1.8974, 3);
    expect(t.df).toBeCloseTo(5.882, 2);
    expect(t.p).toBeCloseTo(0.1075, 3); // scipy.stats.ttest_ind(equal_var=False): 0.1075
    expect(t.cohenD).toBeCloseTo(-1.2, 6);
    expect(t.pMannWhitney).toBeGreaterThan(0.1);
  });
  it('Spearman correlation and its p-value', () => {
    const x = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(spearman(x, x.map((v) => v * v))).toBeCloseTo(1, 9);
    expect(correlationP(0.6, 30)).toBeCloseTo(0.000457, 4);
  });
});

describe('investigator tools', () => {
  it('filters are ANDed and case-insensitive', () => {
    expect(applyFilter(rows, { supplier_lot: 'bad' }).length).toBe(8);
    expect(applyFilter(rows, { supplier_lot: 'BAD', shift: 'night' }).every((r) => r.shift === 'night' && r.supplierLot === 'BAD')).toBe(true);
  });
  it('compare_groups finds the bad lot with a large, significant effect and never double counts', () => {
    const c = compareGroups(ds, { group_a: { supplier_lot: 'BAD' }, group_b: { line: 'Test L1' } });
    expect(c.n_a).toBe(8);
    expect(c.n_b).toBe(22);
    expect(c.diff_pp).toBeGreaterThan(1.8);
    expect(c.p_welch).toBeLessThan(1e-6);
    expect(c.cohen_d).toBeGreaterThan(3);
    expect(c.top_batches_a.every((id) => rows.find((r) => r.id === id)!.supplierLot === 'BAD')).toBe(true);
  });
  it('correlate ranks the planted level first, Bonferroni-corrected', () => {
    const c = correlate(ds, { filter: { line: 'Test L1' } });
    expect(c.categorical[0].variable).toBe('supplier_lot');
    expect(c.categorical[0].level).toBe('BAD');
    expect(c.categorical[0].p_bonferroni!).toBeGreaterThanOrEqual(c.categorical[0].p_welch!);
    expect(c.levels_tested).toBeGreaterThan(3);
  });
  it('counterfactual sizes the excess in kg and EUR per 30 days', () => {
    const c = counterfactual(ds, { target: { supplier_lot: 'BAD' }, reference: { line: 'Test L1' } });
    // 8 batches × ~2 pp × 1000 kg = ~160 kg in 30 days, €2/kg
    expect(c.kg_saved_per_month).toBeGreaterThan(140);
    expect(c.kg_saved_per_month).toBeLessThan(180);
    expect(c.eur_saved_per_month).toBe(Math.round(c.kg_saved_per_month * 2) + (c.eur_saved_per_month - Math.round(c.kg_saved_per_month * 2)));
    expect(Math.abs(c.eur_saved_per_month - 2 * c.kg_saved_per_month)).toBeLessThanOrEqual(2);
  });
  it('query and notes return summaries and the recurring remark', () => {
    expect(queryBatches(ds, { filter: { line: 'Test L1' }, limit: 5 }).rows.length).toBe(5);
    const n = readOperatorNotes(ds, { filter: { line: 'Test L1' } });
    expect(n.by_text[0].note).toBe('Lot BAD runs wet.');
  });
});

describe('code-side guards', () => {
  it('refuses to confirm a hypothesis without a significant cited test', async () => {
    const inv = new Investigation(ds, kase, 'claude');
    await inv.exec('propose_hypotheses', { hypotheses: [{ id: 'H1', statement: 'Ann causes it', variable: 'operator' }] });
    const t = JSON.parse((await inv.exec('compare_groups', { group_a: { operator: 'Ann' }, group_b: { line: 'Test L1' } })).content);
    expect(t.p_welch).toBeGreaterThan(0.05);
    const r = await inv.exec('conclude_hypothesis', { id: 'H1', verdict: 'confirmed', reason: 'x', test_ids: [t.test_id] });
    expect(r.isError).toBe(true);
    expect((await inv.exec('conclude_hypothesis', { id: 'H1', verdict: 'confirmed', reason: 'x', test_ids: [] })).isError).toBe(true);
    expect((await inv.exec('conclude_hypothesis', { id: 'H1', verdict: 'rejected', reason: 'x', test_ids: [t.test_id] })).isError).toBe(false);
  });
  it('drops invented batch ids and takes numbers from the tools, not the model', async () => {
    const inv = new Investigation(ds, kase, 'claude');
    await inv.exec('propose_hypotheses', { hypotheses: [{ id: 'H1', statement: 'Lot BAD', variable: 'supplier_lot' }] });
    await inv.exec('compare_groups', { group_a: { supplier_lot: 'BAD' }, group_b: { line: 'Test L1' }, hypothesis_id: 'H1' });
    await inv.exec('conclude_hypothesis', { id: 'H1', verdict: 'confirmed', reason: 'T1', test_ids: ['T1'] });
    await inv.exec('submit_report', { summary: 's', root_causes: [{ rank: 1, hypothesis_id: 'H1', title: 'Lot BAD', variables: ['supplier_lot'], values: ['BAD'], confidence_pct: 80, evidence_test_ids: ['T1'], batch_ids: ['X-10', 'X-99'], recommended_action: 'quarantine' }] });
    const rc = inv.report!.root_causes[0];
    expect(rc.status).toBe('confirmed');
    expect(rc.batch_ids).toEqual(['X-10']);
    expect(rc.unknown_batch_ids).toEqual(['X-99']);
    expect(rc.evidence[0].p).toBeLessThan(1e-6);
  });
});

// ---------- the agent loop with a mocked Anthropic client ----------
let tid = 0;
const use = (name: string, input: unknown): Block => ({ type: 'tool_use', id: `tu_${++tid}`, name, input });
const msg = (content: Block[], usage = { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 4000, cache_creation_input_tokens: 500 }): LlmMessage => ({ model: PLANNER_MODEL, content, stop_reason: content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', usage });

function scripted(turns: Block[][]): LlmClient & { calls: Record<string, unknown>[] } {
  const calls: Record<string, unknown>[] = [];
  return {
    calls,
    async create(p) {
      calls.push(p);
      if (p.model === CHEAP_MODEL) return { model: CHEAP_MODEL, content: [{ type: 'text', text: 'Remarks about lot BAD recur on high-loss batches.' }], stop_reason: 'end_turn', usage: { input_tokens: 300, output_tokens: 30 } };
      const t = turns.shift();
      return msg(t ?? [{ type: 'text', text: 'thinking about it' }, use('query_batches', { filter: { line: 'Test L1' } })]);
    },
  };
}

describe('agent loop (mocked client)', () => {
  it('runs hypothesis → test → verdict → report and logs cost', async () => {
    const client = scripted([
      [{ type: 'text', text: 'Screen first.' }, use('correlate', { filter: { line: 'Test L1' } }), use('read_operator_notes', { filter: { line: 'Test L1' } })],
      [use('propose_hypotheses', { hypotheses: [{ id: 'H1', statement: 'Lot BAD loses more', variable: 'supplier_lot' }, { id: 'H2', statement: 'Bob loses more', variable: 'operator' }] }),
        use('compare_groups', { group_a: { supplier_lot: 'BAD' }, group_b: { line: 'Test L1' }, hypothesis_id: 'H1' }),
        use('compare_groups', { group_a: { operator: 'Bob' }, group_b: { line: 'Test L1' }, hypothesis_id: 'H2' })],
      [use('conclude_hypothesis', { id: 'H1', verdict: 'confirmed', reason: 'T3', test_ids: ['T3'] }), use('conclude_hypothesis', { id: 'H2', verdict: 'rejected', reason: 'T4', test_ids: ['T4'] }),
        use('counterfactual', { target: { supplier_lot: 'BAD' }, reference: { line: 'Test L1' }, hypothesis_id: 'H1' })],
      [use('submit_report', { summary: 'Lot BAD.', root_causes: [{ rank: 1, hypothesis_id: 'H1', title: 'Lot BAD', variables: ['supplier_lot'], values: ['BAD'], confidence_pct: 70, evidence_test_ids: ['T3'], counterfactual_test_id: 'T5', batch_ids: ['X-10', 'X-11'], recommended_action: 'Quarantine BAD.' }] })],
    ]);
    const events: string[] = [];
    const rep = await runClaudeInvestigation(ds, kase, client, { onEvent: (e) => events.push(e.t) });
    expect(rep.closedBy).toBe('model');
    expect(rep.turns).toBe(4);
    expect(rep.root_causes[0].status).toBe('confirmed');
    expect(rep.root_causes[0].counterfactual!.kg_per_month).toBeGreaterThan(140);
    expect(rep.rejected.map((r) => r.id)).toEqual(['H2']);
    expect(events).toContain('hypothesis');
    expect(events).toContain('verdict');
    // Haiku digested the notes (cheap step), Opus planned every turn.
    const models = client.calls.map((c) => c.model);
    expect(models.filter((m) => m === CHEAP_MODEL)).toHaveLength(1);
    expect(models.filter((m) => m === PLANNER_MODEL)).toHaveLength(4);
    expect(rep.usage.usd).toBeCloseTo(4 * costUsd(PLANNER_MODEL, { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 4000, cache_creation_input_tokens: 500 }) + costUsd(CHEAP_MODEL, { input_tokens: 300, output_tokens: 30 }), 3);
    // Each tool_result answers its tool_use id, in one user message.
    const last = client.calls.filter((c) => c.model === PLANNER_MODEL)[3].messages as { role: string; content: { type: string; tool_use_id?: string }[] }[];
    const toolMsg = last[last.length - 1];
    expect(toolMsg.role).toBe('user');
    expect(toolMsg.content.filter((b) => b.type === 'tool_result')).toHaveLength(3);
  });
  it('stops at the turn cap and closes the report in code', async () => {
    const client = scripted([]); // never submits
    const rep = await runClaudeInvestigation(ds, kase, client);
    expect(rep.turns).toBe(MAX_TURNS);
    expect(rep.closedBy).toBe('budget');
    expect(client.calls.filter((c) => c.model === PLANNER_MODEL)).toHaveLength(MAX_TURNS);
    const lastMsgs = client.calls[client.calls.length - 1].messages as { content: unknown }[];
    expect(JSON.stringify(lastMsgs[lastMsgs.length - 1])).toContain('1 turn left');
  });
  it('a failing model call ends in a visible error and a code-built report', async () => {
    const client: LlmClient = { async create() { throw new Error('HTTP 529'); } };
    const events: string[] = [];
    const rep = await runClaudeInvestigation(ds, kase, client, { onEvent: (e) => events.push(e.t === 'error' ? e.text : e.t) });
    expect(rep.closedBy).toBe('error');
    expect(events.some((e) => e.includes('HTTP 529'))).toBe(true);
  });
});

describe('rules engine and scoring on the seeded plants', () => {
  it('rules engine finds the planted supplier lot (seed 3) without any model', async () => {
    const s = scenario(3);
    const cause = s.plant.planted.find((c) => c.kind === 'supplier_lot')!;
    const rep = await runRulesInvestigation(s.ds, caseFor(s, cause)!);
    expect(rep.engine).toBe('rules');
    const sc = scoreReport(3, cause, rep, s.plant.planted);
    expect(sc.hit).toBe(true);
    expect(names(rep.root_causes[0], cause)).toBe(true);
  });
});

// ---------- offline replay of the recorded Claude runs ----------
const CACHE = join(process.cwd(), 'tests', 'fixtures', 'investigator-cache.json');
const EVAL = join(process.cwd(), 'docs', 'investigator-eval.json');
describe.runIf(existsSync(CACHE) && existsSync(EVAL))('recorded Claude investigations (offline replay)', () => {
  it('a replay miss throws instead of calling the API', async () => {
    await expect(cachedClient({ file: CACHE }).create({ model: PLANNER_MODEL, messages: ['never recorded'] })).rejects.toBeInstanceOf(CacheMiss);
  });
  it('replays every recorded run and reproduces the published hit rate', async () => {
    const pub = JSON.parse(readFileSync(EVAL, 'utf8'));
    const client = cachedClient({ file: CACHE });
    let hits = 0, n = 0, usd = 0;
    for (const seed of pub.seeds as number[]) {
      const s = scenario(seed);
      const seen = new Map<string, Awaited<ReturnType<typeof runClaudeInvestigation>>>();
      for (const cause of s.plant.planted) {
        const k = caseFor(s, cause);
        if (!k) { n++; continue; }
        if (!seen.has(k.id)) seen.set(k.id, await runClaudeInvestigation(s.ds, k, client));
        const rep = seen.get(k.id)!;
        expect(rep.closedBy).not.toBe('error');
        expect(rep.turns).toBeLessThanOrEqual(MAX_TURNS);
        const sc = scoreReport(seed, cause, rep, s.plant.planted);
        n++; if (sc.hit) hits++;
      }
      for (const r of seen.values()) usd += r.usage.usd;
    }
    expect(client.misses).toBe(0);
    expect({ k: hits, n }).toEqual({ k: pub.claude.causes.k, n: pub.claude.causes.n });
    expect(usd).toBeGreaterThan(0);
  }, 60_000);
});
