# 27 — No fake empties: server-certified reads and distinct offline, error and empty states

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 01, 04, 06, 08, 09, 10, 12, 13, 15, 17, 21, 22, 23, 24, 25, 26 · **Size**: L · **Model**: Opus 5.5 · medium

Perimeter: the reads half of the «no network» work — server-certified reads and screen states. The writes
half is spec 28.
Line numbers: commit de6e64a, 2026-12-10. This spec starts from the code left by specs 01-26; where an
earlier spec rewrites a function, the name it leaves is cited and that spec is the source.

## 1. The problem today

Common root: «not read» is treated as «empty». Two mechanisms produce it.

- **Firestore resolves the empty cache.** `src/lib/firebase/config.ts:18` uses plain `getFirestore` (memory
  cache, eager GC). Once the SDK goes Offline (no answer for ~10 s, or a failed stream), `getDocs` resolves a
  `fromCache` snapshot, usually empty, instead of rejecting (`@firebase/firestore` 4.7.3,
  `dist/index.esm2017.js:17833-17840`: it rejects only when `source === 'server'`). `getDoc` on a document
  absent from the cache already rejects offline (`:17795-17803`). There are 14 direct reads in `src`: `auth-context.tsx:77`, `:102`;
  `categories.ts:80`; `cooking-history.ts:84`; `cooking-sessions.ts:65`, `:165`; `firestore.ts:73`, `:104`;
  `meal-plans.ts:63`, `:87`, `:106`, `:131`; `pantry.ts:78`; `user-profile.ts:8` (scan run in § 4.2).
- **React Query pauses and screens read `isLoading`.** `providers.tsx:21-30` sets no `networkMode`, so it is
  `'online'`: after a browser `offline` event a query starts with `fetchStatus: 'paused'` and
  `isLoading = isPending && isFetching` is false (`@tanstack/query-core` 5.99.0, `retryer.js:10-11`,
  `queryObserver.js:308-310`). `onlineManager` starts with `#online = true` (`onlineManager.js:4`), so a cold
  start offline does NOT pause: it runs and fails. Both cases need handling.

### G1-family-auth-shell-1 — startup stuck on a blank page (severity: medium)
`src/lib/context/auth-context.tsx`, `AuthProvider`, listener `:74-111`. The async callback has no
`try/catch`: a rejection of `getDoc` (`:77`), `ensureUserProfileDocument` (`:90`),
`initializeDefaultCategories` (`:98`) or the second `getDoc` (`:102`) skips `setLoading(false)` (`:110`).
`protected-route.tsx:21-23` returns `null` while `loading`: a blank page with no header and no way out.
`onAuthStateChanged` does not fire again when the network returns, so only a manual reload recovers. If
`newUserSnap` does not exist (`:103`), `loading` becomes false with `user` null and the user lands on
`/login` without a message.
After spec 13 the listener has a generation guard and calls `seedFirstAccess` (one transaction). A seed
failure there shows a toast and signs out (13 § 3 decision 6, «interim until spec 27»). A rejection of the first
read still leaves `loading` true (13 § 4.4, last paragraph).
A related gap not in the audit: `login/page.tsx:18-22` redirects only when `user` is set. A sign-in whose
profile read fails leaves the person on the login form with no feedback.

### G2-g2-offline-pending-writes-3 — offline plan read taken as «no plan» (severity: medium)
`src/lib/hooks/useShoppingList.ts`, plan query `:168-192`, `hasPlan` `:195`, init `:371-406`.
Today an offline `getMealPlanByWeek` (`meal-plans.ts:131`, `getDocs`) resolves `null`, which is cached as a
success. Init then locks onto localStorage for the whole mount (`stateKeyRef`, `:372`). A failed query gives
`hasPlan = isFetched && data !== null` = true (`:195`): «Il piano corrente non contiene ingredienti».
After spec 06, which removes the init effects and the debounce (06 § 4.5), the persistence half is closed, and so is
the ad-hoc twin (`:337-356`, a failed read initialised to `[]` then written). The read half remains:
- `getMealPlansByWeek` (08) still reads through `getDocs`. In lie-fi it resolves `[]`, so the week looks
  plan-less. `data === null` then sends `commitPlanOp` to the localStorage branch, and the page shows
  «Nessun piano per questa settimana».
- 06's `planError = isError && data === undefined`. A paused query (browser offline) is not an error.
  `hasPlan` is false and `ShoppingListContent.tsx:111-123` shows «Nessun piano per questa settimana».
- 06's two banners do not tell offline from a real error.

### G2-g2-offline-pending-writes-4 — pantry read offline as empty (severity: medium)
`src/lib/hooks/usePantry.ts:19-24`: `const { data: items = [], isLoading } = useQuery(...)`. No `status`,
no `isError`, no `refetch`. `getPantryItems` (`pantry.ts:78`, `getDocs`) resolves `[]` in lie-fi. React
Query caches it as valid for 2 minutes. Consequences:
- `dispensa/page.tsx:184-190`: «Cominciamo dalla tua cucina».
- `AddCheckedToPantrySheet.tsx:61-70` builds the rows once per opening from `pantryItems = []`. Every row
  becomes a creation, and «Salva» (`:142-149`) is enabled. After the batch, «Latte» exists twice instead of
  being incremented.
- `cooking/page.tsx:90`, `:313`: `computePantryDeductions(..., [])` proposes nothing. «Termina cottura»
  finishes silently without deducting. After spec 21, `handleFinishCooking` re-reads the pantry with
  `queryClient.fetchQuery({ …, queryFn: () => getPantryItems(uid), staleTime: 0 })` (21 § 4.8), so the
  cached list no longer feeds the deduction; that fresh read is itself a `getDocs` that resolves `[]` in
  lie-fi, and the cooking then ends without a deduction.
- `useShoppingList.ts:150`: «Hai già in casa» is empty, and departments fall back to the dictionary.

### G2-g2-offline-pending-writes-8 — paused query shown as empty or «not found» (severity: medium)
Browser offline, nothing cached:
- `ricette/[id]/cooking/page.tsx:78-86` reads only `isLoading`/`error`. `recipe` is undefined, so
  `:401-402` shows «Ricetta non trovata o non autorizzata». The same pattern appears in
  `ricette/[id]/page.tsx:52-62` and `ricette/[id]/edit/page.tsx:28-38`. After spec 12, the `!recipe`
  branches render `<RecipeNotFound />` and the error branches stay as they are (12 § 4.7).
- `dispensa/page.tsx:184-190` shows the empty state (see above).
- The list shows «Nessun piano per questa settimana» (see above).
- In lie-fi the recipe error (`cooking/page.tsx:397-399`) is final: `retry: false` (`providers.tsx:28`)
  and there is no «Riprova».
- The cooking session lookup swallows errors (`cooking/page.tsx:173-175`) and stays in setup with «Avvia»
  enabled (`:475-482`). A tap then creates a second session next to the one that could not be read.
  After spec 25 the button is `disabled={isStarting || isCheckingSession}`, but 25 leaves the `catch` as
  it is («spec 27 owns the error state») and its `finally` sets `isCheckingSession(false)`: after a failed
  lookup «Avvia» is enabled again with no message.

Same class, measured for the indirect readers:
- `useRecipes.ts:33-48`: `loading` is false and `error` null while paused. `ricette/page.tsx` shows an empty
  cookbook; when `error` is set it shows its own red banner (`ricette/page.tsx:167-181`, `tone="danger"`,
  «Impossibile caricare le ricette»), the same tone for no network and for a real failure. On the planner, 08's `getRecipesAvailability` reads `'empty'`: «Il ricettario è vuoto».
- 17's `useCategories` returns `isLoading`/`isError` straight from React Query. Paused means false/false,
  so «Categorie» shows an empty list.
- Planner: 08 shows an init error with «Riprova» (`loadStatus 'error'`). Today's `getDocs` in lie-fi resolves
  `[]`, so that error never fires: the empty setup appears instead. The week arrows
  (`pianificatore/page.tsx:314-331`) `await loadPlanForWeek` with no catch. Once reads reject, every arrow
  tap offline is an unhandled rejection, and `setupWeekStartDate` has already moved.
- `categories.ts:226` `createCategoryIfNotExists` reads through `getUserCategories`. In lie-fi it sees no
  categories and queues duplicate creations from the AI save paths (`assistente-ai/page.tsx:367`,
  `useMealPlanner.ts:631`).
- `CookableSuggestions` on unread recipes: `CookableSuggestions.tsx:63` returns `null` with nothing
  cookable. The 08 handoff is display-only, so no change is needed here.

---

## 2. Goal and acceptance criteria

Principle: data the server did not answer is an error, never an empty result. A screen shows one of four
states — loading, offline, error, ready — and only «ready» may render an empty state.

- **AC1** — No `getDocs`/`getDoc`/`get*FromCache`/`get*FromServer` call in `src` outside
  `lib/firebase/server-read.ts` (test files excepted). Proof: `read-gate.test.ts` «should read Firestore only
  through readQuery and readDoc».
- **AC2** — `readQuery`/`readDoc` resolve only with a server answer. Without one they reject: the SDK's
  `unavailable`, or `OfflineReadError` after 15 s. `permission-denied` passes through unchanged. Proof:
  `server-read.test.ts` (4 tests).
- **AC3** — `queryView` maps every React Query state as in the § 4.2 table. Proof: `query-view.test.ts`.
- **AC4** — Startup with an unreadable profile shows a full-page banner with «Riprova» and «Esci», and never
  redirects to `/login`. «Riprova», or a browser `online` event, re-runs the whole sync, first access
  included. A failed first access keeps the account (no sign-out). Proof: `auth-context.test.tsx` (4 new
  tests, 7 in the file), `protected-route.test.tsx` (2), E2E `offline.spec.ts` › «should offer Riprova
  instead of the login when the profile cannot be read at startup» (URL stays `/ricette`; Firestore:
  `users/{uid}` deep-equal to the seed).
- **AC5** — A sign-in that ends in `authError` leaves the login/register page for the shell banner. Proof:
  `login/page.test.tsx` «should hand an unreadable profile to the shell banner».
- **AC6** — `usePantry` exposes `status`, `isSuccess` and `refetch`. A paused read reports `'offline'` with
  `isSuccess` false. Proof: `usePantry.test.tsx` (2 tests).
- **AC7** — Dispensa: offline/error shows `QueryStateBanner`, never «Cominciamo dalla tua cucina». The empty
  state, the count and the desktop sidebar render only when `ready`; «Avvisi» is disabled until then. Proof: `dispensa/page.test.tsx` (2
  added), E2E «should show the pantry as unreadable, not empty, without network» (Firestore: the one seeded
  entry unchanged).
- **AC8** — «Aggiungi alla dispensa»: no row exists, so «Salva» is disabled, until the pantry is read. The
  rows are built when it is read, so an existing entry becomes an increment, never a creation. Rows of an
  earlier opening never show again. Proof: 21's `AddCheckedToPantrySheet.test.tsx` (3 added).
- **AC9** — Shopping list: `planState` ∈ loading/offline/error/none/ready, plus `adHocState`. The plan
  banner distinguishes offline from error; with the plan unread, the week's rows and «Aggiungi articolo» do
  not render, while the recipe groups that were read stay on screen and usable under the banner (06's
  `shoppingListBlocks`, kept). The skeleton waits for both the plan and the ad-hoc read. An unread pantry
  shows its own banner above a rendered list. Proof: `useShoppingList.test.tsx` (3 added), 26's `lista-spesa/page.test.tsx` (2
  added), E2E «should keep the list and its checks untouched after a load without network» (Firestore:
  `shoppingCheckedIds` and `adHocShoppingRecipes` unchanged).
- **AC10** — Cooking:
  - A recipe query that is offline or in error shows the banner with «Riprova», never «Ricetta non trovata».
  - While the session lookup is unanswered, «Avvia» is disabled; an unanswered lookup shows the banner, and
    «Riprova» re-runs it and resumes the existing session.
  - At «Termina cottura», a pantry that cannot be re-read stops the finish with 21's «Serve la connessione
    per terminare la cottura…»: nothing is written, the session stays open.
  Proof: `cooking/page.test.tsx` (5 tests), E2E «should not open a second cooking session when the open one
  cannot be read» (Firestore: one `cooking_sessions` doc).
- **AC11** — Recipe detail and edit pages: same recipe states as AC10. Proof: `ricette/[id]/page.test.tsx`
  (new) «should show an unreadable recipe as unreadable, not missing»; the same test added to 15's
  `ricette/[id]/edit/page.test.tsx`.
