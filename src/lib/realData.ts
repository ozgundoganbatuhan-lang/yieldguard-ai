// REAL DATA PATH: USDA NASS soybean crush statistics turned into YieldGuard batches.
//
// Source: USDA National Agricultural Statistics Service, "Fats and Oils: Oilseed Crushings, Production,
// Consumption and Stocks" (monthly, Current Agricultural Industrial Reports). US Government work, public
// domain (17 U.S.C. 105). https://esmis.nal.usda.gov/publication/fats-and-oils-oilseed-crushings-production-consumption-and-stocks
//
// Mapping (one "batch" = one region-month of the US soybean crushing industry):
//   input  = soybeans crushed                     (short tons -> kg)
//   output = crude soybean oil + cake and meal    (1,000 lb and short tons -> kg)
//   recorded waste = none (millfeed/hulls are only published nationally)
//   expected process loss = this region's median unaccounted % over a calibration window (first N months),
//     so hulls, moisture shrink and dust count as "normal" and only departures from them can alarm.
// There is NO ground truth: NASS does not publish incidents. See docs/REAL_DATA.md.
import { parseCsvRows } from './csv.js';
import type { Batch } from './types.js';
import { mulberry32 } from './rng.js';

export const SHORT_TON_KG = 907.18474;
export const THOUSAND_LB_KG = 453.59237;

