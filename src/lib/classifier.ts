import type { WasteCategory } from './types.js';
import { CATEGORIES, makeNote, type PhraseSplit } from './notes.js';
import { mulberry32 } from './rng.js';
import { HANDWRITTEN_NOTES } from './handwritten.js';
import { ruleClassify } from './noteRules.js';
import { HELDOUT_NOTES } from './heldout.js';

/**
 * Multinomial Naive Bayes over unigrams + bigrams, trained in the browser in a
 * few milliseconds. Small, inspectable, no network, no GPU — runs on a line PC.
 */
export interface NBModel {
  classes: WasteCategory[];
  logPrior: Record<string, number>;
  logLik: Record<string, Map<string, number>>;
  logUnseen: Record<string, number>;
  vocabSize: number;
}

export interface Prediction {
  category: WasteCategory;
  confidence: number;
  probs: Record<WasteCategory, number>;
}

export function tokenize(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1);
  const grams = [...words];
  for (let i = 0; i < words.length - 1; i++) grams.push(words[i] + '_' + words[i + 1]);
  return grams;
}

export function train(samples: { text: string; label: WasteCategory }[], alpha = 0.5): NBModel {
  const classes = [...CATEGORIES];
  const counts: Record<string, Map<string, number>> = {};
  const totals: Record<string, number> = {};
  const docs: Record<string, number> = {};
  const vocab = new Set<string>();
  for (const c of classes) { counts[c] = new Map(); totals[c] = 0; docs[c] = 0; }
  for (const s of samples) {
    docs[s.label]++;
    for (const t of tokenize(s.text)) {
      vocab.add(t);
      counts[s.label].set(t, (counts[s.label].get(t) ?? 0) + 1);
      totals[s.label]++;
    }
  }
  const V = vocab.size;
  const logPrior: Record<string, number> = {};
  const logLik: Record<string, Map<string, number>> = {};
  const logUnseen: Record<string, number> = {};
  for (const c of classes) {
    logPrior[c] = Math.log((docs[c] + 1) / (samples.length + classes.length));
    const denom = totals[c] + alpha * V;
    const m = new Map<string, number>();
    for (const [t, n] of counts[c]) m.set(t, Math.log((n + alpha) / denom));
    logLik[c] = m;
    logUnseen[c] = Math.log(alpha / denom);
  }
  return { classes, logPrior, logLik, logUnseen, vocabSize: V };
}

export function predict(model: NBModel, text: string): Prediction {
  const toks = tokenize(text);
  const scores: number[] = model.classes.map((c) => {
    let s = model.logPrior[c];
    for (const t of toks) s += model.logLik[c].get(t) ?? model.logUnseen[c];
    return s;
  });
  const max = Math.max(...scores);
  const exps = scores.map((s) => Math.exp(s - max));
  const Z = exps.reduce((a, b) => a + b, 0);
  const probs = {} as Record<WasteCategory, number>;
  model.classes.forEach((c, i) => (probs[c] = exps[i] / Z));
  let best = 0;
  for (let i = 1; i < scores.length; i++) if (scores[i] > scores[best]) best = i;
  return { category: model.classes[best], confidence: probs[model.classes[best]], probs };
}

/** Labelled synthetic corpus of operator notes. */
export function makeCorpus(seed: number, perClass: number, split: PhraseSplit = 'all'): { text: string; label: WasteCategory }[] {
  const rnd = mulberry32(seed);
  const out: { text: string; label: WasteCategory }[] = [];
  for (const c of CATEGORIES) for (let i = 0; i < perClass; i++) out.push({ text: makeNote(rnd, c, true, split), label: c });
  return out;
}

export function evaluate(model: NBModel, test: { text: string; label: WasteCategory }[]) {
  let ok = 0;
  const confusion: Record<string, Record<string, number>> = {};
  for (const s of test) {
    const p = predict(model, s.text).category;
    if (p === s.label) ok++;
    confusion[s.label] ??= {};
    confusion[s.label][p] = (confusion[s.label][p] ?? 0) + 1;
  }
  return { accuracy: ok / test.length, n: test.length, confusion };
}

/** Which layer decided a note. */
export type NoteSource = 'rules' | 'nb' | 'llm' | 'rules+llm';

export interface NoteDecision {
  category: WasteCategory;
  /** Display confidence. For rule decisions this is a fixed band, not a calibrated probability. */
  confidence: number;
  needsReview: boolean;
  source: NoteSource;
  /** Hazard signal from the food-safety lexicon (see noteRules.ts). */
  unsafeSignal: 'strong' | 'weak' | null;
  /** Lexicon entries that matched, for the audit trail. */
  matched: string[];
}

/**
 * Hybrid note classifier used by the app: food-safety lexicon first, Naive Bayes as the fallback
 * when no lexicon entry matches.
 *
 * Safety asymmetry: a strong hazard hit is always `unsafe`. A weak hazard hint, or a Naive Bayes
 * guess of `unsafe`, also goes to `unsafe` but is flagged for review. Anything the lexicon is
 * unsure about is flagged for review.
 */
const memo = new WeakMap<NBModel, Map<string, NoteDecision>>();
export function classifyNote(model: NBModel, text: string, reviewBelow = 0.6): NoteDecision {
  // Operators repeat themselves: remember the decision per note text.
  let m = memo.get(model);
  if (!m) memo.set(model, (m = new Map()));
  const key = `${reviewBelow}|${text}`;
  let d = m.get(key);
  if (!d) m.set(key, (d = decideNote(model, text, reviewBelow)));
  return d;
}

