# 25 — Cooking sessions and statistics: stale sessions, resume or restart

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 12, 15, 21, 22, 24 · **Size**: M · **Model**: Opus 5.5 · medium

Line numbers: commit de6e64a, 2026-12-10. This spec is implemented after specs 01-24: it starts from
the code they leave. Where it touches code that an earlier spec rewrites or creates (specs 12, 15, 21,
22, 24), the dependency is named and the contract quoted from that spec.

Defect ids appear only in this spec, never in code, comments or test names.

## 1. The problem today

### 1.1 G3-g3-stale-cooking-session-resume-1 — any existing session is resumed silently (medium)
`src/app/(dashboard)/ricette/[id]/cooking/page.tsx`, `initSession` in the effect at :152-179.
`getCookingSession` (:161) returns a session; :165-169 restore checks, servings and set
`isSetupMode(false)`. No look at `startedAt`/`lastUpdatedAt`, no «Riprendi / Ricomincia». The page has
no way to restart: its only `deleteCookingSession` is inside `finalizeCooking` (:377), which writes
history. «Esci dalla modalità cottura» (:525-533) is a plain `router.push`, so the session stays by
design. Case: day 1, start for 6, check 10 of 15, «Esci»; day 30, «Modalità Cottura» from the recipe
(`ricette/[id]/page.tsx:73-75`) → cooking mode at 67% for 6 people, no setup screen.

### 1.2 G3-g3-stale-cooking-session-resume-2 — a surviving finished session reuses its id (low)
Same page, `handleFinishCooking` :307-322 and `finalizeCooking` :339-391. If `deleteCookingSession`
(:377) rejects after `createCookingHistoryEntry` (:370-376) succeeded, the session survives. Reopened
later it is resumed (:162-169) at 100%; `finalizeCooking` writes `setDoc(cooking_history/<same id>)`
(`src/lib/firebase/cooking-history.ts:67-68`) and overwrites the earlier cooking's `completedAt` and
`servings`: two cookings, one history entry. With `pantryDeducted: true` (:310-313, :344-348) the
second cooking also skips the deduction. Trigger is narrow (a server rejection, not offline), but the
data already in production may hold such sessions.

### 1.3 G1-cooking-stats-7 — double tap or two tabs create two sessions (medium)
`handleStartCooking` :205-231. The button (:475-482) is never disabled; the handler awaits
`createCookingSession` (`cooking-sessions.ts:90-110`, `addDoc` at :97, random id, no prior read)
and then re-queries (:213), so a second tap re-enters during the server round trip. The `sessionId`
returned at :210 is unused. `getCookingSession` returns `snapshot.docs[0]` (:68) of an unordered query:
an arbitrary duplicate is resumed. The comments at `cooking-sessions.ts:21` and :51-52 promise «one
session per (recipeId, userId)», which nothing enforces. `finalizeCooking` deletes one session; the
other stays in /cotture-in-corso.

### 1.4 G2-g2-two-devices-whole-array-writes-4 — checks overwrite each other across devices (medium)
`handleToggleIngredient` :262-278 and `handleToggleStep` :283-299 compute the whole array from React
state loaded once (:146, :166-167) and write it with `updateCookingSession` (`cooking-sessions.ts:121-131`,
plain `updateDoc`). Phone checks i1-i6 → `[i1..i6]`; tablet, loaded with `[]`, checks i7 → writes `[i7]`:
Firestore keeps only i7. AGENTS.md Quick Reference «Array field rewritten from a cached copy» prescribes
`arrayUnion`. The uncalled `toggleIngredientChecked`/`toggleStepChecked` (:187-227) repeat the pattern.

### 1.5 G1-ui-a11y-design-22 — one tap on the checkbox toggles twice (low)
`src/components/recipe/ingredient-list-collapsible.tsx:180` (`<li onClick>`) contains the checkbox with
`onChange` at :192; same at :257/:269. `steps-list-collapsible.tsx:216/:228` and :342/:354 (a `<div>`
row). React fires `onChange` from the click, then the click bubbles to the row: two calls. Measured
in the planning session with the repo's React 18 and jsdom (section 4.9): «TODAY checkbox click → 2 call(s)». In the
cooking page both calls read the same closure, so the state ends right but two identical
`updateCookingSession` writes leave per tap; with a functional state update the two would cancel
(that run shows `checked = false` after one tap).

### 1.6 G1-cooking-stats-10 — progress counts ids that no longer exist (medium)
Cooking page `calculateProgress` :120-130: `(checkedIngredients.length + checkedSteps.length) / total`;
`isComplete = progress >= 1` (:407); counter :610; «Termina cottura» `disabled={!isComplete || …}`
(:615). `cotture-in-corso/page.tsx` `calculateProgress` :99-107 and counters :199, :208. A recipe edited
during a cooking keeps the removed ids in the session. Case: 3+4 items, 3 checked ingredients removed
by the edit (3 left), 4 steps checked → (3+4)/7 = 1, «Termina cottura» enabled with 3 ingredients
unchecked. «In cucina» with 3 stale checks and 2 items left: 150%, bar `width: 150%` (:187), «3 / 2».

### 1.7 G1-cooking-stats-13 — failed reads shown as empty states (low)
`src/app/(dashboard)/statistiche/page.tsx:22` reads only `data = []` and `isLoading`; a failed
`getUserCookingHistory` gives «Nessuna statistica ancora» (:39-45). `cotture-in-corso/page.tsx:48-51`
same, «Nessuna cottura attiva» at :116-128. `retry: false` globally (`src/components/providers.tsx`),
no global `onError`.

### 1.8 G1-cooking-stats-2 — «In cucina» empty on a deleted recipe (verification: medium)
Root (`getRecipe` throwing on a denied read, `firestore.ts:71-85`) is closed by spec 12 (spec 12 §4.8:
`getRecipe` maps permission-denied to null, orphan card «Ricetta eliminata»). What remains here is the
missing error state of 1.7 and the cooking page left open on another device after its session was
closed (spec 12 §10 hands it to this spec): every write then fails with permission-denied
(the update rule reads `resource.data.userId` of a missing document, `firebase/firestore.rules:49-53`)
and the catch at :275-277 / :296-298 only logs.

### 1.9 G1-rq-perf-5 — «Ultima volta» always «—», and it holds the FIRST cooking (medium)
`statistiche/page.tsx:95` passes `stat as unknown as CookingHistoryEntry` to `formatDate` (:13-17),
which reads `completedAt`; `RecipeCookingStat` (`cooking-history.ts:34-39`) has only `lastCompletedAt`
→ always «—». `getUserCookingHistory` orders `completedAt desc` (:81) and the aggregator overwrites
`lastCompletedAt` at every older entry (:102): it ends on the oldest, and the tie-break (:119-121)
ranks by first cooking. Proven on the repo code in the planning session («TODAY (repo code, contrast):
last = oldest and Ragù before Carbonara»).

### 1.10 G1-rq-perf-8 and G1-defect-classes-13 (a) — Statistiche stale after «Termina cottura» (medium)
Today `finalizeCooking` invalidates `pantryQueryKey` (:366) and `['cookingSessions', uid]` (:378), never
`['cookingHistory', uid]` (read only at `statistiche/page.tsx:24`): Statistiche opened less than 2
minutes before «Termina cottura» shows the cache without the new cooking. Closed by spec 21 before this
spec starts (spec 21 adopted choice 14: `finalizeCooking` invalidates `['cookingHistory', user.uid]`
after `finalizeCookingTx`, on both outcomes). Here the literal becomes `cookingHistoryQueryKey(user.uid)`,
the restart path that records a legacy session (4.6) adds the same invalidation, and E2E 9 is the
tracked proof (this half of G1-tests-tooling-7 is handed here by spec 17).

### 1.11 G1-rq-perf-9 and G1-defect-classes-13 (b) — «In cucina» progress stale (low)
`handleServingsChange` (:250), `handleToggleIngredient` (:272), `handleToggleStep` (:293) write the
session and invalidate nothing; «In cucina» reopened within 2 minutes shows the old percentage.

### 1.12 G3-g3-stale-cooking-session-resume-3 — sessions never expire, age invisible (low)
`getUserCookingSessions` (`cooking-sessions.ts:155-171`) reads all; cards show only «Iniziata il …»
(`cotture-in-corso/page.tsx:168-175`); `lastUpdatedAt` only orders. At most one session per recipe in
practice (resume by recipe), so the N+1 recipe reads are bounded.

### 1.13 G3-g3-stale-cooking-session-resume-6 — no tracked test of resume (low)
`e2e/pantry-cooking.spec.ts:68-94` covers only «Avvia → spunta tutto → Termina». No seed of an existing
session, none with `pantryDeducted`, no Jest test on the history aggregation
(`git ls-files` shows no test under `src/lib/firebase`).

### 1.14 G1-tests-tooling-6 (cooking half, handed by spec 17) — rejected session writes are silent (low)
Cooking page: `handleServingsChange` catch :253-255, `handleToggleIngredient` :275-277,
`handleToggleStep` :296-298 only `console.error`; the optimistic state set before the write (:244, :269,
:290) is never rolled back, no toast, although `toast` is imported (:37) and start/finish already report
through `setSessionError`. «In cucina» `handleConfirmDeleteSession` (`cotture-in-corso/page.tsx:73-88`):
the catch :82-84 only logs; `setPendingDeleteId(null)` is inside the `try` (:81), so the `ConfirmDialog`
stays open with no message; the file does not import `react-hot-toast` (imports :3-14). A rejection
comes only from the server (rules, permissions): offline, `updateDoc`/`deleteDoc` stay pending. Spec 17
hands this half here (spec 17 adopted choice 12 and § 10).

---

## 2. Goal and acceptance criteria

Goal: opening a cooking never resumes an old or already-finished session by surprise; one tap creates
one session; checks survive two devices; progress and statistics say the truth; a failed read is never
shown as «nothing».

- **AC1** — A session started more than 12 hours ago, opened from the recipe (or any link other than
  «Continua», or a reload), opens the dialog «Riprendere la cottura?» with the start moment, the last
  activity, progress and people; «Riprendi» resumes it untouched.
  Proof: E2E `should ask before resuming a cooking started more than 12 hours ago` (dialog visible;
  Firestore: same session id, `checkedIngredients` unchanged); Jest `decideSessionOnOpen`,
  `describeSessionToResume`.
- **AC2** — «Ricomincia» deletes the session, writes no history, touches no stock, clears the
  session's device timers, shows the setup (with spec 22's meal question); the next «Avvia» creates a
  new session. Proof: E2E `should start over on Ricomincia without writing history` (no session for the
  recipe, no history; then one session with a new id and empty checks).
- **AC3** — A session started 12 hours ago or less, or whose start is still pending, resumes with no
  dialog. Proof: E2E `should resume a recent cooking without asking`; Jest threshold cases.
- **AC4** — «Continua» on «In cucina» resumes the session its card shows without the dialog, whatever
  its age; the request leaves the address bar at once, so a reload of the same page asks again by age.
  A session whose history exists is still dropped (AC5). Proof: E2E `should resume from In cucina without
  asking and show the finished cooking on Statistiche` (no dialog after «Continua», at 30 h); E2E `should
  ask again on a reload after Continua` (URL without `riprendi`, reload → dialog); Jest
  `decideSessionOnOpen` resume-request cases, `readResumeRequest`, `withoutResumeRequest`; Jest «In
  cucina» page test (the «Continua» link names the session).
- **AC5** — A session whose `cooking_history/{sessionId}` exists is deleted on open and never resumed;
  that history entry is untouched. Proof: E2E `should drop a session whose cooking was already
  recorded` (session gone; `completedAt` equal to the seeded one).
