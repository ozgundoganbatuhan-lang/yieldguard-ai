import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseCafoTables, parseCrushCsv, crushToBatches, rollExpected, injectLosses, rawGapPct, monthKey, SHORT_TON_KG, THOUSAND_LB_KG, DEFAULT_REAL } from '../src/lib/realData';
import { parseBatchesCsv } from '../src/lib/csv';
import { massBalance } from '../src/lib/analyze';
import { runLive, DEFAULT_LIVE } from '../src/lib/live';
import { T_CO2E_PER_T_FOOD_WASTE, onePercentOfEuManufacturing } from '../src/lib/impactFactors';

const csv = readFileSync(new URL('../data/real/usda-soy-crush.csv', import.meta.url), 'utf8');
const rows = parseCrushCsv(csv);

// Excerpt of a real NASS cafo_all_tables.csv (December 2026 release, October 2026 data), trimmed.
const CAFO = [
  '1,"t","Soybean Crushing, Production, Consumption and Stocks - United States: October 2026 with Comparisons"',
  '1,"h","Item","","October 2025","September 2026","October 2026"',
  '1,"d","Soybeans crushed","tons",7090382,5964861,7134098',
  '1,"d","Crude oil produced","1,000 pounds",2740993,2309806,2808800',
  '1,"d","Cake and meal produced","tons",5218441,4360140,5145519',
  '1,"d","Millfeed produced","tons",351959,313914,356338',
  '10,"t","Soybean Crushing - Regional: October 2026 with Comparisons"',
  '10,"h","","Soybeans crushed","Soybeans crushed","Soybeans crushed"',
  '10,"h","Region","October 2025","September 2026","October 2026"',
  '10,"d","Iowa",1461642,1169517,1364687',
  '10,"d","South, West and Pacific 3/",682758,652931,771491',
  '10,"h","","Crude oil produced","Crude oil produced","Crude oil produced"',
  '10,"h","Region","October 2025","September 2026","October 2026"',
  '10,"d","Iowa",560050,450794,541898',
  '10,"d","South, West and Pacific 3/",262680,(D),303085',
  '10,"h","","Crude oil stocks at crusher","Crude oil stocks at crusher","Crude oil stocks at crusher"',
  '10,"h","Region","October 2025","September 2026","October 2026"',
  '10,"d","Iowa",76284,43327,62765',
  '10,"h","","Cake and meal produced","Cake and meal produced","Cake and meal produced"',
  '10,"h","Region","October 2025","September 2026","October 2026"',
  '10,"d","Iowa",1093509,874009,1001306',
  '10,"d","South, West and Pacific 3/",497199,477018,549324',
].join('\n');

describe('USDA NASS parser', () => {
  it('reads month labels', () => {
    expect(monthKey('October 2026')).toBe('2026-10');
    expect(monthKey('Region')).toBeNull();
  });

  it('extracts national and regional crush rows, strips footnotes, skips withheld (D) cells and ignores stock tables', () => {
    const out = parseCafoTables(CAFO, 'cafo1226');
    const iowa = out.find((r) => r.region === 'Iowa' && r.month === '2026-10')!;
    expect(iowa).toMatchObject({ crushedTons: 1364687, oil1000lb: 541898, mealTons: 1001306 }); // not the 62,765 stock figure
    const us = out.find((r) => r.region === 'US total' && r.month === '2026-10')!;
    expect(us).toMatchObject({ crushedTons: 7134098, oil1000lb: 2808800, mealTons: 5145519, millfeedTons: 356338 });
    expect(out.some((r) => r.region === 'South, West and Pacific' && r.month === '2026-09')).toBe(false); // oil withheld
    expect(out.some((r) => r.region === 'South, West and Pacific' && r.month === '2026-10')).toBe(true);
  });
});

describe('vendored real dataset (data/real/usda-soy-crush.csv)', () => {
  it('has 110 months x 7 regions (6 regions + US total), 2017-08..2026-10', () => {
    const months = [...new Set(rows.map((r) => r.month))].sort();
    expect(months.length).toBe(110);
    expect(months[0]).toBe('2017-08');
    expect(months.at(-1)).toBe('2026-10');
    expect(new Set(rows.map((r) => r.region)).size).toBe(7);
    expect(rows.length).toBe(770);
  });

  it('matches the published October 2026 national figures and closes a physical mass balance', () => {
    const us = rows.find((r) => r.region === 'US total' && r.month === '2026-10')!;
    expect(us.crushedTons).toBe(7134098);
    const gap = rawGapPct(us);
    expect(gap).toBeGreaterThan(us.millfeedTons! / us.crushedTons * 100); // hulls alone do not close it: moisture/shrink
    expect(gap).toBeLessThan(10);
    for (const r of rows) expect(rawGapPct(r)).toBeGreaterThan(0); // never more oil + meal than beans
  });

  it('regional rows sum to the national total within rounding', () => {
    const m = rows.filter((r) => r.month === '2026-10');
    const regional = m.filter((r) => r.region !== 'US total').reduce((s, r) => s + r.crushedTons, 0);
    expect(Math.abs(regional - m.find((r) => r.region === 'US total')!.crushedTons)).toBeLessThan(10);
  });
});

