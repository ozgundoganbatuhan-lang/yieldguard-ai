import { mulberry32, pick } from '../rng.js';
import { generateCasePlant, operatorsOf, SABOTAGE_LINES, KIND_LABEL, type CasePlant, type SabotageKind, type SabotageSpec } from '../rootCauses.js';

/**
 * "Break the plant yourself": a judge (or the seeded saboteur below) writes one hidden cause into a fresh
 * synthetic plant. The order is sealed with a SHA-256 hash commitment BEFORE the detective runs and revealed
 * after it, so anyone can check that the answer key was not changed after the fact.
 *
 * The saboteur here is a seeded random generator, not a language model: no API call, no cost.
 */
export type { SabotageSpec, SabotageKind } from '../rootCauses.js';

export const SABOTAGE_KINDS: SabotageKind[] = ['supplier_lot', 'operator_changeover', 'process_drift'];
export { KIND_LABEL } from '../rootCauses.js';
/** Magnitudes the saboteur draws from (pp of input on the affected batches). */
export const MAGNITUDES = [0.6, 1.0, 1.5, 2.0, 2.5] as const;

/** The seeded saboteur: draws a solvable order (kind, line, shift, size, clue level) from a seed. */
export function randomSabotage(seed: number): SabotageSpec {
  const r = mulberry32((seed ^ 0x51ab07e) >>> 0);
  const kind = pick(r, SABOTAGE_KINDS);
  const line = pick(r, SABOTAGE_LINES[kind]);
  const shift = r() < 0.5 ? 'day' : 'night';
  const magnitudePp = pick(r, MAGNITUDES);
  const clue = Math.floor(r() * 4) as 0 | 1 | 2 | 3;
  const spec: SabotageSpec = { kind, line, magnitudePp, clue };
  if (kind === 'operator_changeover') { spec.shift = shift; spec.target = pick(r, operatorsOf(line, shift)); }
  if (kind === 'process_drift') spec.startDay = 10 + Math.floor(r() * 16);
  return spec;
}

/** Validates and normalises an order typed into the judge's form. Returns an error string for an impossible one. */
export function normaliseSpec(raw: Partial<SabotageSpec>): SabotageSpec | string {
  const kind = raw.kind as SabotageKind;
  if (!SABOTAGE_KINDS.includes(kind)) return 'Pick a kind of sabotage.';
  const line = String(raw.line ?? '');
  if (!SABOTAGE_LINES[kind].includes(line)) return `${KIND_LABEL[kind]} is not possible on ${line || 'that line'} (allowed: ${SABOTAGE_LINES[kind].join(', ')}).`;
  const magnitudePp = Math.round(Number(raw.magnitudePp) * 10) / 10;
  if (!(magnitudePp >= 0.3 && magnitudePp <= 4)) return 'Size must be between 0.3 and 4 percentage points.';
  const clue = Math.max(0, Math.min(3, Math.round(Number(raw.clue ?? 2)))) as 0 | 1 | 2 | 3;
  const spec: SabotageSpec = { kind, line, magnitudePp, clue };
  if (kind === 'operator_changeover') {
    const shift = raw.shift === 'night' ? 'night' : 'day';
    spec.shift = shift;
    if (raw.target && !operatorsOf(line, shift).includes(raw.target)) return `${raw.target} does not work the ${shift} shift on ${line}.`;
    spec.target = raw.target || operatorsOf(line, shift)[0];
  }
  if (kind === 'supplier_lot' && raw.target) spec.target = String(raw.target);
  if (kind === 'process_drift') spec.startDay = Math.max(8, Math.min(30, Math.round(Number(raw.startDay ?? 16))));
  return spec;
}

/** The duel plant: the seed's base plant (with its background blade-wear drift) plus the sealed order, nothing else. */
export function sabotagedPlant(seed: number, spec: SabotageSpec): CasePlant {
  return generateCasePlant(seed, 'none', undefined, spec);
}

// ---------- the seal: a SHA-256 hash commitment ----------
/** Canonical JSON: object keys sorted at every level, no whitespace. Same object → same bytes → same hash. */
export function canonical(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canonical).join(',')}]`;
  if (x && typeof x === 'object') return `{${Object.keys(x as object).sort().filter((k) => (x as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical((x as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(x);
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface Seal {
  /** Shown before the investigation. */
  commitment: string;
  /** Revealed after it: the exact bytes that were hashed. */
  payload: string;
  seed: number;
  spec: SabotageSpec;
  nonce: string;
}

export function newNonce(): string {
  const b = new Uint8Array(16);
  globalThis.crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** Seals an order. The 128-bit nonce stops anyone from guessing the small order space by hashing every option. */
export async function seal(seed: number, spec: SabotageSpec, nonce = newNonce()): Promise<Seal> {
  const payload = canonical({ v: 1, game: 'yieldguard-break-the-plant', seed, sabotage: spec, nonce });
  return { commitment: await sha256Hex(payload), payload, seed, spec, nonce };
}

/** Anyone can re-check a revealed seal: hash the payload, compare, and read the order back out of it. */
export async function verifySeal(commitment: string, payload: string): Promise<{ ok: boolean; seed?: number; spec?: SabotageSpec }> {
  const ok = (await sha256Hex(payload)) === commitment.toLowerCase();
  if (!ok) return { ok };
  try {
    const p = JSON.parse(payload) as { seed: number; sabotage: SabotageSpec };
    return { ok, seed: p.seed, spec: p.sabotage };
  } catch { return { ok: false }; }
}
