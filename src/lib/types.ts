/** One recorded waste stream on a batch (what the operator wrote down). */
export interface WasteEntry {
  kg: number;
  note: string;
}

/** One production batch: everything that went in, what came out, what was written off. */
export interface Batch {
  id: string;
  date: string; // ISO yyyy-mm-dd
  line: string;
  shift: 'day' | 'night';
  product: string;
  /** Physical form of the product, from the CSV column `product_type`. Used only to word the probable cause (leak vs reject). */
  productType?: ProductType;
  inputKg: number;
  outputKg: number;
  /** Expected, physically unavoidable loss (evaporation, bake loss, line hold-up) as % of input. */
  processLossPct: number;
  waste: WasteEntry[];
  /** Cost of one kg of input material, in EUR. */
  costPerKg: number;
  /** Ground-truth label, only present in synthetic data. Never used by the detector. */
  truth?: { anomaly: boolean; cause?: string };
  /** Shop-floor context for the root-cause investigator (who, which lot, which settings). Optional: the detector never reads it. */
  ctx?: BatchContext;
}

/** Context a plant historian or MES would hold per batch. Synthetic in the demo. */
export interface BatchContext {
  operator: string;
  supplierLot: string;
  /** A product/format changeover happened during this shift. */
  changeover: boolean;
  /** The line's key process variable (oven temperature, blade hours, fill temperature). */
  processVar: { name: string; unit: string; value: number };
  /** Free-text shift log entry (not the waste notes). */
  shiftNote: string;
}

export type ProductType = 'liquid' | 'solid';

export type WasteCategory =
  | 'trim_peel'
  | 'overproduction'
  | 'off_spec'
  | 'unsafe'
  | 'spillage'
  | 'changeover'
  | 'packaging'
  | 'expired';
