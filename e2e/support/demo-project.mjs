/**
 * The one file of the suite that names the backend by literal (WORKFLOW.md § 2): the demo
 * project the emulators run on, and where they listen.
 *
 * The runner (`e2e/run.mjs`) and the helper every spec goes through
 * (`e2e/support/backend.ts`) both read it from here. Written in each of them, the two ids
 * could drift apart, and the emulators keep one data set per project id: the app would
 * write to one project while the Admin SDK of the specs read an empty one.
 *
 * Plain `.mjs` because the runner is started by Node itself, before Playwright's
 * TypeScript loader exists.
 */
export const E2E_PROJECT_ID = 'demo-ricettario';

/** The ports `firebase.json` gives the emulators. */
export const FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
export const AUTH_EMULATOR_HOST = '127.0.0.1:9099';
