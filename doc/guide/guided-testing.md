# Guided testing and the browser suite

> The protocol (obligations, phases, how a verification is closed) is in
> [WORKFLOW.md](../../WORKFLOW.md) § 2; the commands of this repo are in § 3. This guide
> holds what the tooling is, the traps that each cost a debugging round, and the full
> record of every closed guided test. CLAUDE.md keeps one outcome line per guided test.
> «Guided test» is the older name of a verification: until 2026-12-17 its phase F was a guided
> tour of windows the owner looked at; since then the session captures the before and the after
> itself (WORKFLOW.md § 2). The name stays in this file's name and in the records below.

## The pieces

- **Firebase Emulator Suite** (`firebase.json`): Auth `:9099`, Firestore `:8080`, Storage
  `:9199`, UI `:4000`. `npm run emulators` for a long session; `npx firebase emulators:exec`
  for a run that starts and stops them.
- **Client SDK wiring**: `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true` (see `.env.example`) makes
  `src/lib/firebase/config.ts` and `storage.ts` connect to the emulators. Unset, nothing
  changes.
- **Admin SDK wiring**: no flag. `src/lib/firebase/admin.ts` detects
  `FIRESTORE_EMULATOR_HOST` / `FIREBASE_AUTH_EMULATOR_HOST` and needs no real credentials.
- **Tracked browser suite** (`e2e/*.spec.ts`, since 2026-12-06): the regression net of
  the main flows — sign-in and recipes, plan and shopping list, pantry and cooking, the
  guards of the AI routes. It never calls Anthropic.
- **`e2e/run.mjs`** (`npm run test:e2e`): starts the emulators on the demo project
  `demo-ricettario` for the life of the run and hands the app a fake environment, so the
  suite does not depend on `.env.local` and cannot reach production or a paid API.
- **`e2e/support/demo-project.mjs`**: the one file that names the backend by literal (the
  demo project id, the emulator hosts). The runner and `backend.ts` both read it, so the
  app and the specs cannot end up on two different emulator projects.
- **`e2e/support/backend.ts`**: the one door of the specs to the backend. Throwaway users
  (`createTestUser`), seeds, `signIn(page, user)`, `idTokenFor(user)`, `readStatusAs(user,
  path)` for an owner/intruder pair through the rules. A spec reads outcomes from `db`,
  never from how a page looks.
- **`scripts/collaudo-finestre.mjs`**: a live window on request — visible Chromium,
  already signed in, closing by itself (usage in its header). The before and the after are not
  taken with it: the `collaudo` skill captures them (WORKFLOW.md § 3).
