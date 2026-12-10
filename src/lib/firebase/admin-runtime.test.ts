/**
 * @jest-environment node
 */
import { execFileSync } from 'child_process';

/**
 * Guard: the server-only packages Next loads as external modules must load with plain
 * CommonJS `require()`, without Node's require(esm).
 *
 * WHY: Vercel's Node runtime refuses `require()` of an ES module on 22.x and 24.x alike
 * (2026-12-10: every AI route answered 500 with an empty body). firebase-admin 14 →
 * jwks-rsa 4 → jose 6, which is ESM-only, and the `jwks-rsa > jose` override in
 * package.json pins jose 4.15.9 (CJS + ESM). Locally require(esm) works by default, so
 * only a child process started with `--no-experimental-require-module` sees the failure
 * Vercel sees. See doc/guide/dipendenze.md.
 */
const SERVER_EXTERNAL_MODULES = ['firebase-admin/app', 'firebase-admin/auth'];

describe('server dependencies under a runtime without require(esm)', () => {
  it.each(SERVER_EXTERNAL_MODULES)('%s loads with plain require()', (moduleName) => {
    const load = () =>
      execFileSync(process.execPath, ['--no-experimental-require-module', '-e', `require(${JSON.stringify(moduleName)})`], {
        cwd: process.cwd(),
        stdio: 'pipe',
      });

    expect(load).not.toThrow();
  });
});
