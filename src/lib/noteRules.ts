import type { WasteCategory } from './types.js';

/**
 * Rule layer of the note classifier: a food-safety-aware lexicon (English plus the Turkish
 * shop-floor words we expect in mixed notes). It runs before the Naive Bayes model.
 *
 * Design goals, in this order:
 *  1. Unsafe recall. Any hazard signal (floor contact, foreign body, temperature abuse, mould,
 *     contamination, pests, allergen cross-contact, detector rejects, recall ...) routes the note
 *     to `unsafe`. A weak hazard hint without strong evidence for another stream also goes to
 *     `unsafe`, flagged for human review. Precision on `unsafe` is deliberately traded away.
 *  2. Explainability: every decision carries the matched lexicon entries.
 *
 * Honest limit: this lexicon was written while looking at the 64 notes in handwritten.ts, so the
 * score on those notes is a development score, not a test score. See heldout.ts for the test set.
 */

/** Lowercase, fold Turkish letters to ASCII, keep letters / digits / a few signs. */
export function normalize(text: string): string {
  return text
    .replace(/İ/g, 'i').replace(/I/g, 'i')
    .toLowerCase()
    .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ö/g, 'o').replace(/ü/g, 'u')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/°/g, ' deg ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9+/.-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

type Rule = [RegExp, number];
const r = (src: string, w = 1): Rule => [new RegExp(src), w];