- **`e2e/scratch/`** (gitignored): one verification's throwaway scripts, deleted when it
  closes. `e2e/mirror-dump.mjs` / `e2e/mirror-load.mjs`: the mirror of the personal
  account ([below](#mirroring-the-real-account)).

## Running the suite

| Command | What it does |
|---------|--------------|
| `npm run test:e2e` | Whole run on a production build (`next build --webpack` + `next start` on port 3100) |
| `npm run test:e2e -- --dev e2e/plan-shopping.spec.ts` | Area run on `next dev`: no build, slower pages |
| `npm run test:e2e -- --dev --headed -g "check mark"` | Any Playwright argument passes through |

- The app under test builds into `.next-e2e` (`NEXT_DIST_DIR`, read by `next.config.js`),
  so a run never overwrites the `.next` of a dev server the owner has open.
- **One worker, on purpose**: the Firebase project id is inlined into the client bundle
  at build time, so one build serves one data universe. Isolation between spec files is
  one throwaway user per file, each reading only what it owns.
- A **scratch** spec is ignored by the suite. Run it with `PLAYWRIGHT_BASE_URL` set to the
  dev server the session started (no server is started, nothing is ignored), or with
  `E2E_SCRATCH=1` through the runner.
- A check that needs no browser does not need Playwright at all:
  `npx firebase emulators:exec --only auth,firestore --project demo-<name> "node e2e/scratch/<script>.mjs"`.

## A live window, on request

Until 2026-12-17 these were the windows of the owner's guided tour. The before and the after
are now captured by the `collaudo` skill (WORKFLOW.md § 3); a window is opened only when the
owner asks to see a page live, against the dev server and emulators of the session, with a
fixture user created by the seed:

```
MSYS_NO_PATHCONV=1 node scripts/collaudo-finestre.mjs --email=<fixture> --password=<fixture> --url=/lista-spesa --base=http://localhost:3000
```

Two `--url` open two windows of one session; `--width=390` gives a phone viewport;
`--minutes=N` is the time limit (default 30); `--chiudi` closes whatever is still open.
It refuses a base URL that is not local.

## Mirroring the real account

Moved here whole from WORKFLOW.md § 3 on 2026-12-06; § 3 keeps the two commands and the
non-negotiables.

Synthetic fixtures prove the logic
does what it should, but they don't contain what only the real archive contains —
volume, legacy recipes with only `categoryId`, inert `subcategories` documents,
hand-written text, old weekly plans. When a verification touches pre-existing data
(reads, read-time corrections, sorting, aggregations, UI over long archives), start
from a **copy of the user's personal account inside the emulators**, never from
production.
- **Which account**: the identity is never written in the repo, which is public. It
  lives in `.env.local` (gitignored) as `MIRROR_SOURCE_EMAIL`; if it's missing, ask
  the user for it and have them add it there. Never paste it into tracked scripts,
  commits, CLAUDE.md or guided-test records — the same goes for its uid.
- **Production is read-only**: the phase that reads from production uses the Admin
  credentials in `.env.local` and only does `get`/queries. No `set`/`update`/`delete`,
  no writes to Auth or Storage: a mistake there hits the user's real data, not a
  fixture.
- **Tracked helpers** (promoted from `e2e/scratch/` on 2026-09-17, third guided test
  that wanted the mirror): `node e2e/mirror-dump.mjs` (step 1, read-only, loads
  `.env.local` by itself) and `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
  FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 node e2e/mirror-load.mjs` (step 2). They
  are tracked ON PURPOSE: reading production is gated by a permission rule on that exact
  command (`Bash(node e2e/mirror-dump.mjs)` in the gitignored
  `.claude/settings.local.json`), and a rule is only as safe as the code behind it — a
  tracked file is reviewed in the diff, a scratch file is not. Keep the dump's SAFETY
  CONTRACT header true, and never put the account, its uid or any document content in
  them: the repo is public. Without that rule the dump is run by the user from the
  prompt (`! node e2e/mirror-dump.mjs`).
- **Two processes, not one**: the Admin SDK routes to the emulator for the whole
  process as soon as `FIRESTORE_EMULATOR_HOST` is set, so the same script can't read
  from production and write to the emulator (and without `gcloud` there is no managed
  Firestore export, which would copy every user anyway).
  1. *Dump* (no emulator env): `getAuth().getUserByEmail()` for the uid, then
     `users/{uid}` and every document with `userId == uid` in the collections of
     `firebase/firestore.rules` (currently `recipes`, `categories`, `techniques`,
     `cooking_sessions`, `cooking_history`, `meal_plans`, `pantry_items` — realign if
     new ones appear), saved as JSON in `e2e/scratch/mirror/`. Serialize `Timestamp`s
     in a reversible form: `JSON.stringify` flattens them into plain objects and
     sorting by `createdAt`/`completedAt` breaks.
  2. *Load* (with `FIRESTORE_EMULATOR_HOST` / `FIREBASE_AUTH_EMULATOR_HOST`):
     `getAuth().createUser({ uid, email, password })` with **the same uid**, so
     ownership rules and `userId` filters match without rewriting anything, then the
     documents with the same ids and the `Timestamp`s rebuilt.
- **Password**: the real one is not copied and isn't needed. In the emulator the user
  has a throwaway local password chosen by the script, same email: the captures
  use an email/password login even if production sign-in is via Google.
- **Images**: `recipe.images` holds download URLs from the production bucket, which
  the browser loads read-only anyway, so Storage doesn't need copying. Uploads made
  during the verification land in the Storage emulator.
- **Decoy words still apply**: assertions never target content from the real archive
  (it changes over time, and writing it into scripts or records would make it
  public). The script adds its own decoy-word fixtures on top of the mirror and asserts
  on those; the mirror provides context. Aggregate assertions on real data are fine
  (before/after counts, "no recipe loses its categories").
- **Teardown (phase G)**: `e2e/scratch/mirror/` contains personal data and is deleted
  at the end of the verification together with the script. The emulators persist
  nothing unless `--export-on-exit` is passed: don't pass it with a mirror loaded. In
  the record in CLAUDE.md write "mirror of the personal account" plus any
  counts, never recipe names, email or uid.

## Traps (each cost a debugging round)

- A scratch script that imports anything from `lib/utils` transitively pulls in `lib/firebase/config.ts`, and Playwright does not load `.env.local` the way Next does → `auth/invalid-api-key` before the test even runs. Prefix the command: `set -a; . ./.env.local; set +a; FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 npx playwright test ...`
- A `waitForURL(/\/ricette\/[^/]+$/)` meant to catch the post-create redirect also matches the `/ricette/new` page the script is already on (`new` satisfies `[^/]+`), so the wait resolves immediately and the following assertion reads Firestore before the create has actually happened. Same risk for any dynamic-segment route with a static sibling (`/new`, `/edit`): exclude the sibling explicitly, e.g. `/\/ricette\/(?!new$)[^/]+$/` (2026-09-15).
- A scenario that uses "Voglio preparare questo" on a recipe already in the plan lists every ingredient twice (plan row + ad-hoc row — no cross-block merge, by design): row locators need `.first()`/`.nth()`, otherwise Playwright fails in strict mode and it looks like a broken page (2026-09-15).
- Shopping list state (`shoppingCheckedIds`, custom items, `shoppingPantryIncludedIds`, ad-hoc flags) is written with a 500 ms debounce: assert it with `expect.poll`, never with a single read right after the click — that is a false negative, not a lost write (2026-09-15).
- `lg` is 1440px in this repo and Playwright's default viewport is 1280px: a spec that never sets a ≥1440 viewport exercises only the mobile layouts. Run sheet/dialog flows at a phone width **and** at a desktop width — the pantry-integration tour found a desktop-only dead overlay the 390px phases couldn't see (2026-09-15).
- Emulators and `next dev` started as Claude Code background tasks are killed when the machine runs low on memory, and the emulator data (in memory) goes with them — it happened twice during the pantry-integration tour (2026-09-15). Before the «after» captures, check that both still answer; if one was restarted, rerun the seed.
- A check that needs no browser (a rules pair, a route called by hand) doesn't need long-lived emulators: `npx firebase emulators:exec --only auth,firestore --project demo-<name> "node e2e/scratch/<script>.mjs"` starts them, runs the script and stops them, and the script's exit code is the result. Users come from the Auth emulator's REST `accounts:signUp`, documents from the Firestore REST API with `Authorization: Bearer <idToken>` (2026-10-04).
- A seed that writes `users/{uid}` by hand must include the `uid` field: `auth-context` builds the app's `user` from that DOCUMENT, not from Firebase Auth, so without it every `where('userId', '==', user.uid)` throws `Unsupported field value: undefined` and the page just looks empty (2026-09-17).
- The planner renders BOTH layouts (desktop grid + stacked mobile cards) and hides one with CSS: `getByText(...).first()` resolves to the hidden copy and times out. Chain `.locator('visible=true')` before `.first()`/`.last()` (2026-09-17).
- `waitForLoadState('networkidle')` never resolves against the emulators (Firestore keeps a channel open): a 52-screenshot sweep stalled until the test timeout. Navigate with `waitUntil: 'domcontentloaded'` and wait for a marker (2026-09-17).
- A login helper that navigates with `waitUntil: 'domcontentloaded'` and fills the form right away can land BEFORE React hydrates: the controlled email input is reset to empty, the submit does nothing and `waitForURL` hangs until the test timeout (it looks like a broken login). Refill inside `expect(...).toPass()` until both values stick, then submit (2026-09-17).
- The shopping list renders the aggregated quantity in the unit a shopper reads: a scaled
  `2000 g` shows as `2 kg`. Assert the rendered text, not the arithmetic (2026-12-06).
- A Playwright TypeScript spec cannot import a `.mjs` that uses `import.meta` ("Cannot use
  'import.meta' outside a module", then "No tests found"). Drive
  `scripts/collaudo-finestre.mjs` through its CLI or from a plain `.mjs` script
  (2026-12-06).
- From Git Bash an argument such as `--url=/lista-spesa` is rewritten into a Windows file
  path: prefix `MSYS_NO_PATHCONV=1`, or run from PowerShell (2026-12-06).
- A live check of the AI routes needs credit on the key in THIS repo's `.env.local`: a
  "credit balance is too low" 400 from Anthropic passes through the route as a 500 and
  says nothing about the model (2026-12-06).
- A live check on `next dev` or on a local build does not prove production: local Node has
  require(esm), Vercel's runtime does not. The 2026-12-06 check was green while every AI route
  in production answered 500 with an empty body. After a server dependency change, the proof
  is production itself: the six routes called WITHOUT a token must answer 401 JSON, not an
  empty 500 (curl `-X POST -d '{}'`, harmless). The runtime logs (Vercel → Logs) give the
  real error (2026-12-10).

## Closed guided tests (full records)

- **2026-12-06 — Claude Sonnet 5.5 on the six AI routes**: no UI change, so no tour. Throwaway script under `firebase emulators:exec --only auth`, a real `next dev`, one synthetic user, decoy words in every request: `suggest-category` without a token 401 (negative control) → the six routes with a token 200 and `success: true` (category `Primi`; kcal, weight and macros per serving; five step sections; the decoy title back from `format-recipe`, `chat-recipe` and `extract-recipes` on a generated PDF; `metadata.model` = `claude-sonnet-5-5`). 7/7 green. Three earlier runs failed with Anthropic's "credit balance is too low": the key had been renewed in another repo's `.env.local`. Not seen: a real refusal (the 422 branch is covered by the `isRefusal` unit tests only), web search and a photo in chat. Same session: firebase-admin 14 on the emulators 6/6; the tour-window helper opened two 390px windows signed in and ended by itself.
- **2026-10-04 — `users/{uid}` owner-only read (rules)**: no UI involved, so no tour. Throwaway script run with `firebase emulators:exec --only auth,firestore` on a demo project, two synthetic users, spy-word document, assertions on the Firestore REST status codes: owner creates and reads its own document (200/200) → intruder read 403, anonymous read 403, intruder write 403 → owner document unchanged after the refused write. 6/6 green at the first run. The change to the other five points of that session is covered by Jest component tests, not by a guided test.
- **2026-09-18 — Family plan + planner redesign**: first guided test run on the **mirror of the personal account** (dumped read-only with the new tracked `e2e/mirror-dump.mjs`, loaded with `e2e/mirror-load.mjs`; the read is allowed by a permission rule on that exact command in the gitignored local settings) plus spy-word fixtures; 11/11 automated and green at the first complete run, assertions on the emulated Firestore and on HTTP responses: A-invariance on the 3 real plans saved before the family plan (33 isolated ingredients compared with the recipe text, 0 mismatches, 0 missing; check marks kept; opening the editor and blurring the people field writes nothing) and on the spy legacy plan (`400 g`, `1/2 tazza`, `160 g` byte for byte) → B-context (setup prefilled with the family size, 5 people + shuffle → every slot `servingsPlanned: 5`, `variants: null`, plan `defaultServingsPlanned: 5`, all 14 spy quantities scaled as computed by hand, `q.b.` untouched) → C-new behavior (manual plan for 5: default read from the document after a reload; Sofia variant persisted with the base recipe excluded from the picker; `S` chip; `Base ≈620 kcal/pers. · Sofia ≈280`; base ×4 keeps `1/2 tazza` unreformatted, variant ×1; stepper +1 then immediate close persisted; ↺ keeps people and variant; copy carries slots and default, not the shopping state) → D-below the UI (people change and dish change back to back both persisted; on a legacy plan a dish swap keeps `servingsPlanned` null and the list unscaled, a variant sets 3 in the same write on that slot only; 0 console errors) → mobile 390px (bottom sheet full width, kcal detail expandable with Sofia's total, auto-scroll to today, orphan hint) → E-negative (owner PATCH 200 / intruder PATCH and GET 403 `PERMISSION_DENIED` on the same `meal_plans` doc, data unchanged; Sofia removed from the profile → `?` chip "Componente rimosso", list identical, no auto-cleanup, no kcal delta). Tour (F) on the synthetic user, two windows 1600px/390px: header, editor, setup, phone, dark mode — no issues found. Harness bugs fixed on the way: a seed `users/{uid}` without `uid`; a seed that wiped whole collections (would have destroyed the mirror); `.first()` hitting the hidden desktop copy; `networkidle` never resolving; a login form filled before hydration.
- **2026-09-16 — Shopping list by department**: synthetic spy-word fixtures in the emulators (recipe + current-week plan + one pantry entry + one ad-hoc group). By user choice the tour ran F first (manual visual pass on the 5 points of the department UI — toggle default, pantry-precedence hiding "Sposta", the move sheet, cross-view check persistence, the new pantry categories in the form — no issues found), then A-E automated and green: A-invariance (the untouched "Per ricetta" view still renders and still checks off items) → B-context switch ("Per reparto" really is the default, PANTRY_CATEGORIES section order, dictionary/fallback/pantry-precedence classification all correct) → C-new behavior ("Sposta in reparto" and the custom-item department select both write `ingredientDepartmentOverrides`, additively, surviving a reload) → D-below the UI (cross-view check marks assert against `meal_plans.shoppingCheckedIds` via `expect.poll`, not page appearance) → E-negative case (owner/intruder pair on `users/{uid}.ingredientDepartmentOverrides`, foreign write → `permission-denied`, owner data unchanged — the pre-existing rule, unmodified by this feature, still holds for the new field). Two script bugs fixed on the way (both harness, not product): a department-section header locator anchored on the bare name broke once "✓ " gets prepended when a section is fully checked (same known pattern as `ShoppingSection`); a reload issued right after a checkbox click raced the 500ms shopping-list debounce — fixed by polling Firestore before reloading, per the existing "assert with `expect.poll`" convention.
- **2026-09-15 — Pantry ↔ shopping list ↔ cooking**: synthetic spy-word fixtures in the emulators — the mirror of the personal account was NOT done, the production read was denied by the auto-mode permission classifier. Automated, 21/21 green with assertions on the emulated Firestore and on rule errors: A-invariance 3 (checks survive reload and SPA remount, "Aggiungi articolo" without a plan → localStorage, pantry page) → C 10 (trivial items absent from plan and ad-hoc but kept as custom item; "Hai già in casa" parking and re-include persisted on the plan and on the ad-hoc item, SPA remount included; badges, alias confirmation with immediate recategorization, session-only dismissal; batch add with one increment per entry and checks kept; cooking deduction confirm / "Salta" / session already `pantryDeducted` / abandon, with exactly one history doc whose id is the session id; pantry micro-fixes; desktop quick sheet) → D 4 (history retry idempotent, alias idempotent, pantry batch atomic, fourth plan field) → E 4 own/foreign pairs, foreign → `permission-denied` with data unchanged. Guided tour (F) stopped by the user after two findings, both fixed in session and turned into assertions: on ≥1440px tapping a pantry item left only the blurred overlay (pre-existing `lg:hidden` on `PantryItemQuickSheet`) → centered modal on lg; a partially stocked item didn't say how much to buy → badge "· mancano N" + shortfall prefill (user decision). Not seen by eye: deduction dialog on a phone, dark mode, "Consumato" chips (emulators and dev server killed twice by low memory). Two script bugs fixed on the way: duplicate accessible names plan + ad-hoc, a debounced write read too early.
- **2026-09-15 — Complete nutrition**: 5 automated phases (manual form persists weight/macros and the detail page renders the derived kcal/100g → a partial macro trio blocks submit with the exact toast → clearing weight/macros in edit deletes them via `deleteField()`, kcal untouched → a legitimate `fatGrams: 0` stays visible, not hidden by a truthy gate → planner day header shows kcal + partial macro totals, a day with only an unestimated recipe shows neither line), all green, assertions on the emulated Firestore and on rendered text, never page appearance alone. Phase F (real AI estimate, needs `ANTHROPIC_API_KEY`) was skipped by user choice — not run, not counted as verified. 5-point guided tour on the dev server (nutrition row on detail, new form block, planner desktop/mobile layouts, dark mode): no issues found. Script bug found and fixed during Phase A: a `waitForURL` regex (`/\/ricette\/[^/]+$/`) also matched the `/ricette/new` page itself, so the assertion read Firestore before the create had actually redirected — fixed by excluding `new` from the match.
- **2026-09-11 — Ingredient/method sections**: 6 automated phases (parser → ordering → end-to-end reorganization with real AI → negative outcome → route called by hand with 401/401/400/200 → ownership pair on the Firestore rules), all green, assertions on Firestore and on the HTTP responses; then a 5-point guided tour on a headed Chromium window opened by the script (obligation 4: never dictate clicks to the user). **Bug found by the guided tour and fixed in session**: on a reorganized recipe the two columns contradicted each other — Ingredients opened with "Per l'assemblaggio" (the ingredient array is still the original flat one, and the first ingredient belonged to the last component) while Preparation correctly started from the ragù via `sectionOrder`. Fixed with `orderedSectionNamesFromSteps()`, which makes both columns follow the step order, plus 5 new tests. Two harness defects fixed: Jest was picking up the Playwright specs in `e2e/` (added `testPathIgnorePatterns` in `jest.config.js`), and a guided-test script that imports `lib/utils` needs `.env.local` exported by hand.
- **2026-08-24 — Meal ordering + spuntino/merenda**: 6 phases (seed → read-time self-correction → canonical write via `addMealType` → setup with the pranzo toggle → removing merenda without orphan slots → desktop/mobile screenshots with 5 meals), all green, assertions on real Firestore (not just page appearance). Harness bug discovered and fixed during the guided test: a Playwright assertion based on text already present in the setup form gave a false positive before the Firestore write had completed — fixed by waiting for a marker visible only in the calendar step. No application bugs found.
