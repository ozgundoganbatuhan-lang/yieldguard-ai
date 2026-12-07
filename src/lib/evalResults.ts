/**
 * Result of `npm run eval:seeds`: the detector on 100 other seeded synthetic plants
 * (seeds 1000-1099), full detector vs a plain per-batch tolerance threshold.
 * tests/demo.test.ts recomputes the sweep and fails if these numbers drift from the code.
 */
export const SEED_SWEEP = {
  seeds: 100,
  full: { mean: 0.945, min: 0.842 },
  toleranceOnly: { mean: 0.775, min: 0.667 },
};

/** Live mode (no look-ahead, src/lib/live.ts) on the same 100 plants, from `npm run eval:live` (docs/live-eval.json). */
export const LIVE_SWEEP = { seeds: 100, mean: 0.919, min: 0.667, falseAlarmsPerPlant: 2.76 };

/**
 * Note classifier with the optional Claude Haiku reader, from `npx tsx scripts/eval-notes.ts report`.
 * The Haiku answers are cached in tests/fixtures/haiku-notes.json (13 API calls in total, made once
 * on 2026-12-04); tests/noteEval.test.ts replays the cache offline and fails if these numbers drift.
 * The rules-only numbers are computed live in the browser (classifier.ts), not stored here.
 *
 * rulesHaiku: Haiku reads every note; unsafe = lexicon OR Haiku (a strong lexicon hit is never cleared).
 * rulesHaikuReviewOnly: what the app button does; Haiku reads only the notes queued for review.
 * haikuAlone: for reference; it misses one unsafe note that the lexicon catches.
 */
export const NOTE_LLM_EVAL = {
  model: 'claude-haiku-5-5',
  apiCalls: 13,
  heldout: {
    n: 100,
    unsafe: 16,
    rulesHaiku: { correct: 92, unsafeCaught: 16, unsafeFalseAlarms: 7, toReview: 14 },
    rulesHaikuReviewOnly: { correct: 91, unsafeCaught: 16, unsafeFalseAlarms: 5, toReview: 9 },
    haikuAlone: { correct: 96, unsafeCaught: 15, unsafeFalseAlarms: 2 },
  },
  /** Development set: the lexicon was written while looking at these 64 notes. */
  old64: {
    n: 64,
    unsafe: 8,
    rulesHaiku: { correct: 61, unsafeCaught: 8, unsafeFalseAlarms: 3, toReview: 7 },
    rulesHaikuReviewOnly: { correct: 63, unsafeCaught: 8, unsafeFalseAlarms: 1, toReview: 5 },
    haikuAlone: { correct: 61, unsafeCaught: 8, unsafeFalseAlarms: 3 },
  },
};
