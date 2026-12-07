// Development helper: hybrid (rules + Naive Bayes) on the OLD 64 notes and on template notes.
// It never touches the held-out set. Usage: npx tsx scripts/dev-notes.ts [-v]
import { defaultModel, classifyNote, scoreNotes, makeCorpus, predict } from '../src/lib/classifier';
import { HANDWRITTEN_NOTES } from '../src/lib/handwritten';
import { ruleClassify } from '../src/lib/noteRules';
import { DEV_NOTES } from './dev-set';
const { model } = defaultModel();
const v = process.argv.includes('-v');
const show = (name: string, e: ReturnType<typeof scoreNotes>) => console.log(`${name}: ${e.correct}/${e.n} = ${(e.accuracy * 100).toFixed(1)}%  unsafe recall ${e.unsafeCaught}/${e.unsafeTotal}  false alarms ${e.unsafeFalseAlarms}  dangerous ${e.dangerousMisroutes}  review ${e.toReview}`);
show('old-64 NB only ', scoreNotes(HANDWRITTEN_NOTES, (t) => predict(model, t)));
show('old-64 hybrid  ', scoreNotes(HANDWRITTEN_NOTES, (t) => classifyNote(model, t)));
show('dev-72 hybrid   ', scoreNotes(DEV_NOTES, (t) => classifyNote(model, t)));
const tpl = makeCorpus(2, 60);
show('templates hybrid', scoreNotes(tpl, (t) => classifyNote(model, t)));
if (v) {
  for (const s of HANDWRITTEN_NOTES) { const d = classifyNote(model, s.text); if (d.category !== s.label) console.log(`  [${s.label} -> ${d.category} ${d.source}] ${s.text} :: ${ruleClassify(s.text).matched.join(' | ')}`); }
  for (const s of DEV_NOTES) { const d = classifyNote(model, s.text); if (d.category !== s.label) console.log(`  D[${s.label} -> ${d.category} ${d.source}] ${s.text} :: ${ruleClassify(s.text).matched.join(' | ')}`); }
  const seen = new Set<string>();
  for (const s of tpl) { const d = classifyNote(model, s.text); const k = s.text.toLowerCase(); if (d.category !== s.label && !seen.has(k)) { seen.add(k); console.log(`  T[${s.label} -> ${d.category} ${d.source}] ${s.text} :: ${ruleClassify(s.text).matched.join(' | ')}`); } }
}