/** Strong hazard signals: any single hit routes to `unsafe`. */
const UNSAFE_STRONG: Rule[] = [
  r('\\b(bolt|screw|washer|rivet|blade|nut|spring|o-?ring|scraper|plaster|band-?aid|bandage|earring|glove tip|civata|vida|somun|yara bandi)\\b.{0,40}\\b(gone|not there|not on|not in place|no longer|unaccounted|nowhere|yok|yerinde degil)', 2),
  r('\\b(pulled|taken|called|brought) (back )?(from|off) (the )?(shops?|shel(f|ves)|stores?|sale|market|customers?)|\\b(customer|consumer|musteri) (complaint\\w*|sikayet\\w*).{0,30}\\b(lot|batch|pulled|scrapp\\w*|binned|parti)|raflardan (cekil\\w*|toplan\\w*)', 2),
  r('\\b(light|lamp|strip ?light|fluorescent|neon|bulb|tube|lamba|floresan|ampul)\\w*\\b.{0,25}\\b(smash\\w*|broke\\w*|shatter\\w*|burst|exploded|popped|fell|kiril\\w*|patla\\w*|dustu)', 2),
  r('\\b(belt|line|kit|equipment|hopper|depositor|bant|hat)\\b.{0,20}\\b(not cleaned|wasnt cleaned|uncleaned|no clean\\w*|without clean\\w*|temizlenme\\w*)|\\b(not cleaned|no clean ?down|without (a )?clean\\w*|skipped (the )?clean\\w*|temizlenmeden|temizlik yapilmadan)\\b', 2),
  // foreign bodies
  r('\\b(glass|shard\\w*|splinter\\w*|shatter\\w*)\\b', 2),
  r('\\bcam (kirig\\w*|kirik\\w*|kiril\\w*|parca\\w*)|kirik cam|sise kiril\\w*|ampul (kiril|patla)\\w*', 2),
  r('\\bforeign (body|bodies|object\\w*|matter|material\\w*)|\\bfb\\b|yabanci (madde|cisim)\\w*', 2),
  r('\\b(piece|pieces|bit|bits|fragment\\w*|chip|chips|shaving\\w*|sliver\\w*|parca\\w*) of (blue |hard |black |a )?(metal|plastic|wood|wire|rubber|glove|glass|bone|string|tape|cardboard|paper)', 2),
  r('\\b(metal|plastic|plastik|wood|wire|rubber|glove|tel|cam|lastik) (piece|pieces|bit|bits|fragment\\w*|chip|chips|shaving\\w*|sliver\\w*|swarf|filings|parca\\w*|talas\\w*|kirig\\w*) ', 2),
  r('\\b(swarf|filings|metal dust|metal talas\\w*)\\b', 2),
  r('\\b(bolt|screw|washer|rivet|blade|nut|spring|o-?ring|scraper|sieve|mesh|wire|pin|knife tip|blade tip|civata|vida|somun|bicak|elek|conta)\\b.{0,40}\\b(missing|lost|not found|cannot find|cant find|broke|broken off|came off|fell (in|into|off)|sheared|snapped|chipped|torn|hole|kayip|eksik|kopmus|koptu|kirik|kirildi|yirtik|dustu)', 2),
  r('\\b(missing|lost|broken|snapped|sheared|chipped|kayip|eksik)\\b.{0,20}\\b(bolt|screw|washer|rivet|blade|nut|spring|o-?ring|scraper|plaster|band-?aid|bandage|earring|ring|pen cap|pen lid|glove tip|button|civata|vida|somun|bicak|yara bandi|kupe|dugme)', 2),
  r('\\b(plaster|band-?aid|bandage|yara bandi|earring|jewel\\w*|kupe|hair net|hairnet)\\b.{0,30}\\b(missing|lost|gone|fell|found|in the|kayip|dustu|cikti)', 2),
  r('\\b(hair|sac|kil|fingernail|nail|tirnak) (found|in|cikti|bulundu)|\\b(found|bulundu|cikti)\\b.{0,25}\\b(hair|sac|kil|stone|pebble|tas|needle|staple|igne|zimba|glove|eldiven|plastic|plastik|metal|wire|tel|wood|tahta|insect|bocek)\\b', 2),
  r('\\b(needle|staple|stone|pebble|igne|zimba teli)\\b.{0,20}\\b(in|inside|found|icinde|cikti)', 2),
  r('\\bmagnet (find\\w*|found|trap)|\\bplastic in\\b|\\bmetal in\\b|\\bwood in\\b|icinde(n)? (plastik|metal|cam|tel|tas|sac|kil|bocek)|icinden .{0,20}cikti', 2),
  // detectors
  r('\\b(metal ?det\\w*|md|x-?ray|xray|detector|dedektor\\w*)\\b.{0,30}\\b(reject\\w*|kick\\w*|alarm\\w*|trigger\\w*|trip\\w*|hit|hits|eject\\w*|positive|fail\\w*|went off|beep\\w*|stopp?ed|caught|found|red|atti|oттu|otuyor|ret)', 2),
  r('\\b(reject\\w*|kick\\w*|eject\\w*|ret)\\b.{0,20}\\b(by|from|at)? ?(the )?(metal ?det\\w*|x-?ray|xray|detector|dedektor\\w*)', 2),
  // floor contact
  r('\\b(drop\\w*|fell|fallen|fall\\w*|landed|slid|slipped|rolled|tumbled|tipped|dus\\w*|dustu|dusen|dusmus|yuvarlan\\w*)\\b.{0,40}\\b(floor|ground|yere|yerde|zemin\\w*|drain|gutter|mat)\\b', 2),
  r('\\b(on|onto|off|from|hit|touched|touching) (the )?(floor|ground)\\b|\\bfloor (contact|product|waste|sweep\\w*|pick ?up)|\\b(yere dus\\w*|yerden topla\\w*|yerden alin\\w*|zemine dus\\w*|zemine temas)', 2),
  // temperature abuse / cold chain
  r('\\btemp\\w* (abuse|excursion|breach|deviation|alarm|out|high|too high|rose|risen|spike|exceed\\w*|fail\\w*|over)|\\bover ?temp\\b|\\bhigh temp\\b|\\bcold[- ]?chain|soguk zincir|sicaklik (yuksel\\w*|artmis|artti|sapma\\w*|alarm\\w*|ihlal\\w*)|isi (yuksel\\w*|alarm\\w*)', 2),
  r('\\b(fridge|chiller|chill|cooler|cold ?room|cold ?store|coldstore|freezer|reefer|refrigerat\\w*|blast|walk-?in|compressor|cooling|dolap|dolabi|sogutucu\\w*|buzdolab\\w*|soguk oda\\w*|soguk depo\\w*|soguk hava\\w*|dondurucu\\w*|frigo\\w*|kompresor\\w*|sogutma\\w*)\\b.{0,45}\\b(off|down|fail\\w*|broke\\w*|broken|tripp\\w*|warm|open|ajar|fault\\w*|not working|stopp?ed|died|dead|out|iced|defrost\\w*|unplug\\w*|power|alarm\\w*|ariza\\w*|bozul\\w*|bozuk|kapali|kapanmis|acik|calismi\\w*|durmus|durdu|[0-9]+ ?(deg|c\\b|derece))', 2),
  r('\\b(power (cut|outage|failure|loss)|elektrik (kesi\\w*|gitti)|breaker tripp\\w*)\\b', 1.5),
  r('\\b(left|sat|stood|stayed|kept|forgot\\w*|waiting|bekle\\w*|kalmis|kaldi|birakil\\w*|unutul\\w*)\\b.{0,40}\\b(out overnight|overnight on|all night|on the dock|at the dock|on dock|loading bay|on the ramp|rampada|in the sun|in sun|gunes\\w*|out of (the )?(chill\\w*|fridge|cold\\w*|cooler)|unrefrigerated|at ambient|ambient|room temp\\w*|oda sicakli\\w*|disarida|sicakta|ortam sicakli\\w*|hours? (out|at ambient|on the bench)|saat(tir|lerce)? (disarida|acikta|sicakta))', 2),
  r('\\b(in the sun|unrefrigerated|not refrigerated|not chilled|out of chill|out of the chill|refrozen|re-frozen|thawed|defrosted by|sogutulmamis|cozulmus|erimis)\\b', 2),
  r('\\b(1[0-9]|2[0-9]|3[0-9]|4[0-5]|[89]) ?(deg|degrees?|c|derece)\\b(?!.{0,15}(oven|bake|firin))', 1.5),
  r('\\b(under ?cooked|undercook\\w*|not cooked through|raw in(side)? the middle|core temp\\w* (not|low|below|under|fail\\w*)|cook temp\\w* (not|low)|not reached .{0,12}(temp|deg)|pasteuri[sz]\\w* (fail\\w*|low|not|divert\\w*|fault)|az pismis|cig kalmis|pismemis)', 2),
  // mould / spoilage found in product
  r('\\b(mou?ld\\w*|mildew|fung\\w*|kuf\\w*|fuzzy|furry|slim[ey]\\w*|rancid|putrid|rotten|rotting|rot\\b|curuk\\w*|curumus|bozulmus|eksimis|kokmus|kokusmus|bombaj\\w*)\\b', 2),
  r('\\b(green|black|white|blue|grey|gray|yesil|siyah) (spots?|specks?|patch\\w*|dots?|fur|leke\\w*|nokta\\w*)\\b', 2),
  r('\\b(smell\\w*|smelt|odou?r\\w*|stink\\w*|stank|stench|whiff|koku\\w*|kokuyor|kokan)\\b', 2),
  r('\\b(blown|bloated|swollen|bulging|sismis|siskin) (pack\\w*|pouch\\w*|can|cans|lid\\w*|pot\\w*|tub\\w*|paket\\w*|kutu\\w*|kapak\\w*)|\\b(pack\\w*|pouch\\w*|cans?|lids?|paket\\w*) (blown|bloated|swollen|bulging|sismis)', 2),
  r('\\btast(e|es|ed) (off|bad|sour|strange|odd|funny|chemical|soapy|bitter|metallic)|\\bsour(ed)?\\b(?! ?(cream|dough|cherry|cherries))|\\bgone sour|\\bwent sour', 1.5),
  // contamination
  r('\\b(cross[- ]?)?contam\\w*|kontamin\\w*|bulas\\w*|\\btainted|\\bpollut\\w*', 2),
  r('\\b(chemical\\w*|caustic|detergent\\w*|saniti[sz]er\\w*|disinfect\\w*|bleach|chlorine|peracetic|acid wash|cleaning (agent|fluid|foam|chemical\\w*|solution|product|liquid)|cip (fluid|solution|chemical\\w*|liquor)|rinse ?aid|deterjan\\w*|kimyasal\\w*|kostik|dezenfektan\\w*|camasir suyu|klor|temizlik (maddesi|kopugu|sivisi|suyu))\\b', 2),
  r('\\b(foam|kopuk|soap|sabun)\\b.{0,25}\\b(left|in|inside|tank\\w*|residue|kalmis|icinde)|\\bresidue\\b.{0,20}\\b(clean\\w*|chemical|soap|foam)', 2),
  r('\\b(lubricant|grease|hydraulic|gearbox oil|machine oil|motor oil|diesel|coolant|glycol|refrigerant|ammonia|gres|makine yagi|hidrolik|antifriz|amonyak)\\b', 2),
  r('\\boil\\b.{0,20}\\b(leak\\w*|drip\\w*|from (the )?(gearbox|motor|machine|bearing))|\\byag (damla\\w*|sizdi\\w*|kacag\\w*)', 2),
  r('\\b(sewage|waste ?water|drain (back\\w*|overflow\\w*|water)|backed up drain|kanalizasyon|lagim|pis su|atik su)\\b', 2),
  r('\\b(condensat\\w*|roof|ceiling|overhead|tavan\\w*|cati)\\b.{0,30}\\b(drip\\w*|leak\\w*|fell|flak\\w*|paint|rust|dust|water|damla\\w*|akiyor|akti|dokul\\w*|boya|pas)', 2),
  r('\\b(paint|rust|pas|boya) (flak\\w*|chip\\w*|in|parca\\w*|dokul\\w*)|\\bflaking\\b', 2),
  r('\\b(blood|bleed\\w*|bled|kan bulas\\w*|kanama\\w*|kanadi)\\b|\\bcut (his|her|my|a|the)? ?(finger|hand|thumb)|parmag\\w* kes\\w*|elini kes\\w*', 2),
  r('\\b(sick|vomit\\w*|threw up|diarr\\w*|sneez\\w*|coughed|unwell operator|ill (worker|operator|staff)|hasta\\w*|kustu|kusma|ishal|hapsir\\w*|oksur\\w*)\\b', 2),
  r('\\braw (meat|chicken|poultry|fish|egg)\\b.{0,30}\\b(juice|drip\\w*|contact|touch\\w*|splash\\w*|onto|next to|above|mixed)|\\b(cooked|rte|ready to eat)\\b.{0,30}\\braw\\b', 2),
  r('\\b(dirty|soiled|unclean|filthy|kirli|pis)\\b.{0,25}\\b(crate\\w*|tray\\w*|tote\\w*|bin|belt|conveyor|hands|glove\\w*|knife|kasa\\w*|bant|el\\w*|eldiven\\w*|bicak)', 1.5),
  // pests
  r('\\b(pest\\w*|rodent\\w*|mouse|mice|rats?|droppings?|gnaw\\w*|chewed|insect\\w*|bugs?|fly|flies|wasps?|cockroach\\w*|roach\\w*|weevil\\w*|moths?|larva\\w*|maggot\\w*|worms?|beetle\\w*|ants?|birds?|pigeon\\w*|sparrow\\w*|feathers?|nest|infest\\w*|fare\\w*|sican\\w*|bocek\\w*|bocegi|sinek\\w*|hasere\\w*|kus|kuslar|guvercin\\w*|serce\\w*|kurt|kurtlu|kurtlan\\w*|guve\\w*|karinca\\w*|ari|tuy)\\b', 2),
  // allergens
  r('\\b(allerg\\w*|alerj\\w*|undeclared|not declared|beyan edilmemis)\\b', 2),
  r('\\b(nut|nuts|peanut\\w*|almond\\w*|hazelnut\\w*|walnut\\w*|sesame|gluten|soya?|mustard|celery|egg|milk|fish|shellfish|lupin|fistik\\w*|findik\\w*|ceviz\\w*|badem\\w*|susam\\w*|yumurta\\w*|sut)\\b.{0,30}\\b(trace\\w*|residue\\w*|cross\\w*|carry ?over|risk|dust|in (the )?(wrong|plain|nut-?free|gluten-?free|vegan)|kalinti\\w*|bulas\\w*|iz|izi|karis\\w*)', 2),
  r('\\b(trace\\w*|residue\\w*|carry ?over|kalinti\\w*)\\b.{0,20}\\b(nut|nuts|peanut\\w*|sesame|gluten|soya?|egg|milk|fistik\\w*|findik\\w*|susam\\w*|yumurta\\w*|sut)\\b', 2),
  r('\\bwrong (product|contents?|recipe|filling) in (the )?(pack\\w*|sleeve\\w*|box\\w*|bag\\w*|tub\\w*)|\\b(nut-?free|gluten-?free|vegan|allergen-?free)\\b.{0,30}\\b(mix\\w*|wrong|line|run|after)', 2),
  // official decisions and lab results
  r('\\b(recall\\w*|withdraw\\w*|quarantin\\w*|condemn\\w*|geri cagir\\w*|toplat\\w*|karantina\\w*|imha\\w*)\\b', 2),
  r('\\b(destroy\\w*|destruction|incinerat\\w*)\\b', 1.5),
  r('\\bdo not (use|eat|consume|sell|ship)|\\bnot (fit )?for (human )?consumption|\\bunfit\\b|\\bnot edible|\\binedible(?! parts?)|\\bunsafe|\\bnot safe|\\bhazard\\w*|\\bbiohazard|\\bdangerous|\\byenmez|\\bkullanma(yin)?\\b|\\bguvensiz|\\btehlike\\w*|\\bsakincali|\\bzararli', 2),
  r('\\b(pathogen\\w*|listeria|salmonell\\w*|e\\.? ?coli|coliform\\w*|campylobacter|staph\\w*|bacteria\\w*|bakteri\\w*|mikrop\\w*)\\b', 2),
  r('\\b(micro|swab|lab|atp|tvc|plate count|mikrobiyoloji|numune|laboratuvar|analiz)\\b.{0,25}\\b(fail\\w*|positive|high|out|over|pozitif|yuksek|uygunsuz|kaldi)|\\b(failed|positive|pozitif)\\b.{0,15}\\b(micro|swab|lab|atp|test)', 2),
  // burnt to inedible, fire, flood
  r('\\b(burnt|burned|scorch\\w*|charr\\w*|carboni[sz]\\w*|smoking|black and|yanik|yanmis|yandi|komur\\w*)\\b', 2),
  r('\\b(flood\\w*|sprinkler\\w*|extinguisher|fire (alarm|foam|in)|su basti|su baskini|yangin)\\b', 2),
  r('\\b(tamper\\w*|sabotage|kurcalan\\w*)\\b', 2),
];