- **AC12** — Planner: the init banner tells offline from error. A week arrow reads the week first and moves
  after: the label never changes during the read or after a failed one, the arrows are disabled while it
  runs, and a failure shows a toast. Proof: 08's `pianificatore/page.test.tsx` + 2 tests.
- **AC13** — `useRecipes` and `useCategories` report a paused read as an error flag (never an empty
  cookbook) and expose `status`; «Le mie ricette» shows `QueryStateBanner` (ochre without network). Proof:
  `useRecipes.test.tsx` (new, 1), 17's `useCategories.test.tsx` + 1, `ricette/page.test.tsx` (new, 1).

---

## 3. Decisions

Owner (from the series index § 4):
- **D7 (2026-12-10)** — «si correggono TUTTI i 27 pacchetti»: the «no network» defects are in.
- **D45 (2026-12-10)** — «Registro subito». The local log of offline checks is a separate spec (29) after this
  one. Boundary here: no local log, no change to what survives an app close.
- **D20 (2026-12-10)** — «Chiedi se è vecchia» (spec 25): the stale-session question is asked only after a
  **successful** lookup. Here this means the question never runs on an unanswered read (`sessionStatus` must
  be `'ready'`).
- **D5 (2026-12-10)** — the Impostazioni page (spec 05). `authError`/`retryAuthSync` live in the auth context,
  so that page can read them; nothing is added there.

Adopted earlier in the planning session (reversible, 2026-12-10):
- **A1** — the app needs the network: no offline mode, no IndexedDB persistence (privacy, no service worker
  per A3, stale absolute writes replayed).
- `getDocsFromServer`/`getDocFromServer` rather than a `metadata.fromCache` check: same listener with latency
  compensation (`index.esm2017.js:17833-17850`), but explicit.
- `READ_TIMEOUT_MS = 15000`, above the SDK's ~10 s switch to Offline. The SDK already rejects a
  `get*FromServer` read when it turns Offline (`index.esm2017.js:17803`, `:17840`; the 10 s timer at
  `:14687`), so the cap only cuts a connection that the SDK still calls Online but that stopped answering.
  The cost: a read that needs more than 15 s on a slow but working network also fails, every time. Budget:
  the largest read is `getUserRecipes` (the whole cookbook, `firestore.ts:96-110`, no `limit`); 200 recipes
  of about 4 KB each are 0.8 MB, about 4 s at 1.6 Mbit/s. Phase C step 8 measures it; a measured time
  above 10 s raises the constant in `server-read.ts` to 30 s in the same session.
- Queries keep `networkMode: 'online'`, now explicit with a comment. Pausing is a free offline state that
  resumes by itself.
- The regression guard is a Jest scan: the repo has no ESLint.
- `README.md:534` loses «Offline support».
- This spec comes before 28 (guarded writes). The list guards land in the same commit as the read door.

Adopted here (reversible, 2026-12-10):
1. **Mutations `networkMode: 'always'` move to spec 28.** The planning session first placed it here, but it changes where
   a WRITE waits, and only 28's pending-writes counter reads it. Keeping 27 reads-only makes it verifiable on
   its own.
2. **A failed first access raises `authError`, not a sign-out.** This replaces 13's decision 6, which 13
   itself marked interim. The seed is one idempotent transaction, so «Riprova» is safe. The name typed at
   sign-up survives in `pendingSignUpRef`, and «Esci» on the banner keeps a way out. 13's `FIRST_ACCESS_ERROR`
   constant and its toast go.
3. **The session lookup state is `sessionStatus: QueryView`** (`'loading' | 'offline' | 'error' | 'ready'`)
   instead of a dedicated `'checking' | 'ready' | 'error'` union. It is one type for every read state and gives
   the offline copy for free. The name is the one spec 25 hands over (25 § 10 and § 11); spec 28 reads the
   state under this same name. It replaces 25's `isCheckingSession` (state and `finally`).
4. **`useRecipes` and `useCategories` derive their legacy flags from `queryView`.** `loading` means
   `'loading'`; `error`/`isError` is set for `'offline'` and `'error'`. 08's planner gating
   (`getRecipesAvailability`) and «Categorie» become honest without a page edit. «Le mie ricette» is edited:
   its own red banner becomes `QueryStateBanner`, so no network is ochre there too. 08 planned to replace
   `getRecipesAvailability` with `queryView` on the planner; that is not done: `useRecipes().error` now
   covers offline, and 08's rule «loaded recipes win over a refetch error» is the same as `queryView`'s
   «data present = ready».
5. **The startup sync retries by itself on a browser `online` event** while `authError` is set. A weak network
   still needs «Riprova».
6. **The login and register pages forward an `authError` to the shell** (`router.push('/ricette')`), where
   `ProtectedRoute` shows the banner.
7. **`QueryStateBanner` copy.**
   - Offline: tone `warning`, `WifiOff`, «Senza connessione non vedo {what}», «Quando la rete torna, tocca
     Riprova.».
   - Error: tone `danger`, `AlertTriangle`, «Non riesco a caricare {what}», «Qualcosa è andato storto nella
     lettura. Riprova tra poco.».
   - Alert Rust stays for real errors only (DESIGN.md:113).
8. **Pantry not re-readable at «Termina cottura»: the finish stops, nothing is written** (21's behaviour,
   kept). The alternative weighed in the planning session («finish without deducting and say it») is not taken: ending a cooking
   already needs the server twice (21's `isCookingSessionOpen` check and the `finalizeCookingTx`
   transaction), so a network that cannot answer the pantry read cannot finish the cooking either. 21's
   `handleFinishCooking` reads the pantry with `fetchQuery` inside its `try`; with the read door a rejected
   read is an `OfflineReadError` (`code: 'unavailable'`), and 21's `finishCookingErrorMessage` shows «Serve
   la connessione per terminare la cottura: non è stato salvato nulla. Riprova quando sei online.». 27 adds
   no branch and no message there.
9. **«Aggiungi alla dispensa» rows are built once per opening, at the first render where both the pantry
   and 21's overrides are read, and cleared on close.** The edits are still never wiped by a refetch; a
   reopening never shows the rows of the previous one.
10. **E2E lie-fi = abort every page request to the Firestore emulator host** through a new backend helper
    `cutFirestore`. Auth and the Next server keep answering. A declared offline (browser event) is proven in
    Jest with `onlineManager.setOnline(false)`: `context.setOffline` also cuts the app server, so a production
    build cannot navigate.
11. **`openTourWindows` gains `afterOpen?: (page: Page, index: number) => Promise<void>`**, next to 01's
    `prepareContext`, so the tour can cut Firestore after sign-in and leave a page already showing the banner.
12. **Shopping list: 06's `shoppingListBlocks` stays the rule of what is on screen.** The page keeps
    `shoppingListBlocks(planError, adHocError, adHocRecipes.length)`, fed with the flags this spec derives
    from `planState`/`adHocState` (a paused read now counts). With the plan unread, the recipe groups that
    were read stay visible and usable under the plan banner, without «Aggiungi articolo» (`canAddCustom`
    false); 06's two `StatusBanner`s become two `QueryStateBanner`s. New here: while the plan or the ad-hoc
    read is `'loading'` the skeleton shows, so the «Voglio preparare questo» section never renders empty
    before its read; the pantry banner renders only above a rendered content.
13. **Planner week arrows read first and move after.** `goToWeek` keeps the shown week until the read
    answers, disables the three week buttons while it runs (new `PlannerHeader` prop), and on failure shows
    a toast. No request id: the disabled buttons make a second concurrent call impossible.
14. **Dispensa «Avvisi» is disabled until the pantry is read.** Its sheet lists expiries from `items`, which
    is `[]` while unread.

Reversed earlier choices:
- 13 § 3 decision 6 (2026-12-10, sign-out on a failed seed) → decision 2 above (2026-12-10).
- The planning session's earlier direction «a «Termina cottura» non si propone lo scalo e lo si dice»
  (2026-12-10) →
  decision 8 above (2026-12-10): 21's «nothing written offline» stands.
- 08's handoff «`queryView` replacing `getRecipesAvailability` on this page» (2026-12-10) → decision 4
  above (2026-12-10).
- The planning session's earlier direction «default categories with ids `${uid}_default_${order}` written
  before the profile» was
  already replaced by 13 decision 4 (2026-12-10: pre-creatable ids). It is not reinstated: 27 calls
  `seedFirstAccess`.

---

## 4. The solution

### 4.1 Schema and data
No new field, no migration, no Firestore rule, no index. A read now has two outcomes, server answer or
rejection; the documents do not change.

### 4.2 Pure and near-pure modules (code written and run)

**Run in the planning session of 2026-12-10** (runner not in the repo): the three files below, transpiled
with the repo's `typescript`, passed 10 checks, all green:
- resolve and timer cleared;
- permission-denied passed through untouched;
- SDK `unavailable` passed through and classified offline;
- timeout rejects with `OfflineReadError`;
- a late rejection after the timeout is not unhandled;
- `READ_TIMEOUT_MS`;
- `isOfflineError` edge cases;
- the 13-row `queryView` table;
- the scan of the real `src` at de6e64a reports exactly the 14 reads listed in § 1;
- the scan ignores `server-read.ts`, test files and comments, and catches `getDocsFromCache` and `getDoc (`.

`tsc --strict` over the three files plus a typing probe (real `query()`/`doc()` from
`firebase/firestore` 10.14.1 into `readQuery`/`readDoc`) passes.

**New `src/lib/firebase/server-read.ts`** (the whole file):

```ts
import {
  getDocFromServer,
  getDocsFromServer,
  type DocumentReference,
  type DocumentSnapshot,
  type Query,
  type QuerySnapshot,
} from 'firebase/firestore';

/**
 * The one door for Firestore reads in the app: every read in src goes through
 * readQuery / readDoc (a Jest test fails on any getDocs/getDoc call elsewhere).
 *
 * WHY SERVER ONLY: the client runs on the in-memory cache (config.ts). When the SDK
 * has gone Offline (no answer for about 10 s, or a failed stream), getDocs resolves
 * that cache, usually empty, as if it were the answer: an empty pantry, "no plan
 * for this week", "no cooking session". getDocsFromServer / getDocFromServer use the
 * same listener with latency compensation (local writes still pending are visible)
 * and reject instead of answering from the cache. A read that cannot reach the
 * server is an error, never an empty result.
 *
 * WHY A TIMEOUT: before the SDK declares itself Offline a read just waits.
 * READ_TIMEOUT_MS caps the wait, so a screen shows its offline state instead of a
 * skeleton forever. Every other error (permission-denied first of all) passes
 * through unchanged: callers that translate it, like getRecipe, rely on its code.
 */
export const READ_TIMEOUT_MS = 15_000;

/** A read that got no server answer within READ_TIMEOUT_MS. */
export class OfflineReadError extends Error {
  readonly code = 'unavailable' as const;

  constructor(message = 'No server answer to a Firestore read') {
    super(message);
    this.name = 'OfflineReadError';
  }
}

const OFFLINE_CODES: ReadonlySet<string> = new Set(['unavailable', 'deadline-exceeded']);

/** True for a failure caused by the network (SDK offline, timeout), false for any other. */
export function isOfflineError(error: unknown): boolean {
  if (error instanceof OfflineReadError) return true;
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && OFFLINE_CODES.has(code);
}

/**
 * Settles like `read`, or rejects with OfflineReadError after `timeoutMs`.
 * The timer is always cleared; a late answer of `read` is ignored, never unhandled.
 */
export function withReadTimeout<T>(read: Promise<T>, timeoutMs: number = READ_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new OfflineReadError()), timeoutMs);
  });
  return Promise.race([read, timeout]).finally(() => clearTimeout(timer));
}

/** getDocs, answered by the server or rejected. */
export function readQuery<T>(q: Query<T>): Promise<QuerySnapshot<T>> {
  return withReadTimeout(getDocsFromServer(q));
}

/** getDoc, answered by the server or rejected. A missing document resolves with exists() false. */
export function readDoc<T>(ref: DocumentReference<T>): Promise<DocumentSnapshot<T>> {
  return withReadTimeout(getDocFromServer(ref));
}
```

**New `src/lib/utils/query-view.ts`** (the whole file):

