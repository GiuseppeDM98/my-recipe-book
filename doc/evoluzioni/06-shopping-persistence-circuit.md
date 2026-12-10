# 06 — Shopping list persistence: per-item writes, no resurrected or lost state

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: none · **Size**: L · **Model**: Opus 5.5 · medium

Line numbers: commit de6e64a, 2026-12-10. Series labels (spec numbers, D-numbers, defect ids) appear
only in this spec, never in code, comments or test names.

SDK versions read: Firebase JS 10.14.1 (`@firebase/firestore` 4.7.3), `@tanstack/query-core` 5.99.0.

## 1. The problem today

All eleven defects share one root. `useShoppingList` copies server state into `useState` once
(plan: `useShoppingList.ts:371-406`, guarded by `stateKeyRef`; ad-hoc: `:337-342`, guarded by
`adHocInitRef`), then an EFFECT — not the user — rewrites whole arrays 500 ms after any state change
(`:437-466` → `updateMealPlanShoppingState`, `meal-plans.ts:186-198`; `:345-356` →
`updateAdHocShoppingList`, `shopping-adhoc.ts:23-29`). Refetches never reach the copy; the copy
always overwrites the server.

| id | where (de6e64a) | what the code does today, with proof | severity |
|---|---|---|---|
| G1-rq-perf-1 | `useShoppingList.ts:205-212`, `:337-356`; `useAddToAdHocShoppingList.ts:28` | Ad-hoc state is initialised once per uid from the `['adHocShopping', uid]` cache and the cache is never updated by local actions (no `setQueryData` on that key; the only ones are `:422` plan and `:697` pantry). Case: list open with `[G1]` → recipe page → «Voglio preparare questo» writes `[G1,G2]` and only invalidates (query inactive) → back on the list within gcTime: init takes cached `[G1]`, sets `adHocInitRef=uid`; the refetch brings `[G1,G2]` but `:339` returns early; `:345-356` writes `[G1]` after 500 ms. G2 is deleted from Firestore with no user action. | critical |
| G2-g2-offline-pending-writes-1 | `useShoppingList.ts:337-342`, `:345-356`, `:318-329`; `user-profile.ts:6-15`; `providers.tsx:28` | `getAdHocShoppingList` → `getDoc(users/{uid})` rejects offline with no cache (`@firebase/firestore` `index.esm2017.js:17797-17805`, "Failed to get document because the client is offline"). `isFetched` counts errors, so init runs `setAdHocRecipesList(adHocQueryData ?? [])` (`:341`), the persist effect queues `updateDoc(users/{uid}, { adHocShoppingRecipes: [] })`, sent when the network returns: every ad-hoc group is wiped. | critical |
| G1-rq-perf-2 | `useShoppingList.ts:371-406`, `:437-466`, `:337-356` | Init always calls `setX(newArray)`; the new references re-trigger persist, which writes the values just read: one `updateDoc` on `meal_plans` per visit and per week change, one on `users/{uid}` per mount. On a remount within staleTime the write sends the cached copy over another device's changes. | high |
| G2-g2-two-devices-whole-array-writes-2 | `useShoppingList.ts:371-406`, `:420-433`, `:437-466`; `meal-plans.ts:186-198` (comment `:170-178` promises cross-device sync) | Each tap rewrites `shoppingCheckedIds`, `shoppingCustomItems`, `shoppingPantryIncludedIds` whole from the local copy. Phone checks 5 items; PC (page open since before) adds «Pane» → writes `checked=[]`, `custom=[Pane]`: the 5 checks vanish. The phone's next tap writes `custom=[]`: «Pane» vanishes. The cache-sync effect `:420-433` pushes the stale copy back into the cache. | high |
| G1-shopping-6 | `useShoppingList.ts:337-356`; `shopping-adhoc.ts:23-29`, `:39-70` | Same whole-array rewrite on the ad-hoc field: a group added by another tab or device is deleted by the first ad-hoc tap here. | medium |
| G1-shopping-5 | `useShoppingList.ts:226-239` (one `persistTimerRef`, one `latestStateRef`), `:360-366`, `:437-466`, `:261-290` | The page keeps the hook mounted across weeks (`lista-spesa/page.tsx:30`, `:103-109`). Tap in week A, tap «Settimana successiva» within 500 ms with B cached: the init of B and the persist effect run in one commit and `clearTimeout(persistTimerRef.current)` (`:449`) cancels A's write. Unmount in that window: the flush reads `latestStateRef` (already B, `planId` null) and saves an empty state into B's localStorage. | medium |
| G1-shopping-3 | `useShoppingList.ts:371-376`, `:448-461`, `:281-286`; `pianificatore/page.tsx:350-354` | The planner deletes the plan and only invalidates `['shoppingList', uid]`. Remount with the old cache: init sets `planIdRef` to the deleted id and closes the `stateKeyRef` guard; the refetch (null or a new plan id) never updates it. Every tap goes to a missing document, fails, lands in localStorage via `:460`; the new plan never receives anything. | medium |
| G1-known-items-4 | `useShoppingList.ts:28-30`, `:381-397`, `:464` | localStorage is never cleared: `grep removeItem src` finds nothing. A custom item added on a week without plan is migrated when the plan appears; the user deletes it; Firestore holds three empty fields, so the next init (`hasFirestoreState` false, `:381-384`) re-reads localStorage and the persist effect writes the item back. AGENTS.md:50 covers only the opposite case. | medium |
| G1-shopping-14 | `lista-spesa/page.tsx:125-135`; `useShoppingList.ts:590-595`, `:657-660` | «Azzera spunti» shows when `progress.checked > 0`, which counts ad-hoc checks; `clearChecked` only runs `setCheckedIdsList([])`. With only ad-hoc checks the button does nothing and stays visible. | medium |
| G1-shopping-17 | `useShoppingList.ts:137-146`, `:293-356`, `:408-492`; `e2e/plan-shopping.spec.ts:37-87` | No test imports `useShoppingList`; the only list E2E covers scaling, one check + full reload, one new meal. Ad-hoc, remount within staleTime, week change, flush: untested. | medium |
| G1-tests-tooling-8 (useShoppingList half) | `useShoppingList.ts:147-733` | No Jest or renderHook test on the hook's stateful invariants; all E2E navigation is `page.goto`/`page.reload`, which empties the React Query cache and never exercises a SPA remount. | medium |

---

## 2. Goal and acceptance criteria

Goal: Firestore is the source of truth, the React Query cache is the only local copy, the app writes
only inside a user gesture except the named exceptions of adopted rule 12 (this spec names one: the
one-shot localStorage merge, AC10), and every gesture is one per-item operation.

- **AC1** — Visiting `/lista-spesa`, changing week and coming back performs zero writes when this
  device holds no localStorage state for a week that now has a plan (the one-shot merge, AC10, is the
  only exception).
  Proof: renderHook `useShoppingList › writes nothing when it mounts with data`; E2E
  `shopping-list.spec.ts › a visit without gestures leaves both documents untouched` (Admin
  `snap.updateTime` of `meal_plans/{id}` and `users/{uid}` unchanged).
- **AC2** — A «Voglio preparare questo» group added from the recipe page survives the return to the
  list and the next ad-hoc tap. Proof: E2E `› a group added from the recipe page survives the return
  to the list` (poll on `users/{uid}.adHocShoppingRecipes`: both group ids, G1 item checked).
- **AC3** — A failed ad-hoc read never writes; the list shows an error with «Riprova».
  Proof: renderHook `› never writes the ad-hoc groups when their read failed`.
- **AC4** — A failed plan read never writes to the plan (Firestore or localStorage) and `hasPlan` is
  false; the «Voglio preparare questo» groups, when their own read succeeded, stay on screen under the
  plan banner and stay usable (tick, «Mi serve comunque», remove, «Azzera spunti» on their checks);
  «Aggiungi articolo» is not offered. Proof: renderHook `› treats a failed plan read as an error, not
  as a week without plan`; Jest `shopping-state › an unreadable plan keeps the recipe groups on
  screen, without «Aggiungi articolo»`; Jest component `ShoppingListContent › hides «Aggiungi
  articolo» when canAddCustom is false`.
- **AC5** — Two devices: a check on one and a custom item added on the other both land.
  Proof: E2E `› two devices: a check and an added item both land on the plan` (two BrowserContext,
  poll on `shoppingCheckedIds` and `shoppingCustomItems`).
