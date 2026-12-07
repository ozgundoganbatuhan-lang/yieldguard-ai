import { describe, it, expect } from 'vitest';
import { generateDemoBatches } from '../src/lib/synthetic';
import { runLive, scoreLive, driftLead, DEFAULT_LIVE } from '../src/lib/live';
import type { Batch } from '../src/lib/types';
import { LIVE_SWEEP } from '../src/lib/evalResults';

const mk = (i: number, pct: number, line = 'X', shift: 'day' | 'night' = 'day'): Batch => ({
  id: `B${String(i).padStart(3, '0')}`, date: `2026-01-${String(1 + Math.floor(i / 2)).padStart(2, '0')}`, line, shift,
  product: 'p', inputKg: 1000, outputKg: 1000 - 10 * pct, processLossPct: 0, waste: [], costPerKg: 1,
});

describe('live mode (no look-ahead)', () => {
  it('judges every batch only on batches that closed before it', () => {
    const b = generateDemoBatches();
    const full = runLive(b);
    const cut = runLive(b.slice().sort((x, y) => (x.date + x.shift).localeCompare(y.date + y.shift)).slice(0, 100));
    // Adding future batches never changes the verdict on a batch that is already closed.
    for (const s of cut.steps) {
      const t = full.steps[s.index];
      expect(t.batch.id).toBe(s.batch.id);
      expect(t.kinds).toEqual(s.kinds);
      expect(t.z).toBe(s.z);
    }
  });

  it('needs a warm-up before any z-score, but tolerance and impossibility work from batch 1', () => {
    const r = runLive([mk(0, 3), mk(1, -5), mk(2, 0.5)]);
    expect(r.steps.map((s) => s.z)).toEqual([null, null, null]);
    expect(r.steps.map((s) => s.kinds)).toEqual([['threshold'], ['data_quality'], []]);
  });

  it('raises a spike under the tolerance and keeps alarmed batches out of the baseline', () => {
    const quiet = Array.from({ length: 12 }, (_, i) => mk(i, 0.5 + (i % 3) * 0.05));
    const r = runLive([...quiet, mk(12, 2.0), mk(13, 2.0), mk(14, 0.55)]);
    expect(r.steps[12].kinds).toEqual(['spike']);
    expect(r.steps[12].message).toMatch(/under the 2.5% tolerance/);
    expect(r.steps[13].kinds).toEqual(['spike']);      // the first spike did not raise the baseline
    expect(r.steps[14].alarm).toBe(false);
  });

  it('raises a drift on the 3rd elevated batch of a shift, not before', () => {
    const quiet = Array.from({ length: 12 }, (_, i) => mk(i, 0.5 + (i % 3) * 0.05));
    const rising = [0.9, 1.0, 1.1, 1.2].map((p, k) => mk(12 + k, p));
    const r = runLive([...quiet, ...rising]);
    const kinds = r.steps.slice(12).map((s) => s.kinds.join('+'));
    expect(kinds.slice(0, 2)).toEqual(['', '']);
    expect(kinds.slice(2)).toContain('drift');
    expect(r.steps.find((s) => s.kinds.includes('drift'))!.message).toMatch(/elevated batches in a row/);
  });

  it('demo plant: the numbers quoted in the README and the app', () => {
    const r = runLive(generateDemoBatches());
    const s = scoreLive(r);
    expect([s.tp, s.fp, s.fn]).toEqual([21, 2, 1]);
    expect(s.f1).toBeCloseTo(0.933, 3);
    expect(driftLead(r, 'Salad L2', 'night')).toEqual({ firstAlarm: 'L2-261028-N', firstOver: 'L2-261105-N', leadBatches: 7 });
    const firstLabelled = r.steps.find((x) => x.kinds.includes('drift') && x.batch.truth?.anomaly)!;
    expect(firstLabelled.batch.id).toBe('L2-261030-N');
    expect(DEFAULT_LIVE.window).toBe(30);
  });

  it('100 seeded plants: the mean F1 and false-alarm rate shown in the model card', () => {
    const runs = Array.from({ length: LIVE_SWEEP.seeds }, (_, i) => scoreLive(runLive(generateDemoBatches(1000 + i))));
    const mean = runs.reduce((s, r) => s + r.f1, 0) / runs.length;
    expect(+mean.toFixed(3)).toBe(LIVE_SWEEP.mean);
    expect(+Math.min(...runs.map((r) => r.f1)).toFixed(3)).toBe(LIVE_SWEEP.min);
    expect(+(runs.reduce((s, r) => s + r.fp, 0) / runs.length).toFixed(2)).toBe(LIVE_SWEEP.falseAlarmsPerPlant);
  });
});
