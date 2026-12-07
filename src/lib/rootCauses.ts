import type { Batch, BatchContext } from './types.js';
import { mulberry32, gauss, pick } from './rng.js';
import { generateDemoBatches, batchId, DEMO_SEED, DEMO_DAYS, DEMO_START, DRIFT_START_DAY, DRIFT_MAX_PCT, LINES, type BatchSlot } from './synthetic.js';

/**
 * CASE PLANTS for the root-cause investigator. SYNTHETIC.
 *
 * Every case plant is the normal demo plant of the same seed plus a layer of shop-floor context
 * (operator, supplier lot, changeover, one process variable per line, a shift log entry). The
 * context is drawn from its own random stream, so the mass numbers of the plant do not move.
 *
 * Root causes with ground truth:
 *   - blade_wear (in every plant, already in the base generator as the Salad L2 night drift):
 *     the night cutter's blade is not changed after its rated life; `blade_hours` keeps rising.
 *   - ONE hidden cause per evaluation plant, chosen by `kind` (default: seed % 3):
 *       supplier_lot         one raw-material lot loses ~2.3 pp more (both shifts, 3-5 days)
 *       operator_changeover  one operator's changeover routine loses ~2.6 pp (only on changeover shifts)
 *       oven_temp            the bakery oven thermostat creeps up; loss grows with the excess temperature
 * The default demo plant (`kind: 'none'`) plants nothing new: it is batch-for-batch the dashboard plant.
 */
export type CauseKind = 'blade_wear' | 'supplier_lot' | 'operator_changeover' | 'oven_temp' | 'fill_temp';
export type CauseVariable = 'operator' | 'supplier_lot' | 'changeover' | 'process_var';
export const HIDDEN_KINDS = ['supplier_lot', 'operator_changeover', 'oven_temp'] as const;

export interface PlantedCause {
  kind: CauseKind;
  line: string;
  shift?: 'day' | 'night';
  /** The context variable(s) an investigator has to name. */
  variables: CauseVariable[];
  /** Lot id or operator name; for process variables the variable's name. */
  value: string;
  label: string;
  batchIds: string[];
  meanExtraPct: number;
}

export interface CasePlant { seed: number; batches: Batch[]; planted: PlantedCause[] }

/**
 * A sabotage order for the "Break the plant yourself" duel (see ./investigator/saboteur.ts).
 * Constrained on purpose: every cause rides on a context variable the plant records, so it is solvable in principle.
 *   supplier_lot         one raw-material lot on `line` loses `magnitudePp` more (both shifts)
 *   operator_changeover  one operator's changeover shifts on `line`/`shift` lose `magnitudePp` more
 *   process_drift        the line's process variable creeps up from `startDay`; loss grows with the excess
 *                        (Bakery L1: oven_temp_c; Dairy L3: fill_temp_c; Salad L2's blade_hours is the background cause)
 * `clue` 0-3 sets how often the shift log of an affected batch carries a hint (0 never, 3 often).
 */
export type SabotageKind = 'supplier_lot' | 'operator_changeover' | 'process_drift';
export interface SabotageSpec {
  kind: SabotageKind;
  line: string;
  shift?: 'day' | 'night';
  /** Lot id or operator name; omitted = the saboteur picks one from the plant. */
  target?: string;
  /** Mean extra unaccounted loss on the affected batches, percentage points of input. */
  magnitudePp: number;
  /** process_drift only: calendar day the drift starts (8-30). */
  startDay?: number;
  clue: 0 | 1 | 2 | 3;
}
export const CLUE_PROB = [0, 0.2, 0.45, 0.8] as const;
export const KIND_LABEL: Record<SabotageKind, string> = {
  supplier_lot: 'Bad supplier lot',
  operator_changeover: "One operator's changeover routine",
  process_drift: 'Process variable drift',
};
export const SABOTAGE_LINES: Record<SabotageKind, string[]> = {
  supplier_lot: ['Bakery L1', 'Salad L2', 'Dairy L3'],
  operator_changeover: ['Bakery L1', 'Salad L2', 'Dairy L3'],
  process_drift: ['Bakery L1', 'Dairy L3'],
};
/** Process-variable drift per line: setpoint, the limit above which loss starts, and how far the drift goes. */
const DRIFT_SPEC: Record<string, { kind: CauseKind; var: string; limit: number; ramp: number }> = {
  'Bakery L1': { kind: 'oven_temp', var: 'oven_temp_c', limit: 220, ramp: 10 },
  'Dairy L3': { kind: 'fill_temp', var: 'fill_temp_c', limit: 6.6, ramp: 2.6 },
};
/** Operators per line and shift (public plant data: the rota is in every batch row). */
export function operatorsOf(line: string, shift: 'day' | 'night'): string[] { return [...(OPERATORS[line]?.[shift] ?? [])]; }