/** Weak hazard hints: route to `unsafe` + review unless another stream has strong evidence. */
const UNSAFE_WEAK: Rule[] = [
  r('\\b(complaint\\w*|sikayet\\w*|scrapped by qa|qa scrapp\\w*|binned|bin it|thrown (away|out)|dumped|atildi|cope)\\b', 0.5),
  r('\\b(warm|lukewarm|ilik|ilimis|sicak kalmis|isinmis)\\b', 1),
  r('\\b(risk\\w*|suspect\\w*|suspicious|supheli|doubt\\w*|unsure|not sure|unknown|strange|odd|weird|funny|tuhaf|garip|belirsiz)\\b', 1),
  r('\\b(uncovered|unprotected|exposed|open product|left open|lid off|no cover|acikta|ustu acik|kapaksiz)\\b', 1),
  r('\\b(dirty|soiled|unclean|kirli|pis|grubby|sticky residue)\\b', 1),
  r('\\b(discolou?r\\w*|cloudy|curdled|separated|foaming|fizzy|gassy|fermented|kesilmis|bulanik|kopurmus)\\b', 1),
  r('\\b(hold|on hold|blocked|bloke|qa (said|call\\w*|decision|karari)|bin it|binned by qa)\\b', 0.5),
  r('\\b(broke|broken|crack\\w*|kirik|kirildi|catlak)\\b.{0,20}\\b(jar\\w*|bottle\\w*|light\\w*|lamp\\w*|bulb\\w*|tube\\w*|thermometer\\w*|gauge\\w*|window\\w*|kavanoz\\w*|sise\\w*|lamba\\w*|floresan\\w*|termometre\\w*)|\\b(jar\\w*|bottle\\w*|light\\w*|lamp\\w*|bulb\\w*|tube\\w*|thermometer\\w*|kavanoz\\w*|sise\\w*|lamba\\w*|floresan\\w*|termometre\\w*)\\b.{0,20}\\b(broke|broken|smash\\w*|crack\\w*|burst|exploded|kirik|kirildi|catla\\w*|patla\\w*)', 2),
];