- **AC6** — A legacy session with `pantryDeducted: true` and no history is never closed by the page on
  its own: it resumes or asks by age like any other (spec 21's «Termina cottura» closes it without
  deducting again). «Ricomincia» on it records it through `finalizeCookingTx` instead of deleting it: one
  history entry with id = session id, no stock change, session gone. Proof: E2E `should record a legacy
  cooking on Ricomincia` (history doc id = session id; pantry `qty` unchanged; session gone); spec 21's
  E2E «should close a session left half-way without deducting again» stays green unchanged.
- **AC7** — A double tap on «Avvia modalità cottura» creates one session; the page uses the id it
  created; duplicates already stored resume deterministically, and a cleared one makes the page read
  again before showing the setup. Proof: E2E `should create one session on a double tap`; Jest
  `pickResumeSession`.
- **AC8** — Checks made on two devices on the same session both persist. Proof: E2E `should keep the
  checks of two devices` (Firestore `checkedIngredients` = both ids).
- **AC9** — One tap on a checkbox calls the toggle once. Proof: Jest
  `ingredient-list-collapsible.test.tsx` and `steps-list-collapsible.test.tsx` (`toHaveBeenCalledTimes(1)`).
- **AC10** — Progress counts only ids present in the recipe now; never above 100%; «Termina cottura»
  unlocks only when every current item is checked. Proof: Jest `computeCookingProgress`; Jest «In cucina»
  page test (stale ids → «25%», «1 / 2»).
- **AC11** — «In cucina» shows «Ultima attività: …» and, past 7 days idle, «Ferma da N giorni»; nothing
  is deleted automatically. Proof: Jest page test; Jest `idleDaysToFlag`.
- **AC12** — «In cucina» and «Statistiche» show an error banner with «Riprova» when their read fails,
  never the empty state. Proof: Jest page tests (rejected read → «Riprova» visible, empty-state title
  absent; click → second read).
- **AC13** — «Ultima volta» is the latest cooking of the dish; equal counts rank by the latest cooking.
  Proof: Jest `cooking-stats.test.ts`; Jest «Statistiche» page test (`Ultima volta: 9 dicembre 2026`).
- **AC14** — After «Termina cottura», Statistiche shows the cooking at once and «In cucina» shows the
  current progress after checks, both within the 2-minute `staleTime`. Proof: E2E `should resume from In
  cucina without asking and show the finished cooking on Statistiche` (SPA navigation only).
- **AC15** — A cooking page whose session was closed elsewhere says so at the first failed write.
  Proof: E2E `should say the cooking was closed on another device`.
- **AC16** — A session write the server rejects for another reason shows «L'ultima modifica non è stata
  salvata…» on the cooking page; a rejected close in «In cucina» shows a toast and keeps the dialog open;
  a close of a session already gone elsewhere closes the dialog and refreshes the list. Proof: Jest «In
  cucina» page tests (rejected delete → `toast.error` called; denied delete → dialog closed, second read);
  Jest `isSessionGoneError` (which rejections are «gone» and which are reported); E2E 8 for the «gone»
  branch of the cooking page.

---

## 3. Decisions

Owner (from the series index § 4):
- **D20 (2026-12-10)** — «Chiedi se è vecchia»: a session already open for more than 12 hours asks
  «Riprendi»/«Ricomincia» showing since when it is open; below that it resumes by itself. Read here as
  age = now − `startedAt` («aperta da»); the dialog also shows the last activity. The question applies
  when the cooking is entered from the recipe (or any other link, or a reload); «Continua» in «In
  cucina» is the adopted exception of choice 2.
- **D27 (2026-12-10)** — deleting a recipe with a cooking in progress warns and closes the cooking:
  implemented by spec 12, not here.
- **D19 (2026-12-10)** — timers saved on the device (spec 24): every session this spec deletes or
  records also clears that session's device timers (`cookingTimers.clearSession`), and every session
  resumed or set up prunes the recipe's other timers (`cookingTimers.pruneRecipe`).
- **D55 (2026-12-10)** — «Per quale pasto?» (spec 22) applies after «Ricomincia», because «Ricomincia»
  leads to the same no-session path.

Adopted by the planner (reversible, in the series index § 4): idle sessions are only flagged («Ultima
attività», «Ferma da N giorni» past 7 days), never pruned by themselves; statistics keep reading the
full history. Fixed by spec 21 and kept here: the history entry's id is the session id and
`finalizeCookingTx` is the one close. A deterministic session id is therefore not used: a second
cooking of the same recipe would overwrite the history entry of the first.

Adopted here, reversible:
1. The «Riprendi / Ricomincia» question is the shared `ConfirmDialog`: confirm «Ricomincia»
   (destructive), cancel «Riprendi»; closing the dialog any way resumes. Reason: «Ricomincia» destroys
   progress, and CLAUDE.md requires `ConfirmDialog` for destructive confirmations; the safe default wins
   on Esc or backdrop.
2. «Continua» on «In cucina» ALWAYS resumes without asking: its link carries `?riprendi=<sessionId>`
   (`cookingResumeHref`), the cooking page reads it once with `window.location.search` inside the
   opening effect (the way spec 22 reads its plan keys) and drops it from the address bar at once with
   `window.history.replaceState(null, '', …)` (supported by the App Router,
   `node_modules/next/dist/docs/01-app/01-getting-started/04-linking-and-navigating.md:392-403`), keeping
   any other parameter. The question is waived only for the session the card named; a session whose
   history exists is still dropped (resuming it would overwrite that history entry at the next close).
   Reason: the tap on the card of that very cooking is already the choice to resume; D20's question
   protects the entry from the recipe, where an old session is a surprise. Stripping the parameter keeps
   a reload or a bookmark of the page on D20's rule.
3. A session whose history entry exists is deleted on open without a message. Reason: its cooking is
   already in the statistics; only a failed delete left it.
4. A legacy `pantryDeducted: true` session without history follows spec 21 (its AC6): it stays
   openable and is closed by «Termina cottura» without deducting again; this spec never closes it when
   the page opens: age (or «Continua») decides, as for any session. «Ricomincia» on it — a user action —
   records it through `finalizeCookingTx` with no stock changes (history dated the moment of
   «Ricomincia») instead of deleting it, and the dialog says so. Reason: the user confirmed «Termina
   cottura» back then and the stock was already scaled, so deleting it would lose a real cooking;
   closing it on open would write statistics with no user action and break spec 21's tracked flow
   (resume, then «Termina» closes it without deducting).
