import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateCasePlant, hiddenCause, type SabotageSpec } from '../src/lib/rootCauses';
import { canonical, normaliseSpec, randomSabotage, sabotagedPlant, seal, sha256Hex, verifySeal } from '../src/lib/investigator/saboteur';
import { duel, duelBoard, investigateBlind, scoreDuel } from '../src/lib/investigator/duel';
import { runDetective } from '../src/lib/investigator/detective';
import { DUEL_HELDOUT_SEEDS, summariseDuels } from '../src/lib/investigator/duelEval';
import { scenario, caseFor, scoreReport } from '../src/lib/investigator/scoring';
import { PLANNER_MODEL, type Block, type LlmClient, type LlmMessage } from '../src/lib/investigator/agent';
import { duelStream } from '../src/server/duelHandler';

const EVAL = JSON.parse(readFileSync(join(process.cwd(), 'docs', 'duel-eval.json'), 'utf8'));

describe('saboteur: planting a sealed cause', () => {
  it('plants the order and touches only the batches it names', () => {
    const spec: SabotageSpec = { kind: 'supplier_lot', line: 'Bakery L1', magnitudePp: 2, clue: 0 };
    const plant = sabotagedPlant(4242, spec);
    const base = generateCasePlant(4242, 'none');
    const c = hiddenCause(plant)!;
    expect(c.kind).toBe('supplier_lot');
    expect(c.value).toMatch(/^FL-\d{4}$/);
    expect(c.batchIds.length).toBeGreaterThanOrEqual(6);
    const hit = new Set(c.batchIds);
    for (const [i, b] of plant.batches.entries()) {
      const o = base.batches[i];
      expect(b.id).toBe(o.id);
      expect(b.inputKg).toBe(o.inputKg);
      if (hit.has(b.id)) expect(b.outputKg).toBeLessThan(o.outputKg);
      else expect(b.outputKg).toBe(o.outputKg);
    }
  });
  it('rejects orders the plant cannot carry, with a reason', () => {
    expect(normaliseSpec({ kind: 'process_drift', line: 'Salad L2', magnitudePp: 1, clue: 1 })).toMatch(/not possible/);
    expect(normaliseSpec({ kind: 'operator_changeover', line: 'Dairy L3', shift: 'day', target: 'Cem O.', magnitudePp: 1, clue: 1 })).toMatch(/does not work/);
    expect(normaliseSpec({ kind: 'supplier_lot', line: 'Dairy L3', magnitudePp: 9, clue: 1 })).toMatch(/between/);
    expect(normaliseSpec({ kind: 'bogus' as never, line: 'Dairy L3', magnitudePp: 1, clue: 1 })).toMatch(/kind/);
  });
  it('the seeded saboteur is deterministic and always draws a valid order', () => {
    expect(randomSabotage(77)).toEqual(randomSabotage(77));
    for (let s = 1; s <= 60; s++) {
      const sp = randomSabotage(s);
      expect(typeof normaliseSpec(sp)).toBe('object');
      expect(() => sabotagedPlant(s, sp)).not.toThrow();
    }
  });
  it('clue level 0 leaves no hint in the shift log, level 3 leaves many', () => {
    const lot = (clue: 0 | 3) => sabotagedPlant(99, { kind: 'supplier_lot', line: 'Dairy L3', magnitudePp: 1.5, clue });
    const hints = (p: ReturnType<typeof lot>) => p.batches.filter((b) => /lot MK-|moisture|behaves differently/i.test(b.ctx?.shiftNote ?? '')).length;
    expect(hints(lot(0))).toBe(0);
    expect(hints(lot(3))).toBeGreaterThanOrEqual(3);
  });
});

describe('the seal (SHA-256 hash commitment)', () => {
  const spec: SabotageSpec = { kind: 'operator_changeover', line: 'Dairy L3', shift: 'night', target: 'Cem O.', magnitudePp: 1.5, clue: 2 };
  it('canonical JSON ignores key order', () => {
    expect(canonical({ b: 1, a: { d: 2, c: [3, { f: 1, e: 0 }] } })).toBe('{"a":{"c":[3,{"e":0,"f":1}],"d":2},"b":1}');
  });
  it('commitment = SHA-256 of the revealed payload, checkable with any tool', async () => {
    const s = await seal(123, spec, 'ab'.repeat(16));
    expect(s.commitment).toBe(createHash('sha256').update(s.payload).digest('hex'));
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    const v = await verifySeal(s.commitment, s.payload);
    expect(v).toEqual({ ok: true, seed: 123, spec });
  });
  it('a changed order or seed breaks the seal; a fresh nonce changes the commitment', async () => {
    const s = await seal(123, spec);
    expect((await verifySeal(s.commitment, s.payload.replace('"magnitudePp":1.5', '"magnitudePp":2.5'))).ok).toBe(false);
    expect((await verifySeal(s.commitment, s.payload.replace('"seed":123', '"seed":124'))).ok).toBe(false);
    expect(s.nonce).toMatch(/^[0-9a-f]{32}$/);
    expect((await seal(123, spec)).commitment).not.toBe(s.commitment);
  });
});