const OPERATORS: Record<string, { day: [string, string]; night: [string, string] }> = {
  'Bakery L1': { day: ['Aylin K.', 'Marco R.'], night: ['Deniz T.', 'Sven H.'] },
  'Salad L2': { day: ['Elif S.', 'Jonas B.'], night: ['Murat A.', 'Lena W.'] },
  'Dairy L3': { day: ['Selin Y.', 'Piotr N.'], night: ['Cem O.', 'Hanna V.'] },
};
const LOT_PREFIX: Record<string, string> = { 'Bakery L1': 'FL', 'Salad L2': 'LT', 'Dairy L3': 'MK' };
const PROCESS_VAR: Record<string, { name: string; unit: string }> = {
  'Bakery L1': { name: 'oven_temp_c', unit: '°C' },
  'Salad L2': { name: 'blade_hours', unit: 'h since blade change' },
  'Dairy L3': { name: 'fill_temp_c', unit: '°C' },
};
export const OVEN_SETPOINT_C = 218;
const OVEN_LIMIT_C = 220;
const OVEN_PP_PER_C = 0.33;
export const BLADE_RATED_HOURS = 48;

const NEUTRAL_NOTES = [
  'Normal run.', 'Handover fine, nothing to report.', 'Scale check OK at start of shift.', 'Short stop for a label roll change.',
  'Line started 10 min late, waiting on packaging film.', 'Cleaning took longer than planned.', 'Metal detector test passed.',
  'Temp worker on packing, slower pace.', 'Good run, target reached.', 'Pallet wrapper jammed once, cleared.',
];
const RED_HERRINGS = [
  'Conveyor belt slipping a bit, maintenance informed.', 'Scale B looked off, recalibrated.', 'Cold room door was left open for a while.',
  'Forklift blocked intake for 20 min.', 'Compressed air pressure dipped twice.', 'New packing crew, a few cases repacked.',
];
const HINTS: Record<CauseKind, string[]> = {
  blade_wear: ['Cut edges look ragged, more fines in the wash water.', 'Asked for a blade change, no spare on night shift.', 'Trim bins overflowing, emptied without weighing.', 'Cutter 2 sounds rough, blade overdue.'],
  supplier_lot: ['Lot {lot} runs wet, hard to hit the weight.', 'Material from lot {lot} behaves differently, more loss at the end of the line.', 'Quality asked about lot {lot}, moisture looks high.'],
  operator_changeover: ['Changeover done fast, skipped the first-off weighing to catch up.', 'Long flush after the changeover to be safe, flush not weighed.', 'Changeover without the checklist, line was needed quickly.'],
  oven_temp: ['Oven zone 3 reads high, crust darker than spec.', 'Loaves light on the check weigher.', 'Thermostat shows {v} °C against a 218 setpoint.'],
  fill_temp: ['Filler product temperature reads {v} °C, foams at the nozzle.', 'Cups under-filled at start-up, product runs warm.', 'Cooling on the buffer tank looks weak.'],
};

const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const r1 = (x: number) => Math.round(x * 10) / 10;
const key = (line: string, day: number, shift: string) => `${line}|${day}|${shift}`;

export function defaultKind(seed: number): CauseKind | 'none' {
  return seed === DEMO_SEED ? 'none' : HIDDEN_KINDS[seed % HIDDEN_KINDS.length];
}

