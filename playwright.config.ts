import { defineConfig, devices } from '@playwright/test';

// End-to-end tests against the real Vite server + /api/brief middleware.
// The server runs with a dummy key and AI_DAILY_CAP=0, so no Anthropic call can ever be made.
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5176', trace: 'off' },
  webServer: {
    command: 'npx vite --port 5176 --strictPort',
    url: 'http://localhost:5176',
    reuseExistingServer: false,
    timeout: 60_000,
    env: { AI_DAILY_CAP: '0', ANTHROPIC_API_KEY: 'dummy-e2e-key-never-sent', KV_REST_API_URL: '', KV_REST_API_TOKEN: '' },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
});
