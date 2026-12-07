// Honest evaluation of the note classifier.
//   npx tsx scripts/eval-notes.ts report            offline: scores every set from the cached answers
//   npx tsx scripts/eval-notes.ts fetch dev|old|heldout   calls Claude Haiku for notes not cached yet
// Haiku answers are cached in tests/fixtures/haiku-notes.json so tests and `report` replay offline.
// The key comes only from the existing env gating (src/server/devKey.ts); it is never printed.
// A hard stop keeps the total number of API calls for this evaluation at or below MAX_CALLS.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { defaultModel, classifyNote, predict, scoreNotes, type NoteSetEval } from '../src/lib/classifier';
import { HANDWRITTEN_NOTES } from '../src/lib/handwritten';
import { HELDOUT_NOTES } from '../src/lib/heldout';
import { DEV_NOTES } from './dev-set';
import { combineWithLlm, MAX_NOTES_PER_CALL, NOTE_SYSTEM_PROMPT, type LlmLabel } from '../src/lib/noteLlm';
import { classifyNotes } from '../src/server/classifyHandler';
import { MODEL } from '../src/server/briefHandler';
import { devKey } from '../src/server/devKey';
import { mulberry32 } from '../src/lib/rng';
import type { WasteCategory } from '../src/lib/types';

const MAX_CALLS = 200;
const CACHE = new URL('../tests/fixtures/haiku-notes.json', import.meta.url);
const PROMPT_ID = createHash('sha256').update(NOTE_SYSTEM_PROMPT).digest('hex').slice(0, 12);
interface Cache { model: string; apiCalls: number; log: { at: string; set: string; promptId: string; calls: number; notes: number }[]; labels: Record<string, Record<string, LlmLabel>> }
const load = (): Cache => (existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : { model: MODEL, apiCalls: 0, log: [], labels: {} });
const save = (c: Cache) => writeFileSync(CACHE, JSON.stringify(c, null, 1) + '\n');
type Notes = { text: string; label: WasteCategory }[];
const SETS: Record<string, Notes> = { dev: DEV_NOTES, old: HANDWRITTEN_NOTES, heldout: HELDOUT_NOTES };

async function fetchSet(name: string) {
  const notes = SETS[name];
  if (!notes) throw new Error(`unknown set ${name}`);
  const cache = load();
  const have = (cache.labels[PROMPT_ID] ??= {});
  const todo = [...new Set(notes.map((n) => n.text))].filter((t) => !have[t]);
  // Shuffle so a batch never arrives grouped by true label.
  const rnd = mulberry32(20261204);
  for (let i = todo.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [todo[i], todo[j]] = [todo[j], todo[i]]; }
  const need = Math.ceil(todo.length / MAX_NOTES_PER_CALL);
  if (!need) return console.log(`${name}: all ${notes.length} notes already cached for prompt ${PROMPT_ID}`);
  if (cache.apiCalls + need > MAX_CALLS) throw new Error(`would exceed ${MAX_CALLS} calls (used ${cache.apiCalls}, need ${need})`);
  const key = devKey();
  if (!key) throw new Error('no key: set ANTHROPIC_API_KEY or YIELDGUARD_USE_LOCAL_KEY=1');
  let calls = 0;
  for (let i = 0; i < todo.length; i += MAX_NOTES_PER_CALL) {
    const batch = todo.slice(i, i + MAX_NOTES_PER_CALL);
    cache.apiCalls++; calls++;
    const { body } = await classifyNotes(JSON.stringify({ notes: batch }), key);
    if (!body.labels) { cache.log.push({ at: new Date().toISOString(), set: name, promptId: PROMPT_ID, calls, notes: i }); save(cache); throw new Error(`fallback: ${body.reason} · ${body.note}`); }
    batch.forEach((t, k) => (have[t] = body.labels![k]));
    save(cache);
  }
  cache.log.push({ at: new Date().toISOString(), set: name, promptId: PROMPT_ID, calls, notes: todo.length });
  save(cache);
  console.log(`${name}: ${todo.length} notes in ${calls} calls (total calls so far ${cache.apiCalls})`);
}

function scoreAll(labels: Record<string, LlmLabel>) {
  const { model } = defaultModel();
  const out: Record<string, Record<string, NoteSetEval | null>> = {};
  for (const [name, notes] of Object.entries(SETS)) {
    const cached = notes.every((n) => labels[n.text]);
    out[name] = {
      nbOnly: scoreNotes(notes, (t) => { const p = predict(model, t); return { category: p.category, needsReview: p.confidence < 0.6 }; }),
      rules: scoreNotes(notes, (t) => classifyNote(model, t)),
      // Haiku asked about every note, combined with the rules (unsafe = union).
      rulesHaiku: cached ? scoreNotes(notes, (t) => combineWithLlm(classifyNote(model, t), labels[t])) : null,
      // What the app's button does: Haiku only reads the notes the rule layer queued for review.
      rulesHaikuReviewOnly: cached ? scoreNotes(notes, (t) => { const d = classifyNote(model, t); return d.needsReview ? combineWithLlm(d, labels[t]) : d; }) : null,
      haikuAlone: cached ? scoreNotes(notes, (t) => ({ category: labels[t].category })) : null,
    };
  }
  return out;
}

const pc = (x: number) => `${(x * 100).toFixed(1)}%`;
function report() {
  const cache = load();
  const res = scoreAll(cache.labels[PROMPT_ID] ?? {});
  console.log(`model ${cache.model} · prompt ${PROMPT_ID} · API calls so far ${cache.apiCalls}`);
  for (const [name, rows] of Object.entries(res)) {
    console.log(`\n${name.toUpperCase()} (${SETS[name].length} notes)`);
    for (const [k, e] of Object.entries(rows)) console.log(`  ${k.padEnd(22)} ${e ? `acc ${e.correct}/${e.n} ${pc(e.accuracy)} · unsafe recall ${e.unsafeCaught}/${e.unsafeTotal} ${pc(e.unsafeRecall)} · false alarms ${e.unsafeFalseAlarms} · unsafe->people/animal ${e.dangerousMisroutes} · review ${e.toReview}` : 'not fetched'}`);
  }
  if (process.argv.includes('--json')) console.log(JSON.stringify(res));
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === 'fetch') fetchSet(arg).then(report).catch((e) => { console.error(String(e.message ?? e)); process.exit(1); });
else if (cmd === 'report') report();
