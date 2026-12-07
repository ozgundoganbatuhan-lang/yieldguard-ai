import type { Batch, WasteCategory } from './types.js';
import { defaultModel, classifyNote, type NBModel, type NoteSource } from './classifier.js';
import { combineWithLlm, type LlmLabel } from './noteLlm.js';
import { CATEGORY_INFO, DESTINATIONS, type Destination } from './routing.js';

export interface Settings {
  /** Unaccounted loss above this % of input is always flagged. */
  tolerancePct: number;
  /** Robust z-score (median/MAD) threshold per line. */
  zThreshold: number;
  /** CUSUM slack k and decision interval h, in robust sigmas. */
  cusumK: number;
  cusumH: number;
  /** Notes classified below this confidence go to a human review queue. */
  reviewBelow: number;
  /** Output above input by more than this % of input is a data-quality flag. Default 1 (batch weights). */
  dataQualityPct?: number;
}

export const DEFAULT_SETTINGS: Settings = { tolerancePct: 2.5, zThreshold: 3.5, cusumK: 0.5, cusumH: 5, reviewBelow: 0.6 };

export interface Score { precision: number; recall: number; f1: number; tp: number; fp: number; fn: number }

export type FlagKind = 'threshold' | 'spike' | 'drift' | 'data_quality';

export interface ClassifiedWaste {
  kg: number;
  note: string;
  category: WasteCategory;
  confidence: number;
  needsReview: boolean;
  route: Destination;
  /** Which layer decided: food-safety lexicon, Naive Bayes fallback, or lexicon + Claude Haiku. */
  source: NoteSource;
  /** Hazard signal from the lexicon; 'weak' means routed to unsafe out of caution. */
  unsafeSignal: 'strong' | 'weak' | null;
}

export interface BatchResult {
  batch: Batch;
  recordedKg: number;
  processLossKg: number;
  unaccountedKg: number;
  unaccountedPct: number;
  yieldPct: number;
  z: number;
  cusum: number;
  /** Set on every batch of a drift run: where the run started, how long it is, and its peak CUSUM. */
  driftRun?: { start: string; batches: number; peakCusum: number };
  flags: FlagKind[];
  flagged: boolean;
  probableCause: string;
  costEur: number;
  waste: ClassifiedWaste[];
}

export interface Recommendation {
  id: string;
  title: string;
  detail: string;
  kgPerMonth: number;
  eurPerMonth: number;
  rung: Destination;
  evidence: string[];
}

export interface LineSummary {
  line: string;
  inputKg: number;
  outputKg: number;
  processLossKg: number;
  recordedKg: number;
  unaccountedKg: number;
  flagged: number;
  batches: number;
  medianUnaccountedPct: number;
}

