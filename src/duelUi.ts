import { hiddenCause, SABOTAGE_LINES, KIND_LABEL, operatorsOf, type CasePlant, type SabotageSpec, type SabotageKind } from './lib/rootCauses.js';
import { PLANNER_MODEL, type TraceEvent, type Report, type Verdict } from './lib/investigator/agent.js';
import type { DuelBoard, DuelScore } from './lib/investigator/duel.js';
import type { Seal } from './lib/investigator/saboteur.js';
import { heldout, dev, evalPlants } from '../docs/duel-eval.json';

/**
 * Section 09 — "Break the plant yourself". A judge (or the seeded saboteur) hides one cause of loss in a fresh
 * synthetic plant; the order is sealed with a SHA-256 commitment; the detective investigates every line blind;
 * the seal is broken and checked in the browser; the duel goes on the scoreboard. Self-contained state.
 */
type Tally = { n: number; found: number; falseAlarms: number };
const EV = { heldout, dev, evalPlants } as unknown as {
  heldout: { overall: Tally & { trialsWithFalseAlarm: number }; byMagnitude: Record<string, Tally>; byKind: Record<string, Tally>; byClue: Record<string, Tally> };
  dev: { overall: Tally };
  evalPlants: { causes: { k: number; n: number }; extraConfirmed: number };
};

type Phase = 'arm' | 'sealed' | 'running' | 'accused' | 'revealed';
type LaneEv = { line: string; e: TraceEvent };
interface Entry { at: string; commitment: string; mode: 'judge' | 'saboteur'; sealed: string; answer: string; found: boolean; falseAlarms: number; engine: string }

const CLUES = ['None', 'Faint', 'Some', 'Loud'];
const KIND_HELP: Record<SabotageKind, string> = {
  supplier_lot: 'One raw-material lot runs wet and loses mass on every shift it feeds.',
  operator_changeover: "One operator's changeover routine skips the weighing; only their changeover shifts lose more.",
  process_drift: 'The oven or filler temperature creeps up from a day you pick; loss grows with the excess.',
};
const st: {
  mode: 'judge' | 'saboteur'; form: Partial<SabotageSpec>; phase: Phase; seal: Seal | null; plant: CasePlant | null; board: DuelBoard | null;
  lanes: LaneEv[]; reports: Report[]; score: DuelScore | null; source: string; warn: boolean; verified: { ok: boolean; hash: string } | null; token: number; error: string;
} = {
  mode: 'judge', form: { kind: 'supplier_lot', line: 'Dairy L3', magnitudePp: 1.5, clue: 1, shift: 'night', startDay: 16 },
  phase: 'arm', seal: null, plant: null, board: null, lanes: [], reports: [], score: null, source: '', warn: false, verified: null, token: 0, error: '',
};

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmtP = (p: number | null | undefined) => (p === null || p === undefined ? '—' : p < 0.001 ? p.toExponential(1) : p.toFixed(3));
const pctOf = (t: Tally) => (t.n ? Math.round((t.found / t.n) * 1000) / 10 : 0);
const shortHash = (h: string) => `${h.slice(0, 10)}…${h.slice(-6)}`;

function loadBoard(): Entry[] { try { return JSON.parse(localStorage.getItem('yg-duels') ?? '[]') as Entry[]; } catch { return []; } }
function saveBoard(xs: Entry[]) { try { localStorage.setItem('yg-duels', JSON.stringify(xs.slice(0, 30))); } catch { /* private mode */ } }

// ---------------- render ----------------
export function duelSection(): string {
  const h = EV.heldout.overall;
  return `<section class="block duel" id="duel">
    <div class="block-head"><span class="idx">09</span><h2>Break the plant yourself</h2><p>You are the saboteur. Hide one cause of food loss in a fresh synthetic plant. The order is sealed with a SHA-256 hash <b>before</b> the detective starts; the detective gets only the batch rows (numbers, operator, lot, changeover, process variable, shift log) and has to name the cause. Then you break the seal, and your browser checks the hash. Held-out record: <b>${h.found} of ${h.n}</b> sabotages caught, ${h.falseAlarms} false alarms.</p></div>
    <div class="panel pad duel-stage" id="duel-stage">${stage()}</div>
    <div class="duel-board-wrap" id="duel-board">${scoreboard()}</div>
  </section>`;
}

