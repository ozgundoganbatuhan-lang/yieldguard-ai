import type { Batch } from './types.js';
import { DEFAULT_SETTINGS, massBalance, type Settings, type Score } from './analyze.js';

/**
 * LIVE MODE: the same signals as analyze(), but with no look-ahead.
 *
 * analyze() is retrospective: it computes each line's median/MAD over the whole period and labels a
 * drift run from its first batch once the run is over. A plant needs the alarm when a batch closes.
 * Here every batch is judged only against batches that closed before it:
 *   - baseline: median/MAD of the last `window` batches of the same line that did not raise an alarm
 *     (alarmed batches are kept out so a leak cannot raise its own baseline); no z-score until `warmup`
 *     such batches exist (tolerance and the impossibility check work from the first batch)
 *   - spike: z above the threshold; drift: CUSUM per line+shift above h AND the 3rd consecutive
 *     elevated batch (z > 1) on that shift, the same run rule as analyze(), raised on the batch where it
 *     becomes true (earlier batches of the run are not relabelled); threshold and data quality as before.
 */
export interface LiveSettings extends Settings {
  window: number;
  warmup: number;
}

export const DEFAULT_LIVE: LiveSettings = { ...DEFAULT_SETTINGS, window: 30, warmup: 8 };

export type LiveKind = 'spike' | 'drift' | 'threshold' | 'data_quality';

export interface LiveStep {
  batch: Batch;
  /** Position in closing order (0-based). */
  index: number;
  unaccountedPct: number;
  /** null while the line is still warming up. */
  z: number | null;
  cusum: number;
  baselineN: number;
  kinds: LiveKind[];
  alarm: boolean;
  message: string;
}

export interface LiveRun {
  settings: LiveSettings;
  steps: LiveStep[];
  alarms: LiveStep[];
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const pct = (x: number) => `${x.toFixed(2)}%`;

export function runLive(batches: Batch[], settings: LiveSettings = DEFAULT_LIVE): LiveRun {
  const sorted = [...batches].sort((a, b) => (a.date + a.shift).localeCompare(b.date + b.shift));
  const history = new Map<string, number[]>();           // line -> unaccounted % of non-alarmed batches
  const cusum = new Map<string, number>();               // line|shift -> CUSUM
  const run = new Map<string, number>();                 // line|shift -> consecutive elevated batches
  const steps: LiveStep[] = sorted.map((batch, index) => {
    const { unaccountedPct } = massBalance(batch);
    const hist = history.get(batch.line) ?? [];
    const key = `${batch.line}|${batch.shift}`;
    const kinds: LiveKind[] = [];
    let z: number | null = null;
    let s = cusum.get(key) ?? 0;
    if (unaccountedPct < -(settings.dataQualityPct ?? 1)) {
      kinds.push('data_quality');
    } else {
      if (hist.length >= settings.warmup) {
        const base = hist.slice(-settings.window);
        const med = median(base);
        const sigma = Math.max(0.15, 1.4826 * median(base.map((x) => Math.abs(x - med))));
        z = (unaccountedPct - med) / sigma;
        s = Math.max(0, s + Math.min(z, settings.zThreshold) - settings.cusumK);
        const n = z > 1 ? (run.get(key) ?? 0) + 1 : 0;
        run.set(key, n);
        if (n >= 3 && s > settings.cusumH) kinds.push('drift');
        else if (z > settings.zThreshold) kinds.push('spike');
      }
      if (unaccountedPct > settings.tolerancePct) kinds.push('threshold');
    }
    cusum.set(key, s);
    const alarm = kinds.length > 0;
    if (!alarm) history.set(batch.line, [...hist, unaccountedPct]);
    return { batch, index, unaccountedPct, z, cusum: s, baselineN: Math.min(hist.length, settings.window), kinds, alarm,
      message: alarm ? message(batch, unaccountedPct, z, s, kinds, settings, run.get(key) ?? 0) : '' };
  });
  return { settings, steps, alarms: steps.filter((x) => x.alarm) };
}

function message(b: Batch, p: number, z: number | null, s: number, kinds: LiveKind[], st: LiveSettings, n: number): string {
  const where = `${b.line}, ${b.shift} shift, batch ${b.id}`;
  if (kinds.includes('data_quality')) return `${where}: output exceeds input (${pct(p)} unaccounted). Check the weights before trusting this line's numbers.`;
  if (kinds.includes('drift')) return `${where}: slow drift, ${n} elevated batches in a row on this shift (CUSUM ${s.toFixed(1)} > ${st.cusumH}), now ${pct(p)} unaccounted${p <= st.tolerancePct ? `, still under the ${st.tolerancePct}% tolerance` : ''}. Inspect cutting tools, seals, trim bins and weighing before the next batch.`;
  if (kinds.includes('spike')) return `${where}: ${pct(p)} unaccounted, z = ${z!.toFixed(1)} against this line's last batches${p <= st.tolerancePct ? `, under the ${st.tolerancePct}% tolerance` : ''}. Look for a leak or an unweighed bin on this batch.`;
  return `${where}: ${pct(p)} unaccounted, over the ${st.tolerancePct}% tolerance.`;
}

/** Batch-level precision/recall against synthetic ground truth (same definition as analyze()). */
export function scoreLive(r: LiveRun): Score {
  let tp = 0, fp = 0, fn = 0;
  for (const s of r.steps) {
    if (!s.batch.truth) continue;
    const t = s.batch.truth.anomaly;
    if (s.alarm && t) tp++;
    else if (s.alarm && !t) fp++;
    else if (!s.alarm && t) fn++;
  }
  const precision = tp + fp ? tp / (tp + fp) : 1;
  const recall = tp + fn ? tp / (tp + fn) : 1;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return { precision, recall, f1, tp, fp, fn };
}

/**
 * Drift lead time on one line+shift: batches between the first live alarm and the first batch over the
 * tolerance (positive = the alarm came first). null if either never happens.
 */
export function driftLead(r: LiveRun, line: string, shift: 'day' | 'night', tolerancePct = r.settings.tolerancePct) {
  const seq = r.steps.filter((s) => s.batch.line === line && s.batch.shift === shift);
  const firstAlarm = seq.findIndex((s) => s.kinds.includes('drift'));
  const firstOver = seq.findIndex((s) => s.unaccountedPct > tolerancePct);
  if (firstAlarm < 0 || firstOver < 0) return null;
  return { firstAlarm: seq[firstAlarm].batch.id, firstOver: seq[firstOver].batch.id, leadBatches: firstOver - firstAlarm };
}