```ts
import { isOfflineError } from '@/lib/firebase/server-read';

/**
 * What a screen may show for one React Query read.
 *
 * - 'ready': data from a server read is in the cache (it may be up to staleTime old,
 *   and a failed background refetch keeps it). `null` data is ready too: it is a
 *   real "nothing there" answered by the server.
 * - 'offline': no data, and the read is paused by React Query (browser offline) or
 *   failed for the network (isOfflineError).
 * - 'error': no data, and the read failed for any other reason.
 * - 'loading': no data yet, a read is running or about to (a disabled query, e.g.
 *   before the user is known, is loading, never empty).
 *
 * WHY NOT isLoading: React Query's isLoading is isPending && isFetching, false
 * while a query is paused; screens that read it showed a paused read as an empty
 * pantry or a missing recipe.
 */
export type QueryView = 'loading' | 'offline' | 'error' | 'ready';

export interface QueryViewInput {
  status: 'pending' | 'error' | 'success';
  fetchStatus: 'fetching' | 'paused' | 'idle';
  data: unknown;
  error: unknown;
  /** The `enabled` passed to useQuery; omitted means enabled. */
  enabled?: boolean;
}

export function queryView(q: QueryViewInput): QueryView {
  if (q.status === 'success' || q.data !== undefined) return 'ready';
  if (q.enabled === false) return 'loading';
  if (q.fetchStatus === 'paused') return 'offline';
  if (q.fetchStatus === 'fetching') return 'loading';
  if (q.status === 'error') return isOfflineError(q.error) ? 'offline' : 'error';
  return 'loading';
}
```

Callers pass the fields explicitly, which keeps React Query's tracked properties narrow:
`queryView({ status: q.status, fetchStatus: q.fetchStatus, data: q.data, error: q.error, enabled })`.

The table checked in that run:
| Input | Result |
|---|---|
| success `[]` | ready |
| success `null` | ready |
| error with data | ready |
| paused, no data | offline |
| error + paused | offline |
| `OfflineReadError` | offline |
| `{code:'unavailable'}` | offline |
| `permission-denied` | error |
| error + fetching | loading |
| fetching | loading |
| disabled | loading |
| disabled + error | loading |
| pending idle | loading |

**New `src/lib/firebase/read-gate.test.ts`** — the scan logic run in the planning session, as the test
file (the whole file):

```ts
/** @jest-environment node */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative, resolve, sep } from 'path';

/** Calls that read Firestore without going through the read door. */
const DIRECT_READ = /\bget(?:Docs?)(?:FromCache|FromServer)?\s*\(/;
const SRC = resolve(__dirname, '..', '..');

function findDirectReads(root: string): string[] {
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) { walk(path); continue; }
      if (!/\.(ts|tsx)$/.test(name) || /\.test\.(ts|tsx)$/.test(name)) continue;
      const rel = relative(root, path).split(sep).join('/');
      if (rel === 'lib/firebase/server-read.ts') continue;
      readFileSync(path, 'utf8').split('\n').forEach((line, index) => {
        const code = line.trimStart();
        if (code.startsWith('//') || code.startsWith('*')) return;
        if (DIRECT_READ.test(line)) hits.push(`${rel}:${index + 1}`);
      });
    }
  };
  walk(root);
  return hits.sort();
}

describe('Firestore read door', () => {
  it('should read Firestore only through readQuery and readDoc', () => {
    expect(findDirectReads(SRC)).toEqual([]);
  });
});
```
`transaction.get(` (13's `seedFirstAccess`, 08/09/21 transactions) does not match: a transaction read is
server-only by nature.

### 4.3 Firestore modules — every read through the door

Signatures unchanged; only the call and the import change (`getDocs`/`getDoc` leave the `firebase/firestore`
import, `import { readDoc, readQuery } from './server-read'` is added):
- `categories.ts:80` `getUserCategories`.
- `cooking-history.ts:84` `getUserCookingHistory`, and 25's `cookingHistoryEntryExists` (`getDoc` →
  `readDoc`; its `isPermissionDeniedError` branch, «denied = no entry of mine», is unchanged: `readDoc`
  rethrows the denial untouched).
- `cooking-sessions.ts:65` `getCookingSession`, `:165` `getUserCookingSessions`, 12's
  `getCookingSessionIdsForRecipe`, and 21's `isCookingSessionOpen` (`getDocsFromServer` → `readQuery`: same
  server-only answer, plus the timeout).
- `firestore.ts:73` `getRecipe` (12's catch of `permission-denied` keeps working: `readDoc` rethrows it
  untouched, AC2), `:104` `getUserRecipes`.
- `meal-plans.ts:63` `getMealPlan`, `:87` `getUserMealPlans`, `:106` `getLatestMealPlan`, and 08's
  `getMealPlansByWeek` (the old `:131`).