function stage(): string {
  return `<div class="duel-steps">
      <div class="dstep ${st.phase === 'arm' ? 'on' : 'done'}"><div class="dstep-h"><span class="n">01</span>Sabotage</div>${armHtml()}</div>
      <div class="dstep ${st.phase === 'arm' ? '' : st.phase === 'sealed' ? 'on' : 'done'}"><div class="dstep-h"><span class="n">02</span>Seal</div>${sealHtml()}</div>
      <div class="dstep ${['running', 'accused', 'revealed'].includes(st.phase) ? 'on' : ''}"><div class="dstep-h"><span class="n">03</span>Detective</div>${detHtml()}</div>
    </div>
    ${st.lanes.length ? lanesHtml() : ''}
    ${st.phase === 'accused' || st.phase === 'revealed' ? revealHtml() : ''}`;
}

function armHtml(): string {
  const locked = st.phase !== 'arm';
  const f = st.form;
  const kind = (f.kind ?? 'supplier_lot') as SabotageKind;
  if (locked) {
    if (st.mode === 'saboteur' && st.phase !== 'revealed') return `<div class="d-locked"><div class="d-q">? ? ?</div><p>The seeded saboteur chose the order. Nobody on this page has seen it, you included.</p></div>`;
    const sp = st.seal!.spec;
    return `<dl class="d-order" data-testid="duel-order"><dt>Cause</dt><dd>${esc(KIND_LABEL[sp.kind])}</dd><dt>Line</dt><dd>${esc(sp.line)}${sp.shift ? ` · ${sp.shift}` : ''}</dd>${sp.target ? `<dt>Target</dt><dd>${esc(sp.target)}</dd>` : ''}<dt>Size</dt><dd>+${sp.magnitudePp} pp</dd><dt>Clues</dt><dd>${CLUES[sp.clue]}</dd></dl>`;
  }
  const lines = SABOTAGE_LINES[kind];
  const line = lines.includes(String(f.line)) ? String(f.line) : lines[0];
  const shift = f.shift === 'day' ? 'day' : 'night';
  const ops = operatorsOf(line, shift);
  return `<div class="seg d-mode" role="group" aria-label="Who writes the order">
      <button type="button" data-dmode="judge" aria-pressed="${st.mode === 'judge'}">I write it</button>
      <button type="button" data-dmode="saboteur" aria-pressed="${st.mode === 'saboteur'}" data-testid="duel-mode-saboteur">Saboteur picks</button>
    </div>
    ${st.mode === 'saboteur' ? `<p class="d-help">A seeded saboteur draws a solvable order (cause, line, size 0.6–2.5 pp, clue level). It is sealed even from you.</p>` : `
    <div class="d-kinds" role="radiogroup" aria-label="Kind of sabotage">${(Object.keys(KIND_LABEL) as SabotageKind[]).map((k) => `<button type="button" role="radio" aria-checked="${k === kind}" class="d-kind ${k === kind ? 'on' : ''}" data-dkind="${k}"><b>${esc(KIND_LABEL[k])}</b><span>${esc(KIND_HELP[k])}</span></button>`).join('')}</div>
    <div class="d-fields">
      <label>Line <select data-df="line" data-testid="duel-line">${lines.map((l) => `<option ${l === line ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      ${kind === 'operator_changeover' ? `<label>Shift <select data-df="shift">${['day', 'night'].map((s) => `<option ${s === shift ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
      <label>Operator <select data-df="target">${ops.map((o) => `<option ${o === f.target ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>` : ''}
      ${kind === 'process_drift' ? `<label>Starts on day <input type="number" min="8" max="30" value="${f.startDay ?? 16}" data-df="startDay"/></label>` : ''}
      ${kind === 'supplier_lot' ? `<label class="d-note">Lot <span>picked from the plant’s lots on this line</span></label>` : ''}
    </div>
    <label class="d-range">Size <input type="range" min="0.6" max="2.5" step="0.1" value="${f.magnitudePp ?? 1.5}" data-df="magnitudePp" data-testid="duel-size"/><output>+${(f.magnitudePp ?? 1.5).toFixed(1)} pp</output></label>
    <div class="d-clue"><span>Clues in the shift log</span><div class="seg" role="group">${CLUES.map((c, i) => `<button type="button" data-dclue="${i}" aria-pressed="${(f.clue ?? 1) === i}">${c}</button>`).join('')}</div></div>`}
    ${st.error ? `<p class="d-err">${esc(st.error)}</p>` : ''}
    <button class="btn primary d-go" id="duel-seal" data-testid="duel-seal">Seal the order &amp; build the plant</button>`;
}

const WAX = `<svg class="wax" viewBox="0 0 64 64" aria-hidden="true"><path d="M32 3c4 0 6 4 10 5s8-1 10 2 0 7 2 10 6 5 6 9-4 6-5 10 1 8-2 10-7 0-10 2-5 6-9 6-6-4-10-5-8 1-10-2 0-7-2-10-6-5-6-9 4-6 5-10-1-8 2-10 7 0 10-2 5-6 9-6z" fill="currentColor"/><circle cx="32" cy="32" r="17" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.6"/><path d="M24 33l6 6 11-13" fill="none" stroke="rgba(255,255,255,.9)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function sealHtml(): string {
  if (!st.seal) return `<div class="envelope ghost" aria-hidden="true">${WAX}<div class="env-k">SHA-256 commitment</div><div class="env-hash mono">${Array.from({ length: 4 }, () => '<span>················</span>').join('')}</div></div>
    <p class="d-help">The commitment appears here before the detective sees a single batch. After the verdict you break the seal and your browser re-hashes the order to prove it was not changed.</p>`;
  const h = st.seal.commitment;
  const broken = st.phase === 'revealed';
  return `<div class="envelope ${broken ? 'broken' : ''}" data-testid="duel-envelope">
      ${WAX}
      <div class="env-k">SHA-256 commitment</div>
      <div class="env-hash mono" data-testid="duel-commitment">${h.match(/.{1,16}/g)!.map((g) => `<span>${g}</span>`).join('')}</div>
      <div class="env-meta mono">plant seed ${st.seal.seed} · ${st.board!.ds.rows.length + st.board!.ds.excludedDataQuality.length} batches · nonce hidden</div>
    </div>
    <p class="d-help">The detective gets the batch rows. It does not get this envelope, the order or the ground-truth labels.</p>
    ${st.phase === 'sealed' ? `<div class="d-actions"><button class="btn primary" id="duel-run" data-testid="duel-run">Release the detective</button><button class="btn ghost" id="duel-claude" title="Needs the local dev server with an Anthropic key; otherwise the deterministic detective runs and says so">Use Claude · needs key</button></div>` : ''}`;
}

function detHtml(): string {
  if (st.phase === 'arm' || st.phase === 'sealed') return `<ul class="d-sees"><li class="y">216 batch rows: input, output, recorded waste</li><li class="y">Operator, supplier lot, changeover, process variable, shift log</li><li class="n">Your order, the seal, the ground-truth labels</li></ul>
    <p class="d-help">It investigates every line blind: screens every context variable, tests each lead (Mann-Whitney + Welch, Bonferroni over everything screened), then tries to falsify it: per-shift consistency, matching on the process variable, explaining-away.</p>`;
  const tests = st.lanes.filter((x) => x.e.t === 'test').length;
  const accused = st.reports.flatMap((r, i) => r.root_causes.filter((c) => c.status === 'confirmed').map((c) => ({ c, line: st.board!.lines[i] })));
  return `<div class="src ${st.warn ? 'warn' : ''}" data-testid="duel-src">${esc(st.source)}</div>
    ${st.phase === 'running' ? `<div class="d-live"><span class="pulse"></span>${tests} tests run…</div>` : `<div class="d-acc" data-testid="duel-accusation"><div class="env-k">The detective names</div>${accused.length ? accused.map(({ c, line }) => `<div class="acc"><b>${esc(c.title)}</b><span class="mono">${esc(line)} · ${c.evidence[0] ? `+${c.evidence[0].diff_pp ?? '—'} pp · ${c.evidence[0].p_mann_whitney != null ? `Mann-Whitney p ${fmtP(c.evidence[0].p_mann_whitney)}` : `p ${fmtP(c.evidence[0].p)}`}` : ''}${c.counterfactual ? ` · ${c.counterfactual.kg_per_month} kg/mo` : ''}</span></div>`).join('') : '<div class="acc"><b>Nothing it can prove.</b></div>'}<div class="d-help">${tests} tests · ${st.reports.reduce((s, r) => s + r.rejected.length, 0)} hypotheses rejected · $${st.reports.reduce((s, r) => s + r.usage.usd, 0).toFixed(3)}</div></div>
      ${st.phase === 'accused' ? `<button class="btn primary d-go" id="duel-reveal" data-testid="duel-reveal">Break the seal</button>` : ''}`}`;
}

function lanesHtml(): string {
  const b = st.board!;
  return `<div class="lanes" data-testid="duel-lanes">${b.lines.map((line) => {
    const evs = st.lanes.filter((x) => x.line === line).map((x) => x.e);
    const hy = new Map<string, { id: string; s: string; v?: Verdict }>();
    for (const e of evs) {
      if (e.t === 'hypothesis') hy.set(e.id, { id: e.id, s: e.statement });
      if (e.t === 'verdict' && e.accepted && hy.has(e.id)) hy.get(e.id)!.v = e.verdict;
    }
    const kase = b.cases.find((c) => c.line === line);
    const last = [...evs].reverse().find((e) => e.t === 'test' || e.t === 'look');
    const done = evs.some((e) => e.t === 'report');
    return `<div class="lane ${done ? 'done' : evs.length ? 'live' : ''}"><div class="lane-h"><b>${esc(line)}</b><span>${kase ? esc(kase.kind === 'drift' ? 'case: CUSUM drift' : `case: ${kase.flaggedIds.length} flagged`) : 'sweep · no case opened'}</span></div>
      ${[...hy.values()].map((h) => `<div class="lh ${h.v ?? 'open'}"><span class="mono">${esc(h.id)}</span><span class="lh-s">${esc(h.s)}</span><span class="verdict ${h.v ?? 'open'}">${h.v ?? '…'}</span></div>`).join('') || `<div class="lh open"><span class="lh-s">${evs.length ? 'screening…' : 'waiting'}</span></div>`}
      ${!done && last && (last.t === 'test' || last.t === 'look') ? `<div class="lane-t mono">${esc(last.id)} ${esc(last.label).slice(0, 90)}</div>` : ''}
    </div>`;
  }).join('')}</div>`;
}

function revealHtml(): string {
  const s = st.score!, sealCause = hiddenCause(st.plant!)!;
  if (st.phase !== 'revealed') return '';
  const v = st.verified;
  const cmd = `printf '%s' '${st.seal!.payload}' | shasum -a 256`;
  return `<div class="reveal ${s.found ? 'caught' : 'escaped'}" data-testid="duel-verdict">
      <div class="rv-banner"><span class="rv-word">${s.found ? 'Caught.' : 'Escaped.'}</span><span class="rv-sub">${s.found ? `The detective named the sealed cause${s.top1 ? ', ranked first on its line' : ''}.` : 'The sealed cause is not among the detective’s confirmed causes.'} False alarms: <b>${s.falseAlarms.length}</b>.${s.backgroundFound ? ' It also found the plant’s known background drift (Salad L2 night-cutter blade wear).' : ''}</span></div>
      <div class="rv-grid">
        <div><div class="env-k">Sealed order</div><p class="rv-big">${esc(sealCause.label)}</p><p class="d-help">${esc(KIND_LABEL[st.seal!.spec.kind])} · clues: ${CLUES[st.seal!.spec.clue]} · ${sealCause.batchIds.length} batches hit · detector ${s.detectorCase ? 'opened a case on that line' : 'opened no case on that line (swept anyway)'}</p></div>
        <div><div class="env-k">Detective’s answer</div><p class="rv-big">${s.answer ? esc(s.answer.title) : '—'}</p>${s.falseAlarms.length ? `<p class="d-err">False alarm${s.falseAlarms.length > 1 ? 's' : ''}: ${s.falseAlarms.map((c) => esc(`${c.line}: ${c.title}`)).join(' · ')}</p>` : ''}</div>
        <div class="rv-proof"><div class="env-k">Seal check ${v ? (v.ok ? '<span class="ok">✓ hash matches</span>' : '<span class="bad">✗ mismatch</span>') : ''}</div>
          <pre class="mono" data-testid="duel-payload">${esc(st.seal!.payload)}</pre>
          <div class="mono rv-h">sha256 = ${esc(v?.hash ?? '')}</div>
          <button class="btn ghost sm" id="duel-copy" data-cmd="${esc(cmd)}">Copy shell check</button></div>
      </div>
      <div class="d-actions"><button class="btn" id="duel-again" data-testid="duel-again">Sabotage again</button></div>
    </div>`;
}

function scoreboard(): string {
  const rows = loadBoard();
  const h = EV.heldout;
  const mags = Object.entries(h.byMagnitude);
  return `<div class="panel pad sb">
      <div class="sb-col"><h4>This browser’s duels</h4>${rows.length ? `<table class="sb-t" data-testid="duel-scoreboard"><thead><tr><th>#</th><th>Sealed</th><th>Result</th><th class="r">False alarms</th><th>Seal</th></tr></thead><tbody>${rows.map((r, i) => `<tr><td class="mono">${rows.length - i}</td><td>${esc(r.sealed)}<div class="sb-by">${r.mode === 'judge' ? 'written by you' : 'seeded saboteur'} · ${esc(r.engine)}</div></td><td><span class="res ${r.found ? 'caught' : 'escaped'}">${r.found ? 'caught' : 'escaped'}</span></td><td class="r mono">${r.falseAlarms}</td><td class="mono sb-h">${esc(shortHash(r.commitment))}</td></tr>`).join('')}</tbody></table>
        <p class="sb-sum">${rows.filter((r) => r.found).length} of ${rows.length} caught · ${rows.reduce((s, r) => s + r.falseAlarms, 0)} false alarms</p>` : '<p class="d-empty">No duel yet. Your duels are kept in this browser only.</p>'}</div>
      <div class="sb-col"><h4>Benchmark · ${h.overall.n} held-out sabotages</h4>
        <div class="sb-big"><span>${pctOf(h.overall)}%</span> caught <small>${h.overall.found}/${h.overall.n} · ${h.overall.falseAlarms} false alarms in ${h.overall.n} duels</small></div>
        <div class="curve" aria-label="Catch rate by sabotage size">${mags.map(([m, t]) => `<div class="cv"><span class="cv-l mono">+${m} pp</span><span class="cv-b"><i style="width:${pctOf(t)}%"></i></span><span class="cv-v mono">${t.found}/${t.n}</span></div>`).join('')}</div>
        <p class="sb-note">Smaller sabotage is harder to catch. By kind: ${Object.entries(h.byKind).map(([k, t]) => `${esc(KIND_LABEL[k as SabotageKind] ?? k)} ${t.found}/${t.n}`).join(' · ')}. Deterministic detective, no model, $0. Rules tuned on 100 dev seeds (${EV.dev.overall.found}/${EV.dev.overall.n}), frozen, then run once on seeds 9001–9200. On the 10 investigator plants of section 08 the same detective finds ${EV.evalPlants.causes.k}/${EV.evalPlants.causes.n} with ${EV.evalPlants.extraConfirmed} false causes. Reproduce: <span class="mono">npm run eval:duel</span>.</p>
      </div>
    </div>`;
}

// ---------------- behaviour ----------------
/** The saboteur, the seal and the detective load on first use, not with the page. */
const engine = async () => {
  const [d, s] = await Promise.all([import('./lib/investigator/duel.js'), import('./lib/investigator/saboteur.js')]);
  return { ...d, ...s };
};
function paint() {
  const s = document.getElementById('duel-stage');
  if (s) s.innerHTML = stage();
  const b = document.getElementById('duel-board');
  if (b) b.innerHTML = scoreboard();
}

async function doSeal() {
  const { normaliseSpec, randomSabotage, sabotagedPlant, duelBoard, seal } = await engine();
  // ?duelSeed=N pins the plant (for a reproducible recording); otherwise every duel gets a fresh plant.
  const pinned = Number(new URLSearchParams(location.search).get('duelSeed'));
  const seed = Number.isInteger(pinned) && pinned > 0 ? pinned : 1000 + Math.floor(Math.random() * 900000);
  const spec = st.mode === 'saboteur' ? randomSabotage(seed) : normaliseSpec(st.form);
  if (typeof spec === 'string') { st.error = spec; paint(); return; }
  st.error = '';
  // Build first (throws on an impossible order), then seal what was built.
  st.plant = sabotagedPlant(seed, spec);
  st.board = duelBoard(st.plant);
  st.seal = await seal(seed, spec);
  Object.assign(st, { phase: 'sealed', lanes: [], reports: [], score: null, verified: null, source: '' });
  paint();
}

const lineOfCase = (caseId: string) => st.board!.lines.find((l) => l.split(' ')[1] === caseId.split('-')[1]) ?? caseId;

async function animate(evs: LaneEv[], token: number) {
  for (const x of evs) {
    if (token !== st.token) return;
    st.lanes.push(x);
    if (x.e.t === 'report') st.reports.push(x.e.report);
    paint();
    if (!reduced() && x.e.t !== 'start' && x.e.t !== 'usage') await sleep(x.e.t === 'verdict' ? 170 : x.e.t === 'test' ? 90 : 60);
  }
}

async function runLocal(token: number, reason: string, warn: boolean) {
  st.source = reason; st.warn = warn; paint();
  const { investigateBlind } = await engine();
  const evs: LaneEv[] = [];
  let line = '';
  await investigateBlind(st.board!, { engine: 'detective', onEvent: (e) => { if (e.t === 'start') line = lineOfCase(e.caseId); evs.push({ line, e }); } });
  await animate(evs, token);
}

async function runClaude(token: number): Promise<boolean> {
  let res: Response;
  try { res = await fetch('/api/duel', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ commitment: st.seal!.commitment, payload: st.seal!.payload }) }); } catch { return false; }
  if (!res.ok || !res.body || !(res.headers.get('content-type') ?? '').includes('ndjson')) return false;
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '', line = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done || token !== st.token) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      const raw = buf.slice(0, i); buf = buf.slice(i + 1);
      if (!raw.trim()) continue;
      const e = JSON.parse(raw) as TraceEvent | { t: 'engine'; engine: string; reason?: string } | { t: 'line'; line: string };
      if (e.t === 'engine') { st.source = e.engine === 'claude' ? `Claude ${PLANNER_MODEL} · live via the local server` : `Deterministic detective · no model · $0 (${e.reason ?? 'no key'})`; st.warn = e.engine !== 'claude'; paint(); continue; }
      if (e.t === 'line') { line = e.line; continue; }
      st.lanes.push({ line, e });
      if (e.t === 'report') st.reports.push(e.report);
      paint();
    }
  }
  return st.reports.length === st.board!.lines.length;
}

