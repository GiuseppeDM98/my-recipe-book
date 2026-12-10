# 03 — AI routes: durations, truncation and error mapping on all six routes

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 01, 02 · **Size**: M · **Model**: Opus 5.5 · medium

Line numbers: commit de6e64a, 2026-12-10. Starting point: specs 01 and 02 have landed. 01 gives `isTruncated()` in `src/lib/utils/claude-blocks.ts`, the structured recipe output, and creates `streamMessageWithToolLoop` (`src/lib/api/claude-stream-loop.ts`) with its test `claude-stream-loop.test.ts`, replacing `createMessageWithToolLoop` on format/extract; 02 gives the NDJSON protocol (`aiStreamResponse`, `readAiStream`, `AiStreamEvent`, `AiStreamError`, the Italian message constants) and moves the chat onto 01's `streamMessageWithToolLoop`. 01 also exports `maxDuration = 300` from format/extract and ships `"fluid": true` in `vercel.json`; 02 exports `maxDuration = 300` from the chat. Where this spec quotes today's code it quotes de6e64a; where it changes 01/02 files it names the 01/02 symbol.

This spec owns what happens **between** our route and Anthropic, and how a failure reaches the person: the SDK client's time budget and retries on all six routes, `maxDuration` on the three small JSON routes, truncation on those three, one error table for all six routes, the failed `pause_turn` resume, and stopping the paid call when the client of a streamed route goes away.

## 1. The problem today

**G1-ai-small-routes-model-3** — `src/app/api/estimate-calories/route.ts` POST :179-209; `src/app/api/suggest-category/route.ts` POST :150-181; `src/app/api/reorganize-recipe/route.ts` POST :214-244. Medium.
The three `json_schema` routes check only `isRefusal(response.stop_reason)` (estimate :199-200, suggest :170-171, reorganize :234-235), then join text blocks and `JSON.parse` (estimate :209, suggest :181, reorganize :244). Adaptive thinking counts inside `max_tokens` (1400 / 1200 / 3000). A `max_tokens` stop leaves `''` or half an object; `JSON.parse` throws a SyntaxError; the catch answers a generic 500 (estimate :217-226, suggest :197-206, reorganize :270-279). The `[ai-usage]` log (estimate :196, suggest :167, reorganize :231) prints `usage` only, never `stop_reason`, so the cause is invisible. suggest-category's comments at :110 and :180 say the schema "guarantees the shape; JSON.parse runs as is": true only for an answer that finished.

**G1-ai-small-routes-model-4** — `src/app/api/reorganize-recipe/route.ts` POST :212-214. Medium.
`max_tokens: 3000` with the comment "~20 tokens per item" (:212-213). Every item repeats a full UUID printed in the prompt (:58, :62) plus keys, section name and order: about 35-45 tokens. A 67-item lasagne (the size the live chat measure produced) needs about 2,500 output tokens before any thinking. Truncation then falls into the defect above.

**G1-ai-small-routes-model-5** — `src/lib/utils/recipe-parser.ts` `getAINutritionEstimateForRecipe` :624-680; `src/lib/hooks/useEstimateNutrition.ts` :32-81. Medium.
`getAINutritionEstimateForRecipe` returns `null` for missing servings (:631-633), for any non-ok response without reading the body (:652-655) and for any exception (:676-679). The hook turns `null` into `updates: null` (:54-55) and toasts «Ingredienti troppo vaghi per una stima affidabile. Puoi inserire i valori a mano in modifica.» (:64-67). A 401, a 422 refusal, a 500 and no network all blame the ingredients; `onError` (:79-81) never fires for a server error. reorganize keeps the type right («Impossibile organizzare la ricetta in questo momento.», `useReorganizeRecipe.ts:49-51`) but drops the refusal text (`recipe-parser.ts:727-730` returns `{ reorganized: 'error' }`). suggest-category's `null` (:589-592) is a deliberate silent degradation inside the preview enrichment: unchanged.

**G1-security-api-7** — six routes; the small-route branch: estimate :179/:209, suggest :150/:181, reorganize :214/:244. Medium.
No route checks `stop_reason === 'max_tokens'`. 01 closes format/extract (truncation becomes `code: 'truncated'`), 02 closes chat (the delivery tool). Left for this spec: the three small routes, and the NDJSON routes' **transport** failures, which today end in a generic catch (chat :418-427, format :231-240, extract :291-300).

**G1-tests-tooling-9** — `e2e/ai-routes.spec.ts` :25-56 and the six POST handlers. Medium.
No test runs a route past auth and validation. The refusal → 422 branch, the parse and the catch are never executed. `e2e/run.mjs:32` sets `ANTHROPIC_API_KEY: 'e2e-suite-makes-no-ai-call'` and the spec stops at 401/400. `doc/guide/guided-testing.md:159` and CLAUDE.md ("the 422 branch has unit tests only") overstate coverage: `claude-blocks.test.ts:193-205` tests the predicate, not the branch. 02 adds route tests for the three recipe routes; this spec adds the three small ones.