4b. The history check that cannot reach the server (offline, any error other than the rules' denial)
   counts as «unknown»: the session is judged by age only, never discarded. Reason: today a session found
   in the local cache resumes offline; a failed check must not turn that into a setup screen with an
   «Avvia» that fails too.
5. Double tap: synchronous lock plus a server re-read right before creating; the session is built from
   the returned id. The lock is this spec's provisional `startLockRef` (with `isStarting`): spec 28
   replaces both with `runGuardedWrite('start-cooking:' + recipeId)`, keeping the re-read and
   `pickResumeSession`. Two tabs racing within one round trip can still create two; they resume
   deterministically (latest `lastUpdatedAt`) and both stay visible in «In cucina». Reason: a strict
   guarantee needs a deterministic id, excluded above (it would overwrite the previous cooking's history).
6. Checks written per item with `arrayUnion`/`arrayRemove`; the other device's screen is not refreshed
   (no listeners, CLAUDE.md). Reason: closes the loss in Firestore; the display catches up on reopen.
7. Checkbox fix by `stopPropagation` in the checkbox's `onClick`, not by hiding it. Reason: keeps the
   accessibility tree and the existing E2E `getByRole('checkbox').check()` unchanged.
8. Session writes invalidate `['cookingSessions', uid]` when they start, not after the ack. Reason: the
   query is inactive while cooking, invalidation only marks it stale, and an offline write would never
   ack.
9. «Avvia modalità cottura» stays disabled until the opening check finishes (`isCheckingSession`), while
   starting (`isStarting`) and until spec 22's meal choices are loaded (`targetsReady`). Reason: the check
   and a tap could otherwise both act on the same found session (two deletes, the second denied), and
   spec 22 already gates the button on `targetsReady`.
10. The history aggregator moves to a pure module; the latest date is the max of `completedAt`,
    independent of input order. Reason: Jest cannot import `cooking-history.ts` without Firebase config.
    Timestamps are read through spec 15's `timestampMillis(value: unknown): number | null`
    (`src/lib/utils/timestamps.ts`), imported, never redefined: one helper per concept.
11. A session found to be already gone where the page expected it (delete or update answered by the
    rules' denial, or `not-found`) is treated as closed, never as a failure: «Ricomincia» goes on to the
    setup, the «In cucina» trash closes its dialog, a cooking-page write shows «Questa cottura non è più
    aperta». Reason: the rules deny any request on a missing document (`firebase/firestore.rules:49-53`
    read `resource.data.userId`), so «denied» on one's own session means «gone».
12. Rejected session writes for any other reason are reported (spec 17 hands this here): on the cooking
    page through the existing `sessionError` banner, in «In cucina» with `toast.error`. The optimistic
    check stays on screen. Reason: the existing banner is already the page's error surface; a rollback
    of one check would fight a second device's write.

Overturned earlier: none for this area (D22 → D46 concerns the recipe form, spec 15).

---

## 4. The solution

### 4.1 Schema and data
No new field, no migration, no rule, no index. `CookingSession` (`src/types/index.ts:317-333`) is read
as is: `startedAt`/`lastUpdatedAt` may be null while a `serverTimestamp()` is pending (guarded by spec
15's `timestampMillis`, `src/lib/utils/timestamps.ts`); `pantryDeducted` is read only (spec 21 stops
writing it). `targets` (spec 22) is passed through untouched. Checks stay arrays of ids; stale ids are filtered at read time, never cleaned.
Duplicate sessions already stored stay; they resume deterministically and remain deletable from «In
cucina».

### 4.2 Pure module `src/lib/utils/cooking-session-rules.ts` (new)
Run in the planning session of 2026-12-10 (runner not in the repo): this module and 4.3 were
transpiled with the repo's TypeScript (spec 12's `firestore-errors.ts` and spec 15's `timestamps.ts`
standing in with the code of specs 12 § 4 and 15 § 4.2) and exercised with 27 checks, all green; the
strict type check with `noUnusedLocals` was clean. Mutation probes, each red then restored: the resume
request checked before the history; the resume-request line removed; `params.delete` removed from
`withoutResumeRequest`.

```ts
import type { CookingSession, Recipe } from '@/types';
import { firestoreErrorCode } from '@/lib/utils/firestore-errors';
import { timestampMillis } from '@/lib/utils/timestamps';

/**
 * Pure rules of an open cooking session: progress, which session to resume, what to do
 * with one found when the cooking page opens, and how its age is described.
 *
 * No Firebase SDK import: the cooking page, «In cucina» and the tests share these rules.
 */

/** A session started longer ago than this asks «Riprendi» / «Ricomincia» instead of resuming. */
export const RESUME_PROMPT_AFTER_MS = 12 * 60 * 60 * 1000;

/** «In cucina» flags a session idle for longer than this many days. Never pruned. */
export const IDLE_SESSION_FLAG_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/** React Query key of the open sessions read by «In cucina». */
export const cookingSessionsQueryKey = (uid: string) => ['cookingSessions', uid] as const;

/** Query parameter «Continua» adds to the cooking link: the tap on the card already chose to resume. */
export const RESUME_QUERY_KEY = 'riprendi';

/** Link of «Continua» in «In cucina»: the cooking page resumes THIS session without asking. */
export function cookingResumeHref(recipeId: string, sessionId: string): string {
  return `/ricette/${recipeId}/cooking?${RESUME_QUERY_KEY}=${encodeURIComponent(sessionId)}`;
}

/** The session id «Continua» asked to resume, read from `window.location.search`; null when absent or empty. */
export function readResumeRequest(search: string): string | null {
  const value = new URLSearchParams(search).get(RESUME_QUERY_KEY);
  return value ? value : null;
}

/**
 * The same query string without the resume request (other parameters kept, «?» included
 * only when something is left). The page writes it back with history.replaceState once it
 * has read the request, so a reload or a bookmark of the page asks again.
 */
export function withoutResumeRequest(search: string): string {
  const params = new URLSearchParams(search);
  params.delete(RESUME_QUERY_KEY);
  const rest = params.toString();
  return rest ? `?${rest}` : '';
}

export interface CookingProgress {
  ingredientsDone: number;
  ingredientsTotal: number;
  stepsDone: number;
  stepsTotal: number;
  done: number;
  total: number;
  /** 0..100, rounded */
  percent: number;
  /** Every current ingredient and step is checked (false for an empty recipe). */
  isComplete: boolean;
}

/**
 * Progress counted on the recipe AS IT IS NOW: a checked id that no longer exists in the
 * recipe (item removed by an edit during the cooking) counts for nothing, so the result can
 * never pass 100% and «Termina cottura» never unlocks with a current item unchecked.
 * The session's arrays are not cleaned: they are filtered at read time.
 */
export function computeCookingProgress(
  recipe: Pick<Recipe, 'ingredients' | 'steps'>,
  checkedIngredients: readonly string[],
  checkedSteps: readonly string[]
): CookingProgress {
  const checkedIngredientSet = new Set(checkedIngredients);
  const checkedStepSet = new Set(checkedSteps);
  const ingredientsDone = recipe.ingredients.filter((item) => checkedIngredientSet.has(item.id)).length;
  const stepsDone = recipe.steps.filter((step) => checkedStepSet.has(step.id)).length;
  const ingredientsTotal = recipe.ingredients.length;
  const stepsTotal = recipe.steps.length;
  const done = ingredientsDone + stepsDone;
  const total = ingredientsTotal + stepsTotal;
  return {
    ingredientsDone,
    ingredientsTotal,
    stepsDone,
    stepsTotal,
    done,
    total,
    percent: total === 0 ? 0 : Math.round((done / total) * 100),
    isComplete: total > 0 && done === total,
  };
}

type SessionTimes = Pick<CookingSession, 'startedAt' | 'lastUpdatedAt'>;

/**
 * The session to resume when several exist for one recipe (two taps or two tabs before the
 * lock existed): the most recently touched one, ties broken by the later start, then by id.
 * Deterministic, unlike the first document of an unordered query.
 */
export function pickResumeSession<T extends SessionTimes & { id: string }>(sessions: readonly T[]): T | null {
  if (sessions.length === 0) return null;
  const rank = (session: T) => [
    timestampMillis(session.lastUpdatedAt) ?? Number.POSITIVE_INFINITY,
    timestampMillis(session.startedAt) ?? Number.POSITIVE_INFINITY,
  ];
  return [...sessions].sort((a, b) => {
    const [aUpdated, aStarted] = rank(a);
    const [bUpdated, bStarted] = rank(b);
    if (aUpdated !== bUpdated) return bUpdated - aUpdated;
    if (aStarted !== bStarted) return bStarted - aStarted;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  })[0];
}

/**
 * What the cooking page does with the session it found:
 * - 'discard': its history entry already exists, so a past «Termina cottura» wrote the history
 *   and only the session delete failed. Delete it, no history, no pantry, then the setup.
 *   This wins over everything: resuming it would overwrite that history entry at the next close.
 * - 'resume': «Continua» in «In cucina» named this session (`resumeRequested`), or it started
 *   within 12 hours, or its start is still pending → resume silently.
 * - 'ask': started more than 12 hours ago and opened from anywhere else → «Riprendi» / «Ricomincia».
 *
 * `historyEntryExists` is null when the check could not reach the server (offline): the
 * session is then judged by the request and its age only, never discarded on a guess.
 */
export type SessionOpenAction = 'discard' | 'ask' | 'resume';

export function decideSessionOnOpen(
  session: Pick<CookingSession, 'startedAt'>,
  historyEntryExists: boolean | null,
  nowMs: number,
  resumeRequested: boolean = false
): SessionOpenAction {
  if (historyEntryExists === true) return 'discard';
  if (resumeRequested) return 'resume';
  const startedMs = timestampMillis(session.startedAt);
  if (startedMs === null) return 'resume';
  return nowMs - startedMs > RESUME_PROMPT_AFTER_MS ? 'ask' : 'resume';
}

/**
 * Whether «Ricomincia» must record the session as a finished cooking instead of deleting it:
 * a legacy session marked `pantryDeducted` had its «Termina cottura» confirmed and its stock
 * scaled, and only the history write was missing. Deleting it would lose a real cooking.
 */
export function restartRecordsCooking(session: Pick<CookingSession, 'pantryDeducted'>): boolean {
  return session.pantryDeducted === true;
}

/**
 * Whether a rejected request on a session means it is gone (closed on another device, or
 * its recipe deleted): the rules read resource.data of the missing document and deny the
 * request. 'not-found' is accepted too, in case the server answers that first.
 */
export function isSessionGoneError(err: unknown): boolean {
  const code = firestoreErrorCode(err);
  return code === 'permission-denied' || code === 'not-found';
}

/** Whole days since the last activity when it passes the idle flag, otherwise null. */
export function idleDaysToFlag(lastUpdatedAt: CookingSession['lastUpdatedAt'], nowMs: number): number | null {
  const updatedMs = timestampMillis(lastUpdatedAt);
  if (updatedMs === null) return null;
  const elapsed = nowMs - updatedMs;
  if (elapsed <= IDLE_SESSION_FLAG_DAYS * DAY_MS) return null;
  return Math.floor(elapsed / DAY_MS);
}

/**
 * «3 dicembre alle 19:40» — the year is added only when it is not the current one.
 * Local time (Europe/Rome for the users), Italian month names.
 */
export function formatSessionMoment(ms: number, nowMs: number): string {
  const date = new Date(ms);
  const sameYear = date.getFullYear() === new Date(nowMs).getFullYear();
  const day = date.toLocaleDateString('it-IT', {
    day: 'numeric',
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  const time = date.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  return `${day} alle ${time}`;
}

/** Text of the «Riprendi» / «Ricomincia» dialog. */
export function describeSessionToResume(
  session: Pick<CookingSession, 'startedAt' | 'lastUpdatedAt' | 'servings' | 'pantryDeducted'>,
  progress: Pick<CookingProgress, 'done' | 'total'>,
  nowMs: number
): string {
  const startedMs = timestampMillis(session.startedAt);
  const updatedMs = timestampMillis(session.lastUpdatedAt);
  const parts: string[] = [];
  if (startedMs !== null) parts.push(`L'hai iniziata il ${formatSessionMoment(startedMs, nowMs)}`);
  if (updatedMs !== null && (startedMs === null || updatedMs - startedMs >= 60_000)) {
    parts.push(`ultima attività il ${formatSessionMoment(updatedMs, nowMs)}`);
  }
  const people = session.servings ? `, per ${session.servings} ${session.servings === 1 ? 'persona' : 'persone'}` : '';
  const sentence = parts.join(', ');
  const head = sentence ? `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}. ` : '';
  const done = progress.done === 1 ? 'Fatto 1 elemento' : `Fatti ${progress.done} elementi`;
  const restart = restartRecordsCooking(session)
    ? 'La dispensa era già stata aggiornata: «Ricomincia» salva questa cottura tra quelle concluse.'
    : '«Ricomincia» cancella questo avanzamento.';
  return `${head}${done} su ${progress.total}${people}. ${restart}`;
}
```

Observed output in that run: «L'hai iniziata il 3 dicembre alle 19:40, ultima attività il 4
dicembre alle 20:10. Fatti 7 elementi su 15, per 6 persone. «Ricomincia» cancella questo avanzamento.»
Legacy deducted session: «L'hai iniziata il 3 dicembre alle 19:40. Fatti 4 elementi su 4, per 2 persone.
La dispensa era già stata aggiornata: «Ricomincia» salva questa cottura tra quelle concluse.»

### 4.3 Pure module `src/lib/utils/cooking-stats.ts` (new)
Checked in the same planning-session run (the aggregator checks, including the contrast against the repo's current code).

```ts
import type { CookingHistoryEntry } from '@/types';
import { timestampMillis } from '@/lib/utils/timestamps';

/** React Query key of the cooking history read by «Statistiche». */
export const cookingHistoryQueryKey = (uid: string) => ['cookingHistory', uid] as const;

export interface RecipeCookingStat {
  recipeId: string;
  /** Title of the most recent entry: a recipe renamed later shows its latest name. */
  recipeTitle: string;
  completionCount: number;
  /** The LATEST completion; null only while every entry's completedAt is still pending. */
  lastCompletedAt: CookingHistoryEntry['completedAt'] | null;
}

/**
 * Per-recipe statistics, most cooked first, ties broken by the most recent completion.
 *
 * Independent of the input order: the latest completion is the maximum of `completedAt`,
 * not the first or last entry seen. A null `completedAt` (serverTimestamp still pending in
 * the local cache) counts the cooking but never stands for its date.
 */
export function aggregateCookingHistoryByRecipe(historyEntries: readonly CookingHistoryEntry[]): RecipeCookingStat[] {
  const statsByRecipe = new Map<string, RecipeCookingStat & { lastMs: number | null }>();

  for (const entry of historyEntries) {
    const entryMs = timestampMillis(entry.completedAt);
    const existing = statsByRecipe.get(entry.recipeId);
    if (!existing) {
      statsByRecipe.set(entry.recipeId, {
        recipeId: entry.recipeId,
        recipeTitle: entry.recipeTitle,
        completionCount: 1,
        lastCompletedAt: entryMs === null ? null : entry.completedAt,
        lastMs: entryMs,
      });
      continue;
    }
    existing.completionCount += 1;
    if (entryMs !== null && (existing.lastMs === null || entryMs > existing.lastMs)) {
      existing.lastMs = entryMs;
      existing.lastCompletedAt = entry.completedAt;
      existing.recipeTitle = entry.recipeTitle;
    }
  }

  return Array.from(statsByRecipe.values())
    .sort((a, b) => {
      if (b.completionCount !== a.completionCount) return b.completionCount - a.completionCount;
      return (b.lastMs ?? 0) - (a.lastMs ?? 0);
    })
    .map((stat) => ({
      recipeId: stat.recipeId,
      recipeTitle: stat.recipeTitle,
      completionCount: stat.completionCount,
      lastCompletedAt: stat.lastCompletedAt,
    }));
}
```

### 4.4 `src/lib/firebase/cooking-history.ts`
- `RecipeCookingStat` (:34-39) and `aggregateCookingHistoryByRecipe` (:92-123) are removed (moved to
  4.3; the only importer is `statistiche/page.tsx:5-8`).
- New, after `getUserCookingHistory`:

```ts
/**
 * Whether a history entry with this id exists among the user's. The cooking page asks it for
 * the session it is about to resume: an entry with the session's id means a past «Termina
 * cottura» already recorded this cooking.
 */
export async function cookingHistoryEntryExists(entryId: string): Promise<boolean> {
  try {
    const snapshot = await getDoc(doc(db, 'cooking_history', entryId));
    return snapshot.exists();
  } catch (error) {
    // The owner rules read resource.data of a missing document and DENY the get:
    // a denial means "no entry with this id among mine".
    if (isPermissionDeniedError(error)) return false;
    throw error;
  }
}
```
`isPermissionDeniedError` is spec 12's (`src/lib/utils/firestore-errors.ts`). Add `doc` and `getDoc` to
the `firebase/firestore` import (:1-11): spec 21 removed `doc` from it together with
`createCookingHistoryEntry`. Any other rejection (offline `unavailable`, server error) is rethrown; the
cooking page turns it into «unknown» (4.6).

### 4.5 `src/lib/firebase/cooking-sessions.ts`
- `getCookingSession` (:54-76) keeps its signature; :67-75 become
  `return pickResumeSession(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }) as CookingSession));`
  The read at :65 stays `getDocs` (spec 27 later replaces it with `readQuery`).
- New:

```ts
/**
 * Checks or unchecks ONE ingredient or step. arrayUnion/arrayRemove, never the whole array:
 * another device's checks on the same session survive.
 */
