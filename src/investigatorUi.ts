import { DEMO_SEED } from './lib/synthetic.js';
import { runRulesInvestigation, MAX_TURNS, PLANNER_MODEL, CHEAP_MODEL, type TraceEvent, type Report, type Verdict } from './lib/investigator/agent.js';
import { scenario, caseFor, scoreReport, type Scenario } from './lib/investigator/scoring.js';
import evalJson from '../docs/investigator-eval.json';

/** Section 08: the root-cause investigator with its live trace panel. Self-contained state; main.ts only mounts it. */
type Recorded = Record<string, { seed: number; caseId: string; events: TraceEvent[] }>;
let recorded: Recorded | null = null;
/** Recorded traces are ~190 kB of JSON: loaded on first use, not with the page. */
async function loadRecorded(): Promise<Recorded> {
  if (!recorded) { try { recorded = (await import('./lib/investigator/recorded.json')).default as unknown as Recorded; } catch { recorded = {}; } }
  return recorded;
}
const EVAL = evalJson as unknown as { seeds: number[]; claude: { causes: { k: number; n: number }; hidden: { k: number; n: number }; top1: { k: number; n: number }; extraConfirmed: number; meanUsdPerInvestigation: number; maxTurns: number }; rules: { causes: { k: number; n: number }; extraConfirmed: number } };

