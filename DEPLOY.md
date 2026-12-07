# Deploy: yieldguard-ai

Prepared, **not run**. Run these from this folder, in order, once you approve the deployment.
Everything goes out under your personal GitHub and Vercel accounts (individual student entry).

## 0. Pre-flight (local, safe)

```bash
cd yieldguard-ai   # repo root
gh auth status                       # must show your PERSONAL GitHub account
npx vercel whoami                    # must show your PERSONAL Vercel account
npm ci
npm test && npm run e2e && npm run build
grep -rl "sk-ant" dist/ && echo "STOP: key in bundle" || echo "OK: no key in dist/"
```

## 1. Git + public GitHub repo

```bash
git init -b main
git add -A
git ls-files | grep -E '(^|/)\.env' | grep -v '\.env\.example$' && echo "STOP: .env staged" || echo "OK: no .env staged"
git commit -m "yieldguard-ai: initial public release"
gh repo create yieldguard-ai --public --source . --push
```

## 2. Vercel project + secret + production deploy

```bash
npx vercel link --yes --project yieldguard-ai
# The key goes in through stdin, so it never appears in shell history or argv:
tr -d '\n' < ~/.config/anthropic/key | npx vercel env add ANTHROPIC_API_KEY production
# Optional: the daily cap is 40 by default; set it explicitly to make it visible in the dashboard:
printf '40' | npx vercel env add AI_DAILY_CAP production
npx vercel --prod
```

After the deploy, paste the production URL into `SUBMISSION.md` and the Devpost form.

## 3. Cost shield on the live deployment

| Limit | Default | Env var |
|---|---|---|
| Per IP | 6 AI calls per 10 minutes | `YIELDGUARD_RATE_LIMIT` |
| Global, all visitors | 40 Anthropic calls per UTC day (`0` = AI off, instant kill switch) | `AI_DAILY_CAP` |

When a limit trips, `/api/brief` skips Anthropic, the deterministic offline engine answers, and the UI shows the reason. The optional note reader `/api/classify` shares the same key, per-IP limit and daily cap (one call per batch of up to 20 notes); when a limit trips the browser keeps the rule-layer routing and shows the reason.

**Limits of the design (be aware):** without a KV store the daily counter lives in each serverless instance's memory. Vercel can run several instances and recycles them, so the cap is **best-effort**: the worst case is about 40 × the number of instances alive that day. For a hard global cap, add an Upstash Redis store from the Vercel Marketplace (free tier). It injects `KV_REST_API_URL` / `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_*`), and the code picks it up automatically after a redeploy (`npx vercel --prod`). In every case, also set a monthly **spend limit in the Anthropic Console** as the hard backstop.

Emergency stop without a code change:

```bash
npx vercel env rm AI_DAILY_CAP production --yes
printf '0' | npx vercel env add AI_DAILY_CAP production
npx vercel --prod
```