export function generateCasePlant(seed = DEMO_SEED, kind: CauseKind | 'none' = defaultKind(seed), driftMaxPct = DRIFT_MAX_PCT, sabotage?: SabotageSpec): CasePlant {
  const rnd = mulberry32((seed ^ 0x5bd1e995) >>> 0);
  const prodDays: number[] = [];
  for (let day = 0; day < DEMO_DAYS; day++) if (new Date(addDays(DEMO_START, day) + 'T00:00:00Z').getUTCDay() !== 0) prodDays.push(day);
  const shifts = ['day', 'night'] as const;
  const slots = new Map<string, { ctx: BatchContext; extraPct: number; cause?: string; hint?: CauseKind; sabHint?: CauseKind }>();
  const lotsByLine = new Map<string, { id: string; days: number[] }[]>();

  for (const spec of LINES) {
    // Supplier lots: one lot feeds both shifts for 3-5 production days.
    const lots: { id: string; days: number[] }[] = [];
    for (let i = 0; i < prodDays.length; ) {
      const len = 3 + Math.floor(rnd() * 3);
      lots.push({ id: `${LOT_PREFIX[spec.line]}-${1000 + Math.floor(rnd() * 9000)}`, days: prodDays.slice(i, i + len) });
      i += len;
    }
    lotsByLine.set(spec.line, lots);
    const lotOf = new Map<number, string>();
    for (const l of lots) for (const d of l.days) lotOf.set(d, l.id);
    for (const shift of shifts) {
      let op = rnd() < 0.5 ? 0 : 1;
      prodDays.forEach((day, p) => {
        if (rnd() < 0.4) op = 1 - op; // rota in blocks of a few days
        let value: number;
        if (spec.line === 'Bakery L1') value = r1(gauss(rnd, OVEN_SETPOINT_C, 1.2));
        else if (spec.line === 'Dairy L3') value = r1(gauss(rnd, 6, 0.4));
        else {
          // Blades are changed every 6 production days (48 h). The night cutter misses its change from
          // production day 16 (= calendar day 18, where the base generator starts the drift).
          const first = shift === 'day' ? 1 : 4;
          let last = p < first ? first - 6 : first + Math.floor((p - first) / 6) * 6;
          if (shift === 'night' && driftMaxPct > 0 && day >= DRIFT_START_DAY) last = Math.min(last, 10);
          value = r1(Math.max(1, 8 * (p - last) + 4 + (rnd() - 0.5) * 2));
        }
        const r = rnd();
        slots.set(key(spec.line, day, shift), {
          ctx: {
            operator: OPERATORS[spec.line][shift][op],
            supplierLot: lotOf.get(day)!,
            changeover: rnd() < 0.4,
            processVar: { ...PROCESS_VAR[spec.line], value },
            shiftNote: r < 0.12 ? pick(rnd, RED_HERRINGS) : pick(rnd, NEUTRAL_NOTES),
          },
          extraPct: 0,
        });
      });
    }
  }

  const planted: PlantedCause[] = [];
  const hit = new Map<CauseKind, string[]>(); // kind -> slot keys

  // Blade wear: already in the base plant's numbers; here it only gets its context and its hints.
  if (driftMaxPct > 0) {
    const keys = prodDays.filter((d) => d >= DRIFT_START_DAY).map((d) => key('Salad L2', d, 'night'));
    for (const k of keys) slots.get(k)!.hint = 'blade_wear';
    hit.set('blade_wear', keys);
    planted.push({ kind: 'blade_wear', line: 'Salad L2', shift: 'night', variables: ['process_var'], value: 'blade_hours', label: 'Night cutter blade past its rated life (blade wear, trim bins not weighed)', batchIds: [], meanExtraPct: 0 });
  }

  if (kind === 'supplier_lot') {
    const line = rnd() < 0.5 ? 'Bakery L1' : 'Dairy L3';
    const cands = lotsByLine.get(line)!.filter((l) => l.days[0] >= 8 && l.days[0] <= 30 && l.days.length >= 4);
    const lot = cands.length ? pick(rnd, cands) : lotsByLine.get(line)![3];
    const keys = lot.days.flatMap((d) => shifts.map((s) => key(line, d, s)));
    for (const k of keys) Object.assign(slots.get(k)!, { extraPct: Math.max(1.3, gauss(rnd, 2.3, 0.35)), cause: `supplier lot ${lot.id} (high moisture loss)`, hint: 'supplier_lot' as const });
    hit.set('supplier_lot', keys);
    planted.push({ kind, line, variables: ['supplier_lot'], value: lot.id, label: `Supplier lot ${lot.id} loses more mass in process (high moisture)`, batchIds: [], meanExtraPct: 0 });
  } else if (kind === 'operator_changeover') {
    const line = rnd() < 0.5 ? 'Bakery L1' : 'Dairy L3';
    const shift = rnd() < 0.5 ? 'day' : 'night';
    const operator = OPERATORS[line][shift][rnd() < 0.5 ? 0 : 1];
    const own = prodDays.map((d) => key(line, d, shift)).filter((k) => slots.get(k)!.ctx.operator === operator);
    // Make sure the routine shows up often enough to be a pattern (at least 6 changeover shifts).
    for (const k of own) if (own.filter((x) => slots.get(x)!.ctx.changeover).length < 6) slots.get(k)!.ctx.changeover = true;
    const keys = own.filter((k) => slots.get(k)!.ctx.changeover);
    for (const k of keys) Object.assign(slots.get(k)!, { extraPct: Math.max(1.4, gauss(rnd, 2.6, 0.4)), cause: `${operator}'s changeover routine (unweighed flush / first-offs)`, hint: 'operator_changeover' as const });
    hit.set('operator_changeover', keys);
    planted.push({ kind, line, shift, variables: ['operator', 'changeover'], value: operator, label: `${operator}'s changeover routine on ${line} (${shift} shift)`, batchIds: [], meanExtraPct: 0 });
  } else if (kind === 'oven_temp') {
    const line = 'Bakery L1';
    const d0 = 12 + Math.floor(rnd() * 9);
    const keys: string[] = [];
    for (const d of prodDays.filter((x) => x >= d0)) for (const s of shifts) {
      const slot = slots.get(key(line, d, s))!;
      const value = r1(slot.ctx.processVar.value + ((d - d0) / (DEMO_DAYS - 1 - d0)) * 10);
      slot.ctx.processVar = { ...slot.ctx.processVar, value };
      const extra = Math.max(0, value - OVEN_LIMIT_C) * OVEN_PP_PER_C;
      if (extra > 0) { Object.assign(slot, { extraPct: extra, cause: 'oven thermostat drift (over-bake)' }); if (extra > 1) { slot.hint = 'oven_temp'; keys.push(key(line, d, s)); } }
    }
    hit.set('oven_temp', keys);
    planted.push({ kind, line, variables: ['process_var'], value: 'oven_temp_c', label: 'Oven thermostat drifting above its setpoint (over-bake loss)', batchIds: [], meanExtraPct: 0 });
  }

  // Shift log: affected shifts sometimes say something useful; a few unaffected ones mislead.
  for (const s of slots.values()) {
    if (s.hint && rnd() < 0.45) s.ctx.shiftNote = pick(rnd, HINTS[s.hint]).replace('{lot}', s.ctx.supplierLot).replace('{v}', String(s.ctx.processVar.value));
  }

  // Sabotage (duel plants only): its own random stream, so nothing above moves.
  if (sabotage) {
    const sr = mulberry32((seed ^ 0x2545f491) >>> 0);
    const c = applySabotage(sabotage, sr, { slots, lotsByLine, prodDays, shifts, hit });
    planted.push(c);
    const p = CLUE_PROB[Math.max(0, Math.min(3, sabotage.clue))];
    for (const s of slots.values()) {
      if (s.sabHint && sr() < p) s.ctx.shiftNote = pick(sr, HINTS[s.sabHint]).replace('{lot}', s.ctx.supplierLot).replace('{v}', String(s.ctx.processVar.value));
    }
  }

  const idOf = new Map<string, string>();
  const batches = generateDemoBatches(seed, driftMaxPct, (slot: BatchSlot) => {
    const k = key(slot.line, slot.day, slot.shift);
    idOf.set(k, batchId(slot.line, slot.date, slot.shift));
    const s = slots.get(k);
    return s ? { ctx: s.ctx, extraPct: s.extraPct, cause: s.cause } : undefined;
  });
  for (const c of planted) {
    const keys = hit.get(c.kind) ?? [];
    c.batchIds = keys.map((k) => idOf.get(k)!).filter(Boolean);
    const extras = keys.map((k) => slots.get(k)!.extraPct);
    c.meanExtraPct = c.kind === 'blade_wear' ? r1(driftMaxPct / 2) : r1(extras.reduce((a, b) => a + b, 0) / Math.max(1, extras.length));
  }
  return { seed, batches, planted };
}