export async function setCookingSessionItemChecked(
  sessionId: string,
  field: 'checkedIngredients' | 'checkedSteps',
  itemId: string,
  checked: boolean
): Promise<void> {
  await updateDoc(doc(db, 'cooking_sessions', sessionId), {
    [field]: checked ? arrayUnion(itemId) : arrayRemove(itemId),
    lastUpdatedAt: serverTimestamp(),
  });
}
```
- Comments: :21 becomes «One session per (recipeId, userId) by convention: creation is locked against
  a double tap and re-reads first; duplicates left by a race resume through `pickResumeSession`»;
  :51-52 likewise. :29 and :140 stay for spec 34. `toggleIngredientChecked`/`toggleStepChecked`
  (:187-227) are untouched: dead code, left to the elision (series index § 10).

### 4.6 Cooking page — `src/app/(dashboard)/ricette/[id]/cooking/page.tsx`
Starting point: the page as specs 21, 22 and 24 leave it (`finalizeCookingTx` in `finalizeCooking`;
`targetOptions`, `selectedTargetKey`, `targetsReady`, `defaultServingsFor`, `applyTargetChoice`,
`loadTargetChoices` from spec 22, which reads its query with `window.location.search` inside effects;
`const cookingTimers = useCookingTimers()` from spec 24, with `pruneRecipe` calls in `initSession` and
`handleStartCooking` that move into `resumeSession`/`enterSetupMode` below, as spec 24 § 4.8 asks).

New imports: `Timestamp` from `firebase/firestore`; `computeCookingProgress`, `decideSessionOnOpen`,
`describeSessionToResume`, `restartRecordsCooking`, `isSessionGoneError`, `cookingSessionsQueryKey`,
`readResumeRequest`, `withoutResumeRequest` from `@/lib/utils/cooking-session-rules`; `cookingHistoryQueryKey` from `@/lib/utils/cooking-stats`;
`cookingHistoryEntryExists`; `setCookingSessionItemChecked`; `deleteCookingSession` (back: spec 21
dropped it from this page); `ConfirmDialog`. `finalizeCookingTx`, `getCookingSession` and `toast` (:37)
are already imported.

New state: `pendingResume: CookingSession | null`, `isRestarting`, `isCheckingSession` (initially
true), `isStarting`, `sessionClosedElsewhere`; ref `startLockRef = useRef(false)` — the provisional
start lock that spec 28 replaces with `runGuardedWrite('start-cooking:' + recipeId)`. Query parameter
`riprendi` (choice 2): read once in `initSession`, never stored in state.

Local functions (final shape):

```ts
const resumeSession = (session: CookingSession) => {
  setCookingSession(session);
  setCheckedIngredients(session.checkedIngredients);
  setCheckedSteps(session.checkedSteps);
  setServings(session.servings || defaultServingsFor(recipe!));
  setTargetsReady(true);
  setIsSetupMode(false);
  cookingTimers.pruneRecipe(recipeId, session.id);
};

/** The no-session path: the setup screen and the meal question. */
const enterSetupMode = () => {
  setCookingSession(null);
  setIsSetupMode(true);
  setTargetsReady(false);
  cookingTimers.pruneRecipe(recipeId, null);
  void loadTargetChoices(user!.uid, recipe!);
};

/** Deletes a session that must not be resumed: no history, no pantry. A session already gone counts as deleted. */
const discardSession = async (sessionId: string) => {
  try {
    await deleteCookingSession(sessionId);
  } catch (err) {
    if (!isSessionGoneError(err)) throw err;
  }
  cookingTimers.clearSession(sessionId);
  queryClient.invalidateQueries({ queryKey: cookingSessionsQueryKey(user!.uid) });
};

/**
 * @param resumeRequested «Continua» in «In cucina» named this very session: resume without asking.
 * @returns 'opened' when the session is resumed or asked about, 'cleared' when it was discarded
 */
const openFoundSession = async (session: CookingSession, resumeRequested: boolean): Promise<'opened' | 'cleared'> => {
  // Offline or any error other than the rules' denial: unknown, judged by the request and age only.
  const recorded = await cookingHistoryEntryExists(session.id).catch((err: unknown) => {
    console.error('Error checking the cooking history:', err);
    return null;
  });
  switch (decideSessionOnOpen(session, recorded, Date.now(), resumeRequested)) {
    case 'resume': resumeSession(session); return 'opened';
    case 'ask': setPendingResume(session); return 'opened';
    case 'discard': await discardSession(session.id); return 'cleared';
  }
};

/**
 * Reads the recipe's open session and settles it. Reads again after a discarded one:
 * a duplicate left by an old race may still be there. Three rounds at most.
 * @param resumeRequestId the session «Continua» asked to resume, or null
 */
const settleExistingSession = async (resumeRequestId: string | null): Promise<'opened' | 'none'> => {
  for (let round = 0; round < 3; round++) {
    const session = await getCookingSession(recipeId, user!.uid);
    if (!session) return 'none';
    if ((await openFoundSession(session, session.id === resumeRequestId)) === 'opened') return 'opened';
  }
  return 'none';
};
```

What each case does:
- History check offline: `null` → request and age rule. A session whose history exists and is opened
  offline is then resumed or asked about; its later «Termina cottura» needs the server (spec 21 transaction) and rewrites
  that entry's `completedAt`. Accepted: it needs a failed delete in the past plus an offline open.
- `discardSession` rejected for another reason (server refusal; offline the delete is queued and the
  local cache drops the document at once): the error reaches the caller — `initSession`'s catch, the
  «Avvia» error banner, or `handleRestart`'s toast.
- More than three discarded duplicates: the setup shows; «Avvia» reads again before creating.
- «Continua» named a session that is not the one `pickResumeSession` returns (a duplicate): the request
  does not apply to the returned session, which follows the age rule.

- `initSession` (`:156-176`), body:

```ts
// «Continua» in «In cucina» names the session to resume. Read once, then dropped from the
// address bar: a reload or a bookmark of this page asks again by age.
const resumeRequestId = readResumeRequest(window.location.search);
if (resumeRequestId) {
  window.history.replaceState(null, '', `${window.location.pathname}${withoutResumeRequest(window.location.search)}`);
}
try {
  if ((await settleExistingSession(resumeRequestId)) === 'none') enterSetupMode();
} catch {
  setTargetsReady(true);
} finally {
  setIsCheckingSession(false);
}
```
  The catch keeps today's silent fallback to the setup (spec 27 owns the error state). The strip runs
  before `enterSetupMode`, so spec 22's `loadTargetChoices` reads the same plan keys as before (only
  `riprendi` is removed). The `defaultServings` lines at :157-158 become
  `setServings(defaultServingsFor(recipe))`. Effect deps: `[user, recipe, recipeId]` (spec 24's
  `cookingTimers.pruneRecipe` leaves them together with its call, now inside `resumeSession`/
  `enterSetupMode`); the repo has no ESLint config, and the `sessionInitialized` ref guards the single run.
- `handleStartCooking` (`:205-231`), final:

```ts
const handleStartCooking = async () => {
  if (!user || !recipe || startLockRef.current) return;
  startLockRef.current = true;
  setIsStarting(true);
  try {
    // Another tab or device may have started this recipe meanwhile: never create a second one.
    if ((await settleExistingSession(null)) === 'opened') return;
    const chosen = targetOptions.find((option) => option.key === selectedTargetKey);
    const targets = chosen ? [chosen.target] : [];
    const sessionId = await createCookingSession(recipeId, user.uid, servings, targets);
    const now = Timestamp.now();
    resumeSession({
      id: sessionId, recipeId, userId: user.uid, servings,
      checkedIngredients: [], checkedSteps: [], startedAt: now, lastUpdatedAt: now,
      targets: targets.length > 0 ? targets : null,
    });
    queryClient.invalidateQueries({ queryKey: cookingSessionsQueryKey(user.uid) });
  } catch (err) {
    console.error('Error starting cooking session:', err);
    setSessionError('Errore durante l\'avvio della modalità cottura.');
  } finally {
    startLockRef.current = false;
    setIsStarting(false);
  }
};
```
  `resumeSession` on the new session runs `cookingTimers.pruneRecipe(recipeId, sessionId)`: the timers of
  any other session of the recipe go, as spec 24 requires for a newly created session.
- Button «Avvia modalità cottura» (:475-482): `disabled={isStarting || isCheckingSession || !targetsReady}`.
- Session writes go through one helper:

```ts
/** Marks «In cucina» stale at once (its query is inactive now) and reports a rejected write. */
const trackSessionWrite = (write: Promise<void>) => {
  if (!user) return;
  queryClient.invalidateQueries({ queryKey: cookingSessionsQueryKey(user.uid) });
  write.catch((err: unknown) => {
    console.error('Error updating cooking session:', err);
    if (isSessionGoneError(err)) setSessionClosedElsewhere(true);
    else setSessionError('L\'ultima modifica non è stata salvata. Ricarica la pagina per vedere l\'avanzamento salvato.');
  });
};
```
  Offline the write stays pending and never rejects: nothing is shown (spec 28 adds the pending-writes
  indicator). `handleServingsChange` (:248-256) → `trackSessionWrite(updateCookingSession(cookingSession.id,
  { servings: newServings }))`, guard unchanged. Toggles (:262-299) become synchronous:

```ts
const handleToggleIngredient = (ingredientId: string) => {
  if (!cookingSession || !recipe) return;
  const willCheck = !checkedIngredients.includes(ingredientId);
  setCheckedIngredients((prev) =>
    willCheck ? (prev.includes(ingredientId) ? prev : [...prev, ingredientId]) : prev.filter((id) => id !== ingredientId));
  trackSessionWrite(setCookingSessionItemChecked(cookingSession.id, 'checkedIngredients', ingredientId, willCheck));
};
```
  (`handleToggleStep` identical on `checkedSteps`.)
- `calculateProgress` (:120-130) is removed; :405-407 become
  `const progress = computeCookingProgress(recipe, checkedIngredients, checkedSteps); const isComplete
  = progress.isComplete;`; bar :599-601 uses `progress.percent` (width and `aria-valuenow`); counter :610
  `${progress.done} / ${progress.total} elementi completati`.
- `finalizeCooking` (spec 21's shape): its `['cookingSessions', user.uid]` and `['cookingHistory', user.uid]`
  literals become `cookingSessionsQueryKey(user.uid)` and `cookingHistoryQueryKey(user.uid)`; spec 24's
  `cookingTimers.clearSession(cookingSession.id)` there is unchanged. `leaveAlreadyFinished` (spec 21)
  uses `cookingSessionsQueryKey(user.uid)`.
- Banner, above `sessionErrorBanner` in cooking mode:

```tsx
{sessionClosedElsewhere ? (
  <StatusBanner tone="warning" icon={<AlertTriangle className="h-5 w-5" />}
    title="Questa cottura non è più aperta"
    description="È stata conclusa o chiusa su un altro dispositivo, oppure la ricetta è stata eliminata. Le spunte fatte qui non vengono salvate."
    action={<Button variant="outline" size="sm" onClick={() => router.push('/cotture-in-corso')}>Vai a In cucina</Button>}
    className="mb-6" />
) : null}
```
- Dialog, rendered in the setup branch (:428-487), after the panel:

```tsx
<ConfirmDialog
  open={pendingResume !== null}
  onOpenChange={(open) => { if (!open && pendingResume) { resumeSession(pendingResume); setPendingResume(null); } }}
  title="Riprendere la cottura?"
  description={pendingResume ? describeSessionToResume(pendingResume,
    computeCookingProgress(recipe, pendingResume.checkedIngredients, pendingResume.checkedSteps), Date.now()) : undefined}
  cancelLabel="Riprendi"
  confirmLabel="Ricomincia"
  isConfirming={isRestarting}
  onConfirm={handleRestart}
