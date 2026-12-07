// Downloads USDA NASS "Fats and Oils: Oilseed Crushings, Production, Consumption and Stocks" monthly releases
// (public domain, US Government work) and extracts the soybean crush mass balance into data/real/usda-soy-crush.csv.
// Usage: npm run fetch:real   (needs network + the system `unzip`; the vendored CSV is already in the repo)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseCafoTables, type CrushRow } from '../src/lib/realData';

const LIST = 'https://esmis.nal.usda.gov/publication/fats-and-oils-oilseed-crushings-production-consumption-and-stocks';
const BASE = 'https://esmis.nal.usda.gov/sites/default/';

async function main() {
  const zips = new Set<string>();
  for (let p = 0; p < 12; p++) {
    const html = await (await fetch(`${LIST}?page=${p}`)).text();
    const found = html.match(/release-files\/[^"]*cafo\d{4}\.zip/g) ?? [];
    if (!found.length) break;
    found.forEach((z) => zips.add(z));
  }
  const dir = mkdtempSync(join(tmpdir(), 'usda-cafo-'));
  const rows = new Map<string, CrushRow>();
  // Oldest release first, so later (revised) figures overwrite earlier ones.
  const ym = (z: string) => { const m = z.match(/cafo(\d\d)(\d\d)\.zip$/)!; return m[2] + m[1]; };
  for (const z of [...zips].sort((a, b) => ym(a).localeCompare(ym(b)))) {
    const name = z.split('/').pop()!.replace('.zip', '');
    const zipPath = join(dir, `${name}.zip`);
    const res = await fetch(BASE + z);
    if (!res.ok) { console.warn(`skip ${name}: HTTP ${res.status}`); continue; }
    writeFileSync(zipPath, Buffer.from(await res.arrayBuffer()));
    const out = join(dir, name);
    try { execFileSync('unzip', ['-o', '-q', zipPath, 'cafo_all_tables.csv', '-d', out]); } catch { console.warn(`skip ${name}: no cafo_all_tables.csv`); continue; }
    const csv = join(out, 'cafo_all_tables.csv');
    if (!existsSync(csv)) continue;
    // NASS files are Windows-1252; only ASCII fields are used.
    for (const r of parseCafoTables(readFileSync(csv, 'latin1'), name)) rows.set(`${r.month}|${r.region}`, r);
  }
  const sorted = [...rows.values()].sort((a, b) => (a.month + a.region).localeCompare(b.month + b.region));
  const header = 'month,region,soybeans_crushed_tons,crude_oil_1000lb,cake_meal_tons,millfeed_tons,release';
  const q = (x: string) => (/[",]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x);
  const body = sorted.map((r) => [r.month, q(r.region), r.crushedTons, r.oil1000lb, r.mealTons, r.millfeedTons ?? '', r.release].join(','));
  writeFileSync(new URL('../data/real/usda-soy-crush.csv', import.meta.url), [header, ...body].join('\n') + '\n');
  console.log(`${zips.size} releases, ${sorted.length} region-months -> data/real/usda-soy-crush.csv`);
}
main();