- `pantry.ts:78` `getPantryItems` (also the recovery listings of 21's `applyStockChanges` and `finalizeCookingTx`, which call it).
- `user-profile.ts:8` `getUserProfile`.
- Specs 14-26 add no other client read: the reads they add are the ones above (12's `getRecipe` rewrite and
  `getCookingSessionIdsForRecipe`, 08's `getMealPlansByWeek`, 21's `isCookingSessionOpen`, 25's
  `cookingHistoryEntryExists`); 13's `seedFirstAccess` reads inside its transaction (`tx.get`), which the
  guard does not match.

Module header comments that say «getDocs» are updated to «readQuery (server only)».

### 4.4 React Query config — `src/components/providers.tsx:21-30`

```ts
queries: {
  staleTime: 2 * 60 * 1000,
  retry: false,
  // Explicit on purpose: offline, a query PAUSES (fetchStatus 'paused', isLoading
  // false) and resumes by itself on reconnect. Screens read queryView(), never
  // "empty" from isLoading. A cold start offline still runs the query (React Query
  // assumes online until an 'offline' event) and fails with an offline error;
  // queryView covers both.
  networkMode: 'online',
},
```
The comment on `retry: false` (`:26-27`) gains: «a read without network rejects (server-read.ts); the screen
offers Riprova».

### 4.5 Component — new `src/components/ui/query-state-banner.tsx`

```tsx
'use client';

import type { ReactNode } from 'react';
import { AlertTriangle, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StatusBanner } from '@/components/ui/status-banner';

interface QueryStateBannerProps {
  /** Why the data is missing: no network, or any other read failure. */
  state: 'offline' | 'error';
  /** What could not be read, with its article: «la dispensa», «la ricetta». */
  what: string;
  onRetry: () => void;
  /** True while a retry runs: the button waits. */
  retrying?: boolean;
  /** Replaces the default explanation; the title stays. */
  description?: ReactNode;
  /** A second button next to Riprova (the startup banner's «Esci»). */
  secondaryAction?: ReactNode;
  className?: string;
}

const DEFAULT_DESCRIPTION = {
  offline: 'Quando la rete torna, tocca Riprova.',
  error: 'Qualcosa è andato storto nella lettura. Riprova tra poco.',
} as const;

/**
 * The one face of "this data could not be read" — never an empty state.
 * No network is a warning (it heals when the network returns); any other
 * failure is an error. Both offer Riprova.
 */
export function QueryStateBanner({
  state, what, onRetry, retrying = false, description, secondaryAction, className,
}: QueryStateBannerProps) {
  const offline = state === 'offline';
  return (
    <div role="status" className={className}>
      <StatusBanner
        tone={offline ? 'warning' : 'danger'}
        icon={offline ? <WifiOff className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
        title={offline ? `Senza connessione non vedo ${what}` : `Non riesco a caricare ${what}`}
        description={description ?? DEFAULT_DESCRIPTION[state]}
        action={
          <div className="flex flex-col gap-2">
            <Button variant="outline" className="h-11 lg:h-9" onClick={onRetry} disabled={retrying}>
              {retrying ? 'Riprovo…' : 'Riprova'}
            </Button>
            {secondaryAction}
          </div>
        }
      />
    </div>
  );
}
```

### 4.6 Hooks

**`src/lib/hooks/usePantry.ts`** (on 21's hook, which adds `changeStock`) — final return
`{ items: PantryItem[]; status: QueryView; isLoading: boolean; isSuccess: boolean; refetch: () => void; addItem; updateItem; changeStock; deleteItem }`:
```ts
const EMPTY_PANTRY: PantryItem[] = []; // module level: a stable identity for the memos downstream

const enabled = !!user;
const query = useQuery({ queryKey: pantryQueryKey(user?.uid ?? ''), queryFn: () => getPantryItems(user!.uid), enabled, staleTime: 2 * 60 * 1000 });
const status = queryView({ status: query.status, fetchStatus: query.fetchStatus, data: query.data, error: query.error, enabled });
// ...mutations unchanged...
return {
  items: query.data ?? EMPTY_PANTRY,
  status,
  isLoading: status === 'loading',
  /** The pantry was read from the server: matches and "nothing there" are true. */
  isSuccess: status === 'ready',
  refetch: () => { void query.refetch(); },
  addItem, updateItem, changeStock, deleteItem,
};
```
Header comment: «items is [] also when the pantry is NOT read — check status/isSuccess before treating it as
empty».

**`src/lib/hooks/useRecipes.ts`** — return `{ recipes, loading, error, refreshRecipes, status }`:
```ts
const status = queryView({ status: query.status, fetchStatus: query.fetchStatus, data: query.data, error: query.error, enabled: isQueryEnabled });
const loading = status === 'loading';
// Offline counts as an error for the callers that only know loading/error: a paused
// read must never look like an empty cookbook.
const error = status === 'offline' || status === 'error'
  ? (query.error instanceof Error ? query.error.message : 'Ricette non lette: connessione assente')
  : null;
```
`recipes` becomes `query.data ?? EMPTY_RECIPES` (module-level constant). The doc comment (`:8-20`) gains the
`status` field.

**`src/lib/hooks/useCategories.ts`** (created by 17) — additive `status: QueryView`. `isLoading = status === 'loading'`,
`isError = status === 'offline' || status === 'error'`, the rest unchanged (17 § 4.3 already announces
«27 adds `status: queryView(...)`»).

**`src/lib/hooks/useShoppingList.ts`** (on 06's code) — new exported type and fields:
```ts
export type ShoppingPlanState = 'loading' | 'offline' | 'error' | 'none' | 'ready';

// in UseShoppingListReturn (06's interface)
/** The week's plan read: 'none' = the server says this week has no plan. */
planState: ShoppingPlanState;
/** The "Voglio preparare questo" read. */
adHocState: QueryView;

// in the hook, replacing 06's three lines
const enabled = !!user;
const planView = queryView({ status: planQuery.status, fetchStatus: planQuery.fetchStatus, data: planQuery.data, error: planQuery.error, enabled });
const planState: ShoppingPlanState = planView !== 'ready' ? planView : planQuery.data === null ? 'none' : 'ready';
const adHocState = queryView({ status: adHocQuery.status, fetchStatus: adHocQuery.fetchStatus, data: adHocQuery.data, error: adHocQuery.error, enabled });
const planError = planState === 'offline' || planState === 'error';
const adHocError = adHocState === 'offline' || adHocState === 'error';
const hasPlan = planState === 'ready';
const isLoading = planState === 'loading';
```
06's rule stays: no data means no write (`commitPlanOp` returns when the cache holds `undefined`;
`commitAdHocOp` returns when `before === undefined`). With the read door, a lie-fi week is `undefined`
(error), never `null`, so the localStorage branch runs only on a server-certified «no plan». The doc comment
gains: «READ STATE: planState/adHocState come from queryView; only 'none' means a week without plan».

### 4.7 Auth — `src/lib/context/auth-context.tsx` (on 13's listener) and `protected-route.tsx`

`AuthContextType` gains:
```ts
/** The profile could not be read or created; the shell shows Riprova instead of redirecting. */
authError: Error | null;
/** Runs the whole profile sync again for the signed-in account (first access included). */
retryAuthSync: () => Promise<void>;
```
The listener body becomes `syncUserDocument`. 13's generation guard and `pendingSignUpRef` stay; the guard
moves to refs so the retry shares it:
```tsx
const [authError, setAuthError] = useState<Error | null>(null);
const generationRef = useRef(0);
const activeRef = useRef(true);

const syncUserDocument = useCallback(async (firebaseUser: FirebaseUser | null): Promise<void> => {
  // Each sync bumps the generation; one that resumes after a newer one writes nothing.
  const current = ++generationRef.current;
  const isCurrent = () => activeRef.current && current === generationRef.current;

  if (!firebaseUser) {
    setUser(null);
    setAuthError(null);
    setLoading(false);
    return;
  }
  try {
    const userRef = doc(db, 'users', firebaseUser.uid);
    let snapshot = await readDoc(userRef);
    if (!isCurrent()) return;
    if (!snapshot.exists()) {
      // First access (email sign-up or Google): profile + default categories in one transaction.
      await seedFirstAccess(resolveFirstAccessProfile(firebaseUser, pendingSignUpRef.current));
      snapshot = await readDoc(userRef);
      if (!isCurrent()) return;
      pendingSignUpRef.current = null;
    }
    if (!snapshot.exists()) throw new Error('Profile still missing after first access');
    setUser(snapshot.data() as User);
    setAuthError(null);
  } catch (error) {
    if (!isCurrent()) return;
    // Nothing half-written: the seed is one transaction. Riprova runs all of this again.
    console.error('Profile sync failed:', error);
    setUser(null);
    setAuthError(error instanceof Error ? error : new Error(String(error)));
  } finally {
    if (isCurrent()) setLoading(false);
  }
}, []);

useEffect(() => {
  activeRef.current = true;
  const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => { void syncUserDocument(firebaseUser); });
  return () => { activeRef.current = false; unsubscribe(); };
}, [syncUserDocument]);

const retryAuthSync = useCallback(() => syncUserDocument(auth.currentUser), [syncUserDocument]);

// Back online after a failed start: try again by itself. Only a declared reconnection
// fires 'online'; on a weak network the banner's Riprova is the way.
useEffect(() => {
  if (!authError) return;
  const onOnline = () => { void retryAuthSync(); };
  window.addEventListener('online', onOnline);
  return () => window.removeEventListener('online', onOnline);
}, [authError, retryAuthSync]);
```
Imports: `getDoc` leaves; `readDoc` from `@/lib/firebase/server-read`, `useCallback` added. `toast` and
`FIRST_ACCESS_ERROR` leave (decision 2). `FIRST_ACCESS_ERROR` is deleted from `src/lib/utils/first-access.ts`.
The docblock (`:20-39`) gains «Failure: authError + retryAuthSync, never a redirect or a sign-out». The
context `value` adds `authError`, `retryAuthSync`.

**`src/components/auth/protected-route.tsx`** (`:11-31`):
```tsx
const { user, loading, authError, retryAuthSync, signOut } = useAuth();
const [retrying, setRetrying] = useState(false);

useEffect(() => {
  // An unreadable profile is not "signed out": the banner below handles it.
  if (!loading && !user && !authError) router.push('/login');
}, [user, loading, authError, router]);

if (loading) return null;
if (authError) {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center px-4">
      <QueryStateBanner
        className="w-full max-w-md"
        state={isOfflineError(authError) ? 'offline' : 'error'}
        what="il tuo ricettario"
        retrying={retrying}
        onRetry={async () => { setRetrying(true); try { await retryAuthSync(); } finally { setRetrying(false); } }}
        secondaryAction={<Button variant="ghost" className="h-11 lg:h-9" onClick={() => void signOut()}>Esci</Button>}
      />
    </div>
  );
}
if (!user) return null;
return <>{children}</>;
```
**`src/app/(auth)/login/page.tsx:18-22`** and **`register/page.tsx:15-19`** (same effect): `if (user || authError)
router.push('/ricette')`, with `authError` added to the destructuring and to the deps.

### 4.8 Pages

**`src/app/(dashboard)/dispensa/page.tsx`** (on 10's page):
- `:79` becomes `const { items, status: pantryStatus, refetch: refetchPantry } = usePantry();`.
- Content `:184-190` becomes a three-way branch:
  - `pantryStatus === 'loading'` → skeleton (unchanged);
  - `'offline' | 'error'` → `<QueryStateBanner state={pantryStatus} what="la dispensa" onRetry={refetchPantry} />`;
  - `'ready'` → today's empty state when `items.length === 0`, else the content.
- The header count (`:144`, `!isLoading`) and `<PantryDesktopSidebar>` (`:252`) render only when
  `pantryStatus === 'ready'`.
- «Avvisi» (`:156-169`) gets `disabled={pantryStatus !== 'ready'}` (decision 14). «Aggiungi» stays enabled:
  its sheet never reads the existing entries (`PantryAddSheet.tsx:43` takes only `addItem`, `updateItem`),
  online or not, so an unread pantry changes nothing there; a creation without network is 28's (§ 10).
- `CookableSuggestions` needs no gate (§ 1).

**`src/components/shopping-list/AddCheckedToPantrySheet.tsx`** (as 21 and 23 leave it: 21's `builtRef`
effect gated on `overridesFetched`, 23's prop `pantryInfoById` passed as the `allocation` argument of
`buildPantryDraftRows`, the save through 23's prop `storeInPantry(rows: PantryDraftRow[]):
Promise<StoreInPantryResult>`, which builds the ops itself with `buildPantryBatchOps(rows, today)`):
```tsx
const { items: pantryItems, status: pantryStatus, isSuccess: pantryReady, refetch: refetchPantry } = usePantry();
// Build the rows once per opening, after the pantry and the department overrides
// answered. Built on an unread pantry every row would be a creation and the batch
// would duplicate entries; built on {} overrides they would never see them.
// checkedItems/pantryItems get new identities on every parent render, so rebuilding
// on each change would wipe the user's edits while the sheet is open.
const builtRef = useRef(false);
useEffect(() => {
  if (!open) {
    builtRef.current = false;
    setRows([]); // a reopening never shows the rows of the previous opening
    return;
  }
  if (!builtRef.current && overridesFetched && pantryReady) {
    builtRef.current = true;
    setRows(buildPantryDraftRows(checkedItems, pantryItems, overrides, pantryInfoById));
  }
}, [open, overridesFetched, pantryReady, checkedItems, pantryItems, overrides, pantryInfoById]);
```
- `handleSave` is 23's (`const result = await storeInPantry(rows)`), unchanged: the gate above decides which
  rows exist, so an entry already in the pantry reaches `storeInPantry` as an increment row.
- Until the rows are built `rows` is `[]`: «Salva in dispensa (0)» is disabled by the existing
  `includedCount === 0` (`:145`, `:72`); `disabled` gets no new term.
- The rows area shows, until `pantryReady`, either `<QueryStateBanner state={pantryStatus} what="la dispensa"
  onRetry={refetchPantry} description="Prima di salvare devo sapere che cosa hai già: così aumento le scorte
  invece di creare doppioni." />` (offline/error) or `<p role="status" className="text-sm
  text-muted-foreground">Leggo la dispensa…</p>` (loading).

**`src/app/(dashboard)/lista-spesa/page.tsx`** (on 06's page; 12, 22, 23 and 26 add theirs):
- Destructure `planState`, `adHocState` next to 06's `planError`, `adHocError`, `retry`, and
  `const { items: pantryItems, status: pantryStatus, refetch: refetchPantry } = usePantry();` (`:32`).
- 06's `const blocks = shoppingListBlocks(planError, adHocError, adHocRecipes.length)` stays (decision 12).
- The content branch (`:153-201`):
  - `planState === 'loading' || adHocState === 'loading'` → the skeleton (06 shows it on `isLoading`
    alone; the ad-hoc term is new);
  - otherwise, in 06's order:
    - `blocks.planBanner` → `<QueryStateBanner state={planState === 'offline' ? 'offline' : 'error'}
      what="la lista della spesa" onRetry={retry} description="Le spunte non cambiano finché la lista non
      si carica." />`, in place of 06's danger banner;
    - `blocks.adHocBanner` → `<QueryStateBanner state={adHocState === 'offline' ? 'offline' : 'error'}
      what='le ricette «Voglio preparare questo»' onRetry={retry} />`, in place of 06's second banner;
    - `blocks.content` → first, when `pantryStatus` is offline/error, `<QueryStateBanner
      state={pantryStatus} what="la dispensa" onRetry={refetchPantry} description="Senza la dispensa non so
      che cosa hai già in casa: la lista mostra tutto da comprare." />`; then `ShoppingListContent` with
      06's `canAddCustom={blocks.canAddCustom}` and the props 12, 22, 23 and 26 add. With the plan unread
      and groups read, the content shows the groups only, as 06 describes.
- «Azzera spunti» (`:125-135`) is unchanged; `progress.checked` counts only what is on screen.

**`src/app/(dashboard)/ricette/[id]/cooking/page.tsx`**:
- Recipe (`:78-86`): keep the query as `recipeQuery` and compute `recipeView = queryView({...,
  enabled: !!user && !!recipeId })`. The branches `:393-403` become:
  - `'loading'` → spinner;
  - `'offline' | 'error'` → `<QueryStateBanner className="mx-auto mt-10 max-w-md" state={recipeView}
    what="la ricetta" onRetry={() => void recipeQuery.refetch()} />`;
  - `!recipe` → 12's `<RecipeNotFound />`.
- Session lookup (`initSession`, `:152-179`, as left by 22 and 25):
  `const [sessionStatus, setSessionStatus] = useState<QueryView>('loading')` replaces 25's
  `isCheckingSession` (its state and its `finally { setIsCheckingSession(false) }` go), plus
  `const [sessionAttempt, setSessionAttempt] = useState(0)` (added to the effect deps).
  - The `try` (25's `settleExistingSession(resumeRequestId)` → `enterSetupMode()` when it answers `'none'`, 22's
    `loadTargetChoices` on the no-session path) ends with `setSessionStatus('ready')`.
  - The silent `catch` (`:173-175`; 22 also sets `targetsReady(true)` there, kept) becomes
    `console.error(...)` plus `setSessionStatus(isOfflineError(err) ? 'offline' : 'error')`. A rejection of
    25's `cookingHistoryEntryExists` does NOT land here: 25's `openFoundSession` catches it and judges the
    session by the «Continua» request and its age (25 § 3 choice 4b), which stays.
  - 25 reads the «Continua» request from the URL once and strips it. Here the id is also kept in
    `const resumeRequestRef = useRef<string | null>(null)`, written on the first run only (`if (resumeRequestId)
    resumeRequestRef.current = resumeRequestId`), and `settleExistingSession(resumeRequestRef.current)` reads
    it: «Riprova» after an unanswered lookup still resumes the session «Continua» named, without the
    question. A ref lives as long as the page, so a reload asks again by age, as 25 wants.
  - The effect keeps today's guard: `sessionInitialized` ref, no cleanup flag (a cleanup flag plus the ref
    would drop the only run under StrictMode).
  - `retrySessionLookup = () => { sessionInitialized.current = false; setSessionStatus('loading'); setSessionAttempt(n => n + 1); }`.
  - 25's «Riprendi/Ricomincia» question runs inside the `try`, after the lookup answered (D20).
  - 22's target reads (`loadTargetChoices`) keep their own `catch` and 5 s cap: a failed plan or profile
    read hides the picker and the cooking starts outside the plan (22's safe failure); they run only after
    a successful lookup, so they never open a door the lookup closed.
- Setup render (`:428-486`):
  - Under `sessionErrorBanner`, when `sessionStatus` is offline/error: `<QueryStateBanner className="mb-6"
    state={sessionStatus} what="la cottura in corso" onRetry={retrySessionLookup} description="Prima di
    avviare controllo se hai già una cottura aperta di questa ricetta." />`.
  - «Avvia» (`:475`) gets `disabled={isStarting || !targetsReady || sessionStatus !== 'ready'}` (25's
    `isStarting`, 22's `targetsReady`, this spec's status in place of `isCheckingSession`).
  - While `'loading'`, under the button: `<p role="status" className="mt-3 text-center text-sm
    text-muted-foreground">Controllo se hai già una cottura aperta…</p>`.
- Pantry: no code change. On 21's `handleFinishCooking` the pantry is the fresh `fetchQuery` over
  `getPantryItems`, now a `readQuery`. Without network it rejects with `OfflineReadError`
  (`code: 'unavailable'`) or the SDK's `unavailable`, lands in 21's `catch`, and
  `finishCookingErrorMessage` shows «Serve la connessione per terminare la cottura: non è stato salvato
  nulla. Riprova quando sei online.»; the session stays open, nothing is written (decision 8). The
  `usePantry()` at `:90` keeps 21's role (the list on screen during cooking).
- Header comment (`:53`): «the deduction is proposed only on a pantry read from the server; without it the
  finish stops».

**`ricette/[id]/page.tsx:26-62`** and **`ricette/[id]/edit/page.tsx:15-38`** (on 12/15's code): the same
`recipeView` treatment as the cooking page. They lose the red `text-red-500` paragraph.

**`src/app/(dashboard)/ricette/page.tsx`** («Le mie ricette», decision 4): `:34` becomes
`const { recipes, loading, status, refreshRecipes } = useRecipes();`; the `if (error)` block (`:167-181`,
own `StatusBanner tone="danger"`) becomes `if (status === 'offline' || status === 'error') return
<QueryStateBanner state={status} what="le tue ricette" onRetry={() => refreshRecipes()} />;`. The skeleton
branch keeps `loading`. `AlertTriangle` (`:16`) and `StatusBanner` (`:19`) leave the imports: the block was
their only use. `Button` stays (`:192`, `:354`, `:371`, `:375`).

**`src/app/(dashboard)/pianificatore/page.tsx`** (on 08's page):
- The init `catch` stores the error: `const [loadError, setLoadError] = useState<unknown>(null)`, set in the
  catch, cleared on retry.
- 08's error `StatusBanner` becomes `<QueryStateBanner state={isOfflineError(loadError) ? 'offline' : 'error'}
  what="il pianificatore" description="Finché non leggo il piano di questa settimana non ti propongo di
  crearne uno." onRetry={() => setInitAttempt(n => n + 1)} />`.
- The week arrows (`:314-331`) go through one helper (decision 13). Today the setter runs before the
  `await` and, with no plan on screen, the label is `currentPlan?.weekStartDate ?? setupWeekStartDate`
  (`:111`), so it moves at once and the empty setup shows a week that was never read:
  ```ts
  const [isChangingWeek, setIsChangingWeek] = useState(false);

  // Read first, move after: the label and the setup stay on the shown week until the
  // new one answers, and stay there if it cannot be read.
  async function goToWeek(weekStartDate: string) {
    if (isChangingWeek) return;
    setIsChangingWeek(true);
    try {
      await loadPlanForWeek(weekStartDate);
      setSetupWeekStartDate(weekStartDate);
    } catch (err) {
      toast.error(isOfflineError(err)
        ? 'Senza connessione non riesco ad aprire quella settimana.'
        : 'Non riesco ad aprire quella settimana. Riprova tra poco.');
    } finally {
      setIsChangingWeek(false);
    }
  }
  ```
  `handlePrevWeek`/`handleNextWeek` compute the target from `viewedWeekStartDate` as today and call it;
  `handleGoToToday` calls it with `getCurrentWeekMonday()`. On success, `loadPlanForWeek`'s state updates
  (`useMealPlanner.ts:175-187`) and `setSetupWeekStartDate` run in consecutive microtasks of the same task,
  so React 18 renders them together: no frame shows the old week with the new plan.
- `PlannerHeader` (`src/components/meal-planner/PlannerHeader.tsx:7-20`) gains `weekNavigationDisabled?:
  boolean`; the two arrows (`:57-65`, `:78-86`) and «Oggi» (`:88-98`) get `disabled={isGenerating ||
  weekNavigationDisabled}`. The page passes `weekNavigationDisabled={isChangingWeek}`.
- 08's `getRecipesAvailability` is unchanged: offline recipes are now `'error'` (decision 4), with «Riprova».

### 4.9 Other surfaces
- `e2e/support/backend.ts` (new export):
  ```ts
  /**
   * Lie-fi: every request from the page to the Firestore emulator fails, while Auth and
   * the app server still answer. Returns the function that brings Firestore back.
   */
  export async function cutFirestore(page: Page): Promise<() => Promise<void>> {
    const pattern = `http://${FIRESTORE_EMULATOR_HOST}/**`;
    const handler = (route: Route) => route.abort('internetdisconnected');
    await page.route(pattern, handler);
    return () => page.unroute(pattern, handler);
  }
  ```
  `Route` is added to the `@playwright/test` type import.
- `scripts/collaudo-finestre.mjs` `openTourWindows` (as 01, 13 and 24 leave it: `prepareContext`,
  `afterSignIn`, `localStorage`): new option `afterOpen?: (page: Page, index: number) => Promise<void>`,
  awaited for each window after its `page.goto` (`:114` at de6e64a) or, for the first window, after 13's
  skip of it. The JSDoc gains its `@param options.afterOpen` line next to 01's
  `prepareContext`; the CLI is unchanged.
- No API route, rule, index or env var.

### 4.10 Indirect readers (same data elsewhere), measured
- `getUserProfile` → `useFamilyProfile` (`useFamilyProfile.ts:39`), `getAdHocShoppingList`
  (`shopping-adhoc.ts:19`), `getDepartmentOverrides` (`department-overrides.ts:13`). They now reject without
  network. Family profile page states → spec 30. The department overrides fall back to the dictionary
  (display only).
- `getUserCategories` → 08's planner init, 17's `useCategories`, and `createCategoryIfNotExists`
  (`categories.ts:226`). Offline, the AI saves (`assistente-ai/page.tsx:367`, `useMealPlanner.ts:631`) now
  fail at the category step instead of queueing duplicate categories. The existing error toasts report it.
- `getCookingSession` → cooking init and `handleStartCooking`'s re-read (25; a lie-fi failure there lands
  in its catch, `setSessionError('Errore durante l'avvio della modalità cottura.')`, nothing created). 21's
  finish check is `isCookingSessionOpen`, now a `readQuery` (§ 4.3).
- `getUserCookingSessions` → `cotture-in-corso/page.tsx:55` (its banner is 25's). `getUserCookingHistory` →
  `statistiche/page.tsx:25`, which still shows «Nessuna statistica ancora» for an unread history → redesign
  (§ 10).
- `getMealPlanByWeek` (08) → `useShoppingList` queryFn, `loadPlanForWeek`, the copy guard, planner init. All
  now reject without network; covered above.
- `getRecipe` → detail, edit, cooking, and 12's `cotture-in-corso` queryFn.
- `usePantry` → `useShoppingList.ts:150` (pantry classification and «Hai già in casa»; the page banner covers
  it), `PantryAddSheet`/`PantryItemQuickSheet` (mutations only, unaffected).
- Jest suites of earlier specs that fake reads in `jest.mock('firebase/firestore', …)` rename the fakes:
  `getDocs` → `getDocsFromServer`, `getDoc` → `getDocFromServer`. `server-read.ts` runs for real over them,
  and its timer is cleared on settle. The suites are: 08/09/22 `src/lib/firebase/meal-plans.test.ts`; 12/15
  `src/lib/firebase/firestore.test.ts`; 04/17 `src/lib/firebase/categories.test.ts`; 21
  `src/lib/firebase/pantry.test.ts` (its recovery case fakes `getDocs`); 13
  `src/lib/context/auth-context.test.tsx` (it mocks `@/lib/firebase/server-read`'s `readDoc` instead, see
  § 6). Re-run unchanged: 21's `cooking-finalize.test.ts` (it mocks `./pantry` and `./cooking-sessions`)
  and 22's `src/lib/firebase/cooking-sessions.test.ts` (writes only: a factory without
  `getDocsFromServer` leaves `server-read.ts`'s import `undefined`, never called).
- Component mocks of `usePantry` gain `status: 'ready'`, `isSuccess: true`, `refetch: jest.fn()` where the
  component reads them: 10's `dispensa/page.test.tsx`, 21's `AddCheckedToPantrySheet.test.tsx`, 26's
  `lista-spesa/page.test.tsx`. 21's `PantryItemQuickSheet.test.tsx` reads only mutations: unchanged. 26's `useShoppingList` mock gains `planState: 'ready'`,
  `adHocState: 'ready'`.

---

## 5. Constraints and traps

- **`enabled: !!user`** (CLAUDE.md React Query). Here this means `queryView` receives the same `enabled` the
  query got. A disabled query is `'loading'`, never an empty state.
- **No `onSnapshot`** (CLAUDE.md). Here this means `getDocsFromServer` is a one-shot listener inside the SDK,
  not an app listener. The read cost is identical to `getDocs`.
- **`users/{uid}` is owner-only; owner rules deny a get on a missing owned document** (CLAUDE.md, 12). Here
  this means `readDoc` must rethrow `permission-denied` untouched. `isOfflineError` is false for it, so
  `getRecipe` still maps it to `null` → `RecipeNotFound`.
- **Delight shared states** (AGENTS.md:68, :315). Here this means `QueryStateBanner` is built on
  `StatusBanner`, and every read failure this spec touches renders it, «Le mie ricette» included; 06's two
  list banners, 08's planner banner and `ricette/page.tsx:167-181` are replaced, not kept beside it.
- **Alert Rust only for destructive/error** (DESIGN.md:113). Here this means offline is `warning` (ochre),
  and only a real read error is `danger`.
- **Touch-primary, generous targets** (CLAUDE.md, DESIGN.md:99). Here this means «Riprova»/«Esci» are
  `h-11 lg:h-9`, never hover-revealed.
- **The shopping-list persistence rule** (06; it replaces AGENTS.md:47-50). Here this means
  `planState`/`adHocState` only gate rendering: no action writes when the cache holds `undefined`, and
  `'none'` alone opens the localStorage branch.
- **A non-match is the safe failure** (pantry-matching.md:32). Here this means it is safe only on a pantry
  read from the server: the batch rows wait for it, and without it «Termina cottura» stops with 21's message
  instead of finishing on an empty list.
- **Generation guard in the auth listener** (13). Here this means the retry and the `online` event go through
  the same `syncUserDocument`, so a late answer of an earlier attempt writes nothing.
- **SDK backoff after the network returns.** The Firestore client reconnects with exponential backoff, so a
  «Riprova» in the first seconds after a long cut can fail once more. Here this means the E2E clicks
  «Riprova» inside `expect(...).toPass({ timeout: 90_000 })`, and the guided test measures the delay.
- **StrictMode double effect.** Here this means the cooking lookup keeps the `sessionInitialized` ref and no
  cleanup flag. The auth effect resets `activeRef.current = true` on every mount.
- **Series labels never in code, comments or test names.** Here this means no «D45», «spec 27» or
  defect id in the diff.

---

## 6. Tests

Each test names the mutation that turns it red.

**Jest, pure / module**
- `src/lib/utils/query-view.test.ts` (new): «should map each read state to what a screen may show» (the 13
  rows of § 4.2). Red if: the paused check is dropped (paused → loading); `status === 'success'` is replaced by
  `data !== undefined && data !== null` (null plan → loading); offline errors are not classified.
- `src/lib/firebase/server-read.test.ts` (new; `jest.mock('firebase/firestore', () => ({ getDocsFromServer:
  jest.fn(), getDocFromServer: jest.fn() }))`, fake timers):
  1. «should resolve with the server snapshot» — red if `readQuery` calls something else.
  2. «should reject with OfflineReadError when the server does not answer in time» (`advanceTimersByTime(15000)`) — red without the race, or with a longer timeout.
  3. «should pass permission-denied through unchanged» — red if every error is wrapped.
  4. «should classify unavailable and deadline-exceeded as offline, other errors not» — red if `permission-denied` counts.
- `src/lib/firebase/read-gate.test.ts` (new, § 4.2) — red if any module goes back to `getDocs` (run in the
  planning session, the scan lists all 14 sites on today's code).

**Jest, hooks (renderHook, real `QueryClient` with `retry: false`)**
- `src/lib/hooks/usePantry.test.tsx` (new; mocks `@/lib/hooks/useAuth`, `@/lib/firebase/pantry`):
  1. «should report a paused read as offline, not as an empty pantry» — `onlineManager.setOnline(false)` → `status 'offline'`, `isSuccess` false, `items` `[]`. Red if `isSuccess` is derived from `!isLoading`.
  2. «should report an empty pantry read from the server as ready» — resolves `[]` → `'ready'`, `isSuccess` true. Red if the empty array is treated as unread.
  `afterEach` restores `onlineManager.setOnline(true)`.
- `src/lib/hooks/useRecipes.test.tsx` (new): «should never show a paused read as an empty cookbook» — offline →
  `loading` false, `error` non-null, `status 'offline'`. Red with today's `error = queryError ? … : null`.
- 17's `src/lib/hooks/useCategories.test.tsx` + «should flag a paused read as an error» —
  `onlineManager.setOnline(false)` → `isError` true, `isLoading` false, `status 'offline'`. Red if `isError`
  comes from React Query.
- 06's `src/lib/hooks/useShoppingList.test.tsx` + 3:
  1. «should report a paused plan read as offline, not as a week without plan» — `planState 'offline'`, `hasPlan` false, `planError` true. Red with 06's `planError = isError && data === undefined`.
  2. «should report a plan read without network as offline» — `getMealPlanByWeek` rejects `new OfflineReadError()` → `'offline'`. Red if errors map to `'error'` only.
  3. «should report a week the server says is empty as none» — resolves `null` → `'none'`, `toggleItem` writes localStorage. Red if `null` maps to `'ready'`.

**Jest, components and pages (RTL)**
- `src/components/ui/query-state-banner.test.tsx` (new):
  1. «should name what is missing and retry» — offline: title «Senza connessione non vedo la dispensa», click «Riprova» → `onRetry` once; error: «Non riesco a caricare la dispensa». Red if the copies are swapped or `onRetry` is not wired.
  2. «should wait while retrying» — `retrying` → button «Riprovo…» disabled. Red without `disabled`.
- 13's `src/lib/context/auth-context.test.tsx`: mocks `@/lib/firebase/server-read` as `{ ...jest.requireActual(...), readDoc: jest.fn() }` instead of `getDoc`. 13's «should load an existing profile without seeding», «should ignore a profile read that finishes after a sign-out» and «should seed the name typed at sign-up even before the auth profile carries it» stay (mocks moved to `readDoc`); «should sign out with a message when the first access cannot be completed» is replaced by test 3. The file ends with 7 tests:
  1. «should report an unreadable profile instead of redirecting» — `readDoc` rejects `{ code: 'unavailable' }` → `loading` false, `user` null, `authError` set. Red without the `catch` (loading stays true).
  2. «should run the whole sync again on retry, first access included» — first `readDoc` rejects; `retryAuthSync()` → `readDoc` missing → `seedFirstAccess` called → `readDoc` exists → `user` set, `authError` null. Red if retry only re-reads (no seed).
  3. «should keep the account and offer a retry when the first access cannot be completed» — `seedFirstAccess` rejects → `authError` set, `signOut` not called. Red with 13's sign-out.
  4. «should retry by itself when the browser comes back online» — `authError` set, `window.dispatchEvent(new Event('online'))` → `readDoc` called again. Red without the listener.
- `src/components/auth/protected-route.test.tsx` (new; mocks `useAuth`, `next/navigation`):
  1. «should show Riprova and Esci instead of redirecting when the profile cannot be read» — `authError: new OfflineReadError()` → title «Senza connessione non vedo il tuo ricettario», `push` not called; «Riprova» → `retryAuthSync`; «Esci» → `signOut`. Red if `!authError` leaves the effect.
  2. «should still redirect a signed-out visitor» — `{ loading: false, user: null, authError: null }` → `push('/login')`. Red if the redirect is removed.
- `src/app/(auth)/login/page.test.tsx` (new): «should hand an unreadable profile to the shell banner» —
  `authError` set → `push('/ricette')`. Red with today's `if (user)`.
- 10's `src/app/(dashboard)/dispensa/page.test.tsx` + 2:
  1. «should show an unreadable pantry as unreadable, not empty» — `status 'offline'`, `items []` → banner present, «Cominciamo dalla tua cucina» absent, «In scadenza» sidebar absent, «Avvisi» disabled. Red if the branch tests `items.length` first, or «Avvisi» loses its `disabled`.
  2. «should show the empty state for a pantry read as empty» — `'ready'`, `[]` → empty state. Red if `'ready'` is not reached.
- 21's `src/components/shopping-list/AddCheckedToPantrySheet.test.tsx` (+3; its mocks as 21 and 23 leave
  them, the save door being 23's `storeInPantry` prop, a `jest.fn()` resolving a `StoreInPantryResult`; the
  `usePantry` mock becomes controllable and gains `status`, `isSuccess`, `refetch: jest.fn()`; 21's existing
  tests run with `status: 'ready'`):
  1. «should build no row while the pantry is unread» — checked «latte pellicano 1 l», pantry `status 'offline'`, `items []` → the offline banner, «Salva in dispensa (0)» disabled, no row «Nuovo prodotto». Red if `pantryReady` leaves the effect's condition (rows built from `[]`, one creation row, «Salva in dispensa (1)» enabled).
  2. «should turn a checked item into an increment once the pantry arrives» — open with `'loading'` («Leggo la dispensa…»), rerender with `'ready'` and an entry «latte pellicano» 1 l, click «Salva» → the rows passed to `storeInPantry` produce, via `buildPantryBatchOps(rows, today)`, `creations` empty and one change on that entry. Red if the rows are built at opening regardless of the pantry (21's gate on `overridesFetched` alone).
  3. «should not show the rows of the previous opening» — open with `'ready'` (one row), close, rerender with `'offline'`, reopen → banner, «Salva in dispensa (0)» disabled, no row. Red without `setRows([])` on close.
- 26's `src/app/(dashboard)/lista-spesa/page.test.tsx` (+2; its `useShoppingList` mock gains
  `planState: 'ready'`, `adHocState: 'ready'`, its `usePantry` mock `status: 'ready'`, `isSuccess: true`,
  `refetch: jest.fn()`; 26's `ShoppingListContent` stub stays):
  1. «should show an unreadable plan as unreadable, not as a week without plan» — `planState 'offline'`, `planError: true`, `adHocState 'ready'`, `adHocRecipes: []`, pantry `'error'` → «Senza connessione non vedo la lista della spesa»; «Non riesco a caricare la dispensa» and «stub-open-planner» absent. Then the same with one ad-hoc group in `adHocRecipes` → the plan banner AND the stub (the groups stay on screen), the stub rendered with `canAddCustom` false (26's stub is extended to print «stub-can-add» unless `props.canAddCustom === false`: absent here). Red if the page branches on `hasPlan` (the stub renders without groups), if it drops `shoppingListBlocks` (no stub with groups), or if the pantry banner renders without content.
  2. «should say the pantry is unread above the list» — `planState 'ready'`, pantry `'error'` → «Non riesco a caricare la dispensa» and the stub both present. Red without the pantry banner.
- `src/app/(dashboard)/ricette/[id]/cooking/page.test.tsx` (new; per 24 § 4.13 it mocks
  `@/lib/context/cooking-timers-context` and `@/lib/hooks/useWakeLock`, not `nosleep.js` or the deleted
  `useCountdownTimer`; also `@/lib/firebase/firestore`, `@/lib/firebase/cooking-sessions`,
  `@/lib/firebase/cooking-history`, `@/lib/firebase/cooking-finalize`, `@/lib/firebase/pantry`,
  `@/lib/firebase/meal-plans`, `@/lib/firebase/user-profile`, `usePantry`, `useAuth`, `next/navigation`,
  `react-hot-toast`; a real `QueryClient` with `retry: false`):
  1. «should show an unreadable recipe as unreadable, not missing» — `getRecipe` rejects `new OfflineReadError()` → banner, «Ricetta non trovata» absent. Red with `!recipe` checked before the view.
  2. «should keep Avvia off until the open session is known» — `getCookingSession` pending → «Avvia modalità cottura» disabled. Red if `sessionStatus !== 'ready'` leaves `disabled` (25's `isCheckingSession` no longer exists to cover it).
  3. «should resume the open session after Riprova» — first rejects `{ code: 'unavailable' }` → banner, «Avvia» disabled; second resolves a session (`cookingHistoryEntryExists` false, `lastUpdatedAt` now) → cooking mode, `createCookingSession` never called. Red if `retrySessionLookup` does not reset the ref.
  5. «should resume without asking after Riprova when Continua named the session» — URL `?riprendi=s1`, first lookup rejects `{ code: 'unavailable' }`, «Riprova», second resolves session `s1` started 30 h ago → cooking mode, no dialog «Riprendere la cottura?». Red if the retry reads the already stripped URL instead of the ref (the dialog appears).
  4. «should say the connection is needed when the pantry cannot be re-read at Termina» — session resumed, `isCookingSessionOpen` resolves true, `getPantryItems` rejects `new OfflineReadError()`, click «Termina cottura» → «Serve la connessione per terminare la cottura» shown, `finalizeCookingTx` not called, no deduction dialog. Red if `OfflineReadError` loses `code = 'unavailable'` (21's generic «Errore durante la chiusura della cottura.» shows instead).
- `src/app/(dashboard)/ricette/[id]/page.test.tsx` (new; same timer-context and wake-lock mocks as above) and
  15's `src/app/(dashboard)/ricette/[id]/edit/page.test.tsx` (+1; 15 mocks `useQuery`, so the test feeds
  `{ status: 'error', fetchStatus: 'idle', data: undefined, error: new OfflineReadError() }`): «should show an
  unreadable recipe as unreadable, not missing». Red as cooking test 1.
- `src/app/(dashboard)/ricette/page.test.tsx` (new; mocks `useRecipes`, `useAuth`, 17's `useCategories`):
  «should show a cookbook without network as offline, not as a failure» — `status 'offline'`, `error` set →
  «Senza connessione non vedo le tue ricette», «Impossibile caricare le ricette» absent. Red if the old
  `if (error)` block stays first.
- 08's `pianificatore/page.test.tsx` + 2:
  1. «should tell a planner without network from a broken one» — init rejects `new OfflineReadError()` → «Senza connessione non vedo il pianificatore». Red if the error is not stored.
  2. «should stay on the shown week when the next one cannot be read» — setup screen, no plan (`getMealPlanByWeek` resolves `null` at init); then `getMealPlanByWeek` for the next week returns a pending promise; click «Settimana successiva» → the label still shows the current week and both arrows are disabled; reject it with `new OfflineReadError()` → `toast.error('Senza connessione non riesco ad aprire quella settimana.')`, label unchanged, arrows enabled. Red if the setter runs before the `await` (label moves during the read), or without `weekNavigationDisabled`.

**E2E — new `e2e/offline.spec.ts`** (spec 28 appends its write cases to this file; one throwaway user per
file; helpers `createTestUser`, `signIn`, `seedRecipe`, `seedPantryItem`, 06's `seedAdHocGroups`, 08's
`seedWeekPlan`, 12's `seedCookingSession`, new `cutFirestore`). Navigation inside the app is by clicks on
the sidebar (`getByRole('link', { name }).locator('visible=true').first()`), so the page is never reloaded
while Firestore is cut. Every «Riprova» after `restore()` runs inside
`expect(async () => {...}).toPass({ timeout: 90_000 })`.
1. «should offer Riprova instead of the login when the profile cannot be read at startup» —
   `seedRecipe(user, { title: 'Sformato fenicottero', servings: 2, ingredients: [...] })` before sign-in;
   sign in, read `users/{uid}` with the Admin SDK, `cutFirestore`, `page.reload()` → «Riprova» visible within
   30 s, URL still `/ricette`; restore, Riprova → «Sformato fenicottero» visible. Firestore: `users/{uid}`
   deep-equal to the read before the cut. The discriminating checks are the URL and the banner: red if
   `ProtectedRoute` redirects (URL `/login`) or the catch is removed (blank page, no button).
2. «should show the pantry as unreadable, not empty, without network» — seed «ornitorinco in scatola» 2 pz
   (`altro`); sign in, cut, link «Dispensa» → «Senza connessione non vedo la dispensa», «Cominciamo dalla tua
   cucina» count 0; restore, Riprova → the entry visible. Firestore: exactly one `pantry_items` doc, `qty`
   2. Red if `getPantryItems` uses `getDocs` (lie-fi resolves `[]`).
3. «should keep the list and its checks untouched after a load without network» — `seedWeekPlan` with
   `shoppingCheckedIds: ['spunta-fenicottero']` (any decoy id: the assertion is «unchanged»),
   `seedAdHocGroups` with «Torta gru». Sign in, cut, link «Lista della spesa» → the list banner; wait
   2 s; restore, Riprova → items shown. Firestore: `shoppingCheckedIds` and `adHocShoppingRecipes` deep-equal
   the seed. Red if the plan read resolves the cache (the page shows «Nessun piano…» and the test's
   assertion on the banner fails).
4. «should not open a second cooking session when the open one cannot be read» — `seedRecipe` «Risotto
   fenicottero», `seedCookingSession`; sign in, open `/ricette/{id}` (recipe cached), cut, link «Modalità
   Cottura» → the session banner, «Avvia modalità cottura» disabled; restore, Riprova → cooking mode.
   Firestore: exactly one `cooking_sessions` doc for the user. Red with today's silent catch (Avvia enabled;
   the test asserts `toBeDisabled`).

WORKFLOW § 3 `Browser tests:` line: re-measured on the whole run.

---

## 7. Guided verification

Fixtures: throwaway `e2e/scratch/offline-letture-seed.mjs` (Admin SDK, emulators):
- user «cuoca-fenicottero» with a local password chosen by the script;
- recipe «Risotto fenicottero» (riso 320 g, burro pellicano 40 g, servings 2);
- this week's plan with Monday lunch = that recipe, and one checked item;
- ad-hoc group «Torta gru»;
- pantry «burro pellicano» 100 g and «ornitorinco in scatola» 2 pz;
- an open cooking session on the recipe.

Throwaway `e2e/scratch/offline-letture-tour.mjs` calls `openTourWindows` with `afterOpen` (cut via
`context.route` on the emulator host, then a click on the sidebar link of the item under test).

- **A — Invarianza** (scripted). Expected: online, Dispensa, Lista, Pianificatore, Cottura and startup show
  the fixtures exactly as before. Existing E2E files are green (`auth-recipes`, `plan-shopping`,
  `pantry-cooking`, 06's `shopping-list`, 08's `plan-week`).
- **B — Cambio di contesto** (scripted). Expected: with the route cut, the script's `page.on('requestfailed')`
  counter for the emulator host is above zero, the Auth emulator still answers (the ID token refresh
  succeeds) and an Admin SDK read of the same documents still works. Proves the lie-fi is real and
  page-only, not a slow page or a dead emulator.
- **C — Comportamento nuovo** (scripted, Firestore read with the Admin SDK after each step):
  1. Startup under cut → banner, no `/login`; restore + Riprova → cookbook. `users/{uid}` unchanged.
  2. Dispensa under cut → offline banner, no empty state. `pantry_items` unchanged.
  3. Lista under cut → plan banner and ad-hoc banner. `shoppingCheckedIds` and `adHocShoppingRecipes`
     unchanged.
  4. «Aggiungi alla dispensa» opened before the pantry is read → «Salva» disabled. After restore → «burro
     pellicano» row says «aggiorna la scorta»; save → `qty` 100 → 150 g, still one document.
  5. Cottura under cut → session banner, «Avvia» disabled; restore + Riprova → resumes. One session doc.
  6. Cooking mode open (session resumed), cut, «Termina cottura» → banner «Serve la connessione per
     terminare la cottura…»; `cooking_history` has no document for the session, `pantry_items` unchanged,
     the session document still exists. With the whole emulator host cut the first read to fail is 21's
     `isCookingSessionOpen`; the pantry-only failure is Jest cooking test 4.
  7. Measure the delay from restore to the first successful Riprova (SDK backoff).
  8. Slow network: 200 throwaway recipes (12 ingredients, 8 steps, nutrition each) on a second throwaway
     user, Chromium CDP `Network.emulateNetworkConditions` at 1.6 Mbit/s down, 750 kbit/s up, 150 ms latency,
     open «Le mie ricette» → record the seconds to the first card. Expected: under 10 s (decision on
     `READ_TIMEOUT_MS`, § 3).
- **D — Sotto la UI** (scripted).
  1. Reading writes nothing: the `updateTime` of `users/{uid}`, the plan, the two pantry documents and
     the session document, read with the Admin SDK before C1 and after C5, is unchanged except for the
     pantry entry C4 saved on purpose; the user still has one session, two pantry documents and the same
     number of `categories` documents (the startup retry seeded nothing again).
  2. A first access that fails and is retried: a brand-new account through 13's `newAccountCredentials` and
     `registerThroughForm`, with `cutFirestore` installed before the form is submitted (Auth answers,
     Firestore does not). Expected: the startup banner on `/ricette`, the Auth account still there
     (`uidOfEmail` resolves), no `users/{uid}` document. After restore and «Riprova»: `users/{uid}`
     exists with the typed name and exactly the five default categories of 13's seed — not ten.
  3. The read door is the only reader: `read-gate.test.ts` green, and a deliberate `getDocs(` put back in
     `pantry.ts` turns it red with that file and line in the message (reverted before going on).
- **E — Casi negativi** (scripted).
  1. Pair: the owner's `/ricette/{own}` opens; the id of a recipe of a second user → «Ricetta non
     trovata» (`RecipeNotFound`), NOT the offline banner: `permission-denied` stays «not found», never
     «offline». `readStatusAs(second user, 'pantry_items/<owner's id>')` is 403, the owner's 200.
  2. «Esci» on the startup banner under cut → `/login`, no banner left; with the network back, signing in
     again opens the cookbook.
  3. A week the server says is empty is not an error: online, «Settimana successiva» on the list twice →
     «Nessun piano per questa settimana», no banner; a custom item added there is in
     `localStorage['shopping_list:<uid>:<week>']` and in no plan document.
- **F — Giro guidato** (at the owner's go, before the commit, windows opened by the tour script; one item per
  message; nothing dictated):
  1. Dispensa without network at 390 px: the ochre banner, its words, «Riprova» reachable with a thumb. Bug:
     empty-state illustration, red tone, cut text.
  2. Same banner in dark theme (the tour script passes 24's `localStorage: { theme: 'dark' }`, the key
     `next-themes` reads). Bug: low contrast.
  3. Startup without network (full page): «Senza connessione non vedo il tuo ricettario», «Riprova» and
     «Esci». Bug: blank page or login form.
  4. Cottura without network: banner above the setup, «Avvia» visibly disabled with «Controllo se hai già una
     cottura aperta…». Bug: «Avvia» looks tappable.
  5. «Aggiungi alla dispensa» with the network back: rows show «aggiorna la scorta». Bug: «Nuovo prodotto»
     for «burro pellicano».
  Not covered by the tour: a declared offline on a real phone (rollout step), the `online` auto-retry (Jest),
  the planner arrows (Jest).
- **G — Ripristino**: windows closed with `--chiudi`, collaudo count zero, fixtures removed, both scratch
  scripts deleted, outcome recorded in `doc/guide/guided-testing.md`, in the CLAUDE.md «Recent Changes»
  entry (it replaces the previous one) and as one «Guided tests closed» line (the oldest of the 8 goes).

---

## 8. Rollout

- Firestore rules and indexes: none to deploy.
- Env vars: none.
- Order: code only; one deploy.
- Owner-only steps, after the deploy:
  1. On the phone, open «Lista della spesa» (no navigation is needed after this, so the missing app server
     does not matter), switch on airplane mode and tap «Settimana successiva» three times (a week not opened
     in this session). Expected: «Senza connessione non vedo la lista della spesa» with «Riprova».
  2. Airplane mode off. Expected: that week's list (or «Nessun piano per questa settimana» if it has no plan)
     appears by itself, because the paused read resumes on the browser's `online` event; if the banner
     stays, «Riprova» brings it (SDK backoff in the first seconds, phase C step 7).
- The measure that closes: `read-gate.test.ts` green (zero direct reads), the four `offline.spec.ts` tests green
  on the whole run, phase C steps 7 and 8 recorded.

---

## 9. Documentation

| Document | Change | Net delta |
|---|---|---|
| CLAUDE.md | Outside the two capped blocks: «Firebase» + one bullet «Reads go only through `readQuery`/`readDoc` (`lib/firebase/server-read.ts`): a server answer or an error, never the cache; a Jest scan fails on any other `getDocs`/`getDoc`» (+175); «React Query» + one bullet «Screens take their state from `queryView()` (loading/offline/error/ready), never "empty" from `isLoading`; unread data renders `QueryStateBanner` with Riprova, never an empty state» (+183). The startup `authError` detail lives in AGENTS.md (row below), not here. «Recent Changes»: this session's entry REPLACES the previous one (one entry kept; ≈ 600 characters: read door, `queryView`, `QueryStateBanner`, startup banner, measured slow-network time). «Guided tests closed»: one line in (≈ +100), the oldest of the 8 lines out. | +358 outside the two blocks |
| AGENTS.md | (1) Row `:56` «React Query + user null» rewritten in its slot (no earlier spec rewrites it; spec 31 starts from this text), final row: «\| React Query + user null \| Query runs before auth is ready; a disabled query shown as "no data" \| Always add `enabled: !!user` (and `!!recipeId` where needed), and pass the same `enabled` to `queryView()`: a disabled query is `'loading'`, never an empty state \|» (+138). (2) Starting from the text specs 08 and 12 leave (08 creates the row; 12 adds «, and can be older than the plan» to the gotcha cell, «, or «Ricetta eliminata» on a recipe saved a moment ago or on another device» to the problem cell and «; never judge a recipe deleted from its absence: `useRecipeLookup` reads that id on its own» to the fix cell): the row «`useRecipes()` returns `[]` while loading or failed» is rewritten in its slot — gotcha: «Not read ≠ empty: `useRecipes()` returns `[]` while loading, failed or paused, and can be older than the plan»; problem: «On a weak network an empty pantry, «Nessun piano per questa settimana», «Ricetta non trovata», an empty cookbook → an empty plan saved, duplicate pantry entries, or «Ricetta eliminata» on a recipe saved a moment ago or on another device; `getDocs` resolves the memory cache once the SDK is Offline, `isLoading` is false while a query is paused»; fix: «Read only through `readQuery`/`readDoc` (`lib/firebase/server-read.ts`, guarded by `read-gate.test.ts`), derive screen state with `queryView()` (`useRecipes().error` and 08's `getRecipesAvailability()` cover offline), render `QueryStateBanner` (offline ochre, error rust, Riprova); an unreadable profile at startup sets `authError` (shell banner with Riprova/Esci), never a redirect; never judge a recipe deleted from its absence: `useRecipeLookup` reads that id on its own». This is the one network row of the file: spec 28 places its write row next to it (+547 over the row 12 leaves). (3) § 3 React Query Patterns snippet (`:197-201`, no earlier spec rewrites it) rewritten: the `useQuery` line is assigned to `q`, followed by «// ✅ What the screen shows: loading/offline/error/ready, never "empty" from isLoading» and `const status = queryView({ status: q.status, fetchStatus: q.fetchStatus, data: q.data, error: q.error, enabled: !!user });` (+219). (4) § 6 «Delight shared states», the `StatusBanner` bullet (`:315`, no earlier spec rewrites it) rewritten: «`StatusBanner` for inline info/success/warning/error; `QueryStateBanner` (built on it) for data that could not be read: offline ochre, error rust, always Riprova» (+109). | +1,013 |
| doc/guide/pantry-matching.md | Starting from the text specs 06, 07, 10, 15, 16 and 18-25 leave. «Philosophy» (`:32-37`; specs 16, 18 and 20 cite it, none rewrites it): + «The safe failure holds only on a pantry read from the server: the batch rows wait for that read, and «Termina cottura» stops with nothing written when it cannot re-read the pantry» (21's «End-of-cooking deduction» text already says the same for the finish). «Checked items → pantry» intro paragraph (`:110-111`; 21 and 23 rewrite only the bullets below it): + «Rows are built once per opening, when the pantry and the department overrides are read, and cleared on close». | +290 |
| doc/guide/guided-testing.md | «Traps» (new entry: no existing trap covers it): lie-fi = `cutFirestore` on the emulator host, not `context.setOffline` (it also cuts the app server), and the SDK backoff with the delay measured in phase C step 7. «The guided tour's windows»: the `afterOpen` option, in the paragraph 01 writes on `prepareContext`. «Closed guided tests»: the record of this guided test. | +1,500 |
| WORKFLOW.md § 3 | `Browser tests:` line re-measured on the whole run. | ±20 |
| README.md | `:534` «Offline support» removed (no earlier spec touches `:530-536`; 34 handles `:532-533`). | −20 |
| DESIGN.md | § 5 Components (`:162`, no earlier spec edits it): + «Read-failure banner (`QueryStateBanner`): warning + WifiOff without network, danger + AlertTriangle for other read errors, always Riprova; unread data never renders an empty state». | +230 |
| Draft Release Temp.md | 🐛 Bug Fixes: «Fixed the pantry, the shopping list, the planner and the recipe pages showing an empty pantry, "no plan for this week" or "recipe not found" when the connection was weak or missing: they now say the data could not be read and offer Riprova.» · «Fixed the app staying on a blank page when the profile could not be read at startup.» · «Fixed "Aggiungi alla dispensa" creating duplicate entries when the pantry had not been read.» · «Fixed cooking mode allowing a second session when the open one could not be read.» | +650 |
| Code comments | `server-read.ts` header; `query-view.ts`; `providers.tsx` networkMode; `usePantry`, `useRecipes`, `useShoppingList` doc blocks; `auth-context.tsx` docblock; `protected-route.tsx`; cooking page header (`:53`); `AddCheckedToPantrySheet` effect; planner `goToWeek`; `PlannerHeader` prop; Firestore module headers. | n/a |

---

## 10. Out of scope

- Mutations `networkMode: 'always'`, `runGuardedWrite`, `trackWrite`/`usePendingWrites`, `NetworkIndicator`,
  `beforeunload`, double-tap locks, `handleStartCooking`'s strict re-read and resume, write timeouts on sheets
  → **28** offline-guarded-writes (it appends to `e2e/offline.spec.ts`).
- Checks surviving an app closed offline (D45) → **29** shopping-offline-check-log.
- Family profile page offline/error state (`useFamilyProfile` with `queryView`) → **30** family-profile.
- Drawing the shell before the profile read; the cost of the startup reads → **31** startup-reads-performance.
- README «Real-time synchronization» and «Cloud Firestore 10.7» (`:532-533`), which the code contradicts → **34**
  docs-tests-alignment.
- `queryView` on the remaining pages (statistiche, cotture-in-corso paused state, assistente-ai recipe context,
  profilo-famiglia layout), the final visual of `QueryStateBanner` → **next planning session, redesign**.
- The planner's saved-plans read failing alone (08 § 3 #13: `refreshSavedPlans(...).catch(console.error)`,
  the week chips and the duplicate banner absent, no notice; after this spec it fails without network
  instead of resolving `[]`, same screen) → **next planning session, redesign**.
- A pantry creation from «Aggiungi» (`PantryAddSheet`) without network → **28** (write timeouts on sheets).
- Department overrides unread → dictionary fallback without notice → **next planning session, shopping list**.
- Persistent IndexedDB cache / an offline app (rejected by A1/A3) → **next planning session, shopping list**,
  only if the owner reverses A1.

---

## 11. Contracts and files

Created (identical names in later specs):
- `readQuery<T>(q: Query<T>): Promise<QuerySnapshot<T>>`, `readDoc<T>(ref: DocumentReference<T>): Promise<DocumentSnapshot<T>>`, `READ_TIMEOUT_MS = 15000`, `withReadTimeout<T>(read: Promise<T>, timeoutMs?: number): Promise<T>` — `src/lib/firebase/server-read.ts`.
- `class OfflineReadError extends Error { readonly code: 'unavailable' }`, `isOfflineError(e: unknown): boolean` — same file.
- `type QueryView = 'loading' | 'offline' | 'error' | 'ready'`, `interface QueryViewInput`, `queryView(q: QueryViewInput): QueryView` — `src/lib/utils/query-view.ts`.
- `QueryStateBanner({ state: 'offline'|'error'; what: string; onRetry: () => void; retrying?: boolean; description?: ReactNode; secondaryAction?: ReactNode; className?: string })` — `src/components/ui/query-state-banner.tsx`.
- `AuthContextType` + `authError: Error | null; retryAuthSync(): Promise<void>` — `src/lib/context/auth-context.tsx`.
- `usePantry(): { items: PantryItem[]; status: QueryView; isLoading: boolean; isSuccess: boolean; refetch(): void; addItem; updateItem; changeStock; deleteItem }` — `src/lib/hooks/usePantry.ts` (`changeStock` is 21's).
- Cooking page `sessionStatus: QueryView` (replaces 25's `isCheckingSession`; read by 28) — `src/app/(dashboard)/ricette/[id]/cooking/page.tsx`.
- `PlannerHeader` + `weekNavigationDisabled?: boolean` — `src/components/meal-planner/PlannerHeader.tsx`.
- `type ShoppingPlanState = 'loading'|'offline'|'error'|'none'|'ready'`; `UseShoppingListReturn` + `planState: ShoppingPlanState; adHocState: QueryView` (`hasPlan = planState === 'ready'`; 06's `planError`/`adHocError` derived) — `src/lib/hooks/useShoppingList.ts`.
- `useRecipes()` + `status: QueryView` — `src/lib/hooks/useRecipes.ts`; `useCategories()` + `status: QueryView` — `src/lib/hooks/useCategories.ts`.
- `cutFirestore(page: Page): Promise<() => Promise<void>>` — `e2e/support/backend.ts`.
- `openTourWindows(options: { email: string; password: string; windows: { url: string; title?: string }[]; base?: string; minutes?: number; width?: number; height?: number; prepareContext?: (context: BrowserContext) => Promise<void>; afterSignIn?: (page: Page) => Promise<void>; localStorage?: Record<string, string>; afterOpen?: (page: Page, index: number) => Promise<void> }): Promise<string>` — `scripts/collaudo-finestre.mjs` (`afterOpen` is new here; `prepareContext` is 01's, `afterSignIn` 13's, `localStorage` 24's; `Page`, `BrowserContext` from `@playwright/test`).

Used:
- 01, 13, 24: `openTourWindows` with their options `prepareContext`, `afterSignIn`, `localStorage`
  (`scripts/collaudo-finestre.mjs`; the tour uses 24's `localStorage` for the dark theme).
- 06: `UseShoppingListReturn` (`planError`, `adHocError`, `retry`), the «no data → no write» rule,
  `shoppingListBlocks(planError: boolean, adHocError: boolean, adHocGroupCount: number): ShoppingListBlocks`
  (`src/lib/utils/shopping-state.ts`, kept as the page's rule) and `ShoppingListContent`'s `canAddCustom`, `seedAdHocGroups`.
- 08: `loadStatus`/`initAttempt` init, `getMealPlansByWeek`/`getMealPlanByWeek`, `getRecipesAvailability`, `recipesReady`, `seedWeekPlan`.
- 10: `dispensa/page.tsx` shape and `page.test.tsx`.
- 12: `getRecipe` (null on permission-denied), `RecipeNotFound`, `getCookingSessionIdsForRecipe`, `seedCookingSession`, and its AGENTS.md
  row additions naming `useRecipeLookup` (kept in § 9's rewrite).
- 13: `seedFirstAccess`, `resolveFirstAccessProfile`, `PendingSignUp`, the generation guard; E2E helpers
  `newAccountCredentials`, `registerThroughForm`, `uidOfEmail`, `readStatusAs` (guided phases D and E).
- 15: `ricette/[id]/edit/page.test.tsx`.
- 17: `useCategories` and its test.
- 21: `handleFinishCooking`'s fresh pantry `fetchQuery`, `finishCookingErrorMessage`, `isCookingSessionOpen`,
  `usePantry().changeStock`, the sheet's `builtRef`/`overridesFetched` effect and its test, `pantry.test.ts`.
- 21: `buildPantryBatchOps(rows, today): { creations: PantryCreateData[]; changes: StockChange[] }` (named in
  the sheet test's assertion).
- 22: `targetsReady`, `loadTargetChoices` on the cooking page.
- 23: `buildPantryDraftRows(checked, pantryItems, overrides, allocation: ReadonlyMap<string, PantryAllocation>)`
  fed with the sheet's `pantryInfoById` prop; `storeInPantry(rows: PantryDraftRow[]): Promise<StoreInPantryResult>`
  (`UseShoppingListReturn`, passed to the sheet as a prop).
- 24: the cooking page's timer context and wake-lock hook (test mocks).
- 25: the session-lookup flow, `isStarting`, `openFoundSession`, `cookingHistoryEntryExists`, the
  stale-session question, and the name `sessionStatus` it hands over.
- 26: `lista-spesa/page.test.tsx` and its mocks.

**Explicit changes:**
- 13's `FIRST_ACCESS_ERROR` (`src/lib/utils/first-access.ts`) is deleted, and 13's seed-failure sign-out is
  replaced by `authError` (13 marked it interim).
- The session lookup state is `sessionStatus: QueryView`; 25's `isCheckingSession` is deleted.
- «Finish without deducting» is not taken: 21's stop-and-say stands.
- 08's planned replacement of `getRecipesAvailability` by `queryView` is not taken: decision 4 makes
  `useRecipes().error` cover offline.
- Mutation `networkMode: 'always'` is 28's, not this spec's.
- No shared-contract signature changes: `usePantry`'s full return keeps 21's `addItem`, `updateItem`,
  `changeStock`, `deleteItem` as they are.

Files touched:
- New: `src/lib/firebase/server-read.ts`, `src/lib/firebase/server-read.test.ts`,
  `src/lib/firebase/read-gate.test.ts`, `src/lib/utils/query-view.ts`, `src/lib/utils/query-view.test.ts`,
  `src/components/ui/query-state-banner.tsx`, `src/components/ui/query-state-banner.test.tsx`,
  `src/components/auth/protected-route.test.tsx`, `src/lib/hooks/usePantry.test.tsx`,
  `src/lib/hooks/useRecipes.test.tsx`, `src/app/(auth)/login/page.test.tsx`,
  `src/app/(dashboard)/ricette/page.test.tsx`, `src/app/(dashboard)/ricette/[id]/page.test.tsx`,
  `src/app/(dashboard)/ricette/[id]/cooking/page.test.tsx`, `e2e/offline.spec.ts`.
- Changed (code): `src/lib/firebase/categories.ts`, `src/lib/firebase/cooking-history.ts`,
  `src/lib/firebase/cooking-sessions.ts`, `src/lib/firebase/firestore.ts`, `src/lib/firebase/meal-plans.ts`,
  `src/lib/firebase/pantry.ts`, `src/lib/firebase/user-profile.ts`, `src/components/providers.tsx`,
  `src/lib/context/auth-context.tsx`, `src/lib/utils/first-access.ts` (13's file: `FIRST_ACCESS_ERROR`
  deleted), `src/components/auth/protected-route.tsx`, `src/app/(auth)/login/page.tsx`,
  `src/app/(auth)/register/page.tsx`, `src/lib/hooks/usePantry.ts`, `src/lib/hooks/useRecipes.ts`,
  `src/lib/hooks/useCategories.ts` (17's), `src/lib/hooks/useShoppingList.ts`,
  `src/components/shopping-list/AddCheckedToPantrySheet.tsx`, `src/components/meal-planner/PlannerHeader.tsx`,
  `src/app/(dashboard)/dispensa/page.tsx`, `src/app/(dashboard)/lista-spesa/page.tsx`,
  `src/app/(dashboard)/pianificatore/page.tsx`, `src/app/(dashboard)/ricette/page.tsx`,
  `src/app/(dashboard)/ricette/[id]/page.tsx`, `src/app/(dashboard)/ricette/[id]/edit/page.tsx`,
  `src/app/(dashboard)/ricette/[id]/cooking/page.tsx`, `e2e/support/backend.ts`, `scripts/collaudo-finestre.mjs`.
- Changed (tests of earlier specs): `src/lib/context/auth-context.test.tsx` (13),
  `src/lib/hooks/useShoppingList.test.tsx` (06), `src/lib/hooks/useCategories.test.tsx` (17),
  `src/components/shopping-list/AddCheckedToPantrySheet.test.tsx` (21), `src/app/(dashboard)/dispensa/page.test.tsx`
  (10), `src/app/(dashboard)/lista-spesa/page.test.tsx` (26), `src/app/(dashboard)/pianificatore/page.test.tsx`
  (08), `src/app/(dashboard)/ricette/[id]/edit/page.test.tsx` (15), and the Jest fakes of § 4.10:
  `src/lib/firebase/meal-plans.test.ts` (08/09/22), `src/lib/firebase/firestore.test.ts` (12/15),
  `src/lib/firebase/categories.test.ts` (04/17), `src/lib/firebase/pantry.test.ts` (21).
- Docs: `CLAUDE.md`, `AGENTS.md`, `WORKFLOW.md` (§ 3), `doc/guide/pantry-matching.md`,
  `doc/guide/guided-testing.md`, `README.md`, `DESIGN.md`, `Draft Release Temp.md`.

---

## 12. Size and model

**L — Opus 5.5 · medium.**
- It is L because it touches every Firestore module, four hooks, the auth context, seven dashboard pages
  plus login and register, and it adapts tests and fakes left by specs 06, 08, 10, 12, 13, 15, 17, 21 and 26.
- It creates the series' most reused shared contracts: the read door, `queryView`, `QueryStateBanner`,
  `authError`, and the `usePantry`/`useShoppingList` states. Specs 28-34, Batch Cooking, the shopping list
  and the redesign build on them.
- Medium is enough: every choice is fixed here, the pure code is written and run, and every criterion closes
  on a test.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **L**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/27-offline-certified-reads.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/27-offline-certified-reads.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
  tutto. Se un nome, una firma o un file che la spec cita non esiste più così, fermati e dimmelo
- Leggi doc/evoluzioni/00-INDICE.md (decisioni, contratti condivisi, regole della serie) e
  controlla con un grep che i contratti che questa spec USA esistano con quella firma
- Leggi WORKFLOW.md (regole di sessione e di collaudo; l'ultima sezione dice come si
  applicano in questo repo)
- Leggi AGENTS.md (pattern, convenzioni, gotcha)
- CLAUDE.md (l'indice: che cos'è e dove sta ogni cosa, lo stato corrente) è già nel
  contesto: usalo per trovare la guida giusta
- Leggi doc/guide/pantry-matching.md PRIMA di scrivere codice in quel dominio: questa spec lo tocca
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
  riga della spec 27 nella tabella dell'indice passano a «implemented <data>»
```
