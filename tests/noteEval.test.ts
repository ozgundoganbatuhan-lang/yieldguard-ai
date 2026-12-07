import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { classifyNote, defaultModel, scoreNotes } from '../src/lib/classifier';
import { combineWithLlm, NOTE_SYSTEM_PROMPT, type LlmLabel } from '../src/lib/noteLlm';
import { HANDWRITTEN_NOTES } from '../src/lib/handwritten';
import { HELDOUT_NOTES } from '../src/lib/heldout';
import { NOTE_POOLS, CATEGORIES } from '../src/lib/notes';
import { NOTE_LLM_EVAL } from '../src/lib/evalResults';

/**
 * The numbers quoted in the model card, README, SUBMISSION and the video. This file replays
 * the cached Claude Haiku answers (tests/fixtures/haiku-notes.json); it makes no network call.
 */
const m = defaultModel();
const cache = JSON.parse(readFileSync(new URL('./fixtures/haiku-notes.json', import.meta.url), 'utf8')) as { model: string; apiCalls: number; labels: Record<string, Record<string, LlmLabel>> };
const promptId = createHash('sha256').update(NOTE_SYSTEM_PROMPT).digest('hex').slice(0, 12);
const labels = cache.labels[promptId] ?? {};
const hybrid = (t: string) => classifyNote(m.model, t);

describe('note classifier: honest evaluation', () => {
  it('the held-out set is frozen: 100 notes, 16 unsafe, 12 per other stream, not template text, no overlap with the old 64', () => {
    expect(HELDOUT_NOTES).toHaveLength(100);
    for (const c of CATEGORIES) expect(HELDOUT_NOTES.filter((n) => n.label === c)).toHaveLength(c === 'unsafe' ? 16 : 12);
    expect(createHash('sha256').update(JSON.stringify(HELDOUT_NOTES)).digest('hex')).toBe('2c34abddb8e39591fbe956d6251c1566da7c5a5912f63fb58de4580f04d0d22c');
    const templates = Object.values(NOTE_POOLS).flatMap((p) => p.core).map((t) => t.toLowerCase());
    for (const n of HELDOUT_NOTES) expect(templates.some((t) => n.text.toLowerCase().includes(t))).toBe(false);
    const old = new Set(HANDWRITTEN_NOTES.map((n) => n.text.toLowerCase()));
    expect(HELDOUT_NOTES.filter((n) => old.has(n.text.toLowerCase()))).toHaveLength(0);
  });

  it('rules only, held-out: 89 % and every unsafe note caught; Naive Bayes alone: 38 % and 6 of 16', () => {
    const h = m.hybridHeldout;
    expect([h.correct, h.n, h.unsafeCaught, h.unsafeTotal, h.unsafeFalseAlarms, h.dangerousMisroutes, h.toReview]).toEqual([89, 100, 16, 16, 6, 0, 19]);
    expect([m.nbHeldout.correct, m.nbHeldout.unsafeCaught, m.nbHeldout.dangerousMisroutes]).toEqual([38, 6, 4]);
  });

  it('rules only, old 64 (development set, the lexicon was written while viewing it): 64 of 64, unsafe 8 of 8', () => {
    const o = m.hybridOld;
    expect([o.correct, o.n, o.unsafeCaught, o.unsafeTotal, o.unsafeFalseAlarms]).toEqual([64, 64, 8, 8, 0]);
  });

  it('the cached Haiku answers cover every note of both sets, for the prompt that ships', () => {
    expect(cache.model).toBe(NOTE_LLM_EVAL.model);
    expect(cache.apiCalls).toBe(NOTE_LLM_EVAL.apiCalls);
    expect(cache.apiCalls).toBeLessThanOrEqual(200);
    for (const n of [...HELDOUT_NOTES, ...HANDWRITTEN_NOTES]) expect(labels[n.text], n.text).toBeDefined();
  });

  it.each([
    ['heldout', HELDOUT_NOTES, NOTE_LLM_EVAL.heldout],
    ['old64', HANDWRITTEN_NOTES, NOTE_LLM_EVAL.old64],
  ] as const)('rules + Haiku on %s matches the published numbers (replayed offline)', (_name, notes, pub) => {
    const all = scoreNotes(notes, (t) => combineWithLlm(hybrid(t), labels[t]));
    const reviewOnly = scoreNotes(notes, (t) => { const d = hybrid(t); return d.needsReview ? combineWithLlm(d, labels[t]) : d; });
    const alone = scoreNotes(notes, (t) => ({ category: labels[t].category }));
    expect([all.n, all.unsafeTotal]).toEqual([pub.n, pub.unsafe]);
    expect({ correct: all.correct, unsafeCaught: all.unsafeCaught, unsafeFalseAlarms: all.unsafeFalseAlarms, toReview: all.toReview }).toEqual(pub.rulesHaiku);
    expect({ correct: reviewOnly.correct, unsafeCaught: reviewOnly.unsafeCaught, unsafeFalseAlarms: reviewOnly.unsafeFalseAlarms, toReview: reviewOnly.toReview }).toEqual(pub.rulesHaikuReviewOnly);
    expect({ correct: alone.correct, unsafeCaught: alone.unsafeCaught, unsafeFalseAlarms: alone.unsafeFalseAlarms }).toEqual(pub.haikuAlone);
    // The safety property we care about most: no unsafe note is sent to a people or animal route.
    expect(all.dangerousMisroutes).toBe(0);
    expect(reviewOnly.dangerousMisroutes).toBe(0);
  });
});
