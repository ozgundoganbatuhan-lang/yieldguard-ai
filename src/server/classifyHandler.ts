import type { FallbackReason } from '../lib/brief.js';
import { MAX_NOTES_PER_CALL, MAX_NOTE_CHARS, NOTE_SCHEMA, NOTE_SYSTEM_PROMPT, noteUserMessage, parseLlmLabels, type LlmLabel } from '../lib/noteLlm.js';
import { reserveDailyAiCall } from './aiBudget.js';
import { MODEL, rateLimited, ipLimit } from './briefHandler.js';

/**
 * `labels` is null on every fallback: the client then keeps the rule-layer decision and shows
 * the reason ("rules (model error)" etc.), exactly like the shift brief does.
 */
export interface ClassifyResponse { source: string; labels: LlmLabel[] | null; note?: string; limit?: 'ip' | 'daily'; reason?: FallbackReason }

const MAX_BODY = 8_000;

function readNotes(x: unknown): string[] | null {
  const notes = (x as { notes?: unknown })?.notes;
  if (!Array.isArray(notes) || notes.length === 0 || notes.length > MAX_NOTES_PER_CALL) return null;
  if (!notes.every((n) => typeof n === 'string' && n.length > 0 && n.length <= MAX_NOTE_CHARS)) return null;
  return notes as string[];
}

/**
 * Optional second reader for operator notes: Claude Haiku, strict JSON, one call per batch of
 * up to 20 notes. Same gates as the brief: key from the server env only, per-IP limit, global
 * daily cap. No key, a limit, an HTTP error, a refusal or an answer that fails the strict
 * parser all return `labels: null` with a reason, never a guessed label.
 */
export async function classifyNotes(
  rawBody: string,
  apiKey: string | undefined,
  fetchImpl: typeof fetch = fetch,
  opts: { ip?: string } = {},
): Promise<{ status: number; body: ClassifyResponse }> {
  if (rawBody.length > MAX_BODY) return { status: 413, body: { source: 'error', labels: null, note: 'Payload too large' } };
  let input: unknown;
  try { input = JSON.parse(rawBody); } catch { return { status: 400, body: { source: 'error', labels: null, note: 'Invalid JSON' } }; }
  const notes = readNotes(input);
  if (!notes) return { status: 400, body: { source: 'error', labels: null, note: `Send {"notes": [1-${MAX_NOTES_PER_CALL} strings of at most ${MAX_NOTE_CHARS} characters]}` } };
  const fallback = (note: string, reason: FallbackReason, limit?: 'ip' | 'daily') => ({ status: 200, body: { source: 'rules', labels: null, note, reason, ...(limit ? { limit } : {}) } as ClassifyResponse });
  if (!apiKey) return fallback('No ANTHROPIC_API_KEY configured', 'no_key');
  if (rateLimited(opts.ip ?? 'local')) return fallback(`Per-visitor AI limit reached (${ipLimit()} AI calls per 10 minutes), rule-layer routing kept`, 'limit', 'ip');
  const budget = await reserveDailyAiCall('yieldguard');
  if (!budget.ok) return fallback(`${budget.reason} Rule-layer routing kept`, 'limit', 'daily');
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20_000);
    const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1500,
        // Short classification: no extended thinking, keep latency and cost low.
        thinking: { type: 'disabled' },
        output_config: { format: { type: 'json_schema', schema: NOTE_SCHEMA } },
        system: NOTE_SYSTEM_PROMPT,
        messages: [{ role: 'user', content: noteUserMessage(notes) }],
      }),
    });
    clearTimeout(timer);
    if (!res.ok) return fallback(`LLM unavailable (HTTP ${res.status})`, 'model_error');
    const data = (await res.json()) as { stop_reason?: string; content?: { type: string; text?: string }[] };
    if (data.stop_reason === 'refusal' || data.stop_reason === 'max_tokens') return fallback(`LLM stopped early (${data.stop_reason})`, 'model_error');
    const text = (data.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('');
    const labels = parseLlmLabels(text, notes.length);
    if (!labels) return fallback('LLM answer was not valid strict JSON for these notes', 'model_error');
    return { status: 200, body: { source: MODEL, labels } };
  } catch (e) {
    return fallback(`LLM error: ${(e as Error).name}`, 'model_error');
  }
}
