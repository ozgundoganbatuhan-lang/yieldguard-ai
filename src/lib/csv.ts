import type { Batch } from './types.js';

export const MAX_WASTE_COLS = 6;
/** Canonical batch fields (the wasteN_kg / wasteN_note pairs follow them). */
export const FIELDS = ['batch_id', 'date', 'line', 'shift', 'product', 'product_type', 'input_kg', 'output_kg', 'process_loss_pct', 'cost_per_kg'] as const;
export type Field = (typeof FIELDS)[number];
export const REQUIRED: Field[] = ['batch_id', 'date', 'line', 'input_kg', 'output_kg'];
export const CSV_HEADER = [
  ...FIELDS,
  ...Array.from({ length: MAX_WASTE_COLS }, (_, i) => [`waste${i + 1}_kg`, `waste${i + 1}_note`]).flat(),
];

/** Other names plants use for the same column. Matched after normalising case, spaces and punctuation. */
export const ALIASES: Record<Field, string[]> = {
  batch_id: ['batch', 'batchid', 'batch_no', 'batch_number', 'lot', 'lot_id', 'lot_no', 'order_id'],
  date: ['production_date', 'prod_date', 'batch_date', 'day'],
  line: ['production_line', 'line_name', 'line_id', 'machine'],
  shift: ['shift_name', 'crew'],
  product: ['product_name', 'sku', 'article', 'item'],
  product_type: ['type', 'product_form', 'form'],
  input_kg: ['in_kg', 'input', 'input_weight_kg', 'raw_kg', 'raw_material_kg', 'kg_in'],
  output_kg: ['out_kg', 'output', 'output_weight_kg', 'good_kg', 'product_kg', 'finished_kg', 'kg_out'],
  process_loss_pct: ['process_loss', 'std_loss_pct', 'standard_loss_pct', 'expected_loss_pct'],
  cost_per_kg: ['cost', 'cost_kg', 'eur_per_kg', 'material_cost_per_kg'],
};

export const normHeader = (h: string) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

export type Mapping = Partial<Record<Field, number>>;

/** Field -> column index, from exact names first, then known aliases. Unknown fields stay unmapped. */
export function suggestMapping(headers: string[]): Mapping {
  const norm = headers.map(normHeader);
  const m: Mapping = {};
  for (const f of FIELDS) {
    let i = norm.indexOf(f);
    if (i < 0) i = norm.findIndex((h) => ALIASES[f].includes(h));
    if (i >= 0) m[f] = i;
  }
  return m;
}

/** RFC-4180-ish parser: quoted fields, escaped quotes, CRLF, ; or , delimiter. */
export function parseCsvRows(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const delim = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

export interface ParseResult {
  batches: Batch[];
  errors: string[];
  /** Header cells as written in the file. */
  headers: string[];
  /** Field -> column index actually used (suggested mapping plus the caller's overrides). */
  mapping: Mapping;
  /** Required fields that no column is mapped to. Non-empty means the user has to map columns. */
  missing: Field[];
}

const num = (s: string | undefined) => {
  if (s === undefined || s.trim() === '') return NaN;
  return Number(s.trim().replace(/\s/g, '').replace(/,(\d+)$/, '.$1'));
};

/**
 * Parse a batch CSV. Columns are found by name or alias; `overrides` (field -> column
 * index, from the mapping UI) wins over the automatic match.
 */
export function parseBatchesCsv(text: string, overrides: Mapping = {}): ParseResult {
  const rows = parseCsvRows(text.replace(/^\uFEFF/, ''));
  const errors: string[] = [];
  if (rows.length < 2) return { batches: [], errors: ['The file has no data rows.'], headers: rows[0] ?? [], mapping: {}, missing: [] };
  const headers = rows[0].map((h) => h.trim());
  const norm = headers.map(normHeader);
  const mapping: Mapping = { ...suggestMapping(headers) };
  for (const f of FIELDS) {
    const o = overrides[f];
    if (o !== undefined && o >= 0 && o < headers.length) mapping[f] = o;
    else if (o !== undefined && o < 0) delete mapping[f];
  }
  const missing = REQUIRED.filter((f) => mapping[f] === undefined);
  for (const req of missing) errors.push(`Missing required column "${req}".`);
  if (missing.length) return { batches: [], errors, headers, mapping, missing };
  const batches: Batch[] = [];
  rows.slice(1).forEach((r, i) => {
    const get = (n: Field) => (mapping[n] !== undefined ? (r[mapping[n]!] ?? '').trim() : '');
    const raw = (n: string) => { const c = norm.indexOf(n); return c >= 0 ? (r[c] ?? '').trim() : ''; };
    const inputKg = num(get('input_kg'));
    const outputKg = num(get('output_kg'));
    const line = i + 2;
    if (!get('batch_id')) return errors.push(`Row ${line}: empty batch_id.`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(get('date'))) return errors.push(`Row ${line}: date must be YYYY-MM-DD.`);
    if (!(inputKg > 0) || !Number.isFinite(outputKg) || outputKg < 0) return errors.push(`Row ${line}: input_kg must be > 0 and output_kg ≥ 0.`);
    const waste = [];
    for (let k = 1; k <= MAX_WASTE_COLS; k++) {
      const kg = num(raw(`waste${k}_kg`));
      if (Number.isFinite(kg) && kg > 0) waste.push({ kg, note: raw(`waste${k}_note`) || 'unlabelled' });
    }
    const pl = num(get('process_loss_pct'));
    const cost = num(get('cost_per_kg'));
    const type = get('product_type').toLowerCase();
    const b: Batch = {
      id: get('batch_id'),
      date: get('date'),
      line: get('line') || 'Line',
      shift: /night|gece|n$/i.test(get('shift')) ? 'night' : 'day',
      product: get('product') || '—',
      inputKg, outputKg,
      processLossPct: Number.isFinite(pl) ? pl : 0,
      costPerKg: Number.isFinite(cost) ? cost : 0,
      waste,
    };
    if (type === 'liquid' || type === 'solid') b.productType = type;
    batches.push(b);
  });
  return { batches, errors, headers, mapping, missing };
}

const esc = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(batches: Batch[]): string {
  const lines = [CSV_HEADER.join(',')];
  for (const b of batches) {
    const cells: (string | number)[] = [b.id, b.date, b.line, b.shift, b.product, b.productType ?? '', b.inputKg, b.outputKg, b.processLossPct, b.costPerKg];
    for (let k = 0; k < MAX_WASTE_COLS; k++) cells.push(b.waste[k]?.kg ?? '', b.waste[k]?.note ?? '');
    lines.push(cells.map(esc).join(','));
  }
  return lines.join('\n') + '\n';
}
