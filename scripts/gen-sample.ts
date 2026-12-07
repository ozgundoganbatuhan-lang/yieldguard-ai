// Writes the synthetic demo plant to public/sample-synthetic-plant.csv
import { writeFileSync } from 'node:fs';
import { generateDemoBatches } from '../src/lib/synthetic';
import { toCsv } from '../src/lib/csv';
const path = new URL('../public/sample-synthetic-plant.csv', import.meta.url).pathname;
writeFileSync(path, toCsv(generateDemoBatches()));
console.log('wrote', path);
