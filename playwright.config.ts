import { defineConfig, devices } from '@playwright/test';

/**
 * Two ways to run Playwright here.
 *
 * 1. The tracked suite (`npm run test:e2e`, i.e. `node e2e/run.mjs`): the runner starts
 *    the Firebase emulators on a demo project and this config starts the app on
 *    E2E_PORT, wired to those emulators — a production build for the whole run, the dev
 *    server with `--dev` for an area run. Scratch scripts are ignored.
 * 2. A guided test's throwaway script (`e2e/scratch/`): set PLAYWRIGHT_BASE_URL to the
 *    dev server the session started itself; no server is started here and nothing is
 *    ignored.
 *
 * ONE WORKER, ON PURPOSE: the Firebase project id is inlined into the client bundle at
 * build time, so one build serves one data universe. A second worker would need its own
 * build and its own server; inside a single project it could only be an account cloned
 * next to the others, which WORKFLOW.md § 2 rules out.
 */
const externalBaseUrl = process.env.PLAYWRIGHT_BASE_URL;
const port = Number(process.env.E2E_PORT || 3100);
const isDevRun = process.env.E2E_DEV === '1';

export default defineConfig({
  testDir: './e2e',
  testIgnore: externalBaseUrl || process.env.E2E_SCRATCH ? [] : ['scratch/**'],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: externalBaseUrl || `http://localhost:${port}`,
    trace: 'retain-on-failure',
    // `lg` is 1440px in this repo: the default 1280px viewport would exercise only the
    // mobile layouts. A spec that wants the phone layout sets its own viewport.
    viewport: { width: 1600, height: 1000 },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1600, height: 1000 } },
    },
  ],
  ...(externalBaseUrl
    ? {}
    : {
        webServer: {
          command: isDevRun
            ? `npx next dev -p ${port}`
            : `npx next build --webpack && npx next start -p ${port}`,
          url: `http://localhost:${port}/login`,
          reuseExistingServer: false,
          timeout: 600_000,
          stdout: 'pipe' as const,
        },
      }),
});
