import type { Batch, ProductType, WasteCategory, WasteEntry } from './types.js';
import { mulberry32, gauss } from './rng.js';
import { makeNote, VAGUE_NOTES } from './notes.js';
import { pick } from './rng.js';

/**
 * SYNTHETIC DEMO DATA. A fictional mid-size food plant with three lines and two
 * shifts over six weeks. Realistic magnitudes, three injected problems with
 * ground-truth labels so the detector can be scored honestly:
 *   1. Salad line, night shift: unrecorded loss creeps up from day 18 (blade wear,
 *      trim bins not weighed).
 *   2. Yogurt line: a filler valve leaks on four batches (large, over tolerance).
 *   3. Yogurt line: a filler seal weeps on three separate batches (small: clearly
 *      abnormal for this line, but still under the plant-wide tolerance).
 *   4. One batch with a data-entry error (output keyed in larger than input).
 * Plus a recurring Friday overproduction pattern on the bakery line.
 */
interface LineSpec {
  line: string;
  product: string;
  productType: ProductType;
  inputMean: number;
  inputSd: number;
  processLossPct: number;
  costPerKg: number;
  waste: { cat: WasteCategory; meanPct: number; sdPct: number; prob: number }[];
  noiseMean: number;
  noiseSd: number;
}

export const LINES: LineSpec[] = [
  {
    line: 'Bakery L1',
    product: 'Sandwich bread 750 g', productType: 'solid',
    inputMean: 1200, inputSd: 60, processLossPct: 11, costPerKg: 0.55,
    waste: [
      { cat: 'changeover', meanPct: 0.8, sdPct: 0.2, prob: 1 },
      { cat: 'off_spec', meanPct: 1.4, sdPct: 0.4, prob: 0.9 },
      { cat: 'unsafe', meanPct: 0.4, sdPct: 0.2, prob: 0.25 },
      { cat: 'overproduction', meanPct: 1.5, sdPct: 0.6, prob: 0.4 },
    ],
    noiseMean: 0.6, noiseSd: 0.35,
  },
  {
    line: 'Salad L2',
    product: 'Fresh-cut salad mix 250 g', productType: 'solid',
    inputMean: 800, inputSd: 45, processLossPct: 1.5, costPerKg: 1.1,
    waste: [
      { cat: 'trim_peel', meanPct: 17, sdPct: 1.2, prob: 1 },
      { cat: 'off_spec', meanPct: 1.0, sdPct: 0.3, prob: 0.8 },
      { cat: 'packaging', meanPct: 0.5, sdPct: 0.2, prob: 0.5 },
      { cat: 'expired', meanPct: 1.2, sdPct: 0.5, prob: 0.08 },
    ],
    noiseMean: 0.8, noiseSd: 0.4,
  },
  {
    line: 'Dairy L3',
    product: 'Plain yogurt cups 500 g', productType: 'liquid',
    inputMean: 2000, inputSd: 80, processLossPct: 1.2, costPerKg: 0.7,
    waste: [
      { cat: 'changeover', meanPct: 1.5, sdPct: 0.3, prob: 1 },
      { cat: 'off_spec', meanPct: 0.5, sdPct: 0.15, prob: 0.9 },
      { cat: 'packaging', meanPct: 0.4, sdPct: 0.15, prob: 0.6 },
      { cat: 'spillage', meanPct: 0.3, sdPct: 0.1, prob: 0.2 },
      { cat: 'expired', meanPct: 0.8, sdPct: 0.3, prob: 0.05 },
    ],
    noiseMean: 0.5, noiseSd: 0.3,
  },
];

/** Phrases that would be implausible on a given line (keeps the demo notes believable). */
const BANNED: Record<string, RegExp> = {
  'Bakery L1': /cip|rinse|flush|lea[fv]|stem|peel|stalk|milk|tank|cup|lid|cores|tray|topping|cold room|filler/i,
  'Salad L2': /loa(f|ves)|crust|flour|milk|burnt|heel|slice|dough|tank|hose|filler|flavour|cip/i,
  'Dairy L3': /slice|crust|loa(f|ves)|lea[fv]|stem|peel|flour|heel|stalk|dough|burnt|topping|tray/i,
};
function lineNote(rnd: () => number, line: string, cat: WasteCategory): string {
  let note = makeNote(rnd, cat);
  for (let i = 0; i < 12 && BANNED[line]?.test(note); i++) note = makeNote(rnd, cat);
  return note;
}

export const DEMO_START = '2026-10-05'; // a Monday
export const DEMO_DAYS = 42;
const LEAK_BATCHES = new Set(['Dairy L3|9|day', 'Dairy L3|10|day', 'Dairy L3|30|night', 'Dairy L3|31|day']);
export const DRIFT_START_DAY = 18;
/** Extra unaccounted loss (pp of input) the drift reaches on the last day. Slow on purpose:
 *  the first weeks of the drift stay under the 2.5% per-batch tolerance. */