- **AC6** — An ad-hoc tap does not delete a group added elsewhere, and two clients ticking different
  ad-hoc items at once both land. Proof: Jest `shopping-state › every ad-hoc operation keeps a group it
  does not touch`; E2E of AC2 (the tap happens with G2 absent from the screen's first render); E2E
  `› two devices tick different recipe-group items at once` (poll: both `checked === true`).
- **AC7** — A tap is written at once to the plan of the week on screen; a week change right after
  cannot cancel it. Proof: renderHook `› sends a check to the week it was tapped in`.
- **AC8** — The target plan id is read at gesture time; a tap on a deleted plan creates nothing,
  rolls back and says so. Proof: renderHook `› writes to the plan id of the current data`; E2E
  `› a check on a deleted plan creates no document` (Admin query: no `meal_plans` doc for the user;
  text «Modifica non salvata» visible); the rollback itself by renderHook `› rolls back a failed check
  and refetches`.
- **AC9** — A failed write restores only that change, shows a toast, refetches.
  Proof: renderHook `› rolls back a failed check and refetches`.
- **AC10** — localStorage never resurrects: merged once then removed. An item typed on a week without
  plan joins the plan when the plan appears, also when the plan already has shopping state (another
  device ticked first): then only the typed items it lacks are merged and local ticks and re-includes
  are dropped. A failed merge keeps the key and shows the save toast. Proof: renderHook `› moves a week's
  local state onto its new plan once`, `› keeps only typed items when the plan already has state` and
  `› drops a local leftover the plan already holds`, `› reports a failed merge and keeps the key`; Jest `› migration decisions` and `› a plan with
  state takes only the typed items it lacks`.
- **AC11** — «Azzera spunti» clears plan checks and ad-hoc checks, keeps every «Mi serve comunque».
  Proof: renderHook `› clears plan and ad-hoc checks together`; E2E `› «Azzera spunti» clears the
  recipe groups too` (poll: every ad-hoc `checked === false`, `pantryIncluded` unchanged).
- **AC12** — Removing a custom item removes it from the plan (deep-equality `arrayRemove`).
  Proof: E2E `› removing an added item removes it from the plan`.
- **AC13** — Ad-hoc writes from one client run one at a time; when the queue drains the cache equals
  what the last transaction wrote; a read that resolves while a write is pending does not undo the
  write on screen. Proof: renderHook `› runs ad-hoc writes one at a time and adopts the server list`
  and `› a read that lands during an ad-hoc write does not undo it`.
- **AC14** — `npx tsc --noEmit`, `npm run test`, `npm run test:e2e` green; guided test phases A-E
  green, tour F closed, G done (§ 7).

---

## 3. Decisions

Owner (from the series index § 4):
- **D29 (2026-12-10)** — «Azzera spunti»: «azzera tutto ciò che è a schermo (settimana + gruppi
  ad-hoc)». Applied: `clearChecked` also runs `clearAdHocChecks`.
- **D45 (2026-12-10)** — «Registro subito»: the local check log that survives closing the app offline
  is a separate spec after this circuit and after the offline specs. Applied here only as a boundary:
  this spec adds no offline log.
- **D44 (2026-12-10)** — two phones on the plan: «Unire da sole». Not this spec's object (slots), but
  the same principle holds for shopping fields: per-item merge, never last-writer-wins on an array.
- **D50 (2026-12-10)** — «Voglio preparare questo» pressed again: «Chiedi e conserva». Belongs to the
  companion spec; this spec only makes `addRecipeToAdHocShoppingList` transactional, signature and
  behaviour otherwise unchanged.
- **A1 (2026-12-10, adopted)** — the app requires the network. It is why an ad-hoc tap offline fails
  with a rollback instead of queueing. The rollback is not instant: `runTransaction` retries every
  non-permanent error, `unavailable` included, four more times (`hu`, `index.esm2017.js:17567-17573`)
  with backoff 1 s × 1.5 (`:14154-14163`), so offline the toast arrives after about 8 s plus each
  attempt's own failure time; an RPC that hangs without failing never rolls back. Meanwhile the
  item shows the optimistic value and later ad-hoc taps wait in the chain. The time cap comes with
  spec 28: 28 wraps commitAdHocOp in runGuardedWrite (§ 10).

Adopted here, reversible (each with its reason):
1. Firestore is the source of truth, the React Query cache the only local copy: no `useState` copy,
   no debounce, no flush, no `visibilitychange`/`pagehide` listeners. Reason: the copy is the root of
   every defect above.
2. Plan fields: `arrayUnion`/`arrayRemove` per item; removing a custom item = one `updateDoc` with
   `arrayRemove(item)` + `arrayRemove(item.id)`; no transaction on the plan. Reason: these writes stay
   queued by the SDK offline; custom items are immutable (created `useShoppingList.ts:639-650`, only
   removed `:652-655`, no other writer in `src`).
3. Ad-hoc field: `runTransaction` over the server array with absolute-value pure functions, chained
   one at a time per client. Schema unchanged (AGENTS.md:409 holds: checks stay in
   `AdHocShoppingItem.checked`).
4. Optimistic `setQueryData`; on error the per-operation inverse (not a snapshot), a toast and an
   invalidate. On success no invalidation, except when the gesture cancelled a read in flight (then
   one refetch after the write is acknowledged). Reason: a cancelled read must not leave the screen on
   pre-gesture data; any other refetch is wasted reads.
5. The ad-hoc cache adopts the list returned by the last transaction when no ad-hoc write is pending;
   an ad-hoc read that resolves while a write is pending returns the cached list instead of its own
   result, and the drain cancels any read still in flight before adopting. Reason: the transaction
   already read the server; this shows a group added elsewhere at zero cost, and a read that predates
   the commit cannot put the screen back to pre-gesture data.
6. (adopted 2026-12-10) A block (plan or ad-hoc) that never read successfully is blocked: none of its
   actions writes, its error banner offers «Riprova» (which refetches both blocks). A failed REFETCH
   over good data keeps the data and the actions. Only `data === null` means "week without plan". The
   two blocks fail independently: with `planError` the plan banner takes the place of the week's
   rows, of «Aggiungi articolo» and of the empty states (which would claim «Nessun piano per questa
   settimana»), while the «Voglio preparare questo» groups, when their read succeeded, stay visible
   and usable under the banner. «Azzera spunti» then clears their checks only (the plan has none on
   screen) and `clearChecked` sends no plan operation. The page decides through the pure
   `shoppingListBlocks()`. Reason: the groups are global, not tied to the week
   (`ShoppingListContent.tsx:106-107`); an unreadable plan must not take away a list the user can still
   shop from, and D29 clears what is on screen.
7. (adopted 2026-12-10) localStorage is the source only for a week without plan, written synchronously inside the gesture.
   With a plan: `decidePlanLocalMigration` → 'merge' (one `updateDoc` of up to three `arrayUnion` with
   `planLocalMergeState`, then `removeItem` after success), 'discard' (`removeItem`, no write) or
   'none'. A plan without shopping state takes the whole local state; a plan that already has state
   (another device ticked first) takes only the typed items it lacks — local ticks and re-includes are
   older than the plan's and are dropped, a typed item cannot be recreated from the plan. So an item
   added by hand on a week still without plan is merged into the plan when the plan appears, also when
   the plan arrives carrying another device's ticks. This merge is the named exception 1 to the
   gesture rule (rule 12), and it runs at most once per stored week and mount. A
   failed merge shows the save toast, refetches and keeps the key for the next mount, which decides
   again on the plan it reads then. The fallback-to-localStorage after a failed write is removed.
8. «Azzera spunti» on the plan = `arrayRemove` of every id in the cached `shoppingCheckedIds` (not only
   rows on screen, never `[]`). Reason: inert ids go too, and a check made meanwhile on another device
   on an id this device has not seen survives.
9. Error toast text: «Modifica non salvata. Controlla la connessione e riprova.»; banner titles «Non
   riesco a caricare la lista della spesa» / «Non riesco a caricare le ricette "Voglio preparare
   questo"», action «Riprova».
10. E2E in a NEW file `e2e/shopping-list.spec.ts` (one throwaway user, plan and groups reseeded in
    `beforeEach`), not in `plan-shopping.spec.ts`. Reason: those tests share one plan and assert on its
    check count; reseeding per test there would change their meaning.
11. Size of the legacy edge: on the first visit after release a legacy localStorage key is merged
    once by rule 7 (the G1-known-items-4 case can bring a typed item back one last time; deleted again,
    it is gone for good, because the key is removed). The alternative (discard whenever the plan has
    state) would silently lose items typed on a week without plan and never migrated. Reversible by
    making `planLocalMergeState` return an empty state when the plan has state.
12. The gesture rule: nothing writes the shopping fields outside a user gesture, except the NAMED
    exceptions, each listed by number with the condition under which it runs, in the same place in
    the hook's PERSISTENCE comment (§ 4.5) and in the AGENTS row (§ 9). This spec names exception 1:
    the one-shot localStorage merge (rule 7), run only when the week's key holds state. A later spec
    that needs another write outside a gesture appends exception 2 to both lists with its condition;
    the rule's wording stays. Reason: an unnamed background write is exactly the defect of § 1; a
    numbered list keeps every exception reviewable, and the E2E «a visit without gestures leaves both
    documents untouched» stays the proof whenever no exception's condition holds.

Overturned earlier decisions:
- AGENTS.md:47-49 (2026-09 gotchas: debounce + flush + cache mirroring) — superseded by the per-item
  circuit (this spec, 2026-12-10).
- AGENTS.md:50 «localStorage fallback never re-read … Not fixed (rare case)» — closed: the fallback is
  gone and the migration clears the key.
- `meal-plans.ts:179-181` «WHY ONE WRITE FOR ALL THREE FIELDS» — withdrawn with the function.
- The planning session's first contract `mutateAdHocShoppingList(...): Promise<void>` — changed to return the written
  list (§ 11).

---

## 4. The solution

### 4.1 Schema and data

No new field, no rule, no index. Unchanged shapes: `MealPlan.shoppingCheckedIds | shoppingCustomItems |
shoppingPantryIncludedIds?: … | null` (`types/index.ts:534-541`); `User.adHocShoppingRecipes?:
AdHocShoppingRecipe[] | null` (`:38`). `arrayUnion`/`arrayRemove` on a `null` field replace it with an
array, so legacy plans (seeded with `null`, `e2e/support/backend.ts:192-194`) need no migration.
`AdHocShoppingItem.pantryIncluded` stays "true or absent" (`types/index.ts:600-605`). localStorage key
unchanged: `shopping_list:${uid}:${weekStartDate}` (`useShoppingList.ts:28-30`).

SDK facts the design relies on (read in `node_modules/@firebase/firestore/dist/index.esm2017.js`):
- `getDoc` (`:21148-21152`) and `getDocs` (`:21203-21207`) read through a one-shot snapshot listener
  (`:17786-17812`), so their result includes this client's pending writes: a refetch issued after a
  queued `arrayUnion` already shows it. No pending-operation registry is needed.
- `getDoc` with no cached document rejects offline (`:17797-17805`) — the source of the ad-hoc wipe.
- `runTransaction` (`:21811`) retries up to `maxAttempts: 5` (`:21602`) and needs the server.

### 4.2 Pure module — `src/lib/utils/shopping-state.ts` (new)

Complete code, type-checked with the repo's `tsc` against `src/types` (strict, `TSC-OK`) and run with
node (transpiled by the repo's `typescript`): 19 checks passed (§ 6.1 lists them), in the planning
session of 2026-12-10 (the runner is not in the repo). The module imports nothing at runtime (the
runner asserted no `require`).

```ts
import type { AdHocShoppingItem, AdHocShoppingRecipe, ShoppingItem } from '@/types';

/**
 * Shopping list state as pure, per-item operations — no Firestore import.
 *
 * Every user gesture on the list becomes ONE operation. The hook applies it to the
 * React Query cache (optimistic) and sends the same operation to Firestore: per-item
 * arrayUnion/arrayRemove on the plan, a transaction over the server array for the
 * ad-hoc groups. Values are ABSOLUTE ("checked: true"), never "toggle": replaying an
 * operation on a newer array than the one on screen must not flip someone else's change.
 *
 * Functions return the SAME reference when nothing changes, so a caller (the ad-hoc
 * transaction) can skip a write that would rewrite identical data.
 */

/** The three shopping fields stored on a meal_plans document (and in localStorage for a week without a plan). */
export interface PlanShoppingState {
  checkedIds: string[];
  customItems: ShoppingItem[];
  pantryIncludedIds: string[];
}

export type PlanShoppingOp =
  | { kind: 'set-checked'; ids: string[]; checked: boolean }
  | { kind: 'set-pantry-included'; id: string; included: boolean }
  | { kind: 'add-custom'; item: ShoppingItem }
  /** Also drops the item's id from checkedIds, like the single Firestore update it mirrors. */
  | { kind: 'remove-custom'; item: ShoppingItem };

export type AdHocShoppingOp =
  | { kind: 'set-checked'; groupId: string; itemId: string; checked: boolean }
  | { kind: 'set-pantry-included'; groupId: string; itemId: string; included: boolean }
  | { kind: 'remove-group'; groupId: string }
  | { kind: 'remove-item'; groupId: string; itemId: string }
  | { kind: 'clear-checks' };

export function emptyPlanShoppingState(): PlanShoppingState {
  return { checkedIds: [], customItems: [], pantryIncludedIds: [] };
}

export function isPlanShoppingStateEmpty(state: PlanShoppingState): boolean {
  return (
    state.checkedIds.length === 0 &&
    state.customItems.length === 0 &&
    state.pantryIncludedIds.length === 0
  );
}

// ---------------------------------------------------------------------------
// Plan (meal_plans shopping fields) — arrayUnion / arrayRemove semantics
// ---------------------------------------------------------------------------

function unionIds(list: string[], ids: string[]): string[] {
  const missing = ids.filter((id, index) => !list.includes(id) && ids.indexOf(id) === index);
  return missing.length === 0 ? list : [...list, ...missing];
}

function removeIds(list: string[], ids: string[]): string[] {
  return list.some(id => ids.includes(id)) ? list.filter(id => !ids.includes(id)) : list;
}

export function applyPlanShoppingOp(state: PlanShoppingState, op: PlanShoppingOp): PlanShoppingState {
  switch (op.kind) {
    case 'set-checked': {
      const checkedIds = op.checked ? unionIds(state.checkedIds, op.ids) : removeIds(state.checkedIds, op.ids);
      return checkedIds === state.checkedIds ? state : { ...state, checkedIds };
    }
    case 'set-pantry-included': {
      const ids = [op.id];
      const pantryIncludedIds = op.included
        ? unionIds(state.pantryIncludedIds, ids)
        : removeIds(state.pantryIncludedIds, ids);
      return pantryIncludedIds === state.pantryIncludedIds ? state : { ...state, pantryIncludedIds };
    }
    case 'add-custom':
      return state.customItems.some(item => item.id === op.item.id)
        ? state
        : { ...state, customItems: [...state.customItems, op.item] };
    case 'remove-custom': {
      const customItems = state.customItems.filter(item => item.id !== op.item.id);
      const checkedIds = removeIds(state.checkedIds, [op.item.id]);
      if (customItems.length === state.customItems.length && checkedIds === state.checkedIds) return state;
      return { ...state, customItems, checkedIds };
    }
  }
}

/**
 * The operations that undo `op`, computed against the state it was applied to.
 *
 * Applied to the CURRENT cache after a failed write, not as a snapshot restore: a later
 * gesture already on screen survives the undo of an earlier one.
 */
export function invertPlanShoppingOp(before: PlanShoppingState, op: PlanShoppingOp): PlanShoppingOp[] {
  switch (op.kind) {
    case 'set-checked': {
      const changed = op.ids.filter(
        (id, index) => op.ids.indexOf(id) === index && before.checkedIds.includes(id) !== op.checked
      );
      return changed.length === 0 ? [] : [{ kind: 'set-checked', ids: changed, checked: !op.checked }];
    }
    case 'set-pantry-included':
      return before.pantryIncludedIds.includes(op.id) === op.included
        ? []
        : [{ kind: 'set-pantry-included', id: op.id, included: !op.included }];
    case 'add-custom':
      return before.customItems.some(item => item.id === op.item.id)
        ? []
        : [{ kind: 'remove-custom', item: op.item }];
    case 'remove-custom': {
      const existing = before.customItems.find(item => item.id === op.item.id);
      if (!existing) return [];
      const undo: PlanShoppingOp[] = [{ kind: 'add-custom', item: existing }];
      if (before.checkedIds.includes(existing.id)) {
        undo.push({ kind: 'set-checked', ids: [existing.id], checked: true });
      }
      return undo;
    }
  }
}

export function applyPlanShoppingOps(state: PlanShoppingState, ops: PlanShoppingOp[]): PlanShoppingState {
  return ops.reduce(applyPlanShoppingOp, state);
}

/**
 * The operations that move a state onto a plan (the 'merge' branch of
 * decidePlanLocalMigration, fed with planLocalMergeState): the same union the single
 * Firestore update performs.
 */
export function localMigrationOps(local: PlanShoppingState): PlanShoppingOp[] {
  const ops: PlanShoppingOp[] = [];
  if (local.checkedIds.length > 0) ops.push({ kind: 'set-checked', ids: local.checkedIds, checked: true });
  for (const item of local.customItems) ops.push({ kind: 'add-custom', item });
  for (const id of local.pantryIncludedIds) ops.push({ kind: 'set-pantry-included', id, included: true });
  return ops;
}

export type PlanLocalMigration = 'merge' | 'discard' | 'none';

/**
 * The part of a week's localStorage state that moves onto its plan.
 *
 * Plan without shopping state: all of it. Plan that already has shopping state (another
 * device ticked first): only the items typed on this device that the plan does not hold —
 * a typed item is data the user cannot recreate from the plan, while local ticks and
 * re-includes are older than what the plan holds and are dropped.
 */
export function planLocalMergeState(
  firestoreState: PlanShoppingState,
  localState: PlanShoppingState
): PlanShoppingState {
  if (isPlanShoppingStateEmpty(firestoreState)) return localState;
  const customItems = localState.customItems.filter(
    local => !firestoreState.customItems.some(item => item.id === local.id)
  );
  return { checkedIds: [], customItems, pantryIncludedIds: [] };
}

/**
 * What to do with a week's localStorage state once that week has a plan.
 *
 * - 'none': nothing saved on this device.
 * - 'merge': planLocalMergeState is not empty — it moves onto the plan (arrayUnion), then
 *   localStorage is cleared.
 * - 'discard': nothing of the local copy is missing from the plan — cleared without
 *   writing, so it can never come back over a list the user emptied.
 */
export function decidePlanLocalMigration(
  firestoreState: PlanShoppingState,
  localState: PlanShoppingState
): PlanLocalMigration {
  if (isPlanShoppingStateEmpty(localState)) return 'none';
  return isPlanShoppingStateEmpty(planLocalMergeState(firestoreState, localState)) ? 'discard' : 'merge';
}

// ---------------------------------------------------------------------------
// Ad-hoc groups (users/{uid}.adHocShoppingRecipes) — absolute values, never undefined
// ---------------------------------------------------------------------------

function mapAdHocItem(
  list: AdHocShoppingRecipe[],
  groupId: string,
  itemId: string,
  update: (item: AdHocShoppingItem) => AdHocShoppingItem
): AdHocShoppingRecipe[] {
  let changed = false;
  const next = list.map(group => {
    if (group.id !== groupId) return group;
    const items = group.items.map(item => {
      if (item.id !== itemId) return item;
      const updated = update(item);
      if (updated !== item) changed = true;
      return updated;
    });
    return changed ? { ...group, items } : group;
  });
  return changed ? next : list;
}

export function setAdHocItemChecked(
  list: AdHocShoppingRecipe[],
  groupId: string,
  itemId: string,
  checked: boolean
): AdHocShoppingRecipe[] {
  return mapAdHocItem(list, groupId, itemId, item => (item.checked === checked ? item : { ...item, checked }));
}

/**
 * "Mi serve comunque" on an ad-hoc item. The key is true or ABSENT — never false or
 * undefined: the item lives inside an array written to Firestore, which rejects undefined.
 */
export function setAdHocItemPantryIncluded(
  list: AdHocShoppingRecipe[],
  groupId: string,
  itemId: string,
  included: boolean
): AdHocShoppingRecipe[] {
  return mapAdHocItem(list, groupId, itemId, item => {
    if ((item.pantryIncluded === true) === included) return item;
    const next: AdHocShoppingItem = { ...item };
    if (included) next.pantryIncluded = true;
    else delete next.pantryIncluded;
    return next;
  });
}

export function removeAdHocGroup(list: AdHocShoppingRecipe[], groupId: string): AdHocShoppingRecipe[] {
  return list.some(group => group.id === groupId) ? list.filter(group => group.id !== groupId) : list;
}

export function removeAdHocItem(
  list: AdHocShoppingRecipe[],
  groupId: string,
  itemId: string
): AdHocShoppingRecipe[] {
  let changed = false;
  const next = list.map(group => {
    if (group.id !== groupId || !group.items.some(item => item.id === itemId)) return group;
    changed = true;
    return { ...group, items: group.items.filter(item => item.id !== itemId) };
  });
  return changed ? next : list;
}

/** "Azzera spunti" on the ad-hoc groups: checks only — "Mi serve comunque" survives. */
export function clearAdHocChecks(list: AdHocShoppingRecipe[]): AdHocShoppingRecipe[] {
  let changed = false;
  const next = list.map(group => {
    if (!group.items.some(item => item.checked)) return group;
    changed = true;
    return { ...group, items: group.items.map(item => (item.checked ? { ...item, checked: false } : item)) };
  });
  return changed ? next : list;
}

export function applyAdHocShoppingOp(list: AdHocShoppingRecipe[], op: AdHocShoppingOp): AdHocShoppingRecipe[] {
  switch (op.kind) {
    case 'set-checked':
      return setAdHocItemChecked(list, op.groupId, op.itemId, op.checked);
    case 'set-pantry-included':
      return setAdHocItemPantryIncluded(list, op.groupId, op.itemId, op.included);
    case 'remove-group':
      return removeAdHocGroup(list, op.groupId);
    case 'remove-item':
      return removeAdHocItem(list, op.groupId, op.itemId);
    case 'clear-checks':
      return clearAdHocChecks(list);
  }
}

/**
 * Undo of an ad-hoc operation after its transaction failed: restores, on the CURRENT
 * list, only what `op` touched, reading the old values from `before`. A group or item
 * that is gone from the current list (removed meanwhile) is not brought back by a
 * flag restore; a removal is undone by re-inserting at the original position.
 */
export function invertAdHocShoppingOp(
  before: AdHocShoppingRecipe[],
  op: AdHocShoppingOp
): (list: AdHocShoppingRecipe[]) => AdHocShoppingRecipe[] {
  switch (op.kind) {
    case 'set-checked':
    case 'set-pantry-included': {
      const oldItem = before.find(g => g.id === op.groupId)?.items.find(i => i.id === op.itemId);
      if (!oldItem) return list => list;
      return op.kind === 'set-checked'
        ? list => setAdHocItemChecked(list, op.groupId, op.itemId, oldItem.checked)
        : list => setAdHocItemPantryIncluded(list, op.groupId, op.itemId, oldItem.pantryIncluded === true);
    }
    case 'remove-group': {
      const index = before.findIndex(g => g.id === op.groupId);
      if (index < 0) return list => list;
      const group = before[index];
      return list => {
        if (list.some(g => g.id === group.id)) return list;
        const next = [...list];
        next.splice(Math.min(index, next.length), 0, group);
        return next;
      };
    }
    case 'remove-item': {
      const oldGroup = before.find(g => g.id === op.groupId);
      const index = oldGroup ? oldGroup.items.findIndex(i => i.id === op.itemId) : -1;
      if (!oldGroup || index < 0) return list => list;
      const item = oldGroup.items[index];
      return list => {
        let changed = false;
        const next = list.map(group => {
          if (group.id !== op.groupId || group.items.some(i => i.id === item.id)) return group;
          changed = true;
          const items = [...group.items];
          items.splice(Math.min(index, items.length), 0, item);
          return { ...group, items };
        });
        return changed ? next : list;
      };
    }
    case 'clear-checks': {
      const wasChecked = before.flatMap(g => g.items.filter(i => i.checked).map(i => [g.id, i.id] as const));
      return list =>
        wasChecked.reduce((acc, [groupId, itemId]) => setAdHocItemChecked(acc, groupId, itemId, true), list);
    }
  }
}

// ---------------------------------------------------------------------------
// Which blocks of the list page are on screen (read errors)
// ---------------------------------------------------------------------------

export interface ShoppingListBlocks {
  /** «Non riesco a caricare la lista della spesa» banner. */
  planBanner: boolean;
  /** «Non riesco a caricare le ricette "Voglio preparare questo"» banner. */
  adHocBanner: boolean;
  /** ShoppingListContent is rendered. */
  content: boolean;
  /** «Aggiungi articolo» is offered (a custom item belongs to the week's plan). */
  canAddCustom: boolean;
}

/**
 * The two blocks fail independently. An unreadable plan hides only what belongs to the
 * week (its rows, «Aggiungi articolo», the empty states that would claim "no plan"); the
 * recipe groups, when they were read, stay on screen under the banner and usable.
 */
export function shoppingListBlocks(
  planError: boolean,
  adHocError: boolean,
  adHocGroupCount: number
): ShoppingListBlocks {
  return {
    planBanner: planError,
    adHocBanner: adHocError,
    content: !planError || (!adHocError && adHocGroupCount > 0),
    canAddCustom: !planError,
  };
}
```

### 4.3 `src/lib/firebase/meal-plans.ts`

Remove `updateMealPlanShoppingState` (`:186-198`) and its comment (`:170-185`). Add (imports
`arrayUnion`, `arrayRemove` from `firebase/firestore`; `PlanShoppingState` type from
`@/lib/utils/shopping-state`). None bumps `updatedAt` (shopping state is not a structural plan change,
same rule as `:183-184`). All use `updateDoc`, never `setDoc`: on a deleted plan the write is rejected
(no `resource`, `firebase/firestore.rules:64-69`) instead of creating a ghost document.

```ts
/**
 * Shopping list state lives on the plan document, one operation per item.
 *
 * WHY arrayUnion/arrayRemove (not the whole arrays): two devices with the list open each hold
 * a copy; a whole-array write from one erases what the other checked or added. A per-item
 * operation commutes with the other device's, and stays queued by the SDK while offline.
 * INVARIANT: a custom item is immutable once written (created, then only removed). arrayRemove
 * matches it by deep equality, so callers pass the object read from the server. If a future
 * feature edits custom items, shoppingCustomItems must become a map keyed by id first.
 */
export async function setMealPlanShoppingChecked(planId: string, ids: string[], checked: boolean): Promise<void> {
  if (ids.length === 0) return;
  await updateDoc(doc(db, COLLECTION, planId), {
    shoppingCheckedIds: checked ? arrayUnion(...ids) : arrayRemove(...ids),
  });
}

export async function setMealPlanPantryIncluded(planId: string, id: string, included: boolean): Promise<void> {
  await updateDoc(doc(db, COLLECTION, planId), {
    shoppingPantryIncludedIds: included ? arrayUnion(id) : arrayRemove(id),
  });
}

export async function addMealPlanCustomItem(planId: string, item: ShoppingItem): Promise<void> {
  await updateDoc(doc(db, COLLECTION, planId), { shoppingCustomItems: arrayUnion(item) });
}

/** One update: the item and its check go together. `item` is the object read from the server. */
export async function removeMealPlanCustomItem(planId: string, item: ShoppingItem): Promise<void> {
  await updateDoc(doc(db, COLLECTION, planId), {
    shoppingCustomItems: arrayRemove(item),
    shoppingCheckedIds: arrayRemove(item.id),
  });
}

/** Moves what a device did while the week had no plan onto the plan, as a union (no overwrite). */
export async function mergeMealPlanShoppingState(planId: string, state: PlanShoppingState): Promise<void> {
  const update: Record<string, ReturnType<typeof arrayUnion>> = {};
  if (state.checkedIds.length > 0) update.shoppingCheckedIds = arrayUnion(...state.checkedIds);
  if (state.customItems.length > 0) update.shoppingCustomItems = arrayUnion(...state.customItems);
  if (state.pantryIncludedIds.length > 0) update.shoppingPantryIncludedIds = arrayUnion(...state.pantryIncludedIds);
  if (Object.keys(update).length === 0) return;
  await updateDoc(doc(db, COLLECTION, planId), update);
}
```

### 4.4 `src/lib/firebase/shopping-adhoc.ts`

Remove `updateAdHocShoppingList` (`:23-29`). `getAdHocShoppingList` (`:18-21`) unchanged. Add
`mutateAdHocShoppingList`; move `addRecipeToAdHocShoppingList` (`:39-70`) onto it, signature and
`'added' | 'updated'` unchanged, group/item building unchanged (the companion spec changes the refresh
rule, D50). The mutate callback may run up to five times: it must stay pure apart from
`crypto.randomUUID()`, whose fresh ids per attempt are harmless.

```ts
import { doc, runTransaction } from 'firebase/firestore';
// …
/**
 * The ONE write door of users/{uid}.adHocShoppingRecipes: a transaction over the SERVER array.
 *
 * WHY a transaction (not the array on screen): another tab, device or the recipe page may have
 * added a group since this client last read; mutate() runs on what the server holds, so that
 * group survives. Offline it fails (the transaction needs the server) and the caller rolls back.
 * When mutate() returns the same reference nothing is written.
 *
 * @returns The list as written (or as read, when unchanged)
 */
export async function mutateAdHocShoppingList(
  userId: string,
  mutate: (list: AdHocShoppingRecipe[]) => AdHocShoppingRecipe[]
): Promise<AdHocShoppingRecipe[]> {
  const userRef = doc(db, 'users', userId);
  return runTransaction(db, async transaction => {
    const snap = await transaction.get(userRef);
    if (!snap.exists()) throw new Error('Profilo utente non trovato');
    const current = (snap.data() as User).adHocShoppingRecipes ?? [];
    const next = mutate(current);
    if (next !== current) transaction.update(userRef, { adHocShoppingRecipes: next });
    return next;
  });
}

export async function addRecipeToAdHocShoppingList(userId: string, recipe: Recipe): Promise<AddAdHocResult> {
  let result: AddAdHocResult = 'added';
  await mutateAdHocShoppingList(userId, existing => {
    const existingIndex = recipe.id ? existing.findIndex(g => g.recipeId === recipe.id) : -1;
    result = existingIndex >= 0 ? 'updated' : 'added';
    const group: AdHocShoppingRecipe = { /* exactly today's :46-62, id from existing[existingIndex] */ };
    return existingIndex >= 0 ? existing.map((g, i) => (i === existingIndex ? group : g)) : [...existing, group];
  });
  return result;
}
```

`getAdHocShoppingList` keeps reading through `getUserProfile` (one `getDoc`).

### 4.5 `src/lib/hooks/useShoppingList.ts` — persistence rewritten

Final signature: `useShoppingList(weekStartDate: string): UseShoppingListReturn`, where
`UseShoppingListReturn` is today's interface (`:85-113`) unchanged plus:

```ts
  /** The plan block never read successfully (no data): its actions are off. */
  planError: boolean;
  /** The ad-hoc block never read successfully (no data): its actions are off. */
  adHocError: boolean;
  /** Refetches both blocks. */
  retry: () => void;
```

Removed: `useState` copies `:218-222` and `:305`; `stateKeyRef`, `planIdRef`, `persistTimerRef`,
`latestStateRef`, `latestAdHocStateRef`, `adHocInitRef`, `adHocPersistTimerRef` and their sync
effects (`:226-250`, `:306-315`); `flushPendingShoppingState` and `flushPendingAdHocState`
(`:252-290`, `:317-329`); the effects `:331-466`; the listeners `:468-492`; `withPantryIncluded`
(`:66-79`, absorbed by `setAdHocItemPantryIncluded`); the doc comment's DEBOUNCE, MIGRATION and
CHECKLIST paragraphs (`:126-142`). Replace the CHECKLIST with the rule: «PERSISTENCE: every action is
ONE operation from shopping-state.ts — applied to the React Query cache, sent to Firestore per item
(arrayUnion/arrayRemove on the plan, mutateAdHocShoppingList on users/{uid}), undone by its inverse on
error. Nothing writes outside a user gesture, except these named exceptions, each with the condition
under which it runs: (1) the one-shot merge of a week's localStorage onto its new plan, only when that
key holds state. A new exception is appended to this list, never left implicit.»

Kept as is: the plan `queryFn` (`:175-191`) with the three result fields renamed
`initialCheckedIds/initialCustomItems/initialPantryIncludedIds` → `checkedIds/customItems/pantryIncludedIds`
and the interface moved to module level as `ShoppingListQueryData`; the ad-hoc query (`:205-212`)
except its `queryFn`, which gains the pending-write guard shown below;
`items`, `sectionNames`, pantry classification, `pantryOwnedIds`, `progress`, `confirmPantryAlias`,
`dismissPantrySuggestion` (`:494-709`), now fed by the derived values below.

Core of the new circuit (the implementer writes it as below; names are final):

```ts
const SAVE_ERROR_MESSAGE = 'Modifica non salvata. Controlla la connessione e riprova.';
const EMPTY_AD_HOC: AdHocShoppingRecipe[] = [];

function planStateOf(data: ShoppingListQueryData): PlanShoppingState {
  return { checkedIds: data.checkedIds, customItems: data.customItems, pantryIncludedIds: data.pantryIncludedIds };
}

function writePlanShoppingOp(planId: string, op: PlanShoppingOp): Promise<void> {
  switch (op.kind) {
    case 'set-checked': return setMealPlanShoppingChecked(planId, op.ids, op.checked);
    case 'set-pantry-included': return setMealPlanPantryIncluded(planId, op.id, op.included);
    case 'add-custom': return addMealPlanCustomItem(planId, op.item);
    case 'remove-custom': return removeMealPlanCustomItem(planId, op.item);
  }
}

function removePersistedState(key: string): void {
  try { localStorage.removeItem(key); } catch { /* storage unavailable */ }
}

// inside the hook
const adHocWriteChainRef = useRef<Promise<void>>(Promise.resolve());
const pendingAdHocWritesRef = useRef(0);
const adHocKey = ['adHocShopping', user?.uid] as const;  // today's key
const planQuery = useQuery<ShoppingListQueryData | null>({ /* as today */ });
const adHocQuery = useQuery<AdHocShoppingRecipe[]>({
  queryKey: adHocKey,
  queryFn: async () => {
    const list = await getAdHocShoppingList(user!.uid);
    // A transaction of this client is in flight and this read may predate its commit:
    // keep what is on screen; the drain adopts the written list.
    if (pendingAdHocWritesRef.current > 0) {
      return queryClient.getQueryData<AdHocShoppingRecipe[]>(adHocKey) ?? list;
    }
    return list;
  },
  enabled: !!user,
});
const data = planQuery.data;
const planError = planQuery.isError && data === undefined;
const adHocError = adHocQuery.isError && adHocQuery.data === undefined;
const hasPlan = data != null;                    // was isFetched && data !== null (true on error)
const adHocRecipes = adHocQuery.data ?? EMPTY_AD_HOC;

// Week without plan: localStorage IS the state; re-read after each local write.
const [localVersion, setLocalVersion] = useState(0);
const localState = useMemo(
  () => (data === null && lsKey ? loadPersistedState(lsKey) : null),
  [data, lsKey, localVersion] // localVersion forces the re-read after a local write
);
const shoppingState: PlanShoppingState = data ? planStateOf(data) : localState ?? emptyPlanShoppingState();

function commitPlanOp(op: PlanShoppingOp): void {
  if (!user || !lsKey) return;
  const key = shoppingListQueryKey;              // the week of the gesture, fixed now
  const current = queryClient.getQueryData<ShoppingListQueryData | null>(key);
  if (current === undefined) return;             // never read: no write anywhere
  if (current === null) {
    savePersistedState(lsKey, applyPlanShoppingOp(loadPersistedState(lsKey), op));
    setLocalVersion(version => version + 1);
    return;
  }
  const planId = current.planId;                 // read at gesture time, never cached in a ref
  const before = planStateOf(current);
  const cancelledRead = queryClient.isFetching({ queryKey: key, exact: true }) > 0;
  const write = writePlanShoppingOp(planId, op); // starts before any await: a week change cannot cancel it
  const onPlan = (update: (state: PlanShoppingState) => PlanShoppingState) =>
    queryClient.setQueryData<ShoppingListQueryData | null>(key, old =>
      old && old.planId === planId ? { ...old, ...update(planStateOf(old)) } : old);
  void (async () => {
    await queryClient.cancelQueries({ queryKey: key, exact: true }); // a revert must not land after the optimistic write
    onPlan(state => applyPlanShoppingOp(state, op));
    try {
      await write;
      if (cancelledRead) void queryClient.invalidateQueries({ queryKey: key, exact: true });
    } catch {
      onPlan(state => applyPlanShoppingOps(state, invertPlanShoppingOp(before, op)));
      toast.error(SAVE_ERROR_MESSAGE);
      void queryClient.invalidateQueries({ queryKey: key, exact: true });
    }
  })();
}

function commitAdHocOp(op: AdHocShoppingOp): void {
  if (!user) return;
  const uid = user.uid;
  const key = ['adHocShopping', uid] as const;
  const before = queryClient.getQueryData<AdHocShoppingRecipe[]>(key);
  if (before === undefined || applyAdHocShoppingOp(before, op) === before) return;
  const undo = invertAdHocShoppingOp(before, op);
  pendingAdHocWritesRef.current += 1;
  const run = adHocWriteChainRef.current.then(() =>
    mutateAdHocShoppingList(uid, list => applyAdHocShoppingOp(list, op)));
  adHocWriteChainRef.current = run.then(() => undefined, () => undefined);
  void (async () => {
    await queryClient.cancelQueries({ queryKey: key, exact: true });
    queryClient.setQueryData<AdHocShoppingRecipe[]>(key, old => (old ? applyAdHocShoppingOp(old, op) : old));
    try {
      const written = await run;
      if (pendingAdHocWritesRef.current === 1) {
        // Drain: a read started before the commit must not land after the adoption.
        await queryClient.cancelQueries({ queryKey: key, exact: true });
      }
      pendingAdHocWritesRef.current -= 1;
      if (pendingAdHocWritesRef.current === 0) queryClient.setQueryData(key, written);
    } catch {
      pendingAdHocWritesRef.current -= 1;
      queryClient.setQueryData<AdHocShoppingRecipe[]>(key, old => (old ? undo(old) : old));
      toast.error(SAVE_ERROR_MESSAGE);
      void queryClient.invalidateQueries({ queryKey: key, exact: true });
    }
  })();
}

// One-shot move of a week's localStorage onto its plan (named exception 1 to the gesture rule).
const migratedPlanIdRef = useRef<string | null>(null);
useEffect(() => {
  if (!lsKey || !data || migratedPlanIdRef.current === data.planId) return;
  migratedPlanIdRef.current = data.planId;
  const local = loadPersistedState(lsKey);
  const decision = decidePlanLocalMigration(planStateOf(data), local);
  if (decision === 'none') return;
  if (decision === 'discard') { removePersistedState(lsKey); return; }
  const key = shoppingListQueryKey;
  const planId = data.planId;
  const toMerge = planLocalMergeState(planStateOf(data), local);
  queryClient.setQueryData<ShoppingListQueryData | null>(key, old =>
    old && old.planId === planId ? { ...old, ...applyPlanShoppingOps(planStateOf(old), localMigrationOps(toMerge)) } : old);
  mergeMealPlanShoppingState(planId, toMerge).then(
    () => removePersistedState(lsKey),           // only after the server acknowledged
    () => {                                      // key kept: the next mount decides again
      toast.error(SAVE_ERROR_MESSAGE);
      void queryClient.invalidateQueries({ queryKey: key, exact: true });
    }
  );
}, [data, lsKey]);
```

Actions (each computes an ABSOLUTE value from what is on screen at the gesture):
- `toggleItem(id)` → `commitPlanOp({ kind: 'set-checked', ids: [id], checked: !shoppingState.checkedIds.includes(id) })`.
- `addCustomItem(name, quantity, section?)` → builds today's object (`:640-648`) → `add-custom`.
- `removeCustomItem(id)` → finds the item in `shoppingState.customItems`; absent → no-op; else `remove-custom` with that object.
- `togglePantryIncluded(id, groupId?)` → ad-hoc: `set-pantry-included` with `!(item.pantryIncluded === true)` read from `adHocRecipes`; plan: `set-pantry-included` with `!shoppingState.pantryIncludedIds.includes(id)`.
- `toggleAdHocItem(groupId, itemId)` → `set-checked` with `!item.checked`; `removeAdHocRecipe` → `remove-group`; `removeAdHocItem` → `remove-item`.
- `clearChecked()` → `if (shoppingState.checkedIds.length > 0) commitPlanOp({ kind: 'set-checked', ids: shoppingState.checkedIds, checked: false })` and `if (adHocRecipes.some(g => g.items.some(i => i.checked))) commitAdHocOp({ kind: 'clear-checks' })` (D29; «Mi serve comunque» kept, comment `:657` kept). With `planError` the first branch never runs (`data` is `undefined`, so `shoppingState` is `emptyPlanShoppingState()`, and `commitPlanOp` also returns on `current === undefined`) and the second clears the groups on screen (adopted 6).
- `addCustomItem` with `planError`: `commitPlanOp` returns on `current === undefined`; the page does not offer the gesture (`canAddCustom` false, § 4.6).
- `retry()` → `void planQuery.refetch(); void adHocQuery.refetch();`.
- `checkedIds` = `new Set(shoppingState.checkedIds)`; `pantryIncludedIds` = `new Set(shoppingState.pantryIncludedIds)`; `items` merges `planItems` with `shoppingState.customItems`; every `adHocRecipesList` reference becomes `adHocRecipes`.

Why the write starts before `await cancelQueries`: `cancelQueries` reverts a cancelled fetch's state
asynchronously; an optimistic `setQueryData` issued before that revert would be overwritten (the
documented React Query pattern is `await cancelQueries` then `setQueryData`). Starting the Firestore
write synchronously keeps its target fixed at gesture time (AC7) while the optimistic update waits one
microtask.

### 4.6 `src/app/(dashboard)/lista-spesa/page.tsx` and `ShoppingListContent.tsx`

Destructure `planError`, `adHocError`, `retry`; compute
`const blocks = shoppingListBlocks(planError, adHocError, adHocRecipes.length)` (import from
`@/lib/utils/shopping-state`). In the content branch (`:153-201`), after the skeleton, in this order:
- `blocks.planBanner` → a `StatusBanner` (`components/ui/status-banner.tsx:34`) `tone="danger"`, icon
  `AlertTriangle`, title «Non riesco a caricare la lista della spesa», description «Controlla la
  connessione: le spunte della settimana non vengono modificate finché la lista non si carica.»,
  action `<Button variant="outline" size="sm" onClick={retry}>Riprova</Button>`.
- `blocks.adHocBanner` → the same banner with title «Non riesco a caricare le ricette "Voglio preparare
  questo"».
- `blocks.content` → `ShoppingListContent` as today plus `canAddCustom={blocks.canAddCustom}`. With
  `planError` it receives `items = []` (no plan rows, no custom items: `shoppingState` is empty) and
  the groups, so it renders the main branch (`isEmpty` is false, `:86`), never the «Nessun piano»
  empty state; the groups' rows sit in the department view and in the per-recipe view as today.
- «Azzera spunti» (`:125-135`): condition unchanged (`progress.checked > 0`). With `planError` the plan
  contributes no row, so `progress` counts only the ad-hoc checks: they are on screen whenever
  `blocks.content` is true, and zero otherwise (no group read, or no group).

`src/components/shopping-list/ShoppingListContent.tsx`: one new optional prop
`canAddCustom?: boolean` (default `true`). When `false`, neither «Aggiungi articolo» button renders
(`addItemButton` `:99-104`, used by the empty states `:117`/`:133`, and the full-width one `:308-315`),
nor `addItemSheet`. The comment `:88-90` becomes «Mounted in every branch, empty states included:
custom items work without a plan (useShoppingList persists them to localStorage when the week has no
plan), so "Aggiungi articolo" never depends on hasPlan — only on canAddCustom, false while the plan
read has failed.» No other component changes: `AdHocRecipeGroup`, `ShoppingItemRow`,
`AddCheckedToPantrySheet` receive the same props.

### 4.7 Other surfaces and indirect readers

- `useAddToAdHocShoppingList.ts:21-38` and `recipe-detail.tsx:94`: call `addRecipeToAdHocShoppingList`
  and invalidate both keys — unchanged; the call is now transactional (AC2).
- `pianificatore/page.tsx:350-354` (delete + invalidate) and the existing `invalidateShoppingList`
  (`useMealPlanner.ts:153`): unchanged; the hook no longer caches `planId` (AC8).
- `ShoppingListContent.tsx:88-90` comment: rewritten with the new prop (§ 4.6).
- `AddCheckedToPantrySheet` (via `ShoppingListContent`): same props; checked rows now come from the cache.
- `types/index.ts:536-540` ("Persisted together with checked/custom in the same write"), `:566-567`
  (custom items "stored in localStorage") and `:603` ("see withPantryIncluded in useShoppingList"):
  comments rewritten (§ 9).
- Comments that name the old flush: `ShoppingViewToggle.tsx:22-23` («one more debounced target to the
  shopping list's flush») and `MealSlotEditorSheet.tsx:86-87` («same failure mode as the shopping
  list's lost check marks…»): rewritten (§ 9).
- `department-overrides.ts:24` names `updateAdHocShoppingList` and `:29-30` name `flushAll()` and the
  flush gotcha: rewritten by the companion spec, which replaces that function and its comment anyway
  (§ 10).
- `firebase/firestore.rules:14-20`, `:64-69`: unchanged; the new write shapes go through the same owner-only
  `update` rule (pair in § 7 phase E).

---

## 5. Constraints and traps

- **Never persist `undefined`** (CLAUDE.md Firebase; AGENTS.md:114). Here this means: the ad-hoc pure
  functions delete `pantryIncluded` instead of writing `false`/`undefined`, and the transaction writes
  the array they return; Jest pins it.
- **Array field rewritten from a cached copy** (AGENTS.md:115). Here this means: no write may ever send a
  whole shopping array built from the cache; the plan uses `arrayUnion`/`arrayRemove`, the ad-hoc field a
  transaction over the server array.
- **No `onSnapshot`** (CLAUDE.md React Query). Here this means: cross-device convergence stays on
  refetch (focus after staleTime 2 min, mount, «Riprova»); per-item writes make the convergence lossless,
  not live.
- **`enabled: !!user`** on both queries (CLAUDE.md). Unchanged.
- **AGENTS.md:409** ad-hoc checks live in `AdHocShoppingItem.checked`, never in `shoppingCheckedIds`.
  Here this means: no side map, no new field.
- **AGENTS.md:408** re-adding a recipe replaces its group. Unchanged here; the companion spec decides D50.
- **AGENTS.md:411** no cross-block merge. Here this means: «Azzera spunti» touches both blocks, but each
  through its own operation.
- **Toasts via `react-hot-toast`, never native `alert()`** (CLAUDE.md Confirmations). Here this means:
  the rollback message is `toast.error`; no `ConfirmDialog` is added (no destructive multi-item action
  is introduced — «Azzera spunti» is reversible by re-checking, and stays dialog-free as today).
- **Semantic tokens only** (CLAUDE.md Theming). Here this means: the banner reuses `StatusBanner` and
  `Button`; no new color.
- **Touch: nothing hidden behind hover** (CLAUDE.md). The banner's «Riprova» is a visible button.
- **A custom item belongs to the week's plan; a recipe group does not** (`ShoppingListContent.tsx:106-107`).
  Here this means: with `planError` the groups stay usable but «Aggiungi articolo» is not offered —
  `commitPlanOp` would drop that gesture silently on `current === undefined` — and no code path may
  treat the unread plan as a week without plan (no localStorage write, no «Nessun piano» empty state).
- **AGENTS.md:112, :122** Playwright false positives / reload right after a click. Here this means: every
  E2E asserts with `expect.poll` on Firestore; the write is immediate but still asynchronous, so the
  reload trap stays (reworded, § 9).
- **AGENTS.md:119** `✓ ` prefix on fully checked headers. Here this means: E2E locators on section headers
  use the optional prefix.
- **guided-testing.md:136** duplicate rows when a plan recipe is also ad-hoc. Here this means: fixtures
  use distinct decoy ingredients for the plan recipe and the ad-hoc recipe, so no `.first()` is needed.
- **WORKFLOW § 2 obligation 4** SPA remounts. Here this means: E2E navigates with clicks on the
  navigation (`locator('visible=true')`, both layouts are rendered — `plan-shopping.spec.ts:67`), never
  `page.goto` for a remount, or the cache under test is gone.
- **Scaling invariant** (CLAUDE.md Family plan). Untouched: `buildContributions`/`aggregateIngredients`
  stay in the `queryFn`; item ids do not depend on quantities.
- **Contract with later specs**: `setMealPlanShoppingChecked` takes `ids: string[]` so the canonical-key
  spec can check a row and its legacy ids in one write; keep the array.

---

## 6. Tests

### 6.1 Jest, pure — `src/lib/utils/shopping-state.test.ts` (new)

Each test lists the mutation that turns it red. All 19 were run on the prototype (§ 4.2).

| test | asserts | mutation → red |
|---|---|---|
| `set-checked adds ids once, in order` | union of `['b','a','b']` onto `['a']` = `['a','b']` | `unionIds` without the dedupe filter |
| `unchecking removes only the given ids` | `['a','x']` minus `a` = `['x']` | `set-checked false` returns `checkedIds: []` |
| `an operation that changes nothing returns the same state` | `toBe(state)` for already-checked, already-excluded | always spreading a new object |
| `removing a custom item drops its check too` | item and its id gone | `remove-custom` not touching `checkedIds` |
| `undoing a check on a newer state keeps the later check` | `[b]` after undoing `a` on `[a,b]` | inverse implemented as restore of `before` |
| `undoing a check on an already-checked id does nothing` | inverse `[]` | inverse ignoring `before` |
| `undoing a custom item removal restores item and check` | equals `before` | inverse omitting the `set-checked` restore |
| `undoing an added item removes it` / `undoing a pantry re-include` | equals `before` | swapped `included` flag |
| `migration decisions` | none, none, merge (empty plan), merge (plan with a check, local typed item), merge (plan with only a re-include), discard (plan with state, local ticks only), discard (plan already holds the typed item) | `decidePlanLocalMigration` testing only `checkedIds`; or returning 'discard' whenever the plan has state |
| `a plan with state takes only the typed items it lacks` | plan `{a; [Sale]}`, local `{b,c1; [Pane,Sale]; y}` → `{[]; [Pane]; []}`; empty plan → `local` itself | returning `localState` whole when the plan has state (ticks kept, Sale repeated); or dropping the item filter |
| `local state merges onto the plan as a union` | `localMigrationOps` result | `set-checked` emitted for an empty list → extra op; or a field skipped |
| `every ad-hoc operation keeps a group it does not touch` | 5 ops on `[G1,G2]` keep G2, no `undefined` | `remove-group` implemented as `list.slice(0, index)` |
| `removing a group twice does not bring it back` | `[]`, then same reference | filter by `recipeId` |
| `clearing checks keeps «Mi serve comunque»` | `checked:false`, `pantryIncluded:true`, same ref when nothing checked | spreading `{ checked:false, pantryIncluded:false }` |
| `un-re-including deletes the key` | `'pantryIncluded' in item === false` | `next.pantryIncluded = undefined` |
| `setting a check twice is idempotent` | same reference | toggle semantics (`!item.checked`) |
| `ad-hoc undo restores only what the operation touched` | for each op, undo on `[...after, G2]` restores G1 and keeps G2 | undo returning `before` |
| `an unreadable plan keeps the recipe groups on screen, without «Aggiungi articolo»` | `(true,false,2)` → plan banner, content, no add; `(true,false,0)` and `(true,true,0)` → no content; `(false,true,0)` → ad-hoc banner, content, add; `(false,false,0)` → content, add | `content: !planError` (groups hidden with the plan); or `canAddCustom: true` under `planError` |

### 6.2 renderHook — `src/lib/hooks/useShoppingList.test.tsx` (new)

Setup: real `QueryClient` (`retry: false`, `staleTime: 2 * 60 * 1000`, like `providers.tsx:22-30`) in a
wrapper; `jest.mock` of `@/lib/hooks/useAuth` (`{ user: { uid: 'u-fenicottero' } }`),
`@/lib/hooks/usePantry` (`items: []`, `pantryQueryKey`), `@/lib/firebase/meal-plans`,
`@/lib/firebase/firestore` (`getRecipesByIds` → one recipe «Torta ornitorinco»), `@/lib/firebase/shopping-adhoc`,
`@/lib/firebase/pantry`, `react-hot-toast`. Real `ingredient-aggregator` and `shopping-state`. Fixture
plan `P1` of `2026-12-07` with ingredients «farina ornitorinco», «zucchero fenicottero». Write mocks resolve
unless the test says otherwise; deferred promises where ordering matters.

| test | asserts | mutation → red |
|---|---|---|
| `writes nothing when it mounts with data` | after data and a 1 s real wait (three times the old debounce — the absence IS the gesture under test), and after a rerender to the next week and back: no call to any write mock | any effect that writes on data change (the old persist effect) |
| `never writes the ad-hoc groups when their read failed` | `getAdHocShoppingList` rejects → `adHocError` true; `clearChecked()`, `toggleAdHocItem()` → `mutateAdHocShoppingList` never called | an init that maps `undefined` to `[]` and writes; or `commitAdHocOp` without the `before === undefined` guard using `?? []` |
| `treats a failed plan read as an error, not as a week without plan` | `getMealPlanByWeek` rejects, ad-hoc read returns G1 with item 1 checked and item 2 not → `planError` true, `hasPlan` false, `adHocError` false, `adHocRecipes` holds G1; `toggleItem('x')` and `addCustomItem('Pane fenicottero', '1')` → no `localStorage.setItem`, no plan write mock called; `clearChecked()` → `mutateAdHocShoppingList` called once, its `mutate` applied to the server list unticks item 1, `setMealPlanShoppingChecked` never called; `toggleAdHocItem('G1', item 2)` → a second `mutateAdHocShoppingList` call | treating `data === undefined` like `null` (localStorage written); or `clearChecked` returning at once on `planError` (the group's check stays); or the ad-hoc actions gated on `planError` |
| `writes to the plan id of the current data` | first read `P1`; invalidate; second read returns `P2` (same week, a recreated plan) → `toggleItem` → `setMealPlanShoppingChecked('P2', …)` | `planId` stored once in a ref |
| `sends a check to the week it was tapped in` | `toggleItem` in week A then immediate rerender to week B: the mock was already called with `('P-A', [id], true)` before the rerender | a debounced or effect-driven write |
| `rolls back a failed check and refetches` | first id's write is a deferred promise, second id's write resolves; check both, then reject the first → the refetch's `getMealPlanByWeek` is a deferred promise: BEFORE resolving it assert the first id gone, the second id still checked, `toast.error` once with the message; then resolve it and assert exactly one extra `getMealPlanByWeek` call | no inverse in the catch; or a snapshot restore (the second id disappears before the refetch resolves); or no invalidate |
| `moves a week's local state onto its new plan once` | localStorage holds «Pane fenicottero» for the week, plan state empty → `mergeMealPlanShoppingState` once with the whole local state; after it resolves the key is gone; remount with an empty plan → no second call | `removeItem` omitted (second mount merges again) |
| `keeps only typed items when the plan already has state` | plan has a check, localStorage has a tick and «Pane fenicottero» → `mergeMealPlanShoppingState(planId, { checkedIds: [], customItems: [Pane], pantryIncludedIds: [] })`, key removed after it resolves | merging `local` instead of `planLocalMergeState`; or discarding whenever the plan has state |
| `drops a local leftover the plan already holds` | plan has a check and «Pane fenicottero», localStorage has the same item and a tick → key removed, no write | merging in every case |
| `reports a failed merge and keeps the key` | `mergeMealPlanShoppingState` rejects → `toast.error` once, key still present, one extra `getMealPlanByWeek` call | `removeItem` before the server acknowledged; or a silent catch |
| `clears plan and ad-hoc checks together` | plan checked `[a,b]`, one ad-hoc item checked with `pantryIncluded` → `setMealPlanShoppingChecked(planId, ['a','b'], false)`; the `mutate` passed to `mutateAdHocShoppingList`, applied to the server list, clears the check and keeps `pantryIncluded` | `clearChecked` touching the plan only |
| `runs ad-hoc writes one at a time and adopts the server list` | two `toggleAdHocItem` calls: `mutateAdHocShoppingList` called once until the first deferred resolves; the last resolves with a list holding an extra group G2 → `adHocRecipes` contains G2 | dropping the chain (two calls at once); or dropping the adopt step |
| `a read that lands during an ad-hoc write does not undo it` | `mutateAdHocShoppingList` deferred; tap G1 item 1; invalidate `['adHocShopping', uid]` with `getAdHocShoppingList` resolving the pre-tap list → item still checked; resolve the write with the checked list plus G2 → `adHocRecipes` holds G2 and the check | the `pendingAdHocWritesRef` guard removed from the ad-hoc `queryFn` (the check disappears while the write is pending) |
| `refetches after a tap that interrupted a read` | invalidate with a pending `getMealPlanByWeek`, tap, resolve the write → one more `getMealPlanByWeek` call | no `cancelledRead` refetch |
| `keeps a week without plan in localStorage` | `getMealPlanByWeek` → `null`; `addCustomItem` → key holds the item, `items` shows it, no Firestore write | writing through `commitPlanOp`'s Firestore branch |

### 6.3 E2E — `e2e/shopping-list.spec.ts` (new) and `e2e/support/backend.ts`

New helpers in `backend.ts` (the one door):
- `seedAdHocGroups(user: TestUser, groups: SeedAdHocGroup[]): Promise<void>` — sets
  `users/{uid}.adHocShoppingRecipes` (`SeedAdHocGroup = { id; recipeId; recipeTitle; items: Array<{ id; name; quantity; checked; pantryIncluded?: true }> }`, `addedAt: Date.now()`).
- `deleteMealPlansOf(user: TestUser): Promise<void>` — deletes every `meal_plans` doc with `userId == uid`.

`beforeAll`: one user, one plan recipe «Sformato fenicottero» (farina 500 g, ornitorinco 30 g, servings
2), one ad-hoc source recipe «Crostata pellicano» (burro pellicano, uova pellicano). `beforeEach`:
`deleteMealPlansOf`, `seedPlanWithMondayLunch` (servingsPlanned 2), `seedAdHocGroups` with G1 «Torta
gru» (2 items, none checked). Navigation by clicks on the navigation, `locator('visible=true').first()`.

| test | steps → Firestore assertion | mutation → red |
|---|---|---|
| `a group added from the recipe page survives the return to the list` | list → «Le mie ricette»/«Ricette» → «Crostata pellicano» → «Voglio preparare questo» → wait for toast → «Lista della spesa» → check a G1 item → poll: groups `[G1, G2]`, G1 item `checked: true` | whole-array ad-hoc write from the cache (today's circuit) |
| `a visit without gestures leaves both documents untouched` | read both `updateTime`; open list, wait for rows, 1.5 s, next week, previous week, 1.5 s → both `updateTime` equal | any write effect on mount or week change |
| `two devices: a check and an added item both land on the plan` | contexts A and B open the list; A checks «farina»; B adds «Pane airone» via «Aggiungi articolo» → poll: `shoppingCheckedIds` has the farina id AND `shoppingCustomItems` has «Pane airone» | whole-array plan write |
| `two devices tick different recipe-group items at once` | contexts A and B open the list; A ticks G1 item 1 and B ticks G1 item 2 in the same `Promise.all` → poll: both G1 items `checked === true`, G1 still has 2 items | ad-hoc write as `updateDoc` of the array from the cache (the later write unticks the other) |
| `removing an added item removes it from the plan` | add «Sale airone», poll length 1, remove (`Rimuovi Sale airone`) → poll `shoppingCustomItems` length 0 | `arrayRemove` of a rebuilt object (e.g. `section: undefined → ''`) |
| `a check on a deleted plan creates no document` | open list; Admin deletes the plan; check «farina» → poll: no `meal_plans` doc for the user; «Modifica non salvata» visible (the row then leaves with the refetch: the rollback is asserted by renderHook) | `setDoc(…, { merge: true })` instead of `updateDoc` (ghost doc); or the catch without toast |
| `«Azzera spunti» clears the recipe groups too` | seed G1 with one item checked and one `pantryIncluded: true` + checked; check «farina»; click «Azzera spunti» → poll: `shoppingCheckedIds` `[]`, every G1 `checked === false`, `pantryIncluded === true` kept | `clearChecked` without the ad-hoc op |

The offline ad-hoc wipe is closed at renderHook level (AC3): a cold offline read through the Firestore
WebChannel is not reliably reproducible in Playwright; the read-certification spec owns its E2E.

`e2e/plan-shopping.spec.ts:52-53` comment «The write is debounced» → «The write is asynchronous»; the
test stays.

### 6.4 Jest, component — `src/components/shopping-list/ShoppingListContent.test.tsx` (new)

Testing Library in jsdom, as `DepartmentSection.test.tsx` next to it. Props: `items = []`, `checkedIds`
and `pantryOwnedIds` empty `Set`s, `sectionNames = []`, `progress = { checked: 0, total: 1 }`,
`hasPlan = false`, `viewMode = 'ricetta'`, one ad-hoc group (`recipeTitle` «Crostata pellicano», one
item «Farina pellicano», `checked: false`), `pantryInfoById` empty `Map`, `pantryItems = []`,
`departmentOverrides = {}`, every callback `jest.fn()`.

| test | asserts | mutation → red |
|---|---|---|
| `ShoppingListContent › hides «Aggiungi articolo» when canAddCustom is false` | with `canAddCustom={false}`: `queryByText('Aggiungi articolo')` is `null`, «Farina pellicano» is visible, «Nessun piano per questa settimana» is absent; with `canAddCustom` omitted: `getByText('Aggiungi articolo')` is present | the prop ignored (button always rendered); or a default of `false` |

---

## 7. Guided verification

Emulators + `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true npm run dev`; throwaway scripts in `e2e/scratch/`,
users and seeds from `e2e/support/backend.ts`; decoy words *fenicottero, ornitorinco, pellicano, airone,
gru*. No mirror of the personal account: the change does not depend on pre-existing data shapes beyond
`null` fields, which fixtures cover. Expected outcome stated before each phase.

- **A — Invarianza.** Expected: `e2e/plan-shopping.spec.ts` and `pantry-cooking.spec.ts` green unchanged;
  scaling 1000 g / 60 g; check + reload persists; «Hai già in casa» and batch «Aggiungi alla dispensa»
  still read the checked rows.
- **B — Cambio di contesto.** Expected: on the dev server (where the tour runs, not the production
  build of the suite), a scratch script visits `/lista-spesa`, switches week twice and returns: the
  Admin `updateTime` of the plan and of `users/{uid}` is unchanged — the new circuit is the one served.
- **C — Comportamento nuovo.** Expected: the seven E2E above green on `--dev`, then the scratch
  migration case: localStorage seeded via `page.addInitScript` with «Pane fenicottero» for a week, plan
  created by Admin for that week with empty shopping fields → after one visit the plan holds the item
  and the localStorage key is gone; second visit: no commit.
- **D — Sotto la UI.** Expected: as the owner, a REST `commit` carrying what `updateDoc` sends (an
  `update` with `currentDocument: { exists: true }` and the `appendMissingElements` transform) on a
  deleted `meal_plans/{id}` → rejected (non-200), and the path still absent (Admin `.exists === false`).
- **E — Casi negativi.** Expected: owner/intruder pair with the same `arrayUnion` transform (REST
  `commit` with `fieldTransforms.appendMissingElements` on `shoppingCheckedIds`): own plan 200, the other
  user's plan 403, owner data unchanged; same pair on `users/{uid}.adHocShoppingRecipes`.
- **F — Giro guidato** (at the owner's go, before the commit; windows via
  `node scripts/collaudo-finestre.mjs --email=<fixture> --password=<fixture> --url=/lista-spesa`, closed
  by the agent after each OK). Three items:
  1. Phone width (`--width=390`), list with plan and a «Voglio preparare questo» group: ticking feels
     instant and stays after leaving the page and coming back. Bug: a tick that lags, flickers or reverts.
  2. Same window: «Azzera spunti» clears every tick on screen, recipe groups included, and the rows moved
     to «Hai già in casa» by «Mi serve comunque» stay where they were. Bug: a tick left on, or a row
     jumping section.
  3. The ad-hoc error banner, shown as a cropped screenshot page (one item, § 2 comparison rules), in
     light and dark theme and on a phone in landscape: the scratch script captures `/lista-spesa` with
     the Firestore channel aborted (`context.route` on `**/google.firestore.v1.Firestore/**`), which
     makes the `users/{uid}` read fail (`getDoc` rejects offline, `index.esm2017.js:17797-17805`). What
     the owner sees: the banner «Non riesco a caricare le ricette "Voglio preparare questo"» above the
     plan block's empty state, which offline shows the fake «Nessun piano» (`getDocs` resolves from the
     empty cache, `:17840`; heir 27, not a finding of this tour). Look at the words and the «Riprova»
     button. Bug: wrong or alarming text, button not visible in dark mode or cut in landscape.
  Not covered by the tour: two devices (asserted on Firestore by the AC5 and AC6 E2E); the plan-block
  banner with the recipe groups under it, unreachable offline with today's `getDocs` (asserted by
  renderHook, by the Jest `shoppingListBlocks` test and by the `ShoppingListContent` component test
  that hides «Aggiungi articolo», AC4); the rollback toast
  (asserted by E2E and renderHook, AC8-AC9); true offline at the supermarket (spec of the offline
  check log).
- **G — Ripristino.** Fixture users and docs deleted, scratch scripts deleted, `processi-collaudo` count
  zero.

---

## 8. Rollout

- Firestore rules and indexes: none to deploy (no new field, collection or query).
- Environment variables: none.
- Order: code only; no ordering constraint. A tab still running the old bundle keeps writing whole
  arrays until reloaded; the new client's per-item writes are not corrupted by that, they are only
  overwritten by it — the same risk as today, ending when the old tab reloads.
- Owner-only steps:
  1. After the Vercel deploy, reload the app on every device that has the list open. Expected: nothing
     changes on screen.
  2. Open «Lista della spesa» once on each device. Expected: same ticks as before; an item you typed
     and later deleted on a week that once had no plan may reappear once — delete it again and it stays
     gone.
- Closing measure: `npm run test:e2e` whole run green with the new file (the count before this spec
  + 7 tests), its line
  updated in WORKFLOW.md § 3; guided test recorded in CLAUDE.md and `doc/guide/guided-testing.md`.

---

## 9. Documentation

| document | change | net delta (est.) |
|---|---|---|
| AGENTS.md | Rows `:47`, `:48`, `:49`, `:50` (debounce flush, new target in the flush, cache mirroring, fallback never re-read) are replaced, in their slot, by ONE row «Shopping list persistence = per-item operations» (symptom: a whole array written from a local copy erased another device's checks and a group added from the recipe page; fix: every action is one `shopping-state.ts` operation, optimistic + per-item Firestore + inverse on error, ad-hoc through `mutateAdHocShoppingList`; nothing writes outside a gesture except the numbered exceptions listed in the `useShoppingList` PERSISTENCE comment — «(1) one-shot localStorage merge, only when the week's key holds state»; a new exception is appended to that list and to this cell; date 2026-12-10, tests named). Row `:113` (new field through the circuit) removed: the circuit it describes is gone and the per-item row covers a new field. Row «A failed read is not an empty list» — new row: no existing row covers it (`planError`/`adHocError`; only `data === null` means no plan; the two blocks fail independently, an unreadable plan keeps the recipe groups usable — `shoppingListBlocks`). Row `:122` rewritten (the write is immediate but asynchronous: poll Firestore before `reload()`). Row `:115` fix cell extended with the plan shopping fields (`arrayUnion`/`arrayRemove`) and the transaction for arrays of objects that change (`mutateAdHocShoppingList`). Row `:114` fix cell «`withPantryIncluded` in `useShoppingList`» → «`setAdHocItemPantryIncluded` in `lib/utils/shopping-state.ts`». Paragraph `:414`: «"New FIELD on an existing persistence target", » dropped from its list of cited gotchas (row `:113` is removed). Bullets `:403` and `:410` rewritten as current rules (`:403` loses «Writes debounced 500ms (see the *flush* gotcha…)», `:410` → «writes go through `mutateAdHocShoppingList` (a transaction over the server array)»); bullet `:404` (cache mirroring) removed. | −3,000 / +1,700 → **≈ −1,300** |
| CLAUDE.md — outside the two blocks | Firebase section: one new bullet «Shopping list writes are per item (`arrayUnion`/`arrayRemove` on the plan, `mutateAdHocShoppingList` on `users/{uid}`); never rewrite a whole shopping array; no write outside a gesture except the exceptions named in `useShoppingList` — details in AGENTS.md». | **+230** (≤ 450) |
| CLAUDE.md — «Recent Changes» | This spec's dated entry REPLACES the one present (one entry only): shopping list written per item, recipe groups kept across pages and devices, read errors with «Riprova», «Azzera spunti» on recipe groups too (D29). | the session measures new entry − replaced entry |
| CLAUDE.md — «Guided tests closed» | One line for this guided test added; the oldest line the block holds at that moment removed (the block keeps the latest 8; the full record stays in `doc/guide/guided-testing.md`). | ≈ 0 |
| WORKFLOW.md § 3 | `Browser tests:` line: test count and whole-run wall time remeasured. | **±10** |
| doc/guide/guided-testing.md | `:137` «is written with a 500 ms debounce» → «is written asynchronously, per item»; full record of this guided test in the closed list. | **+700** |
| doc/guide/pantry-matching.md | No earlier spec of the series touches this file: the edit starts from the de6e64a text. `:179-181` drop «500ms-debounced» and «`flushAll()` registration list» (the companion spec rewrites the rest of the paragraph); `:187-188` reason «(it would race with the list's debounced full-array writes)» → «(left to the shopping-list planning session)». | **−120** |
| README.md | `:191` «— also on weeks without a meal plan» → add «(kept on that device until the week has a plan)». | **+50** |
| Draft Release Temp.md | Bug Fixes: two entries — «Fixed recipes added with "Voglio preparare questo" sometimes disappearing from the shopping list, and a lost connection wiping them» and «Fixed check marks and added items erasing each other between two devices, and "Azzera spunti" leaving recipe-group ticks on». | **+420** |
| code comments | `useShoppingList.ts` doc comment (§ 4.5); `meal-plans.ts` comment (§ 4.3); `shopping-adhoc.ts` header `:7-14` + new function doc; `ShoppingListContent.tsx:88-90` (§ 4.6); `types/index.ts:536-540` → «Written per item with arrayUnion/arrayRemove (setMealPlanPantryIncluded)», `:566-567` → «stored on the plan's shoppingCustomItems (localStorage only for a week without plan)», `:603` → «(see setAdHocItemPantryIncluded in lib/utils/shopping-state.ts)»; `ShoppingViewToggle.tsx:22-23` → «…a synced preference would also add a Firestore write per toggle.»; `MealSlotEditorSheet.tsx:86-87` → «…always reading the latest value and callback from refs (no stale closure): a debounce cancelled instead of flushed loses the change.»; `e2e/plan-shopping.spec.ts:52-53`. | n/a |
| DESIGN.md, SETUP.md | none (reused `StatusBanner`, toast). | 0 |

---

## 10. Out of scope

| item | heir |
|---|---|
| G1-shopping-15 department override as a `FieldPath` write; its comment `department-overrides.ts:17-30` (which names `updateAdHocShoppingList`) | 07 shopping-persistence-companions |
| G1-rq-perf-7 invalidation of `['shoppingList', uid]` after recipe save/delete/reorganize | 07 |
| G5-3 / D50 «Già in lista · Aggiorna», confirm, keep checks of equal items on re-add | 07 (inside `addRecipeToAdHocShoppingList`, now transactional) |
| One plan per week: the list resolving «the plan of the week» with `pickCanonicalWeekPlan` | 08 plan-week-uniqueness-loading |
| `useMealPlanner` half of G1-tests-tooling-8 (`latestPlanRef`, `invalidateShoppingList`) | 09 plan-transactional-writes |
| Recipe deleted while a plan slot or ad-hoc group points to it | 12 deleted-recipe-references |
| Legacy item ids for checks after the canonical key changes (`setMealPlanShoppingChecked` with several ids) | 19 canonical-key-v2 |
| Cooked marks, pending needs, «Già cucinato», «already added to the pantry» memory | 22 cooking-target-cooked-marks, 23 pantry-allocation-list |
| A cold offline plan read that resolves `null` from the empty cache (fake «Nessun piano»), `planState` offline vs error, `QueryStateBanner` replacing the two banners, keeping adopted rule 6 (`shoppingListBlocks`: with the plan unreadable, the recipe groups read successfully stay on screen and usable under the plan banner). Interaction to keep in view: taps made in that fake state go to localStorage, and when the network returns and the plan already has shopping state only their typed items are merged (rule 7), their ticks are dropped | 27 offline-certified-reads |
| Pending-writes indicator and write timeout for queued plan writes; the time cap of the ad-hoc chain (`runTransaction` without network: today the SDK's retries make an offline rollback take about 8 s and a hung RPC blocks the chain): 28 wraps commitAdHocOp in runGuardedWrite (`WRITE_PENDING_TIMEOUT_MS`: past 12 s one «adhoc-waiting» toast; later taps show at once and queue behind it, still one transaction at a time) | 28 offline-guarded-writes |
| D45 local log of checks surviving an offline app close (plan and ad-hoc, checks only, no quantities — D67); its replay at startup is a write outside a gesture, which 29 appends as exception 2 to the gesture rule (adopted 12: PERSISTENCE comment and AGENTS row), run only when the log is not empty | 29 shopping-offline-check-log |
| Ad-hoc taps queued offline (map keyed by id instead of the array) | next planning session — shopping list area, only if the owner asks after 29 |
| «Aggiungi a lista» from the pantry (blocked until now by the whole-array race) | next planning session — shopping list area |

---

## 11. Contracts and files

Created (names, signatures and files used identically by later specs):
- `setMealPlanShoppingChecked(planId: string, ids: string[], checked: boolean): Promise<void>` — `src/lib/firebase/meal-plans.ts`
- `setMealPlanPantryIncluded(planId: string, id: string, included: boolean): Promise<void>` — same file
- `addMealPlanCustomItem(planId: string, item: ShoppingItem): Promise<void>`; `removeMealPlanCustomItem(planId: string, item: ShoppingItem): Promise<void>` — same file
- `mergeMealPlanShoppingState(planId: string, state: PlanShoppingState): Promise<void>` — same file (the 'merge' write as one update)
- `mutateAdHocShoppingList(userId: string, mutate: (list: AdHocShoppingRecipe[]) => AdHocShoppingRecipe[]): Promise<AdHocShoppingRecipe[]>` — `src/lib/firebase/shopping-adhoc.ts`. It returns the list written (never `void`), so the hook adopts the server list when its queue drains. Callers that ignore the value are unaffected.
- `addRecipeToAdHocShoppingList(userId: string, recipe: Recipe): Promise<'added' | 'updated'>` — same file, now transactional, signature unchanged.
- Pure, `src/lib/utils/shopping-state.ts`: `setAdHocItemChecked`, `setAdHocItemPantryIncluded`, `removeAdHocGroup`, `removeAdHocItem`, `clearAdHocChecks` (all `AdHocShoppingRecipe[] => AdHocShoppingRecipe[]`, same reference when unchanged); `applyPlanShoppingOp(state: PlanShoppingState, op: PlanShoppingOp): PlanShoppingState`; `decidePlanLocalMigration(firestoreState, localState): 'merge' | 'discard' | 'none'` ('merge' also covers a plan with state that lacks a typed local item); plus `planLocalMergeState(firestoreState: PlanShoppingState, localState: PlanShoppingState): PlanShoppingState`, `PlanShoppingState`, `PlanShoppingOp`, `AdHocShoppingOp`, `applyPlanShoppingOps`, `invertPlanShoppingOp`, `applyAdHocShoppingOp`, `invertAdHocShoppingOp`, `localMigrationOps`, `emptyPlanShoppingState`, `isPlanShoppingStateEmpty`, `shoppingListBlocks(planError: boolean, adHocError: boolean, adHocGroupCount: number): ShoppingListBlocks` and `ShoppingListBlocks` (`{ planBanner; adHocBanner; content; canAddCustom }`, all `boolean`).
- `UseShoppingListReturn` (`src/lib/hooks/useShoppingList.ts`) = today's interface + `planError: boolean; adHocError: boolean; retry: () => void`. **Note for 27**: spec 27 adds `planState: 'loading' | 'offline' | 'error' | 'none' | 'ready'` on the same interface; 27 keeps `planError`/`adHocError` as derived booleans (`planError = planState is 'offline' or 'error'`) and keeps this spec's rule «no data → no write». The internal name for the shopping fields here is `shoppingState`, not `planState`, to leave that name free.
- `ShoppingListContent` (`src/components/shopping-list/ShoppingListContent.tsx`) gains the optional prop `canAddCustom?: boolean` (default `true`): `false` hides both «Aggiungi articolo» buttons and the add sheet.
- Browser-suite helpers, `e2e/support/backend.ts`: `seedAdHocGroups(user: TestUser, groups: SeedAdHocGroup[]): Promise<void>`, `SeedAdHocGroup` (`{ id: string; recipeId: string; recipeTitle: string; items: Array<{ id: string; name: string; quantity: string; checked: boolean; pantryIncluded?: true }> }`), `deleteMealPlansOf(user: TestUser): Promise<void>`.

**Boundary with spec 09 (`mutateMealPlan`)**: the shopping fields do NOT go
through `mutateMealPlan` nor through any transaction; they are written only by the per-item writers
above. `mutateMealPlan` (spec 09) must never read-modify-write `shoppingCheckedIds`,
`shoppingCustomItems` or `shoppingPantryIncludedIds`, and must update only the fields it changes
(an `update`, never a `set` of the whole document), so a concurrent `arrayUnion` survives it.

Used (existing, commit de6e64a; no earlier spec of the series changes them): `invalidateShoppingList`
(existing, `useMealPlanner.ts:153`), `['shoppingList', uid, weekStartDate]` and `['adHocShopping', uid]` query
keys, `getAdHocShoppingList`, `getMealPlanByWeek`, `StatusBanner`, `seedPlanWithMondayLunch`, `signIn`,
`createTestUser`, `db` (`e2e/support/backend.ts`).

Removed: `updateMealPlanShoppingState` (`meal-plans.ts:186-198`), `updateAdHocShoppingList`
(`shopping-adhoc.ts:23-29`), `withPantryIncluded` (`useShoppingList.ts:71-79`). `grep` for these
three names and for `flush` outside the planner's people stepper (`MealSlotEditorSheet.tsx`,
`useMealPlanner.ts:128`) after the change: no
reference in `src` except `department-overrides.ts:24` and `:29` (heir 07); in AGENTS.md none (§ 9).

Files touched:
- new `src/lib/utils/shopping-state.ts`, `src/lib/utils/shopping-state.test.ts`, `src/lib/hooks/useShoppingList.test.tsx`, `src/components/shopping-list/ShoppingListContent.test.tsx`, `e2e/shopping-list.spec.ts`
- `src/lib/hooks/useShoppingList.ts`, `src/lib/firebase/meal-plans.ts`, `src/lib/firebase/shopping-adhoc.ts`, `src/app/(dashboard)/lista-spesa/page.tsx`, `src/components/shopping-list/ShoppingListContent.tsx` (prop + comment), `src/types/index.ts` (comments), `src/components/shopping-list/ShoppingViewToggle.tsx` (comment), `src/components/meal-planner/MealSlotEditorSheet.tsx` (comment), `e2e/support/backend.ts`, `e2e/plan-shopping.spec.ts` (comment)
- docs: AGENTS.md, CLAUDE.md, WORKFLOW.md § 3, `doc/guide/guided-testing.md`, `doc/guide/pantry-matching.md`, README.md, Draft Release Temp.md

---

## 12. Size and model

**L — Opus 5.5 · medium.** One area, but it rewrites a 733-line hook, adds the repo's first renderHook
test on a stateful hook, a two-context E2E file and the backend helpers, and it CREATES shared contracts
(`mutateAdHocShoppingList`, the plan per-item writers, the pure operations) that the companion spec, the
canonical-key spec, the offline specs, Batch Cooking and the AI assistant reuse. Shared contracts put it
on Opus by the rubric even at size M; medium suffices because every choice is fixed here and every
criterion closes on a test.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **L**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/06-shopping-persistence-circuit.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/06-shopping-persistence-circuit.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 06 nella tabella dell'indice passano a «implemented <data>»
```
