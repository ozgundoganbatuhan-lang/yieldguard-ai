// Vercel serverless function: POST /api/classify  {"notes": ["...", ...]}
// Optional Claude Haiku second reader for operator notes. Without ANTHROPIC_API_KEY it
// answers `labels: null` and the browser keeps the rule-layer routing.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { classifyNotes } from '../src/server/classifyHandler.js';

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  if (req.method !== 'POST') { res.statusCode = 405; res.setHeader('allow', 'POST'); return res.end(); }
  let raw = '';
  if (req.body !== undefined) raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
  else for await (const chunk of req) { raw += chunk; if (raw.length > 10_000) break; }
  const fwd = req.headers['x-forwarded-for'];
  const ip = (Array.isArray(fwd) ? fwd[0] : fwd ?? req.socket?.remoteAddress ?? 'unknown').split(',')[0].trim() || 'unknown';
  const { status, body } = await classifyNotes(raw, process.env.ANTHROPIC_API_KEY, fetch, { ip });
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(body));
}