export interface Analysis {
  settings: Settings;
  results: BatchResult[];
  lines: LineSummary[];
  periodDays: number;
  totals: {
    batches: number; inputKg: number; outputKg: number; processLossKg: number; recordedKg: number;
    unaccountedKg: number; excessUnaccountedKg: number; unaccountedPct: number; flagged: number; costAtRiskEur: number;
    divertibleKg: number; diversionRatePotential: number; reviewQueue: number;
  };
  byCategory: { category: WasteCategory; kg: number; route: Destination; count: number }[];
  byDestination: { dest: Destination; kg: number }[];
  recommendations: Recommendation[];
  detector?: Score & {
    labelled: number;
    /** Same labels scored for a plain per-batch tolerance threshold only (no z-score, no CUSUM, no impossibility check). */
    baseline: Score;
    /** Full detector with one signal switched off: what each signal adds. */
    ablation: { noCusum: Score; noSpike: Score; noDataQuality: Score };
  };
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const r1 = (x: number) => Math.round(x * 10) / 10;

export function massBalance(b: Batch) {
  const recordedKg = b.waste.reduce((s, w) => s + w.kg, 0);
  const processLossKg = (b.inputKg * b.processLossPct) / 100;
  const unaccountedKg = b.inputKg - b.outputKg - recordedKg - processLossKg;
  return {
    recordedKg,
    processLossKg,
    unaccountedKg,
    unaccountedPct: b.inputKg > 0 ? (unaccountedKg / b.inputKg) * 100 : 0,
    yieldPct: b.inputKg > 0 ? (b.outputKg / b.inputKg) * 100 : 0,
  };
}

export function analyze(batches: Batch[], settings: Settings = DEFAULT_SETTINGS, model: NBModel = defaultModel().model, llm?: Map<string, LlmLabel>): Analysis {
  const sorted = [...batches].sort((a, b) => (a.date + a.shift).localeCompare(b.date + b.shift));
  const results: BatchResult[] = sorted.map((batch) => {
    const mb = massBalance(batch);
    const waste = batch.waste.map((w) => {
      let p = classifyNote(model, w.note, settings.reviewBelow);
      // Optional second reader: Claude Haiku answers for notes the rule layer queued for review.
      const second = p.needsReview ? llm?.get(w.note) : undefined;
      if (second) p = combineWithLlm(p, second);
      return { kg: w.kg, note: w.note, category: p.category, confidence: p.confidence, needsReview: p.needsReview, route: CATEGORY_INFO[p.category].route, source: p.source, unsafeSignal: p.unsafeSignal };
    });
    return { batch, ...mb, z: 0, cusum: 0, flags: [], flagged: false, probableCause: '', costEur: Math.max(0, mb.unaccountedKg) * batch.costPerKg, waste };
  });

  // Robust statistics per line (median / MAD are not dragged around by the anomalies themselves).
  const lineNames = [...new Set(results.map((r) => r.batch.line))];
  const lineStats = new Map<string, { med: number; sigma: number }>();
  for (const line of lineNames) {
    const xs = results.filter((r) => r.batch.line === line).map((r) => r.unaccountedPct);
    const med = median(xs);
    const mad = median(xs.map((x) => Math.abs(x - med)));
    lineStats.set(line, { med, sigma: Math.max(0.15, 1.4826 * mad) });
  }

  // CUSUM per line + shift catches slow drifts that never cross a single-batch threshold.
  // Each batch's contribution is clipped so one huge spike cannot fake a drift on its own.
  // A drift must also be a run of >= 3 consecutive elevated batches (z > 1) on that shift;
  // isolated jumps (1-2 batches) are spikes. The whole run is labelled, from its first batch.
  for (const line of lineNames) {
    const { med, sigma } = lineStats.get(line)!;
    for (const shift of ['day', 'night']) {
      const seq = results.filter((x) => x.batch.line === line && x.batch.shift === shift);
      let s = 0;
      for (const r of seq) {
        r.z = (r.unaccountedPct - med) / sigma;
        s = Math.max(0, s + Math.min(r.z, settings.zThreshold) - settings.cusumK);
        r.cusum = s;
      }
      let i = 0;
      while (i < seq.length) {
        if (seq[i].z <= 1) { i++; continue; }
        let j = i;
        while (j < seq.length && seq[j].z > 1) j++;
        const run = seq.slice(i, j);
        const peak = Math.max(...run.map((r) => r.cusum));
        if (run.length >= 3 && peak > settings.cusumH) for (const r of run) { r.flags.push('drift'); r.driftRun = { start: run[0].batch.date, batches: run.length, peakCusum: peak }; }
        i = j;
      }
    }
  }

  for (const r of results) {
    if (r.unaccountedPct < -(settings.dataQualityPct ?? 1)) { r.flags = ['data_quality']; }
    else {
      const drifting = r.flags.includes('drift');
      if (!drifting && r.z > settings.zThreshold) r.flags.push('spike');
      if (r.unaccountedPct > settings.tolerancePct) r.flags.push('threshold');
    }
    r.flagged = r.flags.length > 0;
    r.probableCause = cause(r, lineStats.get(r.batch.line)!.med, settings);
  }

  const days = new Set(results.map((r) => r.batch.date));
  const dates = [...days].sort();
  const periodDays = dates.length ? (Date.parse(dates[dates.length - 1]) - Date.parse(dates[0])) / 86400000 + 1 : 1;
  const perMonth = 30 / periodDays;

  const lines: LineSummary[] = lineNames.map((line) => {
    const rs = results.filter((r) => r.batch.line === line);
    return {
      line,
      inputKg: sum(rs, (r) => r.batch.inputKg),
      outputKg: sum(rs, (r) => r.batch.outputKg),
      processLossKg: sum(rs, (r) => r.processLossKg),
      recordedKg: sum(rs, (r) => r.recordedKg),
      unaccountedKg: sum(rs, (r) => Math.max(0, r.unaccountedKg)),
      flagged: rs.filter((r) => r.flagged).length,
      batches: rs.length,
      medianUnaccountedPct: lineStats.get(line)!.med,
    };
  });

  const catMap = new Map<WasteCategory, { kg: number; count: number }>();
  let reviewQueue = 0;
  for (const r of results) for (const w of r.waste) {
    const c = catMap.get(w.category) ?? { kg: 0, count: 0 };
    c.kg += w.kg; c.count++;
    catMap.set(w.category, c);
    if (w.needsReview) reviewQueue++;
  }
  const byCategory = [...catMap.entries()].map(([category, v]) => ({ category, kg: v.kg, count: v.count, route: CATEGORY_INFO[category].route })).sort((a, b) => b.kg - a.kg);
  const destMap = new Map<Destination, number>();
  for (const c of byCategory) destMap.set(c.route, (destMap.get(c.route) ?? 0) + c.kg);
  const byDestination = (Object.keys(DESTINATIONS) as Destination[]).filter((d) => destMap.has(d)).map((dest) => ({ dest, kg: destMap.get(dest)! }));

  const recordedKg = sum(results, (r) => r.recordedKg);
  const divertibleKg = sum(byCategory.filter((c) => c.route !== 'landfill'), (c) => c.kg);
  const excessUnaccountedKg = sum(results.filter((r) => r.flagged && r.unaccountedKg > 0), (r) => r.unaccountedKg - (lineStats.get(r.batch.line)!.med * r.batch.inputKg) / 100);
  const inputKg = sum(results, (r) => r.batch.inputKg);
  const unaccountedKg = sum(results, (r) => Math.max(0, r.unaccountedKg));

  const analysis: Analysis = {
    settings,
    results,
    lines,
    periodDays,
    totals: {
      batches: results.length,
      inputKg,
      outputKg: sum(results, (r) => r.batch.outputKg),
      processLossKg: sum(results, (r) => r.processLossKg),
      recordedKg,
      unaccountedKg,
      excessUnaccountedKg,
      unaccountedPct: inputKg ? (unaccountedKg / inputKg) * 100 : 0,
      flagged: results.filter((r) => r.flagged).length,
      costAtRiskEur: sum(results.filter((r) => r.flagged), (r) => r.costEur),
      divertibleKg,
      diversionRatePotential: recordedKg ? divertibleKg / recordedKg : 0,
      reviewQueue,
    },
    byCategory,
    byDestination,
    recommendations: [],
  };
  analysis.recommendations = recommend(analysis, lineStats, perMonth);
  analysis.detector = scoreDetector(results, settings.tolerancePct, settings.zThreshold);
  return analysis;
}

/**
 * Probable cause, always tied to the evidence: which signal fired, on which line and
 * shift, with which numbers. Leak wording is used only when the CSV says the product
 * is liquid (`product_type`); the product name is never guessed from.
 */
function cause(r: BatchResult, med: number, st: Settings): string {
  const b = r.batch;
  const where = `${b.line}, ${b.shift} shift`;
  const p = (x: number) => `${x.toFixed(1)}%`;
  if (r.flags.includes('data_quality'))
    return `Data-quality signal on ${where}: output ${b.outputKg} kg plus recorded waste and known process loss exceed input ${b.inputKg} kg by ${Math.abs(r.unaccountedKg).toFixed(0)} kg. Likely a data-entry or scale error. Re-check the batch record.`;
  const over = r.flags.includes('threshold') ? ` This batch is also over the ${p(st.tolerancePct)} tolerance.` : '';
  if (r.flags.includes('drift') && r.driftRun)
    return `Drift signal on ${where}: ${r.driftRun.batches} consecutive elevated batches since ${r.driftRun.start}, CUSUM peaks at ${r.driftRun.peakCusum.toFixed(1)} (limit ${st.cusumH}). This batch: ${p(r.unaccountedPct)} unaccounted vs ${p(med)} line median.${over} A slow rise like this is typical of tool wear, mis-set equipment or a waste bin that is not being weighed.`;
  if (r.flags.includes('spike') || r.flags.includes('threshold')) {
    const signal = r.flags.includes('spike')
      ? `Spike signal on ${where}: ${p(r.unaccountedPct)} unaccounted vs ${p(med)} line median (z = ${r.z.toFixed(1)}, limit ${st.zThreshold}); not part of a run.${over}`
      : `Tolerance signal on ${where}: ${p(r.unaccountedPct)} unaccounted is over the ${p(st.tolerancePct)} tolerance (z = ${r.z.toFixed(1)}, below the spike limit ${st.zThreshold}).`;
    const hint = b.productType === 'liquid'
      ? 'Liquid product: consistent with a leak or unrecorded spill at the filler.'
      : b.productType === 'solid'
        ? 'Solid product: look for unrecorded rejects or an unweighed waste bin.'
        : 'Look for unrecorded rejects, spills or an unweighed waste bin.';
    return `${signal} ${hint}`;
  }
  return '';
}

function recommend(a: Analysis, lineStats: Map<string, { med: number; sigma: number }>, perMonth: number): Recommendation[] {
  const recs: Recommendation[] = [];
  const fmt = (x: number) => Math.round(x).toLocaleString('en-US');

  // 1. Drifts per line + shift.
  const driftGroups = groupBy(a.results.filter((r) => r.flags.includes('drift')), (r) => `${r.batch.line}|${r.batch.shift}`);
  for (const [key, rs] of driftGroups) {
    const [line, shift] = key.split('|');
    const med = lineStats.get(line)!.med;
    const excess = sum(rs, (r) => r.unaccountedKg - (med * r.batch.inputKg) / 100);
    const latest = rs[rs.length - 1];
    const firstThreshold = rs.findIndex((r) => r.flags.includes('threshold'));
    const early = firstThreshold > 0 ? ` In this retrospective run, the drift flag starts ${firstThreshold} batch${firstThreshold > 1 ? 'es' : ''} before the first batch over the tolerance.` : '';
    recs.push({
      id: `drift-${line}-${shift}`,
      title: `${line}, ${shift} shift: unrecorded loss is drifting up`,
      detail: `Drift signal (CUSUM): ${rs.length} batches flagged on ${line}, ${shift} shift, since ${rs[0].batch.date}; ${rs.filter((r) => r.flags.includes('threshold')).length} of them are over the ${a.settings.tolerancePct}% tolerance. Latest ${latest.unaccountedPct.toFixed(1)}% vs ${med.toFixed(1)}% line median. Check cutter blades / equipment settings and weigh every waste bin on this shift.${early}`,
      kgPerMonth: excess * perMonth, eurPerMonth: sum(rs, (r) => r.costEur) * perMonth * (excess / Math.max(1, sum(rs, (r) => r.unaccountedKg))),
      rung: 'prevent', evidence: rs.map((r) => r.batch.id),
    });
  }

  // 2. Spike clusters per line.
  const spikes = groupBy(a.results.filter((r) => r.flagged && !r.flags.includes('drift') && !r.flags.includes('data_quality')), (r) => r.batch.line);
  for (const [line, rs] of spikes) {
    const med = lineStats.get(line)!.med;
    const excess = sum(rs, (r) => r.unaccountedKg - (med * r.batch.inputKg) / 100);
    const liquid = rs.some((r) => r.batch.productType === 'liquid');
    const nSpike = rs.filter((r) => r.flags.includes('spike')).length;
    const nTol = rs.filter((r) => r.flags.includes('threshold')).length;
    const nNight = rs.filter((r) => r.batch.shift === 'night').length;
    const signals = `Signals: ${nSpike} spike (z > ${a.settings.zThreshold}), ${nTol} over the ${a.settings.tolerancePct}% tolerance; ${rs.length - nNight} day-shift and ${nNight} night-shift batch${rs.length > 1 ? 'es' : ''}.`;
    recs.push({
      id: `spike-${line}`,
      title: `${line}: ${rs.length} batch${rs.length > 1 ? 'es' : ''} with sudden unexplained loss`,
      detail: liquid
        ? `${fmt(excess)} kg disappeared without a waste record. ${signals} Liquid product, so check for a leak first: pressure-test filler valves and seals, and log spills at the source.`
        : `${fmt(excess)} kg disappeared without a waste record. ${signals} Walk the line with the batch sheet; add a scale at the reject point.`,
      kgPerMonth: excess * perMonth, eurPerMonth: sum(rs, (r) => r.costEur) * perMonth,
      rung: 'prevent', evidence: rs.map((r) => r.batch.id),
    });
  }

  // 3. Recurring weekday overproduction.
  const overByLineDay = new Map<string, { kg: number; input: number; n: number }>();
  const overByLine = new Map<string, { kg: number; input: number }>();
  for (const r of a.results) {
    const kg = sum(r.waste.filter((w) => w.category === 'overproduction'), (w) => w.kg);
    const wd = new Date(r.batch.date + 'T00:00:00Z').getUTCDay();
    const k = `${r.batch.line}|${wd}`;
    const v = overByLineDay.get(k) ?? { kg: 0, input: 0, n: 0 };
    v.kg += kg; v.input += r.batch.inputKg; v.n++;
    overByLineDay.set(k, v);
    const l = overByLine.get(r.batch.line) ?? { kg: 0, input: 0 };
    l.kg += kg; l.input += r.batch.inputKg;
    overByLine.set(r.batch.line, l);
  }
  const DAY = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
  for (const [k, v] of overByLineDay) {
    const [line, wd] = k.split('|');
    const pct = (v.kg / v.input) * 100;
    const base = overByLine.get(line)!;
    const otherPct = ((base.kg - v.kg) / Math.max(1, base.input - v.input)) * 100;
    if (pct > 3 && pct > 2.5 * otherPct) {
      const weeks = a.periodDays / 7;
      const kgWeek = v.kg / weeks;
      recs.push({
        id: `over-${line}-${wd}`,
        title: `${line}: ${DAY[+wd]} overproduction is systematic`,
        detail: `${pct.toFixed(1)}% of input on ${DAY[+wd]} ends as surplus vs ${otherPct.toFixed(1)}% on other days (${fmt(kgWeek)} kg/week). Cut the ${DAY[+wd].slice(0, -1)} plan by ~${Math.max(1, Math.round(pct - otherPct))}% and book a same-day food-bank pickup for what remains.`,
        kgPerMonth: (v.kg - (otherPct / 100) * v.input) * perMonth, eurPerMonth: (v.kg - (otherPct / 100) * v.input) * perMonth * (a.results.find((r) => r.batch.line === line)?.batch.costPerKg ?? 0),
        rung: 'prevent', evidence: [],
      });
    }
  }

  // 4. Data quality.
  const dq = a.results.filter((r) => r.flags.includes('data_quality'));
  if (dq.length) recs.push({ id: 'dq', title: `${dq.length} batch record${dq.length > 1 ? 's' : ''} cannot be physically true`, detail: `Data-quality signal on ${[...new Set(dq.map((r) => `${r.batch.line} (${r.batch.shift})`))].join(', ')}: output plus recorded waste and process loss exceed input. Correct the record before it hides real losses in monthly totals.`, kgPerMonth: 0, eurPerMonth: 0, rung: 'prevent', evidence: dq.map((r) => r.batch.id) });

  // 5. Segregate streams so recorded waste climbs the hierarchy.
  const toDonate = sum(a.byCategory.filter((c) => c.route === 'donate'), (c) => c.kg);
  if (a.totals.divertibleKg > 0) recs.push({
    id: 'route',
    title: 'Segregate waste streams by destination',
    detail: `${fmt(a.totals.divertibleKg * perMonth)} kg/month of recorded waste can leave landfill, ${fmt(toDonate * perMonth)} kg of it edible enough to feed people.`,
    kgPerMonth: a.totals.divertibleKg * perMonth, eurPerMonth: 0, rung: 'donate', evidence: [],
  });

  return recs.sort((x, y) => DESTINATIONS[x.rung].rank - DESTINATIONS[y.rung].rank || y.kgPerMonth - x.kgPerMonth);
}

/** Precision / recall against synthetic ground-truth labels (only when labels exist). */
function score(labelled: BatchResult[], isFlagged: (r: BatchResult) => boolean): Score {
  let tp = 0, fp = 0, fn = 0;
  for (const r of labelled) {
    const t = r.batch.truth!.anomaly;
    const f = isFlagged(r);
    if (f && t) tp++;
    else if (f && !t) fp++;
    else if (!f && t) fn++;
  }
  const precision = tp + fp ? tp / (tp + fp) : 1;
  const recall = tp + fn ? tp / (tp + fn) : 1;
  return { precision, recall, f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0, tp, fp, fn };
}

function scoreDetector(results: BatchResult[], tolerancePct: number, zThreshold: number) {
  const labelled = results.filter((r) => r.batch.truth);
  if (!labelled.length) return undefined;
  return {
    ...score(labelled, (r) => r.flagged),
    labelled: labelled.length,
    baseline: score(labelled, (r) => r.unaccountedPct > tolerancePct),
    ablation: {
      noCusum: score(labelled, (r) => r.flags.some((f) => f !== 'drift') || (r.flags.includes('drift') && r.z > zThreshold)),
      noSpike: score(labelled, (r) => r.flags.some((f) => f !== 'spike')),
      noDataQuality: score(labelled, (r) => r.flags.some((f) => f !== 'data_quality')),
    },
  };
}

function sum<T>(xs: T[], f: (x: T) => number) { return xs.reduce((s, x) => s + f(x), 0); }
function groupBy<T>(xs: T[], f: (x: T) => string) {
  const m = new Map<string, T[]>();
  for (const x of xs) { const k = f(x); (m.get(k) ?? m.set(k, []).get(k)!).push(x); }
  return m;
}
export { r1 };
