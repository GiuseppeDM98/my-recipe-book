# 14 — AI routes: who may call them, input limits, token verification without the service account

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 01, 02, 03, 04, 13 · **Size**: M · **Model**: Opus 5.5 · medium

Line numbers: commit de6e64a, 2026-12-10, unless marked «after 01-04».

Starting point: 01-04 have landed. The three recipe routes answer NDJSON through `aiStreamResponse` (02); `chat-recipe` builds its messages with `buildChatMessages(history, current)` and keeps `MAX_HISTORY_ENTRIES = 20` (`src/lib/utils/chat-delivery.ts`, 02); every route exports `maxDuration = 300`, classifies failures with `classifyAiError`/`aiErrorResponse` (`src/lib/api/ai-errors.ts`, 03) and no longer returns `details` (03, AC10); the client reads any non-ok AI response with `readAiHttpError` (`src/lib/utils/read-ai-stream.ts`, 03); «Stima valori nutrizionali» and «Organizza in sezioni» already toast the server's message (03, AC11-AC12); the suite has a fake Anthropic on `ANTHROPIC_BASE_URL` (03); the chat sends `existingRecipes: CookbookSummaryEntry[]` every turn and the route clips it with `sanitizeCookbookSummary` (04). Every route's first line is 03's `const deadline = startAiDeadline('<route>')`. 04 made `RecipeTextInput` controlled (`{ value; onChange(text); onTextSubmit(): void; isLoading; disabled? }`, the text lives in the store as `textDraft`) and took the chat draft out of `RecipeChatInput`: it lives in the store (`state.chat.draftText`), and «Invia»/Enter go through `actions.sendChat` → the pure `beginChatTurn(state.chat, turnId)` (`src/lib/utils/ai-assistant-state.ts`). The access door and the body read sit after the deadline and BEFORE any stream is opened.

## 1. The problem today

