import { join } from 'node:path';
import type { TraceEvent } from '../lib/investigator/agent.js';
import { duelBoard, investigateBlind } from '../lib/investigator/duel.js';
import { normaliseSpec, sabotagedPlant, verifySeal } from '../lib/investigator/saboteur.js';
import { anthropicClient, cachedClient } from './investigatorLlm.js';
import { reserveDailyAiCall } from './aiBudget.js';
import type { LlmClient } from '../lib/investigator/agent.js';

export type DuelWrite = (e: TraceEvent | { t: 'engine'; engine: string; reason?: string } | { t: 'line'; line: string }) => void;

/**
 * POST /api/duel {commitment, payload} → NDJSON trace (local dev server only).
 * The page sends the sealed order (it already holds it); the server checks the seal, rebuilds the plant and runs
 * the detective blind on it: the model only ever receives the dataset built from the batch rows.
 * With a key (and daily AI budget left): Claude Opus 5.5 investigates every line. Without: the deterministic
 * detective runs and the first event says why. `client` is injectable for tests (mocked model, no network).
 */
export async function duelStream(raw: string, apiKey: string | undefined, write: DuelWrite, client?: LlmClient): Promise<number> {
  let body: { commitment?: unknown; payload?: unknown };
  try { body = JSON.parse(raw); } catch { return 400; }
  if (typeof body.commitment !== 'string' || typeof body.payload !== 'string' || body.payload.length > 2000) return 400;
  const v = await verifySeal(body.commitment, body.payload);
  if (!v.ok || !Number.isInteger(v.seed)) return 400;
  const spec = normaliseSpec(v.spec ?? {});
  if (typeof spec === 'string') return 400;
  const board = duelBoard(sabotagedPlant(v.seed!, spec));
  const onEvent = (e: TraceEvent) => { if (e.t === 'start') write({ t: 'line', line: board.cases.find((c) => c.id === e.caseId)?.line ?? e.caseId }); write(e); };
  const budget = apiKey ? await reserveDailyAiCall('yieldguard-duel') : null;
  if (!apiKey || !budget?.ok) {
    write({ t: 'engine', engine: 'detective', reason: !apiKey ? 'No ANTHROPIC_API_KEY configured' : budget!.reason });
    await investigateBlind(board, { engine: 'detective', onEvent });
    return 200;
  }
  write({ t: 'engine', engine: 'claude' });
  const model = client ?? cachedClient({ live: anthropicClient(apiKey), file: join(process.cwd(), '.cache', 'duel-dev.json') });
  await investigateBlind(board, { engine: 'claude', client: model, onEvent });
  return 200;
}
