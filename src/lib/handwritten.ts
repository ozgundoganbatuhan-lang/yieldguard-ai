import type { WasteCategory } from './types.js';

/**
 * 64 hand-written waste notes (8 per stream) that do NOT come from the phrase pools in
 * notes.ts. They were written once, before the classifier was run on them, and were not
 * edited afterwards to improve the score.
 *
 * Honest limits: the notes were written by the project author with AI assistance, in
 * English, imagining how an operator would write. They are NOT notes from a real plant,
 * so this is a harder test than the template hold-out but still not field evidence.
 */
export const HANDWRITTEN_NOTES: { text: string; label: WasteCategory }[] = [
  // trim_peel
  { text: 'lettuce butts and wilted outer layers binned', label: 'trim_peel' },
  { text: 'carrot tops + skins from peeler', label: 'trim_peel' },
  { text: 'bread end pieces cut away before bagging', label: 'trim_peel' },
  { text: 'cabbage hearts thrown out, usual amount', label: 'trim_peel' },
  { text: 'onion skins swept from prep area', label: 'trim_peel' },
  { text: 'offcuts from slicer, nothing unusual', label: 'trim_peel' },
  { text: 'roots and damaged leaf taken off by hand', label: 'trim_peel' },
  { text: 'peelings bin 2 emptied', label: 'trim_peel' },
  // overproduction
  { text: 'made 40 trays more than the order book', label: 'overproduction' },
  { text: 'customer cancelled late, pallets stayed in dispatch', label: 'overproduction' },
  { text: 'too much baked for friday, nobody took it', label: 'overproduction' },
  { text: 'forecast was high again, good bread left on racks', label: 'overproduction' },
  { text: 'spare cups not needed by sales', label: 'overproduction' },
  { text: 'ran the full mix although order was reduced', label: 'overproduction' },
  { text: 'finished goods with no destination, fresh today', label: 'overproduction' },
  { text: 'weekend promo did not happen, stock remains', label: 'overproduction' },
  // off_spec
  { text: 'loaves came out too flat, taste fine', label: 'off_spec' },
  { text: 'cups filled 480g instead of 500g', label: 'off_spec' },
  { text: 'print date missing on bags', label: 'off_spec' },
  { text: 'pieces too small for retail spec', label: 'off_spec' },
  { text: 'pale bake, quality said no for supermarket', label: 'off_spec' },
  { text: 'uneven cut, looks bad but ok to eat', label: 'off_spec' },
  { text: 'weight below tolerance on scale 3', label: 'off_spec' },
  { text: 'yogurt texture a bit thin, still within safety limits', label: 'off_spec' },
  // unsafe
  { text: 'glass broke near line, everything around thrown away', label: 'unsafe' },
  { text: 'fell off conveyor onto ground', label: 'unsafe' },
  { text: 'fridge was off all night, product warm', label: 'unsafe' },
  { text: 'piece of blue plastic in the mix', label: 'unsafe' },
  { text: 'green spots on crust, QA said bin it', label: 'unsafe' },
  { text: 'nut traces risk after wrong cleaning order', label: 'unsafe' },
  { text: 'x-ray kicked out 12 packs, destroyed', label: 'unsafe' },
  { text: 'oven too hot, black and smoking, not edible', label: 'unsafe' },
  // spillage
  { text: 'yogurt running out under the machine', label: 'spillage' },
  { text: 'pipe connection came loose, product everywhere', label: 'spillage' },
  { text: 'bucket knocked over at mixing', label: 'spillage' },
  { text: 'gasket worn, steady drip all shift', label: 'spillage' },
  { text: 'nozzle 4 squirting past the cups', label: 'spillage' },
  { text: 'dough dropped out of the divider onto the frame', label: 'spillage' },
  { text: 'vat overfilled and ran over the edge', label: 'spillage' },
  { text: 'wet floor at filling station, maintenance called', label: 'spillage' },
  // changeover
  { text: 'switching from strawberry to plain, first litres dumped', label: 'changeover' },
  { text: 'new recipe start, first 20 units thrown', label: 'changeover' },
  { text: 'pushed water through pipes, mixed phase to waste', label: 'changeover' },
  { text: 'adjusting machine after format swap', label: 'changeover' },
  { text: 'warm-up loaves until oven stable', label: 'changeover' },
  { text: 'emptying the pipes before next sku', label: 'changeover' },
  { text: 'test run pieces after die swap', label: 'changeover' },
  { text: 'beginning of run rejects while settings tuned', label: 'changeover' },
  // packaging
  { text: 'foil lids not sticking on row 2', label: 'packaging' },
  { text: 'bags ripped by the clipper, bread itself fine', label: 'packaging' },
  { text: 'forklift hit a stack, outer boxes smashed', label: 'packaging' },
  { text: 'label roll printed crooked', label: 'packaging' },
  { text: 'cups cracked in the denester', label: 'packaging' },
  { text: 'shrink wrap open on one side', label: 'packaging' },
  { text: 'wrong barcode sticker roll loaded', label: 'packaging' },
  { text: 'punnets split at sealing, salad looks ok', label: 'packaging' },
  // expired
  { text: 'yeast block older than date on label', label: 'expired' },
  { text: 'cream delivered monday never opened, gone off', label: 'expired' },
  { text: 'forgotten pallet at back of warehouse, too old', label: 'expired' },
  { text: 'best before passed on fruit prep drums', label: 'expired' },
  { text: 'lettuce crates sat 6 days in chiller, brown', label: 'expired' },
  { text: 'culture sachets beyond their date', label: 'expired' },
  { text: 'ingredients not rotated, oldest bags unusable', label: 'expired' },
  { text: 'warehouse clear-out of dated raw goods', label: 'expired' },
];