**G3-g3-ai-error-transport-2** — catches: extract :291-300, suggest :197-206, format :231-240, chat :418-427, estimate :217-226, reorganize :270-279. Medium.
Each catch answers 500 with one route-specific generic sentence and `details: error.message` (English, Anthropic's text). A 429 or 529 after the SDK's 2 retries, a PDF the API refuses (encrypted, too many pages, prompt too long), a credit-balance 400 (`guided-testing.md:153-155`: it already happened, as a 500) and our own bad parameter all read the same. The person cannot tell "retry in a minute" from "change the file".

**G3-g3-ai-error-transport-3** — `new Anthropic({ apiKey })` at extract :233, suggest :140, format :187, chat :354, estimate :171, reorganize :208; `vercel.json` (no `functions`, no `fluid`). Medium.
SDK 0.110 defaults (`node_modules/@anthropic-ai/sdk/client.js`): `timeout` 600,000 ms per attempt (:101, `DEFAULT_TIMEOUT` :884), `maxRetries` 2 (:110). `retryRequest` (:724-752) sleeps the full `retry-after-ms`/`retry-after` with no ceiling, through `sleep(timeoutMillis)` (:751), which takes no signal. No route exports `maxDuration`. On Vercel Hobby with Fluid compute the function stops at 300 s with a text 504 `FUNCTION_INVOCATION_TIMEOUT` (series index § 9, Vercel facts read 2026-12-10); our JSON error never leaves. A 429 with `retry-after: 120` costs two sleeps of 120 s: the kill comes first. After 01-02, `"fluid": true` and `maxDuration` on format/extract (01) and chat (02) are in place; left here: `maxDuration` on the three small routes, and the SDK client's `timeout` and `maxRetries` on all six. 02's `aiStreamResponse` aborts the `signal` it hands to `run` when the client goes away (screen lock, closed tab), but the SDK call never receives it: the model keeps generating, and billing, an answer nobody reads.

**G5-g5-pause-turn-resume-protocol-3** — `src/lib/api/claude-tool-loop.ts` `createMessageWithToolLoop` :52-83 (the loop :66-75, the resume call :71); after 01-02, the same loop in 01's `streamMessageWithToolLoop`, used by all three NDJSON routes. Low.
A resume after `pause_turn` that throws (529 after retries, 500) leaves the loop with no try; the route answers the generic 500 and the usage already spent is never logged. Finding: nothing deliverable can be salvaged after 02. The chat answer exists only in the final `consegna_risposta` tool call (stop reason `tool_use`) and format/extract carry no server tools; a paused turn holds searches and thinking, never the answer. The fix is a typed resume error, its own Italian message, and the spent usage in the log.

---

## 2. Goal and acceptance criteria

Goal: every AI route answers within its own budget, below the platform's ceiling; every failure reaches the person as one Italian sentence that says what to do; truncation is never parsed.

- **AC1** `suggest-category`, `estimate-calories` and `reorganize-recipe` export `export const maxDuration = 300` (format/extract export it from 01, the chat from 02). Proof: Jest `ai-routes-config.test.ts` reads the three modules' `maxDuration`.
- **AC2** No AI route builds `new Anthropic(` itself; all go through `createAiClient(apiKey, deadline)`, the three NDJSON routes with 02's `run` signal as third argument (`createAiClient(apiKey, deadline, signal)`). Proof: same test greps the six route sources for `new Anthropic(` (zero) and `createAiClient(` (one each).
- **AC3** A 429 asking for more than 20 s, or a retry that would leave less than 15 s of budget, is answered at once (one attempt) as 503 + `Retry-After` + «Il servizio AI non è disponibile in questo momento. Riprova tra qualche minuto.». Proof: Jest `ai-transport.test.ts` (real SDK, fake fetch: 1 call, < 1.5 s); E2E `ai-routes.spec.ts` "rate limited" (status 503, header `Retry-After: 120`, fake hit count 1).
- **AC4** A 529 without `Retry-After` is retried twice by the SDK, then answered 503 with the same message. Proof: Jest (3 calls); E2E "overloaded" (503, fake hit count 3).
- **AC5** No attempt starts, waits or keeps reading past the route's deadline; the answer is 504 «L'assistente ha impiegato troppo tempo a rispondere. Riprova con una richiesta più breve.» (JSON routes) or the NDJSON `error` line with the same text. On the NDJSON routes an attempt in flight also stops, and no new attempt starts, when the client goes away. Proof: Jest (expired deadline → 0 fetch calls; hanging fetch and stalled SSE body aborted, classified `timeout`; client-gone signal → hanging fetch aborted, 1 call, test 6).
- **AC6** suggest, estimate and reorganize read their output in the order refusal → `max_tokens` → parse. `max_tokens` → 502 `{ code: 'truncated' }`; unreadable → 502 `{ code: 'invalid' }`; refusal → 422 `{ code: 'refusal' }`. Proof: Jest `ai-structured-output.test.ts`; Jest route tests (three files); E2E "truncated" on estimate-calories, "refused" on reorganize-recipe.
- **AC7** `max_tokens` is 4000 (suggest), 6000 (estimate), 16000 (reorganize). Proof: Jest route tests assert the `max_tokens` the mocked client received.
- **AC8** On a PDF request (extract, NDJSON) a 400 that names the document closes the stream with the line `{ type: 'error', code: 'upstream', message: AI_DOCUMENT_REJECTED_ERROR }`; on a chat request carrying photos a 400 that names the image gives the line with `AI_PHOTO_REJECTED_ERROR`; a credit-balance 400 gives `AI_CONFIG_ERROR`; any other 400 gives `AI_GENERIC_ERROR`. The NDJSON routes have already answered 200 when the call runs, so the table's `status` applies only to the three JSON routes (credit → 502, other 400 → 502). Proof: Jest `ai-errors.test.ts` (reason and message per case).
- **AC9** A failed resume after `pause_turn` throws `AiResumeError` with the cause, logs the spent usage, and reaches chat as «La ricerca sul web si è interrotta prima della risposta. Riprova, anche senza ricerca web.» (busy/timeout causes keep their own message). Proof: Jest `claude-stream-loop.test.ts` (01's file); Jest `ai-errors.test.ts`.
- **AC10** No error body carries `details` or any English text from Anthropic. Every transport failure (all six routes) and every output failure of the three small routes writes one `[ai-error] <route> <reason>` line; a transport failure carries status, type and request id from the `APIError`; an output failure (refusal, truncated, invalid) carries `null` there, and its request id is on the `[ai-usage]` line just before it (`requestId: response._request_id`). Output failures of the NDJSON routes stay in 01/02's own `[ai-format]` log. Every `[ai-usage]` line, small routes and loop alike, is `{ stopReason, ...usage }`. Proof: Jest route tests (`body` has exactly `error`, `code`; `console.error` called with `[ai-error] estimate-calories busy`; `console.info` called with `[ai-usage] estimate-calories` and an object holding `stopReason` and `requestId`).
- **AC11** «Stima valori nutrizionali» shows the server's Italian message on any failure; «Ingredienti troppo vaghi…» appears only when the estimate succeeded with no usable field; a recipe without servings gets «Imposta il numero di porzioni della ricetta per stimare i valori nutrizionali.». A failure before any response (the forced token refresh or the `fetch` rejects) shows «Connessione assente. Controlla la rete e riprova.». Proof: Jest `useEstimateNutrition.test.tsx` (renderHook); Jest `recipe-parser.test.ts`; guided phase C.
- **AC12** «Organizza in sezioni» on a refusal toasts the refusal text, not the generic one. Proof: Jest `recipe-parser.test.ts` (`getAISectionProposalForRecipe` returns `{ reorganized: 'error', message }` with the body's text); guided phase C.
- **AC13** The browser suite reaches the three small routes past validation with a fake Anthropic, never the real one. Proof: E2E `ai-routes.spec.ts` tests 45-50 (estimate, reorganize and suggest all answered by the fake); `e2e/run.mjs` sets `ANTHROPIC_BASE_URL` to the fake.
- **AC14** The assistant preview enrichment stays silent on failure (no toast, no blocked preview). Proof: Jest `recipe-parser.test.ts` (`getAINutritionEstimateForRecipe` resolves `null` on a 503); 01's `e2e/ai-assistant.spec.ts`, kept by 02, whose `/api/estimate-calories` fulfil answers 500 and the formatted recipe is still saved. Not part of the guided test (A14).

---

## 3. Decisions

Owner decisions that apply:
- **D2 (2026-12-10)** — «aumentiamo il max_tokens anche di tanto, ciò che importa è la qualità». Here: the three small routes get generous ceilings (AC7); cost is not the constraint.
- **D10 (2026-12-10)** — Vercel plan «Hobby (gratuito)». Here: 300 s is default and maximum with Fluid compute; every budget below is sized under it.
- **D61 (2026-12-10)** — real Anthropic calls for the guided tests: 15 authorised across the series, 2 of them for this spec, on invented requests. Here: phase C0 of section 7 spends exactly 2 (reorganizing an invented long recipe, estimating an invented 25-ingredient recipe); everything else runs on the fake.

Adopted, reversible:
- **A1 Literal `maxDuration = 300` on the three small routes.** Format/extract carry it from 01, the chat from 02. Next reads segment config statically; a constant import is not reliable. Reason: the Hobby ceiling, and 300 s costs nothing on short routes. Reversible: lower per route.
- **A2 Own deadline per route below 300 s** (`AI_ROUTE_DEADLINE_MS`): 270 s for chat/format/extract (30 s to log and write the error line), 150 s for reorganize, 60 s for estimate (a button on the recipe page; a minute of spinner is the most a person waits) and for suggest (the silent enrichment of the assistant preview, its only caller `assistente-ai/page.tsx:162`, which must not hold the save back). Reason: our error must beat the platform's 504.
- **A3 Retry policy through the SDK's own `middleware` hook, not a hand-written loop.** The middleware marks a retryable answer final (`x-should-retry: false`, which the SDK reads before status rules, `client.js:688-722`) when the wait exceeds 20 s or would leave under 15 s. Reason: keeps the SDK's backoff, idempotency header and error classes; the only unbounded part (the sleep) is removed. Reversible: change `AI_RETRY_LIMITS`.
- **A4 `timeout` = the route's budget.** Reason: one attempt cannot outlive the request. Side effect, checked: with an explicit `timeout` the SDK skips its 21,333-token non-streaming guard (`resources/messages/messages.js:30-33`); reorganize at 16,000 stays under it anyway.
- **A5 Reuse 02's error codes unchanged.** Transport failures all use `code: 'upstream'`; they differ by HTTP status and message. Reason: no contract change for 02's client; the client branches on `code` only for `refusal`/`truncated`.
- **A6 Status table** (section 4.2): 422 for "your input was refused" (refusal, document, photo), 502 for our side or the model's output (truncated, invalid, config, resume, rejected), 503 for busy/unavailable, 504 for our deadline, 500 only for the unknown. Reason: 502/503/504 match `httpErrorMessage()` in 02, so even a body we fail to parse reads right.
- **A7 A 400 is blamed on the user's file only when the request carried that file and the message names it.** Reason: a parameter 400 (like the `temperature` 400 on Sonnet 5.5) must not tell the person to change their PDF.
- **A8 No salvage of a paused turn.** Reason in section 1, G5-3. Reversible only if a future route streams a deliverable text answer across pauses.
- **A9 One fake Anthropic for the browser suite**, selected by `ANTHROPIC_BASE_URL` (SDK default `client.js:68`). Reason: the route runs its real client, retries and middleware; no SDK mock in E2E.
- **A10 The recipe-page helpers throw, the preview helper stays silent.** New `requestNutritionEstimate()` throws `AiStreamError`; `getAINutritionEstimateForRecipe()` becomes its silent wrapper. Reason: spec 04's enrichment calls the wrapper inside `Promise.all` and relies on `null`.
- **A11 Reorganize keeps UUIDs in the output.** Only the ceiling moves (16000). Short references would change the reorganize contract (ids are the anti-rewrite guarantee, CLAUDE.md "Recipe sections"). Heir in section 10.
- **A12 No `dispose()` on `AiDeadline`.** The timer is `unref()`ed and lives at most the route's budget (≤ 270 s) after the answer; when it fires it aborts a controller nobody listens to any more. On a concurrent Fluid instance that is one timer and one `AbortController` per request still in its budget: bounded, no effect on other requests. Reason: a `finally` in six routes and in 02's `run` for a cost that is bounded by construction. Reversible: add `dispose()` (clearTimeout) and call it in each route's `finally`.
- **A13 One `[ai-usage]` format everywhere**: `{ stopReason, ...usage }`, plus `requestId` on the small routes. 01's loop lines take `stopReason` too (two `console.info` in `claude-stream-loop.ts`). Reason: one parser for whoever reads the Vercel logs.
- **A14 The fake answers only the three small routes, never format's or chat's stream; the assistant preview stays with the automated tests.** Neither 01 nor 02 teaches an upstream fake to stream: both fulfil `/api/format-recipe` in the browser with `page.route` (01's `e2e/ai-assistant.spec.ts`, its fulfils turned into NDJSON by 02), and the same spec fulfils `/api/estimate-calories` with a 500. So the silent enrichment of the preview (AC14) is closed by Jest test 43 plus that E2E, and the guided test leaves it out. Reason: teaching the fake SSE for the `recipes` schema and the delivery tool is a second protocol to keep in step with 01/02 for a check two automated tests already make load-bearing. Reversible: a later spec that needs the preview against the real routes adds SSE to the fake.
- **A15 The streamed routes stop the paid call when the client goes away.** `createAiClient` takes 02's `run` signal as optional third argument; the middleware merges it with the SDK's signal and the deadline, and refuses a new attempt once it has aborted (`APIUserAbortError`, a middleware error the SDK does not retry). Measured on the prototype: client gone at 100 ms with 60 s of budget → rejected in ~575 ms, 1 call; with the signal left out of the merge → still pending at 3,000 ms. The NDJSON catch then writes `[ai-error] <route> timeout` into a stream nobody reads. Reason: 02 § 10 hands this wiring to 03, and the client lives in this module. Reversible: drop the third argument.
- **A16 Our deadline on format/extract answers `AI_TIMEOUT_ERROR`; it does not deliver the complete recipes as `truncated`.** An aborted stream never yields a message (`MessageStream` adds one only on `message_stop`), so 01's `salvageCompleteRecipes()` would need the partial text from inside 01's loop, a change of `StreamLoopResult`'s contract that this spec does not make. The deadline at 270 s already turns Vercel's text 504 into our Italian error line. Reason: one contract change of 01's loop is enough here (`AiResumeError`). Reversible: a later spec exposes the partial text and salvages it (heir in section 10).
Overturned: none in this area. (D22 → D46 concerns the recipe form, not this spec.)

---

## 4. The solution

### 4.1 Schema and data
No Firestore change. No new persisted field. Wire format of the small routes' error body: `{ error: string; code: AiStreamErrorCode }` (was `{ error, details }`), plus `Retry-After` on 503 when the API gave a wait.

### 4.2 Pure modules (code written and run)

**Prototype run** (planning session, 2026-12-10; the run scripts are not in the repo, the modules they ran are in 4.7 in full):
- `node run.mjs` transpiles the modules with the repo's TypeScript 5.9.3 and loads the repo's **real** `@anthropic-ai/sdk` 0.110 with a fake `fetch` (no network, no key). **25 ok, 0 failed.** Measured: 429 `retry-after: 120` → `RateLimitError` after 1 attempt in < 1.5 s; 429 `retry-after: 1` → retried, success on attempt 2; 529 without header → 3 attempts (~1.4 s backoff), `status 529`; with 20 s of budget a 529 is not retried (1 attempt); expired deadline → `AiDeadlineError`, 0 attempts; fetch hanging past a 300 ms budget → aborted in ~770 ms, classified `timeout`; SSE body stalled after `message_start` → `finalMessage()` rejects with `APIUserAbortError` after ~308 ms (never resolves a partial message), classified `timeout`.
- Mutation check `node mutation.mjs`: the same 429/120 s client **without** the middleware is still sleeping after 3 s with 1 attempt (the SDK would sleep 120 s twice). With the middleware and `maxWaitMs`/`minAttemptMs` neutralised it still fails at once, because 120 s of wait exceeds the 60 s of budget left: the budget check alone already refuses the sleep, and the 20 s cap covers the long routes where the budget would allow it.
- `node fake-check.mjs`: the fake Anthropic answers (section 4.6) through the real SDK and middleware: ok → 200 `end_turn` valid JSON, 1 attempt; rate limited → 429, 1 attempt; overloaded → 529, 3 attempts; truncated → `max_tokens`; refused → `refusal`.
- `node harness-check.mjs` (the harness of tests 3 and 6): a client built by hand with `timeout: 600_000` and the middleware, budget 300 ms, fetch hanging → rejects `AiDeadlineError` in 754 ms, 1 call; same with the middleware mutated to `next(request)` (no signal merge) → still pending at 3,000 ms (red). `createAiClient` over a replaced `globalThis.fetch` (the SDK reads the global fetch in its constructor, `client.js:111`, `internal/shims.js:9-14`): 529 → 3 calls; with `maxRetries: 0` mutated in `createAiClient` → 1 call (red). Client gone (A15): middleware built with a third signal aborted at 100 ms, budget 60 s, fetch hanging → rejects `APIUserAbortError` in ~575 ms, 1 call; with that signal left out of the merge → still pending at 3,000 ms (red).
- After A13 the loop delta logs `{ stopReason, ...usage }`; `node run.mjs` re-run: 25 ok, 0 failed.
- `tsc -p tsconfig.json` (strict, lib ES2022 + DOM, paths to the repo and to 01/02 prototypes): exit 0. The repo's tsconfig has lib `esnext`, so `new Error(msg, { cause })` and `AbortSignal.any` type-check there too.

**`src/lib/api/ai-transport.ts`** (new) — full code in 4.7. Signatures:

```ts
export type AiRouteName = 'chat-recipe' | 'format-recipe' | 'extract-recipes' | 'suggest-category' | 'estimate-calories' | 'reorganize-recipe';
export const AI_ROUTE_MAX_DURATION_S = 300;
export const AI_ROUTE_DEADLINE_MS: Record<AiRouteName, number>; // 270_000 ×3, reorganize 150_000, estimate 60_000, suggest 60_000
export const AI_MAX_RETRIES = 2;
export const AI_RETRY_LIMITS: { readonly maxWaitMs: 20_000; readonly minAttemptMs: 15_000 };
export class AiDeadlineError extends Error { readonly route: AiRouteName }
export interface AiDeadline { readonly route: AiRouteName; readonly budgetMs: number; readonly signal: AbortSignal; remainingMs(): number; expired(): boolean }
export function startAiDeadline(route: AiRouteName, now?: () => number, budgetMs?: number): AiDeadline;
export function retryAfterMs(headers: Headers | null | undefined, now?: number): number | null;
export function aiDeadlineMiddleware(deadline: AiDeadline, limits?: { maxWaitMs: number; minAttemptMs: number }, abortSignal?: AbortSignal): Middleware;
export function createAiClient(apiKey: string, deadline: AiDeadline, abortSignal?: AbortSignal): Anthropic;
```

The core of the middleware (the part every test below protects):

```ts
return async (request, next) => {
  if (deadline.expired()) throw new AiDeadlineError(deadline.route);
  if (abortSignal?.aborted) throw new APIUserAbortError();           // client gone (A15): no new attempt
  const signals = [request.signal, deadline.signal, abortSignal].filter((s): s is AbortSignal => !!s);
  const signal = signals.length === 1 ? signals[0] : AbortSignal.any(signals);
  const response = await next({ ...request, signal });
  if (!isRetryableStatus(response.status) || response.headers.get('x-should-retry') === 'false') return response;
  const waitMs = retryAfterMs(response.headers) ?? SDK_DEFAULT_BACKOFF_CEILING_MS; // 8_000
  if (waitMs <= limits.maxWaitMs && deadline.remainingMs() - waitMs >= limits.minAttemptMs) return response;
  const headers = new Headers(response.headers);
  headers.set('x-should-retry', 'false');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
};
```

`startAiDeadline` arms an `AbortController` with an `unref()`ed timer (never keeps an instance or Jest alive).

**`src/lib/api/ai-errors.ts`** (new) — full code in 4.7. New Italian constants:

```ts
export const AI_DOCUMENT_REJECTED_ERROR = 'Il PDF non è stato accettato: può essere protetto da password, danneggiato o troppo lungo. Prova con un altro file.';
export const AI_PHOTO_REJECTED_ERROR = "Una delle foto non è stata accettata. Prova con un'altra foto.";
export const AI_RESUME_ERROR = 'La ricerca sul web si è interrotta prima della risposta. Riprova, anche senza ricerca web.';
export const AI_CONFIG_ERROR = "L'assistente AI non è configurato correttamente. Avvisa chi gestisce l'app.";
export const AI_INVALID_OUTPUT_ERROR = "L'assistente AI ha risposto in un formato inatteso. Riprova.";
```

Signatures:

```ts
export type AiFailureReason = 'refusal' | 'truncated' | 'invalid' | 'busy' | 'timeout' | 'document' | 'photo' | 'resume' | 'config' | 'unavailable' | 'rejected' | 'unknown';
export interface AiFailure { reason: AiFailureReason; status: number; code: AiStreamErrorCode; message: string; retryAfterSeconds: number | null }
export type AiRequestInput = 'text' | 'pdf' | 'photos';
export class AiResumeError extends Error { readonly continuations: number; constructor(cause: unknown, continuations: number) }
export function aiFailure(reason: AiFailureReason, retryAfterSeconds?: number | null): AiFailure;
export function classifyAiError(error: unknown, context?: { deadline?: AiDeadline | null; input?: AiRequestInput }): AiFailure;
export function aiOutputFailure(kind: 'refusal' | 'truncated' | 'invalid'): AiFailure;
export function logAiFailure(route: AiRouteName, failure: AiFailure, error?: unknown): void;
export function aiErrorBody(failure: AiFailure): { error: string; code: AiStreamErrorCode };
export function aiErrorResponse(failure: AiFailure): NextResponse;
export function toAiErrorEvent(failure: AiFailure): AiErrorEvent;
```

The table (reason → status, code, message):

| reason | status | code | message |
|---|---|---|---|
| refusal | 422 | refusal | `AI_REFUSAL_ERROR` (claude-blocks.ts:110-111) |
| truncated | 502 | truncated | `AI_INTERRUPTED_ERROR` (02) |
| invalid | 502 | invalid | `AI_INVALID_OUTPUT_ERROR` |
| busy | 503 | upstream | `AI_UNAVAILABLE_ERROR` (02) + `Retry-After` |
| timeout | 504 | upstream | `AI_TIMEOUT_ERROR` (02) |
| document | 422 | upstream | `AI_DOCUMENT_REJECTED_ERROR` |
| photo | 422 | upstream | `AI_PHOTO_REJECTED_ERROR` |
| resume | 502 | upstream | `AI_RESUME_ERROR` |
| config | 502 | upstream | `AI_CONFIG_ERROR` |
| unavailable | 503 | upstream | `AI_UNAVAILABLE_ERROR` |
| rejected | 502 | upstream | `AI_GENERIC_ERROR` (02) |
| unknown | 500 | upstream | `AI_GENERIC_ERROR` |

`classifyAiError` order, first match wins: `AiResumeError` (classify the cause; keep busy/timeout, else `resume`) → deadline expired or `AiDeadlineError` → `APIConnectionTimeoutError`/`APIUserAbortError` (timeout) → `APIConnectionError` (unavailable) → `APIError`: 429/529/`rate_limit_error`/`overloaded_error` (busy; mid-stream SSE errors have `status: undefined` and a `type`, `core/streaming.js:113-116`) → 401/403/404 (config) → 400/413: /credit balance/ (config), pdf input and /pdf|page|document|password|encrypt|prompt is too long|too large/i (document), photos input and /image/i (photo), else rejected → ≥ 500 or undefined + `api_error` (unavailable) → unknown.

**`src/lib/api/ai-structured-output.ts`** (new) — full code in 4.7:

```ts
export type StructuredOutput = { kind: 'ok'; value: unknown } | { kind: 'refusal' } | { kind: 'truncated' } | { kind: 'invalid' };
export function readStructuredOutput(message: { stop_reason: string | null; content: ReadonlyArray<{ type: string }> }): StructuredOutput;
```

Order: `isRefusal` → `isTruncated` (01) → text blocks joined with `''` and trimmed → empty is `invalid` → `JSON.parse` (throw is `invalid`) → a non-object or array is `invalid` → `ok`. A `max_tokens` stop is `truncated` even when the text happens to parse (an object cut at a key boundary can be valid JSON with missing fields).

**`src/lib/utils/read-ai-stream.ts`** (02's file, contract addition) — 02's private `readHttpError` becomes the exported `readAiHttpError` (code in 4.7):

```ts
export async function readAiHttpError(response: Response): Promise<AiStreamError>;
```

Reads the body once as text; if it is JSON with a non-empty string `error`, returns `new AiStreamError(body.error, code, status)` where `code` is the body's `code` when it is one of 02's `AiStreamErrorCode` values, else `'http'`; otherwise `httpErrorMessage(status)` with `'http'`. `readAiStream` keeps calling it for non-ok responses (behaviour unchanged except the kept `code`).

**`src/lib/api/claude-stream-loop.ts`** (01's file) — the resume call and the two `[ai-usage]` lines (the lines become `console.info(\`[ai-usage] ${label}\`, { stopReason: response.stop_reason, ...response.usage })` and the same with ` (resume)`):

```ts
messages.push({ role: 'assistant', content: response.content });
try {
  response = await run({ ...params, messages });
} catch (error) {
  console.warn(`[ai-usage] ${label} (resume failed)`, { continuations, usage });
  throw new AiResumeError(error, continuations);
}
```

The first call stays unwrapped: its failure is thrown as is (tested). Signature of `streamMessageWithToolLoop` unchanged.

### 4.3 Routes

Common shape (every route):

```ts
export const maxDuration = 300;                       // added here on the three small routes; format/extract have it from 01, chat from 02
export async function POST(request: NextRequest) {
  const deadline = startAiDeadline('<route>');        // first line: the platform counts from arrival
  // auth, validation, key check: unchanged
  const anthropic = createAiClient(apiKey, deadline); // replaces new Anthropic({ apiKey }); NDJSON routes: see below
```

Missing key, all six routes (today the same `{ error: 'API key di Anthropic non configurata' }` 500 at suggest :121-127, format :154-160, extract :179-185, chat :288-294, estimate :142-149, reorganize :163-169): it becomes `logAiFailure('<route>', aiFailure('config'))` then `return aiErrorResponse(aiFailure('config'))` (502, `AI_CONFIG_ERROR`). On the NDJSON routes the check runs before `aiStreamResponse`, so it is a JSON 502 there too, which 02's `readAiStream` reads through `readAiHttpError`.

Small JSON routes (suggest-category, estimate-calories, reorganize-recipe):

```ts
  try {
    const response = await anthropic.messages.create({ ... });
    console.info('[ai-usage] <route>', { stopReason: response.stop_reason, requestId: response._request_id ?? null, ...response.usage });
    const output = readStructuredOutput(response);
    if (output.kind !== 'ok') {
      const failure = aiOutputFailure(output.kind);
      logAiFailure('<route>', failure);
      return aiErrorResponse(failure);
    }
    // existing domain step on output.value, unchanged
  } catch (error) {
    const failure = classifyAiError(error, { deadline });
    logAiFailure('<route>', failure, error);
    return aiErrorResponse(failure);
  }
```

- `estimate-calories/route.ts`: `max_tokens` 1400 → 6000 (:179); refusal branch :199-200 and parse :203-209 replaced; `deriveNutritionPerServing(output.value, servings)` (`nutrition-estimate.ts:31`) unchanged; catch :217-226 replaced (no `details`). `_request_id` is set on every non-streaming result by the SDK (`internal/parse.js:52`).
- `suggest-category/route.ts`: 1200 → 4000 (:150); :170-181 replaced; comments :110 and :180 rewritten to "the schema shapes a COMPLETED answer; refusal and max_tokens are read first"; catch :197-206 replaced.
- `reorganize-recipe/route.ts`: 3000 → 16000 (:214) with the comment rewritten (":212-213": "each assignment repeats a full id: ~40 tokens; thinking counts here too; 16000 keeps a 70-item recipe far from the edge and under the SDK's non-streaming ceiling"); :234-244 replaced; `sanitizeSectionProposal` (:258, `section-assignments.ts:61`) unchanged; catch :270-279 replaced.

NDJSON routes (chat, format, extract — 02's shape): the client is built as the first line inside 02's `run(emit, signal)`, `const anthropic = createAiClient(apiKey, deadline, signal);` (A15), and the body goes in one try/catch:

```ts
  } catch (error) {
    const failure = classifyAiError(error, { deadline, input });
    logAiFailure('<route>', failure, error);
    return toAiErrorEvent(failure);
  }
```

`input` is `'pdf'` for extract, `imageBlocks.length > 0 ? 'photos' : 'text'` for chat (images built at chat :301), `'text'` for format. Truncation and refusal keep 01/02's own events (`code: 'truncated'`, `code: 'refusal'`) and their `[ai-format]` log; they write no `[ai-error]` line. Inside `run` the stream has already answered 200, so only the failure's `code` and `message` reach the client; the table's `status` and `Retry-After` apply to the JSON routes and to the checks that run before `aiStreamResponse` (auth, validation, missing key). 02's `aiStreamResponse` catch (`AI_UPSTREAM_ERROR`) stays as the last net for a throw outside `run`.

### 4.4 Client helpers and hooks

**`src/lib/utils/recipe-parser.ts`**:
- New `export async function requestNutritionEstimate(recipeTitle: string, ingredients: Ingredient[], servings: number): Promise<RecipeNutritionEstimate>`: today's body of `getAINutritionEstimateForRecipe` (:635-675) minus the guard; `!response.ok` → `throw await readAiHttpError(response)`; the header read (`getFirebaseAuthHeader({ forceRefresh: true })`) and the `fetch` sit in one `try`, so either rejecting (no network for the token refresh, or for the call) → `throw new AiStreamError(AI_NETWORK_ERROR, 'network')`; the hook's own `if (!user)` guard keeps the signed-out case out of this path; a 200 body with no usable field → returns the estimate with nulls as today.
- `getAINutritionEstimateForRecipe(recipeTitle, ingredients, servings)` keeps its signature and `null` contract: servings guard (:631-633), then `requestNutritionEstimate(...)` with `.catch(() => null)`. Spec 04 adds its `options` argument to both and forwards it from the wrapper to `requestNutritionEstimate` (its spec already says so).
- `SectionProposalResult` (:688-691): the error arm becomes `{ reorganized: 'error'; message: string }`. `getAISectionProposalForRecipe`: `!ok` (:727-730) → `{ reorganized: 'error', message: (await readAiHttpError(response)).message }`; catch (:745-747) → `{ reorganized: 'error', message: AI_NETWORK_ERROR }`.
- `getAISuggestionForRecipe` (:568-600): unchanged (silent by design).

**`src/lib/hooks/useEstimateNutrition.ts`**: `mutationFn` checks `recipe.servings` first; without it returns `{ updates: null, reason: 'servings' }` and `onSuccess` toasts «Imposta il numero di porzioni della ricetta per stimare i valori nutrizionali.». Otherwise it calls `requestNutritionEstimate`; «Ingredienti troppo vaghi…» stays for a successful estimate with no field to fill. `onError(error)`: `toast.error(error instanceof AiStreamError ? error.message : 'Impossibile stimare i valori nutrizionali in questo momento.')`.

**`src/lib/hooks/useReorganizeRecipe.ts`** :49-51: `toast.error(result.message)`.

### 4.5 Indirect readers
- `assistente-ai/page.tsx:167` (`getAINutritionEstimateForRecipe`): unchanged, the wrapper never throws (AC14); 04 rewrites this call.
- `page.tsx:259-262` reads `errorData.error`: the field name `error` is kept.
- `recipe-detail.tsx` :162, :197, :226: no change; they show what the hooks toast.
- `[ai-usage]` readers: none in code; every line becomes `{ stopReason, ...usage }` (small routes add `requestId`), loop included (A13; AGENTS.md).

### 4.6 Browser-suite surfaces
- **`e2e/support/fake-anthropic.mjs`** (new; full code in 4.7): `FAKE_SCENARIOS` (`rateLimited: 'fenicottero-occupato'`, `overloaded: 'fenicottero-sovraccarico'`, `truncated: 'fenicottero-troncata'`, `refused: 'fenicottero-rifiuto'`), pure `fakeAnthropicAnswer(rawBody)`, `startFakeAnthropic(port?)` → `{ hits(word), close() }`. Without a decoy word it answers a valid object chosen by the request's `output_config.format.schema.properties` (estimate, suggest, reorganize shapes).
- **`e2e/support/demo-project.mjs`**: adds `export const FAKE_ANTHROPIC_PORT = 3189;` (the file remains the only one naming backend literals).
- **`e2e/run.mjs`** env: `ANTHROPIC_BASE_URL: \`http://127.0.0.1:${FAKE_ANTHROPIC_PORT}\``; the `ANTHROPIC_API_KEY` comment (:31) becomes "Not a key: the suite's Anthropic is the fake in e2e/support/fake-anthropic.mjs".
- **`e2e/ai-routes.spec.ts`**: the docblock (:4-7, «No test here sends a valid request…») is rewritten: "The guards in front of the AI routes, then the three small routes past validation against the fake Anthropic of `e2e/support/fake-anthropic.mjs` (`ANTHROPIC_BASE_URL`, set by `e2e/run.mjs`). Nothing reaches the real API."
- The fake answers non-streaming JSON for the three small-route schemas only; any other request (format's streamed `recipes` schema, chat) gets 400 «fake: unknown request shape». So the guided tour exercises the recipe page, never the assistant preview.
- **`vercel.json`**: not touched; `"fluid": true` ships with 01.

### 4.7 Module code (written and run in the planning session)

The four new files below are the code the prototype ran; the session creates them with this
content. Lines longer than the repo's usual width may be re-wrapped; nothing else changes.

**`src/lib/api/ai-transport.ts`**

```ts
import Anthropic, { APIUserAbortError, type Middleware } from '@anthropic-ai/sdk';

/**
 * Time budget and SDK client of the six AI routes.
 *
 * WHY A DEADLINE OF OUR OWN:
 * On Vercel (Hobby, Fluid compute) a function is stopped at 300 s, the `maxDuration` every AI
 * route exports. The SDK's defaults know nothing of that: 10 minutes per attempt, 2 retries,
 * and a `Retry-After` obeyed with no ceiling (its retry sleep ignores abort signals). Past
 * 300 s the platform kills the function and the browser gets a text 504 instead of our
 * Italian error. So each route starts a deadline below the platform's, and the client built
 * here never starts, waits for or keeps reading an attempt past it.
 *
 * HOW:
 * - `timeout` = the route's budget: one attempt can never outlive the whole request.
 * - A middleware (runs per HTTP attempt, inside the SDK's retry loop):
 *   - refuses to start an attempt once the deadline has passed (`AiDeadlineError`, which the
 *     SDK propagates as-is: middleware errors are not retried);
 *   - aborts an attempt in flight at the deadline, body included (the signal reaches the
 *     fetch, and a streamed body is read through the same fetch);
 *   - turns a retryable answer (429, 529, 5xx) into a final one (`x-should-retry: false`)
 *     when the wait it asks for is longer than `maxWaitMs` or would leave less than
 *     `minAttemptMs` for the retry. The caller then reports "busy" at once instead of
 *     sleeping into the platform's kill.
 */

export type AiRouteName =
  | 'chat-recipe'
  | 'format-recipe'
  | 'extract-recipes'
  | 'suggest-category'
  | 'estimate-calories'
  | 'reorganize-recipe';

/** The `maxDuration` literal every AI route exports, in seconds (Vercel Hobby + Fluid ceiling). */
export const AI_ROUTE_MAX_DURATION_S = 300;

/**
 * Our own budget per route, in ms. The recipe routes keep 30 s under the platform's ceiling
 * to log and send their error line; the small routes answer a button on the recipe page, where
 * a minute of spinner is already the most a person waits for.
 */
export const AI_ROUTE_DEADLINE_MS: Record<AiRouteName, number> = {
  'chat-recipe': 270_000,
  'format-recipe': 270_000,
  'extract-recipes': 270_000,
  'reorganize-recipe': 150_000,
  'estimate-calories': 60_000,
  'suggest-category': 60_000,
};

/** Same as the SDK default, written down so the wall-clock reasoning above holds. */
export const AI_MAX_RETRIES = 2;

export const AI_RETRY_LIMITS = {
  /** Longest server-requested wait we sit through before retrying. */
  maxWaitMs: 20_000,
  /** A retry is worth starting only with at least this much budget left after the wait. */
  minAttemptMs: 15_000,
} as const;

/** The SDK's own backoff when no Retry-After arrives tops out at 8 s. */
const SDK_DEFAULT_BACKOFF_CEILING_MS = 8_000;

export class AiDeadlineError extends Error {
  readonly route: AiRouteName;

  constructor(route: AiRouteName) {
    super(`AI deadline reached on ${route}`);
    this.name = 'AiDeadlineError';
    this.route = route;
  }
}

export interface AiDeadline {
  readonly route: AiRouteName;
  readonly budgetMs: number;
  /** Aborts when the budget is spent. */
  readonly signal: AbortSignal;
  remainingMs(): number;
  expired(): boolean;
}

/**
 * Starts the clock of one request. Call it first thing in the handler, before auth: the
 * platform's 300 s count from the request's arrival.
 */
export function startAiDeadline(
  route: AiRouteName,
  now: () => number = Date.now,
  budgetMs: number = AI_ROUTE_DEADLINE_MS[route]
): AiDeadline {
  const expiresAt = now() + budgetMs;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new AiDeadlineError(route)), budgetMs);
  // Never keep a serverless instance (or a Jest run) alive for this timer alone.
  (timer as { unref?: () => void }).unref?.();

  return {
    route,
    budgetMs,
    signal: controller.signal,
    remainingMs: () => Math.max(0, expiresAt - now()),
    expired: () => controller.signal.aborted || now() >= expiresAt,
  };
}

/**
 * Milliseconds the server asks us to wait, from `retry-after-ms` or `retry-after` (seconds or
 * an HTTP date), the same headers and precedence the SDK reads. Null when absent or unreadable.
 */
export function retryAfterMs(headers: Headers | null | undefined, now: number = Date.now()): number | null {
  if (!headers) return null;
  const millis = headers.get('retry-after-ms');
  if (millis) {
    const value = parseFloat(millis);
    if (!Number.isNaN(value)) return Math.max(0, value);
  }
  const header = headers.get('retry-after');
  if (!header) return null;
  const seconds = parseFloat(header);
  if (!Number.isNaN(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(header);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}

/** Mirrors the SDK's `shouldRetry` status list. */
function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 409 || status === 429 || status >= 500;
}

export function aiDeadlineMiddleware(
  deadline: AiDeadline,
  limits: { maxWaitMs: number; minAttemptMs: number } = AI_RETRY_LIMITS,
  abortSignal?: AbortSignal
): Middleware {
  return async (request, next) => {
    if (deadline.expired()) throw new AiDeadlineError(deadline.route);
    // Client gone: no new attempt (a middleware error is not retried).
    if (abortSignal?.aborted) throw new APIUserAbortError();

    // The SDK's own signal, our deadline and (streamed routes) the client going away.
    const signals = [request.signal, deadline.signal, abortSignal].filter((s): s is AbortSignal => !!s);
    const signal = signals.length === 1 ? signals[0] : AbortSignal.any(signals);
    const response = await next({ ...request, signal });

    if (!isRetryableStatus(response.status) || response.headers.get('x-should-retry') === 'false') {
      return response;
    }

    const waitMs = retryAfterMs(response.headers) ?? SDK_DEFAULT_BACKOFF_CEILING_MS;
    if (waitMs <= limits.maxWaitMs && deadline.remainingMs() - waitMs >= limits.minAttemptMs) {
      return response;
    }

    // Final answer now: the SDK reads `x-should-retry` before its own status rules.
    const headers = new Headers(response.headers);
    headers.set('x-should-retry', 'false');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  };
}

/**
 * The only way an AI route builds its SDK client.
 *
 * @param apiKey - `ANTHROPIC_API_KEY`, checked by the route before the call
 * @param deadline - From `startAiDeadline`, started when the request arrived
 * @param abortSignal - The streamed routes pass the `signal` of `aiStreamResponse`'s `run`:
 *   when the client goes away, the attempt in flight stops and nobody pays for an unread answer
 */
export function createAiClient(apiKey: string, deadline: AiDeadline, abortSignal?: AbortSignal): Anthropic {
  return new Anthropic({
    apiKey,
    timeout: deadline.budgetMs,
    maxRetries: AI_MAX_RETRIES,
    middleware: [aiDeadlineMiddleware(deadline, AI_RETRY_LIMITS, abortSignal)],
  });
}
```

**`src/lib/api/ai-errors.ts`**

```ts
import {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
} from '@anthropic-ai/sdk';
import { NextResponse } from 'next/server';
import { AI_REFUSAL_ERROR } from '@/lib/utils/claude-blocks';
import {
  AI_GENERIC_ERROR,
  AI_INTERRUPTED_ERROR,
  AI_TIMEOUT_ERROR,
  AI_UNAVAILABLE_ERROR,
  type AiErrorEvent,
  type AiStreamErrorCode,
} from '@/lib/utils/read-ai-stream';
import { AiDeadlineError, retryAfterMs, type AiDeadline, type AiRouteName } from '@/lib/api/ai-transport';

/**
 * One translation from "what went wrong upstream" to what the user reads, for the six AI
 * routes: the small JSON routes answer it as `{ error, code }` with an HTTP status, the
 * NDJSON recipe routes as their `error` line.
 *
 * WHY: every route used to answer 500 "Errore durante …" whatever happened, so a rate limit,
 * an overloaded API, a PDF the API refused and a bug in our own request all read the same,
 * and nobody could tell "try again in a minute" from "change the file".
 *
 * The raw Anthropic text never reaches the browser (it is English, and it can describe our
 * request); it goes to the `[ai-error]` log line with the request id.
 */

export const AI_DOCUMENT_REJECTED_ERROR =
  'Il PDF non è stato accettato: può essere protetto da password, danneggiato o troppo lungo. Prova con un altro file.';
export const AI_PHOTO_REJECTED_ERROR = "Una delle foto non è stata accettata. Prova con un'altra foto.";
export const AI_RESUME_ERROR =
  'La ricerca sul web si è interrotta prima della risposta. Riprova, anche senza ricerca web.';
export const AI_CONFIG_ERROR = "L'assistente AI non è configurato correttamente. Avvisa chi gestisce l'app.";
export const AI_INVALID_OUTPUT_ERROR = "L'assistente AI ha risposto in un formato inatteso. Riprova.";

export type AiFailureReason =
  | 'refusal'
  | 'truncated'
  | 'invalid'
  | 'busy'
  | 'timeout'
  | 'document'
  | 'photo'
  | 'resume'
  | 'config'
  | 'unavailable'
  | 'rejected'
  | 'unknown';

export interface AiFailure {
  reason: AiFailureReason;
  /** HTTP status of a JSON route's answer (an NDJSON route has already sent 200). */
  status: number;
  code: AiStreamErrorCode;
  /** Italian, user-facing. */
  message: string;
  /** Sent as `Retry-After` when the API asked for a wait. */
  retryAfterSeconds: number | null;
}

/** What the route sent: decides whether a 400 can be blamed on the user's file. */
export type AiRequestInput = 'text' | 'pdf' | 'photos';

/**
 * Thrown by the stream loop when a resume after `pause_turn` fails. The first request's
 * failure is thrown as it is; a resume failure carries how far the turn had got.
 */
export class AiResumeError extends Error {
  readonly continuations: number;

  constructor(cause: unknown, continuations: number) {
    super('AI resume after pause_turn failed', { cause });
    this.name = 'AiResumeError';
    this.continuations = continuations;
  }
}

const FAILURES: Record<AiFailureReason, Omit<AiFailure, 'reason' | 'retryAfterSeconds'>> = {
  refusal: { status: 422, code: 'refusal', message: AI_REFUSAL_ERROR },
  truncated: { status: 502, code: 'truncated', message: AI_INTERRUPTED_ERROR },
  invalid: { status: 502, code: 'invalid', message: AI_INVALID_OUTPUT_ERROR },
  busy: { status: 503, code: 'upstream', message: AI_UNAVAILABLE_ERROR },
  timeout: { status: 504, code: 'upstream', message: AI_TIMEOUT_ERROR },
  document: { status: 422, code: 'upstream', message: AI_DOCUMENT_REJECTED_ERROR },
  photo: { status: 422, code: 'upstream', message: AI_PHOTO_REJECTED_ERROR },
  resume: { status: 502, code: 'upstream', message: AI_RESUME_ERROR },
  config: { status: 502, code: 'upstream', message: AI_CONFIG_ERROR },
  unavailable: { status: 503, code: 'upstream', message: AI_UNAVAILABLE_ERROR },
  rejected: { status: 502, code: 'upstream', message: AI_GENERIC_ERROR },
  unknown: { status: 500, code: 'upstream', message: AI_GENERIC_ERROR },
};

export function aiFailure(reason: AiFailureReason, retryAfterSeconds: number | null = null): AiFailure {
  return { reason, ...FAILURES[reason], retryAfterSeconds };
}

/** Text of the API's error body, or the SDK message ("400 {...}") as a fallback. */
function apiErrorText(error: APIError): string {
  const body = error.error as { error?: { message?: unknown } } | undefined;
  const inner = body?.error?.message;
  return typeof inner === 'string' ? inner : String(error.message ?? '');
}

/**
 * @param error - Whatever the SDK call (or the stream loop) threw
 * @param context.deadline - The request's deadline: once it has passed, every failure is a
 *   timeout (an abort surfaces as several different SDK errors)
 * @param context.input - What the request carried; only a `pdf` or `photos` request can be
 *   told "your file was refused"
 */
export function classifyAiError(
  error: unknown,
  context: { deadline?: AiDeadline | null; input?: AiRequestInput } = {}
): AiFailure {
  if (error instanceof AiResumeError) {
    const inner = classifyAiError(error.cause, context);
    return inner.reason === 'busy' || inner.reason === 'timeout' ? inner : aiFailure('resume');
  }

  if (context.deadline?.expired() || error instanceof AiDeadlineError) return aiFailure('timeout');
  if (error instanceof APIConnectionTimeoutError || error instanceof APIUserAbortError) return aiFailure('timeout');
  if (error instanceof APIConnectionError) return aiFailure('unavailable');

  if (error instanceof APIError) {
    const type = error.type ?? '';
    const status = error.status;
    const wait = retryAfterMs(error.headers ?? null);
    const retryAfterSeconds = wait == null ? null : Math.max(1, Math.ceil(wait / 1000));

    if (status === 429 || status === 529 || type === 'rate_limit_error' || type === 'overloaded_error') {
      return aiFailure('busy', retryAfterSeconds);
    }
    if (status === 401 || status === 403 || status === 404) return aiFailure('config');

    if (status === 400 || status === 413) {
      const text = apiErrorText(error);
      // A billing 400 is ours to fix, never the user's file.
      if (/credit balance/i.test(text)) return aiFailure('config');
      if (context.input === 'pdf' && /pdf|page|document|password|encrypt|prompt is too long|too large/i.test(text)) {
        return aiFailure('document');
      }
      if (context.input === 'photos' && /image/i.test(text)) return aiFailure('photo');
      // Anything else is our own request (a parameter the model rejects): not the user's fault.
      return aiFailure('rejected');
    }
    if (status !== undefined && status >= 500) return aiFailure('unavailable');
    if (status === undefined && type === 'api_error') return aiFailure('unavailable');
  }

  return aiFailure('unknown');
}

/** Refusal, truncation and unreadable output of a completed call. */
export function aiOutputFailure(kind: 'refusal' | 'truncated' | 'invalid'): AiFailure {
  return aiFailure(kind);
}

/** One log line per failure: route, reason, the API's status/type and request id. */
export function logAiFailure(route: AiRouteName, failure: AiFailure, error?: unknown): void {
  const api = error instanceof AiResumeError ? error.cause : error;
  console.error(`[ai-error] ${route} ${failure.reason}`, {
    status: api instanceof APIError ? api.status ?? null : null,
    type: api instanceof APIError ? api.type ?? null : null,
    requestId: api instanceof APIError ? api.requestID ?? null : null,
    continuations: error instanceof AiResumeError ? error.continuations : null,
    message: error instanceof Error ? error.message : null,
  });
}

export function aiErrorBody(failure: AiFailure): { error: string; code: AiStreamErrorCode } {
  return { error: failure.message, code: failure.code };
}

/** JSON answer of a small route. */
export function aiErrorResponse(failure: AiFailure): NextResponse {
  return NextResponse.json(aiErrorBody(failure), {
    status: failure.status,
    ...(failure.retryAfterSeconds != null ? { headers: { 'Retry-After': String(failure.retryAfterSeconds) } } : {}),
  });
}

/** Terminal line of an NDJSON route. */
export function toAiErrorEvent(failure: AiFailure): AiErrorEvent {
  return { type: 'error', code: failure.code, message: failure.message };
}
```

**`src/lib/api/ai-structured-output.ts`**

```ts
import { isRefusal, isTruncated } from '@/lib/utils/claude-blocks';

/**
 * Reads the answer of a `json_schema` call (suggest-category, estimate-calories,
 * reorganize-recipe) in the one safe order: refusal, then truncation, then the parse.
 *
 * WHY THE ORDER IS THE POINT:
 * The schema guarantees the shape only of an answer that FINISHED. A refusal arrives on 200
 * with no text; a `max_tokens` stop (adaptive thinking counts inside `max_tokens`) leaves an
 * empty string or half an object. Parsing first turns both into a SyntaxError and a generic
 * 500, indistinguishable from a real fault.
 */
export type StructuredOutput =
  | { kind: 'ok'; value: unknown }
  | { kind: 'refusal' }
  | { kind: 'truncated' }
  | { kind: 'invalid' };

export function readStructuredOutput(message: {
  stop_reason: string | null;
  content: ReadonlyArray<{ type: string }>;
}): StructuredOutput {
  if (isRefusal(message.stop_reason)) return { kind: 'refusal' };
  if (isTruncated(message.stop_reason)) return { kind: 'truncated' };

  // One text block in practice; joined without a separator so a split can never land a
  // newline inside a JSON string.
  const text = message.content
    .filter((block): block is { type: 'text'; text: string } => block.type === 'text' && typeof (block as { text?: unknown }).text === 'string')
    .map(block => block.text)
    .join('')
    .trim();

  if (!text) return { kind: 'invalid' };
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? { kind: 'ok', value } : { kind: 'invalid' };
  } catch {
    return { kind: 'invalid' };
  }
}
```

**`src/lib/utils/read-ai-stream.ts`** — replaces 02's private `readHttpError` (same file, same imports):

```ts
const SERVER_CODES: readonly AiStreamErrorCode[] = ['truncated', 'refusal', 'upstream', 'invalid'];

/**
 * Turns a non-ok response of ANY AI route (NDJSON or JSON) into an AiStreamError with an
 * Italian message: the route's own `{ error, code }` when the body is ours, otherwise the
 * status's message (the platform's 502/504 pages are text or HTML).
 *
 * The server's `code` is kept when present (a 422 refusal stays `refusal`), so a caller can
 * branch on it; without a body code the error is `http`.
 */
export async function readAiHttpError(response: Response): Promise<AiStreamError> {
  let text = '';
  try {
    text = await response.text();
  } catch {
    // Body unreadable: the status alone decides the message.
  }
  try {
    const body = JSON.parse(text) as { error?: unknown; code?: unknown };
    if (typeof body?.error === 'string' && body.error.trim()) {
      const code = SERVER_CODES.includes(body.code as AiStreamErrorCode) ? (body.code as AiStreamErrorCode) : 'http';
      return new AiStreamError(body.error, code, response.status);
    }
  } catch {
    // Not our JSON: fall through.
  }
  return new AiStreamError(httpErrorMessage(response.status), 'http', response.status);
}
```

**`e2e/support/fake-anthropic.mjs`**

```js
/**
 * A fake Anthropic Messages API for the browser suite and for guided tests.
 *
 * WHY: the suite must never reach Anthropic (no key, no cost), yet the AI routes' failure
 * paths — rate limit, overload, truncated or refused answers — only exist behind a real SDK
 * call. `e2e/run.mjs` points the app's SDK here (`ANTHROPIC_BASE_URL`), so the routes run
 * their real client, retries and middleware against answers we choose.
 *
 * The scenario is picked by a decoy word anywhere in the request body (a recipe title is
 * enough); without one the answer is a valid reply shaped by the request's json_schema.
 * Plain `.mjs` without `import.meta`, so a Playwright TypeScript spec and a throwaway
 * guided-test script can both import it.
 */
import http from 'node:http';
import { FAKE_ANTHROPIC_PORT } from './demo-project.mjs';

export const FAKE_SCENARIOS = {
  rateLimited: 'fenicottero-occupato', // 429, Retry-After 120 s
  overloaded: 'fenicottero-sovraccarico', // 529, no Retry-After
  truncated: 'fenicottero-troncata', // 200, stop_reason max_tokens, half a JSON
  refused: 'fenicottero-rifiuto', // 200, stop_reason refusal, no content
};

const VALID_BY_SCHEMA = {
  totalCalories: { totalCalories: 2000, totalWeightGrams: 1000, totalMacros: { proteinGrams: 60, carbsGrams: 250, fatGrams: 80 }, confidence: 'media' },
  categories: { categories: ['Primi piatti'], season: 'tutte_stagioni' },
  reorganizable: { reorganizable: false, ingredientSections: [], stepSections: [] },
};

function message(content, stopReason) {
  return {
    id: 'msg_fake', type: 'message', role: 'assistant', model: 'fake',
    content, stop_reason: stopReason, stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 10 },
  };
}

function errorBody(type, text) {
  return JSON.stringify({ type: 'error', error: { type, message: text } });
}

/**
 * Pure: the answer to one request body. Exported so a unit run can check the scenarios
 * without opening a port.
 */
export function fakeAnthropicAnswer(rawBody) {
  const json = { 'content-type': 'application/json', 'request-id': 'req_fake' };
  if (rawBody.includes(FAKE_SCENARIOS.rateLimited)) {
    return { status: 429, headers: { ...json, 'retry-after': '120' }, body: errorBody('rate_limit_error', 'fake rate limit') };
  }
  if (rawBody.includes(FAKE_SCENARIOS.overloaded)) {
    return { status: 529, headers: json, body: errorBody('overloaded_error', 'Overloaded') };
  }
  if (rawBody.includes(FAKE_SCENARIOS.truncated)) {
    return { status: 200, headers: json, body: JSON.stringify(message([{ type: 'text', text: '{"totalCalories":12' }], 'max_tokens')) };
  }
  if (rawBody.includes(FAKE_SCENARIOS.refused)) {
    return { status: 200, headers: json, body: JSON.stringify(message([], 'refusal')) };
  }
  let properties = {};
  try {
    properties = JSON.parse(rawBody)?.output_config?.format?.schema?.properties ?? {};
  } catch {
    // not JSON: falls to the 400 below
  }
  const key = Object.keys(VALID_BY_SCHEMA).find(name => name in properties);
  if (!key) return { status: 400, headers: json, body: errorBody('invalid_request_error', 'fake: unknown request shape') };
  return { status: 200, headers: json, body: JSON.stringify(message([{ type: 'text', text: JSON.stringify(VALID_BY_SCHEMA[key]) }], 'end_turn')) };
}

/** Starts the fake on the suite's port. `hits(word)` counts requests carrying a decoy word. */
export function startFakeAnthropic(port = FAKE_ANTHROPIC_PORT) {
  const bodies = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      bodies.push(raw);
      const answer = fakeAnthropicAnswer(raw);
      res.writeHead(answer.status, answer.headers);
      res.end(answer.body);
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () =>
      resolve({
        hits: word => bodies.filter(raw => raw.includes(word)).length,
        close: () => new Promise(done => server.close(() => done())),
      })
    );
  });
}
```

---

## 5. Constraints and traps

- **CLAUDE.md "AI model and prompts": no `temperature`/`top_p`/`top_k`/`budget_tokens`, no `thinking: disabled`, no forced `tool_choice` on Sonnet 5.5.** Here this means: the route edits touch `max_tokens` only; `thinking: adaptive` and `effort: 'low'` stay as they are.
- **AGENTS.md :356, size `max_tokens` for thinking.** Here this means the new ceilings are the prevention and `readStructuredOutput` is the detection; both are needed.
- **SDK non-streaming guard.** Here this means 16000 on reorganize is safe with or without the guard; any future ceiling above 21,333 on a non-streaming route must move it to streaming (an explicit `timeout` hides the SDK's error).
- **Middleware errors are not retried; abort errors are.** Here this means the pre-attempt check throws `AiDeadlineError` (propagates as is) and the in-flight abort is classified by the deadline, not by the error class (a stalled body surfaces as `APIUserAbortError`, a hung fetch as `AiDeadlineError` or `APIConnectionTimeoutError`). The client-gone signal (A15) needs the same pre-attempt check: an aborted fetch is retried by the SDK, whose own signal is still live.
- **`retryRequest` sleep ignores signals** (`client.js:751`). Here this means the only safe cap is refusing the retry before the sleep: never rely on aborting during it.
- **`MessageStream` adds a message only on `message_stop`** (`lib/MessageStream.js:407-409`). Here this means an aborted stream can never be mistaken for a short complete answer.
- **Next segment config is static.** Here this means `export const maxDuration = 300` literally in each of the three small routes' `route.ts`, never `= AI_ROUTE_MAX_DURATION_S`; the Jest config test compares the two.
- **Jest uses `next/jest` (loads `.env*`) and jsdom.** Here this means each route test starts with `/** @jest-environment node */`, mocks `@/lib/api/require-user`, sets `process.env.ANTHROPIC_API_KEY = 'test-key-not-real'` and mocks `@anthropic-ai/sdk`'s default export only (error classes stay real, via `jest.requireActual`), so a broken mock can never spend.
- **"Never persist `undefined`"** does not apply (no write), but the hook keeps writing only fields it has (fill-the-gaps, CLAUDE.md "Nutrition").
- **WORKFLOW: series labels never in code.** Here this means test names describe behaviour ("should answer 503 with Retry-After when the API rate-limits for two minutes"), no ids.
- **AGENTS.md :43, refusal on HTTP 200.** Here this means refusal is read from `stop_reason` before any content, in `readStructuredOutput` and in 01/02's paths; the 422 is now exercised by route tests and E2E.
- **Self-hosted Docker has no 300 s ceiling.** Here this means the deadlines still apply there (same code); a 270 s chat is the longest anywhere.
- **The fake must not be reachable in production.** Here this means only `e2e/run.mjs` sets `ANTHROPIC_BASE_URL`; production env never has it (rollout step checks).

---

## 6. Tests

Each test is listed with the mutation that turns it red.

**Jest, pure (node environment)**

`src/lib/api/ai-transport.test.ts` (new; real SDK). Tests 1-5, 7 and 9 build the client through `createAiClient`, with `jest.spyOn(globalThis, 'fetch')` installed before the call (the SDK reads the global fetch in its constructor, `client.js:111`), restored in `afterEach`. Test 6 builds `new Anthropic({ apiKey: 'test-key-not-real', timeout: 600_000, maxRetries: 2, middleware: [aiDeadlineMiddleware(deadline)], fetch })` by hand, so the SDK's own timeout cannot hide the middleware:
1. "should give up at once when the API asks to wait two minutes" — 429 `retry-after: 120` → rejects `RateLimitError`, 1 fetch call, < 1.5 s. Mutation: drop the `x-should-retry` rewrite → still sleeping at the test timeout (red).
2. "should retry when the requested wait is short" — 429 `retry-after: 1`, then 200 → resolves, 2 calls. Mutation: always set `x-should-retry: false` → 1 call, rejects.
3. "should retry an overload twice with the SDK backoff" — 529 ×3 → 3 calls, status 529. Mutation: `maxRetries: 0` in `createAiClient` → 1 call.
4. "should not retry when the budget left cannot hold a new attempt" — budget 20 s, 529 → 1 call. Mutation: remove the `minAttemptMs` term → 3 calls.
5. "should not start an attempt after the deadline" — budget 0 → `AiDeadlineError`, 0 calls. Mutation: delete the `expired()` check → 1 call.
6. "should abort an attempt that hangs past the deadline" — hand-built client (`timeout: 600_000`), budget 300 ms, fetch that settles only on `init.signal` abort → rejects `AiDeadlineError` in < 2 s, classified `timeout`. Mutation: pass `request` instead of `{ ...request, signal }` → still pending, red at the Jest timeout (prototype: pending at 3,000 ms). Second case, "should stop the attempt when the client goes away": budget 60 s, middleware built with a third signal aborted at 100 ms → rejects `APIUserAbortError` in < 2 s, 1 call. Mutation: leave `abortSignal` out of the merged list → still pending (prototype: pending at 3,000 ms).
7. "should abort a streamed body that stalls past the deadline" — SSE `message_start` then silence → `finalMessage()` rejects, `timeout`. Mutation: `timeout: 600_000` and drop the signal merge → never rejects.
8. "should read retry-after in ms, seconds and HTTP date" — Mutation: read `retry-after` before `retry-after-ms` → first case 7000 ≠ 1500 (with both headers set).
9. "should build the client with the route budget" — reorganize → `timeout` 150000, `maxRetries` 2, 1 middleware. Mutation: `timeout: 600_000`.

`src/lib/api/ai-errors.test.ts` (new; real SDK error classes):
10. 429 + `retry-after: 30` → busy, 503, `Retry-After: 30`, body `{ error: AI_UNAVAILABLE_ERROR, code: 'upstream' }`. Mutation: map 429 to `unavailable` without the header → header null.
11. 529 → busy; mid-stream `APIError(undefined, …, 'overloaded_error')` → busy. Mutation: test `status === 529` only → mid-stream case is `unknown`.
12. 400 "The PDF specified was not valid." on `pdf` → document 422; same on `text` → rejected 502. Mutation: drop the `input === 'pdf'` condition → text case red.
13. credit balance 400 («Your credit balance is too low to access the Anthropic API.») on `pdf` → config. Mutation: delete the credit line → rejected (the message does not match the PDF regex).
14. `temperature` 400 on `pdf` → rejected. Mutation: regex gains `|not supported` → document.
15. image 400 on `photos` → photo. Mutation: delete the photo line → rejected.
16. 401 and 404 → config. Mutation: remove the line → unknown.
17. 500 → unavailable 503; `APIConnectionError` → unavailable; `APIConnectionTimeoutError` → timeout 504. Mutation: swap the two `instanceof` lines (timeout is a subclass of connection error) → timeout case reads unavailable.
18. any error after an expired deadline → timeout. Mutation: drop the `deadline.expired()` test → `TypeError('terminated')` is unknown.
19. `AiResumeError(500)` → resume 502 `AI_RESUME_ERROR`; `AiResumeError(529)` → busy. Mutation: return `resume` unconditionally → second case red.
20. plain `Error` → unknown 500 generic; `logAiFailure` prints `[ai-error] <route> <reason>` with `requestId`. Mutation: log `failure.message` only → assertion on `requestId` red.

`src/lib/api/ai-structured-output.test.ts` (new):
21. refusal with empty content → refusal. Mutation: parse first → invalid.
22. `max_tokens` with a half object → truncated; `max_tokens` with a parsable object → truncated. Mutation: check `isTruncated` only on parse failure → second case ok.
23. `end_turn` empty → invalid; `not json` → invalid; `[1]` → invalid. Mutation: accept arrays → third case ok.
24. thinking block, then text split inside a string (`'{"a":"x'`, `'y"}'`) → ok `{ a: 'xy' }`. Mutation: join with `'\n'` → `'x\ny'`.

`src/lib/utils/read-ai-stream.test.ts` (02's file, new cases):
25. our JSON 422 `{ error, code: 'refusal' }` → message kept, `code: 'refusal'`. Mutation: always `'http'`.
26. text 504 `FUNCTION_INVOCATION_TIMEOUT` → `AI_TIMEOUT_ERROR`, `'http'`. Mutation: return the raw text.
27. `{ error: 'x', code: 'quota' }` 401 → message `'x'`, code `'http'`. Mutation: accept any string as code → `'quota'`.

`src/lib/api/claude-stream-loop.test.ts` (01's file, new cases):
28. paused, then resume throws 529 → `AiResumeError` with `cause` and `continuations: 0`. Mutation: remove the try → raw 529 thrown.
29. first call throws → that error as is. Mutation: wrap the first call too → `AiResumeError`.
30. a completed call logs `[ai-usage] <label>` with an object holding `stopReason: 'end_turn'`. Mutation: log `response.usage` alone → no `stopReason`.

**Jest, route handlers (node environment, SDK default export mocked, error classes real)**

`src/app/api/estimate-calories/route.test.ts`, `suggest-category/route.test.ts`, `reorganize-recipe/route.test.ts` (new, same six cases each):
31. refusal → 422 `{ error: AI_REFUSAL_ERROR, code: 'refusal' }` and `[ai-error] <route> refusal`. Mutation: delete the `output.kind !== 'ok'` branch → 500.
32. `max_tokens` → 502 `code: 'truncated'`. Mutation: `readStructuredOutput` replaced by `JSON.parse` → 500.
33. mocked `create` rejects `RateLimitError` with `retry-after: 45` → 503, `Retry-After: 45`, no `details` key. Mutation: keep the old catch → 500 with `details`.
34. valid answer → 200 with today's body (estimate: the `deriveNutritionPerServing` fields; suggest: categories/season; reorganize: the sanitized proposal), and `console.info` called with `[ai-usage] <route>` and an object holding `stopReason` and `requestId`. Mutation: drop the domain step → body shape red; log `response.usage` alone → red.
35. `max_tokens` sent: 6000 / 4000 / 16000 (AC7). Mutation: restore 1400/1200/3000.
36. `ANTHROPIC_API_KEY` deleted for the test → 502 `{ error: AI_CONFIG_ERROR, code: 'upstream' }`. Mutation: restore today's 500 block → status 500.

`src/app/api/ai-routes-config.test.ts` (new):
37. each of the three small route modules (suggest-category, estimate-calories, reorganize-recipe) exports `maxDuration === AI_ROUTE_MAX_DURATION_S`. Mutation: remove the export from one of them.
38. each route source contains `createAiClient(` once and no `new Anthropic(`, and no `'API key di Anthropic non configurata'`. Mutation: revert one route to `new Anthropic({ apiKey })`.

**Jest, hook (jsdom, renderHook)** — the repo's first hook test (no `renderHook` in `src` today).

`src/lib/hooks/useEstimateNutrition.test.tsx` (new): mocks `@/lib/hooks/useAuth` (returns `{ user: { uid: 'u-test' } }`, invented), `requestNutritionEstimate` (partial mock of `@/lib/utils/recipe-parser`), `updateRecipe`, `react-hot-toast`; `renderHook` wrapper is a `QueryClientProvider` around a `new QueryClient({ defaultOptions: { mutations: { retry: false } } })`:
39. rejects with `AiStreamError(AI_REFUSAL_ERROR, 'refusal', 422)` → `toast.error(AI_REFUSAL_ERROR)`, no «Ingredienti troppo vaghi». Mutation: swallow errors to `null` → vague toast.
40. no servings → servings toast, `requestNutritionEstimate` not called. Mutation: drop the guard → called.
41. success with all nulls → «Ingredienti troppo vaghi…». Mutation: treat it as error → red.

`src/lib/utils/recipe-parser.test.ts` (created again here: 02 deleted the file with the markdown parser, 02 § 4.7; it opens with the `jest.mock('@/lib/firebase/client-auth', () => ({ getFirebaseAuthHeader: jest.fn(async () => ({})) }))` of today's lines 1-3):
42. `getAISectionProposalForRecipe` on 422 `{ error: AI_REFUSAL_ERROR }` → `{ reorganized: 'error', message: AI_REFUSAL_ERROR }`. Mutation: drop `message`.
43. `getAINutritionEstimateForRecipe` on 503 → `null` (no throw). Mutation: wrapper without `.catch` → rejects.
44. `requestNutritionEstimate` with the header mock rejecting → rejects `AiStreamError` with `code: 'network'` and `AI_NETWORK_ERROR`, `fetch` not called. Mutation: read the header outside the `try` → rejects with the raw `Error`.

**E2E** — `e2e/ai-routes.spec.ts` (existing; `beforeAll` starts `startFakeAnthropic()`, `afterAll` closes it; one user from `createTestUser`, token from `idTokenFor` in `e2e/support/backend.ts`). Each asserts HTTP status, headers, JSON body and the fake's hit count:
45. estimate-calories, title «Ornitorinco al forno» → 200 with `caloriesPerServing`, `hits` 1. Mutation: the fake answers 500 to every request → 503 instead of 200.
46. title `fenicottero-occupato` → 503, `Retry-After: 120`, `hits === 1`. Mutation: remove the middleware from `createAiClient` → route still waiting when Playwright's 30 s request timeout fires.
47. title `fenicottero-sovraccarico` → 503, `hits === 3`. Mutation: `maxRetries: 0` → 1.
48. title `fenicottero-troncata` → 502 `code: 'truncated'`. Mutation: parse before `isTruncated` → 502 `invalid`.
49. title `fenicottero-rifiuto` on reorganize-recipe → 422 `code: 'refusal'`. Mutation: delete the refusal branch → 502 invalid.
50. suggest-category, title «Ornitorinco al forno» → 200 with `suggestion: { categoryNames: ['Primi piatti'], season: 'tutte_stagioni' }` (the fake's `categories` answer), `hits` 1. Mutation: the route stops sending `output_config.format` → the fake answers 400 «unknown request shape» → 502 `rejected` instead of 200.
The 401/400 tests stay unchanged. Measure for WORKFLOW § 3: the suite was 68 s / 17 tests on 2026-12-06; expected +6 tests, +5 s (the 529 case costs ~1.5 s of SDK backoff).

---

## 7. Guided verification

Fixtures (throwaway script in `e2e/scratch/`, deleted at close): user `collaudo-ai@example.test`; recipes «Ornitorinco al forno» (4 servings, 8 ingredients), «Zuppa senza porzioni» (servings missing), «Pasticcio fenicottero-rifiuto» (12 ingredients, flat), «Ornitorinco fenicottero-occupato» (4 servings), «Ornitorinco fenicottero-troncata» (4 servings). Emulators plus `next dev`, both started by the same script together with `startFakeAnthropic()`. For phases A, C1-C4, D and F the script sets in the child environment `ANTHROPIC_BASE_URL` to the fake **and** `ANTHROPIC_API_KEY=collaudo-not-a-key`: Next never overrides a variable already in `process.env` with `.env.local`, so the real key is never loaded, and a missing base URL fails closed (401 from the real API → 502 config, no spend). Before A, and again after the restart on the fake that closes C0, the script calls the estimate route once on «Ornitorinco al forno» and stops unless `hits('Ornitorinco')` grew by exactly 1. Windows opened with `node scripts/collaudo-finestre.mjs --email=… --password=… --url=/ricette/<id>`; credentials stay in the script, never dictated. The fake does not answer format's stream, so the assistant preview is outside this test (A14).

- **A — Invariance.** Expected first: the estimate route on «Ornitorinco al forno» answers 200 with `caloriesPerServing`, `servingWeightGrams` and `macrosPerServing` (the fake's totals divided by 4 servings); after tour item 1 the script reads Firestore and the recipe holds the same three fields; reorganize on the same recipe answers 200 `{ success: true, reorganized: false }` (the fake answers `reorganizable: false`) and `ingredients[].section` is unchanged (Firestore read). The assistant preview's silent enrichment is not checked here: it stays with the automated tests (Jest test 43 and 01's `e2e/ai-assistant.spec.ts`, green in the `npm run test:e2e` run of section 6), A14.
- **B — Context change.** Expected first: the fake is the upstream that answers. Before A the script calls the estimate route once on «Ornitorinco al forno» and goes on only if `hits('Ornitorinco')` grew by exactly 1; the same check runs again after the restart on the fake that closes C0. During C0 the opposite holds: the two answers carry a real `requestId` (not `req_fake`) in their `[ai-usage]` lines.
- **C — New behaviour.**
  - **C0 — Real thinking budgets (D61: 2 real calls; the session announces each one in chat before launching it).** First the script stops `next dev` and restarts it with the two emulator hosts and `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true` only, without `ANTHROPIC_BASE_URL` and without overriding `ANTHROPIC_API_KEY`, so the dev server reads the real key from `.env.local` (as 02's guided test does). Two invented recipes are seeded on the same user: «Lasagne fenicottero» (60 ingredients and 20 steps for three components, ragù, besciamella and sfoglia, saved flat) and «Minestrone ornitorinco» (4 servings, 25 ingredients). The script sends exactly two route requests and never repeats one: reorganize on the lasagne, estimate on the minestrone. Expected first: both 200; the lasagne's answer is `{ success: true, reorganized: true }` with `ingredientSections`/`stepSections` keyed on its existing ids; the minestrone's answer carries `caloriesPerServing`; the dev-server log shows two `[ai-usage]` lines with `stopReason: 'end_turn'` and `output_tokens` below 16000 (reorganize) and 6000 (estimate). The figures go into the guided-testing record. A 529 retried by the SDK is not billed; a 503 or 504 answer is recorded as such and not retried. Then the script stops `next dev` and restarts it on the fake (`ANTHROPIC_BASE_URL` plus `ANTHROPIC_API_KEY=collaudo-not-a-key`) for the rest of C, D and F.
  Expected first for C1-C4, each with the HTTP status read by the script and the fake's `hits`:
  - C1 refusal: reorganize on «Pasticcio fenicottero-rifiuto» → 422 `{ error: AI_REFUSAL_ERROR, code: 'refusal' }`, `hits` 1, `ingredients[].section` unchanged (Firestore read);
  - C2 busy: estimate on «Ornitorinco fenicottero-occupato» → 503, `Retry-After: 120`, answered in < 1.5 s, `hits` 1;
  - C3 missing servings: the hook path on «Zuppa senza porzioni» makes no request (`hits('Zuppa') === 0`) and the recipe is unchanged (Firestore read);
  - C4 truncation: estimate on «Ornitorinco fenicottero-troncata» → 502 `code: 'truncated'`, `hits` 1, recipe unchanged (Firestore read).
- **D — Under the UI.** Expected first: the three small routes called directly with the fixture's ID token answer the bodies above with exactly the keys `error` and `code` (no `details`); the dev-server log holds one `[ai-error] estimate-calories busy` with `requestId: 'req_fake'`, and `[ai-usage]` lines carry `stopReason` and `requestId`.
- **E — Negative cases.** Expected first: the three small routes without a token answer 401, and with a token and an empty body 400, as today (`e2e/ai-routes.spec.ts`, unchanged tests, green in the `npm run test:e2e` run of section 6). These routes read no stored document (the recipe travels in the request body), so no owner/intruder pair applies.
- **F — Guided tour** (at the owner's go, fixtures alive; the assistant opens one window per item, desktop unless stated):
  1. `/ricette/<id of «Ornitorinco al forno»>`, «Stima valori nutrizionali»: kcal, weight and macros appear as before. Bug: an error toast, or a field missing.
  2. `/ricette/<id of «Pasticcio fenicottero-rifiuto»>`, «Organizza in sezioni»: toast «L'assistente AI non ha potuto elaborare questa richiesta. Prova a riformularla.». Bug: «Impossibile organizzare la ricetta in questo momento.».
  3. `/ricette/<id of «Ornitorinco fenicottero-occupato»>`, «Stima valori nutrizionali»: within about a second, «Il servizio AI non è disponibile in questo momento. Riprova tra qualche minuto.». Bug: «Ingredienti troppo vaghi…», or a spinner that lasts.
  4. `/ricette/<id of «Zuppa senza porzioni»>`, «Stima valori nutrizionali»: «Imposta il numero di porzioni della ricetta per stimare i valori nutrizionali.». Bug: «Ingredienti troppo vaghi…».
  5. Item 3 again at `--width=390` (phone): the toast readable and not covered by the bottom navigation. Bug: text cut or hidden.
  Not covered by the tour: the assistant preview (format's stream; automated tests, A14), the PDF and photo messages (Jest only), real thinking budgets (C0).
- **G — Restore.** The script deletes the user and its documents, stops the fake, the dev server and the emulators; `e2e/scratch/` emptied; the window count is zero.

---

## 8. Rollout

- Firestore: no rules or indexes.
- Env vars: none new in production. `ANTHROPIC_BASE_URL` exists only in `e2e/run.mjs` and in the guided test's throwaway script.
- Order: one PR, after 01 and 02 (01 ships `"fluid": true`; this spec does not touch `vercel.json`).
- Owner-only steps, one per line, with expected outcome:
  1. Vercel → Project → Settings → Environment Variables: no `ANTHROPIC_BASE_URL` in Production or Preview. Expected: absent.
  2. Vercel → Deployment → Functions, after the deploy: `/api/suggest-category`, `/api/estimate-calories` and `/api/reorganize-recipe` list «Max Duration 300s». Expected: 300s on all three.
- Closing measurement: the two real calls of section 7 (C0) recorded at the guided test's close; then, for a week of real use, no Vercel `FUNCTION_INVOCATION_TIMEOUT` on `/api/*` and every AI failure with an `[ai-error]` line, both read by the owner in the Vercel logs (Logs tab, search `[ai-error]` and `FUNCTION_INVOCATION_TIMEOUT`).

---

## 9. Documentation

Deltas are net, per document.

- **CLAUDE.md** (net ≈ +120): bullet +360; the Recent Changes entry ≈ 550 replaces 02's ≈ 860 (−310); Guided tests closed +170 for the new line, −100 for the «2026-09-15 — Complete nutrition» line that goes (+70).
  - "AI model and prompts" gains one bullet (net ≈ +360): «Every AI route builds its client with `createAiClient()` under `startAiDeadline()` (`lib/api/ai-transport.ts`) and exports a literal `maxDuration = 300`; failures go through `classifyAiError()` (`lib/api/ai-errors.ts`), never with `details`; the three small routes read their output with `readStructuredOutput()`. Rules in AGENTS.md «AI transport and errors».» Nothing else outside the two blocks below.
  - "Recent Changes": this spec's dated entry (≈ 550 characters: transport budget and retries, one error table, small-route truncation and ceilings, the fake Anthropic in the browser suite, the two real calls of D61) replaces 02's entry; the block keeps one entry.
  - "Guided tests closed": one line for this guided test (≈ 170 characters); the bottom (oldest) of the eight lines 02 leaves, «2026-09-15 — Complete nutrition», goes, its record stays in `doc/guide/guided-testing.md`.
- **AGENTS.md** (net ≈ +1,230):
  - New §"AI transport and errors" (+1,060; new section: no existing row covers transport): per-route deadline (`AI_ROUTE_DEADLINE_MS`) started on the first line of `POST`; the middleware marks a retryable answer final with `x-should-retry: false` when the wait exceeds 20 s or would leave under 15 s; the SDK's retry sleep ignores aborts, so the cap acts before the sleep; `maxDuration` is a literal in each route file; the reason → status/code/message table lives in `ai-errors.ts`; every `[ai-usage]` line is `{ stopReason, ...usage }` (plus `requestId` on the small routes); the streamed routes pass `run`'s signal to `createAiClient`, so a client that leaves stops the paid attempt; and the sentence moved from :356 below.
  - Row :92 `pause_turn`, starting from the text spec 02 leaves (its whole final row is quoted in spec 02 § 9, fix cell ending «Pinned by `claude-stream-loop.test.ts` (one pause, two in a row, cap 0)»): the fix cell gains «a failed resume throws `AiResumeError` and logs the spent usage (`[ai-usage] <label> (resume failed)`)» (+110).
  - §7 :356 «Model» paragraph, starting from the text spec 02 leaves (the whole final paragraph is quoted in spec 02 § 9; 01 and 02 add the streamed-routes sentence and rewrite the last one, and keep today's two sentences this spec edits): the sentence «Thinking tokens count within `max_tokens`: size it for thinking plus the reply on the `json_schema` routes, where a truncated output fails the parse.» gains «; the three small routes read the output with `readStructuredOutput()` (refusal → `max_tokens` → parse)» (+100). The sentence «The effort levels were recalibrated between Sonnet 5 and 5.5 and were carried over without a sweep: the `[ai-usage]` log lines are the baseline if cost or latency moves.», still present after 02, moves into the new section (−190 here, +190 inside the new section's +1,060).
  - Row «Non-streaming call refused for a large `max_tokens`», starting from the text spec 01 leaves (02 does not touch it): the fix cell gains «; an explicit `timeout` (every route, through `createAiClient`) skips that check, so a non-streaming route above 21,333 tokens moves to streaming» (+150).
- **doc/guide/guided-testing.md** (net ≈ +1,600): `:153-155` (credit balance as a 500) rewritten to «now a 502 `config` with an `[ai-error]` line» (+40); the parenthesis of `:159` «(the 422 branch is covered by the `isRefusal` unit tests only)» rewritten to «(the 422 branch is now covered by route tests and the browser suite)» (+20); new "Fake Anthropic" paragraph: decoy words, port, never in production, the preview left to `page.route` fulfils (+450); this spec's guided test record at close, the two real calls included (+1,100).
- **WORKFLOW.md § 3** (net ≈ 0): the «Browser tests:» line keeps its shape; run time, date and test count updated in place.
- **README.md** (net ≈ +100): :1195, starting from the text spec 01 leaves («Recipe import from text or PDF runs up to 300 s (Hobby with Fluid compute)»), becomes «AI routes run up to 300 s (Hobby with Fluid compute)»; :1921 «Increase function timeout (Vercel Pro only)» replaced by «AI routes already run up to 300 s, the Hobby maximum: a longer job is a smaller PDF».
- **Draft Release Temp.md** (net ≈ +300): one "Bug Fixes" line: AI errors now say what happened (service busy, PDF not accepted, answer interrupted, too slow) instead of a generic error; the nutrition estimate no longer blames the ingredients when the service fails.
- Code comments: suggest-category :110/:180 and reorganize :212-213 rewritten (section 4.3); `e2e/ai-routes.spec.ts` docblock :4-7 rewritten (section 4.6); `e2e/run.mjs` :31 comment (section 4.6).

---

## 10. Out of scope

- Cookbook context sent every turn and placed for caching (G1-ai-chat-10) → **04 ai-assistant-page-state** (already in 04's spec).
- Family context in the system prompt (G1-ai-chat-9) → closed by **02** (its AC5: second system block).
- Client-side enrichment pool and caps, one forced token refresh per batch, preview not blocked by enrichment (G3-g3-ai-error-transport-4, -5, -8) → **04 ai-assistant-page-state** (in its AC12).
- Short references instead of UUIDs in reorganize output (fewer tokens, same guarantee only with a remapping layer) → **the next planning session, area "recipe AI assistant"**.
- Per-user allowlist and request caps on the AI routes (D12) → **14 ai-route-access** (`requireAiUser`); this spec's `startAiDeadline` goes before its guard.
- Client retry button honouring `Retry-After` (automatic wait-and-retry) → **the next planning session, area "AI assistant UX"**: today the message tells the person to retry.
- Delivering format/extract's complete recipes as `truncated` when our deadline stops the stream (01 A13, 01 § 10) → **the next planning session, area "recipe AI assistant"** (A16): here the deadline answers `AI_TIMEOUT_ERROR`.
- Streaming the small routes (only needed above 21,333 tokens) → none needed at 16,000; re-opened by whoever raises a ceiling past it (constraint in AGENTS.md).

---

## 11. Contracts and files

Created (full signatures in 4.2, 4.4, 4.6): `src/lib/api/ai-transport.ts` (`createAiClient`, `startAiDeadline`, `AiDeadline`, `AiDeadlineError`, `aiDeadlineMiddleware`, `retryAfterMs`, `AiRouteName`, `AI_ROUTE_DEADLINE_MS`, `AI_ROUTE_MAX_DURATION_S`, `AI_MAX_RETRIES`, `AI_RETRY_LIMITS`); `src/lib/api/ai-errors.ts` (`classifyAiError`, `AiFailure`, `AiFailureReason`, `AiRequestInput`, `AiResumeError`, `aiFailure`, `aiOutputFailure`, `logAiFailure`, `aiErrorBody`, `aiErrorResponse`, `toAiErrorEvent`, five message constants); `src/lib/api/ai-structured-output.ts` (`readStructuredOutput`, `StructuredOutput`); `requestNutritionEstimate` in `recipe-parser.ts`; `e2e/support/fake-anthropic.mjs` and `FAKE_ANTHROPIC_PORT`.

Changed (explicit contract changes):
- 02's `src/lib/utils/read-ai-stream.ts`: private `readHttpError` → exported `readAiHttpError(response): Promise<AiStreamError>`; keeps a valid server `code` instead of always `'http'`.
- 01's `src/lib/api/claude-stream-loop.ts` (used by 02 for the chat): a failed resume throws `AiResumeError`; the `[ai-usage]` lines log `{ stopReason, ...usage }` (signature unchanged).
- `SectionProposalResult` error arm: `{ reorganized: 'error'; message: string }`.
- Small routes' error body: `{ error, code }` (was `{ error, details }`); HTTP statuses per section 4.2.

Used unchanged: from 01 `isTruncated`, `isRefusal`, `AI_REFUSAL_ERROR` (`claude-blocks.ts`); from 02 `AiStreamEvent`, `AiErrorEvent`, `AiStreamErrorCode`, `AiStreamError`, `aiStreamResponse`, `readAiStream`, `httpErrorMessage`, `AI_NETWORK_ERROR`, `AI_INTERRUPTED_ERROR`, `AI_TIMEOUT_ERROR`, `AI_UNAVAILABLE_ERROR`, `AI_GENERIC_ERROR`; from 01 `streamMessageWithToolLoop` (`claude-stream-loop.ts`).

Files touched: `src/lib/api/ai-transport.ts` (new), `src/lib/api/ai-transport.test.ts` (new), `src/lib/api/ai-errors.ts` (new), `src/lib/api/ai-errors.test.ts` (new), `src/lib/api/ai-structured-output.ts` (new), `src/lib/api/ai-structured-output.test.ts` (new), `src/lib/api/claude-stream-loop.ts`, `src/lib/api/claude-stream-loop.test.ts`, `src/lib/utils/read-ai-stream.ts`, `src/lib/utils/read-ai-stream.test.ts`, `src/lib/utils/recipe-parser.ts`, `src/lib/utils/recipe-parser.test.ts` (new again after 02's deletion), `src/lib/hooks/useEstimateNutrition.ts`, `src/lib/hooks/useEstimateNutrition.test.tsx` (new), `src/lib/hooks/useReorganizeRecipe.ts`, `src/app/api/chat-recipe/route.ts`, `src/app/api/format-recipe/route.ts`, `src/app/api/extract-recipes/route.ts`, `src/app/api/suggest-category/route.ts`, `src/app/api/suggest-category/route.test.ts` (new), `src/app/api/estimate-calories/route.ts`, `src/app/api/estimate-calories/route.test.ts` (new), `src/app/api/reorganize-recipe/route.ts`, `src/app/api/reorganize-recipe/route.test.ts` (new), `src/app/api/ai-routes-config.test.ts` (new), `e2e/support/fake-anthropic.mjs` (new), `e2e/support/demo-project.mjs`, `e2e/run.mjs`, `e2e/ai-routes.spec.ts`, `CLAUDE.md`, `AGENTS.md`, `README.md`, `WORKFLOW.md`, `Draft Release Temp.md`, `doc/guide/guided-testing.md`.

---

## 12. Size and model

Size **M**: three new pure modules (already run), six route edits of the same shape, two hooks, one E2E fake. **Opus 5.5 · medium**: it creates a shared contract used by every AI route and changes two of 02's contracts (`readAiHttpError`, the resume error), and it sits on the request budget of the paid API. High is not needed: the SDK behaviour it depends on is pinned by prototypes run against the real SDK 0.110.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **M**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/03-ai-transport-errors.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/03-ai-transport-errors.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
- Il collaudo prevede 2 chiamate vere ad Anthropic, già autorizzate (D61), con richieste
  inventate: annunciale prima di lanciarle; oltre quel numero serve un mio nuovo OK
- A lavoro chiuso e collaudato, nella stessa sessione: la riga Status in testa alla spec e la
  riga della spec 03 nella tabella dell'indice passano a «implemented <data>»
```
