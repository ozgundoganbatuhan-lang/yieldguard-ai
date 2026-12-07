// Vercel serverless function: POST /api/brief
// Set ANTHROPIC_API_KEY in the Vercel project settings to enable Claude; without it the
// endpoint returns the deterministic brief.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { generateBrief } from '../src/server/briefHandler.js';

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  if (req.method !== 'POST') { res.statusCode = 405; res.setHeader('allow', 'POST'); return res.end(); }
  let raw = '';
  if (req.body !== undefined) raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
  else for await (const chunk of req) { raw += chunk; if (raw.length > 10_000) break; }
  const fwd = req.headers['x-forwarded-for'];
  const ip = (Array.isArray(fwd) ? fwd[0] : fwd ?? req.socket?.remoteAddress ?? 'unknown').split(',')[0].trim() || 'unknown';
  const { status, body } = await generateBrief(raw, process.env.ANTHROPIC_API_KEY, fetch, { ip });
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(body));
}