/>
```
  `ConfirmDialog` calls `onOpenChange` only from the user (cancel button, Esc, backdrop) and never while
  `isConfirming` (`src/components/ui/confirm-dialog.tsx:49-51`); `setPendingResume(null)` after a restart
  closes it without resuming.
- `handleRestart`, final:

```ts
const handleRestart = async () => {
  if (!user || !recipe || !pendingResume) return;
  const session = pendingResume;
  setIsRestarting(true);
  try {
    if (restartRecordsCooking(session)) {
      // Legacy: «Termina cottura» was confirmed and the stock scaled; only the history was missing.
      await finalizeCookingTx({
        userId: user.uid, sessionId: session.id, recipe, servings: session.servings ?? null,
        changes: [], aliases: [], targets: session.targets ?? [],
      });
      cookingTimers.clearSession(session.id);
      queryClient.invalidateQueries({ queryKey: cookingSessionsQueryKey(user.uid) });
      queryClient.invalidateQueries({ queryKey: cookingHistoryQueryKey(user.uid) });
    } else {
      await discardSession(session.id);
    }
    setPendingResume(null);
    enterSetupMode();
  } catch (err) {
    console.error('Error restarting cooking session:', err);
    toast.error('Non riesco a ricominciare: controlla la connessione e riprova.');
  } finally {
    setIsRestarting(false);
  }
};
```
  `finalizeCookingTx` resolving `'already-finished'` (session closed elsewhere) also goes on to the
  setup; `discardSession` already treats a gone session as deleted. A real failure (offline transaction,
  server refusal) leaves the dialog open with the toast.
- Header comment :39-56: «If session exists (e.g., page refresh), skip setup» becomes «An existing
  session resumes by itself when started within 12 h or when «Continua» named it (`?riprendi=`, dropped
  from the URL once read), and asks «Riprendi»/«Ricomincia» when older; one whose history already
  exists is dropped (`decideSessionOnOpen`)».

### 4.7 «In cucina» — `src/app/(dashboard)/cotture-in-corso/page.tsx`
- Query (:48-71): key `cookingSessionsQueryKey(user?.uid ?? '')`; read `isError`, `isSuccess`,
  `isFetching`, `refetch`. The trash invalidation (:80) uses the helper.
- Above the dialog: on `isError` a `StatusBanner tone="danger"` titled «Non riesco a leggere le cotture in
  corso», description «Controlla la connessione e riprova. Le cotture salvate non sono andate perse.»,
  action `Button variant="outline" size="sm"` «Riprova» → `void refetch()` (`disabled={isFetching}`).
  Empty state (:116) only when `isSuccess && sessions.length === 0`.
- `calculateProgress` (:89-107) removed. In the card: `const progress =
  computeCookingProgress(recipe, session.checkedIngredients, session.checkedSteps)`; :182 and :187 use
  `progress.percent`; :199 `{progress.ingredientsDone} / {progress.ingredientsTotal}`; :208
  `{progress.stepsDone} / {progress.stepsTotal}`.
- New file-local component `SessionAge({ session, nowMs }: { session: CookingSession; nowMs: number })`:
  when `timestampMillis(session.lastUpdatedAt)` is not null,
  `<p className="text-sm text-muted-foreground">Ultima attività: {formatSessionMoment(ms, nowMs)}</p>`;
  when `idleDaysToFlag(session.lastUpdatedAt, nowMs)` is a number,
  `<span className="mt-2 inline-flex rounded-full border bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">Ferma da {n} giorni</span>`.
  Rendered under «Iniziata il …» (:168-175) in the live card and under the text of the orphan card
  (spec 12's «Ricetta eliminata» card, today :147-161): the age belongs to the session, not to the
  recipe. `nowMs = Date.now()` once per render.
- «Continua» (:217): `<Link href={cookingResumeHref(recipe.id, session.id)}>Continua</Link>` — the
  cooking page resumes that session without the question (choice 2). The orphan card has no «Continua».
- `handleConfirmDeleteSession` (:73-88), final (spec 24's call to `clearSession` kept, through
  `const cookingTimers = useCookingTimers()` at the top of the component):

```ts
const handleConfirmDeleteSession = async () => {
  if (!pendingDeleteId || !user) return;
  setIsDeletingSession(true);
  try {
    try {
      await deleteCookingSession(pendingDeleteId);
    } catch (error) {
      // Already closed elsewhere: the rules deny a delete on a missing document.
      if (!isPermissionDeniedError(error)) throw error;
    }
    cookingTimers.clearSession(pendingDeleteId);
    queryClient.invalidateQueries({ queryKey: cookingSessionsQueryKey(user.uid) });
    setPendingDeleteId(null);
  } catch (error) {
    console.error('Error deleting cooking session:', error);
    toast.error('Non riesco a chiudere la cottura. Riprova.');
  } finally {
    setIsDeletingSession(false);
  }
};
```
  New imports: `toast` from `react-hot-toast`, `isPermissionDeniedError` (spec 12), `CookingSession` (already),
  `computeCookingProgress`, `cookingSessionsQueryKey`, `cookingResumeHref`, `formatSessionMoment`,
  `idleDaysToFlag` from `@/lib/utils/cooking-session-rules`; `timestampMillis` from
  `@/lib/utils/timestamps` (spec 15).
- Doc comment :16-28 gains «Progress counts current recipe ids only; idle sessions are flagged, never
  pruned; «Continua» resumes its session without asking».

### 4.8 «Statistiche» — `src/app/(dashboard)/statistiche/page.tsx`
- Imports `aggregateCookingHistoryByRecipe`, `cookingHistoryQueryKey` from `@/lib/utils/cooking-stats`,
  `timestampMillis` from `@/lib/utils/timestamps` (spec 15); drops `CookingHistoryEntry`.
- `formatDate` (:13-17) becomes `formatCompletedAt(value: unknown): string` (same Italian
  format, «—» when null); :72 `formatCompletedAt(latest.completedAt)`, :95
  `formatCompletedAt(stat.lastCompletedAt)` (cast removed), :116 `formatCompletedAt(entry.completedAt)`.
- Query (:22-26): key helper; `isError`, `isSuccess`, `isFetching`, `refetch`. Error banner «Non riesco a
  leggere le statistiche», description «Controlla la connessione e riprova. Lo storico delle cotture non
  è andato perso.», «Riprova». Empty state only on `isSuccess && historyEntries.length === 0`; the
  content branch on `isSuccess`.

### 4.9 Checkbox rows
`ingredient-list-collapsible.tsx` :189-195 and :266-272, `steps-list-collapsible.tsx` :225-231 and
:351-357: the `<input type="checkbox">` gains `onClick={(event) => event.stopPropagation()}` with the
comment «The row owns the toggle: React fires onChange from this click, which would also bubble to the
row's onClick as a second toggle.». `onChange` stays. Run in the planning session (React 18 + jsdom
from the repo, runner not in the repo): «TODAY checkbox click → 2 call(s) … FIX checkbox click → 1 call(s) … text click →
1 call(s)».

### 4.10 Indirect readers
- `src/app/(dashboard)/ricette/[id]/page.tsx:73-75` (link to cooking): unchanged, no `riprendi`; it
  reaches the question of AC1 (spec 22's plan query rides on it and is read by `loadTargetChoices`, untouched).
- `getCookingSession` callers: `initSession` and `handleStartCooking` only (both through
  `settleExistingSession`). Spec 21's fresh check uses `isCookingSessionOpen(sessionId, recipeId,
  userId)`, which already matches the session id: nothing to change there.
- `cooking_history` readers: only Statistiche (`getUserCookingHistory`); `cookingHistoryEntryExists`
  reads one document.
- `PantryDeductionDialog`: untouched. Timers go through spec 24's `useCookingTimers()` (`clearSession`,
  `pruneRecipe`, 4.6 and 4.7).
- `e2e/pantry-cooking.spec.ts:68-94`: stays green unchanged (fresh recipe, no session: «Avvia» waits for
  enabled; one toggle per `check()`).
- `e2e/pantry-stock.spec.ts` (spec 21), «should close a session left half-way without deducting
  again»: stays green unchanged. Its session is seeded with `startedAt` now and `pantryDeducted: true`
  and has no history: `decideSessionOnOpen` answers 'resume' (no dialog), the test checks all and
  «Termina cottura» closes it through spec 21's legacy branch. This spec never closes a session on open.
- `e2e/cooking-targets.spec.ts` (spec 22) and `e2e/deleted-recipes.spec.ts` (spec 12): their sessions
  are seeded or created within the test, so they resume without the dialog; spec 12's session on a
  deleted recipe is closed by its own flow before any cooking page opens.

---

## 5. Constraints and traps

- **Setup Screen Pattern** (AGENTS.md §4): sessions are created only from a click. Here this means
  `openFoundSession` may delete a session from the effect (only when its history exists), but never
  creates or closes one; creation stays in `handleStartCooking`.
- **`sessionInitialized` guard** (AGENTS.md §3): here this means the opening check runs once; the
  dialog state must not re-trigger it on a recipe refetch.
- **Abandon never deducts nor writes history** (AGENTS.md §4, pantry-matching.md «End-of-cooking
  deduction»): here this means «Ricomincia» and 'discard' call only `deleteCookingSession`; the one
  exception is «Ricomincia» on a legacy `pantryDeducted` session, which records the cooking already
  confirmed back then, with no stock change.
- **Close order / one transaction** (CLAUDE.md «Keep the finalizeCooking write order», rewritten by
  spec 21 into `finalizeCookingTx`): here this means the legacy branch of `handleRestart` calls
  `finalizeCookingTx` with empty `changes`/`aliases`, never a hand-written history write.
- **Invalidate after every write affecting another page** (AGENTS.md Quick Reference): here this means
  every session write, delete and close invalidates `cookingSessionsQueryKey`, every close
  `cookingHistoryQueryKey`.
- **Array field rewritten from a cached copy** (AGENTS.md): here this means checks only through
  `setCookingSessionItemChecked`.
- **No `onSnapshot`** (CLAUDE.md React Query): here this means the other device's checks appear only on
  reopen; no listener is added.
- **Never persist `undefined`** (CLAUDE.md Firebase): here this means `servings` stays `servings || null`
  in `createCookingSession`; the local session object is never written.
- **Get on a missing document is denied** (firestore.rules owner pattern; spec 12's
  `isPermissionDeniedError`): here this means `cookingHistoryEntryExists` maps the denial to `false`,
  and a denied (or `not-found`) session write or delete means «closed elsewhere» (`isSessionGoneError`).
- **`ConfirmDialog` for destructive confirmations; never `confirm()`** (CLAUDE.md): here this means the
  resume question is `ConfirmDialog` with «Ricomincia» as the destructive confirm.
- **Delight state drift** (AGENTS.md): here this means error states use `StatusBanner`, empty states keep
  `EditorialEmptyState`.
- **`retry: false`** (CLAUDE.md): here this means «Riprova» calls `refetch()` by hand.
- **Touch-primary, controls not behind hover** (CLAUDE.md): here this means the idle chip and «Ultima
  attività» are always visible.
- **Stamp Rule / Anti-Cold Rule** (DESIGN.md §2): here this means the idle chip is muted ink on
  `bg-muted`, not terracotta, not rust.
- **isToday timezone / local dates** (AGENTS.md): here this means `formatSessionMoment` formats local
  time with `toLocale*String('it-IT')`, never by slicing ISO strings.
- **URL state outlives the tap** (a query parameter survives a reload and a bookmark): here this means
  `riprendi` is read once in `initSession` and removed at once with `window.history.replaceState(null,
  '', …)`; it is never kept in state nor written back by «Indietro» (spec 22's `planSlotQueryString`
  copies only the plan keys). Read with `window.location.search` inside the effect, like spec 22: no
  `useSearchParams`, no Suspense boundary.
- **Playwright false positive on pre-existing text** (AGENTS.md:112): «Per quante persone cucini?» is
  on screen from the first render (`isSetupMode` starts `true`, `cooking/page.tsx:69`; title at :453),
  during the opening check and under the dialog. Here this means no E2E uses it as a marker: «the
  opening check is done» is `expect(Avvia).toBeEnabled()` (disabled while `isCheckingSession`), resume is
  «In cottura», the question is the dialog title; only then «dialog count 0» and the Firestore polls.
- **Series labels out of code** (series rule): no defect id, D-number or spec number in code, comments
  or test names.

---

## 6. Tests

### 6.1 Jest, pure — `src/lib/utils/cooking-session-rules.test.ts` (new)
Fixtures use a fake timestamp `{ toMillis: () => ms }`; `NOW = new Date('2026-12-10T20:00:00')`.
1. «should not complete when stale checks fill the count» (3 stale + 4 steps on 3+4 → `isComplete`
   false, `percent` 57) — red with the old formula (length sum).
2. «should never pass 100% with stale checks» (3 stale on 2 → 0%) — red without the id filter.
3. «should count a duplicated id once» — red if the `Set` is dropped.
4. «should complete when every current item is checked, ignoring extras» (2+2 all checked plus one
   stale id → `isComplete` true, 100%, `done` 4) — red if stale ids are counted (`done` 5, 125%).
5. «should never complete an empty recipe» — red if `total > 0` is dropped.
6. «should resume the most recently touched session» / «should treat a pending timestamp as newest» /
   «should break ties by start then id» — red with `sessions[0]`.
7. «should discard a session whose history exists, whatever its age» (1 h and 100 h) — red if the
   history check moves after the age check.
8. «should judge by age only when the history is unknown» (`null`: 2 h → 'resume', 100 h → 'ask') — red
   if `null` is treated as `true` (`if (historyEntryExists !== false)`).
9. «should ask past 12 hours and resume at exactly 12 hours» (12 h + 1 min → 'ask'; 12 h → 'resume';
   2 h → 'resume') — red with `>=` or another threshold.
10. «should resume a session whose start is pending» — red if a null start is treated as old.
10a. «should resume without asking when Continua named the session, never over an existing history»
    (100 h with request and history `false` or `null` → 'resume'; with history `true` → 'discard'; 100 h
    without request → 'ask') — red if the request line is dropped, or moved before the history check.
10b. «should build, read and drop the resume request» (`cookingResumeHref('r1', 'abc')` →
    `/ricette/r1/cooking?riprendi=abc`; an id with a space and `&` round-trips; `?riprendi=` and `''` →
    null; `?piano=p1&riprendi=abc&giorno=0` → `?piano=p1&giorno=0`; `?riprendi=abc` → `''`) — red if
    `params.delete` is dropped or the empty value is read as an id.
10c. «should treat only a denial or not-found as a session gone» (`permission-denied`, `not-found` →
    true; `internal`, `unavailable`, a plain `Error`, `null` → false) — red if `not-found` is dropped or
    any code counts.
10d. «should record on restart only a legacy deducted session» (`true` → true; absent, `false` → false)
    — red if `=== true` becomes `!== false` (an absent flag would record).
11. «should flag idleness only past 7 days in whole days» (7 d → null; 7 d + 1 min → 7; 10 d 3 h → 10;
    null → null) — red with `>=`.
12. «should format the moment with the year only when different» («3 dicembre alle 19:40»; «28 novembre
    2025 alle 08:05») — red if the year rule is inverted.
13. «should describe the session to resume» (exact text of 4.2), «… singular, no servings, no
    separate last activity within a minute» and «… say that Ricomincia records a legacy deducted
    session» (exact legacy text of 4.2) — red on any wording drift, the last one red if the legacy
    sentence is dropped.

### 6.2 Jest, pure — `src/lib/utils/cooking-stats.test.ts` (new)
1. «should keep the latest completion and rank ties by it» (entries in DESC order: Carbonara 12-09,
   Ragù 12-01, Ragù 06-01, Carbonara 01-05 → [carb 2 12-09, ragu 2 12-01]) — red with the old overwrite.
2. «should not depend on the input order» (ascending, shuffled) — red with «first occurrence wins».
3. «should count a pending completion without using it as the date» — red if null replaces a date.
4. «should show the title of the latest entry» — red if the first-seen title is kept.

### 6.3 Jest, components
- `src/components/recipe/ingredient-list-collapsible.test.tsx` (spec 16's file, extended): «should toggle once when the
  checkbox itself is tapped» (`fireEvent.click(getAllByRole('checkbox')[0])` →
  `toHaveBeenCalledTimes(1)` with `'i1'`) — red without `stopPropagation`; «should toggle once when the row
  text is tapped» (control) — red if the row `onClick` is removed. One flat and one sectioned recipe.
- `src/components/recipe/steps-list-collapsible.test.tsx`: add «should toggle a step once when its
  checkbox is tapped» — red without `stopPropagation`.
- `src/app/(dashboard)/cotture-in-corso/page.test.tsx` (new). Mocks: `@/lib/context/auth-context`
  (`useAuth` → `{ user: { uid: 'u1' } }`), `@/lib/firebase/cooking-sessions`, `@/lib/firebase/firestore`,
  `@/lib/context/cooking-timers-context` (`useCookingTimers` → `{ timers: [], start: jest.fn(), stop:
  jest.fn(), clearSession: jest.fn(), pruneRecipe: jest.fn() }`: after spec 24 the hook throws outside
  `CookingTimersProvider`), `react-hot-toast` (`toast.error` a `jest.fn()`), `next/link` (plain `<a>`);
  `QueryClientProvider` with `retry: false`. `isPermissionDeniedError` is not mocked (pure).
  1. «should offer Riprova instead of the empty state when the sessions cannot be read» (rejected read →
     «Riprova» visible, «Nessuna cottura attiva» absent; click → second call) — red without the
     `isError` branch.
  2. «should count only current items and flag an idle session» (recipe 2+2, session
     `checkedIngredients ['i1','gone1','gone2','gone3']`, `lastUpdatedAt` 10 days ago → «25%»,
     «1 / 2», «Ferma da 10 giorni», «Ultima attività:») — red with the old `calculateProgress` (100%)
     or without the chip.
  3. «should not flag a session touched today» («Ultima attività:» present, no «Ferma da») — red if
     the idle threshold is dropped from `idleDaysToFlag` («Ferma da 0 giorni»).
  4. «should tell when a cooking cannot be closed» (`deleteCookingSession` rejects `{ code: 'internal' }`
     → `toast.error('Non riesco a chiudere la cottura. Riprova.')`, dialog title still visible) — red
     without the toast.
  5. «should close the dialog when the cooking was already closed elsewhere» (rejects `{ code:
     'permission-denied' }` → dialog gone, `getUserCookingSessions` called a second time,
     `clearSession` called with the id, no toast) — red if the denial is treated as a failure.
  6. «should point Continua at the session of its card» (`getByRole('link', { name: 'Continua' })` has
     `href` `/ricette/r1/cooking?riprendi=s1`) — red with the bare cooking href.
- `src/app/(dashboard)/statistiche/page.test.tsx` (new). Mocks auth and `@/lib/firebase/cooking-history`.
  1. «should offer Riprova instead of the empty state when the history cannot be read» — red without
     `isError`.
  2. «should show the latest date as Ultima volta» (two Carbonara entries, 2026-12-09 and 2026-01-05,
     DESC → «Ultima volta: 9 dicembre 2026») — red with `formatDate(stat)` («—») or with the old
     aggregator («5 gennaio 2026»).

### 6.4 E2E — `e2e/cooking-sessions.spec.ts` (new; own throwaway user «cuoca»; no plan seeded, so
spec 22's meal question never appears)
Helpers in `e2e/support/backend.ts`:
- `seedCookingSession(user, recipeId, fields?)` — spec 12's helper gains an optional third parameter
  `fields?: { startedAt?: Date; lastUpdatedAt?: Date; servings?: number | null; checkedIngredients?: string[];
  checkedSteps?: string[]; pantryDeducted?: boolean }` (dates via `Timestamp.fromDate`; defaults unchanged).
  An absent key is omitted from the written object (`...(fields?.pantryDeducted !== undefined ? {
  pantryDeducted: fields.pantryDeducted } : {})`, same for each optional key): the Admin SDK rejects
  `undefined` values, and the app never writes `pantryDeducted: undefined` either.
- `seedCookingHistoryEntry(user, entry: { entryId: string; recipeId: string; recipeTitle: string;
  completedAt: Date; servings?: number | null }): Promise<string>` (new, Admin `set`).
Recipes: «Torta capibara», «Zuppa lemure», «Sformato okapi», «Crema tapiro», «Risotto narvalo»,
«Polenta quokka», «Pane axolotl», «Brodo dugongo» (and «Frittata tarsio», «Torta pangolino» for 9-10), each 2 ingredients (`i1`, `i2`, decoy names) and 2
steps. Pantry: «narvalina» 5 pz (matches «Risotto narvalo»'s `i1`). «The opening check is done» is
always `await expect(page.getByRole('button', { name: 'Avvia modalità cottura' })).toBeEnabled()`
(AGENTS.md:112: the setup title is on screen before the check ends).
1. «should ask before resuming a cooking started more than 12 hours ago» — Torta capibara (opened by
   its cooking URL, as from the recipe page), session
   started 30 h ago, last activity 26 h ago, `['i1']`, servings 6. Dialog `getByRole('dialog', { name:
   'Riprendere la cottura?' })` contains «Fatto 1 elemento su 4, per 6 persone»; «Riprendi» → «1 / 4
   elementi completati». Firestore: the same session id exists, `checkedIngredients` `['i1']`. Red if
   'ask' resumes silently.
2. «should start over on Ricomincia without writing history» — Zuppa lemure, 30 h, `['i1']`,
   `['step-1']`. «Ricomincia» → dialog count 0 and «Avvia» enabled. Poll: no session for the recipe;
   `cooking_history` with that `recipeId` empty. «Avvia modalità cottura» → poll one session, id ≠ old,
   `checkedIngredients` `[]`. Red if «Ricomincia» resumes or closes through history.
3. «should resume a recent cooking without asking» — Sformato okapi, 2 h, `['i1']`. «In cottura» and
   «1 / 4 elementi completati» visible; dialog count 0. Red with a threshold of 0.
4. «should drop a session whose cooking was already recorded» — Crema tapiro, session S started 3 days
   ago, `pantryDeducted: true`, all checked; history `S` completed 3 days ago. «Avvia» enabled, then
   dialog count 0. Poll: session S absent; history S `completedAt.toMillis()` equals the seeded value.
   Red without the history check: the session is 3 days old, so it goes to 'ask' and the dialog appears
   (and S stays).
5. «should record a legacy cooking on Ricomincia» — Risotto narvalo, session S5 20 h ago,
   `pantryDeducted: true`, all checked, no history. Dialog visible with «La dispensa era già stata
   aggiornata»; «Ricomincia» → dialog count 0 and «Avvia» enabled. Poll: history doc `S5` exists with the
   recipe id; session absent; «narvalina» `qty` 5. Red if «Ricomincia» always deletes
   (`restartRecordsCooking` bypassed: no history doc).
6. «should create one session on a double tap» — Polenta quokka, no session. `dblclick()` on «Avvia
   modalità cottura» → «In cottura»; check the first checkbox; poll the session holds `i1` (a later
   write: Firestore applies one client's writes in order, so any second create is committed by then);
   then exactly 1 session for the recipe. Red when both guards go — `startLockRef` removed and
   `isStarting` dropped from `disabled` (today's code has neither): both handlers read before either
   creates → 2. The disabled state alone already stops a second Playwright click (React applies the
   discrete event's `setIsStarting(true)` before the next input event); `startLockRef` stays for a
   second call within the same event.
7. «should keep the checks of two devices» — Pane axolotl, session 1 h ago, `[]`. Two browser contexts,
   both signed in, both on the cooking page. A checks the first checkbox → poll `['i1']`; B (still showing
   `[]`) checks the second → poll sorted `['i1', 'i2']`. Red with whole-array writes (`['i2']`).
8. «should say the cooking was closed on another device» — Brodo dugongo, session 1 h ago. Open cooking
   page («In cottura»); Admin deletes the session; check the first checkbox → «Questa cottura non è più
   aperta» visible. Firestore: no session for the recipe (nothing re-created). Red without the gone
   branch of `trackSessionWrite` (the generic «Qualcosa è andato storto» shows instead).
9. «should resume from In cucina without asking and show the finished cooking on Statistiche» — one
   more recipe «Frittata tarsio», session started 30 h ago, `['i1', 'i2', 'step-1']`. Sign in → sidebar
   «Statistiche» (cache filled) → sidebar «Cotture in corso» → card shows «75%» → «Continua» → «In
   cottura», dialog count 0 → check the last checkbox → sidebar «Cotture in corso» → card shows «100%» →
   «Continua» → «In cottura», dialog count 0 → «Termina cottura» → (no pantry match) URL
   `/cotture-in-corso` → sidebar «Statistiche» → «Frittata tarsio» visible under «Ultime cotture».
   Firestore: history doc id = the session id. Only client-side navigation after sign-in. Red if
   «Continua» asks (bare href, or the request ignored by `decideSessionOnOpen`: the dialog appears),
   without the session invalidation in `trackSessionWrite` (75% stays) or without the history
   invalidation in `finalizeCooking` (Statistiche lacks the dish).
10. «should ask again on a reload after Continua» — one more recipe «Torta pangolino», session started
   30 h ago, `['i1']`. `/cotture-in-corso` → «Continua» → «In cottura», dialog count 0, then
   `expect(page).toHaveURL(/\/ricette\/[^/?]+\/cooking$/)` (no `riprendi`) → `page.reload()` → dialog
   «Riprendere la cottura?» visible → «Riprendi» → «1 / 4 elementi completati». Red if the parameter is
   not stripped (URL keeps `riprendi`, no dialog after the reload).

---

## 7. Guided verification

Throwaway script in `e2e/scratch/` (deleted at G), emulators + `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true npm
run dev`. Fixtures invented, decoy words as in 6.4 plus «Gnocchi fennec».

- **A — Invarianza.** Expected before running: `e2e/pantry-cooking.spec.ts` and `e2e/pantry-stock.spec.ts`
  (spec 21, legacy half-way session resumed and closed by «Termina») green unchanged; a recipe never
  cooked: «Avvia» → cooking → all checked → «Termina cottura» → exactly one history doc with id = session
  id, session gone, Statistiche lists it.
- **B — Cambio di contesto (pre-existing data).** Mirror of the personal account (WORKFLOW § 3), headless
  pass as the mirrored user over `/cotture-in-corso` and `/statistiche`. Expected: no write (SHA-256 of
  every `cooking_sessions` and `cooking_history` document identical before and after), «Ultima
  attività» on every card, «Ferma da N giorni» on those idle more than 7 days, Statistiche «Ultima volta»
  never «—» when the dish has a dated entry. The cooking page is never opened on mirrored sessions
  (it would delete those whose history exists).
- **C — Comportamento nuovo.** `npm run test:e2e -- --dev e2e/cooking-sessions.spec.ts` and the six Jest
  files. Expected: 10/10 and all Jest green.
- **D — Sotto la UI** (the throwaway script, on its own fixtures, documents read through the Admin `db`).
  1. One check, one field: a session of «Gnocchi fennec» seeded 1 h ago with `checkedIngredients ['i1']`;
     the page checks the first step. Expected: `checkedSteps ['step-1']`, `checkedIngredients` still
     `['i1']`, `servings` and `startedAt` unchanged, `lastUpdatedAt` later than before.
  2. «Ricomincia» on a plain 2-day-old session. Expected: the number of the user's `cooking_history`
     documents is unchanged and the `updateTime` of every `pantry_items` document is the same as before.
  3. «Continua» from «In cucina». Expected: `page.url()` ends with `/cooking` (no `riprendi`) as soon as
     «In cottura» is visible.
  4. The rules behind the history check: `readStatusAs(user, 'cooking_history/<id of a seeded entry>')`
     is 200, `readStatusAs(user, 'cooking_history/<missing-id>')` is 403 (the denial
     `cookingHistoryEntryExists` maps to `false`).
- **E — Casi negativi.**
  1. Owner and intruder (spec 13's helpers): the owner reads their session 200; a second user
     «intrusa» reads it 403, and `writeStatusAs(intrusa, 'cooking_sessions/<id>', …)` with a new
     `checkedIngredients` is 403, the document unchanged. The owner's `writeStatusAs` on a session
     deleted through Admin is 403 too: the code `isSessionGoneError` reads as «gone» (E2E 8 shows the
     banner).
  2. A resume request that names another session: a 2-day-old session opened with
     `?riprendi=<an id that is not its own>`. Expected: the dialog «Riprendere la cottura?» (the request
     does not match), and the address bar without `riprendi`.
  3. A resume request on a recorded cooking: a session whose `cooking_history/<id>` exists, opened with
     its own `?riprendi=<id>`. Expected: the setup screen, the session gone, the history entry's
     `completedAt` unchanged.
  4. «Ricomincia» on a session closed meanwhile: a 2-day-old session, the dialog open; the script deletes
     the session through Admin, then taps «Ricomincia». Expected: the setup screen with «Avvia modalità
     cottura» enabled, no error toast (a session already gone counts as deleted), no history written.
- **F — Giro guidato** (at the owner's go, before the commit; windows opened with
  `node scripts/collaudo-finestre.mjs --email=<fixture> --password=<fixture> --url=… [--width=390]`, never
  dictated). At most five items:
  1. `/ricette/<Gnocchi fennec>/cooking` at 390 px (as from the recipe page), session started 2 days
     ago: the dialog «Riprendere la cottura?» reads well, «Riprendi» and «Ricomincia» are clear. Bug:
     text cut, buttons cramped, wrong date.
  2. Same, tap «Ricomincia»: the setup appears. Bug: cooking mode or an error. Then, on a second
     2-day-old session, «Continua» from its «In cucina» card: cooking mode straight away, no dialog.
     Bug: the dialog appears.
  3. `/cotture-in-corso` at 1600 px, light then dark (the owner switches from «Impostazioni» → «Scuro»,
     where spec 05 put the theme picker): «Ultima attività» and the «Ferma da 10 giorni»
     chip legible, chip not terracotta. Bug: chip blue/grey or invisible in dark.
  4. `/statistiche`: «Ultima volta» shows dates. Bug: «—».
  5. Two windows (same user, same cooking): check in the left one, then in the right one; reload
     both: both checks there. Bug: one lost.
  Not covered by the tour: a real phone in the kitchen, a cooking left overnight on a real device.
- **G — Ripristino.** Fixtures removed, mirror folder deleted, scratch script deleted,
  `node ~/.claude/processi-collaudo.mjs` at zero.

---

## 8. Rollout

- Firestore rules: none. Indexes: none (`getCookingSession` keeps two equalities; the history check is a
  document get).
- Environment variables: none.
- Order: code only.
- Owner steps:
  1. After the deploy, open «In cucina» on the phone → expected: every card shows «Ultima attività»;
     old ones «Ferma da N giorni»; nothing disappeared.
  2. Open one old cooking from its recipe page → expected: «Riprendere la cottura?» with its start
     date; «Riprendi» keeps the checks. Open another from «Continua» in «In cucina» → expected: cooking
     mode at once, no question.
  3. Open «Statistiche» → expected: «Ultima volta» with dates, not «—».
- Closing measure: the guided record (phases A-E green, tour done) and the whole suite green with the
  new count in WORKFLOW § 3's `Browser tests:` line.

---

## 9. Documentation

Net delta per document; the session measures each file before and after.

| Document | Change | Net chars |
|---|---|---|
| CLAUDE.md | «Cooking data», starting from the text spec 24 leaves (its timer bullet stays): two bullets added — «- A session started more than 12 h ago asks «Riprendi»/«Ricomincia», except from «Continua» in «In cucina» (`?riprendi=<id>`, resumes); one whose `cooking_history/{id}` exists is dropped on open (`decideSessionOnOpen`, `lib/utils/cooking-session-rules.ts`)» and «- Progress only through `computeCookingProgress` (current recipe ids); checks written one item at a time (`setCookingSessionItemChecked`). Details: AGENTS.md §4» (418 measured). «Recent Changes»: this session's entry REPLACES the previous one. «Guided tests closed»: this session's one-liner is added and the oldest line of the block is removed (the full record stays in `doc/guide/guided-testing.md`). | +418 outside those two blocks |
| AGENTS.md | (1) Quick Reference row «Cooking sessions» (:31), rewritten: fix cell «Use the setup screen pattern» → «setup screen + start lock + re-read; resume via `pickResumeSession`»; problem cell unchanged (spec 28 adds «or on a double tap» and replaces «start lock», the provisional `startLockRef`, with `runGuardedWrite`, starting from this text) (+39). (2) Row «Array field rewritten from a cached copy» (:115), starting from the text spec 06 leaves: its fix cell gains «; cooking checks one item at a time (`setCookingSessionItemChecked`)» (+65). (3) § 3 «Cooking History» paragraph (:191), rewritten: «created only by `Termina cottura`» → «created by `Termina cottura`, or by «Ricomincia» on a legacy `pantryDeducted` session (`finalizeCookingTx`, no stock change)» (+105). (4) § 3 query-key table rows :210-211, rewritten: `['cookingSessions', uid]` → «`cookingSessionsQueryKey(uid)` (`lib/utils/cooking-session-rules.ts`)», `['cookingHistory', uid]` → «`cookingHistoryQueryKey(uid)` (`lib/utils/cooking-stats.ts`)» (+90). (5) § 4 «Setup Screen Pattern» (:232-236), starting from the text spec 22 leaves (22's first sentence — the effect only reads, plan keys through `window.location.search` — stays, and `riprendi` is read the same way): the snippet `setIsSetupMode(!await getCookingSession(...))` is replaced by the open flow — read once (`sessionInitialized`), duplicates through `pickResumeSession`, `cookingHistoryEntryExists` → `decideSessionOnOpen(session, exists, now, resumeRequested)`: 'discard' deletes (history already written), 'resume' enters cooking, 'ask' opens the `ConfirmDialog` «Riprendi»/«Ricomincia»; age = now − `startedAt`, 12 h; «Continua» links with `?riprendi=<sessionId>` (`cookingResumeHref`), read once and dropped with `history.replaceState`, so a reload asks again; `handleStart` only from a click, locked and re-reading first (+600 / −120). (6) § 4 «Completion Pattern» (:238), starting from the text spec 12 leaves: 12's sentence «The only other deletes are explicit user actions and write no history: «Elimina sessione» in «In cucina» (`deleteCookingSession`), and deleting the recipe, which deletes every open session of that recipe in the same batch as the recipe (`deleteRecipe`, ids from `getCookingSessionIdsForRecipe` re-read at confirm).» becomes «The other deletes write no history: «Elimina sessione» in «In cucina» (`deleteCookingSession`); «Ricomincia» in cooking mode (except on a legacy `pantryDeducted` session, recorded through `finalizeCookingTx` with no stock change); deleting the recipe, which closes its open sessions in the same batch (`deleteRecipe`, ids from `getCookingSessionIdsForRecipe` re-read at confirm); and the only AUTOMATIC delete on open: a session whose `cooking_history/{id}` already exists (`decideSessionOnOpen`).» (+200). | ≈ +980 (+1,100 / −120) |
| doc/guide/pantry-matching.md | «End-of-cooking deduction», starting from the text specs 21, 22 and 24 leave in that section (they rewrite :133-135 and add lines; :136 is still the de6e64a text): :136 «Abandoning a session from `/cotture-in-corso` never deducts and never writes history.» → «Abandoning a session («Elimina sessione» in `/cotture-in-corso`, «Ricomincia» in cooking mode) or dropping one whose history already exists never deducts and never writes history; the exception is «Ricomincia» on a legacy `pantryDeducted` session, recorded through `finalizeCookingTx` with no stock change.» | ≈ +250 |
| doc/guide/guided-testing.md | Closed-test record of this session (phases A-G, the tour, what was not seen). | ≈ +1,000 |
| WORKFLOW.md § 3 | `Browser tests:` line rewritten with the new test count and wall time. | ≈ +5 |
| Draft Release Temp.md | Improved: «Cooking mode now asks whether to resume or start over when a cooking opened from its recipe was started more than 12 hours ago, showing when it began; "Continua" in "In cucina" resumes straight away». Fixed: rewrite line 78 to «… without a hard refresh — the page now updates immediately after starting, checking off or finishing a cooking»; + «Fixed "Ultima volta" in Statistics always showing a dash»; + «Fixed cooking progress going past 100% after editing a recipe mid-cooking»; + «Fixed two cooking sessions being created by a quick double tap»; + «Fixed checks made on two devices overwriting each other»; + «Fixed "In cucina" and Statistics showing an empty page when they could not load»; + «Fixed failed cooking saves and failed closes in "In cucina" passing in silence». | ≈ +1,000 |
| README.md, SETUP.md, DESIGN.md | none | 0 |
| Comments | `cooking-sessions.ts:21`, :51-52, new JSDoc on `setCookingSessionItemChecked`; `cooking-history.ts` JSDoc on `cookingHistoryEntryExists`; cooking page header :39-56; `cotture-in-corso/page.tsx:16-28`; checkbox `onClick` comment (4 places). | n/a |

## 10. Out of scope

- `getRecipe` returning null on a deleted recipe, the orphan card, closing sessions when a recipe is
  deleted (D27) → spec 12 (deleted-recipe-references).
- The close in one transaction, `pantryDeducted` no longer written, «Termina» on two devices → spec 21
  (pantry-stock-transactions).
- Cooking target, people from the plan, «Per quale pasto?» → spec 22 (cooking-target-cooked-marks).
- Timers: persistence on the device, sound, wake lock, and the timer half of G1-cooking-stats-17 → spec 24
  (cooking-timers). The aggregation half (test of `aggregateCookingHistoryByRecipe`) is closed here.
- Offline: a cached empty session query read as «no session», «Avvia» queued offline, offline/error
  distinction on the cooking page (`sessionStatus` absorbs `isCheckingSession`, the silent catch of
  `initSession`) → spec 27 (offline-certified-reads). Pending writes indicator (a session write offline
  stays pending and shows nothing here), `runGuardedWrite` replacing `startLockRef`/`isStarting` (key
  `'start-cooking:' + recipeId`) and guarding both branches of «Ricomincia» → spec 28
  (offline-guarded-writes).
- Error feedback in the categories page and the categories half of the cache invalidation → spec 17
  (categories-seasons-filters), which hands the cooking halves here (closed in 1.14 and 1.10).
- Error state of the pantry page (`usePantry` without `error`) → spec 27.
- Comments «Auto-deleted at 100%» (`cooking-sessions.ts:29`, :140) → spec 34 (docs-tests-alignment).
- `toggleIngredientChecked`/`toggleStepChecked` (uncalled) → the dead-code elision (series index § 10).
- Statistics read limited to recent entries (G1-rq-perf-12) → spec 31 (startup-reads-performance); here
  the full read is accepted.
- Refreshing the other device's checks live, and a «Continua» that opens the very duplicate it names
  (here the page settles on the session `pickResumeSession` returns, and the request waives the question
  only when the two match) → next planning session, redesign area (cooking screen).

---

## 11. Contracts and files

Created (identical names in later specs):
- `RESUME_PROMPT_AFTER_MS`, `IDLE_SESSION_FLAG_DAYS`, `cookingSessionsQueryKey(uid: string)`,
  `RESUME_QUERY_KEY` (`'riprendi'`), `cookingResumeHref(recipeId: string, sessionId: string): string`,
  `readResumeRequest(search: string): string | null`, `withoutResumeRequest(search: string): string`,
  `CookingProgress`,
  `computeCookingProgress(recipe: Pick<Recipe, 'ingredients' | 'steps'>, checkedIngredients: readonly
  string[], checkedSteps: readonly string[]): CookingProgress`, `pickResumeSession<T>(sessions: readonly
  T[]): T | null`, `SessionOpenAction` (`'discard' | 'ask' | 'resume'`), `decideSessionOnOpen(session:
  Pick<CookingSession, 'startedAt'>, historyEntryExists: boolean | null, nowMs: number, resumeRequested?:
  boolean): SessionOpenAction`,
  `restartRecordsCooking(session: Pick<CookingSession, 'pantryDeducted'>): boolean`,
  `isSessionGoneError(err: unknown): boolean`, `idleDaysToFlag(lastUpdatedAt: CookingSession['lastUpdatedAt'],
  nowMs: number): number | null`, `formatSessionMoment(ms: number, nowMs: number): string`,
  `describeSessionToResume(session: Pick<CookingSession, 'startedAt' | 'lastUpdatedAt' | 'servings' |
  'pantryDeducted'>, progress: Pick<CookingProgress, 'done' | 'total'>, nowMs: number): string` —
  `src/lib/utils/cooking-session-rules.ts`.
- `cookingHistoryQueryKey(uid: string)`, `RecipeCookingStat` (moved, `lastCompletedAt` now nullable),
  `aggregateCookingHistoryByRecipe(historyEntries: readonly CookingHistoryEntry[]): RecipeCookingStat[]`
  (moved) — `src/lib/utils/cooking-stats.ts`.
- `cookingHistoryEntryExists(entryId: string): Promise<boolean>` — `src/lib/firebase/cooking-history.ts`.
- `setCookingSessionItemChecked(sessionId: string, field: 'checkedIngredients' | 'checkedSteps', itemId:
  string, checked: boolean): Promise<void>` — `src/lib/firebase/cooking-sessions.ts`.
- `seedCookingHistoryEntry(user: TestUser, entry: { entryId: string; recipeId: string; recipeTitle: string;
  completedAt: Date; servings?: number | null }): Promise<string>` — `e2e/support/backend.ts`.

Used:
- Spec 15: `timestampMillis(value: unknown): number | null` (`src/lib/utils/timestamps.ts`), imported by
  `cooking-session-rules.ts`, `cooking-stats.ts`, «In cucina» and «Statistiche»; never redefined here.
- Spec 12: `firestoreErrorCode(error: unknown): string | null` and `isPermissionDeniedError(error:
  unknown): boolean` (`src/lib/utils/firestore-errors.ts`); `getRecipe` null semantics and the orphan
  card; `seedCookingSession(user, recipeId)` — CHANGED here (explicitly): optional third parameter
  `fields?` (backward compatible, absent keys omitted).
- Spec 21: `finalizeCookingTx(args: FinalizeCookingArgs):
  Promise<FinalizeCookingResult>` (`src/lib/firebase/cooking-finalize.ts`; `'done' | 'already-finished'`),
  called by «Ricomincia» on a legacy session with empty `changes`/`aliases`; `finalizeCooking`'s
  `['cookingHistory', uid]` invalidation (literal replaced by the key helper); `isCookingSessionOpen`
  untouched.
- Spec 22: `CookingSession.targets?: CookingTarget[] | null`, `targets` field of `FinalizeCookingArgs`,
  `createCookingSession(recipeId: string, userId: string, servings?: number, targets: CookingTarget[] = []):
  Promise<string>`, and the page's `targetOptions`,
  `selectedTargetKey`, `targetsReady`, `defaultServingsFor`, `loadTargetChoices` (its query read with
  `window.location.search`, unchanged).
- Spec 24: `useCookingTimers(): { timers; start; stop; clearSession(sessionId: string): void;
  pruneRecipe(recipeId: string, keepSessionId: string | null): void }`
  (`src/lib/context/cooking-timers-context.tsx`): `pruneRecipe` moves into `resumeSession` /
  `enterSetupMode` as spec 24 § 4.8 asks; `clearSession` after every session this spec deletes or
  records.
- Constraints handed forward: spec 27 routes `cookingHistoryEntryExists` through `readDoc` (it rethrows
  permission-denied untouched, spec 12), keeps the «unknown → judged by the «Continua» request and age only, never discarded» fallback, and its
  `sessionStatus` replaces `isCheckingSession` (the button's `disabled` is `isStarting ||
  isCheckingSession || !targetsReady`); spec 28 wraps `handleStartCooking` and both branches of
  `handleRestart` (delete, or `finalizeCookingTx` for a legacy session) in `runGuardedWrite`, replacing
  this spec's provisional `startLockRef`/`isStarting`, keeping the re-read before create as `settleExistingSession(null)`
  (page-local, `(resumeRequestId: string | null) => Promise<'opened' | 'none'>`; a start never carries a
  «Continua» request); AGENTS.md row «Cooking sessions» is rewritten by 28 starting from this spec's text.

Files touched:
`src/lib/utils/cooking-session-rules.ts` (new), `src/lib/utils/cooking-session-rules.test.ts` (new),
`src/lib/utils/cooking-stats.ts` (new), `src/lib/utils/cooking-stats.test.ts` (new),
`src/lib/firebase/cooking-history.ts`, `src/lib/firebase/cooking-sessions.ts`,
`src/app/(dashboard)/ricette/[id]/cooking/page.tsx`, `src/app/(dashboard)/cotture-in-corso/page.tsx`,
`src/app/(dashboard)/cotture-in-corso/page.test.tsx` (new), `src/app/(dashboard)/statistiche/page.tsx`,
`src/app/(dashboard)/statistiche/page.test.tsx` (new), `src/components/recipe/ingredient-list-collapsible.tsx`,
`src/components/recipe/ingredient-list-collapsible.test.tsx` (spec 16's, extended),
`src/components/recipe/steps-list-collapsible.tsx`, `src/components/recipe/steps-list-collapsible.test.tsx`,
`e2e/cooking-sessions.spec.ts` (new), `e2e/support/backend.ts`, and the documents of section 9. Read and
left unchanged (proved green in phase A): `e2e/pantry-cooking.spec.ts`, `e2e/pantry-stock.spec.ts`.

---

## 12. Size and model

Size **M**: one area (cooking sessions and statistics), two small pure modules, three pages, two list
components, one E2E file. Model **Opus 5.5 · medium**: it uses shared contracts of specs 12, 15, 21, 22
and 24 (`finalizeCookingTx`, `firestoreErrorCode`, `timestampMillis`, `targets`, `useCookingTimers`) and
creates query-key and
progress contracts that later specs read; per the rubric a shared contract calls for Opus even at M.
Medium is enough: no migration, no rules, no security surface.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **M**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/25-cooking-sessions-stats.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/25-cooking-sessions-stats.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 25 nella tabella dell'indice passano a «implemented <data>»
```
