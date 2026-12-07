import { join } from 'node:path';
import { runClaudeInvestigation, runRulesInvestigation, type TraceEvent } from '../lib/investigator/agent.js';
import { scenario } from '../lib/investigator/scoring.js';
import { anthropicClient, cachedClient } from './investigatorLlm.js';
import { reserveDailyAiCall } from './aiBudget.js';

/**
 * POST /api/investigate {seed, caseId} → NDJSON stream of trace events (local dev server only).
 * With a key: Claude Opus 5.5 investigates live (each new request is cached in .cache/, so a re-run is free).
 * Without a key, or over the daily AI budget: the rules engine runs and the first event says why.
 */
export async function investigate(raw: string, apiKey: string | undefined, write: (e: TraceEvent | { t: 'engine'; engine: string; reason?: string }) => void): Promise<number> {
  let body: { seed?: unknown; caseId?: unknown };
  try { body = JSON.parse(raw); } catch { return 400; }
  const seed = Number(body.seed);
  if (!Number.isInteger(seed) || seed < 0) return 400;
  const s = scenario(seed);
  const kase = s.cases.find((c) => c.id === body.caseId);
  if (!kase) return 404;
  const budget = apiKey ? await reserveDailyAiCall('yieldguard-investigate') : null;
  if (!apiKey || !budget?.ok) {
    write({ t: 'engine', engine: 'rules', reason: !apiKey ? 'No ANTHROPIC_API_KEY configured' : budget!.reason });
    await runRulesInvestigation(s.ds, kase, { onEvent: write });
    return 200;
  }
  write({ t: 'engine', engine: 'claude' });
  const client = cachedClient({ live: anthropicClient(apiKey), file: join(process.cwd(), '.cache', 'investigator-dev.json') });
  await runClaudeInvestigation(s.ds, kase, client, { onEvent: write });
  return 200;
}
