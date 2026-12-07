import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Vercel runs api/*.ts as native Node ESM ("type": "module"): a relative import without an
// extension crashes every function with ERR_MODULE_NOT_FOUND. Guard api/ and src/.
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : []; });

describe('ESM import specifiers', () => {
  it('every relative import in api/ and src/ carries a file extension', () => {
    const bad: string[] = [];
    for (const file of [...walk('api'), ...walk('src')]) {
      for (const m of readFileSync(file, 'utf8').matchAll(/(?:from|import\()\s*'(\.{1,2}\/[^']*)'/g)) {
        if (!/\.(js|json|css)$/.test(m[1])) bad.push(`${file}: ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
