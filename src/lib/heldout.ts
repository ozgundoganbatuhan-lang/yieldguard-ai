import type { WasteCategory } from './types.js';
/**
 * HELD-OUT TEST SET: 100 off-template operator notes (16 unsafe, 12 for each other stream),
 * including mixed Turkish-English notes, typos and abbreviations, and hard cases in both
 * directions (hazards described without an alarm word; safety words in harmless notes).
 *
 * How it was kept honest:
 *  - Written on 2026-12-04 by a separate AI agent session that was given only the stream
 *    definitions, handwritten.ts, notes.ts and routing.ts. It never saw the rule lexicon
 *    (noteRules.ts) or the Haiku prompt, and it ran no classifier.
 *  - The author of the rules and of the prompt did not read these notes before scoring.
 *    Rules and prompt were developed on handwritten.ts and scripts/dev-set.ts only.
 *  - Scored once. Neither the rules nor the prompt were changed after that run.
 *  - Frozen: tests/noteEval.test.ts pins a SHA-256 of the notes and labels.
 *
 * Honest limits: AI-written, imagining how operators write. The brief that defined the
 * streams for the writer and the rule lexicon come from the same project author, so they
 * share a view of what counts as a hazard. These are NOT notes from a real plant, and
 * 16 unsafe notes is a small sample.
 */
