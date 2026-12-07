import './style.css';
import type { Batch } from './lib/types.js';
import { generateDemoBatches } from './lib/synthetic.js';
import { analyze, DEFAULT_SETTINGS, type Analysis, type BatchResult, type Settings } from './lib/analyze.js';
import { defaultModel } from './lib/classifier.js';
import { CATEGORY_INFO, DESTINATIONS, type Destination } from './lib/routing.js';
import { parseBatchesCsv, toCsv, CSV_HEADER, FIELDS, REQUIRED, type Field, type Mapping, type ParseResult } from './lib/csv.js';
import { briefSourceLabel, deterministicBrief, toBriefInput, type BriefResult } from './lib/brief.js';
import { SEED_SWEEP, NOTE_LLM_EVAL, LIVE_SWEEP } from './lib/evalResults.js';
import { runLive, scoreLive, DEFAULT_LIVE } from './lib/live.js';
import { investigatorSection, bindInvestigator } from './investigatorUi.js';
import { duelSection, bindDuel } from './duelUi.js';
import { liveSection, bindLive } from './liveUi.js';
import { MAX_NOTES_PER_CALL, MAX_NOTE_CHARS, type LlmLabel } from './lib/noteLlm.js';

// ---------- state ----------
type Source = 'demo' | 'upload';
const state: { source: Source; demo: Batch[]; upload: Batch[]; uploadName: string; settings: Settings; analysis: Analysis | null; brief: BriefResult | null; briefLoading: boolean; pending: { name: string; text: string; parsed: ParseResult } | null; noteLlm: Map<string, LlmLabel>; noteSrc: BriefResult | null; noteLoading: boolean } = {
  source: 'demo',
  demo: generateDemoBatches(),
  upload: [],
  uploadName: '',
  settings: { ...DEFAULT_SETTINGS },
  analysis: null,
  brief: null,
  briefLoading: false,
  pending: null,
  noteLlm: new Map(),
  noteSrc: null,
  noteLoading: false,
};

// ---------- helpers ----------
const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const kg = (x: number) => (Math.abs(x) >= 10000 ? `${(x / 1000).toFixed(1)} t` : `${Math.round(x).toLocaleString('en-US')} kg`);
const int = (x: number) => Math.round(x).toLocaleString('en-US');
const eur = (x: number) => `€${Math.round(x).toLocaleString('en-US')}`;
const pct = (x: number, d = 1) => `${x.toFixed(d)}%`;
const LOGO = `<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="currentColor" opacity=".92"/><path d="M8 9h16l-6 8v6l-4 2v-8z" fill="none" stroke="#7fd1a4" stroke-width="2.2" stroke-linejoin="round"/></svg>`;

/** A new data set starts again from the rule layer: Haiku answers belong to the notes they were asked about. */
function resetNoteLlm() {
  state.noteLlm = new Map();
  state.noteSrc = null;
}

function batches(): Batch[] {
  return state.source === 'demo' ? state.demo : state.upload;
}

function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- render ----------
function render() {
  const data = batches();
  state.analysis = data.length ? analyze(data, state.settings, undefined, state.noteLlm) : null;
  const a = state.analysis;
  const app = $('#app');
  app.innerHTML = `
  <header class="top"><div class="wrap">
    <div class="brand">${LOGO}YieldGuard</div>
    ${state.source === 'demo' ? '<span class="synthetic" title="All plant data on this page is generated. No real company data.">Synthetic demo data</span>' : `<span class="synthetic" style="border-color:var(--recover);color:var(--recover)">Your data · ${esc(state.uploadName)}</span>`}
    <span class="spacer"></span>
    <div class="seg" role="group" aria-label="Data source">
      <button data-src="demo" aria-pressed="${state.source === 'demo'}">Demo plant</button>
      <button data-src="upload" aria-pressed="${state.source === 'upload'}">Your CSV</button>
    </div>
  </div></header>
  <main class="wrap">
    ${state.source === 'upload' ? uploadPanel() : ''}
    ${a ? dashboard(a) : ''}
  </main>
  <div class="tip" id="tip"></div>
  <div class="scrim" id="scrim"></div>
  <aside class="drawer" id="drawer" aria-modal="true" role="dialog" aria-label="Batch detail"></aside>`;
  bind();
}

function uploadPanel(): string {
  return `<section class="block"><div class="drop panel" id="drop">
    <p style="margin:0 0 10px"><b>Drop a batch CSV here</b> or <label class="btn" style="display:inline-flex"><input type="file" id="file" accept=".csv,text/csv" hidden />choose file</label></p>
    <p style="margin:0;font-size:13px">One row per batch. Columns: <span class="mono" style="font-size:12px">${CSV_HEADER.slice(0, FIELDS.length).join(', ')}, waste1_kg, waste1_note …</span>. Headers named differently (in_kg, out_kg, lot …) are matched automatically or mapped by you in the next step. Everything is analysed in your browser; nothing is uploaded.</p>
    <p style="margin:12px 0 0"><button class="btn" id="tpl">Download template</button> <button class="btn" id="sample">Download the demo plant as CSV</button></p>
    <div class="errors" id="errors"></div>
    ${state.pending ? mappingPanel(state.pending.parsed) : ''}
  </div>${state.upload.length ? '' : demoCta()}</section>`;
}