async function release(claude: boolean) {
  if (st.phase !== 'sealed') return;
  const token = ++st.token;
  Object.assign(st, { phase: 'running', lanes: [], reports: [] });
  paint();
  if (claude) {
    st.source = 'Connecting to the local server…'; paint();
    const ok = await runClaude(token);
    if (!ok && token === st.token) { st.lanes = []; st.reports = []; await runLocal(token, 'Claude not reachable from this page → deterministic detective ran · no model · $0', true); }
  } else {
    await runLocal(token, 'Deterministic detective · no model · $0', false);
  }
  if (token !== st.token) return;
  const { scoreDuel } = await engine();
  st.score = scoreDuel(st.plant!, st.board!, st.reports);
  st.phase = 'accused';
  paint();
  document.getElementById('duel-reveal')?.focus({ preventScroll: true });
}

async function reveal() {
  if (st.phase !== 'accused') return;
  const { verifySeal, sha256Hex } = await engine();
  const v = await verifySeal(st.seal!.commitment, st.seal!.payload);
  // Recompute in the page: this is the hash the judge compares with the one shown before the run.
  const hash = await sha256Hex(st.seal!.payload);
  st.verified = { ok: v.ok, hash };
  st.phase = 'revealed';
  const s = st.score!;
  const rows = loadBoard();
  rows.unshift({ at: new Date().toISOString(), commitment: st.seal!.commitment, mode: st.mode, sealed: hiddenCause(st.plant!)!.label, answer: s.answer?.title ?? '', found: s.found, falseAlarms: s.falseAlarms.length, engine: st.source.startsWith('Claude') ? 'Claude' : 'deterministic' });
  saveBoard(rows);
  paint();
  document.querySelector('.reveal')?.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'nearest' });
}

