# Dependencies — audit record

> WORKFLOW.md rule 8: every session runs `npm ci` + `npm audit` at its start and compares the
> result with this file. The answer is one line: «dipendenze: invariate dal <date>» or the new
> advisories, which are written here with the owner's decision.

**Last audit**: 2026-12-10 · npm 11.19 · Node 24 locally, **Node >= 22 required** (firebase-admin 14) ·
Next.js 16.4.6 · result: 21 entries (4 high, 17 moderate), all in the two chains below.

## Open advisories

| Package | Version | Direct / transitive | Dev only | Severity | First fixed version | Decision | Decided |
|---|---|---|---|---|---|---|---|
| `@grpc/grpc-js` (reported also on `@firebase/firestore`, `@firebase/firestore-compat`, `firebase`) | 1.9.16 | transitive of `firebase` 10.14.1 | no | high | 1.13.6 / 1.14.5 — but no `firebase` release uses it: every `@firebase/firestore`, up to 4.20.0 in `firebase` 13.4.0, pins `~1.9.0` | Waiting for a `@firebase/firestore` that leaves grpc-js 1.9. `firebase` stays on 10.14.1: a major upgrade would not close it. gRPC is the SDK's Node transport; the app uses the client SDK in the browser only | 2026-12-06 |
| `minimatch` (reported on the whole `jest` chain: `@jest/*`, `babel-jest`, `babel-plugin-istanbul`, `test-exclude`, `jest-*`) | 10.2.6 | transitive of `jest` 30.5.2 via `test-exclude` 7.0.2 (`^10.2.2`) | yes | moderate | none in the 10.x line (11.0.10 is fixed, `test-exclude` 8 uses it) | Accepted because dev only; waiting for a `babel-plugin-istanbul` on `test-exclude` 8 | 2026-12-06 |

`npm audit` suggests `--force` downgrades for both (`firebase@9.14.0`, `jest@30.4.2`): never run them.

## Overrides held on purpose

| Override | Why | Remove when | Decided |
|---|---|---|---|
| `"jwks-rsa": { "jose": "4.15.9" }` | firebase-admin 14 → `jwks-rsa` 4.1.0 → `jose` 6, which is ESM-only, loaded with `require()`. Vercel's runtime refuses require(esm) on `nodejs22.x` **and** `nodejs24.x`: every AI route answered 500 with an empty body at module load. `jose` 4.15.9 ships CommonJS and has the two functions `jwks-rsa` calls (`importJWK`, `exportSPKI`). Upstream: firebase-admin-node issue 3181 | a `jwks-rsa` that loads `jose` with `import()`, or a firebase-admin without it; the guard test below must stay green once it is removed | 2026-12-10 |

## How an upgrade is done here

- Versions are chosen and installed by hand (`npm install pkg@x.y.z`), preferring a release at
  least a few days old; transitive packages with `npm update <names> --before=<date>`, which
  keeps anything published after that date out of the lockfile.
- `-D` on `npm install` moves a package to `devDependencies`: name the flag on purpose.
- A `firebase-admin` major is checked against the emulators before the build
  (`npx firebase emulators:exec --only auth,firestore --project demo-<name> "node e2e/scratch/<script>.mjs"`:
  `createUser`, `verifyIdToken` on an emulator token and on a fake one, a Firestore round trip with
  a `Timestamp`), because `src/lib/firebase/admin.ts` and the mirror scripts in `e2e/` depend on it.
- A package Next loads as an **external module** on the server (firebase-admin and its tree) must
  load with plain `require()`: Vercel's runtime has no require(esm), while Node 22.12+ and 24 do
  locally, so the local build, the browser suite and a live check on `next dev` all pass while
  production fails. The guard is `src/lib/firebase/admin-runtime.test.ts` (a child Node with
  `--no-experimental-require-module`); by hand:
  `node --no-experimental-require-module -e "require('firebase-admin/auth')"`.
- The Node floor lives in three places that must agree: the `Dockerfile` base image, the Vercel
  project setting (Node.js Version) and the README prerequisites.

## History

- **2026-12-10** — production fix, a waiver of rule 8's "session of its own" by the owner's
  decision: override `jwks-rsa > jose` 4.15.9 (lockfile: only `jose` 6.3.0 → 4.15.9 under
  `jwks-rsa`; audit unchanged at 21). Moving the Vercel project to Node 24.x was tried first and
  did not help (same `ERR_REQUIRE_ESM` on `nodejs24.x`); the setting goes back to 22.x. Going back
  to firebase-admin 13.10.0 was measured and rejected: 68 lockfile changes, audit 29.

- **2026-12-06** — first record. Before: 40 entries (3 critical, 13 high, 24 moderate). Upgraded
  in the session by the owner's decision (a waiver of rule 8's "session of its own"): `next`
  16.4.2 → 16.4.6, `zod` 4.2.1 → 4.6.7, `jest` and `jest-environment-jsdom` 30.2.0 → 30.5.2 (moved
  to `devDependencies`), `uuid` 9.0.1 → 11.1.1 (the first fixed line, still CommonJS + ESM;
  `@types/uuid` removed, the package ships its types), `firebase-admin` 13.10.0 → 14.5.1 (Node
  >= 22, `Dockerfile` to `node:22-alpine`), and the transitive `undici`, `ws`, `websocket-driver`,
  `handlebars`, `cross-spawn`, `brace-expansion`, `browserslist`, `fast-xml-parser`, `js-yaml`,
  `source-map-js`, `@fastify/busboy`, `glob`, `rimraf`, `postcss-selector-parser`, `protobufjs`,
  `baseline-browser-mapping`, `gaxios`, `google-auth-library`, `@grpc/grpc-js` under `google-gax`.
- **2026-10-23** — `next` 16.2.10 → 16.4.2 (critical advisories in 16.0.0-16.4.0).