type Hyp = { id: string; statement: string; variable: string; verdict?: Verdict; refused?: string; tests: string[] };
const st: {
  seed: number; caseId: string | null; sc: Scenario | null; events: TraceEvent[]; running: boolean;
  source: string; warn: boolean; report: Report | null; token: number;
} = { seed: DEMO_SEED, caseId: null, sc: null, events: [], running: false, source: '', warn: false, report: null, token: 0 };

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fmtP = (p: number | null | undefined) => (p === null || p === undefined ? '—' : p < 0.001 ? p.toExponential(1) : p.toFixed(3));
const usd = (x: number) => `$${x < 0.01 ? x.toFixed(4) : x.toFixed(3)}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function ensureScenario() {
  if (!st.sc || st.sc.plant.seed !== st.seed) {
    st.sc = scenario(st.seed);
    const sc = st.sc;
    // Default to a case that carries a planted cause (on the demo plant: the salad night-shift drift).
    if (!sc.cases.some((c) => c.id === st.caseId)) st.caseId = (sc.cases.find((c) => sc.plant.planted.some((p) => p.line === c.line)) ?? sc.cases[0])?.id ?? null;
  }
  return st.sc;
}

export function investigatorSection(): string {
  const sc = ensureScenario();
  const e = EVAL.claude;
  const plants = [DEMO_SEED, ...EVAL.seeds];
  return `<section class="block" id="investigate">
    <div class="block-head"><span class="idx">08</span><h2>Root-cause investigator</h2><p>An agent explains a flagged case. Claude Opus 5.5 plans: it states competing hypotheses, tests each one with deterministic statistics tools (Welch t, Mann-Whitney, Spearman, counterfactual savings), throws out the ones the data falsify and writes a ranked report. Code computes every p-value and refuses a “confirmed” without a significant test. Claude Haiku digests the shift log. At most ${MAX_TURNS} turns.</p></div>
    <div class="panel pad inv">
      <div class="inv-controls" role="group" aria-label="Investigation controls">
        <label>Plant <select id="inv-plant" data-testid="inv-plant">${plants.map((s) => `<option value="${s}" ${s === st.seed ? 'selected' : ''}>${s === DEMO_SEED ? 'Demo plant' : `Evaluation plant · seed ${s}`}</option>`).join('')}</select></label>
        <label>Case <select id="inv-case" data-testid="inv-case">${sc.cases.map((c) => `<option value="${esc(c.id)}" ${c.id === st.caseId ? 'selected' : ''}>${esc(c.title)}</option>`).join('')}</select></label>
        <button class="btn primary" id="inv-run" data-testid="inv-run" ${st.running ? 'disabled' : ''}>${st.running ? 'Investigating…' : 'Investigate'}</button>
        <button class="btn" id="inv-live" ${st.running ? 'disabled' : ''} title="Calls Claude through the local dev server (needs a key)" aria-label="Run live with Claude (needs a key on the dev server)">Run live</button>
        <button class="btn" id="inv-rules" ${st.running ? 'disabled' : ''} title="Same tools on a fixed script, no model">Rules engine</button>
        <span class="src ${st.warn ? 'warn' : ''}" id="inv-src" data-testid="inv-src" role="status" aria-live="polite">${esc(st.source)}</span>
      </div>
      <div id="inv-body" aria-live="polite" aria-busy="${st.running}">${body()}</div>
      <p class="inv-foot">Scored on ${EVAL.seeds.length} seeded evaluation plants with 2 planted causes each (blade wear + one hidden cause: a wet supplier lot, one operator's changeover routine, or oven thermostat drift): Claude found <b>${e.causes.k} of ${e.causes.n}</b> causes (hidden ones: ${e.hidden.k} of ${e.hidden.n}) and confirmed <b>${e.extraConfirmed}</b> cause${e.extraConfirmed === 1 ? '' : 's'} that was not planted. The rules engine finds ${EVAL.rules.causes.k} of ${EVAL.rules.causes.n} but confirms ${EVAL.rules.extraConfirmed} false causes (lots that merely coincide with a drift). Mean cost ${usd(e.meanUsdPerInvestigation)} per investigation, at most ${e.maxTurns} turns. Reproduce offline: <span class="mono">npm run eval:investigator</span>.</p>
    </div>
  </section>`;
}

/** Cases without a planted context cause (e.g. the demo plant's valve leak): show what the generator injected there. */
function truthOfCase(caseId: string): string {
  const sc = st.sc!;
  const k = sc.cases.find((c) => c.id === caseId);
  if (!k) return '';
  const ids = new Set(k.flaggedIds);
  const causes = [...new Set(sc.plant.batches.filter((b) => ids.has(b.id) && b.truth?.cause).map((b) => b.truth!.cause!))];
  return `<p class="inv-truth" data-testid="inv-truth">Synthetic ground truth (hidden from the agent): ${causes.length ? causes.map(esc).join('; ') : 'no injected problem on these batches'}. No context variable (operator, lot, changeover, process variable) was planted for this case, so the honest answer is “not explained by the context data”; a confirmed cause here is a false positive.</p>`;
}

function hyps(): Hyp[] {
  const m = new Map<string, Hyp>();
  for (const e of st.events) {
    if (e.t === 'hypothesis') m.set(e.id, { id: e.id, statement: e.statement, variable: e.variable, tests: [] });
    if (e.t === 'test' && e.hypothesis_id && m.has(e.hypothesis_id)) m.get(e.hypothesis_id)!.tests.push(e.id);
    if (e.t === 'verdict' && m.has(e.id)) { const h = m.get(e.id)!; if (e.accepted) { h.verdict = e.verdict; h.refused = undefined; } else h.refused = e.note; }
  }
  return [...m.values()];
}

const VERDICT_LABEL: Record<string, string> = { confirmed: 'confirmed', rejected: 'rejected', inconclusive: 'inconclusive' };

function body(): string {
  if (!st.events.length) return `<div class="inv-empty">Pick a case and press <b>Investigate</b>. The trace shows every hypothesis, the test that decided it and the numbers.</div>`;
  const hs = hyps();
  const usage = st.events.filter((e): e is Extract<TraceEvent, { t: 'usage' }> => e.t === 'usage');
  const turns = usage.filter((u) => u.model !== CHEAP_MODEL).length;
  const cost = usage.reduce((s, u) => s + u.usd, 0);
  return `<div class="inv-grid">
    <div role="list" aria-label="Hypotheses and their verdicts"><h4>Hypotheses</h4>${hs.map((h) => `<div class="hyp ${h.verdict ?? 'open'}" data-testid="hyp" role="listitem"><div class="hyp-h"><span class="mono">${esc(h.id)}</span><span class="tag var">${esc(h.variable)}</span><span class="verdict ${h.verdict ?? 'open'}">${h.verdict ? VERDICT_LABEL[h.verdict] : 'testing…'}</span></div><div>${esc(h.statement)}</div>${h.tests.length ? `<div class="hyp-t mono">tests ${h.tests.map(esc).join(', ')}</div>` : ''}${h.refused && !h.verdict ? `<div class="hyp-r">${esc(h.refused)}</div>` : ''}</div>`).join('') || '<div class="inv-empty">Looking at the data first…</div>'}</div>
    <div><h4>Trace</h4><ol class="trace" data-testid="trace" aria-label="Investigation trace: every hypothesis, test and verdict in order">${st.events.map(row).filter(Boolean).join('')}</ol>
      ${usage.length ? `<div class="inv-cost mono" data-testid="inv-cost">${turns}/${MAX_TURNS} turns · ${usage.reduce((s, u) => s + u.input + u.cacheRead + u.cacheWrite, 0).toLocaleString('en-US')} in / ${usage.reduce((s, u) => s + u.output, 0).toLocaleString('en-US')} out tokens · ${usd(cost)}</div>` : ''}</div>
  </div>${st.report ? reportHtml(st.report) : ''}`;
}

function row(e: TraceEvent): string {
  switch (e.t) {
    case 'start': return `<li class="ev start"><b>Case</b> ${esc(e.signal)}</li>`;
    case 'thought': return `<li class="ev thought">“${esc(e.text.length > 240 ? e.text.slice(0, 240) + '…' : e.text)}”</li>`;
    case 'hypothesis': return `<li class="ev hyp-ev"><span class="mono">${esc(e.id)}</span> ${esc(e.statement)}</li>`;
    case 'look': return `<li class="ev look"><span class="mono">${esc(e.id)}</span> <span class="k">${esc(e.tool.replace(/_/g, ' '))}</span> ${esc(e.label)}<div>${esc(e.summary)}</div></li>`;
    case 'test': return `<li class="ev test ${e.significant ? 'sig' : ''}"><span class="mono">${esc(e.id)}</span> <span class="k">${esc(e.tool.replace(/_/g, ' '))}${e.hypothesis_id ? ` · ${esc(e.hypothesis_id)}` : ''}</span> ${esc(e.label)}<div>${esc(e.summary)}</div>${e.p !== null ? `<span class="pchip ${e.significant ? 'sig' : ''}">p ${fmtP(e.p)}</span>` : ''}</li>`;
    case 'verdict': return `<li class="ev verdict-ev ${e.accepted ? e.verdict : 'refused'}"><span class="mono">${esc(e.id)}</span> <b>${e.accepted ? esc(e.verdict) : `${esc(e.verdict)} refused by code`}</b> — ${esc(e.accepted ? e.reason : e.note ?? '')}</li>`;
    case 'error': return `<li class="ev err">${esc(e.text)}</li>`;
    default: return '';
  }
}

function reportHtml(r: Report): string {
  const sc = st.sc!;
  const clickable = st.seed === DEMO_SEED;
  const planted = sc.plant.planted.filter((c) => caseFor(sc, c)?.id === r.caseId);
  return `<div class="inv-report" data-testid="inv-report" role="region" aria-label="Investigation report">
    <h4>Report <span class="src">${r.engine === 'claude' ? `${PLANNER_MODEL} · closed by ${r.closedBy}` : 'rules engine'}</span></h4>
    ${r.summary ? `<p class="inv-sum">${esc(r.summary)}</p>` : ''}
    ${r.root_causes.map((c) => `<div class="rc ${c.status}">
      <div class="rc-h"><span class="rank">${c.rank}</span><b>${esc(c.title)}</b><span class="verdict ${c.status === 'confirmed' ? 'confirmed' : 'open'}">${c.status}</span>${c.counterfactual ? `<span class="save">${c.counterfactual.kg_per_month.toLocaleString('en-US')} kg · €${c.counterfactual.eur_per_month.toLocaleString('en-US')} / month</span>` : ''}</div>
      <table class="ev-t"><caption class="sr-only">Statistical tests behind this cause</caption><thead><tr><th>Test</th><th>Comparison</th><th class="r">n</th><th class="r">Δ pp</th><th class="r">p</th><th class="r">d / ρ</th></tr></thead><tbody>
        ${c.evidence.map((v) => `<tr><td class="mono">${esc(v.test_id)}</td><td>${esc(v.label)}</td><td class="r mono">${v.n_a ?? '—'}${v.n_b !== undefined ? ` / ${v.n_b}` : ''}</td><td class="r mono">${v.diff_pp ?? '—'}</td><td class="r mono">${fmtP(v.p)}</td><td class="r mono">${v.cohen_d ?? v.rho ?? '—'}</td></tr>`).join('')}
      </tbody></table>
      <div class="rc-b">Batches: ${c.batch_ids.slice(0, 10).map((id) => clickable ? `<button class="chip mono" data-id="${esc(id)}">${esc(id)}</button>` : `<span class="chip mono">${esc(id)}</span>`).join('')}${c.batch_ids.length > 10 ? ` +${c.batch_ids.length - 10}` : ''}${c.unknown_batch_ids.length ? ` <span class="hyp-r">${c.unknown_batch_ids.length} cited id(s) not in the data were dropped</span>` : ''}</div>
      <div class="rc-a"><b>Action:</b> ${esc(c.recommended_action)}${c.caveats ? ` <span style="color:var(--ink-3)">Caveat: ${esc(c.caveats)}</span>` : ''}</div>
    </div>`).join('') || '<p>No cause passed a significant test.</p>'}
    ${r.rejected.length ? `<p class="inv-rej"><b>Rejected:</b> ${r.rejected.map((h) => `${esc(h.id)} ${esc(h.statement)}`).join(' · ')}</p>` : ''}
    ${planted.length ? `<p class="inv-truth" data-testid="inv-truth">Synthetic ground truth (hidden from the agent): ${planted.map((c) => { const s = scoreReport(sc.plant.seed, c, r, sc.plant.planted); return `${esc(c.label)} — <b>${s.hit ? 'found' : 'missed'}</b>`; }).join('; ')}.</p>` : truthOfCase(r.caseId)}
  </div>`;
}

function paint() {
  const b = document.getElementById('inv-body');
  if (b) { b.innerHTML = body(); b.setAttribute('aria-busy', String(st.running)); }
  const s = document.getElementById('inv-src');
  if (s) { s.textContent = st.source; s.classList.toggle('warn', st.warn); }
  for (const id of ['inv-run', 'inv-live', 'inv-rules']) { const el = document.getElementById(id) as HTMLButtonElement | null; if (el) el.disabled = st.running; }
  const run = document.getElementById('inv-run');
  if (run) run.textContent = st.running ? 'Investigating…' : 'Investigate';
}

function push(e: TraceEvent) {
  st.events.push(e);
  if (e.t === 'report') st.report = e.report;
  paint();
}

async function replay(events: TraceEvent[], token: number) {
  for (const e of events) {
    if (token !== st.token) return;
    push(e);
    if (!reduced() && e.t !== 'usage' && e.t !== 'start') await sleep(e.t === 'test' ? 450 : 300);
  }
}

async function streamLive(token: number): Promise<boolean> {
  let res: Response;
  try {
    res = await fetch('/api/investigate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ seed: st.seed, caseId: st.caseId }) });
  } catch { return false; }
  if (!res.ok || !res.body || !(res.headers.get('content-type') ?? '').includes('ndjson')) return false;
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done || token !== st.token) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      const e = JSON.parse(line) as TraceEvent | { t: 'engine'; engine: string; reason?: string };
      if (e.t === 'engine') { st.source = e.engine === 'claude' ? `Live · ${PLANNER_MODEL}` : `Rules engine · ${e.reason ?? 'no model'}`; st.warn = e.engine !== 'claude'; paint(); continue; }
      push(e);
    }
  }
  return true;
}

async function run(mode: 'auto' | 'live' | 'rules') {
  if (st.running || !st.caseId) return;
  const token = ++st.token;
  st.events = []; st.report = null; st.running = true; st.warn = false;
  const sc = ensureScenario();
  const kase = sc.cases.find((c) => c.id === st.caseId)!;
  const rec = mode === 'auto' ? (await loadRecorded())[`${st.seed}|${st.caseId}`] : undefined;
  if (mode === 'auto' && rec) {
    const cost = rec.events.reduce((s, e) => s + (e.t === 'usage' ? e.usd : 0), 0);
    st.source = `Replay · recorded ${PLANNER_MODEL} run (${usd(cost)})`;
    paint();
    await replay(rec.events, token);
  } else if (mode !== 'rules') {
    st.source = 'Connecting…'; paint();
    const ok = await streamLive(token);
    if (!ok) {
      st.source = 'Rules engine · model not reachable from this page'; st.warn = true;
      const evs: TraceEvent[] = [];
      await runRulesInvestigation(sc.ds, kase, { onEvent: (e) => evs.push(e) });
      await replay(evs, token);
    }
  } else {
    st.source = 'Rules engine · no model'; st.warn = true;
    const evs: TraceEvent[] = [];
    await runRulesInvestigation(sc.ds, kase, { onEvent: (e) => evs.push(e) });
    await replay(evs, token);
  }
  if (token === st.token) { st.running = false; paint(); }
}

export function bindInvestigator(openBatch: (id: string) => void) {
  const plant = document.getElementById('inv-plant') as HTMLSelectElement | null;
  const kase = document.getElementById('inv-case') as HTMLSelectElement | null;
  plant?.addEventListener('change', () => {
    st.seed = Number(plant.value); st.token++; st.running = false; st.events = []; st.report = null; st.source = '';
    const sc = ensureScenario();
    if (kase) kase.innerHTML = sc.cases.map((c) => `<option value="${esc(c.id)}" ${c.id === st.caseId ? 'selected' : ''}>${esc(c.title)}</option>`).join('');
    paint();
  });
  kase?.addEventListener('change', () => { st.caseId = kase.value; st.token++; st.running = false; st.events = []; st.report = null; st.source = ''; paint(); });
  document.getElementById('inv-run')?.addEventListener('click', () => run('auto'));
  document.getElementById('inv-live')?.addEventListener('click', () => run('live'));
  document.getElementById('inv-rules')?.addEventListener('click', () => run('rules'));
  document.getElementById('inv-body')?.addEventListener('click', (e) => {
    const chip = (e.target as Element).closest('button.chip[data-id]') as HTMLElement | null;
    if (chip) { e.stopPropagation(); openBatch(chip.dataset.id!); }
  });
}