/** Shown when required columns were not found by name or alias: the user maps them by hand. */
function mappingPanel(p: ParseResult): string {
  const opts = (f: Field) => `<option value="-1">${REQUIRED.includes(f) ? 'choose a column' : 'not in this file'}</option>` + p.headers.map((h, i) => `<option value="${i}" ${p.mapping[f] === i ? 'selected' : ''}>${esc(h || `column ${i + 1}`)}</option>`).join('');
  return `<form class="mapping" id="mapping" data-testid="mapping">
    <p><b>Match your columns.</b> ${p.missing.length} required column${p.missing.length > 1 ? 's were' : ' was'} not found by name: <span class="mono">${p.missing.join(', ')}</span>. Pick the matching column of <span class="mono">${esc(state.pending!.name)}</span> for each field.</p>
    <div class="map-grid">${FIELDS.map((f) => `<label class="${REQUIRED.includes(f) ? 'req' : ''}"><span class="mono">${f}${REQUIRED.includes(f) ? ' *' : ''}</span><select name="${f}" data-testid="map-${f}">${opts(f)}</select></label>`).join('')}</div>
    <p style="margin:12px 0 0"><button class="btn primary" type="submit" data-testid="map-apply">Analyse with this mapping</button> <span style="font-size:12px;color:var(--ink-3)">* required · weights in kg · dates as YYYY-MM-DD</span></p>
  </form>`;
}

function demoCta(): string {
  return `<div class="demo-cta"><button class="btn primary demo-btn" id="demo" data-testid="demo">Load realistic sample demo <span aria-hidden="true">→</span></button>
    <span class="demo-note">One click · synthetic 3-line food plant (bakery, salad, yogurt), ${int(state.demo.length)} batches · full results instantly · no upload, no AI call</span></div>`;
}

/** One click: synthetic plant → full deterministic dashboard, scrolled to the results. */
function loadDemo() {
  state.source = 'demo';
  state.settings = { ...DEFAULT_SETTINGS };
  state.brief = null;
  resetNoteLlm();
  render();
  const k = document.querySelector<HTMLElement>('.kpis');
  if (k) {
    k.scrollIntoView({ behavior: 'smooth', block: 'start' });
    k.classList.remove('flash');
    void k.offsetWidth;
    k.classList.add('flash');
  }
}

