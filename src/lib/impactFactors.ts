// Cited impact factors. Every number here has a public source; derived values show their arithmetic.
// Checked 2026-12-05.

/** Eurostat, "Food waste and food waste prevention - estimates" (Statistics Explained; data extracted Sept 2026). */
export const EUROSTAT_FOOD_WASTE_2024 = {
  url: 'https://ec.europa.eu/eurostat/statistics-explained/index.php?title=Food_waste_and_food_waste_prevention_-_estimates',
  year: 2024,
  totalMt: 58, // "around 58 million tonnes of fresh mass"
  kgPerInhabitant: 129,
  /** "processing and manufacturing": "more than 11 million tonnes", 20 % of the total by tonnage. */
  manufacturingMt: 11,
  manufacturingShare: 0.2,
};

/** FAO (2013) Food wastage footprint: impacts on natural resources. Summary report, ISBN 978-92-5-107752-8. */
export const FAO_FOOTPRINT_2013 = {
  url: 'https://www.fao.org/4/i3347e/i3347e.pdf',
  /** Carbon footprint of food produced and not eaten, excluding land-use change, Gt CO2e per year. */
  gtCo2e: 3.3,
  /** Global food wastage, Gt of primary product equivalents per year (edible part: 1.3 Gt). */
  wastageGt: 1.6,
};

/** Derived: 3.3 Gt CO2e / 1.6 Gt wastage = 2.06 t CO2e per tonne. A global average over all foods. */
export const T_CO2E_PER_T_FOOD_WASTE = FAO_FOOTPRINT_2013.gtCo2e / FAO_FOOTPRINT_2013.wastageGt;

/** Tonnes CO2e embodied in `tonnes` of wasted food (FAO global average, no land-use change). */
export const co2eTonnes = (tonnes: number) => tonnes * T_CO2E_PER_T_FOOD_WASTE;

/** What 1 % of EU processing/manufacturing food waste means, in tonnes and t CO2e (used in SUBMISSION.md). */
export function onePercentOfEuManufacturing() {
  const tonnes = EUROSTAT_FOOD_WASTE_2024.manufacturingMt * 1e6 * 0.01;
  return { tonnes, tCo2e: co2eTonnes(tonnes) };
}