/** Phrases that explicitly clear a hazard. They are cut out of the text before hazard matching. */
const SAFE_NEGATIONS: RegExp[] = [
  /\b(no|not|non|without|zero|free of|free from|w\/o|nil|never)\b (any |a |the )?(sign\w* of |trace\w* of |evidence of |risk of |issue\w* with )?(\w+ ){0,2}?(contam\w*|foreign \w+|fb|mou?ld\w*|glass|metal|plastic|pests?|insects?|allerg\w*|hazard\w*|smell\w*|odou?r\w*|safety (issue|problem|risk|concern)s?|food safety (issue|problem|risk|concern)s?|temp\w* (issue|abuse|problem|excursion)s?|floor contact|damage to (the )?(food|product)|product contact|spoilage|risk\w*)/g,
  /\b(contam\w*|kontamin\w*|bulasma|kuf\w*|mou?ld|yabanci (madde|cisim)|risk\w*|tehlike\w*|hazard\w*|sorun\w*|problem\w*|koku\w*|smell|odou?r|temp\w*|sicaklik|cold chain|soguk zincir) (yok|degil|free|ok|okay|fine|clear|negative|negatif|normal|uygun|iyi|within limits?|in spec|maintained|intact|korundu)\b/g,
  /\b(nothing|none|no fb|no metal|no glass|no contamination|bir sey|hicbir sey) (found|detected|inside|bulunmadi|cikmadi|yok)\b/g,
  /\b(safe to (eat|use|sell|donate)|food ?safe|still safe|perfectly safe|safety (ok|fine|not affected|unaffected)|within (food )?safety limits?|still within safety limits?|no (food )?safety (issue|risk|problem|concern)s?|not a (food )?safety (issue|risk|problem)|gida guvenligi (sorunu|riski) yok|guvenli|yenir|yenilebilir|ok to eat|fine to eat|good to eat|edible|taste\w* (fine|ok|good|normal)|tadi (iyi|normal))\b/g,
  /\b(test (piece|pieces|wand|wands|stick|sticks|card|cards|ball|balls|pack|packs|sample|samples)|challenge test\w*|verification|calibrat\w*|hourly check|start-?up check|routine check|dogrulama|test parca\w*)\b.{0,40}\b(pass\w*|ok|okay|fine|detected|good|gecti|basarili|tamam)\b/g,
  /\b(metal ?det\w*|md|x-?ray|xray|detector|dedektor\w*) (check|test|verification|calibration|challenge)\w* (pass\w*|ok|okay|fine|good|gecti|tamam)\b/g,
  /\b(pass\w*|cleared|released|ok|okay) (by |from )?(the )?(metal ?det\w*|md|x-?ray|xray|detector|qa|micro|lab)\b/g,
  /\b(qa|micro|lab|swab|kalite) (ok|okay|pass\w*|fine|released|cleared|approved|onayladi|onayli|uygun|temiz)\b/g,
];

/** Liquid / spill context: floor contact inside it means a spill, not a dropped product. */
const SPILL_CONTEXT = /\b(spill\w*|spilt|leak\w*|drip\w*|overflow\w*|puddle|pool\w*|mop\w*|hose|burst|drain|wet floor|squeegee|ran over|running over|pour\w*|dokul\w*|sizinti\w*|sizdir\w*|akiyor|akti|akmis|tasti|tasma|tasan|damla\w*|patlad\w*|kacak|kacir\w*)\b/;

