import Anthropic from '@anthropic-ai/sdk';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PLANNER_MODEL, costUsd, type LlmClient, type LlmMessage } from '../lib/investigator/agent.js';

/**
 * Node-side model clients for the investigator.
 *  - `anthropicClient`: the real Messages API (Opus 5.5 plans with server-side refusal fallback; Haiku digests notes).
 *  - `cachedClient`: record/replay cache keyed by the SHA-256 of the exact request. `npm test` and the eval
 *    replay recorded answers offline; a cache miss in replay mode throws, it never calls the API.
 * Every live call is added to a spend ledger, and live calls stop once the ledger reaches the budget.
 */
export const CACHE_FILE = join(process.cwd(), 'tests', 'fixtures', 'investigator-cache.json');
export const LEDGER_FILE = join(process.cwd(), 'docs', 'investigator-spend.json');
export const DEV_BUDGET_USD = 12;

export function anthropicClient(apiKey: string): LlmClient {
  const client = new Anthropic({ apiKey, maxRetries: 2, timeout: 180_000 });
  return {
    async create(params) {
      const opus = params.model === PLANNER_MODEL;
      // Opus: opt into server-side fallback on refusals (the fallback model's usage is priced by msg.model).
      const body = { ...params, ...(opus ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}) };
      const msg = await client.beta.messages.create(body as unknown as Parameters<typeof client.beta.messages.create>[0]);
      const m = msg as unknown as LlmMessage;
      return { model: m.model, content: m.content, stop_reason: m.stop_reason, usage: m.usage };
    },
  };
}

export const requestKey = (params: Record<string, unknown>) => createHash('sha256').update(JSON.stringify(params)).digest('hex').slice(0, 32);

export class CacheMiss extends Error {
  constructor(readonly key: string) { super(`No recorded model response for request ${key} (offline replay).`); }
}

interface Ledger { budget_usd: number; total_usd: number; calls: number; by_model: Record<string, number>; runs: { at: string; label: string; usd: number }[] }

export function readLedger(file = LEDGER_FILE): Ledger {
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as Ledger;
  return { budget_usd: DEV_BUDGET_USD, total_usd: 0, calls: 0, by_model: {}, runs: [] };
}

export function cachedClient(opts: { live?: LlmClient; file?: string; ledgerFile?: string; label?: string }): LlmClient & { hits: number; misses: number; flush(prune?: boolean): void; readonly runUsd: number } {
  const file = opts.file ?? CACHE_FILE;
  const ledgerFile = opts.ledgerFile ?? LEDGER_FILE;
  const cache: Record<string, LlmMessage> = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  let dirty = false;
  const used = new Set<string>();
  let runUsd = 0;
  const self = {
    hits: 0,
    misses: 0,
    async create(params: Record<string, unknown>) {
      const key = requestKey(params);
      used.add(key);
      const hit = cache[key];
      if (hit) { self.hits++; return hit; }
      self.misses++;
      if (!opts.live) throw new CacheMiss(key);
      const ledger = readLedger(ledgerFile);
      if (ledger.total_usd >= ledger.budget_usd) throw new Error(`Dev budget reached ($${ledger.total_usd.toFixed(2)} of $${ledger.budget_usd}); live calls stopped.`);
      const msg = await opts.live.create(params);
      cache[key] = msg;
      dirty = true;
      const usd = costUsd(String(msg.model ?? params.model), msg.usage);
      runUsd += usd;
      ledger.total_usd = Math.round((ledger.total_usd + usd) * 1e4) / 1e4;
      ledger.calls++;
      const m = String(msg.model ?? params.model);
      ledger.by_model[m] = Math.round(((ledger.by_model[m] ?? 0) + usd) * 1e4) / 1e4;
      mkdirSync(dirname(ledgerFile), { recursive: true });
      writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2));
      self.flush();
      return msg;
    },
    /** Writes the cache; with `prune`, keeps only the responses this process used (drops stale prompts). */
    flush(prune = false) {
      if (prune) for (const k of Object.keys(cache)) if (!used.has(k)) { delete cache[k]; dirty = true; }
      if (!dirty) return;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(cache));
      dirty = false;
    },
    get runUsd() { return runUsd; },
  };
  return self;
}

export function logRun(label: string, usd: number, ledgerFile = LEDGER_FILE) {
  if (usd <= 0) return;
  const ledger = readLedger(ledgerFile);
  ledger.runs.push({ at: new Date().toISOString(), label, usd: Math.round(usd * 1e4) / 1e4 });
  writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2));
}