| id | where | what the code does today (proof) | severity |
|---|---|---|---|
| G1-known-items-3 | `src/lib/api/require-user.ts` `requireAuthenticatedUser` :25-56 | Any valid ID token of the project passes: `const decodedToken = await verifyFirebaseIdToken(token); return { uid: decodedToken.uid, response: null };` (:41-42). The demo account is blocked only in the UI: `assistente-ai/page.tsx:81`, `:235`, `:294` compare `user.email === 'test@test.com'`; `login/page.tsx:58-60` prints `test@test.com` / `admin1` (only with `NEXT_PUBLIC_SHOW_TEST_CREDENTIALS=true`, but the pair is in the public source, D9). With that account, a direct `POST /api/chat-recipe` with its token reaches Anthropic. | high |
| G1-security-api-2 | `src/lib/utils/config.ts:11`; `require-user.ts:40-42`; `register/page.tsx:22` | `NEXT_PUBLIC_REGISTRATIONS_ENABLED=false` hides the form and the Google button only (`register/page.tsx:22,:66`, `login/page.tsx:40,:49`). `accounts:signUp` with the public API key still creates a user (D11: the owner closed registrations only through that variable), and the new token passes every AI route. `SETUP.md:882-883` and `:1133` say the flag «disables new registrations»; `README.md:447` gives it scope «Client+Server». | high |
| G1-security-api-3 | all six routes: chat :297-338, format :163-203, estimate :151-190, reorganize :172-225, suggest :130-144 | No ceiling on input size: `message` (chat :309) and each history turn are unbounded, `safeHistory` is `conversationHistory.slice(-MAX_HISTORY_TURNS)` (:335-338), format checks only `text.trim().length < 20` (:167), `ingredients`/`steps`/`userCategories` are arrays of any length. `README.md:740` («rate-limited server-side») and `:1578` describe a rate limiter that does not exist. Frequency: closed by D48 (no daily cap). | high |
| G1-security-api-4 | `chat-recipe/route.ts` POST :326-338, :378-381 | `safeHistory` is a type annotation, not a check: `{ role: 'system', … }` reaches the SDK, Anthropic answers 400, the catch (:418-427) answers 500; `content` can be an array of image blocks that bypass `buildImageBlocks` (:163-204, `MAX_IMAGES_PER_MESSAGE = 3`, `image-resize.ts:17`). | low |
| G1-security-api-5 | `extract-recipes/route.ts` POST :188-225 (and every route's first read) | `await request.formData()` (:188) buffers the whole body before `file.size > maxSize` (:219-220); `request.json()` likewise in chat :297, estimate :151, format :163, reorganize :172, suggest :130. Vercel stops bodies over 4.5 MB; the Docker image (`Dockerfile:43`, `node server.js`, no proxy) does not: a 2 GB multipart exhausts the process. | medium |
| G1-security-api-8 | `suggest-category/route.ts` :130-144, `createCategorizationPrompt` :36-48; `estimate-calories/route.ts` :151-159, :41-48; `src/lib/utils/validation.ts:1-9` | Presence checks, not type checks: `{ recipeTitle: 'x', ingredients: 'pomodoro' }` passes `!ingredients` (:133) and throws at `ingredients.join` (:48) → 500; `ingredients: [null]` throws at `ingredient.quantity` (estimate :47) → 500; a non-JSON body throws in `request.json()` → 500 on the five JSON routes. `RecipeSchema` (`validation.ts:3`) is imported by nothing. | low |
| G1-security-api-9 | catches: chat :424, extract :297, format :237, suggest :203, estimate :223, reorganize :276 | `details: error.message` returns Anthropic's error body to the caller. **Closed by 03** (AC10); this spec locks it with the guard test (§ 6). | low |
| G1-security-api-10 | `next.config.js:1-21` | No `headers()`, no `src/middleware.ts`/`src/proxy.ts`; `vercel.json:1-7` has build commands only. No response carries `frame-ancestors`/`X-Frame-Options`, `nosniff` or `Referrer-Policy`: the signed-in app can be framed (clickjacking needs several guided clicks, then `ConfirmDialog`). `SETUP.md:1316-1346` recommends these headers (plus the deprecated `X-XSS-Protection`) and they were never applied. | low |
| G1-known-items-17 | `.dockerignore:1-24` | Excludes `docs` (:21, does not exist) instead of `doc`; does not exclude `e2e/` (with `e2e/scratch/mirror/`, the personal dump, during a guided test), `.next-e2e`, `.claude`, `test-results`, `.swc`, `tsconfig.tsbuildinfo`, `firestore-debug.log`, `SESSION_NOTES.md`. `Dockerfile:24` `COPY . .` puts them in the builder layer and the local build cache (not in the final image, `Dockerfile:36-38`). | low |
| G1-ai-extract-format-17 | `format-recipe/route.ts` POST :163-172; `recipe-text-input.tsx:20`, :53-63 | No maximum on free text: the server checks only the minimum (20, :167), the textarea has no limit and its minimum is 50 (:20). A pasted cookbook goes whole to Anthropic; an over-context text ends in the catch as a generic 500. (The truncated-output half is 01's.) | low |
| G2-g2-setup-guide-deploy-3 | `require-user.ts` :40-55; `src/lib/firebase/admin.ts:109-111` | One `try` covers `verifyFirebaseIdToken`, which calls `getFirebaseAdminApp()` (:110); missing or malformed credentials throw at `admin.ts:46`, `:63`, `:26` or in `cert()` (:102) and come back as 401 «Token di autenticazione non valido» (:51-52). A deploy error reads as a user error (`README.md:1925-1941` documents the symptom). | low |
| G2-g2-setup-guide-deploy-6 | `admin.ts` `getFirebaseAdminCredential` :39-73, `getFirebaseAdminApp` :82-107 | The only server use of firebase-admin is `verifyIdToken` without `checkRevoked` (:111, called only from `require-user.ts:41`). firebase-admin 14.5.1 needs only a project id for it (`node_modules/firebase-admin/lib/auth/base-auth.js:116-125`, `token-verifier.js:154-159`; the emulator branch already does it, `admin.ts:92-97`), yet production requires `cert()` with a private key (:100-104) that bypasses every Firestore rule. | low |

Verified now: the guard test of § 6 run against today's tree reports, for all six routes, «no requireAiUser · direct request.json(/formData( · details:», and the literal `test@test.com` in `login/page.tsx` and `assistente-ai/page.tsx` (run in the planning session of 2026-12-10).

---

## 2. Goal and acceptance criteria

The AI routes answer only signed-in, listed, non-demo accounts; they read a bounded, typed body before any cost; the server verifies tokens without a service-account key; the app cannot be framed; the Docker context carries no personal or build leftovers.

- **AC1** Every `src/app/api/**/route.ts` calls `startAiDeadline(` (03), then `requireAiUser(`, then `readJsonBody(`/`readFormDataBody(`, never `request.json(`/`formData(`/`text(`/`arrayBuffer(`/`blob(`, never `details:`. Proof: Jest `src/app/api/ai-routes-guard.test.ts`.
- **AC2** No bearer → 401 «Autenticazione richiesta»; a token that does not verify (expired, foreign project, bad signature, Google's keys not downloadable) → 401 «Token di autenticazione non valido», with firebase-admin's `code` and `message` in the server log and never the token; the Admin app cannot start → 500 with `AI_CONFIG_ERROR`, never 401, cause only in the log. Proof: Jest `require-user.test.ts`; E2E `ai-routes.spec.ts` (401 pairs, kept).
- **AC3** The demo account (`TEST_ACCOUNT_EMAIL`) gets 403 «L'assistente AI non è disponibile sull'account di prova.» on every route, even with its uid listed. Proof: Jest `require-user.test.ts`; E2E «should refuse the demo account even when its uid is listed».
- **AC4** With `AI_ALLOWED_UIDS` set, a listed uid passes and an unlisted one gets 403 «Questo account non è abilitato all'assistente AI.», same body. Proof: E2E pair on `/api/suggest-category` (listed → 200 through 03's fake, unlisted → 403); Jest `ai-access.test.ts`.
- **AC5** `AI_ALLOWED_UIDS` unset, empty or only separators → every verified account passes (D47), one `console.warn` per server instance. `*` → everyone. Proof: Jest `ai-access.test.ts`, `require-user.test.ts`; guided phase A.
- **AC6** The server verifies ID tokens with the project id only: `admin.ts` reads `NEXT_PUBLIC_FIREBASE_PROJECT_ID` and no `FIREBASE_ADMIN_*`, never calls `cert(`. Proof: Jest `admin.test.ts` (static + real firebase-admin rejecting a malformed token with no credential); E2E suite green with `FIREBASE_ADMIN_PROJECT_ID` removed from `e2e/run.mjs`; rollout step 2 (owner, production).
- **AC7** A body over its ceiling → 413 with `AI_TOO_LARGE_ERROR` before parsing. Up to `AI_BODY_DRAIN_MAX_BYTES` (8 MiB) past the ceiling the rest is read and discarded (nothing kept) so the client finishes writing and reads the 413; beyond that margin a declared `Content-Length` is refused unread and a chunked body is cancelled. Proof: Jest `request-body.test.ts`; E2E «should answer 413 to a body over the ceiling before parsing it».
- **AC8** A malformed body → 400 with an Italian `error`: not JSON, wrong types (suggest `ingredients: 'pomodoro'`, estimate `ingredients: [null]`), chat history with `role: 'system'` or array `content`. Never a 500. Proof: Jest `ai-input-schemas.test.ts`; E2E «should answer 400 to malformed bodies».
- **AC9** «Testo libero»: trimmed text 50…30,000 characters on both sides; 30,001 → 400 «Testo troppo lungo: al massimo 30.000 caratteri. Incolla una ricetta alla volta.»; the textarea shows `N / 30.000` and disables «Formatta con AI» over the limit. Proof: Jest schemas + `recipe-text-input.test.tsx`; E2E 30,001 → 400; tour item 1.
- **AC10** Chat: `message` ≤ 30,000 (`beginChatTurn` refuses a longer draft, so neither «Invia» nor Enter sends it; the field shows a hint); history ≤ 200 entries, user turn ≤ 40,000, assistant turn ≤ `CHAT_MAX_TOKENS × 4`; a long conversation is windowed by `buildChatMessages`, never refused for count ≤ 200; `existingRecipes` typed; `images` still validated by `buildImageBlocks`. A conversation at the 200-entry cap with realistic turns, three photos and the full cookbook stays under the 4.5 MiB ceiling (measured: 100 exchanges with 10.4 KB assistant turns + 3 MiB of photos + 200 cookbook entries ≈ 4.37 MB of 4,718,592 bytes). Proof: Jest schemas; Jest `ai-assistant-state.test.ts` and `recipe-chat-input.test.tsx` (04's files); Jest chat route test (02's) «60-entry history accepted».
- **AC11** Data the client sends from stored documents never earns a 400 for its size: family member labels, notes, member count, category names and category count over their bounds are clipped; the family profile is not validated at all when `useFamilyContext !== true` (the route does not read it then). The owner's mirrored account produces 200 on chat, format, suggest and estimate. Proof: Jest `ai-input-schemas.test.ts` (test 11, test 6); guided phase A.
- **AC12** `test@test.com` appears in the non-test `.ts`/`.tsx` files of `src/` only in `src/lib/utils/constants.ts`; tests import `TEST_ACCOUNT_EMAIL`. Proof: guard test.
- **AC13** Every page and API response carries `Content-Security-Policy: frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`; `/api/*` also `Cache-Control: no-store`. Proof: Jest `src/app/deploy-config.test.ts`; E2E «should send the security headers».
- **AC14** `.dockerignore` excludes `doc`, `e2e`, `.next-e2e`, `.claude`, `test-results`, `SESSION_NOTES.md`, `.swc`, `*.tsbuildinfo`, `firestore-debug.log`, and no longer lists `docs`. Proof: Jest `deploy-config.test.ts`; `npx next build --webpack` green.
- **AC15** No tracked document says the server needs a service account, that the registration flag works server-side, or that the AI is rate-limited; the Firebase key survives only as the owner's computer-only key of the mirror tool (D64). Proof: `grep -n -i "FIREBASE_ADMIN_\|Firebase Admin credentials\|service account\|rate-limited\|Rate Limiting" README.md SETUP.md AGENTS.md compose.yaml` → no hit; in `CLAUDE.md` the same grep hits only the Environment Variables row `FIREBASE_ADMIN_*` whose scope is «Owner's computer only»; in `.env.example`, `grep -n "FIREBASE_ADMIN_"` hits only commented lines of the block headed «Guided testing only». The mirror's key is described in that block, in that CLAUDE.md row, in WORKFLOW.md § 3 «Mirroring the real account» and in `doc/guide/guided-testing.md`.

---

## 3. Decisions

Owner (2026-12-10, the series index § 4):
- **D12** — «Solo gli account che elenco io»: allowlist of uids in a server-side env var, `AI_ALLOWED_UIDS`.
- **D47** — list empty or unset: «Accesa per tutti» (fail-open); protection starts when the owner sets the list. Overturns the planning session's earlier fail-closed default (same day).
- **D48** — no daily cap per account; monthly spend limit in the Anthropic console is an owner's step. Closes the quota question: no `ai_usage` collection, no Firestore on the server.
- **D49** — «Sì, toglila»: the server verifies the ID token without a service account; the owner revokes the key in Google Cloud after the release. Overturns the planner's adopted choice «service account tenuto» (same day).
- **D64** (2026-12-10, makes D49 precise) — the key used on Vercel is revoked; the owner keeps a separate key only on their own computer, in `.env.local`, for the mirror tool (`e2e/mirror-dump.mjs` and `e2e/mirror-load.mjs` stay as they are). Rollout steps 4-7 create that key, take the `FIREBASE_ADMIN_*` variables off Vercel, revoke the old key and check that the AI still answers.
- **D13** — test@test.com in production: «Non lo so» → the server blocks it anyway; the check is an owner's step.
- **D11** — registrations closed only through `NEXT_PUBLIC_REGISTRATIONS_ENABLED=false`: the server-side gap is real.
- **D9** — public repo, complete specs: this spec is tracked with its details.

Adopted by the planner, reversible (the series index § 4): free text sent to the AI capped at 30,000 characters.

Adopted here, reversible:
1. **Allowlist on uids, not emails** — sign-up does not verify the address (`auth-context.tsx:131-133`); a uid only comes from a token Firebase signed.
2. **Demo account checked before the list** — listing its uid by mistake does not open the AI to it.
3. **List syntax**: separators are commas, spaces and new lines; `*` = everyone; a value with no uid counts as unset (D47 reads «vuoto»).
4. **No emulator special case** — with D47 the open default already keeps the suite and the guided tests working; `isEmulatorEnv` disappears (`admin.ts:78-80`). Reason: one rule everywhere.
5. **Project id from `NEXT_PUBLIC_FIREBASE_PROJECT_ID` only**, read literally so Next inlines it at build (a Docker image run without runtime env still has it); `FIREBASE_ADMIN_PROJECT_ID` leaves the app code (the mirror tool keeps reading it from `.env.local`).
6. **Composition of helpers** (`requireAiUser` + `readJsonBody`/`readFormDataBody`), no `defineAiRoute` wrapper: compatible with 02's `aiStreamResponse`.
7. **Byte ceilings**: 1 MiB for JSON routes; 4.5 MiB (Vercel's own) for chat and extract, so Docker behaves like Vercel. The 4.4 MiB per-file PDF check stays (400, its message). **Drain margin** `AI_BODY_DRAIN_MAX_BYTES = 8 MiB`: past the ceiling the reader keeps reading and discarding up to that margin before answering 413. Reason: a server that answers while the client is still writing can reset the connection, and the client then sees a network error instead of the message; draining makes the 413 readable for every oversized body the app can produce, while memory stays bounded by the ceiling. Beyond the margin (only a hand-made request) the stream is cancelled.
8. **Free-text minimum aligned on 50** (client today) for both sides; server was 20.
9. **Chat message ≤ 30,000** — a recipe pasted into the chat is the same act as «Testo libero».
10. **History**: ≤ 200 entries in the schema; the window stays 02's `buildChatMessages` (no client trimming: its `toolu_hist_<n>` ids use the position in the full history). User turn ≤ 40,000 (message + older clients' prefixes); assistant turn ≤ `CHAT_MAX_TOKENS × 4`. Weighed against the 4.5 MiB ceiling in the prototype: at the 200-entry cap, with 10.4 KB assistant turns (a two-recipe delivery), 3 MiB of photos and the full 200-entry cookbook, the body is ≈ 4.37 MB, so the entry cap binds before the byte ceiling; without photos the margin is over 3 MB. A body over the ceiling can only come from turns far larger than a delivery, and answers 413 with 03's `AI_TOO_LARGE_ERROR`.
11. **Stored data is clipped, never refused** (family profile: ≤ 30 members, label ≤ 100, notes ≤ 10,000; categories: ≤ 500 names of ≤ 200 chars): no form bounds these today (`grep -rn maxLength src` → no hit), and the client sends the profile on every chat and format request (`recipe-chat-input.tsx:278`, `assistente-ai/page.tsx:321`). The profile is validated only when `useFamilyContext === true`; otherwise it is replaced by `null` before validation, because the route ignores it (`buildFamilyContextPrompt` returns '' when the flag is off, `src/lib/utils/family-context.ts:56-57`). Values the user types in the request itself (titles ≤ 300, 200 ingredients/steps, free text, message) are refused with a message, since the user can act on it.
12. **No `maxLength` on the textareas** — a paste over the limit would be truncated silently; counter + disabled button instead.
13. **Minimal headers** in `next.config.js` (works on Vercel and Docker), no full CSP, no `X-XSS-Protection`; `Cache-Control: no-store` on `/api/*`.
14. **Guard as a Jest test** reading the route sources, not a written rule only.
15. **`RecipeSchema` and `validation.ts` deleted** (dead, `validation.ts:1-9`).
16. **`requireAuthenticatedUser` deleted** — no caller left; keeping an alias invites a route that skips the list.
17. **E2E identity for AI calls below the UI**: one fixed listed uid per run (`createAiTestUser`), shared by spec files that call AI routes directly. Reason: the runner must set `AI_ALLOWED_UIDS` to prove the list end to end, and a direct route call writes nothing (the server has no Firestore after D49), so sharing the identity shares no data.
18. **`servings` as a digit string is accepted** (`"4"` → 4), as today's `Number(servings)` (`estimate-calories/route.ts:163`) did; booleans, empty strings and `"4 persone"` are refused. The app's write paths store numbers (`recipe-form.tsx:578` `Number(e.target.value)`, parser `servings: number | undefined`), so the digit string can only come from an imported or hand-edited document.
19. **Every token-verification failure answers 401**: firebase-admin 14.5.1 reports an expired token, a foreign `aud`, a bad signature and a failed download of Google's keys all as `auth/argument-error` (`node_modules/firebase-admin/lib/auth/token-verifier.js:266-285` maps every `JwtError`, `KEY_FETCH_ERROR` included, to `INVALID_ARGUMENT`), so the code cannot tell a deploy error from a bad token. The log keeps firebase-admin's `code` and `message` (claim names and project ids, never the token): a wrong `NEXT_PUBLIC_FIREBASE_PROJECT_ID` reads as `incorrect "aud"` in every line, and rollout step 2 catches it at deploy time.
20. **The mirror tool's variables stay documented** (they hold the owner's computer-only key, D64): `.env.example` keeps a commented block «Guided testing only (mirror tool, never on Vercel or Docker)» naming `FIREBASE_ADMIN_CREDENTIALS_BASE64` or the three split variables; `doc/guide/guided-testing.md` explains them; the comment at `e2e/mirror-dump.mjs:37` points there instead of the AGENTS.md row this spec deletes (comment only, no behaviour change).
21. **`AI_ALLOWED_UIDS` on Production and Preview** in Vercel: by D47 an unset list is open, and a Preview deployment uses the same Firebase project and Anthropic key, so leaving it out would open the AI to any account on every preview URL.

Superseded from the planning session's first contract (explicit, § 11): `readAiErrorMessage` (03 delivered `readAiHttpError`), the `emulator` parameter of `isAiAccessAllowed` (D47), `existingRecipes` left out of the schema (04 made it live).

---

## 4. The solution

### 4.1 Schema and data
No Firestore change: no collection, field, rule or index. New configuration only: server-only env `AI_ALLOWED_UIDS`. Removed configuration: `FIREBASE_ADMIN_CREDENTIALS_BASE64`, `FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY` are no longer read by the app; they live only in the owner's `.env.local`, for the mirror tool (D64).

### 4.2 Pure modules (written and run)

Written and run in the planning session of 2026-12-10 (the runners are not in the repo; every module is below in full). A runner on the repo's TypeScript transpile, the repo's zod 4.6.7 and `next/server`, with 04's `cookbook-context.ts`: **26 checks passed** (allowlist, guard, body reader with drain margin, schemas with clipping and the family gate, the worst realistic chat body against the 4.5 MiB ceiling). `tsc` strict, against the modules of 01-04: **0 errors**. A probe on the repo's firebase-admin 14.5.1, every Firebase/Google env var cleared: no project id → throws; project id only → app created; malformed token → `auth/argument-error` in 2 ms; a forged RS256 token with a foreign `kid` → refused after fetching Google's public keys (82 ms), with no credential error; another project's token → refused on `aud`. The guard test of § 6 on today's tree: it fails on all six routes.

**`src/lib/utils/constants.ts`** — additions (existing `APP_NAME`, `AI_MODEL` unchanged):
```ts
/**
 * The shared demo account (its credentials are printed on the login page when
 * NEXT_PUBLIC_SHOW_TEST_CREDENTIALS=true). The AI routes refuse it server-side; the
 * assistant page also disables its AI buttons, which is only a courtesy.
 */
export const TEST_ACCOUNT_EMAIL = 'test@test.com';

/** «Testo libero»: the textarea and the route share these bounds (trimmed length). */
export const FORMAT_TEXT_MIN_CHARS = 50;
export const FORMAT_TEXT_MAX_CHARS = 30_000;

/** One chat message: a recipe pasted into the chat is the same act as «Testo libero». */
export const CHAT_MESSAGE_MAX_CHARS = 30_000;

/**
 * Output ceiling of the chat route (`max_tokens`), moved here from the route literal so the
 * input schema can bound a replayed assistant turn by it (about 4 characters per token).
 */
export const CHAT_MAX_TOKENS = 32_000;
```
The chat route's `max_tokens: 32000` (02) becomes `max_tokens: CHAT_MAX_TOKENS`.

**`src/lib/api/ai-access.ts`** (new, pure, no `server-only`: Jest and the E2E spec import it):
```ts
import { TEST_ACCOUNT_EMAIL } from '@/lib/utils/constants';

/**
 * Who may call the AI routes. Pure on purpose (no `server-only`): the route guard, the
 * unit tests and the browser suite read the same rules and the same Italian messages.
 *
 * THE LIST: `AI_ALLOWED_UIDS` is a server-only environment variable holding Firebase uids
 * separated by commas, spaces or new lines. Uids, not emails: sign-up does not verify the
 * address, so an email proves nothing, while a uid can only come from a token Firebase
 * signed.
 *
 * EMPTY OR UNSET MEANS EVERYONE (the owner's choice, fail-open): the protection starts
 * when the owner writes the list. `*` says "everyone" explicitly. A value that holds no
 * uid at all (only commas or spaces) counts as unset.
 *
 * The demo account is refused before the list is read, so listing its uid by mistake
 * does not open the AI to it.
 */

export const AI_ALLOW_EVERYONE = '*';

export const AI_AUTH_REQUIRED_ERROR = 'Autenticazione richiesta';
export const AI_INVALID_TOKEN_ERROR = 'Token di autenticazione non valido';
export const AI_TEST_ACCOUNT_ERROR = "L'assistente AI non è disponibile sull'account di prova.";
export const AI_NOT_ALLOWED_ERROR = "Questo account non è abilitato all'assistente AI.";

export type AiAccessPolicy =
  | { kind: 'everyone'; reason: 'unset' | 'wildcard' }
  | { kind: 'listed'; uids: ReadonlySet<string> };

export function parseAiAccessPolicy(allowedUidsEnv: string | undefined): AiAccessPolicy {
  const entries = (allowedUidsEnv ?? '')
    .split(/[\s,]+/)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  if (entries.length === 0) return { kind: 'everyone', reason: 'unset' };
  if (entries.includes(AI_ALLOW_EVERYONE)) return { kind: 'everyone', reason: 'wildcard' };
  return { kind: 'listed', uids: new Set(entries) };
}

export function isAiAccessAllowed(uid: string, allowedUidsEnv: string | undefined): boolean {
  const policy = parseAiAccessPolicy(allowedUidsEnv);
  return policy.kind === 'everyone' || policy.uids.has(uid);
}

/** Firebase stores emails lower-cased; the comparison does not rely on it. */
export function isTestAccountEmail(email: string | null | undefined): boolean {
  return typeof email === 'string' && email.trim().toLowerCase() === TEST_ACCOUNT_EMAIL;
}
```

**`src/lib/api/request-body.ts`** (new):
```ts
import { NextRequest, NextResponse } from 'next/server';
import type * as z from 'zod';
import { AI_TOO_LARGE_ERROR } from '@/lib/utils/read-ai-stream';

/**
 * The only way an AI route reads its body: with a byte ceiling, then a schema.
 *
 * WHY A CEILING OF OUR OWN: `request.json()` and `request.formData()` buffer the whole body
 * before any check. Vercel stops a body over 4.5 MB on its own; a Docker install
 * (`node server.js`, no proxy) has no such limit, and one huge request can exhaust the
 * process memory.
 *
 * HOW: the stream is read and counted (a chunked request has no `Content-Length`, and a
 * declared one can lie). Past the ceiling nothing more is kept; the rest is drained up to
 * AI_BODY_DRAIN_MAX_BYTES so the client reads the 413, then the stream is cancelled. A
 * declared `Content-Length` beyond that margin is refused without reading.
 *
 * Answers: 413 over the ceiling; 400 for a body that is not JSON (or not multipart) and
 * for a schema violation, with the schema's Italian message.
 */

export const AI_INVALID_BODY_ERROR = 'Richiesta non valida.';

export type BodyResult<T> = { data: T; response: null } | { data: null; response: NextResponse };

function fail(status: 400 | 413, error: string): { data: null; response: NextResponse } {
  return { data: null, response: NextResponse.json({ error }, { status }) };
}

/**
 * Bytes read and thrown away past the ceiling before the 413 is sent. A client still
 * writing its body when the server answers can see a reset instead of the 413; draining a
 * moderately oversized body (a long chat with photos, a large PDF) lets it read the
 * message. Nothing drained is kept in memory. Past this margin the stream is cancelled.
 */
export const AI_BODY_DRAIN_MAX_BYTES = 8 * 1024 * 1024;

/** The body's bytes, or null when it exceeds `maxBytes`. */
async function readCappedBytes(request: Request, maxBytes: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const drainLimit = maxBytes + AI_BODY_DRAIN_MAX_BYTES;
  const declared = request.headers.get('content-length');
  if (declared !== null) {
    const length = Number(declared);
    if (Number.isFinite(length) && length > drainLimit) {
      // Refused unread: far too large to be drained.
      await request.body?.cancel().catch(() => undefined);
      return null;
    }
  }

  if (!request.body) return new Uint8Array(0);

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let overCeiling = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > drainLimit) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    if (total > maxBytes) {
      // Over the ceiling: keep reading to the end, keep nothing.
      overCeiling = true;
      chunks.length = 0;
      continue;
    }
    chunks.push(value);
  }
  if (overCeiling) return null;

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/**
 * Message of an issue the schema left without one of its own (a wrong type, a missing
 * field): names the field, never echoes the value.
 */
function genericIssueMessage(issue: { path?: PropertyKey[] }): string {
  const path = (issue.path ?? []).filter((key) => typeof key === 'string').join('.');
  return path ? `Richiesta non valida: campo «${path}».` : AI_INVALID_BODY_ERROR;
}

export async function readJsonBody<T>(
  request: NextRequest,
  schema: z.ZodType<T>,
  maxBytes: number
): Promise<BodyResult<T>> {
  const bytes = await readCappedBytes(request, maxBytes);
  if (!bytes) return fail(413, AI_TOO_LARGE_ERROR);

  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return fail(400, AI_INVALID_BODY_ERROR);
  }

  const parsed = schema.safeParse(raw, { error: genericIssueMessage });
  if (!parsed.success) {
    return fail(400, parsed.error.issues[0]?.message ?? AI_INVALID_BODY_ERROR);
  }
  return { data: parsed.data, response: null };
}

export async function readFormDataBody(request: NextRequest, maxBytes: number): Promise<BodyResult<FormData>> {
  const bytes = await readCappedBytes(request, maxBytes);
  if (!bytes) return fail(413, AI_TOO_LARGE_ERROR);

  try {
    const data = await new Response(bytes, {
      headers: { 'content-type': request.headers.get('content-type') ?? '' },
    }).formData();
    return { data, response: null };
  } catch {
    return fail(400, AI_INVALID_BODY_ERROR);
  }
}
```
Measured: the per-parse error map receives `issue.path`; `{ useWebSearch: 'true' }` on the chat schema gives «Richiesta non valida: campo «useWebSearch».»; schema-level messages take precedence over it.

**`src/lib/api/ai-input-schemas.ts`** (new; input only) — the whole file. Decisions 11 (stored data clipped, the family gate) and 18 (`servings` as a digit string) are the `clippedText`/`clippedList`/`gateFamilyProfile` helpers and the `servings` preprocess:
```ts
import * as z from 'zod';
import {
  CHAT_MAX_TOKENS,
  CHAT_MESSAGE_MAX_CHARS,
  FORMAT_TEXT_MAX_CHARS,
  FORMAT_TEXT_MIN_CHARS,
} from '@/lib/utils/constants';
import { COOKBOOK_CONTEXT_MAX_RECIPES } from '@/lib/utils/cookbook-context';

/**
 * Request bodies of the AI routes: INPUT ONLY.
 *
 * These schemas use `max`, `min` and friends freely. Never pass one of them (or a JSON
 * schema generated from them) to `output_config.format`: structured outputs reject those
 * keywords with a 400 (AGENTS.md, "json_schema with length constraints").
 *
 * Every bound below exists to stop a hand-made request from costing more than the real
 * app ever sends, or from crashing a route with a TypeError. The real client stays far
 * inside them. Where it sends data the user typed long ago (family profile, category
 * names) the text is clipped to the bound, never refused, so an old document never earns a
 * 400; the cookbook summary is already clipped by the client (cookbook-context.ts).
 *
 * `images` (chat) is not typed here: `buildImageBlocks` in the chat route keeps validating
 * it, with its own Italian messages and the base64 budget.
 */

/** Byte ceilings of the request bodies (see request-body.ts). */
export const AI_JSON_BODY_MAX_BYTES = 1024 * 1024;
/** Chat (photos) and PDF upload: the same ceiling Vercel applies, so Docker behaves alike. */
export const AI_UPLOAD_BODY_MAX_BYTES = Math.floor(4.5 * 1024 * 1024);

/**
 * Entries the client may send. It sends the whole conversation (the server keeps the last
 * MAX_HISTORY_ENTRIES, chat-delivery.ts), so this bounds a hand-made request, not the window.
 */
export const CHAT_HISTORY_MAX_ENTRIES = 200;
/** A history user turn: the message plus what older clients prefixed to it. */
export const CHAT_HISTORY_USER_TURN_MAX_CHARS = 40_000;
/** A history assistant turn: what the route can produce at most, about 4 characters per token. */
export const CHAT_HISTORY_ASSISTANT_TURN_MAX_CHARS = CHAT_MAX_TOKENS * 4;

export const AI_TITLE_MAX_CHARS = 300;
export const AI_ITEM_TEXT_MAX_CHARS = 2_000;
export const AI_STEP_TEXT_MAX_CHARS = 4_000;
export const AI_LIST_MAX_ITEMS = 200;
export const AI_ID_MAX_CHARS = 100;
export const USER_CATEGORIES_MAX = 500;
export const USER_CATEGORY_NAME_MAX_CHARS = 200;
export const FAMILY_MEMBERS_MAX = 30;
export const FAMILY_LABEL_MAX_CHARS = 100;
export const FAMILY_NOTES_MAX_CHARS = 10_000;

const it = (n: number) => n.toLocaleString('it-IT');

const MISSING_RECIPE_FIELDS = 'Parametri mancanti: recipeTitle e ingredients sono richiesti';
const MISSING_REORGANIZE_FIELDS = 'Parametri mancanti: title, ingredients e steps sono richiesti';
const TEXT_TOO_SHORT = 'Il testo della ricetta è troppo corto o mancante';
const TEXT_TOO_LONG = `Testo troppo lungo: al massimo ${it(FORMAT_TEXT_MAX_CHARS)} caratteri. Incolla una ricetta alla volta.`;
const MESSAGE_TOO_LONG = `Messaggio troppo lungo: al massimo ${it(CHAT_MESSAGE_MAX_CHARS)} caratteri.`;
const HISTORY_TOO_LONG = 'La conversazione è troppo lunga: avviane una nuova.';
const TOO_MANY_ITEMS = `La ricetta ha troppi elementi: al massimo ${it(AI_LIST_MAX_ITEMS)} ingredienti e ${it(AI_LIST_MAX_ITEMS)} passaggi.`;
const TEXT_FIELD_TOO_LONG = 'Uno dei campi della ricetta è troppo lungo.';

const boundedText = (max: number) => z.string().max(max, { error: TEXT_FIELD_TOO_LONG });

/**
 * Text the client sends from a stored document (family profile, category names): no form
 * bounds it today, so it is clipped to the bound, never refused.
 */
const clippedText = (max: number) => z.string().transform((value) => value.slice(0, max));
const clippedList = <T extends z.ZodTypeAny>(item: T, max: number) =>
  z.array(item).transform((items) => items.slice(0, max));

/** Read by `resolveFamilyContextInput`, which normalizes the values; here only shape and size. */
export const FamilyProfileInput = z
  .object({
    members: clippedList(
      z.object({
        id: z.union([clippedText(AI_ID_MAX_CHARS), z.number()]),
        age: z.union([z.number(), clippedText(10)]),
        label: clippedText(FAMILY_LABEL_MAX_CHARS).nullable().optional(),
      }),
      FAMILY_MEMBERS_MAX
    ),
    notes: clippedText(FAMILY_NOTES_MAX_CHARS).nullable().optional(),
  })
  .nullable()
  .optional();

const FamilyContextFields = {
  useFamilyContext: z.boolean().optional(),
  familyProfile: FamilyProfileInput,
};

/**
 * The client sends the stored profile on every request, family context on or off. When it
 * is off the route never reads the profile, so it is dropped before validation: a profile
 * the schema would refuse cannot block a request that does not use it.
 */
function gateFamilyProfile<S extends z.ZodTypeAny>(schema: S) {
  return z.preprocess(
    (raw) =>
      typeof raw === 'object' && raw !== null && !Array.isArray(raw) && (raw as { useFamilyContext?: unknown }).useFamilyContext !== true
        ? { ...(raw as Record<string, unknown>), familyProfile: null }
        : raw,
    schema
  );
}

export const UserCategoriesInput = clippedList(
  z.object({ name: clippedText(USER_CATEGORY_NAME_MAX_CHARS) }),
  USER_CATEGORIES_MAX
);

export const FormatRecipeInput = gateFamilyProfile(
  z.object({
    text: z
      .string({ error: TEXT_TOO_SHORT })
      .trim()
      .min(FORMAT_TEXT_MIN_CHARS, { error: TEXT_TOO_SHORT })
      .max(FORMAT_TEXT_MAX_CHARS, { error: TEXT_TOO_LONG }),
    userCategories: UserCategoriesInput.optional(),
    ...FamilyContextFields,
  })
);

const ChatHistoryEntry = z.discriminatedUnion('role', [
  z.object({
    role: z.literal('user'),
    content: z.string().max(CHAT_HISTORY_USER_TURN_MAX_CHARS, { error: HISTORY_TOO_LONG }),
  }),
  z.object({
    role: z.literal('assistant'),
    content: z.string().max(CHAT_HISTORY_ASSISTANT_TURN_MAX_CHARS, { error: HISTORY_TOO_LONG }),
  }),
]);

/** Shape of the cookbook summary the chat client sends; the route still clips it to the context caps. */
const CookbookSummaryInput = z.object({
  title: z.string().max(AI_TITLE_MAX_CHARS),
  ingredients: z.array(z.string().max(AI_TITLE_MAX_CHARS)).max(AI_LIST_MAX_ITEMS),
  seasons: z.array(z.string().max(30)).max(10),
});

export const ChatRecipeInput = gateFamilyProfile(
  z.object({
    message: z.string().max(CHAT_MESSAGE_MAX_CHARS, { error: MESSAGE_TOO_LONG }).optional(),
    conversationHistory: z.array(ChatHistoryEntry).max(CHAT_HISTORY_MAX_ENTRIES, { error: HISTORY_TOO_LONG }).optional(),
    existingRecipes: z.array(CookbookSummaryInput).max(COOKBOOK_CONTEXT_MAX_RECIPES).optional(),
    images: z.unknown().optional(),
    useWebSearch: z.boolean().optional(),
    ...FamilyContextFields,
  })
);

const INVALID_SERVINGS = 'Numero di porzioni non valido: serve almeno 1 porzione';

export const EstimateCaloriesInput = z.object({
  recipeTitle: z
    .string({ error: MISSING_RECIPE_FIELDS })
    .trim()
    .min(1, { error: MISSING_RECIPE_FIELDS })
    .max(AI_TITLE_MAX_CHARS, { error: TEXT_FIELD_TOO_LONG }),
  ingredients: z
    .array(
      z.object({
        name: boundedText(AI_ITEM_TEXT_MAX_CHARS).nullable().optional(),
        quantity: boundedText(AI_ITEM_TEXT_MAX_CHARS).nullable().optional(),
      }),
      { error: MISSING_RECIPE_FIELDS }
    )
    .min(1, { error: MISSING_RECIPE_FIELDS })
    .max(AI_LIST_MAX_ITEMS, { error: TOO_MANY_ITEMS }),
  // A digit string ("4") is accepted as today's `Number(servings)` did; anything else
  // that is not a number is refused (no coercion of booleans or empty strings).
  servings: z.preprocess(
    (value) => (typeof value === 'string' && /^\s*\d+\s*$/.test(value) ? Number(value) : value),
    z
      .number({ error: INVALID_SERVINGS })
      .min(1, { error: INVALID_SERVINGS })
      .max(10_000, { error: 'Numero di porzioni non valido' })
  ),
});

export const ReorganizeRecipeInput = z.object({
  title: z
    .string({ error: MISSING_REORGANIZE_FIELDS })
    .trim()
    .min(1, { error: MISSING_REORGANIZE_FIELDS })
    .max(AI_TITLE_MAX_CHARS, { error: TEXT_FIELD_TOO_LONG }),
  ingredients: z
    .array(
      z.object({
        id: z.string().max(AI_ID_MAX_CHARS).nullable().optional(),
        name: boundedText(AI_ITEM_TEXT_MAX_CHARS).nullable().optional(),
        quantity: boundedText(AI_ITEM_TEXT_MAX_CHARS).nullable().optional(),
      }),
      { error: MISSING_REORGANIZE_FIELDS }
    )
    .min(1, { error: MISSING_REORGANIZE_FIELDS })
    .max(AI_LIST_MAX_ITEMS, { error: TOO_MANY_ITEMS }),
  steps: z
    .array(
      z.object({
        id: z.string().max(AI_ID_MAX_CHARS).nullable().optional(),
        description: boundedText(AI_STEP_TEXT_MAX_CHARS).nullable().optional(),
      }),
      { error: MISSING_REORGANIZE_FIELDS }
    )
    .min(1, { error: MISSING_REORGANIZE_FIELDS })
    .max(AI_LIST_MAX_ITEMS, { error: TOO_MANY_ITEMS }),
});

export const SuggestCategoryInput = z.object({
  recipeTitle: z
    .string({ error: MISSING_RECIPE_FIELDS })
    .trim()
    .min(1, { error: MISSING_RECIPE_FIELDS })
    .max(AI_TITLE_MAX_CHARS, { error: TEXT_FIELD_TOO_LONG }),
  ingredients: z
    .array(boundedText(AI_ITEM_TEXT_MAX_CHARS), { error: MISSING_RECIPE_FIELDS })
    .max(AI_LIST_MAX_ITEMS, { error: TOO_MANY_ITEMS }),
  userCategories: UserCategoriesInput.optional(),
});

export type ChatRecipeInputData = z.infer<typeof ChatRecipeInput>;
```
`FormatRecipeInput` and `ChatRecipeInput` are `ZodPipe`s (preprocess + object): `readJsonBody` takes them as `z.ZodType<T>` and `z.infer` gives the object's output (`tsc` strict: 0 errors). With the family context off, `input.familyProfile` is `null`; `resolveFamilyContextInput(input)` behaves as today (`useFamilyContext` false → no prompt block).
Messages reuse today's wording where a route had one («Parametri mancanti: recipeTitle e ingredients sono richiesti», «Il testo della ricetta è troppo corto o mancante», «Numero di porzioni non valido: serve almeno 1 porzione»); new ones: «Testo troppo lungo: al massimo 30.000 caratteri. Incolla una ricetta alla volta.», «Messaggio troppo lungo: al massimo 30.000 caratteri.», «La conversazione è troppo lunga: avviane una nuova.», «La ricetta ha troppi elementi: al massimo 200 ingredienti e 200 passaggi.», «Uno dei campi della ricetta è troppo lungo.». Ids without a value still parse in reorganize: the route's `hasUsableId` (:141-143) keeps filtering them, as today. Checked in the prototype: 04's `summarizeCookbook` output for 250 recipes × 30 ingredients × 5 seasons passes `ChatRecipeInput`.

### 4.3 Server modules

**`src/lib/firebase/admin.ts`** — rewritten (whole file; `getFirebaseAdminCredential`, `decodeBase64Credential`, `normalizePrivateKey`, both credential interfaces, `isEmulatorEnv` and `cert` import removed):
```ts
import 'server-only';

import { App, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { DecodedIdToken, getAuth } from 'firebase-admin/auth';

/**
 * Firebase Admin, for ONE job: verifying the ID token of a signed-in user on the AI routes.
 *
 * NO SERVICE ACCOUNT, ON PURPOSE (owner's decision, 2026-12-10): `verifyIdToken` without
 * `checkRevoked` checks the token's signature against Google's PUBLIC certificates
 * (downloaded without authentication) and its `aud`/`iss` against the project id. The
 * project id is all it needs. A service-account key would give the server full access to
 * every user's data, bypassing the Firestore rules, for a check that never uses it.
 *
 * On the emulators (`FIREBASE_AUTH_EMULATOR_HOST` set) the SDK verifies against the Auth
 * emulator by itself; nothing here changes.
 *
 * WHAT THIS RULES OUT: any server-side Firestore read or write, `checkRevoked: true`, and
 * any Auth admin call (`getUser`, custom claims). Each needs a credential again — a
 * decision for the owner, never a silent addition.
 *
 * `NEXT_PUBLIC_FIREBASE_PROJECT_ID` is read with the literal `process.env.X` form so Next
 * inlines it at build time: a Docker image started without runtime variables still has it.
 */

const FIREBASE_ADMIN_APP_NAME = 'my-recipe-book-admin';

let adminApp: App | null = null;

/**
 * @throws Error when the project id is missing (a deploy configuration error, which the
 *   route guard answers with a 500, never with a 401)
 */
export function getFirebaseAdminApp(): App {
  if (adminApp) {
    return adminApp;
  }

  if (getApps().some((app) => app.name === FIREBASE_ADMIN_APP_NAME)) {
    adminApp = getApp(FIREBASE_ADMIN_APP_NAME);
    return adminApp;
  }

  const projectId = (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? '').trim();
  if (!projectId) {
    throw new Error('NEXT_PUBLIC_FIREBASE_PROJECT_ID is not set: the server cannot verify ID tokens.');
  }

  adminApp = initializeApp({ projectId }, FIREBASE_ADMIN_APP_NAME);
  return adminApp;
}

export async function verifyFirebaseIdToken(idToken: string): Promise<DecodedIdToken> {
  return getAuth(getFirebaseAdminApp()).verifyIdToken(idToken);
}
```
Signatures unchanged: `getFirebaseAdminApp(): App`, `verifyFirebaseIdToken(idToken: string): Promise<DecodedIdToken>`.

**`src/lib/api/require-user.ts`** — rewritten; `requireAuthenticatedUser` deleted, `getBearerToken` kept:
```ts
import { NextRequest, NextResponse } from 'next/server';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { getFirebaseAdminApp, verifyFirebaseIdToken } from '@/lib/firebase/admin';
import {
  AI_AUTH_REQUIRED_ERROR, AI_INVALID_TOKEN_ERROR, AI_NOT_ALLOWED_ERROR, AI_TEST_ACCOUNT_ERROR,
  isAiAccessAllowed, isTestAccountEmail, parseAiAccessPolicy,
} from '@/lib/api/ai-access';
import { AI_CONFIG_ERROR } from '@/lib/api/ai-errors';

type AiUserResult = { uid: string; response: null } | { uid: null; response: NextResponse };

function getBearerToken(request: NextRequest): string | null { /* unchanged, :4-17 */ }

function deny(status: 401 | 403 | 500, error: string): AiUserResult {
  return { uid: null, response: NextResponse.json({ error }, { status }) };
}

let openAccessLogged = false;

/**
 * The one door in front of every AI route: called after startAiDeadline, before the
 * body is read and before any stream is opened.
 * 1. no `Authorization: Bearer` → 401;
 * 2. the Admin app cannot start (project id missing) → 500 with the configuration
 *    message; the cause goes only to the server log;
 * 3. the token does not verify → 401;
 * 4. the demo account → 403;
 * 5. a uid outside `AI_ALLOWED_UIDS` (when the list is set) → 403.
 * A Jest test reads every route file and fails when one skips this or reads its body directly.
 */
export async function requireAiUser(request: NextRequest): Promise<AiUserResult> {
  const token = getBearerToken(request);
  if (!token) return deny(401, AI_AUTH_REQUIRED_ERROR);

  try {
    getFirebaseAdminApp();
  } catch (error) {
    console.error('[ai-access] Firebase Admin cannot start', {
      message: error instanceof Error ? error.message : String(error),
    });
    return deny(500, AI_CONFIG_ERROR);
  }

  let decoded: DecodedIdToken;
  try {
    decoded = await verifyFirebaseIdToken(token);
  } catch (error) {
    // Always 401 to the caller: firebase-admin reports an expired token, a foreign project
    // (`aud`) and a failed download of Google's keys all as `auth/argument-error`, so only
    // the message tells them apart. It names claims and project ids, never the token: the
    // log keeps it, so a wrong NEXT_PUBLIC_FIREBASE_PROJECT_ID reads as `incorrect "aud"`.
    console.error('[ai-access] ID token rejected', {
      code: (error as { code?: unknown } | null)?.code ?? null,
      message: error instanceof Error ? error.message : String(error),
    });
    return deny(401, AI_INVALID_TOKEN_ERROR);
  }

  if (isTestAccountEmail(decoded.email)) return deny(403, AI_TEST_ACCOUNT_ERROR);

  const allowedUids = process.env.AI_ALLOWED_UIDS;
  if (!isAiAccessAllowed(decoded.uid, allowedUids)) return deny(403, AI_NOT_ALLOWED_ERROR);

  if (!openAccessLogged) {
    const policy = parseAiAccessPolicy(allowedUids);
    if (policy.kind === 'everyone' && policy.reason === 'unset') {
      openAccessLogged = true;
      console.warn('[ai-access] AI_ALLOWED_UIDS is not set: every signed-in account can use the AI routes.');
    }
  }

  return { uid: decoded.uid, response: null };
}
```
The access errors are `{ error }` only (no `code`): 03's `readAiHttpError` maps them to code `'http'` with the server's text.

### 4.4 Routes (the six `route.ts`, after 01-04)
Same shape everywhere: 03's deadline stays the first line (the platform counts the route's time from arrival); then `requireAiUser`; then 03's missing-key branch as 03 left it; then the body read; then everything else reads `input`, never `request`.
```ts
const deadline = startAiDeadline('<route>');   // 03, unchanged, first line
const access = await requireAiUser(request);
if (access.response) return access.response;
// 03's ANTHROPIC_API_KEY check, unchanged
const body = await readJsonBody(request, <Schema>, <ceiling>);
if (body.response) return body.response;
const input = body.data;
```
- **chat-recipe** — `ChatRecipeInput`, `AI_UPLOAD_BODY_MAX_BYTES`. `resolveFamilyContextInput(input)`; `buildImageBlocks(input.images)` (unchanged); `hasText` on `input.message ?? ''`; 04's cookbook block reads `sanitizeCookbookSummary(input.existingRecipes)`; `buildChatMessages(input.conversationHistory ?? [], userContent)`; `input.useWebSearch === true`; `max_tokens: CHAT_MAX_TOKENS`.
- **format-recipe** — `FormatRecipeInput`, `AI_JSON_BODY_MAX_BYTES`. The `text.trim().length < 20` check (:167) goes (the schema trims and bounds); `userCategories = input.userCategories ?? []`.
- **extract-recipes** — `readFormDataBody(request, AI_UPLOAD_BODY_MAX_BYTES)`; then today's checks (no file → 400, not `application/pdf` → 400, `file.size > 4.4 MiB` → 400, :193-225); `userCategories`: `JSON.parse` in a try, then `UserCategoriesInput.safeParse`; either failure → 400 «Richiesta non valida: campo «userCategories».» (today silently ignored, :200-207).
- **estimate-calories** — `EstimateCaloriesInput`, 1 MiB. The two checks :154-169 go. The prompt receives `input.ingredients.map((i) => ({ name: i.name ?? '', quantity: i.quantity ?? '' }))` and `input.servings`.
- **reorganize-recipe** — `ReorganizeRecipeInput`, 1 MiB. The check :175-187 goes; `hasUsableId` filtering and the «Ingredienti e passaggi devono avere un id» 400 stay.
- **suggest-category** — `SuggestCategoryInput`, 1 MiB. The check :133-138 goes; `createCategorizationPrompt(input.recipeTitle, input.ingredients, input.userCategories ?? [])`.
- Every import of `requireAuthenticatedUser` becomes `requireAiUser`.

