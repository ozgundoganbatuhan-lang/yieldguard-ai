import type { WasteCategory } from './types.js';
import { pick } from './rng.js';

/**
 * Phrase pools that imitate how line operators actually write waste notes:
 * short, abbreviated, mixed vocabulary. Used to (a) write notes into the
 * synthetic batches and (b) build a labelled corpus for the note classifier.
 * Everything here is synthetic.
 */
export const NOTE_POOLS: Record<WasteCategory, { core: string[]; extra: string[] }> = {
  trim_peel: {
    core: ['outer leaves removed', 'cores and stems', 'trim loss', 'peel and ends', 'crust trim', 'heel ends cut off', 'leaf trimming', 'stalks discarded', 'topping and tailing'],
    extra: ['normal trim', 'per spec', 'inedible parts', 'from prep table', 'cutting station'],
  },
  overproduction: {
    core: ['surplus loaves', 'overrun not shipped', 'unsold end of day', 'excess vs order', 'extra packs left over', 'order cut by customer', 'planned too many', 'leftover finished goods'],
    extra: ['still in date', 'good quality', 'sealed', 'no buyer', 'returned from dispatch'],
  },
  off_spec: {
    core: ['misshapen units', 'underweight packs', 'wrong label', 'colour out of spec', 'size reject', 'checkweigher reject', 'dented shape', 'slice thickness off'],
    extra: ['safe to eat', 'cosmetic only', 'QA hold', 'not sellable to retail', 'edible'],
  },
  unsafe: {
    core: ['dropped on floor', 'burnt batch', 'metal detector reject', 'foreign body found', 'temperature abuse', 'mould spotted', 'contaminated', 'allergen cross contact'],
    extra: ['do not use', 'QA destroy', 'unsafe', 'quarantined', 'not for consumption'],
  },
  spillage: {
    core: ['spill at filler', 'tank leak', 'hose burst', 'overflow at hopper', 'pump seal leaking', 'product on floor drain', 'valve dripping', 'splash loss'],
    extra: ['washed to drain', 'mopped up', 'liquid', 'cleaned', 'reported to maintenance'],
  },
  changeover: {
    core: ['changeover flush', 'start up purge', 'line flush', 'CIP rinse product', 'first packs discarded at start', 'product push out', 'flavour change purge', 'setup scrap'],
    extra: ['at changeover', 'start of shift', 'after cleaning', 'routine', 'between SKUs'],
  },
  packaging: {
    core: ['torn film', 'crushed cartons', 'seal failure', 'leaky lid', 'damaged trays', 'misprinted sleeves', 'box collapsed', 'bad seal on packs'],
    extra: ['food ok inside', 'packaging only', 'could be repacked', 'wrapper issue', 'pallet damage'],
  },
  expired: {
    core: ['raw material expired', 'past use by', 'old stock written off', 'shelf life exceeded', 'out of date ingredients', 'aged flour lot', 'milk lot over age', 'FIFO miss'],
    extra: ['found in cold room', 'stock rotation', 'from store', 'lot expired', 'not used in time'],
  },
};

export const CATEGORIES = Object.keys(NOTE_POOLS) as WasteCategory[];

const TYPO_MAP: [RegExp, string][] = [
  [/ and /g, ' & '],
  [/leaves/g, 'leafs'],
  [/packs/g, 'pks'],
  [/discarded/g, 'discard'],
  [/changeover/g, 'chg over'],
  [/product/g, 'prod'],
];

/** Vague notes real operators also write. The classifier should be unsure about these. */
export const VAGUE_NOTES = ['misc', 'see sheet', 'bin full', 'waste', 'various', 'as discussed', 'scrap'];

/**
 * Which core phrases a corpus may use: 'train' and 'test' are disjoint so we can
 * measure accuracy on phrasings the model has never seen.
 */
export type PhraseSplit = 'all' | 'train' | 'test';
const inSplit = (i: number, split: PhraseSplit) => split === 'all' || (split === 'test' ? i % 4 === 3 : i % 4 !== 3);

/** Generate one noisy operator note for a category. */
export function makeNote(rnd: () => number, cat: WasteCategory, noisy = true, split: PhraseSplit = 'all'): string {
  const pool = NOTE_POOLS[cat];
  let s = pick(rnd, pool.core.filter((_, i) => inSplit(i, split)));
  if (rnd() < 0.6) s += (rnd() < 0.5 ? ', ' : ' - ') + pick(rnd, pool.extra);
  if (noisy) {
    for (const [re, rep] of TYPO_MAP) if (rnd() < 0.25) s = s.replace(re, rep);
    if (rnd() < 0.3) s = s.toUpperCase();
    if (rnd() < 0.2) s = s + ' ' + pick(rnd, ['pls check', 'see log', 'shift lead informed', '', 'ok']);
  }
  return s.trim();
}
