import { describe, it, expect } from 'vitest';
import { defaultModel, predict, tokenize } from '../src/lib/classifier';
import { HANDWRITTEN_NOTES } from '../src/lib/handwritten';
import { NOTE_POOLS, CATEGORIES } from '../src/lib/notes';
import { CATEGORY_INFO } from '../src/lib/routing';

describe('waste-note classifier', () => {
  const { model, holdout, unseen, handwritten } = defaultModel();

  it('tokenizes with bigrams and normalises &', () => {
    expect(tokenize('Peel & ends')).toEqual(['peel', 'and', 'ends', 'peel_and', 'and_ends']);
  });

  it('is accurate on held-out notes and clearly better than chance on unseen phrasing', () => {
    expect(holdout.accuracy).toBeGreaterThan(0.95);
    expect(unseen.accuracy).toBeGreaterThan(0.4); // chance = 1/8
  });

  it('Naive Bayes alone is scored on 64 hand-written notes that are not in the template pools (8 per stream)', () => {
    expect(HANDWRITTEN_NOTES).toHaveLength(64);
    for (const c of CATEGORIES) expect(HANDWRITTEN_NOTES.filter((n) => n.label === c)).toHaveLength(8);
    const templates = Object.values(NOTE_POOLS).flatMap((p) => p.core).map((t) => t.toLowerCase());
    for (const n of HANDWRITTEN_NOTES) expect(templates.some((t) => n.text.toLowerCase().includes(t))).toBe(false);
    expect(handwritten.n).toBe(64);
    // History baseline: the template-trained Naive Bayes model ALONE is weak here (this is the
    // "34 %" the docs still quote as the starting point). The hybrid is tested in noteEval.test.ts.
    expect(handwritten.accuracy).toBeGreaterThan(0.125);
    expect(Math.round(handwritten.accuracy * 100)).toBe(34);
    expect([handwritten.toReview, handwritten.confident, handwritten.confidentCorrect]).toEqual([36, 28, 13]);
  });

  it.each([
    ['surplus loaves still in date', 'overproduction'],
    ['TANK LEAK mopped up', 'spillage'],
    ['metal detector reject - QA destroy', 'unsafe'],
    ['torn film, food ok inside', 'packaging'],
    ['line flush at changeover', 'changeover'],
  ])('classifies "%s" as %s', (note, cat) => {
    expect(predict(model, note).category).toBe(cat);
  });

  it('is unsure about vague notes (they go to human review)', () => {
    expect(predict(model, 'misc').confidence).toBeLessThan(0.6);
  });

  it('never routes unsafe food to people or animals', () => {
    expect(CATEGORY_INFO.unsafe.route).toBe('landfill');
    for (const info of Object.values(CATEGORY_INFO)) if (info.route === 'donate') expect(info.edible).toBe(true);
  });
});