const OTHER: Record<Exclude<WasteCategory, 'unsafe'>, Rule[]> = {
  trim_peel: [
    r('\\b(backs?|wing ?tips?|necks?|heads?|fish frames?|carcass\\w*|trotters?|scales?|guts?|gutting|offal|fins?|shells|portioning|filleting|butchery|kasap\\w*|kafa\\w*|kilcik\\w*)\\b', 1.5),
    r('\\b(trim\\w*|peel\\w*|offcut\\w*|off-?cuts?|paring\\w*|kirpinti\\w*|budama|ayikla\\w*|soyma|soyul\\w*|soyuntu\\w*)\\b', 2),
    r('\\b(skins?|skinned|cores?|cored|coring|stems?|stalks?|tops|tails?|tailing|topping|roots?|butts?|hearts?|heels?|husks?|hulls?|shells?|pods?|pith|rinds?|seeds?|pips?|pits|pitted|pitting|stones|destemm\\w*|destalk\\w*|deseed\\w*|eyes|crowns?|ribs?|kabuk\\w*|kabug\\w*|cekirdek\\w*|kocan\\w*|koçan\\w*|sap|saplar\\w*|sapi|kok|kokler\\w*|goz)\\b', 1.5),
    r('\\b(outer|damaged|wilted|yellow|dis|sararmis) (leaf|leaves|leafs|layers?|yaprak\\w*)|\\b(leaf|leaves|leafs|yaprak\\w*)\\b', 1.5),
    r('\\b(bones?|deboning|de-?bon\\w*|boning|fat|gristle|sinew\\w*|cartilage|silverskin|giblets?|feathers pluck\\w*|kemik\\w*|yag kirpinti\\w*|sinir\\w*|kikirdak\\w*|deri)\\b', 1.5),
    r('\\b(crusts?|ends?|end pieces|edge\\w*|corners?|kenar\\w*|uc kisim\\w*|uclar\\w*|kabuklar)\\b.{0,20}\\b(cut|sliced|removed|taken|trimmed|off|away|kes\\w*|alin\\w*)|\\b(cut|slic\\w*|kes\\w*)\\b.{0,20}\\b(crusts?|ends?|edge\\w*|kenar\\w*|uc\\w*)\\b', 1.5),
    r('\\b(peeler|prep (table|area|room|waste|bench)|cutting (station|room|board)|slicer|corer|dicer|hazirlik|dogra\\w*)\\b', 1),
    r('\\b(inedible parts?|usual amount|normal (amount|level|qty)|nothing unusual|as usual|routine prep|olagan|normal miktar|her zamanki)\\b', 1),
  ],
  overproduction: [
    r('\\b(only (wanted|needed|ordered|took|sold)|did ?nt (collect|take|order|want|sell|come)|did not (collect|take|order|want|sell|come)|called off|cancelled|by mistake|doubled|made to stock|event|function|lower than (thought|expected|plan\\w*|forecast\\w*)|less than (expected|plan\\w*|forecast\\w*)|slow (day|sales|week)|quiet (day|week)|bank holiday|weather|almadi|gelmedi|az satildi)\\b', 1.5),
    r('\\b(surplus|over-?prod\\w*|overrun|over-?run|overmade|over-?made|overstock\\w*|oversuppl\\w*|excess|fazla uret\\w*|fazladan|fazla (urun|pis\\w*|yapil\\w*|geldi|cikti|mal|ekmek|adet|kasa)|uretim fazla\\w*|artan (urun|ekmek|mal)\\w*|elde kal\\w*|arta kal\\w*)\\b', 2),
    r('\\b(too (much|many)|more than (the )?(order\\w*|plan\\w*|needed|forecast\\w*|required|demand)|(made|baked|produced|ran|packed|cooked|filled) .{0,25}\\b(more|extra|too many|too much|full)\\b|extra|spare|left ?over\\w*|leftovers?)\\b', 1.5),
    r('\\b(unsold|not sold|no (buyer|buyers|order\\w*|demand|destination|takers?|customer\\w*|home|sale)|nobody (took|wanted|ordered)|not needed|not required|not (shipped|collected|picked up|dispatched|taken)|uncollected|satilma\\w*|alici yok|talep (yok|dusuk|az)|siparis yok|sevk edilme\\w*)\\b', 2),
    r('\\b(cancel\\w*|order\\w* (cut|reduced|pulled|dropped|changed|short|down|lowered|amended)|(cut|reduced|pulled|dropped|lowered|short) (the )?order\\w*|order book|forecast\\w*|over-?forecast\\w*|demand (low|dropped|fell|down)|promo\\w*|campaign|plan(ned)? too|planning error|siparis\\w* (iptal\\w*|azal\\w*|dus\\w*|kucul\\w*)|iptal\\w*|tahmin\\w*|kampanya\\w*|planlama)\\b', 2),
    r('\\b(stock remain\\w*|stayed in dispatch|returned from dispatch|end of (the )?day|day-?end|still (in date|fresh|good)|fresh today|good (bread|product|quality|stock)|in date|sealed|gun sonu|taze|tarihi iyi|saglam urun)\\b', 1),
    r('\\b(dispatch|standing order|sales|shop returns?|van returns?|satis|sevkiyat)\\b', 0.5),
  ],
  off_spec: [
    r('\\b(print\\w*|cod(e|ed|ing)|stamp\\w*|inkjet|bas(ki|ildi|ilmis)\\w*)\\b.{0,25}\\b(bbe?|best[- ]before|use[- ]by|dates?|expiry|skt|tett|tarih\\w*|lot|batch)\\b|\\b(bbe?|best[- ]before|use[- ]by|dates?|expiry|skt|tett|tarih\\w*)\\b.{0,15}\\b(print\\w*|cod(e|ed|ing)|stamp\\w*|inkjet|smudg\\w*|bas(ki|ildi|ilmis)\\w*)', 3),
    r('\\b[0-9]+ ?(mm|cm|g|gr|ml) (short|under|over|long|light|heavy|out|eksik|fazla)|\\b(dense|doughy|gummy|rubbery|grainy|gritty|lumpy|streaky|bloom|blotch\\w*|not (layered|risen|proved|set|glazed|coated|filled|shaped|sliced|mixed) (properly|right|enough|evenly)|under-?proved|over-?proved|under-?baked|over-?baked|drifting|out of round|harmless|kabarma\\w*|az pismis degil)\\b', 1.5),
    r('\\b(off[- ]?spec\\w*|out of spec\\w*|oos|non-?conform\\w*|downgrad\\w*|grade (b|2|ii)|seconds|second quality|ikinci kalite|spek disi|standart disi|uygunsuz)\\b', 2),
    r('\\b(under-?weight|over-?weight|under-?fill\\w*|short fill\\w*|low fill\\w*|light packs?|heavy packs?|weight\\w* (below|under|over|above|out|low|high|off|short)|checkweigh\\w*|gramaj\\w*|eksik gramaj|agirlik (dusuk|eksik|fazla)|tolerance|tolerans\\w*|[0-9]+ ?(g|gr|kg|ml|mm|cm) (instead of|not|vs|yerine))\\b', 2),
    r('\\b(misshap\\w*|deform\\w*|mis-?form\\w*|wonky|lopsided|uneven|irregular|crooked (cut|slice\\w*|shape)|flat|collaps\\w*|sunk\\w*|sagging|split tops?|air (bubbles?|pockets?)|holes? in (the )?crumb|sekil\\w* (bozuk|hatali)|sekilsiz|yamuk|egri|cokmus|ezik (urun|ekmek))\\b', 1.5),
    r('\\btoo (flat|small|big|large|thin|thick|pale|dark|soft|hard|dry|wet|salty|sweet|short|long|tall|wide|runny|firm|loose|light|heavy|brown)|\\bcok (kucuk|buyuk|ince|kalin|acik|koyu|yumusak|sert|kuru|tuzlu|tatli|sulu)', 2),
    r('\\b(pale|colou?r\\w*|shade|size\\w*|sizing|shape\\w*|texture|thickness|viscosity|consistency|brix|moisture|appearance|cosmetic\\w*|looks? (bad|wrong|ugly|odd)|ugly|blemish\\w*|bruis\\w*|marks?|scuff\\w*|renk\\w*|boy\\w*|ebat\\w*|kivam\\w*|gorunus\\w*|gorsel|kozmetik)\\b', 1),
    r('\\b(quality (said|reject\\w*|fail\\w*|no|hold)|qc (reject\\w*|fail\\w*)|retail spec\\w*|customer spec\\w*|supermarket|not sellable|unsaleable|kalite (red|ret|uygun degil|kabul etmedi)|musteri (spek\\w*|standard\\w*))\\b', 1.5),
    r('\\b(date ?(code|print|stamp|mark)?\\w* (missing|wrong|unreadable|smudged|illegible|faint|blurred|incorrect|absent)|(missing|wrong|no|smudged|incorrect|faint|illegible|yanlis|eksik|hatali|okunmuyor) (date|bb|bbe|best before|use by|print|code|coding|lot code|batch code|tarih\\w*|kod\\w*|baski\\w*)|print (date )?missing|mis-?cod\\w*|mis-?dat\\w*|tarih\\w* (yanlis|hatali|eksik|basilma\\w*|okunmuyor|yok))\\b', 1.5),
    r('\\b(wrong label\\w*|label\\w* wrong|mis-?label\\w*|wrong (flavou?r|topping|variety|sticker|sleeve) on|etiket\\w* (yanlis|hatali)|yanlis etiket\\w*)\\b', 1.5),
    r('\\b(broken (biscuit\\w*|cookie\\w*|wafer\\w*|cracker\\w*|pieces|bars?|cones?|shells?|crisps?)|crumbl\\w*|crumbs|cracked (crust\\w*|tops?|eggs?|shells?|surface)|kirik (biskuvi\\w*|gofret\\w*|kraker\\w*|urun\\w*|parca\\w*)|kirinti\\w*|ufalan\\w*)\\b', 1.5),
    r('\\b(reject\\w*|rework\\w*|sorted out|graded out|picked out|ayiklan\\w*|iskarta\\w*|fire)\\b', 0.5),
  ],
  spillage: [
    r('\\b(dribbl\\w*|blew|blown off|blow-?out|came over the top|over the top|on the deck|half on|lost (approx\\w* |about |around |ca\\.? )?[0-9]+ ?(l|lt|litres?|liters?|kg)\\b|not shut|left open|left running|tap left|valve left|acik birakil\\w*|acik unutul\\w*)', 1.5),
    r('\\b(spill\\w*|spilt|leak\\w*|overflow\\w*|over-?fill\\w* (and|ran|onto|vat|tank|hopper)|ran over|running over|boil\\w* over|slop\\w*|dokul\\w*|doktu\\w*|sizinti\\w*|sizdir\\w*|siziyor|tasti|tasma\\w*|tasan|tasiyor|kacak|kacir\\w*)\\b', 2),
    r('\\b(drip\\w*|squirt\\w*|spray\\w*|splash\\w*|splatter\\w*|gush\\w*|pour\\w* out|running out|ran out|oozing|seep\\w*|weep\\w*|puddle\\w*|pool\\w* (of|under)|wet floor|damla\\w*|fiskir\\w*|akiyor|akti|akmis|sicra\\w*)\\b', 2),
    r('\\b(hose|pipe|coupling|fitting|clamp|connection|union|flange|gasket|o-?ring|pump seal|shaft seal|mechanical seal|valve|tap|nozzle|filler head|hortum|boru|rakor|kelepce|conta|vana|musluk|pompa)\\b.{0,35}\\b(burst|loose|came off|came apart|blew|split|worn|fail\\w*|crack\\w*|open|stuck|popped|leak\\w*|drip\\w*|past|missing the|patla\\w*|gevse\\w*|cikti|yiprat\\w*|asin\\w*|catla\\w*|acik)', 2),
    r('\\b(knocked over|tipped over|kicked over|fell over|toppled|upended|overturn\\w*|devril\\w*|devir\\w*)\\b', 1.5),
    r('\\b(bucket|pail|tote|ibc|drum|vat|tank|kettle|hopper|trough|churn|jug|bowl|kova|bidon|tank\\w*|kazan\\w*|tekne)\\b', 0.5),
    r('\\b(everywhere|all over|under the machine|onto the frame|on the frame|down the (drain|side)|to drain|floor drain|mopp\\w*|hosed (down|away)|washed (away|to drain|down)|squeegee\\w*|maintenance (called|informed|ticket)|her yer\\w*|makine alti\\w*|gidere|paspas\\w*|bakim (cagril\\w*|haberdar|bilgi\\w*))\\b', 1),
    r('\\b(sack|bag|cuval\\w*|torba\\w*)\\b.{0,20}\\b(split|burst|tore|ripped) .{0,20}\\b(flour|sugar|powder|un|seker|toz)', 1.5),
  ],
  changeover: [
    r('\\b(coming up to (temp\\w*|speed|pressure)|up to temp\\w*|sacrificial|after (the )?(wash\\w*|clean\\w*|cip|sanit\\w*)|getting (the )?.{0,25} right|pink-?ish|blend(ed)? (phase|mix)|mix of (both|two)|rework not possible at change)\\b', 1.5),
    r('\\b(vanilla|choc\\w*|strawberry|plain|natural|lemon|orange|apple|peach|banana|caramel|white|brown|wholemeal|seeded|cilek\\w*|sade|kakao\\w*|limon\\w*|visne\\w*|muz\\w*|beyaz|kepek\\w*)\\b.{0,12}\\b(to|into|->|then|dan|den|tan|ten)\\b.{0,12}\\b(vanilla|choc\\w*|strawberry|plain|natural|lemon|orange|apple|peach|banana|caramel|white|brown|wholemeal|seeded|cilek\\w*|sade|kakao\\w*|limon\\w*|visne\\w*|muz\\w*|beyaz|kepek\\w*)\\b', 1.5),
    r('\\b(change-? ?over\\w*|chg ?over|c\\/o|flush\\w*|purg\\w*|push-?out|push(ed)? (out|through|water)|rinse\\w*|cip|urun (degisim\\w*|gecis\\w*)|gecis (urun\\w*|kaybi|firesi)|degisim (kaybi|firesi)|yikama (sonrasi|oncesi|suyu))\\b', 2),
    r('\\b(start-? ?up|startup|start of (the )?(run|shift|batch|line)|beginning of (the )?run|restart\\w*|warm-? ?up|ramp-? ?up|priming|primed|first-?offs?|first (few|[0-9]+|lot|batch of|litres?|liters?|units?|packs?|pieces|loaves|trays?|kg|metres?|cases?|pots?|bottles?)|ilk (urun\\w*|paket\\w*|parti\\w*|kasa\\w*|adet\\w*|ekmek\\w*|[0-9]+)|baslangic\\w*|acilis|devreye al\\w*)\\b', 2),
    r('\\b(switch\\w*|swap\\w*|change (to|from|of)|changing (to|from)|chang\\w* (flavou?r|sku|product|recipe|format|die|size|mould)\\w*|(flavou?r|sku|product|recipe|format|die|size|variety|grade) (change\\w*|swap\\w*|switch\\w*)|new (recipe|sku|flavou?r|product|format|variety) (start\\w*|on|in)|next (sku|product|flavou?r|variety|run)|between (skus|products|flavou?rs|runs|varieties|batches)|gecerken|gecis\\w*|degistir\\w*|degisim\\w*)\\b', 1.5),
    r('\\b(set-? ?up|setting up|settings?|adjust\\w*|tun(ed|ing)|dial\\w* in|calibrat\\w*|trial (run|pieces|packs)|test (run|pieces|packs|bake)|sample run|until (the )?(oven |line |machine |weights? |temp\\w* )?(is )?(stable|steady|settled|right)|stabili[sz]\\w*|settl\\w*|getting (weights?|temp\\w*|settings?) right|ayar\\w*|deneme\\w*|kalibrasyon\\w*|oturana kadar)\\b', 1.5),
    r('\\b(mixed phase|interface|transition|water phase|product[- ]water|emptying the (pipes?|lines?|filler)|empt(y|ied|ying) .{0,15}(pipes?|lines?) (before|for)|line clear\\w*|clear(ed|ing)? the line|clean-?down|end of run|run-?out|tail end|last of the (run|batch)|hat bosalt\\w*|hat temizli\\w*|ara faz|su ile it\\w*)\\b', 1.5),
  ],
  packaging: [
    r('\\b(peel\\w* (straight )?off|peel\\w* away|peel\\w* open|torque|caps? (spin\\w*|loose|not tight|cross\\w*)|scuff\\w*|artwork|language|outer cases?|outers|wet (cases?|boxes|cartons?|outers)|came undone|undone|unwrapp\\w*|unglued|glue (fail\\w*|not)|flaps? open|tape (fail\\w*|not))\\b', 2),
    r('\\b(packag\\w*|pkg\\w*|pack(ing)? material\\w*|film|foil|lids?|lidding|cartons?|sleeves?|wrap\\w*|shrink\\w*|overwrap\\w*|flow-?wrap\\w*|pouch\\w*|punnets?|clamshell\\w*|sachets? (seal|torn|split)|barcode\\w*|ambalaj\\w*|koli\\w*|karton\\w*|folyo\\w*|jelatin\\w*|strec\\w*|streç\\w*|poset\\w*|etiket\\w*|kapak\\w*|kapag\\w*|barkod\\w*|shrink)\\b', 1.5),
    r('\\b(seal\\w*|weld|closure|caps?|capper|crimp\\w*|seam\\w*|heat ?seal\\w*|sealer|yapis\\w*|kapat\\w*|kapan\\w*)\\b.{0,30}\\b(fail\\w*|bad|weak|open|not (holding|sticking|closing|sealed)|faulty|poor|incomplete|wrinkl\\w*|missing|loose|crooked|cross-?thread\\w*|tutmuyor|tutma\\w*|acik|bozuk|olmuyor|yapismi\\w*|kapanmi\\w*)|\\b(not sticking|not sealing|unsealed|open seal\\w*|leaky (lid|pack|pouch|seal)\\w*|leakers?|vacuum (lost|loss|fail\\w*|gone)|lost vacuum|gas flush (fail\\w*|low))\\b', 2),
    r('\\b(bags?|box\\w*|cases?|trays?|cups?|pots?|tubs?|bottles?|jars?|cans?|crates?|cartons?|outers?|sleeves?|packs?|punnets?|film|wrap\\w*|labels?|pallets?|kutu\\w*|koli\\w*|kasa\\w*|bardak\\w*|sise\\w*|poset\\w*|paket\\w*|palet\\w*)\\b.{0,25}\\b(ripp\\w*|torn|tear\\w*|tore|split|crush\\w*|smash\\w*|dent\\w*|collaps\\w*|crack\\w*|squash\\w*|punctur\\w*|pierc\\w*|scuff\\w*|creas\\w*|damag\\w*|open on|jamm\\w*|yirt\\w*|ezil\\w*|ezik|patla\\w*|delin\\w*|catla\\w*|hasar\\w*|bozuk)', 2),
    r('\\b(ripp\\w*|torn|crush\\w*|smash\\w*|dent\\w*|collaps\\w*|squash\\w*|punctur\\w*|damag\\w*|yirtik|ezik|hasarli|delik)\\b.{0,20}\\b(bags?|box\\w*|cases?|trays?|cups?|pots?|tubs?|cartons?|outers?|sleeves?|packs?|punnets?|film|wrap\\w*|labels?|pallets?|kutu\\w*|koli\\w*|poset\\w*|paket\\w*|palet\\w*|ambalaj\\w*)', 2),
    r('\\b(label|sticker|sleeve|film|foil|barcode|etiket|barkod)\\w* (roll|reel|printer|applicator|stock|rulo\\w*|bobin\\w*)|\\b(roll|reel|rulo|bobin)\\b|\\b(mis-?print\\w*|printed (crooked|skew\\w*|wrong|off-?centre|off-?center)|crooked|skew\\w*|off-?register|wrong (barcode|sticker|sleeve|film|artwork|carton)\\w*|yanlis (barkod|ambalaj|koli|film|kutu)\\w*|kayik bas\\w*|kaymis)\\b', 1.5),
    r('\\b(forklift|pallet (damage\\w*|collaps\\w*|fell|tipped|wrap)|stack (fell|collaps\\w*|hit)|denester|clipper|bagger|case packer|cartoner|wrapper|labell?er|capper|tray sealer|forklift|transpalet|istif devril\\w*)\\b', 1.5),
    r('\\b(food|product|contents?|bread|salad|urun|icerik)\\b.{0,12}\\b(itself )?(ok|okay|fine|intact|good|undamaged|looks ok|saglam|iyi|sorunsuz|zarar gormedi)\\b|\\b(packaging only|could be repacked|re-?pack\\w*|re-?bag\\w*|re-?wrap\\w*|yeniden paket\\w*|sadece ambalaj)\\b', 1),
  ],
  expired: [
    r('\\b(last (season|year|month)|freezer burn|lost (aroma|flavou?r|potency|activity)|opened in (jan\\w*|feb\\w*|mar\\w*|apr\\w*|may|jun\\w*|jul\\w*|aug\\w*|sep\\w*|oct\\w*|nov\\w*|dec\\w*)|hidden behind|behind (the )?new|old delivery|older (lot|delivery|batch)|[0-9]+ ?(d|days?|wks?|weeks?|mths?|months?|gun|hafta|ay) (over|past|out|gecmis|gecti)|over (its|their) (date|life)|past (its|their) life|life (expired|ended|up))\\b', 2),
    r('\\b(expir\\w*|out[- ]of[- ]date|out of code|past (its |the |their )?(date|use[- ]by|best[- ]before|bb|bbe|sell[- ]by|code|shelf life|life)|use[- ]by|best[- ]before|bbe|sell[- ]by|shelf[- ]life|date (passed|gone|expired|exceeded)|(beyond|after|over|older than|past) (their |its |the )?date|dated|skt|tett|son kullanma|tarihi gec\\w*|tarihi dol\\w*|miad\\w*|gunu gec\\w*|omru (doldu|bitti)\\w*|raf omru)\\b', 2),
    r('\\b(too old|old stock|aged|over-?age\\w*|over age|stale\\w*|went stale|gone off|went off|past it|short-?dated|eski (stok|tarihli|parti|mal|urun)\\w*|bayat\\w*|tarihi eski)\\b', 2),
    r('\\b(fifo|fefo|rotat\\w*|stock rotation|forgot\\w*|forgotten|overlooked|found (at|in) (the )?back|back of (the )?(warehouse|store\\w*|chiller|cold ?room|freezer|rack\\w*|shelf)|never (opened|used)|unopened|not used in time|unused|write-? ?off|written off|clear-?out|stock ?(take|check|count)|unutul\\w*|arkada kal\\w*|kullanilma\\w*|acilma\\w*|stok (sayim\\w*|devir\\w*|rotasyon\\w*)|ilk giren)\\b', 1.5),
    r('\\b(sat|stood|been|kept|stored|there|bekle\\w*|durmus|kalmis)\\b.{0,15}\\b[0-9]+ ?(days?|weeks?|months?|gun\\w*|hafta\\w*|ay\\w*)|\\b[0-9]+ ?(days?|weeks?|months?|gun\\w*|hafta\\w*|ay) (old|over|past|in (the )?(chiller|store\\w*|warehouse)|gec\\w*|once\\w*|bekle\\w*)', 1.5),
    r('\\b(raw (material\\w*|goods)|ingredients?|warehouse|store ?room|stores|stock|dry store|depo|depoda\\w*|depodan|depomuz\\w*|deposu\\w*|ambar\\w*|hammadde\\w*|malzeme\\w*|stok\\w*)\\b', 0.5),
    r('\\b(brown|wilted|limp|dried out|hardened|clumped|caked|kararmis|solmus|kurumus|topaklan\\w*)\\b', 0.5),
  ],
};

