import { describe, it, expect } from 'vitest';
import { parseBatchesCsv, toCsv, parseCsvRows, suggestMapping } from '../src/lib/csv';
import { generateDemoBatches } from '../src/lib/synthetic';

describe('CSV import/export', () => {
  it('round-trips the demo plant', () => {
    const demo = generateDemoBatches().map(({ truth: _t, ...b }) => b);
    const { batches, errors } = parseBatchesCsv(toCsv(demo));
    expect(errors).toEqual([]);
    expect(batches).toEqual(demo);
  });

  it('handles quotes, semicolons, decimal commas and a BOM', () => {
    const text = '﻿batch_id;date;line;shift;input_kg;output_kg;waste1_kg;waste1_note\nX1;2026-02-01;"Line ""A""";night;1000,5;900;12,5;"spill; mopped"\n';
    const { batches, errors } = parseBatchesCsv(text);
    expect(errors).toEqual([]);
    expect(batches[0]).toMatchObject({ id: 'X1', line: 'Line "A"', shift: 'night', inputKg: 1000.5, waste: [{ kg: 12.5, note: 'spill; mopped' }] });
  });

  it('reports missing columns and bad rows instead of crashing', () => {
    expect(parseBatchesCsv('a,b\n1,2').errors[0]).toMatch(/Missing required column/);
    const r = parseBatchesCsv('batch_id,date,line,input_kg,output_kg\nB1,01/02/2026,L,10,5\nB2,2026-01-02,L,0,5\nB3,2026-01-02,L,10,5');
    expect(r.batches.map((b) => b.id)).toEqual(['B3']);
    expect(r.errors).toHaveLength(2);
  });

  it('parses CRLF', () => {
    expect(parseCsvRows('a,b\r\n1,2\r\n')).toEqual([['a', 'b'], ['1', '2']]);
  });

  it('reads the product_type column and ignores unknown values', () => {
    const r = parseBatchesCsv('batch_id,date,line,product,product_type,input_kg,output_kg\nA,2026-01-02,L,Yogurt,Liquid,10,9\nB,2026-01-02,L,Yogurt,creamy,10,9');
    expect(r.batches.map((b) => b.productType)).toEqual(['liquid', undefined]);
  });

  describe('column mapping for differently named headers', () => {
    it('maps common aliases automatically (in_kg, out_kg, lot, production date)', () => {
      const text = 'Lot;Production Date;Machine;In kg;out_kg;SKU\nX9;2026-03-01;Filler 2;500;470;Ayran 1 L\n';
      expect(suggestMapping(['Lot', 'Production Date', 'Machine', 'In kg', 'out_kg', 'SKU'])).toEqual({ batch_id: 0, date: 1, line: 2, input_kg: 3, output_kg: 4, product: 5 });
      const r = parseBatchesCsv(text);
      expect(r.missing).toEqual([]);
      expect(r.batches[0]).toMatchObject({ id: 'X9', date: '2026-03-01', line: 'Filler 2', inputKg: 500, outputKg: 470, product: 'Ayran 1 L' });
    });

    it('reports what is missing with the file headers, then parses with a manual mapping', () => {
      const text = 'Charge,Tag,Anlage,Einsatz,Ausbringung\nC1,2026-03-01,Linie 1,1000,930\nC2,2026-03-02,Linie 1,1000,925\n';
      const first = parseBatchesCsv(text);
      expect(first.batches).toEqual([]);
      expect(first.missing).toEqual(['batch_id', 'date', 'line', 'input_kg', 'output_kg']);
      expect(first.headers).toEqual(['Charge', 'Tag', 'Anlage', 'Einsatz', 'Ausbringung']);
      const mapped = parseBatchesCsv(text, { batch_id: 0, date: 1, line: 2, input_kg: 3, output_kg: 4 });
      expect(mapped.errors).toEqual([]);
      expect(mapped.batches.map((b) => [b.id, b.line, b.inputKg, b.outputKg])).toEqual([['C1', 'Linie 1', 1000, 930], ['C2', 'Linie 1', 1000, 925]]);
    });

    it('a manual mapping overrides the automatic one, and -1 unmaps a column', () => {
      const text = 'batch_id,date,line,input_kg,output_kg,net_kg\nB1,2026-03-01,L,100,95,90\n';
      expect(parseBatchesCsv(text, { output_kg: 5 }).batches[0].outputKg).toBe(90);
      expect(parseBatchesCsv(text, { output_kg: -1 }).missing).toEqual(['output_kg']);
    });
  });
});