describe('batches from real data', () => {
  const { regions, expected, calibration, evaluation } = crushToBatches(rows, DEFAULT_REAL);

  it('excludes US total by default, converts units, and calibrates expected loss on the first 12 months only', () => {
    expect(regions).toHaveLength(6);
    expect(calibration).toHaveLength(6 * 12);
    expect(evaluation).toHaveLength(6 * 98);
    const b = evaluation.find((x) => x.id === 'Iowa-2026-10')!;
    expect(b.inputKg).toBeCloseTo(1364687 * SHORT_TON_KG, 0);
    expect(b.outputKg).toBeCloseTo(541898 * THOUSAND_LB_KG + 1001306 * SHORT_TON_KG, 0);
    expect(b.processLossPct).toBe(expected.get('Iowa'));
    expect(b.truth).toBeUndefined(); // no ground truth exists
  });

  it('rolling expected loss uses only earlier months of the same line', () => {
    const all = [...calibration, ...evaluation];
    const rolled = rollExpected(all, 12);
    const iowa = rolled.filter((b) => b.line === 'Iowa').sort((a, b) => a.date.localeCompare(b.date));
    const changed = all.map((b) => ({ ...b }));
    for (let k = 24; k <= 30; k++) changed.find((b) => b.id === iowa[k].id)!.outputKg *= 0.5; // 7 later months lose half
    const rolled2 = rollExpected(changed, 12).filter((b) => b.line === 'Iowa').sort((a, b) => a.date.localeCompare(b.date));
    for (let k = 0; k <= 24; k++) expect(rolled2[k].processLossPct).toBe(iowa[k].processLossPct); // the past is untouched
    expect(rolled2[31].processLossPct).toBeGreaterThan(iowa[31].processLossPct + 10); // the median of months 19-30 moves
  });

  it('injected losses are labelled, sized as asked and reproducible', () => {
    const a = injectLosses(evaluation, 7, { spikes: 6, spikePct: 2, driftLen: 4, driftStepPct: 0.75 });
    const b = injectLosses(evaluation, 7, { spikes: 6, spikePct: 2, driftLen: 4, driftStepPct: 0.75 });
    expect(a.injections).toEqual(b.injections);
    expect(a.injections.filter((x) => x.kind === 'spike')).toHaveLength(6);
    expect(a.injections.filter((x) => x.kind === 'drift').map((x) => x.extraPct)).toEqual([0.75, 1.5, 2.25, 3]);
    const sp = a.injections.find((x) => x.kind === 'spike')!;
    const before = evaluation.find((x) => x.id === sp.id)!;
    const after = a.batches.find((x) => x.id === sp.id)!;
    expect(massBalance(after).unaccountedPct - massBalance(before).unaccountedPct).toBeCloseTo(2, 6);
    expect(a.batches.filter((x) => x.truth?.anomaly)).toHaveLength(10);
  });

  it('the shipped defaults over-alarm on monthly aggregates; the data-quality limit is configurable', () => {
    const all = rollExpected([...calibration, ...evaluation], 12);
    const dflt = runLive(all, DEFAULT_LIVE).alarms.length;
    const wide = runLive(all, { ...DEFAULT_LIVE, dataQualityPct: 4, cusumK: 1, cusumH: 12 }).alarms.length;
    expect(dflt).toBeGreaterThan(wide * 5);
  });
});

describe('app-format sample of the real data', () => {
  it('public/sample-real-usda-soy-crush.csv parses with no errors', () => {
    const { batches, errors } = parseBatchesCsv(readFileSync(new URL('../public/sample-real-usda-soy-crush.csv', import.meta.url), 'utf8'));
    expect(errors).toEqual([]);
    expect(batches).toHaveLength(660);
  });
});

describe('cited impact factors', () => {
  it('derive 2.06 t CO2e per tonne (FAO 2013) and 1 % of EU manufacturing food waste (Eurostat 2024)', () => {
    expect(T_CO2E_PER_T_FOOD_WASTE).toBeCloseTo(2.0625, 4);
    const p = onePercentOfEuManufacturing();
    expect(p.tonnes).toBe(110000);
    expect(Math.round(p.tCo2e)).toBe(226875);
  });
});
