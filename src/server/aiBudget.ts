/**
 * Global daily cap on Anthropic calls (cost shield for the public demo).
 *
 * - The cap is AI_DAILY_CAP calls per UTC day (default 40). AI_DAILY_CAP=0 switches AI off.
 * - A slot is reserved BEFORE the Anthropic call, so failed calls also count (conservative).
 * - Counter storage:
 *     1. An external store, if one is configured: either injected with setCounterStore(), or
 *        auto-detected from Upstash / Vercel KV REST env vars (KV_REST_API_URL + KV_REST_API_TOKEN,
 *        or UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN). This makes the cap truly global.
 *     2. Otherwise an in-memory counter per serverless instance. Vercel can run several warm
 *        instances in parallel and recycles them, so WITHOUT a KV store this cap is BEST-EFFORT:
 *        the real worst case is roughly cap × concurrent instances per day.
 *   If the external store errors, the call is still counted in memory (fail-safe, never fail-open).
 */
export interface CounterStore {
  /** Atomically increments `key`, sets/refreshes a TTL, and returns the new value. */
  incr(key: string, ttlSeconds: number): Promise<number>;
}

export const DEFAULT_DAILY_CAP = 40;

export function dailyCap(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.AI_DAILY_CAP;
  if (raw === undefined || raw.trim() === '') return DEFAULT_DAILY_CAP;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : DEFAULT_DAILY_CAP;
}

export const utcDay = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

const mem = new Map<string, number>();
export const memoryStore: CounterStore = {
  async incr(key) {
    for (const k of mem.keys()) if (k !== key) mem.delete(k); // drop previous days
    const v = (mem.get(key) ?? 0) + 1;
    mem.set(key, v);
    return v;
  },
};

/** Upstash Redis / Vercel KV over REST (no SDK needed). Returns null when not configured. */
export function restStoreFromEnv(env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch): CounterStore | null {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return {
    async incr(key, ttlSeconds) {
      const res = await fetchImpl(`${url.replace(/\/$/, '')}/pipeline`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify([
          ['INCR', key],
          ['EXPIRE', key, String(ttlSeconds)],
        ]),
        signal: AbortSignal.timeout(2_000),
      });
      if (!res.ok) throw new Error(`KV HTTP ${res.status}`);
      const data = (await res.json()) as { result?: unknown }[];
      const n = Number(data?.[0]?.result);
      if (!Number.isFinite(n)) throw new Error('KV returned no counter');
      return n;
    },
  };
}

let injected: CounterStore | null | undefined;
/** Hook for an external store. `undefined` = auto-detect from env, `null` = force in-memory. */
export function setCounterStore(store: CounterStore | null | undefined): void {
  injected = store;
}

export function resetMemoryBudget(): void {
  mem.clear();
}

export type BudgetDecision = { ok: boolean; used: number; cap: number; store: 'external' | 'memory'; reason?: string };

export function dailyCapReason(cap: number): string {
  return cap <= 0
    ? 'AI is switched off on this deployment (AI_DAILY_CAP=0).'
    : `Daily AI budget for this public demo is used up (${cap} AI calls per UTC day, resets 00:00 UTC).`;
}

/** Reserves one Anthropic call for today. Call it right before the API call. */
export async function reserveDailyAiCall(prefix: string, now = Date.now()): Promise<BudgetDecision> {
  const cap = dailyCap();
  if (cap <= 0) return { ok: false, used: 0, cap, store: 'memory', reason: dailyCapReason(cap) };
  const key = `${prefix}:ai-calls:${utcDay(now)}`;
  const external = injected === undefined ? restStoreFromEnv() : injected;
  let used: number;
  let store: BudgetDecision['store'] = 'memory';
  if (external) {
    try {
      used = await external.incr(key, 2 * 86_400);
      store = 'external';
    } catch {
      used = await memoryStore.incr(key, 2 * 86_400);
    }
  } else {
    used = await memoryStore.incr(key, 2 * 86_400);
  }
  return used > cap ? { ok: false, used, cap, store, reason: dailyCapReason(cap) } : { ok: true, used, cap, store };
}
