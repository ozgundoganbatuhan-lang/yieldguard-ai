import { describe, it, expect } from 'vitest';
import { ruleClassify, normalize } from '../src/lib/noteRules';
import { classifyNote, defaultModel, scoreNotes } from '../src/lib/classifier';
import { analyze } from '../src/lib/analyze';
import type { Batch } from '../src/lib/types';

const { model } = defaultModel();

describe('food-safety lexicon (rule layer)', () => {
  it('folds Turkish letters and case', () => {
    expect(normalize('Ürün YERE düştü, İMHA')).toBe('urun yere dustu imha');
  });

  it.each([
    'glass broke near line, everything around thrown away',
    'cooler read 14 deg at 6am',
    'piece of blue plastic in the mix',
    'peynirde küf var',
    'urun yere dustu, atildi',
    'mouse droppings by flour silo, bags binned',
    'nut traces risk after wrong cleaning order',
    'MD kicked 4 pks',
    'milk smells funny',
    'lab result came back positive, batch scrapped',
  ])('hazard note "%s" is unsafe with a strong signal', (note) => {
    const r = ruleClassify(note);
    expect(r.category).toBe('unsafe');
    expect(r.unsafeSignal).toBe('strong');
  });

  it('an explicit all-clear is not a hazard', () => {
    expect(ruleClassify('no contamination, only box dented').category).toBe('packaging');
    expect(ruleClassify('QA ok, just underweight').category).toBe('off_spec');
    expect(ruleClassify('yogurt texture a bit thin, still within safety limits').unsafeSignal).toBeNull();
  });

  it('a spill on the floor is a spill, a product on the floor is unsafe', () => {
    expect(ruleClassify('product on floor drain, mopped up').category).toBe('spillage');
    expect(ruleClassify('fell off conveyor onto ground').category).toBe('unsafe');
  });

  it('safety asymmetry: a weak hazard hint without clear evidence for another stream goes to unsafe and to review', () => {
    const d = classifyNote(model, 'product warm, not sure');
    expect(d.category).toBe('unsafe');
    expect(d.unsafeSignal).toBe('weak');
    expect(d.needsReview).toBe(true);
  });

  it('with no lexicon hit the Naive Bayes fallback decides, and a person reviews unless it is a near-certain template match', () => {
    const vague = classifyNote(model, 'misc');
    expect(vague.source).toBe('nb');
    expect(vague.needsReview).toBe(true);
    const off = classifyNote(model, 'zzz qqq xyzzy');
    expect(off.source).toBe('nb');
    expect(off.needsReview).toBe(true);
  });

  it('keeps the template notes right (lexicon must not break what Naive Bayes already knew)', () => {
    expect(classifyNote(model, 'surplus loaves still in date').category).toBe('overproduction');
    expect(classifyNote(model, 'TANK LEAK mopped up').category).toBe('spillage');
    expect(classifyNote(model, 'metal detector reject - QA destroy').category).toBe('unsafe');
    expect(classifyNote(model, 'torn film, food ok inside').category).toBe('packaging');
    expect(classifyNote(model, 'line flush at changeover').category).toBe('changeover');
    expect(classifyNote(model, 'cores and stems - inedible parts').category).toBe('trim_peel');
  });

  it('scoreNotes reports unsafe recall, false alarms and dangerous misroutes separately', () => {
    const notes = [
      { text: 'a', label: 'unsafe' as const },
      { text: 'b', label: 'unsafe' as const },
      { text: 'c', label: 'packaging' as const },
      { text: 'd', label: 'expired' as const },
    ];
    const answers = { a: 'unsafe', b: 'off_spec', c: 'unsafe', d: 'expired' } as const;
    const e = scoreNotes(notes, (t) => ({ category: answers[t as keyof typeof answers] }));
    expect(e).toMatchObject({ n: 4, correct: 2, unsafeTotal: 2, unsafeCaught: 1, unsafeRecall: 0.5, unsafeFalseAlarms: 1, dangerousMisroutes: 1 });
  });

  it('analyze() routes a hazard note to landfill and applies a Haiku second opinion only to review-queue notes', () => {
    const b: Batch = { id: 'B1', date: '2026-12-01', line: 'L1', shift: 'day', product: 'bread', inputKg: 1000, outputKg: 900, processLossPct: 5, costPerKg: 1, waste: [
      { kg: 5, note: 'green spots on crust' },
      { kg: 5, note: 'zzz qqq xyzzy' },
      { kg: 5, note: 'surplus loaves still in date' },
    ] };
    const plain = analyze([b]).results[0].waste;
    expect(plain[0]).toMatchObject({ category: 'unsafe', route: 'landfill', source: 'rules' });
    expect(plain[1].needsReview).toBe(true);
    const llm = new Map([
      ['zzz qqq xyzzy', { category: 'expired' as const, hazard: false }],
      ['surplus loaves still in date', { category: 'unsafe' as const, hazard: true }], // not in the review queue: ignored
    ]);
    const second = analyze([b], undefined, undefined, llm).results[0].waste;
    expect(second[1]).toMatchObject({ category: 'expired', source: 'rules+llm' });
    expect(second[2]).toMatchObject({ category: 'overproduction', source: 'rules' });
  });
});