export interface CrushRow {
  month: string; // yyyy-mm
  region: string;
  crushedTons: number;
  oil1000lb: number;
  mealTons: number;
  millfeedTons?: number;
  release: string;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** "October 2026" -> "2026-10"; null if it is not a month label. */
export function monthKey(label: string): string | null {
  const m = label.trim().toLowerCase().match(/^([a-z]+)\s+(\d{4})$/);
  if (!m) return null;
  const i = MONTHS.indexOf(m[1]);
  return i < 0 ? null : `${m[2]}-${String(i + 1).padStart(2, '0')}`;
}
const cleanRegion = (s: string) => s.replace(/\s*\d+\/\s*$/, '').replace(/\.+$/, '').trim();
const num = (s: string | undefined) => {
  if (s == null) return undefined;
  const t = s.replace(/,/g, '').trim();
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : undefined; // "(D)", "(NA)", "" -> undefined
};

type Field = 'crushedTons' | 'oil1000lb' | 'mealTons' | 'millfeedTons';
const FIELD_BY_LABEL: [RegExp, Field][] = [
  [/^soybeans crushed$/i, 'crushedTons'],
  [/^crude oil produced$/i, 'oil1000lb'],
  [/^cake and meal produced$/i, 'mealTons'],
  [/^millfeed produced$/i, 'millfeedTons'],
];
const fieldOf = (label: string) => FIELD_BY_LABEL.find(([re]) => re.test(label.trim()))?.[1];

/**
 * Parses one release's cafo_all_tables.csv. Returns every complete region-month it contains
 * (each release repeats the prior month and the same month a year earlier); region "US total" comes
 * from the national table and carries millfeed.
 */
export function parseCafoTables(text: string, release: string): CrushRow[] {
  const acc = new Map<string, Partial<CrushRow>>();
  const put = (month: string, region: string, f: Field, v: number) => {
    const k = `${month}|${region}`;
    const r = acc.get(k) ?? { month, region, release };
    r[f] = v;
    acc.set(k, r);
  };
  let table: 'us' | 'regional' | null = null;
  let tableNo = '';
  let months: (string | null)[] = [];
  let section: Field | undefined;
  for (const row of parseCsvRows(text)) {
    const [no, kind, ...cells] = row;
    if (no !== tableNo) { tableNo = no; table = null; }
    if (kind === 't') {
      const title = cells[0] ?? '';
      if (/^Soybean Crushing.*United States/i.test(title)) table = 'us';
      else if (/^Soybean Crushing.*Regional/i.test(title)) table = 'regional';
      else if (/^Soybean|Crushing|Fats and Oils: Oilseed/i.test(title) === false) table = null;
      months = []; section = undefined;
      continue;
    }
    if (!table) continue;
    if (kind === 'h') {
      const ms = cells.map(monthKey);
      if (ms.some(Boolean)) months = ms;
      else if (table === 'regional') { const f = cells.map(fieldOf).find(Boolean); if (f) section = f; else if (cells.some((c) => c.trim())) section = undefined; }
      continue;
    }
    if (kind !== 'd') continue;
    if (table === 'us') {
      const f = fieldOf(cells[0] ?? '');
      if (!f) continue;
      cells.forEach((c, i) => { const m = months[i]; const v = num(c); if (m && v != null) put(m, 'US total', f, v); });
    } else if (section) {
      const region = cleanRegion(cells[0] ?? '');
      if (!region) continue;
      cells.forEach((c, i) => { const m = months[i]; const v = num(c); if (i > 0 && m && v != null) put(m, region, section!, v); });
    }
  }
  return [...acc.values()].filter((r): r is CrushRow => r.crushedTons != null && r.oil1000lb != null && r.mealTons != null);
}

export function parseCrushCsv(text: string): CrushRow[] {
  const [head, ...rows] = parseCsvRows(text).filter((r) => r.length > 1);
  const ix = (n: string) => head.indexOf(n);
  return rows.map((r) => ({
    month: r[ix('month')], region: r[ix('region')],
    crushedTons: Number(r[ix('soybeans_crushed_tons')]), oil1000lb: Number(r[ix('crude_oil_1000lb')]),
    mealTons: Number(r[ix('cake_meal_tons')]),
    millfeedTons: r[ix('millfeed_tons')] ? Number(r[ix('millfeed_tons')]) : undefined,
    release: r[ix('release')],
  }));
}

/** Unaccounted % of input before any expected loss: what leaves the crush as neither oil nor meal. */
export const rawGapPct = (r: CrushRow) => {
  const inKg = r.crushedTons * SHORT_TON_KG;
  return ((inKg - r.oil1000lb * THOUSAND_LB_KG - r.mealTons * SHORT_TON_KG) / inKg) * 100;
};

export interface RealOptions {
  /** Months used only to learn each region's normal gap (hulls + moisture + shrink). */
  calibrationMonths: number;
  includeUsTotal: boolean;
}
export const DEFAULT_REAL: RealOptions = { calibrationMonths: 12, includeUsTotal: false };

const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/**
 * Region-months -> batches. Returns calibration batches separately so evaluation can run only on months
 * the expected loss was NOT learnt from. costPerKg is 0: we do not attach a price to this dataset.
 */
export function crushToBatches(rows: CrushRow[], opt: RealOptions = DEFAULT_REAL) {
  const use = rows.filter((r) => opt.includeUsTotal || r.region !== 'US total');
  const regions = [...new Set(use.map((r) => r.region))].sort();
  const expected = new Map<string, number>();
  const calibration: Batch[] = [];
  const evaluation: Batch[] = [];
  for (const region of regions) {
    const seq = use.filter((r) => r.region === region).sort((a, b) => a.month.localeCompare(b.month));
    const cal = seq.slice(0, opt.calibrationMonths);
    expected.set(region, med(cal.map(rawGapPct)));
    const lossPct = expected.get(region)!;
    seq.forEach((r, i) => {
      const b: Batch = {
        id: `${region.replace(/[^A-Za-z]+/g, '').slice(0, 10)}-${r.month}`,
        date: `${r.month}-01`, line: region, shift: 'day', product: 'soybean crush (oil + meal)', productType: 'solid',
        inputKg: r.crushedTons * SHORT_TON_KG,
        outputKg: r.oil1000lb * THOUSAND_LB_KG + r.mealTons * SHORT_TON_KG,
        processLossPct: lossPct, waste: [], costPerKg: 0,
      };
      (i < opt.calibrationMonths ? calibration : evaluation).push(b);
    });
  }
  return { regions, expected, calibration, evaluation };
}

/**
 * ROLLING expected loss (no look-ahead): each batch's processLossPct becomes the median gap
 * (input - output - recorded waste, % of input) of the same line's previous `months` batches, as they were
 * recorded, hidden losses included. Batches with fewer predecessors keep their value. A frozen process-loss %
 * goes stale when an industry slowly changes; this re-learns it. Returns new objects.
 */
export function rollExpected(batches: Batch[], months = 12): Batch[] {
  const gap = (b: Batch) => ((b.inputKg - b.outputKg - b.waste.reduce((s, w) => s + w.kg, 0)) / b.inputKg) * 100;
  const out = batches.map((b) => ({ ...b }));
  for (const line of new Set(out.map((b) => b.line))) {
    const seq = out.filter((b) => b.line === line).sort((a, b) => a.date.localeCompare(b.date));
    const gaps = seq.map(gap);
    seq.forEach((b, i) => { if (i >= months) b.processLossPct = med(gaps.slice(i - months, i)); });
  }
  return out;
}

export interface Injection { id: string; kind: 'spike' | 'drift'; extraPct: number }

/**
 * Semi-synthetic test on REAL noise: copies the real batches, marks every real month as normal
 * (conservative: an alarm on untouched data counts as a false alarm even if something real happened),
 * then hides extra loss on a few region-months by lowering their output:
 *   - `spikes` single months, each losing `spikePct` % of input
 *   - one drift: `driftLen` consecutive months on one region, the k-th losing k * `driftStepPct` % of input
 */
export function injectLosses(batches: Batch[], seed: number, o = { spikes: 6, spikePct: 2, driftLen: 4, driftStepPct: 0.75 }, rnd = mulberry32(seed)) {
  const out = batches.map((b) => ({ ...b, truth: { anomaly: false } as Batch['truth'] }));
  const injections: Injection[] = [];
  const regions = [...new Set(out.map((b) => b.line))];
  const region = regions[Math.floor(rnd() * regions.length)];
  const seq = out.filter((b) => b.line === region).sort((a, b) => a.date.localeCompare(b.date));
  const start = Math.floor(rnd() * Math.max(1, seq.length - o.driftLen));
  const taken = new Set<string>();
  for (let k = 0; k < o.driftLen && start + k < seq.length; k++) {
    const b = seq[start + k];
    const extraPct = (k + 1) * o.driftStepPct;
    b.outputKg -= (b.inputKg * extraPct) / 100;
    b.truth = { anomaly: true, cause: 'injected_drift' };
    taken.add(b.id); injections.push({ id: b.id, kind: 'drift', extraPct });
  }
  let guard = 0;
  while (injections.filter((x) => x.kind === 'spike').length < o.spikes && guard++ < 1000) {
    const b = out[Math.floor(rnd() * out.length)];
    if (taken.has(b.id)) continue;
    b.outputKg -= (b.inputKg * o.spikePct) / 100;
    b.truth = { anomaly: true, cause: 'injected_spike' };
    taken.add(b.id); injections.push({ id: b.id, kind: 'spike', extraPct: o.spikePct });
  }
  return { batches: out, injections };
}
