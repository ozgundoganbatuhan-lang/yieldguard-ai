// Writes the USDA soybean-crush batches in YieldGuard's CSV format, so the real data can be loaded in the app
// ("Your CSV" tab). Expected loss = rolling 12-month median (see src/lib/realData.ts). Usage: npm run sample:real
import { readFileSync, writeFileSync } from 'node:fs';
import { parseCrushCsv, crushToBatches, rollExpected, DEFAULT_REAL } from '../src/lib/realData';
import { toCsv } from '../src/lib/csv';

const rows = parseCrushCsv(readFileSync(new URL('../data/real/usda-soy-crush.csv', import.meta.url), 'utf8'));
const { calibration, evaluation } = crushToBatches(rows, DEFAULT_REAL);
const batches = rollExpected([...calibration, ...evaluation], DEFAULT_REAL.calibrationMonths).map((b) => ({ ...b, inputKg: Math.round(b.inputKg), outputKg: Math.round(b.outputKg), processLossPct: Math.round(b.processLossPct * 1000) / 1000 }));
writeFileSync(new URL('../public/sample-real-usda-soy-crush.csv', import.meta.url), toCsv(batches));
console.log(`${batches.length} region-months -> public/sample-real-usda-soy-crush.csv`);