function dashboard(a: Analysis): string {
  const t = a.totals;
  const pm = 30 / a.periodDays;
  return `
  <section class="hero">
    <div>
      <div class="eyebrow">Rethinking waste · food loss in production · ${int(t.batches)} batches · ${Math.round(a.periodDays)} days</div>
      <h1>Find the food waste <em>nobody wrote down.</em></h1>
      <p class="lede">Yield loss that nobody records is edible food that quietly ends up in landfill. YieldGuard closes the mass balance on every batch, flags the missing kilograms before a plain tolerance would, and routes surplus to donation, animal feed, digestion or compost. Unsure and safety-flagged notes are queued for a person to confirm.</p>
      ${demoCta()}
      ${state.source === 'demo' ? `<a class="duel-link" href="#duel" data-testid="duel-link">Or break the plant yourself: hide a cause, seal it, watch the detective find it <span aria-hidden="true">↓</span></a>` : ''}
    </div>
    <div class="equation" aria-label="Mass balance equation">
      <b>input</b> = product<br/>
      &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;+ known process loss <span class="hint">(bake, evaporation)</span><br/>
      &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;+ recorded waste <span class="hint">(classified, routed)</span><br/>
      &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;+ <span class="l">unaccounted loss ← what we hunt</span>
    </div>
  </section>

  <div class="kpis">
    <div class="kpi"><div class="k">Input processed</div><div class="v">${kg(t.inputKg)}</div><div class="s">${int(t.batches)} batches, ${a.lines.length} lines</div></div>
    <div class="kpi loss"><div class="k">Unaccounted loss</div><div class="v">${kg(t.unaccountedKg)}</div><div class="s">${pct(t.unaccountedPct, 2)} of input · ${int(t.unaccountedKg * pm)} kg/month</div></div>
    <div class="kpi loss"><div class="k">Batches flagged</div><div class="v">${int(t.flagged)}</div><div class="s">${eur(t.costAtRiskEur)} material lost on them</div></div>
    <div class="kpi good"><div class="k">Can leave landfill</div><div class="v">${kg(t.divertibleKg * pm)}<span style="font-size:14px">/mo</span></div><div class="s">${pct(t.diversionRatePotential * 100, 0)} of recorded waste</div></div>
  </div>

  <section class="block" id="balance">
    <div class="block-head"><span class="idx">01</span><h2>Where the mass goes</h2><p>Per line, share of input. The red sliver is food that left the plant without a record — invisible to any waste report.</p></div>
    <div class="panel pad">${massBalanceBars(a)}
      <div class="legend" role="list" aria-label="Chart legend"><span role="listitem"><i aria-hidden="true" style="background:var(--output)"></i>Product</span><span role="listitem"><i aria-hidden="true" style="background:var(--process)"></i>Known process loss</span><span role="listitem"><i aria-hidden="true" style="background:var(--recorded)"></i>Recorded waste</span><span role="listitem"><i aria-hidden="true" style="background:var(--loss)"></i>Unaccounted</span></div>
    </div>
  </section>

  <section class="block" id="timeline">
    <div class="block-head"><span class="idx">02</span><h2>Unaccounted loss per batch</h2><p>Robust z-score (median/MAD) catches sudden spikes; a CUSUM per line and shift catches slow drifts while single batches still sit under the tolerance line. Retrospective analysis: each line's baseline is computed over the whole period shown. Click a point for the batch.</p></div>
    <div class="panel pad">
      <div class="controls" style="margin-bottom:10px">
        <label>Tolerance <input type="range" id="tol" min="1" max="6" step="0.5" value="${a.settings.tolerancePct}" /> <span class="mono" id="tolv">${pct(a.settings.tolerancePct)}</span></label>
        <span><svg width="10" height="10" aria-hidden="true" focusable="false"><circle cx="5" cy="5" r="4" fill="var(--ink-3)"/></svg> day shift</span>
        <span><svg width="10" height="10" aria-hidden="true" focusable="false"><rect x="1" y="1" width="8" height="8" fill="var(--ink-3)"/></svg> night shift</span>
        <span style="color:var(--flag)"><span aria-hidden="true">●</span> spike / over tolerance</span><span style="color:var(--drift)"><span aria-hidden="true">●</span> drift</span>
      </div>
      ${timeline(a)}
    </div>
  </section>

  ${liveSection(batches(), state.settings)}

  <section class="block" id="actions">
    <div class="block-head"><span class="idx">03</span><h2>What to do about it</h2><p>Ranked by the food recovery hierarchy: prevention first, then feeding people, then everything else.</p></div>
    <div class="recs">${a.recommendations.map(recCard).join('')}</div>
  </section>

  <section class="block grid2" id="routing">
    <div>
      <div class="block-head"><span class="idx">04</span><h2>Recorded waste, routed</h2><p>Operator notes are read in the browser by a food-safety lexicon with a small Naive Bayes fallback. Any hazard hint sends the note to the unsafe stream; every other stream goes to its highest safe rung. Today's baseline: everything to mixed waste.</p></div>
      <div class="panel pad">${ladder(a)}</div>
    </div>
    <div>
      <div class="block-head"><span class="idx">&nbsp;</span><h2>By waste stream</h2><p data-testid="review-line">${t.reviewQueue ? `${t.reviewQueue} notes are queued for a human: the reader was unsure, or saw a safety hint.` : 'No note needs a human check.'}</p></div>
      <div class="panel"><table><thead><tr><th>Stream</th><th class="r">kg</th><th>Route</th></tr></thead><tbody>
        ${a.byCategory.map((c) => `<tr tabindex="-1"><td>${esc(CATEGORY_INFO[c.category].label)}<div style="color:var(--ink-3);font-size:12px">${esc(CATEGORY_INFO[c.category].why)}</div></td><td class="r mono">${int(c.kg)}</td><td>${esc(DESTINATIONS[c.route].label)}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="panel pad" style="margin-top:14px">
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><button class="btn" id="llm-notes" data-testid="llm-notes" ${t.reviewQueue ? '' : 'disabled'}>${state.noteLoading ? 'Reading…' : 'Second reader: Claude Haiku'}</button><span class="src ${state.noteSrc && briefSourceLabel(state.noteSrc).warn ? 'warn' : ''}" id="nsrc" data-testid="nsrc">${state.noteSrc ? esc(briefSourceLabel(state.noteSrc).text) : ''}</span></div>
        <p style="font-size:12px;color:var(--ink-3);margin:10px 0 0">Optional. Sends only the note texts in the review queue (up to ${NOTE_LLM_CAP} different notes; no weights, batch ids or lines) and gets strict JSON back. Haiku can add an unsafe flag but can never clear a hazard the lexicon found. Without a key, or if the model fails, the rule-layer routing stays and the label says so.</p>
      </div>
    </div>
  </section>

  <section class="block grid2" id="brief-sec">
    <div>
      <div class="block-head"><span class="idx">05</span><h2>Flagged batches</h2><p>${int(t.flagged)} of ${int(t.batches)}. Click a row for its full mass balance.</p></div>
      <div class="panel scroll"><table id="flags"><thead><tr><th>Batch</th><th>Line · shift</th><th class="r">Unacc.</th><th>Signal</th></tr></thead><tbody>
        ${a.results.filter((r) => r.flagged).sort((x, y) => y.unaccountedPct - x.unaccountedPct).map((r) => `<tr data-id="${esc(r.batch.id)}" tabindex="0"><td class="mono">${esc(r.batch.id)}<div style="color:var(--ink-3);font-size:12px">${esc(r.batch.date)}</div></td><td>${esc(r.batch.line)} · ${r.batch.shift}</td><td class="r mono">${pct(r.unaccountedPct)}</td><td>${r.flags.map((f) => `<span class="tag ${f}">${f.replace('_', ' ')}</span>`).join('')}</td></tr>`).join('') || '<tr><td colspan="4">Nothing flagged at this tolerance.</td></tr>'}
      </tbody></table></div>
    </div>
    <div>
      <div class="block-head"><span class="idx">06</span><h2>Shift brief</h2><p>Claude Haiku turns the numbers into a handover note. Only totals and the top recommendations are sent, never the batch rows. Offline, a rule-based engine writes it, and the source label says so.</p></div>
      <div class="panel pad">
        <div style="display:flex;gap:10px;align-items:center;margin-bottom:14px"><button class="btn primary" id="gen">${state.briefLoading ? 'Writing…' : 'Write shift brief'}</button><span class="src ${state.brief && briefSourceLabel(state.brief).warn ? 'warn' : ''}" id="bsrc">${state.brief ? esc(briefSourceLabel(state.brief).text) : ''}</span></div>
        <div class="brief ${state.brief ? '' : 'empty'}" id="brief">${state.brief ? esc(state.brief.text) : 'Press the button to generate a brief for the next shift supervisor.'}</div>
      </div>
    </div>
  </section>

  <section class="block" id="model">
    <div class="block-head"><span class="idx">07</span><h2>Model card</h2><p>Honest numbers. Detector scores use the ground-truth labels that exist only in the synthetic plant (4 injected problems); the note reader is scored on held-out notes it had never seen, with unsafe recall shown separately.</p></div>
    <div class="panel mc">${modelCard(a)}</div>
  </section>

  ${state.source === 'demo' ? investigatorSection() : ''}
  ${state.source === 'demo' ? duelSection() : ''}

  <footer>
    <span>YieldGuard · MIT licensed · Built for Arbiter Hacks V1, Theme Track “Rethinking Waste”.</span>
    <span>${state.source === 'demo' ? 'All plant data shown is synthetic and generated in your browser (seeded, reproducible).' : 'Your file was analysed locally in this browser.'}</span>
  </footer>`;
}

function massBalanceBars(a: Analysis): string {
  return a.lines.map((l) => {
    const parts = [
      { v: l.outputKg, c: 'var(--output)', n: 'Product' },
      { v: l.processLossKg, c: 'var(--process)', n: 'Known process loss' },
      { v: l.recordedKg, c: 'var(--recorded)', n: 'Recorded waste' },
      { v: l.unaccountedKg, c: 'var(--loss)', n: 'Unaccounted' },
    ];
    const tot = parts.reduce((s, p) => s + Math.max(0, p.v), 0) || 1;
    const sample = a.results.find((r) => r.batch.line === l.line)!.batch.product;
    return `<div class="mb-row">
      <div class="mb-name">${esc(l.line)}<small>${esc(sample)}</small></div>
      <div class="mb-bar">${parts.map((p) => `<span style="width:${((Math.max(0, p.v) / tot) * 100).toFixed(2)}%;background:${p.c}" title="${p.n}: ${int(p.v)} kg (${((p.v / tot) * 100).toFixed(1)}%)"></span>`).join('')}</div>
      <div class="mb-loss"><div class="v">${pct((l.unaccountedKg / l.inputKg) * 100, 2)}</div><div class="s">${int(l.unaccountedKg)} kg unaccounted · ${l.flagged} flagged</div></div>
    </div>`;
  }).join('');
}

function timeline(a: Analysis): string {
  const W = 1180, rowH = 120, padL = 120, padR = 16, top = 14;
  const dates = [...new Set(a.results.map((r) => r.batch.date))].sort();
  const t0 = Date.parse(dates[0]);
  const t1 = Date.parse(dates[dates.length - 1]) || t0 + 1;
  const x = (d: string, shift: string) => padL + ((Date.parse(d) - t0 + (shift === 'night' ? 43200000 : 0)) / Math.max(1, t1 - t0 + 43200000)) * (W - padL - padR);
  const H = top + a.lines.length * rowH + 24;
  let svg = `<svg class="tl" viewBox="0 0 ${W} ${H}" role="img" aria-label="Unaccounted loss per batch over time, by line">`;
  a.lines.forEach((l, i) => {
    const rs = a.results.filter((r) => r.batch.line === l.line);
    const vals = rs.map((r) => r.unaccountedPct);
    const maxV = Math.max(a.settings.tolerancePct * 1.6, ...vals.filter((v) => v < 50));
    const minV = Math.min(0, ...vals.filter((v) => v > -5));
    const y0 = top + i * rowH, y1 = y0 + rowH - 26;
    const y = (v: number) => y1 - ((Math.max(minV, Math.min(maxV, v)) - minV) / (maxV - minV)) * (y1 - y0 - 6);
    svg += `<text class="lname" x="0" y="${y0 + 16}">${esc(l.line)}</text><text x="0" y="${y0 + 32}">median ${pct(l.medianUnaccountedPct)}</text>`;
    for (const g of [0, a.settings.tolerancePct]) svg += `<line class="${g ? 'tol' : 'grid'}" x1="${padL}" x2="${W - padR}" y1="${y(g)}" y2="${y(g)}"/><text x="${padL - 6}" y="${y(g) + 4}" text-anchor="end">${g}%</text>`;
    for (const r of rs) {
      const cx = x(r.batch.date, r.batch.shift), cy = y(r.unaccountedPct);
      const color = r.flags.includes('drift') ? 'var(--drift)' : r.flagged ? 'var(--flag)' : 'var(--ink-3)';
      const op = r.flagged ? 1 : 0.45;
      const attrs = `class="pt" data-id="${esc(r.batch.id)}" fill="${color}" fill-opacity="${op}"`;
      svg += r.batch.shift === 'night' ? `<rect ${attrs} x="${cx - 3.5}" y="${cy - 3.5}" width="7" height="7"/>` : `<circle ${attrs} cx="${cx}" cy="${cy}" r="4"/>`;
    }
  });
  const ticks = dates.filter((_, i) => i % 6 === 0);
  for (const d of ticks) svg += `<text x="${x(d, 'day')}" y="${H - 4}" text-anchor="middle">${d.slice(5)}</text>`;
  return svg + '</svg>';
}

function recCard(r: Analysis['recommendations'][number]): string {
  return `<article class="panel rec ${r.rung}">
    <div class="rung">${esc(DESTINATIONS[r.rung].rank)} · ${esc(DESTINATIONS[r.rung].label)}</div>
    <h3>${esc(r.title)}</h3>
    <p>${esc(r.detail)}</p>
    ${r.evidence.length ? `<div class="chips">${r.evidence.slice(0, 8).map((id) => `<button class="chip" data-id="${esc(id)}">${esc(id)}</button>`).join('')}${r.evidence.length > 8 ? `<span class="chip">+${r.evidence.length - 8}</span>` : ''}</div>` : ''}
    <div class="impact">${r.kgPerMonth ? `<div>${int(r.kgPerMonth)} <span>kg/month</span></div>` : ''}${r.eurPerMonth ? `<div>${eur(r.eurPerMonth)} <span>/month</span></div>` : ''}</div>
  </article>`;
}

function ladder(a: Analysis): string {
  const pm = 30 / a.periodDays;
  const max = Math.max(1, ...a.byDestination.map((d) => d.kg));
  const prevented = a.recommendations.filter((r) => r.rung === 'prevent').reduce((s, r) => s + r.kgPerMonth, 0);
  const rows: { d: Destination; kg: number; note?: string }[] = (Object.keys(DESTINATIONS) as Destination[]).map((d) => ({
    d,
    kg: d === 'prevent' ? prevented / pm : a.byDestination.find((x) => x.dest === d)?.kg ?? 0,
  }));
  const top = Math.max(max, rows[0].kg);
  return `<div class="ladder">${rows.map((r) => `<div class="rung-row"><div class="rk">${DESTINATIONS[r.d].rank}</div>
    <div class="bar ${r.d}"><span style="width:${((r.kg / top) * 100).toFixed(1)}%"></span><label>${esc(DESTINATIONS[r.d].label)}</label></div>
    <div class="kg">${int(r.kg * pm)}<span style="color:var(--ink-3);font-weight:400"> kg/mo</span></div></div>`).join('')}</div>
    <p style="font-size:12px;color:var(--ink-3);margin:12px 0 0">Rung 1 = waste the recommendations above would stop at source. Rungs 2–6 = recorded waste by recommended destination.</p>`;
}

const NOTE_LLM_CAP = 40;

function liveF1(a: Analysis): string {
  const s = scoreLive(runLive(a.results.map((r) => r.batch), { ...DEFAULT_LIVE, ...a.settings }));
  return `F1 ${s.f1.toFixed(3)} (${s.tp} TP, ${s.fp} FP, ${s.fn} FN)`;
}

function modelCard(a: Analysis): string {
  const m = defaultModel();
  const d = a.detector;
  const h = m.handwritten;
  const ho = m.hybridHeldout;
  const lh = NOTE_LLM_EVAL.heldout;
  const f = (x: number) => x.toFixed(3);
  return `
    <div><div class="k">Anomaly detector · F1 on this plant</div><div class="v">${d ? f(d.f1) : '—'}</div><div class="s">${d ? `precision ${d.precision.toFixed(2)} · recall ${d.recall.toFixed(2)} (${d.tp} TP, ${d.fp} FP, ${d.fn} FN). <span data-testid="live-f1">No hindsight (LIVE): ${liveF1(a)}; mean ${f(LIVE_SWEEP.mean)} over ${LIVE_SWEEP.seeds} plants.</span>` : 'needs labelled data'}</div></div>
    <div><div class="k">Baseline · plain tolerance threshold</div><div class="v">${d ? f(d.baseline.f1) : '—'}</div><div class="s" data-testid="baseline">${d ? `Baseline vs ours: a plain ${pct(a.settings.tolerancePct)} per-batch tolerance gets F1 ${f(d.baseline.f1)} (${d.baseline.fn} missed); the full detector gets ${f(d.f1)}.` : 'needs labelled data'}</div></div>
    <div><div class="k">Detector · ${SEED_SWEEP.seeds} other seeded plants</div><div class="v">${f(SEED_SWEEP.full.mean)}</div><div class="s">mean F1; worst plant ${f(SEED_SWEEP.full.min)}. Tolerance-only on the same plants: mean ${f(SEED_SWEEP.toleranceOnly.mean)}, worst ${f(SEED_SWEEP.toleranceOnly.min)}. Reproduce: <span class="mono">npm run eval:seeds</span></div></div>
    <div><div class="k">Note reader · held-out notes</div><div class="v" data-testid="note-acc">${pct(ho.accuracy * 100, 0)}</div><div class="s" data-testid="note-card">${ho.n} held-out off-template notes, scored once (chance 12.5%). Unsafe recall ${ho.unsafeCaught} of ${ho.unsafeTotal}; ${ho.unsafeFalseAlarms} harmless notes sent to unsafe out of caution; ${ho.toReview} go to human review. With Claude Haiku as second reader on every note: ${lh.rulesHaiku.correct}% and ${lh.rulesHaiku.unsafeCaught} of ${lh.unsafe} (button above, review queue only: ${lh.rulesHaikuReviewOnly.correct}%). History: Naive Bayes alone scored ${pct(h.accuracy * 100, 0)} on the first ${h.n} hand-written notes (unsafe ${m.handwritten.confusion.unsafe?.unsafe ?? 0} of 8) and ${pct(m.nbHeldout.accuracy * 100, 0)} on this set (unsafe ${m.nbHeldout.unsafeCaught} of ${m.nbHeldout.unsafeTotal}).</div></div>
    <div class="mc-note">Note reader: a food-safety lexicon (English plus Turkish shop-floor words) decides first, a small Naive Bayes model trained on synthetic notes is the fallback, and Claude Haiku is an optional second reader. It is deliberately biased: when unsure between unsafe and anything else it says unsafe and asks a person. The held-out notes were written by a separate AI session that never saw the lexicon, and were scored once; the lexicon scores ${m.hybridOld.correct} of ${m.hybridOld.n} on the first 64 notes, but it was written while looking at them, so that is not a test. All of these notes are AI-written and it is not tested on real operator notes; ${ho.unsafeTotal} unsafe notes is a small sample, so treat ${ho.unsafeCaught} of ${ho.unsafeTotal} as “no miss seen yet”, not as proof. Template hold-out (Naive Bayes): ${pct(m.holdout.accuracy * 100, 0)}; unseen template phrasing: ${pct(m.unseen.accuracy * 100, 0)}. Detector: median/MAD + CUSUM + tolerance, run retrospectively over the whole period (a line's baseline uses all of its batches, including later ones). ${d && d.fp ? `The ${d.fp} "false positive${d.fp > 1 ? 's' : ''}" on this plant ${d.fp > 1 ? 'are' : 'is'} mostly early drift batches under the +1.0 pp labelling cut-off.` : ''} No GPU, no cloud for the core.</div>`;
}

const NOTE_SOURCE = { rules: 'lexicon', nb: 'Naive Bayes', llm: 'Claude Haiku', 'rules+llm': 'lexicon + Claude Haiku' } as const;

// ---------- drawer ----------
function openBatch(id: string) {
  const a = state.analysis;
  const r = a?.results.find((x) => x.batch.id === id);
  if (!r) return;
  const d = $('#drawer');
  d.innerHTML = drawerHtml(r);
  document.body.classList.add('open');
  ($('.close', d) as HTMLButtonElement).focus();
  $('.close', d).addEventListener('click', closeDrawer);
}
function closeDrawer() { document.body.classList.remove('open'); }

function drawerHtml(r: BatchResult): string {
  const b = r.batch;
  const steps = [
    { n: 'Input', v: b.inputKg, c: 'var(--ink-2)' },
    { n: 'Product', v: -b.outputKg, c: 'var(--output)' },
    { n: 'Known process loss', v: -r.processLossKg, c: 'var(--process)' },
    { n: 'Recorded waste', v: -r.recordedKg, c: 'var(--recorded)' },
  ];
  let run = 0;
  const rows = steps.map((s) => {
    const from = s.v > 0 ? 0 : run + s.v;
    const w = Math.abs(s.v);
    run += s.v;
    return { ...s, left: from, w };
  });
  const scale = (v: number) => `${(Math.max(0, v) / b.inputKg) * 100}%`;
  return `<button class="btn close" aria-label="Close">Close</button>
    <div class="src">${esc(b.line)} · ${b.shift} shift · ${esc(b.date)}</div>
    <h3 class="mono">${esc(b.id)}</h3>
    <div style="color:var(--ink-2);font-size:14px">${esc(b.product)} · €${b.costPerKg.toFixed(2)}/kg input</div>
    <div class="wf">${rows.map((s) => `<div class="wf-row"><div>${s.n}</div><div class="track"><span style="left:${scale(s.left)};width:${scale(s.w)};background:${s.c}"></span></div><div class="kg">${s.v > 0 ? '' : '−'}${int(Math.abs(s.v))} kg</div></div>`).join('')}
      <div class="wf-row" style="font-weight:600"><div style="color:var(--loss)">Unaccounted</div><div class="track"><span style="left:${scale(Math.min(run, 0) + 0)};width:${scale(Math.abs(run))};background:var(--loss)"></span></div><div class="kg" style="color:var(--loss)">${int(r.unaccountedKg)} kg</div></div>
    </div>
    <div class="callout ${r.flagged ? '' : 'ok'}">${r.flagged ? `<b>${pct(r.unaccountedPct, 2)} of input unaccounted</b> (z = ${r.z.toFixed(1)}, CUSUM = ${r.cusum.toFixed(1)}). ${esc(r.probableCause)} Cost: ${eur(r.costEur)}.` : `Within normal range: ${pct(r.unaccountedPct, 2)} unaccounted (z = ${r.z.toFixed(1)}).`}</div>
    <h4 style="margin:22px 0 6px">Recorded waste on this batch</h4>
    <table><thead><tr><th>Operator note</th><th class="r">kg</th><th>Classified as</th></tr></thead><tbody>
      ${r.waste.map((w) => `<tr><td>“${esc(w.note)}”</td><td class="r mono">${int(w.kg)}</td><td>${esc(CATEGORY_INFO[w.category].label)}<div style="font-size:12px;color:var(--ink-3)">${esc(NOTE_SOURCE[w.source])}${w.source === 'nb' ? ` · ${w.confidence >= 0.995 ? '&gt;99%' : pct(w.confidence * 100, 0)} conf.` : ''}${w.unsafeSignal && w.category === 'unsafe' ? ` · ${w.unsafeSignal === 'strong' ? 'hazard word' : 'safety hint'}` : ''}${w.needsReview ? ' · <b style="color:var(--drift)">review</b>' : ''} → ${esc(DESTINATIONS[w.route].label)}</div></td></tr>`).join('') || '<tr><td colspan="3">No waste recorded.</td></tr>'}
    </tbody></table>
    ${b.truth ? `<p style="font-size:12px;color:var(--ink-3);margin-top:18px">Synthetic ground truth (hidden from the detector): ${b.truth.anomaly ? `anomaly — ${esc(b.truth.cause)}` : 'normal batch'}.</p>` : ''}`;
}

// ---------- events ----------
async function writeBrief() {
  const a = state.analysis;
  if (!a || state.briefLoading) return;
  state.briefLoading = true;
  $('#gen').textContent = 'Writing…';
  const input = toBriefInput(a);
  try {
    const res = await fetch('/api/brief', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
    if (!res.ok) throw new Error(String(res.status));
    state.brief = await res.json();
  } catch {
    state.brief = { source: 'deterministic', text: deterministicBrief(input), note: 'static hosting or network error', reason: 'unreachable' };
  }
  state.briefLoading = false;
  $('#gen').textContent = 'Write shift brief';
  $('#brief').textContent = state.brief!.text;
  $('#brief').classList.remove('empty');
  const label = briefSourceLabel(state.brief!);
  $('#bsrc').textContent = label.text;
  $('#bsrc').classList.toggle('warn', label.warn);
}

/** Optional second reader for the review queue. Any failure keeps the rule-layer routing and says why. */
async function readNotesWithLlm() {
  const a = state.analysis;
  if (!a || state.noteLoading) return;
  const notes = [...new Set(a.results.flatMap((r) => r.waste.filter((w) => w.needsReview && w.source !== 'rules+llm' && w.note.length > 0 && w.note.length <= MAX_NOTE_CHARS).map((w) => w.note)))].slice(0, NOTE_LLM_CAP);
  if (!notes.length) return;
  state.noteLoading = true;
  $('#llm-notes').textContent = 'Reading…';
  let src: BriefResult = { source: 'rules', text: '' };
  let read = 0;
  try {
    for (let i = 0; i < notes.length; i += MAX_NOTES_PER_CALL) {
      const batch = notes.slice(i, i + MAX_NOTES_PER_CALL);
      const res = await fetch('/api/classify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ notes: batch }) });
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { source: string; labels: LlmLabel[] | null; note?: string; reason?: BriefResult['reason'] };
      if (!body.labels || body.labels.length !== batch.length) { src = { source: 'rules', text: '', note: body.note ?? 'no model answer', reason: body.reason ?? 'model_error' }; break; }
      batch.forEach((t, k) => state.noteLlm.set(t, body.labels![k]));
      read += batch.length;
      src = { source: body.source, text: '' };
    }
  } catch {
    src = { source: 'rules', text: '', note: 'static hosting or network error', reason: 'unreachable' };
  }
  if (read && !src.reason) src.note = `${read} different note${read > 1 ? 's' : ''} re-read`;
  else if (read) src.note = `${src.note} · ${read} notes were re-read before that`;
  state.noteSrc = src;
  state.noteLoading = false;
  const y = scrollY;
  render();
  scrollTo(0, y);
}

function applyParsed(name: string, text: string, parsed: ParseResult) {
  if (parsed.missing.length && parsed.headers.length) {
    // Required columns not found by name or alias: let the user map them.
    state.pending = { name, text, parsed };
    render();
    return;
  }
  if (!parsed.batches.length) {
    state.pending = null;
    $('#errors').textContent = parsed.errors.slice(0, 5).join(' ') || 'No valid rows.';
    return;
  }
  state.pending = null;
  state.upload = parsed.batches;
  state.uploadName = name;
  state.brief = null;
  resetNoteLlm();
  render();
  if (parsed.errors.length) console.warn('Skipped rows:', parsed.errors);
}

function loadFile(file: File) {
  file.text().then((text) => applyParsed(file.name, text, parseBatchesCsv(text)));
}

function bind() {
  document.querySelectorAll<HTMLButtonElement>('[data-src]').forEach((b) => b.addEventListener('click', () => {
    state.source = b.dataset.src as Source;
    state.brief = null;
  resetNoteLlm();
    state.pending = null;
    render();
  }));
  const tol = document.getElementById('tol') as HTMLInputElement | null;
  tol?.addEventListener('input', () => { $('#tolv').textContent = pct(+tol.value); });
  tol?.addEventListener('change', () => { state.settings.tolerancePct = +tol.value; const y = scrollY; render(); scrollTo(0, y); });
  document.getElementById('gen')?.addEventListener('click', writeBrief);
  document.getElementById('llm-notes')?.addEventListener('click', readNotesWithLlm);
  document.getElementById('demo')?.addEventListener('click', loadDemo);
  bindInvestigator(openBatch);
  bindDuel();
  bindLive(openBatch);
  $('#app').addEventListener('click', (e) => {
    const el = (e.target as Element).closest('[data-id]') as HTMLElement | null;
    if (el && !el.closest('#drawer')) openBatch(el.dataset.id!);
  });
  $('#flags')?.addEventListener('keydown', (e) => {
    const tr = (e.target as Element).closest('tr[data-id]') as HTMLElement | null;
    if (tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openBatch(tr.dataset.id!); }
  });
  $('#scrim').addEventListener('click', closeDrawer);
  // tooltip
  const tip = $('#tip');
  document.querySelectorAll<SVGElement>('.pt').forEach((p) => {
    p.addEventListener('mouseenter', (e) => {
      const r = state.analysis!.results.find((x) => x.batch.id === p.dataset.id)!;
      tip.innerHTML = `${esc(r.batch.id)} · ${r.batch.shift}<br/>unaccounted ${pct(r.unaccountedPct, 2)} (${int(r.unaccountedKg)} kg)${r.flagged ? `<br/>${r.flags.join(', ')}` : ''}`;
      tip.style.opacity = '1';
      move(e as MouseEvent);
    });
    p.addEventListener('mousemove', (e) => move(e as MouseEvent));
    p.addEventListener('mouseleave', () => (tip.style.opacity = '0'));
  });
  function move(e: MouseEvent) { tip.style.left = `${Math.min(e.clientX + 14, innerWidth - 290)}px`; tip.style.top = `${e.clientY + 14}px`; }
  // upload
  const drop = document.getElementById('drop');
  if (drop) {
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('hover'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('hover'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('hover'); const f = e.dataTransfer?.files[0]; if (f) loadFile(f); });
    $('#file').addEventListener('change', (e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) loadFile(f); });
    $('#tpl').addEventListener('click', () => download('yieldguard-template.csv', CSV_HEADER.join(',') + '\n'));
    $('#sample').addEventListener('click', () => download('yieldguard-demo-plant-SYNTHETIC.csv', toCsv(state.demo)));
    document.getElementById('mapping')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const p = state.pending;
      if (!p) return;
      const overrides: Mapping = {};
      for (const f of FIELDS) overrides[f] = Number((e.target as HTMLFormElement).querySelector<HTMLSelectElement>(`select[name="${f}"]`)!.value);
      const parsed = parseBatchesCsv(p.text, overrides);
      applyParsed(p.name, p.text, parsed);
      if (parsed.missing.length) $('#errors').textContent = `Still unmapped: ${parsed.missing.join(', ')}.`;
      else if (!parsed.batches.length) $('#errors').textContent = parsed.errors.slice(0, 5).join(' ') || 'No valid rows.';
    });
  }
}

document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });
render();
