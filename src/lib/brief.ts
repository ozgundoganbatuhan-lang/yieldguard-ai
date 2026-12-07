import type { Analysis } from './analyze.js';
import { CATEGORY_INFO, DESTINATIONS } from './routing.js';

/** Compact summary sent to the LLM: totals and the top recommendations (their texts name lines and shifts). Batch rows are never sent. */
export interface BriefInput {
  periodDays: number;
  batches: number;
  inputProcessedTonnes: number;
  unaccountedPct: number;
  flagged: number;
  costAtRiskEur: number;
  divertibleKgPerMonth: number;
  topCategories: { label: string; kgPerMonth: number; destination: string }[];
  recommendations: { title: string; detail: string; kgPerMonth: number; eurPerMonth: number }[];
}

export function toBriefInput(a: Analysis): BriefInput {
  const pm = 30 / a.periodDays;
  return {
    periodDays: Math.round(a.periodDays),
    batches: a.totals.batches,
    inputProcessedTonnes: +(a.totals.inputKg / 1000).toFixed(1),
    unaccountedPct: +a.totals.unaccountedPct.toFixed(2),
    flagged: a.totals.flagged,
    costAtRiskEur: Math.round(a.totals.costAtRiskEur),
    divertibleKgPerMonth: Math.round(a.totals.divertibleKg * pm),
    topCategories: a.byCategory.slice(0, 5).map((c) => ({ label: CATEGORY_INFO[c.category].label, kgPerMonth: Math.round(c.kg * pm), destination: DESTINATIONS[c.route].label })),
    recommendations: a.recommendations.slice(0, 5).map((r) => ({ title: r.title, detail: r.detail, kgPerMonth: Math.round(r.kgPerMonth), eurPerMonth: Math.round(r.eurPerMonth) })),
  };
}

const n = (x: number) => Math.round(x).toLocaleString('en-US');

/** Deterministic brief: always available, no network, same input -> same text. */
export function deterministicBrief(b: BriefInput): string {
  const lines = [
    `Shift brief — last ${b.periodDays} days, ${b.batches} batches, ${b.inputProcessedTonnes} t processed.`,
    `${b.unaccountedPct}% of input is not explained by product, recorded waste or normal process loss. ${b.flagged} batches flagged; €${n(b.costAtRiskEur)} of material lost on them.`,
    '',
    'Do first:',
    ...b.recommendations.slice(0, 3).map((r, i) => `${i + 1}. ${r.title}${r.kgPerMonth ? ` (~${n(r.kgPerMonth)} kg/month)` : ''}.`),
    '',
    `Routing: ${n(b.divertibleKgPerMonth)} kg/month of recorded waste can go to donation, feed or digestion instead of landfill.`,
  ];
  return lines.join('\n');
}

export const SYSTEM_PROMPT = `You are a food-plant waste engineer writing a shift-handover brief for a production supervisor.
Use ONLY the numbers in the JSON you are given; never invent figures, equipment or names. inputProcessedTonnes is throughput, not loss; the loss is unaccountedPct of it.
Write plain text, hard limit 130 words: one sentence on the situation, then "Do first:" with 3 numbered actions ordered by the food recovery hierarchy (prevent > feed people > feed animals > digestion/compost > landfill), each with its kg/month impact where given. End with one sentence on what to measure next shift. No markdown headings, no emojis.`;

/** Why the rule-based brief was shown instead of the model's. */
export type FallbackReason = 'no_key' | 'limit' | 'model_error' | 'unreachable';
export interface BriefResult { source: string; text: string; note?: string; reason?: FallbackReason }

/**
 * Label shown next to the brief. A fallback is never silent: when the model was tried
 * and failed, the label says "rules (model error)" instead of looking like a normal run.
 */
export function briefSourceLabel(b: BriefResult): { text: string; warn: boolean } {
  const note = b.note ? ` · ${b.note}` : '';
  if (b.reason === 'model_error') return { text: `Source: rules (model error)${note}`, warn: true };
  if (b.reason === 'unreachable') return { text: `Source: rules (API not reachable)${note}`, warn: true };
  return { text: `Source: ${b.source}${note}`, warn: false };
}