export const HELDOUT_NOTES: { text: string; label: WasteCategory }[] = [
  // trim_peel
  { text: 'potato skins from abrasive peeler, 3 crates', label: 'trim_peel' },
  { text: 'pineapple crowns + rind off the corer line', label: 'trim_peel' },
  { text: 'chicken backbones and skin after deboning shift', label: 'trim_peel' },
  { text: 'sandwich loaf edges sliced off for crustless line', label: 'trim_peel' },
  { text: 'corn husks n silk, normal qty', label: 'trim_peel' },
  { text: 'soğan kabukları ve kökler, hazırlık masası', label: 'trim_peel' },
  { text: 'marul dis yapraklari ayiklandi normal fire', label: 'trim_peel' },
  { text: 'apple cores frm coring m/c, bin 4', label: 'trim_peel' },
  { text: 'PORK LOIN FAT TRIM, STD AMOUNT', label: 'trim_peel' },
  { text: 'fish heads, frames and fins from filleting', label: 'trim_peel' },
  { text: 'melon rind + seeds, metal det check ok, nothing found', label: 'trim_peel' },
  { text: 'broccoli stumps cut off, florets to line', label: 'trim_peel' },
  // overproduction
  { text: 'baked 300 rolls, shop only took 220', label: 'overproduction' },
  { text: 'planlama fazla verdi, 60 koli ayran elde kaldı', label: 'overproduction' },
  { text: 'store order dropped after we had already cooked the lasagne', label: 'overproduction' },
  { text: 'xtra 15 crates salad bowls, no order for them', label: 'overproduction' },
  { text: 'siparis iptal, 40 tepsi borek taze duruyor', label: 'overproduction' },
  { text: 'export load pulled by customer, choc bars finished and in date', label: 'overproduction' },
  { text: 'made to f/cast, sales came in 30% lower', label: 'overproduction' },
  { text: 'MADE 80 BAGUETTES TOO MANY, ALL GOOD', label: 'overproduction' },
  { text: 'surplus juice cartons after promo ended early', label: 'overproduction' },
  { text: 'double batch of hummus run by mistake, only one needed', label: 'overproduction' },
  { text: 'QA passed all, just 25 cakes more than van could take', label: 'overproduction' },
  { text: 'min batch bigger than order, rest of yoghurts not ordered by anyone', label: 'overproduction' },
  // off_spec
  { text: 'croissants lopsided, eat fine', label: 'off_spec' },
  { text: 'burgers 95g should be 113g, QA ok just light', label: 'off_spec' },
  { text: 'sausages too long for the tray', label: 'off_spec' },
  { text: 'biscuits too dark on edges, not burnt, taste normal', label: 'off_spec' },
  { text: 'best-before printed as 2062 on good yoghurts', label: 'off_spec' },
  { text: 'gramaj düşük, simitler 80g yerine 65g', label: 'off_spec' },
  { text: 'choc coating streaky and dull, eating qual ok', label: 'off_spec' },
  { text: 'carrot batons cut too thick for cust spec', label: 'off_spec' },
  { text: 'renk acik cikti, kek satilmaz ama yenir', label: 'off_spec' },
  { text: 'cheese slices uneven thicknss, rejected by retail', label: 'off_spec' },
  { text: 'cola a bit flat, CO2 low vs target, micro fine', label: 'off_spec' },
  { text: 'meatballs not round, deformed frm former', label: 'off_spec' },
  // unsafe
  { text: 'walk-in cooler read 14C at 6am, chicken inside all night', label: 'unsafe' },
  { text: 'bolt missing from mixer paddle after dough run', label: 'unsafe' },
  { text: 'pigeon got in hall, flew over open salad belt', label: 'unsafe' },
  { text: 'operator blue plaster gone, was on hand at start of mince run', label: 'unsafe' },
  { text: 'cream tank smells sour and fizzy when opened, dumped', label: 'unsafe' },
  { text: 'cip foam still in tank when milk was pumped in', label: 'unsafe' },
  { text: 'pallets of ready meals left on dock in sun 4 hrs', label: 'unsafe' },
  { text: 'köfte harcı yere düştü, atıldı', label: 'unsafe' },
  { text: 'cam kirigi bulundu salata hattinda, tum parti imha', label: 'unsafe' },
  { text: 'soğuk oda arızası, tavuklar 12 derecede kalmış', label: 'unsafe' },
  { text: 'MD kicked 6 pks sliced ham, wire frm brush found', label: 'unsafe' },
  { text: 'hydraulic oil dripped onto biscuit belt', label: 'unsafe' },
  { text: 'mouse droppings in opened sugar sack', label: 'unsafe' },
  { text: 'peanut batch run before plain choc, no clean between', label: 'unsafe' },
  { text: 'packer vomitting on shift, all handled sandwiches binned', label: 'unsafe' },
  { text: 'RECALL NOTICE FROM SUPPLIER, LISTERIA IN SMOKED SALMON LOT', label: 'unsafe' },
  // spillage
  { text: 'IBC tap left open, 200L syrup gone down the gully', label: 'spillage' },
  { text: 'filler bowl foamd over, milk on the deck', label: 'spillage' },
  { text: 'tote of soup tipped off pallet truck, lost the lot', label: 'spillage' },
  { text: 'split in flexi pipe, choc mass sprayed over the wall', label: 'spillage' },
  { text: 'leakin flange at pasteuriser outlet, approx 30L/hr', label: 'spillage' },
  { text: 'şurup tankı taştı, yaklaşık 50 lt kayıp', label: 'spillage' },
  { text: 'depositor dribbling batter between moulds all run', label: 'spillage' },
  { text: 'sos kovasi devrildi, 20 kg gitti', label: 'spillage' },
  { text: 'homogeniser plunger packing gone, cream weeping out', label: 'spillage' },
  { text: 'BRINE RAN OUT OF CRACKED TROUGH OVERNITE', label: 'spillage' },
  { text: 'custard kettle boiled over while unattended', label: 'spillage' },
  { text: 'no foreign matter issue, just oil lost from fryer drain left open', label: 'spillage' },
  // changeover
  { text: 'swapped vanilla to choc, first 30 pots mixed colour, binned', label: 'changeover' },
  { text: 'interface between oat drink and dairy milk sent to waste', label: 'changeover' },
  { text: 'slicer blade reset for thick cut, first 10 loaves sacrificed', label: 'changeover' },
  { text: 'ürün değişimi, ilk 15 paket karışık çıktı atıldı', label: 'changeover' },
  { text: 'filler calibration shots, 40 bottles emptied', label: 'changeover' },
  { text: 'extruder startup, ropes not formed till temp up, 8kg', label: 'changeover' },
  { text: 'size change 400g to 1kg, setting-up packs scrapped', label: 'changeover' },
  { text: 'renk gecisi, pembe-beyaz karisik fondan ayrildi', label: 'changeover' },
  { text: 'chg from nut to nut-free line, purge dough dumped per allergen plan', label: 'changeover' },
  { text: 'first-off sausages after casing size swap, 5kg', label: 'changeover' },
  { text: 'CIP DONE, 1ST 50L JUICE AFTER RINSE WATERY, DUMPED', label: 'changeover' },
  { text: 'monday startup, depositor priming weights all over, 60 muffins out', label: 'changeover' },
  // packaging
  { text: 'top film wrinkled and not welded on tray sealer 2, meals ok', label: 'packaging' },
  { text: 'cartons wet from roof drip, outer only, bottles fine', label: 'packaging' },
  { text: 'caps cross-threaded on capper, juice itself good', label: 'packaging' },
  { text: 'koli ezilmiş, içindeki ürün sağlam', label: 'packaging' },
  { text: 'label reel ran out, 200 bottles went thru bare', label: 'packaging' },
  { text: 'pallet wrap came off in transit, cases scuffed', label: 'packaging' },
  { text: 'flowwrap fin seal opening up, bars fine, rewrap', label: 'packaging' },
  { text: 'glass jar lids dented at capper, no breakage, jam fine', label: 'packaging' },
  { text: 'sleeves glued off-centre, pkg only', label: 'packaging' },
  { text: 'bag-in-box outer split at glue line, bag intact', label: 'packaging' },
  { text: 'WRONG SIZE TRAYS LOADED, PORTIONS OVERHANG, RETRAY', label: 'packaging' },
  { text: 'clamp truck squashed case corners, product checked no damage inside', label: 'packaging' },
  // expired
  { text: 'butter blocks in freezer dated last march', label: 'expired' },
  { text: 'SKT geçmiş maya, soğuk odada bulundu', label: 'expired' },
  { text: 'tarihi gecmis sut tozu cuvallari, 6 adet', label: 'expired' },
  { text: 'spice mix BBE gone 2 wks ago, found at back of rack', label: 'expired' },
  { text: 'new delivery stacked in front, old eggs never used, date gone', label: 'expired' },
  { text: 'stock count: 4 tubs fruit prep over life', label: 'expired' },
  { text: 'opened sesame paste kept too long beyond open-life', label: 'expired' },
  { text: 'chilled chicken thighs recieved fri, use-by was sunday, missed', label: 'expired' },
  { text: 'expired gelatine sacks in dry store', label: 'expired' },
  { text: 'OLD LOT OF COCOA POWDER, 3 MTHS OVER DATE', label: 'expired' },
  { text: 'no pest or damage, flour just 5 months beyond date in mezzanine', label: 'expired' },
  { text: 'wilted herbs from last weeks delivery, never issued to line', label: 'expired' },
];
