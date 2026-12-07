import type { Batch } from './lib/types.js';
import type { Settings } from './lib/analyze.js';
import { runLive, driftLead, DEFAULT_LIVE, type LiveRun, type LiveStep } from './lib/live.js';

/**
 * "Live shift alarm": replays the period batch by batch with no look-ahead (src/lib/live.ts) and shows
 * each alarm at the moment its batch closes. Works on the demo plant and on an uploaded CSV.
 */
const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const KIND: Record<string, string> = { spike: 'SPIKE', drift: 'DRIFT', threshold: 'OVER TOLERANCE', data_quality: 'DATA CHECK' };

let current: LiveRun | null = null;
let timer: number | undefined;

function item(s: LiveStep): string {
  const tags = s.kinds.map((k) => `<span class="lv-tag lv-${k}">${KIND[k]}</span>`).join('');
  return `<li data-id="${esc(s.batch.id)}" tabindex="0"><span class="lv-when">${esc(s.batch.date)} · ${s.batch.shift}</span><span class="lv-tags">${tags}</span><span class="lv-msg">${esc(s.message)}</span></li>`;
}

function summary(r: LiveRun): string {
  const lines = [...new Set(r.steps.map((s) => `${s.batch.line}|${s.batch.shift}`))];
  const leads = lines.map((k) => { const [l, sh] = k.split('|'); return { k, d: driftLead(r, l, sh as 'day' | 'night') }; })
    .filter((x) => x.d && x.d.leadBatches > 0);
  const best = leads.sort((a, b) => b.d!.leadBatches - a.d!.leadBatches)[0];
  const lead = best ? ` The first drift alarm on <b>${esc(best.k.replace('|', ', '))} shift</b> (${esc(best.d!.firstAlarm)}) came <b>${best.d!.leadBatches} batches</b> before that shift's first batch over the tolerance (${esc(best.d!.firstOver)}).` : '';
  return `<b>${r.alarms.length}</b> alarms over ${r.steps.length} batches, each raised when its batch closed, using only earlier batches.${lead}`;
}

export function liveSection(data: Batch[], settings: Settings): string {
  current = runLive(data, { ...DEFAULT_LIVE, ...settings });
  const r = current;
  return `<section class="block" id="live">
    <div class="block-head"><span class="idx">LIVE</span><h2>Shift alarm: the same signals, no hindsight</h2><p>Sections 01–02 look back over the whole period. Here every batch is judged the moment it closes, against the last ${r.settings.window} normal batches of its line (no z-score until ${r.settings.warmup} exist). Press replay to watch the period as a shift lead would have lived it.</p></div>
    <div class="panel lv">
      <div class="lv-bar">
        <button class="btn primary" id="lv-play" data-testid="live-replay">Replay as live <span aria-hidden="true">▶</span></button>
        <div class="lv-clock" aria-hidden="true"><span id="lv-now">${esc(r.steps[r.steps.length - 1]?.batch.date ?? '')}</span><div class="lv-track"><i id="lv-prog" style="width:100%"></i></div></div>
        <span class="lv-count" id="lv-count" data-testid="live-count">${r.alarms.length} alarms</span>
      </div>
      <p class="lv-sum" data-testid="live-summary">${summary(r)}</p>
      <ol class="lv-log" id="lv-log" aria-live="polite" aria-label="Alarm log, newest first">${r.alarms.slice().reverse().map(item).join('')}</ol>
    </div>
  </section>`;
}

export function bindLive(open: (id: string) => void) {
  const play = document.getElementById('lv-play') as HTMLButtonElement | null;
  const log = document.getElementById('lv-log');
  if (!play || !log || !current) return;
  log.addEventListener('keydown', (e) => {
    const li = (e.target as Element).closest('li[data-id]') as HTMLElement | null;
    if (li && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(li.dataset.id!); }
  });
  play.addEventListener('click', () => {
    const r = current!;
    window.clearInterval(timer);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const now = document.getElementById('lv-now')!, prog = document.getElementById('lv-prog')!, count = document.getElementById('lv-count')!;
    let i = 0, n = 0;
    log.innerHTML = '';
    play.disabled = true;
    const step = () => {
      const s = r.steps[i];
      now.textContent = `${s.batch.date} · ${s.batch.shift}`;
      prog.style.width = `${((i + 1) / r.steps.length) * 100}%`;
      if (s.alarm) { log.insertAdjacentHTML('afterbegin', item(s)); n++; count.textContent = `${n} alarms`; }
      i++;
      if (i >= r.steps.length) { window.clearInterval(timer); play.disabled = false; play.innerHTML = 'Replay again <span aria-hidden="true">▶</span>'; }
    };
    if (reduce) { while (i < r.steps.length) step(); return; }
    timer = window.setInterval(step, Math.max(12, Math.round(6000 / r.steps.length)));
  });
}
