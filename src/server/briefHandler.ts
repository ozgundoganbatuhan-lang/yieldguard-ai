import { deterministicBrief, SYSTEM_PROMPT, type BriefInput, type FallbackReason } from '../lib/brief.js';
import { reserveDailyAiCall } from './aiBudget.js';

export const MODEL = 'claude-haiku-5-5';
export interface BriefResponse { source: string; text: string; note?: string; limit?: 'ip' | 'daily'; reason?: FallbackReason }

const MAX_BODY = 8_000;

function isBriefInput(x: unknown): x is BriefInput {
  const b = x as BriefInput;
  return !!b && typeof b === 'object' && typeof b.periodDays === 'number' && typeof b.batches === 'number' && Array.isArray(b.recommendations) && Array.isArray(b.topCategories);
}

// Best-effort per-IP limit for the public demo: N AI briefs per IP per window (per warm instance).
const hits = new Map<string, number[]>();
export const ipLimit = () => Number(process.env.YIELDGUARD_RATE_LIMIT || 6);
export function rateLimited(ip: string, limit = ipLimit(), windowMs = 10 * 60_000, now = Date.now()): boolean {
  if (ip === 'local') return false;
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > limit;
}

/**
 * Shared by the Vercel serverless function (api/brief.ts) and the Vite dev server.
 * Calls Claude Haiku when a key is configured; otherwise — or on any error — returns
 * the deterministic brief so the demo never breaks. Every fallback carries a `reason`,
 * and the UI shows model failures as "rules (model error)".
 */
export async function generateBrief(
  rawBody: string,
  apiKey: string | undefined,
  fetchImpl: typeof fetch = fetch,
  opts: { ip?: string } = {},
): Promise<{ status: number; body: BriefResponse }> {
  if (rawBody.length > MAX_BODY) return { status: 413, body: { source: 'error', text: '', note: 'Payload too large' } };
  let input: unknown;
  try { input = JSON.parse(rawBody); } catch { return { status: 400, body: { source: 'error', text: '', note: 'Invalid JSON' } }; }
  if (!isBriefInput(input)) return { status: 400, body: { source: 'error', text: '', note: 'Invalid brief input' } };
  const fallback = deterministicBrief(input);
  if (!apiKey) return { status: 200, body: { source: 'deterministic', text: fallback, note: 'No ANTHROPIC_API_KEY configured', reason: 'no_key' } };
  // Cost shield: per-IP limit first, then the global daily cap (src/server/aiBudget.ts).
  if (rateLimited(opts.ip ?? 'local'))
    return { status: 200, body: { source: 'deterministic', text: fallback, note: `Per-visitor AI limit reached (${ipLimit()} briefs per 10 minutes), deterministic brief shown`, limit: 'ip', reason: 'limit' } };
  const budget = await reserveDailyAiCall('yieldguard');
  if (!budget.ok) return { status: 200, body: { source: 'deterministic', text: fallback, note: `${budget.reason} Deterministic brief shown`, limit: 'daily', reason: 'limit' } };
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);
    const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 500,
        // A short, number-bound brief does not need extended thinking; keep latency and cost low.
        thinking: { type: 'disabled' },
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: `Plant findings (JSON):\n${JSON.stringify(input)}` }],
      }),
    });
    clearTimeout(timer);
    if (!res.ok) return { status: 200, body: { source: 'deterministic', text: fallback, note: `LLM unavailable (HTTP ${res.status})`, reason: 'model_error' } };
    const data = (await res.json()) as { content?: { type: string; text?: string }[] };
    const text = (data.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('').trim();
    if (!text) return { status: 200, body: { source: 'deterministic', text: fallback, note: 'Empty LLM response', reason: 'model_error' } };
    return { status: 200, body: { source: MODEL, text } };
  } catch (e) {
    return { status: 200, body: { source: 'deterministic', text: fallback, note: `LLM error: ${(e as Error).name}`, reason: 'model_error' } };
  }
}