describe('the blind detective', () => {
  it('never receives the order or the labels', () => {
    const plant = sabotagedPlant(31337, { kind: 'supplier_lot', line: 'Dairy L3', magnitudePp: 2, clue: 0 });
    const text = JSON.stringify(duelBoard(plant));
    expect(text).not.toMatch(/sabotage|truth|"planted"|anomaly/);
  });
  it('catches a clear sabotage of every kind, with no false alarm', async () => {
    const orders: SabotageSpec[] = [
      { kind: 'supplier_lot', line: 'Dairy L3', magnitudePp: 2.5, clue: 0 },
      { kind: 'operator_changeover', line: 'Bakery L1', shift: 'day', target: 'Marco R.', magnitudePp: 2.5, clue: 0 },
      { kind: 'process_drift', line: 'Dairy L3', magnitudePp: 2, startDay: 14, clue: 0 },
      { kind: 'supplier_lot', line: 'Salad L2', magnitudePp: 2.5, clue: 0 }, // hides under the night blade drift
    ];
    for (const [i, sp] of orders.entries()) {
      const { score } = await duel(5100 + i, sp);
      expect(score.found, JSON.stringify(sp)).toBe(true);
      expect(score.falseAlarms).toHaveLength(0);
      expect(score.backgroundFound).toBe(true);
      expect(score.usd).toBe(0);
    }
  });
  it('is deterministic: the same duel gives the same answer', async () => {
    const sp = randomSabotage(9010);
    const a = await duel(9010, sp), b = await duel(9010, sp);
    expect(JSON.stringify(a.reports)).toBe(JSON.stringify(b.reports));
  });
  it('rejects a supplier lot that only rides on the night-shift blade drift (falsification)', async () => {
    // On a plant with no sabotage on Salad L2, no Salad lot may be confirmed.
    const { reports, board } = await duel(9002, { kind: 'supplier_lot', line: 'Bakery L1', magnitudePp: 2, clue: 0 });
    const salad = reports[board.lines.indexOf('Salad L2')];
    expect(salad.root_causes.filter((c) => c.status === 'confirmed').map((c) => c.variables)).toEqual([['process_var']]);
    expect(salad.rejected.length).toBeGreaterThan(0);
  });
});

describe('benchmark numbers quoted in README, SUBMISSION and the UI', () => {
  it('first 40 held-out duels replay exactly as recorded in docs/duel-eval.json', async () => {
    for (const t of EVAL.heldoutTrials.slice(0, 40)) {
      const { score } = await duel(t.seed, randomSabotage(t.seed));
      expect({ seed: t.seed, found: score.found, fa: score.falseAlarms.length }).toEqual({ seed: t.seed, found: t.found, fa: t.falseAlarms });
    }
  });
  it('the summary matches the recorded trials and the held-out seed list', () => {
    expect(EVAL.heldoutTrials.map((t: { seed: number }) => t.seed)).toEqual(DUEL_HELDOUT_SEEDS);
    expect(summariseDuels(EVAL.heldoutTrials)).toEqual(EVAL.heldout);
    expect(EVAL.heldout.overall).toMatchObject({ n: 200, found: 171, falseAlarms: 2 });
  });
  it('on the 10 investigator plants the detective finds 20/20 with 0 false causes', async () => {
    let hit = 0, extra = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const s = scenario(seed);
      const seen = new Set<string>();
      for (const c of s.plant.planted) {
        const k = caseFor(s, c)!;
        const r = await runDetective(s.ds, k);
        const sc = scoreReport(seed, c, r, s.plant.planted);
        hit += Number(sc.hit);
        if (!seen.has(k.id)) { seen.add(k.id); extra += sc.extraConfirmed; }
      }
    }
    expect({ hit, extra }).toEqual({ hit: EVAL.evalPlants.causes.k, extra: EVAL.evalPlants.extraConfirmed });
    expect(hit).toBe(20);
  });
});

// ---------- the Claude path, behind the key flag, with a mocked client (no network, no spend) ----------
let tid = 0;
const use = (name: string, input: unknown): Block => ({ type: 'tool_use', id: `tu_${++tid}`, name, input });
const msg = (content: Block[]): LlmMessage => ({ model: PLANNER_MODEL, content, stop_reason: 'tool_use', usage: { input_tokens: 1000, output_tokens: 100 } });

