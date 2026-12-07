# usda-soy-crush.csv: source and licence

* **Publisher:** USDA National Agricultural Statistics Service (NASS), *Fats and Oils: Oilseed Crushings, Production,
  Consumption and Stocks*, monthly releases (Current Agricultural Industrial Reports), via USDA ESMIS:
  https://esmis.nal.usda.gov/publication/fats-and-oils-oilseed-crushings-production-consumption-and-stocks
* **Licence:** a work of the United States Government, not subject to copyright in the US (17 U.S.C. § 105); public
  domain. Vendored here unchanged in value, only reshaped. Please cite NASS as the source.
* **Content:** 97 releases (cafo1018 … cafo1226) downloaded 2026-12-05; table "Soybean Crushing … United States"
  (soybeans crushed, crude oil produced, cake and meal produced, millfeed produced) and table "Soybean Crushing –
  Regional" (6 regions). Each release repeats the previous month and the same month a year earlier; the newest
  (revised) figure wins. 110 months, 2017-08 … 2026-10 (2017-09 is not in any release we could download).
  Withheld cells "(D)" are dropped.
* **Units as published:** short tons (2,000 lb = 907.18474 kg) and 1,000 lb (453.59237 kg).
* **Rebuild:** `npm run fetch:real` (needs network and `unzip`).
