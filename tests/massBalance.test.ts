import { describe, it, expect } from 'vitest';
import { massBalance, analyze } from '../src/lib/analyze';
import type { Batch } from '../src/lib/types';

const base: Batch = { id: 'B1', date: '2026-01-05', line: 'L', shift: 'day', product: 'p', inputKg: 1000, outputKg: 900, processLossPct: 5, costPerKg: 2, waste: [{ kg: 30, note: 'trim loss' }] };

describe('massBalance', () => {
  it('closes the balance: input = output + process loss + recorded + unaccounted', () => {
    const m = massBalance(base);
    expect(m.processLossKg).toBeCloseTo(50);
    expect(m.recordedKg).toBe(30);
    expect(m.unaccountedKg).toBeCloseTo(20);
    expect(m.unaccountedPct).toBeCloseTo(2);
    expect(m.processLossKg + m.recordedKg + m.unaccountedKg + base.outputKg).toBeCloseTo(base.inputKg);
  });

  it('reports negative unaccounted loss when output exceeds input', () => {
    expect(massBalance({ ...base, outputKg: 1100 }).unaccountedKg).toBeLessThan(0);
  });
});

describe('analyze on hand-made data', () => {
  const mk = (i: number, out: number, shift: 'day' | 'night' = 'day'): Batch => ({ ...base, id: `B${i}`, date: `2026-01-${String(1 + i).padStart(2, '0')}`, shift, outputKg: out });

  it('flags a single large spike and nothing else', () => {
    const bs = Array.from({ length: 20 }, (_, i) => mk(i, 910 + (i % 3)));
    bs[10] = mk(10, 850);
    const a = analyze(bs);
    const flagged = a.results.filter((r) => r.flagged).map((r) => r.batch.id);
    expect(flagged).toEqual(['B10']);
    expect(a.results.find((r) => r.batch.id === 'B10')!.flags).toContain('spike');
  });

  it('flags output > input as a data-quality problem, not a loss', () => {
    const bs = Array.from({ length: 10 }, (_, i) => mk(i, 910));
    bs[4] = mk(4, 1100);
    const r = analyze(bs).results.find((x) => x.batch.id === 'B4')!;
    expect(r.flags).toEqual(['data_quality']);
    expect(r.costEur).toBe(0);
  });

  it('detects a slow drift with CUSUM before it crosses the tolerance', () => {
    // unaccounted goes 1.0%, 1.0% … then +0.25 pp per batch
    const bs = Array.from({ length: 28 }, (_, i) => {
      const unacc = 1 + (i % 2 ? 0.1 : -0.1) + (i >= 14 ? (i - 13) * 0.25 : 0);
      return mk(i, 1000 - 50 - 30 - unacc * 10);
    });
    const a = analyze(bs, { tolerancePct: 10, zThreshold: 50, cusumK: 0.5, cusumH: 5, reviewBelow: 0.6 });
    const drift = a.results.filter((r) => r.flags.includes('drift'));
    expect(drift.length).toBeGreaterThan(5);
    expect(Math.min(...drift.map((r) => +r.batch.id.slice(1)))).toBeGreaterThanOrEqual(14);
    expect(a.recommendations.some((r) => r.id.startsWith('drift-'))).toBe(true);
  });

  it('is scale-free: a tolerance slider change only adds or removes threshold flags', () => {
    const bs = Array.from({ length: 20 }, (_, i) => mk(i, 905 + (i % 4)));
    const strict = analyze(bs, { tolerancePct: 0.5, zThreshold: 3.5, cusumK: 0.5, cusumH: 5, reviewBelow: 0.6 });
    const loose = analyze(bs, { tolerancePct: 5, zThreshold: 3.5, cusumK: 0.5, cusumH: 5, reviewBelow: 0.6 });
    expect(strict.totals.flagged).toBeGreaterThan(loose.totals.flagged);
  });

  describe('cause and recommendation texts are tied to the evidence', () => {
    const spikeSet = (extra: Partial<Batch>) => {
      const bs = Array.from({ length: 20 }, (_, i) => ({ ...mk(i, 910 + (i % 3)), line: 'Filler 2', ...extra }));
      bs[10] = { ...bs[10], outputKg: 850, shift: 'night' };
      return analyze(bs);
    };

    it('a spike names the signal, the line and shift, and the numbers', () => {
      const a = spikeSet({});
      const r = a.results.find((x) => x.batch.id === 'B10')!;
      expect(r.probableCause).toMatch(/^Spike signal on Filler 2, night shift: 7\.0% unaccounted vs 0\.\d% line median \(z = [\d.]+, limit 3\.5\)/);
      expect(r.probableCause).toContain('over the 2.5% tolerance');
      const rec = a.recommendations.find((x) => x.id === 'spike-Filler 2')!;
      expect(rec.detail).toContain('Signals: 1 spike (z > 3.5), 1 over the 2.5% tolerance; 0 day-shift and 1 night-shift batch.');
      expect(rec.evidence).toEqual(['B10']);
    });

    it('leak wording comes from the product_type column, never from the product name', () => {
      const named = spikeSet({ product: 'Yogurt milk juice' }).results.find((x) => x.batch.id === 'B10')!;
      expect(named.probableCause).not.toMatch(/leak|liquid/i);
      const liquid = spikeSet({ product: 'SKU 4471', productType: 'liquid' });
      expect(liquid.results.find((x) => x.batch.id === 'B10')!.probableCause).toContain('Liquid product: consistent with a leak');
      expect(liquid.recommendations.find((x) => x.id === 'spike-Filler 2')!.detail).toContain('check for a leak first');
      const solid = spikeSet({ product: 'Milk bread', productType: 'solid' });
      expect(solid.results.find((x) => x.batch.id === 'B10')!.probableCause).toContain('Solid product');
      expect(solid.recommendations.find((x) => x.id === 'spike-Filler 2')!.detail).not.toMatch(/leak/);
    });

    it('a drift names the run: line, shift, batch count, start date and peak CUSUM', () => {
      const bs = Array.from({ length: 28 }, (_, i) => {
        const unacc = 1 + (i % 2 ? 0.1 : -0.1) + (i >= 14 ? (i - 13) * 0.25 : 0);
        return mk(i, 1000 - 50 - 30 - unacc * 10);
      });
      const a = analyze(bs, { tolerancePct: 10, zThreshold: 50, cusumK: 0.5, cusumH: 5, reviewBelow: 0.6 });
      const run = a.results.filter((r) => r.flags.includes('drift'));
      const last = run[run.length - 1];
      expect(last.driftRun).toEqual({ start: run[0].batch.date, batches: run.length, peakCusum: Math.max(...run.map((r) => r.cusum)) });
      expect(last.probableCause).toContain(`Drift signal on L, day shift: ${run.length} consecutive elevated batches since ${run[0].batch.date}, CUSUM peaks at ${last.driftRun!.peakCusum.toFixed(1)} (limit 5)`);
      expect(a.recommendations.find((r) => r.id === 'drift-L-day')!.detail).toContain(`Drift signal (CUSUM): ${run.length} batches flagged on L, day shift, since ${run[0].batch.date}; 0 of them are over the 10% tolerance.`);
    });

    it('a data-quality flag names the line, the shift and the kilograms', () => {
      const bs = Array.from({ length: 10 }, (_, i) => mk(i, 910));
      bs[4] = mk(4, 1100);
      const a = analyze(bs);
      expect(a.results.find((x) => x.batch.id === 'B4')!.probableCause).toMatch(/^Data-quality signal on L, day shift: output 1100 kg .* exceed input 1000 kg by 180 kg/);
      expect(a.recommendations.find((r) => r.id === 'dq')!.detail).toContain('Data-quality signal on L (day)');
    });
  });
});