export const DRIFT_MAX_PCT = 3.5;
const WEEP_BATCHES = new Set(['Dairy L3|16|night', 'Dairy L3|22|day', 'Dairy L3|36|night']);
const DATA_ENTRY_ERROR = 'Bakery L1|25|night';

function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const r1 = (x: number) => Math.round(x * 10) / 10;

export const batchId = (line: string, date: string, shift: 'day' | 'night') => `${line.split(' ')[1]}-${date.replace(/-/g, '').slice(2)}-${shift === 'day' ? 'D' : 'N'}`;

/** Where one batch sits in the plant calendar; what a PlantHook gets to decide on. */
export interface BatchSlot { line: string; day: number; date: string; weekday: number; shift: 'day' | 'night' }
/**
 * Optional layer for the root-cause case plants (src/lib/rootCauses.ts): adds shop-floor context and,
 * for planted hidden causes, extra unaccounted loss. It never draws from the plant's own random stream,
 * so without a hook (or with a hook that adds no loss) every number of the plant is unchanged.
 */
export type PlantHook = (slot: BatchSlot) => { ctx?: Batch['ctx']; extraPct?: number; cause?: string } | undefined;

export const DEMO_SEED = 20261205;

export function generateDemoBatches(seed = DEMO_SEED, driftMaxPct = DRIFT_MAX_PCT, hook?: PlantHook): Batch[] {
  const rnd = mulberry32(seed);
  const out: Batch[] = [];
  for (let day = 0; day < DEMO_DAYS; day++) {
    const date = addDays(DEMO_START, day);
    const weekday = new Date(date + 'T00:00:00Z').getUTCDay(); // 5 = Friday
    if (weekday === 0) continue; // closed on Sundays
    for (const spec of LINES) {
      for (const shift of ['day', 'night'] as const) {
        const key = `${spec.line}|${day}|${shift}`;
        const inputKg = r1(gauss(rnd, spec.inputMean, spec.inputSd));
        const waste: WasteEntry[] = [];
        for (const w of spec.waste) {
          if (rnd() > w.prob) continue;
          let pct = Math.max(0.05, gauss(rnd, w.meanPct, w.sdPct));
          if (w.cat === 'overproduction' && weekday === 5) pct = 8 + rnd() * 4;
          waste.push({ kg: r1((inputKg * pct) / 100), note: rnd() < 0.03 ? pick(rnd, VAGUE_NOTES) : lineNote(rnd, spec.line, w.cat) });
        }
        if (spec.line === 'Bakery L1' && weekday === 5 && !waste.some((w) => /surplus|overrun|unsold|excess|extra|planned|leftover|order cut/i.test(w.note))) {
          waste.push({ kg: r1(inputKg * (0.08 + rnd() * 0.04)), note: lineNote(rnd, spec.line, 'overproduction') });
        }
        let unaccountedPct = Math.max(0, gauss(rnd, spec.noiseMean, spec.noiseSd));
        let truth: Batch['truth'] = { anomaly: false };
        if (LEAK_BATCHES.has(key)) {
          unaccountedPct += 4 + rnd() * 3;
          truth = { anomaly: true, cause: 'filler valve leak' };
        }
        if (WEEP_BATCHES.has(key)) {
          unaccountedPct += 1.4 + rnd() * 0.4;
          truth = { anomaly: true, cause: 'filler seal weep' };
        }
        if (spec.line === 'Salad L2' && shift === 'night' && day >= DRIFT_START_DAY) {
          const extra = ((day - DRIFT_START_DAY) / (DEMO_DAYS - DRIFT_START_DAY)) * driftMaxPct;
          unaccountedPct += extra;
          if (extra > 1.0) truth = { anomaly: true, cause: 'blade wear / unweighed trim bins' };
        }
        const planted = hook?.({ line: spec.line, day, date, weekday, shift });
        if (planted?.extraPct) {
          unaccountedPct += planted.extraPct;
          if (planted.extraPct > 1.0 && !truth.anomaly) truth = { anomaly: true, cause: planted.cause };
        }
        const wasteKg = waste.reduce((s, w) => s + w.kg, 0);
        let outputKg = r1(inputKg * (1 - spec.processLossPct / 100 - unaccountedPct / 100) - wasteKg);
        if (key === DATA_ENTRY_ERROR) {
          outputKg = r1(inputKg * 1.04);
          truth = { anomaly: true, cause: 'data entry error' };
        }
        out.push({
          id: batchId(spec.line, date, shift),
          date, line: spec.line, shift, product: spec.product, productType: spec.productType,
          inputKg, outputKg, processLossPct: spec.processLossPct, waste,
          costPerKg: spec.costPerKg, truth,
          ...(planted?.ctx ? { ctx: planted.ctx } : {}),
        });
      }
    }
  }
  return out;
}
