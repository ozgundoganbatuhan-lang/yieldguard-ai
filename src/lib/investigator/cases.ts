import type { Analysis } from '../analyze.js';

/** A loss pattern the detector flagged and a person (or the investigator agent) should explain. */
export interface Case {
  id: string;
  line: string;
  /** Set when at least 80% of the flagged batches are on one shift. */
  shift?: 'day' | 'night';
  kind: 'drift' | 'cluster';
  title: string;
  signal: string;
  from: string;
  to: string;
  flaggedIds: string[];
  flaggedKg: number;
  lineMedianPct: number;
}

const r2 = (x: number) => Math.round(x * 100) / 100;

/** Opens one case per line that has at least 3 flagged batches (data-entry problems are not a loss pattern). */
export function openCases(a: Analysis): Case[] {
  const cases: Case[] = [];
  for (const l of a.lines) {
    const fl = a.results.filter((r) => r.batch.line === l.line && r.flagged && !r.flags.includes('data_quality'));
    if (fl.length < 3) continue;
    const night = fl.filter((r) => r.batch.shift === 'night').length;
    const shift = night >= 0.8 * fl.length ? 'night' : night <= 0.2 * fl.length ? 'day' : undefined;
    const drift = fl.filter((r) => r.flags.includes('drift')).length;
    const kind = drift >= fl.length / 2 ? 'drift' : 'cluster';
    const dates = fl.map((r) => r.batch.date).sort();
    const kinds = ['threshold', 'spike', 'drift'].map((k) => `${fl.filter((r) => r.flags.includes(k as never)).length} ${k}`).join(', ');
    cases.push({
      id: `case-${l.line.split(' ')[1]}`,
      line: l.line,
      shift,
      kind,
      title: `${l.line}${shift ? ` · ${shift} shift` : ''} · ${kind === 'drift' ? 'CUSUM drift' : `${fl.length} flagged batches`}`,
      signal: `${fl.length} flagged batches on ${l.line}${shift ? `, ${shift === 'night' ? night : fl.length - night} of them on the ${shift} shift` : ''} between ${dates[0]} and ${dates[dates.length - 1]} (${kinds}). Line median unaccounted loss ${r2(l.medianUnaccountedPct)}% of input.`,
      from: dates[0],
      to: dates[dates.length - 1],
      flaggedIds: [...fl].sort((x, y) => y.unaccountedPct - x.unaccountedPct).map((r) => r.batch.id),
      flaggedKg: Math.round(fl.reduce((s, r) => s + r.unaccountedKg, 0)),
      lineMedianPct: r2(l.medianUnaccountedPct),
    });
  }
  return cases.sort((x, y) => y.flaggedKg - x.flaggedKg);
}