function again() {
  st.token++;
  Object.assign(st, { phase: 'arm', seal: null, plant: null, board: null, lanes: [], reports: [], score: null, verified: null, source: '', error: '' });
  paint();
}

export function bindDuel() {
  const root = document.getElementById('duel');
  if (!root) return;
  root.addEventListener('click', (ev) => {
    const t = ev.target as Element;
    const b = t.closest('button') as HTMLButtonElement | null;
    if (!b) return;
    if (b.dataset.dmode) { st.mode = b.dataset.dmode as 'judge' | 'saboteur'; paint(); return; }
    if (b.dataset.dkind) {
      const kind = b.dataset.dkind as SabotageKind;
      const line = SABOTAGE_LINES[kind].includes(String(st.form.line)) ? st.form.line : SABOTAGE_LINES[kind][0];
      st.form = { ...st.form, kind, line, target: kind === 'operator_changeover' ? operatorsOf(String(line), st.form.shift === 'day' ? 'day' : 'night')[0] : undefined };
      paint(); return;
    }
    if (b.dataset.dclue) { st.form.clue = Number(b.dataset.dclue) as 0 | 1 | 2 | 3; paint(); return; }
    switch (b.id) {
      case 'duel-seal': void doSeal(); break;
      case 'duel-run': void release(false); break;
      case 'duel-claude': void release(true); break;
      case 'duel-reveal': void reveal(); break;
      case 'duel-again': again(); break;
      case 'duel-copy': void navigator.clipboard?.writeText(b.dataset.cmd ?? '').then(() => { b.textContent = 'Copied'; }); break;
    }
  });
  root.addEventListener('input', (ev) => {
    const el = ev.target as HTMLInputElement | HTMLSelectElement;
    const k = el.dataset?.df;
    if (!k) return;
    if (k === 'magnitudePp') { st.form.magnitudePp = Number(el.value); const o = el.parentElement?.querySelector('output'); if (o) o.textContent = `+${Number(el.value).toFixed(1)} pp`; return; }
    if (k === 'startDay') { st.form.startDay = Number(el.value); return; }
    (st.form as Record<string, unknown>)[k] = el.value;
    if (k === 'line' || k === 'shift') { if (st.form.kind === 'operator_changeover') st.form.target = operatorsOf(String(st.form.line), st.form.shift === 'day' ? 'day' : 'night')[0]; paint(); }
  });
}