function decideNote(model: NBModel, text: string, reviewBelow: number): NoteDecision {
  const rule = ruleClassify(text);
  if (rule.category) {
    const confidence = rule.unsafeSignal === 'strong' ? 0.95 : rule.uncertain ? 0.55 : 0.85;
    return { category: rule.category, confidence, needsReview: rule.uncertain || confidence < reviewBelow, source: 'rules', unsafeSignal: rule.unsafeSignal, matched: rule.matched };
  }
  const p = predict(model, text);
  // Outside the lexicon the template-trained model is weak (34 % on hand-written notes), so its
  // guess is only acted on without a person when it is a near-certain template match.
  const NB_ACT_ALONE = 0.9;
  return { category: p.category, confidence: p.confidence, needsReview: p.confidence < Math.max(reviewBelow, NB_ACT_ALONE), source: 'nb', unsafeSignal: null, matched: [] };
}

export interface NoteSetEval {
  n: number;
  correct: number;
  accuracy: number;
  unsafeTotal: number;
  unsafeCaught: number;
  unsafeRecall: number;
  /** Notes predicted `unsafe` that are not (the price of the safety asymmetry). */
  unsafeFalseAlarms: number;
  /** Unsafe notes sent to a people or animal route (donate / feed). The error that matters most. */
  dangerousMisroutes: number;
  toReview: number;
  confusion: Record<string, Record<string, number>>;
}

const EDIBLE_ROUTE: WasteCategory[] = ['overproduction', 'off_spec', 'packaging', 'trim_peel'];

/** Score any note->category function on a labelled set, with unsafe recall reported separately. */
export function scoreNotes(notes: { text: string; label: WasteCategory }[], decide: (text: string) => { category: WasteCategory; needsReview?: boolean }): NoteSetEval {
  const e: NoteSetEval = { n: notes.length, correct: 0, accuracy: 0, unsafeTotal: 0, unsafeCaught: 0, unsafeRecall: 0, unsafeFalseAlarms: 0, dangerousMisroutes: 0, toReview: 0, confusion: {} };
  for (const s of notes) {
    const d = decide(s.text);
    if (d.category === s.label) e.correct++;
    if (d.needsReview) e.toReview++;
    if (s.label === 'unsafe') {
      e.unsafeTotal++;
      if (d.category === 'unsafe') e.unsafeCaught++;
      else if (EDIBLE_ROUTE.includes(d.category)) e.dangerousMisroutes++;
    } else if (d.category === 'unsafe') e.unsafeFalseAlarms++;
    e.confusion[s.label] ??= {};
    e.confusion[s.label][d.category] = (e.confusion[s.label][d.category] ?? 0) + 1;
  }
  e.accuracy = e.n ? e.correct / e.n : 0;
  e.unsafeRecall = e.unsafeTotal ? e.unsafeCaught / e.unsafeTotal : 0;
  return e;
}

type Eval = ReturnType<typeof evaluate>;
export interface HandwrittenEval extends Eval {
  /** Notes the model would act on by itself (confidence at or above the review threshold) and how many of those are right. */
  confident: number;
  confidentCorrect: number;
  /** Notes sent to the human review queue (confidence below the threshold). */
  toReview: number;
}

/** Score the production model on the hand-written, off-template notes (src/lib/handwritten.ts). */
export function evaluateHandwritten(model: NBModel, reviewBelow = 0.6): HandwrittenEval {
  const base = evaluate(model, HANDWRITTEN_NOTES);
  let confident = 0, confidentCorrect = 0;
  for (const s of HANDWRITTEN_NOTES) {
    const p = predict(model, s.text);
    if (p.confidence >= reviewBelow) { confident++; if (p.category === s.label) confidentCorrect++; }
  }
  return { ...base, confident, confidentCorrect, toReview: HANDWRITTEN_NOTES.length - confident };
}

let cached: { model: NBModel; holdout: Eval; unseen: Eval; handwritten: HandwrittenEval; hybridOld: NoteSetEval; hybridHeldout: NoteSetEval; nbHeldout: NoteSetEval } | null = null;
/**
 * Production model: trained on all phrasings (seed 1).
 * holdout: independent samples (seed 2) — in-distribution accuracy.
 * unseen: a separate model trained WITHOUT a quarter of the phrasings, tested only on
 * those — an honest estimate of how it copes with notes written in new words.
 * handwritten: the Naive Bayes model ALONE on the 64 hand-written notes (the old 34 % baseline).
 * hybridOld: lexicon + Naive Bayes on the same 64 notes. A development score: the lexicon was
 * written while looking at them.
 * hybridHeldout / nbHeldout: the same two classifiers on the frozen held-out set (heldout.ts).
 */
export function defaultModel() {
  if (!cached) {
    const model = train(makeCorpus(1, 120));
    const probe = train(makeCorpus(1, 120, 'train'));
    const hybrid = (t: string) => classifyNote(model, t);
    const nb = (t: string) => { const p = predict(model, t); return { category: p.category, needsReview: p.confidence < 0.6 }; };
    cached = {
      model,
      holdout: evaluate(model, makeCorpus(2, 60)),
      unseen: evaluate(probe, makeCorpus(3, 60, 'test')),
      handwritten: evaluateHandwritten(model),
      hybridOld: scoreNotes(HANDWRITTEN_NOTES, hybrid),
      hybridHeldout: scoreNotes(HELDOUT_NOTES, hybrid),
      nbHeldout: scoreNotes(HELDOUT_NOTES, nb),
    };
  }
  return cached;
}