### 4.5 Client
- **`src/components/recipe/recipe-text-input.tsx`** (04 made it controlled: `{ value: string; onChange(text: string): void; onTextSubmit(): void; isLoading: boolean; disabled?: boolean }`) — today's `MIN_CHARS` (:20) becomes `FORMAT_TEXT_MIN_CHARS`; `const charCount = value.trim().length; const isValid = charCount >= FORMAT_TEXT_MIN_CHARS && charCount <= FORMAT_TEXT_MAX_CHARS;`; the button is `disabled={!isValid || isLoading || disabled}` and its handler calls `onTextSubmit()` only when `isValid` (no Enter path: the textarea is not in a form, :51-88). Counter (today :68-74): empty → «Minimo 50 caratteri»; under min → `N/50 caratteri` (`text-primary`, as today); valid → `N / 30.000 caratteri`; over → «Testo troppo lungo: N / 30.000 caratteri» in `text-destructive`. Numbers formatted with `toLocaleString('it-IT')`. No `maxLength`. Docblock (today :16-17) names both bounds. Props unchanged from 04.
- **`src/lib/utils/ai-assistant-state.ts`** (04's pure module) — new export, and one line in `beginChatTurn` after 04's two guards, so «Invia» and Enter (both go through `actions.sendChat` → `beginChatTurn`) never send an over-long draft, and the draft stays in place:
```ts
import { CHAT_MESSAGE_MAX_CHARS } from '@/lib/utils/constants';

/** True when the chat draft is longer than one message may be (the route refuses it too). */
export function isChatDraftTooLong(draftText: string): boolean {
  return draftText.trim().length > CHAT_MESSAGE_MAX_CHARS;
}

// in beginChatTurn, after `if (state.pendingTurnId || (!text && state.draftAttachments.length === 0)) return null;`
  if (isChatDraftTooLong(text)) return null;
```
  Run in the planning session on 04's module with this change: 30,001 → null and the draft kept; 30,000 padded with spaces → a turn with 30,000 characters; 5 checks passed.
- **`src/components/recipe/recipe-chat-input.tsx`** (04: no conversation state of its own, the draft is `state.chat.draftText` from `useAiAssistant()`) — `const tooLong = isChatDraftTooLong(state.chat.draftText);`; «Invia» is also disabled when `tooLong`; under the textarea, only when `tooLong`, `<p className="text-xs text-destructive">Messaggio troppo lungo: al massimo 30.000 caratteri.</p>`. The send path is not touched here (the guard sits in `beginChatTurn`). History sent unchanged (whole conversation).
- **`src/app/(auth)/login/page.tsx:58`** and the page's `isTestAccount` in **`src/app/(dashboard)/assistente-ai/page.tsx`** (after 04 it feeds the test-account banner and `ctx.isTestAccount`, 04 § 4.6) — the literal becomes `TEST_ACCOUNT_EMAIL`. The guard test (29) finds any other copy in non-test `src/` files, `useAiAssistant.ts` included.
- Messages on 403/413/400: nothing new to wire. The recipe routes reach the page through `readAiStream` → `readAiHttpError` (02/03); estimate and reorganize toast `readAiHttpError(...).message` (03, AC11-AC12); suggest stays a silent `null` inside the enrichment (03 AC14, deliberate).

### 4.6 Other surfaces
- **`next.config.js`** — adds:
```js
const SECURITY_HEADERS = [
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
];
// inside nextConfig:
  async headers() {
    return [
      { source: '/:path*', headers: SECURITY_HEADERS },
      { source: '/api/:path*', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
    ];
  },
```
  with a comment: the anti-framing pair blocks other sites from embedding the app; it does not affect the Google sign-in popup (`auth-context.tsx:154`), which runs on `authDomain`.
- **`.dockerignore`** — `docs` → `doc`; add `e2e`, `.next-e2e`, `.claude`, `test-results`, `SESSION_NOTES.md`, `.swc`, `*.tsbuildinfo`, `firestore-debug.log`. `src/`, `firebase/`, `scripts/` stay in the context. `playwright.config.ts` imports only `@playwright/test` (:1), so `next build`'s type-check does not miss `e2e/`.
- **`.env.example`** — the «Firebase Admin Configuration» block (:12-22) replaced by two blocks. «AI access»: `# AI_ALLOWED_UIDS=uid1,uid2` with two comment lines (uids from Firebase console → Authentication → Users; empty = every signed-in account; `*` = everyone). «Guided testing only (mirror tool, never on Vercel or Docker)»: one comment line saying the app does not read these, `node e2e/mirror-dump.mjs` does, and they hold a key kept only on the owner's computer, then the four variables commented out (`# FIREBASE_ADMIN_CREDENTIALS_BASE64=…` or `# FIREBASE_ADMIN_PROJECT_ID=…`, `# FIREBASE_ADMIN_CLIENT_EMAIL=…`, `# FIREBASE_ADMIN_PRIVATE_KEY=…`). Registrations comment (:27-30) says the flag hides the UI only and points to the console setting.
- **`e2e/mirror-dump.mjs:37`** — comment only: «(see AGENTS.md "Firebase Admin base64")» → «(see doc/guide/guided-testing.md, "Production is read-only")»; the code is unchanged.
- **`compose.yaml:25-28`** — the four `FIREBASE_ADMIN_*` lines replaced by `AI_ALLOWED_UIDS: ${AI_ALLOWED_UIDS:-}`.
- **`src/lib/utils/validation.ts`** — deleted.
- **`e2e/support/demo-project.mjs`** — adds `export const E2E_AI_ALLOWED_UID = 'e2e-ai-allowed';` and `export const E2E_AI_TEST_ACCOUNT_UID = 'e2e-ai-test-account';` (03's `FAKE_ANTHROPIC_PORT` stays).
- **`e2e/run.mjs`** — `FIREBASE_ADMIN_PROJECT_ID` (:30) removed; adds `AI_ALLOWED_UIDS: [E2E_AI_ALLOWED_UID, E2E_AI_TEST_ACCOUNT_UID].join(',')`.
- **`e2e/support/backend.ts`** — `createTestUser(label: string, options: { uid?: string; email?: string } = {}): Promise<TestUser>` (default behaviour unchanged); new `createAiTestUser(): Promise<TestUser>`: the user with uid `E2E_AI_ALLOWED_UID`, email `ai-allowed@e2e.test`, created on first call, returned as is afterwards (`getAuth(app).getUser` first), profile document written with `merge: true`.

### 4.7 Indirect readers (same data read elsewhere)
- Route tests of 01, 02, 03 (`src/app/api/*/route.test.ts`) mock `@/lib/api/require-user` with `requireAuthenticatedUser`: the mock becomes `requireAiUser: jest.fn(async () => ({ uid: 'u1', response: null }))`; bodies that violate the new schemas are rewritten to fit them (a format text under 50 characters, an extract test over 4.5 MiB → now 413).
- 04's chat route test «should add no cookbook block when existingRecipes is empty or malformed»: the malformed case now answers 400 (typed field); the empty case is unchanged.
- 03's E2E tests in `e2e/ai-routes.spec.ts` that reach the fake take `createAiTestUser()` instead of `createTestUser('assistente')`.
- `e2e/mirror-dump.mjs:38-43` keeps reading `FIREBASE_ADMIN_*` from `.env.local`: behaviour unchanged; only its comment at :37 moves to the guide (§ 4.6), because the AGENTS.md row it names is deleted (§ 9). The key it reads becomes the owner's computer-only key at rollout step 4 (D64).
- `scripts/collaudo-finestre.mjs`: no AI call, unchanged.

---

## 5. Constraints and traps

- **`json_schema` with length constraints → 400** (AGENTS.md:103). Here this means the zod schemas never feed `output_config.format`; the file header says so.
- **AI route auth: refreshed token** (AGENTS.md:35, §7 :340). Here this means the client keeps `getFirebaseAuthHeader({ forceRefresh: true })`; the server still does not check revocation, so removing a uid from the list is the lever.
- **Vercel env changes need a redeploy.** Here this means setting or editing `AI_ALLOWED_UIDS` takes effect only on the next deployment (rollout steps 3 and 5).
- **`NEXT_PUBLIC_*` is inlined at build** (README.md:1270). Here this means `admin.ts` reads `process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID` literally, never through a destructured or passed-in env object.
- **Emulator verification** — with `FIREBASE_AUTH_EMULATOR_HOST` set, `verifyIdToken` skips the signature and calls the emulator's `getUser` (`base-auth.js:117-122`). Here this means the suite proves the access logic but not the production signature path; rollout step 2 does.
- **next/jest** loads `.env.test*`/`.env`, not `.env.local` (`next/dist/build/jest/jest.js:104-105`, dev=false), and maps `server-only` to an empty module (:187-188). Here this means each new route-side test starts with `/** @jest-environment node */`, sets/deletes `AI_ALLOWED_UIDS` and `NEXT_PUBLIC_FIREBASE_PROJECT_ID` itself in `beforeEach`, and restores them.
- **Request built on a `FormData` source + early cancel** — Node's undici throws «ReadableStream is already closed» asynchronously (measured in the prototype). Here this means a test of an over-ceiling multipart serializes first: `const res = new Response(fd); const ct = res.headers.get('content-type'); const buf = await res.arrayBuffer();` and posts `buf` with `ct`. A real request streams from the socket and is not affected.
- **The deadline counts from arrival** (03). Here this means `startAiDeadline` stays the first line of every route and the guard test checks it precedes `requireAiUser`.
- **Module-level state survives across tests in one Jest file.** Here this means `require-user.test.ts` calls `jest.resetModules()` in `beforeEach` and requires `@/lib/api/require-user` inside each test, so `openAccessLogged` is `false` at the start of test 23 whatever ran before.
- **An answer sent while the client still writes can reach it as a connection reset.** Here this means the reader drains an oversized body up to `AI_BODY_DRAIN_MAX_BYTES` before answering, and E2E test 38 stays inside that margin.
- **Next segment config is static** (03). Here this means `maxDuration = 300` stays a literal; the guard test does not touch it.
- **Never persist `undefined`** (CLAUDE.md). Here this means nothing: no write is added.
- **Personal data never leaves the scratch** (WORKFLOW § 3). Here this means the guided phase A prints only pass/fail counts on the mirrored account, never names, notes or uids; `.dockerignore` now keeps `e2e/scratch/mirror/` out of the Docker context.
- **A negative test alone never proves a guard** (WORKFLOW § 2). Here this means every 403 test has its positive twin with the same body (listed uid → 200).
- **Fake Anthropic only in `e2e/run.mjs`** (03). Here this means the guided test sets `ANTHROPIC_BASE_URL` on its own `next dev`, never in `.env.local`.
- **Touch-primary** (CLAUDE.md). Here this means the over-limit hint is text below the field, never a tooltip.
- **Destructive colour only as a signal** (DESIGN.md:113). Here this means `text-destructive` only for the over-limit state.

---

## 6. Tests

**Jest, pure** — `src/lib/api/ai-access.test.ts` (new)
1. «should let everyone in when the list is unset, empty or only separators» (`undefined`, `''`, `'  '`, `', ,\n'`). Mutation: unset → deny → red.
2. «should let everyone in with * even beside uids». Mutation: ignore `*` → red.
3. «should match listed uids exactly after splitting on commas, spaces and new lines» (`'uida'` and `'uid'` refused for `'uidA'`). Mutation: `toLowerCase()` or `startsWith` → red.
4. «should recognise the demo account whatever the case and spaces» (`' TEST@Test.com '` true; `'test@test.co'`, `null` false). Mutation: plain `===` → red.

**Jest, schemas** — `src/lib/api/ai-input-schemas.test.ts` (new)
5. «should bound free text to 50…30,000 trimmed characters» (49 → too short; missing and `42` → too short; `'  '+30,000+'  '` → ok, length 30,000; 30,001 → message contains «30.000 caratteri»). Mutation: drop `.trim()` → the padded case red; max 20,000 → red.
6. «should refuse wrong types on suggest and clip stored categories» (`ingredients: 'pomodoro'`, `[null]`, `userCategories: 'a'` refused; `[]` accepted; 300 full category objects → names only; 600 categories with a 250-character name → 500 kept, name clipped to 200). Mutations: `ingredients: z.unknown()` → red; `.max(USER_CATEGORIES_MAX)` instead of the clip → 400 → red.
7. «should refuse null ingredients and non-numeric servings on estimate» (`[null]`; servings `0` with today's message; `'abc'`, `'4 persone'`, `''`, `true`, `'0'` refused; `'4'` read as 4; 201 items refused). Mutations: drop the preprocess → `'4'` refused → red; `z.coerce.number()` → `true` passes → red.
8. «should accept reorganize items without id». Mutation: `id: z.string()` required → red.
9. «should refuse system roles and block content in the chat history» (+ 60 entries accepted, 201 refused with «La conversazione è troppo lunga…», assistant turn of `CHAT_MAX_TOKENS*4` ok and +1 refused, `useWebSearch: 'true'` refused, `images` with a GIF accepted by the schema). Mutation: `role: z.string()` → red; `.max(20)` on the history → the 60-entry case red.
10. «should accept the cookbook summary the chat client builds» (04's `summarizeCookbook` on 250 recipes). Mutation: `seasons` `.max(4)` → red.
11. «should clip stored family profiles and ignore them when the family context is off» (context on: string age, numeric id, `null` profile ok; `members: [null]` refused; 31 members with 150-character labels and 12,000-character notes → 30 members, labels 100, notes 10,000. Context off or absent: `members: [null]` and `members: 'x'` accepted, `familyProfile` parsed as `null`). Mutations: `age: z.number()` → red; `.max(FAMILY_NOTES_MAX_CHARS)` instead of the clip → 400 → red; drop `gateFamilyProfile` → the context-off case 400 → red.

**Jest, body reader** — `src/lib/api/request-body.test.ts` (new, node env, real `NextRequest`)
12. «should refuse a declared Content-Length beyond the drain margin without reading» (declared `1,000 + AI_BODY_DRAIN_MAX_BYTES + 1` for a 1,000 ceiling; source pull counter ≤ 1). Mutation: drop the header check → pull count red.
12b. «should drain a body over the ceiling within the margin and answer 413 without cancelling» (8,000 bytes declared and sent, 1,000 ceiling: 413, all 8,000 bytes pulled, `cancel` not called). Mutation: cancel at the ceiling (today's prototype before the margin) → `cancel` called and fewer bytes pulled → red.
13. «should cancel a chunked body beyond the drain margin» (no `content-length`; 64 KiB chunks; `cancel` called; bytes pulled ≤ ceiling + margin + 2 chunks). Mutation: read all then compare → red.
14. «should read a body exactly at the ceiling and strip unknown keys». Mutation: `>=` → red.
15. «should answer 400 to a non-JSON or empty body». Mutation: no try around `JSON.parse` → throws → red.
16. «should name the field, not the value, when the schema has no message» (`useWebSearch: 'true'` → «Richiesta non valida: campo «useWebSearch».»). Mutation: return `issue.message` default English → red.
17. «should parse multipart under the ceiling, 413 over, 400 when not multipart» (pre-serialized `FormData`, § 5). Mutation: `readFormDataBody` without ceiling → 413 case red.

**Jest, guard** — `src/lib/api/require-user.test.ts` (new, node env, `jest.mock('@/lib/firebase/admin')`)
18. «should answer 401 without a bearer». Mutation: accept `Basic` → red.
19. «should answer 500 with the configuration message when the Admin app cannot start» (`console.error` once, body exactly `{ error: AI_CONFIG_ERROR }`). Mutation: today's single try → 401 → red.
20. «should answer 401 when the token does not verify and log the cause without the token» (mock rejects with `code: 'auth/argument-error'`, message `Firebase ID token has incorrect "aud" (audience) claim.`; `console.error` receives `{ code, message }`; the bearer value appears in no log argument). Mutations: swap 401/403 → red; drop `message` from the log → red.
21. «should refuse the demo account even when its uid is listed». Mutations: a listed uid returns success before the demo check (`if (listed) return { uid, response: null }` above `isTestAccountEmail`) → 200 → red; drop the demo check → 200 → red.
22. «should serve a listed uid and refuse an unlisted one». Mutation: env name typo (`AI_ALLOWED_UID`) → unlisted passes → red.
23. «should serve everyone and warn once when the list is unset». The file runs `jest.resetModules()` in `beforeEach` and loads `requireAiUser` with `require('@/lib/api/require-user')` inside each test, so the module-level `openAccessLogged` starts `false` in every test. Mutation: no `openAccessLogged` → two warnings → red.

**Jest, Admin** — `src/lib/firebase/admin.test.ts` (new, node env, real firebase-admin; `deleteApp` + `jest.resetModules()` between tests)
24. «should throw when the project id is missing». Mutation: fall back to `''` → no throw → red.
25. «should verify with the project id alone and reject a malformed token» (`options.projectId` equals the env; `verifyFirebaseIdToken('not-a-token')` rejects with `auth/argument-error`, no network). Mutation: restore the credential requirement → throws at init → red.
26. «should name no service-account variable and never call cert» (reads `admin.ts` source: no `FIREBASE_ADMIN_`, no `cert(`). Mutation: re-add `cert(` → red.

**Jest, architecture** — `src/app/api/ai-routes-guard.test.ts` (new). The whole file:
```ts
/** @jest-environment node */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * Every API route is an AI route, and every AI route goes through the same door:
 * `requireAiUser` first, then the body read with a ceiling and a schema. A rule written
 * only in AGENTS.md is forgotten by the next route; this test is the rule.
 *
 * A future route that is not an AI route goes in NON_AI_ROUTES, with the reason.
 */
const SRC_DIR = path.join(process.cwd(), 'src');
const API_DIR = path.join(SRC_DIR, 'app', 'api');
const NON_AI_ROUTES: readonly string[] = [];

function filesUnder(dir: string, keep: (name: string) => boolean): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return filesUnder(full, keep);
    return keep(name) ? [full] : [];
  });
}

const routes = filesUnder(API_DIR, (name) => name === 'route.ts')
  .map((file) => ({ file, name: path.relative(API_DIR, path.dirname(file)).split(path.sep).join('/') }))
  .filter(({ name }) => !NON_AI_ROUTES.includes(name));

describe('AI routes guard', () => {
  it('should find the six AI routes', () => {
    expect(routes.map((route) => route.name).sort()).toEqual(
      expect.arrayContaining([
        'chat-recipe',
        'estimate-calories',
        'extract-recipes',
        'format-recipe',
        'reorganize-recipe',
        'suggest-category',
      ])
    );
  });

  it.each(routes.map((route) => [route.name, route.file]))(
    'should make %s pass the access door before reading the body',
    (_name, file) => {
      const source = readFileSync(file, 'utf8');
      const deadline = source.indexOf('startAiDeadline(');
      const door = source.indexOf('requireAiUser(');
      const reads = ['readJsonBody(', 'readFormDataBody(']
        .map((call) => source.indexOf(call))
        .filter((index) => index >= 0);

      // The platform counts the route's time from arrival: the deadline starts before the door.
      expect(deadline).toBeGreaterThanOrEqual(0);
      expect(deadline).toBeLessThan(door);
      expect(door).toBeGreaterThanOrEqual(0);
      expect(reads.length).toBeGreaterThan(0);
      expect(door).toBeLessThan(Math.min(...reads));
      expect(source).not.toMatch(/request\.(json|formData|text|arrayBuffer|blob)\(/);
      expect(source).not.toMatch(/\bdetails\s*:/);
    }
  );

  it('should name the demo account only in constants.ts', () => {
    const offenders = filesUnder(SRC_DIR, (name) => /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name))
      .filter((file) => !file.endsWith(path.join('lib', 'utils', 'constants.ts')))
      .filter((file) => readFileSync(file, 'utf8').includes('test@test.com'))
      .map((file) => path.relative(SRC_DIR, file));
    expect(offenders).toEqual([]);
  });
});
```
27. «should find the six AI routes». Mutation: wrong `API_DIR` → red.
28. «should make <route> pass the access door before reading the body» (×6; also `startAiDeadline(` before `requireAiUser(`). Mutations: remove `requireAiUser(` from one route; put `request.json(` back; read the body before the door; move the door above the deadline; add `details:` → each red.
29. «should name the demo account only in constants.ts». Mutation: put the literal back in `login/page.tsx` → red.

**Jest, deploy config** — `src/app/deploy-config.test.ts` (new, node env)
30. «should send the anti-framing, nosniff and referrer headers on every path and no-store on /api» (requires `next.config.js`, awaits `headers()`). Mutation: drop one header → red.
31. «should keep personal and build leftovers out of the Docker context» (reads `.dockerignore` lines: contains the nine entries, not `docs`). Mutation: remove `e2e` → red.

**Jest, components and the chat draft**
32. `src/components/recipe/recipe-text-input.test.tsx` (new, jsdom): «should disable formatting and say why over 30,000 characters» — rendered inside a test wrapper that holds `value` in `useState` and passes `onChange`; `fireEvent.change` with 30,001 characters → button disabled, text «Testo troppo lungo»; with 30,000 → enabled, click → `onTextSubmit` called once with no argument. Mutation: `isValid` without the max → red.
33. `src/lib/utils/ai-assistant-state.test.ts` (04's file): «should not begin a turn over 30,000 characters» (draft of 30,001 → `null`, draft unchanged; 30,000 padded with spaces → a turn whose `text` has 30,000 characters). Mutation: drop the `isChatDraftTooLong` line → a turn is returned → red.
33b. `src/components/recipe/recipe-chat-input.test.tsx` (04's file, store reset in `beforeEach` as 04 does): «should disable sending and show the hint over 30,000 characters» (`act(() => aiAssistantStore.actions.setChatDraftText('a'.repeat(30_001)))` → «Invia» disabled, «Messaggio troppo lungo» visible; 30,000 → enabled, no hint). Mutation: drop `tooLong` from the button's `disabled` → red.

**Jest, routes (02's chat test)**
34. «should accept a 60-entry history and window it» — 60 alternating entries → 200 stream, the mocked SDK receives ≤ 20 history messages + the current one. Mutation: `.max(20)` in the schema → 400 → red.

**E2E** — `e2e/ai-routes.spec.ts` (existing; `createAiTestUser()` for the listed identity, `createTestUser` for the others; messages imported from `../src/lib/api/ai-access` and `../src/lib/utils/constants`; nothing reaches Anthropic: 03's fake answers)
35. The existing 401/400 pairs (5 JSON routes, extract, the non-token) stay, now with the listed identity. Mutation: `requireAiUser` removed from one route → the anonymous request gets 400 or 200 instead of 401 → red.
36. «should refuse an account outside AI_ALLOWED_UIDS and serve a listed one with the same request» — body `{ recipeTitle: 'Torta ornitorinco', ingredients: ['farina'] }` on suggest: listed → 200; `createTestUser('fuori-elenco')` → 403, `error === AI_NOT_ALLOWED_ERROR`. Mutation: `isAiAccessAllowed` always true → red; runner without `AI_ALLOWED_UIDS` → red (the suite documents that the runner sets it).
37. «should refuse the demo account even when its uid is listed» — `createTestUser('demo', { uid: E2E_AI_TEST_ACCOUNT_UID, email: TEST_ACCOUNT_EMAIL })`, same body → 403, `AI_TEST_ACCOUNT_ERROR`. Mutation: drop the demo check → 200 → red.
38. «should answer 413 to a body over the ceiling before parsing it» — format-recipe, raw body of `AI_JSON_BODY_MAX_BYTES + 1` bytes of `x` (not JSON), sent whole with its `Content-Length`: within the drain margin, so the server reads it to the end and the client always reads the answer → 413 with `AI_TOO_LARGE_ERROR` (a parse first would give 400). Mutation: ceiling ignored → 400 → red.
39. «should answer 400 to malformed bodies, never 500, never with details» — suggest non-JSON; suggest `ingredients: 'pomodoro'`; estimate `ingredients: [null]`; chat history `role: 'system'`; format 30,001 characters (error contains «30.000»). Each: status 400, `typeof error === 'string'`, no `details` key. Mutation: a route back on `request.json()` → 500 → red.
40. «should send the security headers» — `GET /login`: `x-frame-options` `DENY`, CSP contains `frame-ancestors 'none'`, `x-content-type-options` `nosniff`, `referrer-policy`; the 401 of `POST /api/suggest-category` has `cache-control` containing `no-store`. Mutation: remove `headers()` → red.

The configuration 500 is unit-only: the suite cannot run a server without a project id and still sign in.

---

## 7. Guided verification

Setup (assistant, throwaway script in `e2e/scratch/`, deleted in G): emulators; mirror of the real account (`node e2e/mirror-dump.mjs`, then `mirror-load.mjs`) with the key `.env.local` holds today (before the release it is also Vercel's; rollout step 4 replaces it with a computer-only key, so the mirror keeps working after step 6 revokes the old one); 03's fake Anthropic started by the script; `next dev` with `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true`, `ANTHROPIC_BASE_URL` on the fake, emulator hosts set. Invented fixtures: `ornitorinco-ammesso@example.test` (recipe «Torta ornitorinco», 4 servings, 6 ingredients, flat), `fenicottero-escluso@example.test` (recipe «Zuppa fenicottero», 4 servings), `test@test.com` (emulator only, recipe «Pane demo»). Windows opened by the assistant with `node scripts/collaudo-finestre.mjs --email=… --password=… --url=…`; credentials stay in the script.

- **A — Invarianza** (no `AI_ALLOWED_UIDS`). Expected before running: the mirrored account, signed in through the real form, gets 200 on chat (family context on, a message with «fenicottero»), «Testo libero» (60-character text with family context), «Stima valori nutrizionali» on one of its recipes, and the suggest call of the preview; the script prints only «4/4 200». The same four calls repeated with the family context off print «4/4 200». The server log shows the `AI_ALLOWED_UIDS is not set` warning once. Proves AC5 and AC11 (the clipping of over-long stored values is proved by Jest test 11: the mirror has one family profile, the owner's).
- **B — Cambio di contesto**. Restart `next dev` with `AI_ALLOWED_UIDS=<uid of ornitorinco-ammesso>`. Expected: no warning; «ornitorinco-ammesso» estimates «Torta ornitorinco» → 200, Firestore `recipes/<id>.caloriesPerServing` written.
- **C — Comportamento nuovo**. Expected: «fenicottero-escluso» on «Zuppa fenicottero» → «Stima valori nutrizionali» answers 403, toast «Questo account non è abilitato all'assistente AI.», Firestore field still absent; the demo account → 403 with «…sull'account di prova.»; «Testo libero» with 30,001 characters → button disabled, counter red.
- **D — Sotto la UI**. Expected: direct calls with each token: unlisted → 403; listed with a 1 MiB + 1 body → 413; listed with `ingredients: 'pomodoro'` → 400 Italian; no body contains `details`; `GET /login` has the four headers.
- **E — Casi negativi**. Direct calls to `/api/estimate-calories`, one body, five identities. Expected: no bearer → 401 «Autenticazione richiesta»; a bearer that is not a token → 401 «Token di autenticazione non valido»; «fenicottero-escluso» → 403; the demo account with its uid added to `AI_ALLOWED_UIDS` for this phase → 403 with the demo message; «ornitorinco-ammesso» → 200 (the control, same body). After the four refusals the Admin read finds `caloriesPerServing` still absent on «Zuppa fenicottero» and «Pane demo», and no response body carries `details`.
- **F — Giro guidato** (owner, at the go; ≤ 5 items, one window at a time, 390 × 844 for the phone items):
  1. «Testo libero» as «ornitorinco-ammesso»: paste the prepared 30,500-character text (the script copies it to the clipboard) — the counter turns red with «Testo troppo lungo», the button greys out; bug: silent truncation or an enabled button.
  2. Recipe «Zuppa fenicottero» as «fenicottero-escluso», «Stima valori nutrizionali» — the toast says the account is not enabled; bug: «Ingredienti troppo vaghi» or a generic error.
  3. Chat as «ornitorinco-ammesso» with a 30,001-character message pasted — hint under the field, send disabled, Enter does nothing; bug: the message leaves.
  Not covered by the tour: the production signature path (rollout step 2), Docker.
- **G — Ripristino**. Stop `next dev`, the fake and the emulators by their roots; `node ~/.claude/processi-collaudo.mjs` → zero; delete `e2e/scratch/` scripts and `e2e/scratch/mirror/`; record the outcome in `doc/guide/guided-testing.md` and one line in CLAUDE.md «Guided tests closed» (the block's oldest line leaves it, § 9).

---

## 8. Rollout

No Firestore rules or indexes. One deploy; the code is safe before any env change (D47: unset list = open; the `FIREBASE_ADMIN_*` variables are simply ignored).

Owner steps, in order (one per line, expected outcome):
1. Before merge: nothing. The guided test (with the mirror, which still uses the local key) is done.
2. After the deploy, sign in on the production app and press «Stima valori nutrizionali» on a recipe without kcal → the kcal toast appears. Proves the project-id-only verification against Google's real keys.
3. Vercel → Project → Settings → Environment Variables → add `AI_ALLOWED_UIDS` (Production and Preview) = the family's uids, comma-separated (Firebase console → Authentication → Users → «User UID» column); then Deployments → Redeploy → each family member still uses the AI; Vercel logs no longer show `[ai-access] AI_ALLOWED_UIDS is not set`. If every member instead gets «Token di autenticazione non valido» and the log line reads `incorrect "aud"`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID` names another project: fix it and redeploy.
4. New key for your computer only (D64): Firebase console → Project settings → Service accounts → «Generate new private key» → a JSON file downloads; in `.env.local` replace the old key's values with the new one in the form the file already uses (`FIREBASE_ADMIN_CREDENTIALS_BASE64` = the file in base64, in PowerShell `[Convert]::ToBase64String([IO.File]::ReadAllBytes('<file>.json'))`; or `FIREBASE_ADMIN_PROJECT_ID`/`FIREBASE_ADMIN_CLIENT_EMAIL`/`FIREBASE_ADMIN_PRIVATE_KEY` from the file's `project_id`/`client_email`/`private_key`), then delete the downloaded JSON → Google Cloud console → IAM & Admin → Service accounts → `firebase-adminsdk-…` → Keys lists one more key than before, created today; the next guided test's `node e2e/mirror-dump.mjs` completes with the new key.
5. Vercel → Project → Settings → Environment Variables → delete `FIREBASE_ADMIN_CREDENTIALS_BASE64`, `FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY` from every environment where they exist → Deployments → Redeploy → the list shows no `FIREBASE_ADMIN_*` variable and the new deployment is «Ready».
6. Google Cloud console → IAM & Admin → Service accounts → `firebase-adminsdk-…` → Keys → delete every key created before today (Vercel's and the old `.env.local`'s) → the list shows only today's key.
7. Sign in on the production app and press «Stima valori nutrizionali» on a recipe without kcal other than step 2's → the kcal toast appears: the AI answers with no Firebase key on Vercel and the old key revoked.
8. Firebase console → Authentication → Users → search `test@test.com` → either absent, or present: disable it (⋮ → Disable account) unless you use it → tell the assistant «assente» or «disattivato».
9. Anthropic console → Billing → Limits → set a monthly spend limit (D48) → the limit is shown.
10. Recommended (D11's intent): Firebase console → Authentication → Settings → User actions → untick «Enable create (sign-up)» → a sign-up attempt from the app fails; new family accounts are then created from the console.
11. Docker installs: add `AI_ALLOWED_UIDS` to `.env.local` → `docker compose --env-file .env.local up --build` → the AI answers in the container. Compose no longer passes `FIREBASE_ADMIN_*` to the container, and `.dockerignore:12` keeps `.env.local` out of the build context, so the mirror key in the same file stays on the computer.

Closing measure: step 3's log check (no warning) and step 7 (AI works with no key on Vercel and the old key revoked).

---

## 9. Documentation

Net deltas per document (the session measures each file before and after).

- **CLAUDE.md** — outside the two capped blocks, net ≈ +290 (≤ 450):
  - Environment Variables: the four `FIREBASE_ADMIN_*` rows (285 characters) are replaced by two rows: «`AI_ALLOWED_UIDS` | Server only | uids allowed to use the AI routes (empty = every signed-in account)» and «`FIREBASE_ADMIN_*` | Owner's computer only | Firebase key of the mirror tool (`e2e/mirror-dump.mjs`); never on Vercel or Docker» (D64) (238). The three Notes bullets (211) become one: «The server verifies ID tokens with `NEXT_PUBLIC_FIREBASE_PROJECT_ID` alone: the app reads no Firebase key» (115).
  - New Critical Patterns group «AI route access», two bullets (437): «Every AI route: `startAiDeadline()` → `requireAiUser()` → `readJsonBody()`/`readFormDataBody()` with a schema of `lib/api/ai-input-schemas.ts` (input only); `ai-routes-guard.test.ts` enforces it» and «`AI_ALLOWED_UIDS` lists uids (empty = everyone, D47); the demo account always gets 403. The app holds no Firebase key: a server-side Firestore read or Auth admin call needs the owner's decision. Details: AGENTS.md §7». The detail (status codes, ceilings, drain margin, redeploy) lives in AGENTS.md §7.
  - «Recent Changes»: this spec's dated entry REPLACES the one in place (the block keeps one entry; the replaced one stays in `git log`). Entry (≈ 550): who may call the AI routes (`requireAiUser`, demo account refused, `AI_ALLOWED_UIDS`, empty = everyone); bounded typed bodies (413/400 in Italian, free text and chat message ≤ 30,000 with a counter); no Firebase key on the server, the Vercel key revoked, the mirror keeps a computer-only key (D64); anti-framing headers and a clean Docker context. Net = this entry's length minus the replaced entry's.
  - «Guided tests closed»: this spec's line («AI route access»: A-E outcome on the mirror, tour F outcome; ≈ 130) is added and the oldest line the block holds at that point is removed (the block keeps the latest 8; the full record stays in `doc/guide/guided-testing.md`). Net ≈ +40.
- **AGENTS.md** — net ≈ +700:
  - Quick Reference row «Firebase Admin env» (:36) rewritten (175 → 227): symptom «AI routes: 500 for everyone, or 401 for everyone with `incorrect "aud"` in the log»; fix «The server reads only `NEXT_PUBLIC_FIREBASE_PROJECT_ID`: 500 = missing, `aud` = another project; set it and redeploy».
  - Quick Reference row «Firebase Admin base64» (:37) removed (−191): its snake_case note moves to `doc/guide/guided-testing.md` «Production is read-only», the only place the mirror's key is used.
  - New row «New AI route» (+234), new row: no existing row covers it — symptom «The guard test fails»; fix «`startAiDeadline()` → `requireAiUser()` → `readJsonBody(request, <schema>, <ceiling>)` (or `readFormDataBody`), then read only `input`; schemas in `lib/api/ai-input-schemas.ts` are input-only».
  - §7 «AI Route Authentication» (:338-346), starting from the text spec 04 leaves: the code block and 04's burst bullet stay; the four bullets on Admin credentials (:343-346, 333 characters: «`NEXT_PUBLIC_FIREBASE_*` are enough for the client, NOT for server-side verification», «Locally: …», «On Vercel: …», «snake_case») are replaced by four (≈ 950): `requireAiUser()` order and answers (401 no bearer, 500 `AI_CONFIG_ERROR`, 401 unverified with the cause in the log and never the token, 403 demo account, 403 unlisted; list syntax, empty or unset = everyone, warned once, `*`); no Firebase key on the server (`verifyIdToken` without `checkRevoked` needs only the project id; a server-side Firestore read, `checkRevoked` or an Auth admin call needs a credential again, owner's decision; removing a uid is the revocation lever); body ceilings (1 MiB JSON, 4.5 MiB chat and extract, 413 drained up to 8 MiB past the ceiling, 400 with an Italian message, stored data clipped, never refused); `AI_ALLOWED_UIDS` changes on Vercel take effect only after a redeploy.
- **WORKFLOW.md § 3** — net ≈ +55:
  - :252-255 «The Admin SDK … no real service-account credentials required in that case» (267) → «The Admin SDK (`src/lib/firebase/admin.ts`) needs only the project id, here and in production; the emulator hosts `FIRESTORE_EMULATOR_HOST` / `FIREBASE_AUTH_EMULATOR_HOST` route verification to the Auth emulator by themselves» (232).
  - «Mirroring the real account», bullet :272-273 (D64): «loads `.env.local` by itself» → «loads `.env.local` by itself (the owner's computer-only Firebase key, `FIREBASE_ADMIN_*`, never on Vercel or Docker)» (+90).
- **doc/guide/guided-testing.md** — net ≈ +1,900: :16-17 rewritten (same sense as WORKFLOW); :85-88 «Production is read-only»: names the mirror's variables (`FIREBASE_ADMIN_CREDENTIALS_BASE64`, or `FIREBASE_ADMIN_PROJECT_ID`/`FIREBASE_ADMIN_CLIENT_EMAIL`/`FIREBASE_ADMIN_PRIVATE_KEY`), the snake_case keys of the service-account JSON (from AGENTS.md :37), and that this key lives only in the owner's `.env.local`, is the mirror's only use, never goes to Vercel or Docker, and is replaced by generating a new key and deleting the old one in Google Cloud (D64); E2E notes on `createAiTestUser` and the runner's `AI_ALLOWED_UIDS`; the record of this guided test.
- **README.md** — net ≈ −600: :259 setup comment («Edit .env.local with your Firebase config and Anthropic API key»); :456-457 Security Note (the server needs only `NEXT_PUBLIC_FIREBASE_PROJECT_ID` to verify tokens, no Admin credentials); :1201 Vercel step 3 (`NEXT_PUBLIC_FIREBASE_*`, `ANTHROPIC_API_KEY`, `AI_ALLOWED_UIDS`); env block :418-426 and table :443-447 (`FIREBASE_ADMIN_*` out, `AI_ALLOWED_UIDS` in, registrations flag scope «Client (UI only)»); :740 «rate-limited server-side» → «limited to the accounts in AI_ALLOWED_UIDS; request size capped»; :758 and :1578 rate-limiting lines rewritten; :1202-1208, :1272, :1296 Admin credentials removed; troubleshooting :1925-1941 replaced by «AI routes return 403» (list), «500 configuration» (project id missing) and «401 for everyone, `incorrect "aud"` in the log» (wrong project id).
- **SETUP.md** — net ≈ −150: the «Optional Toggle» table of the Vercel variables (:390-392) gains a row «`AI_ALLOWED_UIDS` | Firebase uids, comma-separated | Accounts allowed to use the AI assistant; empty = every signed-in account»; «Critical Notes» (:400) gains «No Firebase private key goes on Vercel: the server verifies sign-ins with `NEXT_PUBLIC_FIREBASE_PROJECT_ID` alone» (D64); Appendix A table (:1386) gains the `AI_ALLOWED_UIDS` row with where to find the uids (Firebase Console → Authentication → Users → User UID); :882-883 and :1130-1133 say the flag hides the UI and point to the console's sign-up switch; :1316-1346 «Security Headers» → «already sent by `next.config.js`», `X-XSS-Protection` gone.
- **.env.example**, **compose.yaml**: § 4.6.
- **DESIGN.md**: unchanged (existing tokens only).
- **Draft Release Temp.md** — net ≈ +450: Security — «Only the accounts the owner lists can use the AI assistant; the demo account never can», «AI requests have size limits: free text up to 30,000 characters, with a counter», «The server no longer holds a Firebase key with access to all data», «Other sites can no longer embed the app»; Documentation :243-244 (Admin credentials guidance) rewritten; Technical: Docker build context.
- **Code comments**: headers of `admin.ts`, `require-user.ts`, `ai-access.ts`, `request-body.ts`, `ai-input-schemas.ts` (§ 4); `recipe-text-input.tsx:7-18`; `assistente-ai/page.tsx:76-80` comment («Prevents API cost abuse…» → «the server refuses it too; this only disables the buttons»); `chat-recipe` route docblock: body read through the schema; `e2e/mirror-dump.mjs:37` points to the guided-testing guide (§ 4.6).

---

## 10. Out of scope

- Per-account daily cap (`ai_usage`, 429) → not built (D48); if ever wanted: next planning session, area `assistente-ai-ricetta` (it needs the credential D49 removed).
- Disabling sign-up and test@test.com in the Firebase console, the Anthropic spend limit, revoking the key → owner steps § 8.
- Firestore writes by stray accounts (rules accept any authenticated owner) → owner steps 8 and 10; rules themselves are 13's (already landed).
- Client-side limits in the family profile form (notes, labels) matching the schema bounds → **30** (family-profile).
- `e2e/mirror-dump.mjs` and `e2e/mirror-load.mjs` code → unchanged (D64; only the comment at :37 moves, § 4.6); its key becomes the owner's computer-only key through rollout step 4.
- Full CSP (`script-src`, Firebase/Google origins) → next planning session, area `redesign`.
- `checkRevoked` / disabled-user revocation → next planning session, area `assistente-ai-ricetta` (needs a credential).
- An AI route that reads the recipe from Firestore → next planning session, area `assistente-ai-ricetta` (D49: the client sends the recipe).
- Truncated output of format/extract → **01** (landed).
- `details` removal and the client error toasts → **03** (landed); locked here by the guard test.
- `src/app/page.tsx` and other dead code → elision pass after 34.

---

## 11. Contracts and files

Created (signatures in § 4):
- `requireAiUser(request: NextRequest): Promise<{ uid: string; response: null } | { uid: null; response: NextResponse }>` — `src/lib/api/require-user.ts`.
- `isAiAccessAllowed(uid: string, allowedUidsEnv: string | undefined): boolean`, `parseAiAccessPolicy(allowedUidsEnv: string | undefined): AiAccessPolicy`, `isTestAccountEmail(email: string | null | undefined): boolean`, `AI_ALLOW_EVERYONE`, `AI_AUTH_REQUIRED_ERROR`, `AI_INVALID_TOKEN_ERROR`, `AI_TEST_ACCOUNT_ERROR`, `AI_NOT_ALLOWED_ERROR` — `src/lib/api/ai-access.ts`. **Contract change**: the third parameter `emulator: boolean` of the planning session's first contract is dropped — D47 makes the open default apply everywhere.
- `readJsonBody<T>(request: NextRequest, schema: z.ZodType<T>, maxBytes: number): Promise<BodyResult<T>>`, `readFormDataBody(request: NextRequest, maxBytes: number): Promise<BodyResult<FormData>>`, `BodyResult<T>`, `AI_INVALID_BODY_ERROR`, `AI_BODY_DRAIN_MAX_BYTES` (new: the drain margin) — `src/lib/api/request-body.ts`.
- `ChatRecipeInput`, `FormatRecipeInput`, `EstimateCaloriesInput`, `ReorganizeRecipeInput`, `SuggestCategoryInput`, `UserCategoriesInput`, `FamilyProfileInput`, `ChatRecipeInputData`, `AI_JSON_BODY_MAX_BYTES`, `AI_UPLOAD_BODY_MAX_BYTES`, `CHAT_HISTORY_*`, item caps — `src/lib/api/ai-input-schemas.ts`. **Contract change**: `existingRecipes` is typed (04 made the field live; the planning session's first contract left it out).
- `TEST_ACCOUNT_EMAIL`, `FORMAT_TEXT_MIN_CHARS`, `FORMAT_TEXT_MAX_CHARS`, `CHAT_MESSAGE_MAX_CHARS`, `CHAT_MAX_TOKENS` — `src/lib/utils/constants.ts`. `CHAT_MAX_TOKENS` moves 02's literal; value unchanged (32000).
- Env `AI_ALLOWED_UIDS` (server only; uids separated by commas/spaces/new lines; `*` = everyone; empty or unset = everyone) — `.env.example`, `compose.yaml`, CLAUDE.md. **Contract change**: «vuota = chiusa fuori dagli emulatori» → «vuota = aperta» (D47). `FIREBASE_ADMIN_*` leave the app's configuration and stay only in the owner's `.env.local` for the mirror tool (D64).
- `createTestUser(label, options?: { uid?: string; email?: string })`, `createAiTestUser(): Promise<TestUser>` — `e2e/support/backend.ts`; `E2E_AI_ALLOWED_UID`, `E2E_AI_TEST_ACCOUNT_UID` — `e2e/support/demo-project.mjs`.
- `isChatDraftTooLong(draftText: string): boolean` — `src/lib/utils/ai-assistant-state.ts` (04's module, new export). **Contract change of 04**: `beginChatTurn(state, turnId)` also returns `null` when `isChatDraftTooLong(text)`; signature unchanged.
- Changed semantics: `getFirebaseAdminApp()` (project id only, throws when missing); `isEmulatorEnv`, `requireAuthenticatedUser`, `RecipeSchema` deleted.
- **Dropped from the planning session's first contract**: `readAiErrorMessage(response, fallback)` — superseded by 03's `readAiHttpError(response): Promise<AiStreamError>` (`src/lib/utils/read-ai-stream.ts`), which every AI client already uses.

Used: `startAiDeadline` (03, `src/lib/api/ai-transport.ts`, first line of every route); `beginChatTurn`, `emptyChatTurnState`, `ChatTurnState` (04, `src/lib/utils/ai-assistant-state.ts`); `aiAssistantStore`, `useAiAssistant` (04, `src/lib/hooks/useAiAssistant.ts`); `RecipeTextInput` controlled props (04); `aiStreamResponse` (02, `src/lib/api/ai-stream-response.ts`); `buildChatMessages`, `MAX_HISTORY_ENTRIES` (02, `src/lib/utils/chat-delivery.ts`); `AI_TOO_LARGE_ERROR`, `readAiHttpError`, `AiStreamError` (02/03, `src/lib/utils/read-ai-stream.ts`); `AI_CONFIG_ERROR` (03, `src/lib/api/ai-errors.ts`); fake Anthropic and `ANTHROPIC_BASE_URL` in `e2e/run.mjs` (03); `sanitizeCookbookSummary`, `summarizeCookbook`, `COOKBOOK_CONTEXT_MAX_RECIPES` (04, `src/lib/utils/cookbook-context.ts`); `resolveFamilyContextInput` (`src/lib/api/family-context.ts:4`); `buildImageBlocks` (chat route, :163).

Files touched: `src/lib/api/require-user.ts`, `src/lib/api/require-user.test.ts` (new), `src/lib/api/ai-access.ts` (new), `src/lib/api/ai-access.test.ts` (new), `src/lib/api/request-body.ts` (new), `src/lib/api/request-body.test.ts` (new), `src/lib/api/ai-input-schemas.ts` (new), `src/lib/api/ai-input-schemas.test.ts` (new), `src/lib/firebase/admin.ts`, `src/lib/firebase/admin.test.ts` (new), `src/lib/utils/constants.ts`, `src/lib/utils/validation.ts` (deleted), `src/app/api/chat-recipe/route.ts`, `src/app/api/format-recipe/route.ts`, `src/app/api/extract-recipes/route.ts`, `src/app/api/estimate-calories/route.ts`, `src/app/api/reorganize-recipe/route.ts`, `src/app/api/suggest-category/route.ts`, the six `route.test.ts` of 01-03 (mock + bodies), `src/app/api/ai-routes-guard.test.ts` (new), `src/app/deploy-config.test.ts` (new), `src/components/recipe/recipe-text-input.tsx`, `src/components/recipe/recipe-text-input.test.tsx` (new), `src/components/recipe/recipe-chat-input.tsx`, `src/components/recipe/recipe-chat-input.test.tsx` (04's), `src/lib/utils/ai-assistant-state.ts` (04's), `src/lib/utils/ai-assistant-state.test.ts` (04's), `e2e/mirror-dump.mjs` (comment at :37 only), `src/app/(auth)/login/page.tsx`, `src/app/(dashboard)/assistente-ai/page.tsx`, `next.config.js`, `.dockerignore`, `.env.example`, `compose.yaml`, `e2e/run.mjs`, `e2e/support/demo-project.mjs`, `e2e/support/backend.ts`, `e2e/ai-routes.spec.ts`, `CLAUDE.md`, `AGENTS.md`, `WORKFLOW.md`, `doc/guide/guided-testing.md`, `README.md`, `SETUP.md`, `Draft Release Temp.md`.

---

## 12. Size and model

Size **M**: four new small modules (already run), six routes edited to one shape, admin rewritten shorter, two textareas, headers and ignore file, one E2E file extended. **Opus 5.5 · medium**: security spec that creates contracts every present and future AI route must use (`requireAiUser`, `readJsonBody`, the schemas) and changes three fixed earlier in the planning session. High is not needed: the token path is pinned by a run against the real firebase-admin 14.5.1, the body reader and schemas by 26 prototype checks against the real zod and `next/server`, the chat-draft ceiling by 5 checks on 04's pure module. It also edits two contracts of 04 (`beginChatTurn`, the chat input) and keeps 03's deadline order.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **M**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/14-ai-route-access.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/14-ai-route-access.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
  tutto. Se un nome, una firma o un file che la spec cita non esiste più così, fermati e dimmelo
- Leggi doc/evoluzioni/00-INDICE.md (decisioni, contratti condivisi, regole della serie) e
  controlla con un grep che i contratti che questa spec USA esistano con quella firma
- Leggi WORKFLOW.md (regole di sessione e di collaudo; l'ultima sezione dice come si
  applicano in questo repo)
- Leggi AGENTS.md (pattern, convenzioni, gotcha)
- CLAUDE.md (l'indice: che cos'è e dove sta ogni cosa, lo stato corrente) è già nel
  contesto: usalo per trovare la guida giusta
- Leggi doc/guide/guided-testing.md PRIMA di scrivere codice in quel dominio: questa spec lo tocca
- Se il lavoro tocca un altro dominio che ha una guida in doc/guide/ (AGENTS.md le elenca e
  ne tiene lo stub), leggi anche quella PRIMA di scrivere codice in quel dominio
- Questa spec tocca la UI: leggi DESIGN.md e PRODUCT.md prima di disegnare
- Leggi COMMENTS.md e DEVELOPMENT_GUIDELINES.md: il codice che scrivi li segue

Prima di tutto: lancia `node ~/.claude/processi-collaudo.mjs` (conta gli script di collaudo e i servizi
che questo repo usa — emulatori Firebase, server Next — ancora accesi; la seconda riga dell'output
dice quali servizi ha cercato). Se trova qualcosa non è di
questa sessione, che è appena iniziata: quelli «di un'altra sessione aperta» non si toccano; quelli
«di nessuna sessione nota» me li nomini (cosa, da quanto) e li chiudi con `--chiudi --anche-ignote`
solo dopo il mio sì. Dimmelo in una riga: «processi: nessuno» oppure l'elenco.

Il repo ha un lockfile: lancia l'audit del gestore di pacchetti e confrontalo con
doc/guide/dipendenze.md (regola 8 di WORKFLOW.md). Rispondimi in una riga: invariate dal
<data>, oppure gli avvisi nuovi; quelli nuovi li registriamo nella guida con una decisione,
non si aggiorna nulla in questa sessione.

Prima della prima modifica: controlla il branch attivo (git branch --show-current) e crea
il branch di sessione da lì. Mai modificare un file sul branch di integrazione.

Crea SESSION_NOTES.md per tracciare il lavoro (non tracciato: a fine sessione si riversa
nei documenti e si cancella).

Ogni dubbio o scelta che spetta a me me la chiedi SUBITO con AskUserQuestion, una scelta
per domanda, a gruppi di quattro: mai un «da decidere» lasciato nel codice, nei documenti o
nel riassunto. Se serve un comando che solo io posso lanciare (produzione, un login
interattivo), dammelo una riga alla volta con l'esito atteso.

Per questa spec in particolare:
- Le etichette della serie (numeri di spec, D e A, id dei difetti) restano nella spec e
  nell'indice: mai nel codice, nei commenti, nei nomi dei test o nel messaggio di commit
- Nessuna chiamata vera ad Anthropic: questa spec non ne prevede
- A lavoro chiuso e collaudato, nella stessa sessione: la riga Status in testa alla spec e la
  riga della spec 14 nella tabella dell'indice passano a «implemented <data>»
```