type Slot = { ctx: BatchContext; extraPct: number; cause?: string; hint?: CauseKind; sabHint?: CauseKind };

/** Plants one sabotage order into the slot map. Throws on an order the plant cannot carry. */
function applySabotage(sp: SabotageSpec, sr: () => number, p: { slots: Map<string, Slot>; lotsByLine: Map<string, { id: string; days: number[] }[]>; prodDays: number[]; shifts: readonly ('day' | 'night')[]; hit: Map<CauseKind, string[]> }): PlantedCause {
  const { slots, lotsByLine, prodDays, shifts, hit } = p;
  if (!SABOTAGE_LINES[sp.kind]?.includes(sp.line)) throw new Error(`Sabotage ${sp.kind} is not possible on ${sp.line}`);
  const mag = Math.max(0.2, Math.min(5, Number(sp.magnitudePp) || 0));
  const extraOf = () => Math.max(0.35 * mag, gauss(sr, mag, 0.15 * mag));
  const line = sp.line;
  if (sp.kind === 'supplier_lot') {
    const lots = lotsByLine.get(line)!;
    const cands = lots.filter((l) => l.days.length >= 3 && l.days[0] >= 3);
    const lot = (sp.target && lots.find((l) => l.id === sp.target)) || pick(sr, cands.length ? cands : lots);
    const keys = lot.days.flatMap((d) => shifts.map((s) => key(line, d, s)));
    for (const k of keys) Object.assign(slots.get(k)!, { extraPct: slots.get(k)!.extraPct + extraOf(), cause: `sabotage: supplier lot ${lot.id}`, sabHint: 'supplier_lot' as const });
    hit.set('supplier_lot', keys);
    return { kind: 'supplier_lot', line, variables: ['supplier_lot'], value: lot.id, label: `Supplier lot ${lot.id} on ${line} loses ${mag} pp more`, batchIds: [], meanExtraPct: 0 };
  }
  if (sp.kind === 'operator_changeover') {
    const shift = sp.shift ?? (sr() < 0.5 ? 'day' : 'night');
    const ops = OPERATORS[line][shift];
    const operator = sp.target && ops.includes(sp.target) ? sp.target : pick(sr, ops);
    const own = prodDays.map((d) => key(line, d, shift)).filter((k) => slots.get(k)!.ctx.operator === operator);
    for (const k of own) if (own.filter((x) => slots.get(x)!.ctx.changeover).length < 6) slots.get(k)!.ctx.changeover = true;
    const keys = own.filter((k) => slots.get(k)!.ctx.changeover);
    for (const k of keys) Object.assign(slots.get(k)!, { extraPct: slots.get(k)!.extraPct + extraOf(), cause: `sabotage: ${operator}'s changeover routine`, sabHint: 'operator_changeover' as const });
    hit.set('operator_changeover', keys);
    return { kind: 'operator_changeover', line, shift, variables: ['operator', 'changeover'], value: operator, label: `${operator}'s changeover routine on ${line} (${shift} shift) loses ${mag} pp more`, batchIds: [], meanExtraPct: 0 };
  }
  const ds = DRIFT_SPEC[line];
  const d0 = Math.max(8, Math.min(30, Math.round(sp.startDay ?? 12 + Math.floor(sr() * 12))));
  const keys: string[] = [];
  const setpoint = line === 'Bakery L1' ? OVEN_SETPOINT_C : 6;
  // Loss per unit above the limit, scaled so the affected batches lose `mag` pp on average.
  const perUnit = (2 * mag) / Math.max(0.1, setpoint + ds.ramp - ds.limit);
  for (const d of prodDays.filter((x) => x >= d0)) for (const s of shifts) {
    const slot = slots.get(key(line, d, s))!;
    const value = r1(slot.ctx.processVar.value + ((d - d0) / Math.max(1, DEMO_DAYS - 1 - d0)) * ds.ramp);
    slot.ctx.processVar = { ...slot.ctx.processVar, value };
    const extra = Math.max(0, value - ds.limit) * perUnit;
    if (extra > 0) {
      Object.assign(slot, { extraPct: slot.extraPct + extra, cause: `sabotage: ${ds.var} drift` });
      if (extra > 0.3 * mag) { slot.sabHint = ds.kind; keys.push(key(line, d, s)); }
    }
  }
  hit.set(ds.kind, keys);
  return { kind: ds.kind, line, variables: ['process_var'], value: ds.var, label: `${ds.var} on ${line} drifting up from day ${d0}`, batchIds: [], meanExtraPct: 0 };
}

/** The cause an investigator is scored against on an evaluation plant (the hidden one). */
export function hiddenCause(plant: CasePlant): PlantedCause | undefined {
  return plant.planted.find((c) => c.kind !== 'blade_wear');
}
