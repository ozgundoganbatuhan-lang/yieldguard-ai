import { defineConfig, type Plugin } from 'vite';
import { generateBrief } from './src/server/briefHandler';
import { classifyNotes } from './src/server/classifyHandler';
import { devKey } from './src/server/devKey';
import { investigate } from './src/server/investigateHandler';
import { duelStream } from './src/server/duelHandler';

function briefApi(): Plugin {
  const mw = (req: any, res: any, next: () => void) => {
    if ((req.url !== '/api/brief' && req.url !== '/api/classify' && req.url !== '/api/investigate' && req.url !== '/api/duel') || req.method !== 'POST') return next();
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c));
    req.on('end', async () => {
      if (req.url === '/api/investigate' || req.url === '/api/duel') {
        // NDJSON: one trace event per line, flushed as the investigation runs.
        res.setHeader('content-type', 'application/x-ndjson');
        try {
          const run = req.url === '/api/duel' ? duelStream : investigate;
          const status = await run(raw, devKey(), (e: unknown) => res.write(JSON.stringify(e) + '\n'));
          if (status !== 200) res.statusCode = status;
        } catch (e) {
          res.write(JSON.stringify({ t: 'error', text: (e as Error).message }) + '\n');
        }
        return res.end();
      }
      const { status, body } = req.url === '/api/classify' ? await classifyNotes(raw, devKey()) : await generateBrief(raw, devKey());
      res.statusCode = status;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(body));
    });
  };
  return { name: 'yieldguard-brief-api', configureServer: (s) => { s.middlewares.use(mw); }, configurePreviewServer: (s) => { s.middlewares.use(mw); } };
}

export default defineConfig({ plugins: [briefApi()], test: { include: ['tests/**/*.test.ts'] } } as Parameters<typeof defineConfig>[0]);
