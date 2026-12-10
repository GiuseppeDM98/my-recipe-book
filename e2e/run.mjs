/**
 * Runner of the tracked browser suite: `npm run test:e2e` (whole run, production build)
 * or `npm run test:e2e -- --dev e2e/recipes.spec.ts` (area run, dev server).
 *
 * It starts the Firebase emulators for the life of the run (`emulators:exec`, so they
 * stop with it and keep no data) on a DEMO project, and hands Playwright the environment
 * the app needs to talk only to them. Every value below is fake on purpose: the suite
 * must not depend on `.env.local`, and no test may reach production or a paid API.
 *
 * Playwright arguments pass through (`--headed`, a file, `-g "name"`).
 */
import { spawnSync } from 'node:child_process';
import { E2E_PROJECT_ID } from './support/demo-project.mjs';

const args = process.argv.slice(2);
const isDevRun = args.includes('--dev');
const playwrightArgs = args.filter((arg) => arg !== '--dev');

const env = {
  ...process.env,
  E2E_DEV: isDevRun ? '1' : '',
  NEXT_DIST_DIR: '.next-e2e',
  NEXT_PUBLIC_USE_FIREBASE_EMULATOR: 'true',
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: E2E_PROJECT_ID,
  NEXT_PUBLIC_FIREBASE_API_KEY: 'demo-api-key',
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: `${E2E_PROJECT_ID}.firebaseapp.com`,
  NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: `${E2E_PROJECT_ID}.appspot.com`,
  NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: '000000000000',
  NEXT_PUBLIC_FIREBASE_APP_ID: '1:000000000000:web:0000000000000000',
  FIREBASE_ADMIN_PROJECT_ID: E2E_PROJECT_ID,
  // Not a key: the AI specs stop at the 401/400 guards and never call Anthropic.
  ANTHROPIC_API_KEY: 'e2e-suite-makes-no-ai-call',
};
// A set PLAYWRIGHT_BASE_URL means "attach to my own server" (guided tests): not here.
delete env.PLAYWRIGHT_BASE_URL;

const quoted = playwrightArgs.map((arg) => (/\s/.test(arg) ? `\\"${arg}\\"` : arg)).join(' ');
const result = spawnSync(
  `npx firebase emulators:exec --only auth,firestore --project ${E2E_PROJECT_ID} "npx playwright test ${quoted}"`,
  { stdio: 'inherit', shell: true, env }
);
process.exit(result.status ?? 1);
