import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateBrief, rateLimited } from '../src/server/briefHandler';
import { dailyCap, reserveDailyAiCall, resetMemoryBudget, restStoreFromEnv, setCounterStore, type CounterStore } from '../src/server/aiBudget';
import { toBriefInput } from '../src/lib/brief';
import { analyze } from '../src/lib/analyze';
import { generateDemoBatches } from '../src/lib/synthetic';
import handler from '../api/brief';
import { Readable } from 'node:stream';

const body = JSON.stringify(toBriefInput(analyze(generateDemoBatches())));
const okFetch = () => vi.fn(async () => new Response(JSON.stringify({ content: [{ type: 'text', text: 'Brief from model' }] }), { status: 200 }));

let env: NodeJS.ProcessEnv;
beforeEach(() => {
  env = { ...process.env };
  for (const k of ['AI_DAILY_CAP', 'YIELDGUARD_RATE_LIMIT', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN']) delete process.env[k];
  setCounterStore(undefined);
  resetMemoryBudget();
});
afterEach(() => {
  process.env = env;
  setCounterStore(undefined);
  resetMemoryBudget();
});

describe('global daily AI cap', () => {
  it('defaults to 40 and is configurable by AI_DAILY_CAP', () => {
    expect(dailyCap({})).toBe(40);
    expect(dailyCap({ AI_DAILY_CAP: '12' })).toBe(12);
    expect(dailyCap({ AI_DAILY_CAP: '0' })).toBe(0);
    expect(dailyCap({ AI_DAILY_CAP: 'x' })).toBe(40);
  });

  it('allows 40 calls per UTC day, blocks the 41st, resets at 00:00 UTC', async () => {
    const day1 = Date.UTC(2026, 11, 3, 23, 59);
    for (let i = 0; i < 40; i++) expect((await reserveDailyAiCall('t', day1)).ok).toBe(true);
    expect(await reserveDailyAiCall('t', day1)).toMatchObject({ ok: false, cap: 40, used: 41 });
    expect((await reserveDailyAiCall('t', Date.UTC(2026, 11, 4, 0, 0))).ok).toBe(true);
  });

  it('brief endpoint stops calling Claude at the cap and falls back to the deterministic brief with the reason', async () => {
    process.env.AI_DAILY_CAP = '2';
    const fake = okFetch();
    for (let i = 0; i < 2; i++) expect((await generateBrief(body, 'k', fake as unknown as typeof fetch)).body.source).not.toBe('deterministic');
    const r = await generateBrief(body, 'k', fake as unknown as typeof fetch);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ source: 'deterministic', limit: 'daily' });
    expect(r.body.note).toMatch(/Daily AI budget .*40|Daily AI budget/);
    expect(r.body.text.length).toBeGreaterThan(50);
    expect(fake).toHaveBeenCalledTimes(2);
  });

  it('AI_DAILY_CAP=0 never calls Claude', async () => {
    process.env.AI_DAILY_CAP = '0';
    const fake = okFetch();
    const r = await generateBrief(body, 'k', fake as unknown as typeof fetch);
    expect(r.body).toMatchObject({ source: 'deterministic', limit: 'daily' });
    expect(r.body.note).toMatch(/switched off/);
    expect(fake).not.toHaveBeenCalled();
  });

  it('uses an injected external store (shared budget) and falls back to memory if it fails', async () => {
    process.env.AI_DAILY_CAP = '3';
    let shared = 3;
    setCounterStore({ incr: async () => ++shared } satisfies CounterStore);
    expect(await reserveDailyAiCall('t')).toMatchObject({ ok: false, store: 'external' });
    setCounterStore({ incr: () => Promise.reject(new Error('down')) });
    expect(await reserveDailyAiCall('t')).toMatchObject({ ok: true, store: 'memory' });
  });

  it('speaks Upstash / Vercel KV REST (INCR + EXPIRE pipeline)', async () => {
    expect(restStoreFromEnv({})).toBeNull();
    const fake = vi.fn(async () => new Response(JSON.stringify([{ result: 5 }, { result: 1 }]), { status: 200 }));
    const store = restStoreFromEnv({ UPSTASH_REDIS_REST_URL: 'https://kv.example', UPSTASH_REDIS_REST_TOKEN: 'tk' }, fake as unknown as typeof fetch)!;
    expect(await store.incr('k', 99)).toBe(5);
    const [url, init] = fake.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://kv.example/pipeline');
    expect(JSON.parse(init.body as string)).toEqual([['INCR', 'k'], ['EXPIRE', 'k', '99']]);
  });
});

describe('per-IP limit', () => {
  it('limits a public IP but never local runs', () => {
    const now = Date.now();
    for (let i = 0; i < 3; i++) expect(rateLimited('9.9.9.9', 3, 60_000, now)).toBe(false);
    expect(rateLimited('9.9.9.9', 3, 60_000, now)).toBe(true);
    expect(rateLimited('9.9.9.9', 3, 60_000, now + 61_000)).toBe(false);
    for (let i = 0; i < 10; i++) expect(rateLimited('local', 3)).toBe(false);
  });

  it('brief endpoint falls back with the reason once an IP is over the limit, without using daily budget', async () => {
    process.env.YIELDGUARD_RATE_LIMIT = '1';
    const fake = okFetch();
    expect((await generateBrief(body, 'k', fake as unknown as typeof fetch, { ip: '7.7.7.7' })).body.source).not.toBe('deterministic');
    const r = await generateBrief(body, 'k', fake as unknown as typeof fetch, { ip: '7.7.7.7' });
    expect(r.body).toMatchObject({ source: 'deterministic', limit: 'ip' });
    expect(r.body.note).toMatch(/Per-visitor AI limit/);
    expect(fake).toHaveBeenCalledTimes(1);
    expect((await reserveDailyAiCall('yieldguard')).used).toBe(2);
  });

  it('Vercel function reads the client IP from x-forwarded-for', async () => {
    process.env.YIELDGUARD_RATE_LIMIT = '0';
    process.env.ANTHROPIC_API_KEY = 'dummy-never-sent';
    const req = Object.assign(Readable.from([body]), { method: 'POST', headers: { 'x-forwarded-for': '5.6.7.8, 10.0.0.1' }, socket: {} });
    let out = '';
    const res = { statusCode: 0, setHeader: vi.fn(), end: (s: string) => (out = s) };
    await handler(req as never, res as never);
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(out)).toMatchObject({ source: 'deterministic', limit: 'ip' });
  });
});