export interface RuleResult {
  /** Best stream by the lexicon, or null when no entry matched at all. */
  category: WasteCategory | null;
  /** 'strong' = hazard lexicon hit; 'weak' = hazard hint only; null = no hazard signal. */
  unsafeSignal: 'strong' | 'weak' | null;
  /** True when the lexicon decision should be confirmed by a person. */
  uncertain: boolean;
  scores: Record<WasteCategory, number>;
  /** Short human-readable trace of what matched. */
  matched: string[];
}

function score(text: string, rules: Rule[], tag: string, matched: string[]): number {
  let s = 0;
  for (const [re, w] of rules) {
    const m = re.exec(text);
    if (m) { s += w; matched.push(`${tag}:${m[0].trim().slice(0, 32)}`); }
  }
  return s;
}

const STRONG = 1.5;

export function ruleClassify(raw: string): RuleResult {
  const text = normalize(raw);
  const matched: string[] = [];
  // Cut out explicit all-clear phrases so "no contamination, only box dented" is not a hazard.
  let hazardText = text;
  let cleared = false;
  for (const re of SAFE_NEGATIONS) {
    re.lastIndex = 0;
    if (re.test(hazardText)) { cleared = true; re.lastIndex = 0; hazardText = hazardText.replace(re, ' , '); }
  }
  if (cleared) matched.push('cleared:explicit all-clear phrase');

  const scores = { trim_peel: 0, overproduction: 0, off_spec: 0, unsafe: 0, spillage: 0, changeover: 0, packaging: 0, expired: 0 } as Record<WasteCategory, number>;
  for (const c of Object.keys(OTHER) as (keyof typeof OTHER)[]) scores[c] = score(text, OTHER[c], c, matched);

  let strong = score(hazardText, UNSAFE_STRONG, 'unsafe', matched);
  const weak = score(hazardText, UNSAFE_WEAK, 'unsafe?', matched);

  // A spill that reaches the floor is a spill; a product that falls on the floor is unsafe.
  const spill = SPILL_CONTEXT.test(text);
  if (strong > 0 && spill && scores.spillage >= 1) {
    const only = score(hazardText, UNSAFE_STRONG.filter(([re]) => !/floor\|ground/.test(re.source)), 'x', []);
    if (only === 0) { strong = 0; matched.push('spill context: floor contact read as spillage'); }
  }
  scores.unsafe = strong + weak;

  const others = (Object.keys(OTHER) as WasteCategory[]).sort((a, b) => scores[b] - scores[a]);
  const top = others[0], second = others[1];

  if (strong >= STRONG) return { category: 'unsafe', unsafeSignal: 'strong', uncertain: scores[top] >= 2, scores, matched };
  if (strong > 0 || weak > 0) {
    // Hazard hint only. Unsafe unless another stream has clear evidence; either way a person looks.
    const clearOther = scores[top] >= 1.5 && scores[top] > strong + weak;
    return { category: clearOther ? top : 'unsafe', unsafeSignal: 'weak', uncertain: true, scores, matched };
  }
  if (scores[top] <= 0) return { category: null, unsafeSignal: null, uncertain: true, scores, matched };
  const margin = scores[top] - scores[second];
  return { category: top, unsafeSignal: null, uncertain: scores[top] < 1.5 || margin < 0.5, scores, matched };
}
