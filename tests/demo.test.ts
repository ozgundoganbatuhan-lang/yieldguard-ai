import { describe, it, expect } from 'vitest';
import { generateDemoBatches } from '../src/lib/synthetic';
import { analyze, DEFAULT_SETTINGS } from '../src/lib/analyze';
import { defaultModel } from '../src/lib/classifier';
import { SEED_SWEEP } from '../src/lib/evalResults';

describe('synthetic demo plant', () => {
  it('is deterministic for a given seed', () => {
    expect(generateDemoBatches(7)).toEqual(generateDemoBatches(7));
  });

  it('finds the injected problems with high precision', () => {
    const a = analyze(generateDemoBatches());
    expect(a.detector!.recall).toBeGreaterThanOrEqual(0.9);
    expect(a.detector!.precision).toBeGreaterThanOrEqual(0.85);
    const ids = a.recommendations.map((r) => r.id);
    expect(ids).toContain('drift-Salad L2-night');
    expect(ids).toContain('spike-Dairy L3');
    expect(ids).toContain('dq');
    expect(ids.some((i) => i.startsWith('over-Bakery L1-5'))).toBe(true); // Friday overproduction
  });

  it('keeps F1 >= 0.8 on average across 15 different random plants', () => {
    const f1s = Array.from({ length: 15 }, (_, i) => analyze(generateDemoBatches(1000 + i)).detector!.f1);
    const mean = f1s.reduce((a, b) => a + b, 0) / f1s.length;
    expect(mean).toBeGreaterThanOrEqual(0.8);
  });

  it('beats a plain tolerance threshold on the same labels (baseline vs ours)', () => {
    const d = analyze(generateDemoBatches()).detector!;
    expect(d.f1).toBeGreaterThan(d.baseline.f1 + 0.1);
    expect(d.baseline.fn).toBeGreaterThan(d.fn);
  });

  it('CUSUM flags the slow drift before any batch of the run crosses the tolerance', () => {
    const a = analyze(generateDemoBatches());
    const run = a.results.filter((r) => r.flags.includes('drift') && r.batch.line === 'Salad L2' && r.batch.shift === 'night');
    const firstOver = run.findIndex((r) => r.flags.includes('threshold'));
    expect(run.length).toBeGreaterThanOrEqual(8);
    expect(firstOver).toBeGreaterThanOrEqual(3); // at least 3 batches of lead
    expect(run.slice(0, firstOver).every((r) => r.unaccountedPct <= DEFAULT_SETTINGS.tolerancePct)).toBe(true);
    expect(a.recommendations.find((r) => r.id === 'drift-Salad L2-night')!.detail).toMatch(/drift flag starts \d+ batches before the first batch over the tolerance/);
  });

  it('each signal earns its place: switching any one off lowers F1 (ablation)', () => {
    const d = analyze(generateDemoBatches()).detector!;
    expect(d.ablation.noCusum.f1).toBeLessThan(d.f1);
    expect(d.ablation.noSpike.f1).toBeLessThan(d.f1);
    expect(d.ablation.noDataQuality.f1).toBeLessThan(d.f1);
  });

  it('the spike signal alone catches small seal weeps that stay under the tolerance', () => {
    const a = analyze(generateDemoBatches());
    const spikeOnly = a.results.filter((r) => r.flags.length === 1 && r.flags[0] === 'spike');
    expect(spikeOnly.length).toBeGreaterThanOrEqual(1);
    for (const r of spikeOnly) {
      expect(r.unaccountedPct).toBeLessThanOrEqual(DEFAULT_SETTINGS.tolerancePct);
      expect(r.batch.truth).toEqual({ anomaly: true, cause: 'filler seal weep' });
    }
  });

  it('the 100-seed numbers shown in the model card and README match the code', () => {
    const model = defaultModel().model;
    const runs = Array.from({ length: SEED_SWEEP.seeds }, (_, i) => analyze(generateDemoBatches(1000 + i), DEFAULT_SETTINGS, model).detector!);
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const full = runs.map((r) => r.f1);
    const base = runs.map((r) => r.baseline.f1);
    expect(+mean(full).toFixed(3)).toBe(SEED_SWEEP.full.mean);
    expect(+Math.min(...full).toFixed(3)).toBe(SEED_SWEEP.full.min);
    expect(+mean(base).toFixed(3)).toBe(SEED_SWEEP.toleranceOnly.mean);
    expect(+Math.min(...base).toFixed(3)).toBe(SEED_SWEEP.toleranceOnly.min);
  }, 120_000);

  it('ranks recommendations by the food recovery hierarchy (prevention first)', () => {
    const recs = analyze(generateDemoBatches()).recommendations;
    expect(recs[0].rung).toBe('prevent');
    expect(recs[recs.length - 1].rung).not.toBe('prevent');
  });
});