/** A fake Claude that accuses lot `lot` on `line` and reports nothing elsewhere. Records every request. */
function fakeClaude(line: string, lot: string): LlmClient & { calls: Record<string, unknown>[] } {
  const calls: Record<string, unknown>[] = [];
  return {
    calls,
    async create(p) {
      calls.push(p);
      const ms = p.messages as { role: string; content: unknown }[];
      const brief = String(ms[0].content);
      const mine = brief.includes(`"line":"${line}"`);
      if (ms.length === 1) return msg(mine
        ? [use('propose_hypotheses', { hypotheses: [{ id: 'H1', statement: `Lot ${lot}`, variable: 'supplier_lot' }] }), use('compare_groups', { group_a: { line, supplier_lot: lot }, group_b: { line }, hypothesis_id: 'H1' })]
        : [use('submit_report', { summary: 'Nothing provable.', root_causes: [] })]);
      return msg([use('conclude_hypothesis', { id: 'H1', verdict: 'confirmed', reason: 'T1', test_ids: ['T1'] }),
        use('submit_report', { summary: `Lot ${lot}.`, root_causes: [{ rank: 1, hypothesis_id: 'H1', title: `Lot ${lot}`, variables: ['supplier_lot'], values: [lot], confidence_pct: 70, evidence_test_ids: ['T1'], batch_ids: [], recommended_action: 'Quarantine.' }] })]);
    },
  };
}

describe('Claude detective (mocked client)', () => {
  const spec: SabotageSpec = { kind: 'supplier_lot', line: 'Dairy L3', magnitudePp: 2.5, clue: 0 };
  it('investigates every line blind and is scored by the same referee', async () => {
    const plant = sabotagedPlant(5200, spec);
    const lot = hiddenCause(plant)!.value;
    const board = duelBoard(plant);
    const client = fakeClaude('Dairy L3', lot);
    const reports = await investigateBlind(board, { engine: 'claude', client });
    expect(reports.map((r) => r.engine)).toEqual(['claude', 'claude', 'claude']);
    const score = scoreDuel(plant, board, reports);
    expect(score.found).toBe(true);
    expect(score.usd).toBeGreaterThan(0);
    // The model never saw the order: no request mentions the sabotage or the labels.
    expect(JSON.stringify(client.calls)).not.toMatch(/sabotage|truth|anomaly/);
  });
  it('refuses to run the Claude engine without a client', async () => {
    await expect(investigateBlind(duelBoard(sabotagedPlant(5201, spec)), { engine: 'claude' })).rejects.toThrow(/client/);
  });
});

describe('POST /api/duel handler', () => {
  const spec: SabotageSpec = { kind: 'supplier_lot', line: 'Dairy L3', magnitudePp: 2.5, clue: 0 };
  it('without a key: the deterministic detective runs and the first event says why', async () => {
    const s = await seal(5300, spec);
    const out: { t: string; engine?: string; reason?: string }[] = [];
    expect(await duelStream(JSON.stringify({ commitment: s.commitment, payload: s.payload }), undefined, (e) => out.push(e as never))).toBe(200);
    expect(out[0]).toMatchObject({ t: 'engine', engine: 'detective', reason: 'No ANTHROPIC_API_KEY configured' });
    expect(out.filter((e) => e.t === 'report')).toHaveLength(3);
    expect(out.filter((e) => e.t === 'line')).toHaveLength(3);
  });
  it('refuses a broken seal or a malformed body', async () => {
    const s = await seal(5300, spec);
    expect(await duelStream(JSON.stringify({ commitment: s.commitment, payload: s.payload.replace('2.5', '0.5') }), undefined, () => {})).toBe(400);
    expect(await duelStream('not json', undefined, () => {})).toBe(400);
    expect(await duelStream(JSON.stringify({ commitment: 'x' }), undefined, () => {})).toBe(400);
  });
  it('with a key: Claude runs (mocked client here, never the network)', async () => {
    const s = await seal(5301, spec);
    const lot = hiddenCause(sabotagedPlant(5301, spec))!.value;
    const out: { t: string; engine?: string }[] = [];
    const client = fakeClaude('Dairy L3', lot);
    expect(await duelStream(JSON.stringify({ commitment: s.commitment, payload: s.payload }), 'sk-test-not-a-real-key', (e) => out.push(e as never), client)).toBe(200);
    expect(out[0]).toMatchObject({ t: 'engine', engine: 'claude' });
    expect(client.calls.length).toBeGreaterThanOrEqual(4);
  });
});
