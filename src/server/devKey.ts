import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * Key lookup for dev and for the offline evaluation script: the ANTHROPIC_API_KEY env var.
 * The key file ~/.config/anthropic/key is read ONLY when YIELDGUARD_USE_LOCAL_KEY=1 is set
 * explicitly, so `npm start` never spends from a key the developer did not point it at.
 * YIELDGUARD_NO_LLM switches the model off. Never bundled, never logged.
 */
export function devKey(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (env.YIELDGUARD_NO_LLM) return undefined;
  if (env.ANTHROPIC_API_KEY) return env.ANTHROPIC_API_KEY;
  if (env.YIELDGUARD_USE_LOCAL_KEY !== '1') return undefined;
  const p = join(homedir(), '.config', 'anthropic', 'key');
  return existsSync(p) ? readFileSync(p, 'utf8').trim() || undefined : undefined;
}
