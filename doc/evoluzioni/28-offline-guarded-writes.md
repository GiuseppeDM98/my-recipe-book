# 28 — Guarded creations and pending writes: double-tap lock, write timeout, network indicator

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 06, 08, 09, 10, 12, 19, 21, 22, 23, 24, 25, 27 · **Size**: M · **Model**: Opus 5.5 · medium

Line numbers are dated **commit de6e64a, 2026-12-10**. This spec runs after 01-27: where an earlier
spec of the series rewrites a function, the starting point is named with the contract that spec
creates (series index § 6), and today's line is given as the anchor.

## 1. The problem today

**Common mechanism.** `db = getFirestore(app)` (`src/lib/firebase/config.ts:18`) runs with the memory
cache. A plain write (`addDoc`, `updateDoc`, `deleteDoc`, `WriteBatch.commit`) does not fail without
network: it waits until the server acknowledges it, and it is lost if the tab closes first
(`node_modules/@firebase/firestore/dist/index.d.ts:2967-2973`, «won't resolve while you're offline»).
A transaction is **not** queued (`index.d.ts:2982`, «Unlike transactions, write batches are persisted
offline»): offline the XHR fails with status 0 → `unavailable` (`index.esm2017.js:13909`), which the
runner retries (`__PRIVATE_TransactionRunner.hu`, :17569-17575; `unavailable` is not permanent,
:5665-5693) up to `maxAttempts: 5` (:21601-21602) with backoff from 1 s ×1.5 (:14139-14163), then
rejects. In lie-fi (requests that never answer) the RPC has no timeout of its own (the `XhrIo` RPC at
:13870-13915 sets none): a transaction hangs. After 09 (plan) and 21 (pantry stock, end of cooking),
several doors are transactions: offline they now fail in seconds, in lie-fi they still hang.

### 1.1 G2-g2-offline-pending-writes-6 — duplicate cooking sessions (medium)
`src/app/(dashboard)/ricette/[id]/cooking/page.tsx`, `handleStartCooking` 205-231, button 475-482,
`initSession` 152-179.
- The button has no `disabled` and there is no in-flight state:
  ```tsx
  <Button onClick={handleStartCooking} size="lg" className="w-full h-14 gap-2 text-lg">
  ```
- `createCookingSession` is an `addDoc` with a random id (`src/lib/firebase/cooking-sessions.ts:97`).
  Two taps before the first acknowledgement → two `cooking_sessions` for the same
  (recipeId, userId). Offline, every tap queues one more.
- After the create, the page re-reads with `getCookingSession` (:213), which returns `docs[0]` of an
  unordered query (`cooking-sessions.ts:58-75`): with two sessions it may adopt the other one.
- After 25 the handler has a per-instance lock (`startLockRef` + `isStarting`), re-reads before
  creating (`settleExistingSession(null)` → `openFoundSession`, duplicates resolved by `pickResumeSession`)
  and builds the new session locally (`resumeSession`); after 27 the read is server-certified and
  27's `sessionStatus` (`QueryView`) gates the button. What stays open here: the lock dies
  with the page instance (leave and come back while the first start waits → a second start goes
  through), in lie-fi the button sits on «disabled» forever with no word, and 25's «Ricomincia»
  (`handleRestart`: `discardSession` → `deleteDoc`, or `finalizeCookingTx` for a legacy
  `pantryDeducted` session) traps its `ConfirmDialog` while the write waits; closing it then resumes
  the very session being deleted or closed (25's `onOpenChange` calls `resumeSession(pendingResume)`).

### 1.2 G2-g2-offline-pending-writes-7 — «Termina cottura» stuck forever (medium)
Same page, `finalizeCooking` 339-391, footer 612-619, dialog 623-630;
`src/components/pantry/PantryDeductionDialog.tsx` 116-121.
- `setIsFinishing(true)` (:342), `finally` (:388) never reached while the first await waits; the
  footer is `disabled={!isComplete || isFinishing}` (:615); the dialog drops every dismissal:
  ```tsx
  onOpenChange={next => { if (!isSubmitting) onOpenChange(next); }}   // PantryDeductionDialog.tsx:118-120
  ```
- No timeout, no message. If the user leaves within the SPA, the chain completes when the network
  returns and runs `toast.success(...)` + `router.push('/cotture-in-corso')` (:382-383) from whatever
  page they are on.
- After 21, `finalizeCooking` calls `finalizeCookingTx` (one transaction): offline it now rejects
  after the SDK retries (the catch at :384-387 shows «Errore durante la chiusura della cottura.»), in
  lie-fi it hangs exactly as above. 21's transaction reads the session inside, so a retry can no
  longer deduct twice (the audit's trap on `pantryDeductedRef` at :365 is gone with 21); the
  trapped dialog and the late navigation remain. 21's `handleFinishCooking` (the step before) holds the
  same `isFinishing` flag across two reads (`isCookingSessionOpen`, the pantry `fetchQuery`); in lie-fi
  each waits up to 27's `READ_TIMEOUT_MS` (15 s), and its `leaveAlreadyFinished()` navigates even if the
  user has left meanwhile.

### 1.3 G2-g2-offline-pending-writes-9 — pantry add sheet closes on a pending write (medium)
`src/components/pantry/PantryAddSheet.tsx`, `handleOpenChange` 49-67, `handleSubmit` 74-101,
«Annulla» 254-261.
- `handleOpenChange` never checks `isSubmitting`; «Annulla» is never disabled. Offline `addItem`
  stays pending, the list does not show the entry (`usePantry.ts:32-36` invalidates only
  `onSuccess`), the user adds it again → two `pantry_items` when the network returns (random id,
  `pantry.ts:87`). If the first save resolves while the sheet is open for another product,
  `handleOpenChange(false)` (:97) closes that one.
- After 10, the sheet is `PantryAddSheet` + a keyed `PantryItemForm` with a `catch` and a toast
  (10 § 4), and `onOpenChange` is passed straight to `Sheet`: the close is still unguarded, and nothing stops a second add of the same product.

### 1.4 G2-g2-offline-pending-writes-10 — «Aggiungi alla dispensa» traps the user (medium)
`src/components/shopping-list/AddCheckedToPantrySheet.tsx`, `handleOpenChange` 79-82, `handleSave`
84-103, «Annulla» 133-141.
- `if (!isSaving) onOpenChange(next);` (:81) and `disabled={isSaving}` (:137): while
  `applyPantryBatch` waits on `batch.commit()` (`pantry.ts:49`) there is no exit but a reload.
- The comment «the batch wrote nothing, so retrying is safe» (:96-97) is true only for a write that
  really failed.
- After 21 and 23 the save is `const result = await storeInPantry(rows)` with the sheet's draft rows
  (23 § 4.5; `storeInPantry` comes from `useShoppingList` as a prop, 23 § 4.4). It is queued on 06's
  ad-hoc write chain and writes through `storeCheckedInPantry(uid, rows, today)`
  (`src/lib/firebase/shopping-to-pantry.ts`, new in 23: one `runTransaction` for the stock and the
  ad-hoc «già messo in dispensa» marks); on a failure it reverts its optimistic ad-hoc marks and
  rethrows, and the sheet shows 21's error toast. Offline the transaction fails in seconds and the
  sheet stays open; in lie-fi the trap is unchanged.

### 1.5 G2-g2-offline-pending-writes-11 — plan edits and cooking marks with no signal (medium)
`src/lib/hooks/useMealPlanner.ts` `commitSlots` 338-342 (and the writes at 497, 520, 565, 601);
`ricette/[id]/cooking/page.tsx` 241-299.
- Optimistic screen, then `await` of a write that waits: nothing tells the user the change is not
  saved, nothing warns before closing the tab.
- React Query mutations run with the default `networkMode: 'online'` (`src/components/providers.tsx:21-29`
  sets only `queries`): with the browser declared offline a `useMutation` (the pantry's `addItem`,
  `updateItem`, 21's `changeStock`) is paused before its `mutationFn`, so no SDK write starts and a
  closed tab loses it with no trace. 27 hands this setting to this spec (27 § 3 item 1, § 10).
- After 09, plan mutations are transactions through `runPlanOp` → `mutateMealPlan`: offline they fail
  and the cell rolls back with a message (09 AC8). In lie-fi they hang with the optimistic plan on
  screen and no signal. The cooking marks stay plain `updateDoc` (queued).
- Durability is out by A1 (IndexedDB rejected in the planning session): this spec closes the defect as a
  **signal** (indicator + leave warning), not as durable writes.

### 1.6 G2-g2-offline-writes-reads-8 — cooking marks offline without signal (low)
`ricette/[id]/cooking/page.tsx` `handleServingsChange` 241-257, `handleToggleIngredient` 262-278,
`handleToggleStep` 283-299.
- State first (:244, :269, :290), then `await updateCookingSession` (`cooking-sessions.ts:121-131`);
  the catches (:253-255, :275-277, :296-298) only `console.error`. Twelve marks made in a kitchen
  without Wi-Fi, phone locked, tab discarded → back to the old marks, never told.
- After 25 the marks are `setCookingSessionItemChecked` (`arrayUnion`/`arrayRemove`, a queued
  `updateDoc`) through `trackSessionWrite`, which turns a `permission-denied` into a banner. A write
  that waits is still invisible.

### 1.7 Handed over by 21 — «Consumato» in the quick sheet
`src/components/pantry/PantryItemQuickSheet.tsx` `handleConsumeTap` 76-83 and chips 147-162 (21 moves
them onto `changeStock`, a transaction). The button is disabled by `changeStock.isPending`, which reaches
the DOM only after a re-render: two taps in one task subtract twice; in lie-fi the sheet sits disabled
with no word. Not an assigned audit id; 21's spec § 10 names this spec as heir.

### 1.8 Handed over by 06 — the ad-hoc write chain has no time cap
`src/lib/hooks/useShoppingList.ts`, 06's `commitAdHocOp` (06 spec § 4.5) over
`mutateAdHocShoppingList` (`runTransaction`, `src/lib/firebase/shopping-adhoc.ts` after 06).
- Every ad-hoc gesture (tick, «Azzera spunti», group or item removal, «Mi serve comunque») is applied
  optimistically, then queued on `adHocWriteChainRef` so the transactions run one at a time; 23's
  `storeInPantry` queues on the same chain. The chain is a `useRef` (06 spec :744), one per hook
  instance: a list page left and opened again starts a fresh chain, so its first transaction does not
  wait for one still stuck from the previous page.
- Offline the transaction rejects after the SDK's retries (~8 s plus each attempt's failure time:
  06 § 3 A1) and 06 rolls back with «Modifica non salvata…». In lie-fi the commit RPC hangs: the
  optimistic value stays on screen with no word, and every later ad-hoc gesture waits behind it.
  06 § 3 A1 and § 10 name this spec as the owner of the time cap.

---

## 2. Goal and acceptance criteria

- **AC1** — Two taps on «Avvia modalità cottura» create exactly one `cooking_sessions` document,
  and the start stays locked across a remount of the page while it waits. Proof: 25's E2E «should
  create one session on a double tap» (kept; its mutation becomes «bypass `runGuardedWrite`»); Jest
  `guarded-write.test.ts` tests 1 and 3 (the lock is module state); E2E «should keep Avvia locked
  after leaving and coming back while the start waits» (the page reads the key, not instance state).
- **AC1b** — «Ricomincia» that waits past 12 s (either of 25's branches: the delete, or the history
  write of a legacy `pantryDeducted` session) moves to the setup screen (never resumes the session
  being deleted or closed) and keeps «Avvia» disabled with «In attesa della rete…» until the write settles.
  Proof: E2E «should go to setup when Ricomincia waits for the network», two cases (delete branch:
  setup visible, «Avvia» disabled after the dialog has gone, then session doc absent after release;
  legacy branch: the same, then history `[sessionId]` and session doc absent after release).
- **AC2** — A session started on another device after the page read is resumed through 25's
  `settleExistingSession(null)` (→ `openFoundSession`), not duplicated. Proof: E2E «should resume a session started on another device
  instead of creating one» (count = 1, its checked step shown checked).
- **AC3** — While the end of cooking waits past `WRITE_PENDING_TIMEOUT_MS` (12 s), the deduction
  dialog shows «Nessuna risposta dal server. Puoi chiudere: se torna la rete, la cottura si chiude da
  sola.» and closes on Esc; «Termina cottura» stays disabled with «In attesa della rete…»; when the
  network returns the page reaches `/cotture-in-corso`, the stock is deducted once, history holds one
  entry with the session id, the session is gone. Proof: E2E «should let the deduction dialog close
  while the end of cooking waits, and close it once»; Jest `PantryDeductionDialog.test.tsx`.
- **AC4** — A late outcome never navigates from a page the user left; the write still lands. Proof:
  E2E «should not navigate from a page the user left when the end of cooking lands» (URL stays
  `/dispensa`, history written); Jest `guarded-write.test.ts` «hands the late outcome to onLateSettle».
- **AC5** — The pantry add sheet cannot be closed while a save is running and can be closed once it
  waits; a second add of the same product (same canonical key) while the first waits writes nothing
  and says «… è già in salvataggio: comparirà appena torna la rete.». Proof: Jest
  `PantryAddSheet.test.tsx` (two tests); E2E «should save a pantry entry once when it is added again
  while the first save waits» (one `pantry_items` doc with that name).
- **AC6** — «Aggiungi alla dispensa» unlocks after 12 s («Chiudi» enabled), and a reopened sheet
  cannot start a second batch while the first is in flight. Proof: Jest
  `AddCheckedToPantrySheet.test.tsx` (two tests).
- **AC7** — A write pending for 3 s shows «Salvataggio in attesa…»; a browser offline event shows
  «Senza rete»; while any tracked write is pending, `beforeunload` is cancelled. Proof: Jest
  `network-indicator.test.tsx`; E2E «should show the pending save and warn before leaving while a
  check waits» (pill visible, `defaultPrevented === true`, then `checkedSteps` written once released).
- **AC7b** — Every React Query mutation reaches the SDK even when the browser is declared offline
  (`mutations.networkMode === 'always'`), so a pantry save offline is a tracked pending write, not a
  paused mutation. Proof: Jest `providers.test.tsx` «sends every mutation to the SDK even when the
  browser says offline».
- **AC8** — Every SDK write call in the tracked doors (`cooking-sessions.ts`, `cooking-finalize.ts`,
  `pantry.ts`, `meal-plans.ts`, `shopping-adhoc.ts`, `shopping-to-pantry.ts`) goes through
  `trackWrite`. Proof: Jest `write-doors.test.ts`.
- **AC9** — Every `ConfirmDialog` that waits on its action past 12 s can be closed («Chiudi») and
  says why; before that it stays locked as today. Proof: Jest `confirm-dialog.test.tsx`.
- **AC10** — Plan creation keeps its week locked across a remount of the hook while the write
  waits, and says «Il piano non risulta ancora salvato: aspetto la rete. Non serve ripetere.».
  A double tap while the first creation is still saving is silent (no error). Proof: Jest
  `useMealPlanner.test.tsx` «keeps the week locked after the stopwatch, across a remount»; 08's test 20
  gains «`error` stays null after the double tap».
- **AC11** — «Consumato» (−1 and the chips) in the pantry quick sheet subtracts once on a same-task
  double tap and, past 12 s, closes the sheet with «Nessuna risposta dal server: la scorta si aggiorna
  appena torna la rete.». Proof: Jest `PantryItemQuickSheet.test.tsx` «subtracts once on a double tap».
- **AC12** — Deleting a session from «In cucina» closes only the dialog of that session: a dialog
  opened for another session while the first delete waits stays open when the first delete lands.
  Proof: Jest `cotture-in-corso/page.test.tsx` «closes only the dialog of the session it deleted».
- **AC13** — An ad-hoc shopping-list change whose write has not answered after 12 s (counted from the
  tap, queue time included) shows «Nessuna risposta dal server: la lista si salva appena torna la
  rete. Puoi continuare a spuntare.» once per stall (later taps that reach their own 12 s while the
  list still waits show nothing more); the change stays on screen; later ad-hoc taps are never
  refused, show at once and are written after it, in tap order, also from a list page left and
  opened again meanwhile; the late outcome adopts the server list (success) or undoes the change with 06's «Modifica non
  salvata…» (failure). Proof: Jest `useShoppingList.test.tsx` «caps a stuck ad-hoc write at the
  stopwatch without refusing the next tap».

---

## 3. Decisions

Owner:
- **D45 (2026-12-10)** — spesa senza rete: «Registro subito». The local log of the shopping checks
  is spec 29; this spec only tracks the list's writes for the indicator.
- **D20 (2026-12-10)** — sessione già aperta: «Chiedi se è vecchia». A session found by the strict
  re-read at «Avvia» goes through 25's `settleExistingSession(null)` → `openFoundSession`, question
  included; «Ricomincia» is guarded
  here so that a waiting delete never resumes the session it deletes.
- **D55 (2026-12-10)** — cottura avviata dal ricettario: «Per quale pasto?». The start keeps the
  target 22 passes to `createCookingSession`; the lock wraps the whole start.
- **D26 (2026-12-10)** — piano già esistente: «Sostituisce, con conferma». The lock wraps 08's
  `runWeekCreation` including the replace path; the confirmation stays 08's.
- **D8 (2026-12-10)** — order of the series: this spec sits after the certified reads (27).

Planner, adopted earlier (reversible): **A1** (2026-12-10) the installed app needs the network, no
offline use; **A3** no service worker. Hence no IndexedDB: writes are signalled, not made durable.

Adopted here (reversible, with reason):
1. **`WRITE_PENDING_TIMEOUT_MS = 12000`**: above the ~10 s in which the SDK
   declares itself offline. A transaction offline fails within ~5-12 s, at or before the stopwatch.
   A guarded write that starts with a certified read (the start of cooking reads the session, plan
   creation reads the week) can reach the stopwatch first in lie-fi, because 27's `READ_TIMEOUT_MS`
   is 15 s: the read's own timeout then arrives in `onLateSettle` as an error. Hence every waiting
   text says «Nessuna risposta dal server» and none promises that the write is queued.
2. **The key stays locked after the timeout until the original promise settles.** A queued write
   still lands; a retry would duplicate it. A reload empties the map and the SDK queue together.
3. **`runGuardedWrite` rethrows an early rejection** (its return type has no error branch):
   callers keep their `try/catch`.
4. **Tracking sits at the SDK call in the lib doors**, not at the call sites: one place per write,
   guarded by a scan test. `runGuardedWrite` does not track (no double count).
5. **`PendingWritesSnapshot` carries `labels: string[]`**: the indicator's
   screen-reader text says which areas wait («In attesa: cottura, dispensa»).
6. **The indicator does not read the last `OfflineReadError`**: reads already show
   27's per-page `QueryStateBanner`; a second signal for the same read is noise. It reads
   `onlineManager` and the pending writes only.
7. **Pending shown after 3 s online, at once when the browser says offline.**
8. **Sheets unlock, they do not close by themselves** at the timeout: the batch rows and the form
   values stay if the write later fails. A late success closes the sheet only if the same opening
   is still on screen. Exception: the pantry quick sheet closes at the timeout — one tap, nothing
   typed to lose.
9. **ConfirmDialog unlocks with its own stopwatch** (`useStalledFlag`) instead of a new prop: every
   caller benefits, none changes. Confirm stays disabled while the action runs.
10. **Late outcomes**: `runGuardedWrite` always calls `onLateSettle`; the unmounted guard is the
    caller's (`mountedRef`): navigation and screen state only when mounted, a toast that names the
    object always (react-hot-toast is global), so the user learns where the write ended.
11. **No deterministic cooking-session id** (rejected in the planning session): `finalizeCooking` uses the
    session id as history `entryId` (AGENTS.md:117), a fixed id would overwrite a previous cooking.
    Two phones tapping «Avvia» in the same second can still make two sessions: accepted.
12. **Lock key for the pantry add = `canonicalIngredientKey(name)`**, in memory only. Two tabs can
    still duplicate, as today (accepted, § 10).
13. **No new toast in the cooking marks' catch.** 25's `trackSessionWrite` already turns the realistic
    failure (`permission-denied`: session closed elsewhere) into a banner; a write that waits is the
    indicator's job.
14. **Mutations `networkMode: 'always'`** (`providers.tsx`), taken over from 27 (27 § 3 item 1 moved
    it here): a paused mutation never reaches the SDK, so `trackWrite`, the pill and `beforeunload`
    would not see it, and closing the tab would drop it silently.
15. **The restart lock is keyed per recipe** (`'restart-cooking:' + recipeId`), like the start, and
    wraps both of 25's branches (delete, or `finalizeCookingTx` for a legacy `pantryDeducted`
    session): the handler clears `pendingResume` as soon as the write waits, and a remounted page does
    not know the session id, so a key built from the session would read `idle` while the write is
    still in flight.
16. **Write cases go into 27's `e2e/offline.spec.ts`**, as 27 hands over (27 § 6, § 10). Two helpers
    live side by side in `e2e/support/backend.ts`: 27's `cutFirestore` aborts requests (reads that
    fail), the new `holdFirestoreTraffic` parks them (writes that wait), optionally only the requests
    matching a pattern (the write stream, or the transaction RPCs), so a held write does not also
    hold the reads before it.
17. **The pill shares the top-centre with react-hot-toast** (`providers.tsx:40-41`, container
    `z-index` 9999 over the pill's `z-50`): a toast covers the pill while it is shown (3.6 s default),
    then the pill is visible again. The pill is a lasting state, the toast a passing one; the guided
    tour (F2) judges it. The pill lives inside `.shell-stage` (`isolation: isolate`,
    `globals.css:217-220`), so any open sheet or dialog (Radix portal on `body`) covers it by
    construction; the sheets carry their own waiting note.
18. **«In cucina» delete closes only its own dialog**: the handler captures the id and clears
    `pendingDeleteId` only if it still names that id. While the first delete waits, a second dialog
    opens in the waiting state (`isDeletingSession` is still true: «Chiudi», the note, confirm
    disabled) until the first lands: one delete in flight at a time on that page.
19. **The ad-hoc chain gets the stopwatch, not a new order** (06's hand-over). Each `commitAdHocOp`
    runs its queued transaction through `runGuardedWrite` with a key of its own
    (`'adhoc-op:' + uid + ':' + n`, n from a module-level counter: a remounted hook never reuses a key still in flight). A tap never meets `'locked'`; the key only
    carries the stopwatch and the late outcome. The chain stays one transaction at a time: ad-hoc
    ops are absolute values per item, and two of them on the same item landing out of order would
    leave the earlier one on the server; 06's test «runs ad-hoc writes one at a time» keeps holding.
    The chain lives at module level per uid (`adHocWriteChains`, replacing 06's per-instance
    `adHocWriteChainRef`), so a remounted list queues behind the stuck write instead of starting a
    transaction ahead of it. So the stopwatch frees the person, not the queue: past 12 s one toast
    says the list waits — a module-level flag (`adHocStallNotified`) shows it once per stall and is
    reset when the hook's pending ad-hoc writes reach zero, because react-hot-toast called again with
    the same id re-shows a toast that has already gone (3.6 s, `providers.tsx:43`) — the next taps
    show at once and queue behind it, and in lie-fi they land in tap order when the request answers. The stopwatch counts
    from the tap (queue time included), because that is what the person waits for. 29's device log
    (D45, D67) is what survives a closed app; this toast does not promise it.

Reversed earlier decisions: none. The audit's sketch for the duplicate sessions of § 1.1 (deterministic
id `${uid}_${recipeId}`) is not followed (item 11); the indicator input «ultimo OfflineReadError»,
weighed earlier in the planning session, is dropped (item 6).

---

## 4. The solution

### 4.1 Schema and data
No new field, no rule, no index, no migration. Everything new is in memory: the lock map, the
pending-write list, the indicator state.

### 4.2 Pure modules

**Run in the planning session of 2026-12-10** (runner not in the repo): the files given in full in this
section and in § 4.3 were type-checked with the repo's TypeScript (7 files, exit 0) and run transpiled
with the repo's `typescript`: **16 checks passed** — lock,
independent keys, timeout with lock kept and late outcome, late rejection, early rejection and sync
throw reopen the key, status sequence `saving → waiting-network → idle`, 12 s default; tracking count,
oldest start, distinct labels, stable snapshot; indicator states at 2999/3000 ms, offline, timing;
the write-door scan. A second run drives 06's `commitAdHocOp` as
§ 4.5 wraps it (the real `guarded-write.ts`, a fake cache and transaction, stopwatch shortened): **4
checks passed** — a stuck write toasts once at the stopwatch, the next tap shows at once, reaches
its own stopwatch without a second toast, and its transaction starts only after the first settles,
the server list is adopted and the stall flag is reset; a late failure undoes and toasts; a write in
time behaves as 06; a remounted hook queues behind the stuck write (its transaction starts only
after the first settles, server written in tap order) and does not meet the stuck key of the
previous one. Mutations of that run, each red: one shared key → the second tap is `'locked'`,
never settles; no guard → no toast at the stopwatch; a per-hook counter → the remounted hook reuses `'adhoc-op:u1:1'`, still in flight, its tap never
settles; no stall flag → a second toast at the second tap's stopwatch; 06's
per-hook chain → the remounted tap's transaction starts at once, ahead of the stuck
one. The scan run on today's files flags 3 untracked calls in `cooking-sessions.ts`
(:97, :127, :146), 5 in `pantry.ts` (:49, :87, :101, :119, :127), 5 in `meal-plans.ts` (:45, :148,
:164, :193, :208), 1 in `shopping-adhoc.ts` (:28) — the red state the guard starts from.

**New `src/lib/utils/guarded-write.ts`**
```ts
import { useSyncExternalStore } from 'react';

/**
 * Guarded writes: one in-flight write per key, and a stopwatch that frees the UI.
 *
 * WHY: a Firestore write without network does not fail, it waits (a queued
 * updateDoc/addDoc resolves only when the server acknowledges; a transaction in
 * lie-fi hangs on its request). A button that stays live re-sends the same
 * creation (two cooking sessions, two pantry entries); a sheet locked on
 * "Salvataggio…" traps the user. Here:
 * - a second call with the same key while the first is in flight returns
 *   'locked' and writes nothing;
 * - after `timeoutMs` the caller gets 'waiting-network' and may unlock its UI,
 *   but the KEY STAYS LOCKED until the original promise settles: the queued write
 *   still lands when the network returns, so a retry would duplicate it;
 * - the outcome that arrives after the timeout goes to `onLateSettle`. The caller
 *   guards it with its own mounted ref: never navigate from an unmounted page.
 *
 * The map lives in memory, like the SDK's write queue: a reload empties both
 * together, so the retry after a reload is clean.
 */
export const WRITE_PENDING_TIMEOUT_MS = 12_000;

export type GuardedWriteStatus = 'idle' | 'saving' | 'waiting-network';

export type GuardedWriteSettlement<T> = { ok: true; value: T } | { ok: false; error: unknown };

export type GuardedWriteResult<T> =
  | { status: 'done'; value: T }
  | { status: 'waiting-network' }
  | { status: 'locked' };

export interface GuardedWriteOptions<T> {
  timeoutMs?: number;
  onLateSettle?: (result: GuardedWriteSettlement<T>) => void;
}

const inFlight = new Map<string, Exclude<GuardedWriteStatus, 'idle'>>();
const listeners = new Set<() => void>();

function setStatus(key: string, status: GuardedWriteStatus): void {
  if (status === 'idle') inFlight.delete(key);
  else inFlight.set(key, status);
  listeners.forEach(listener => listener());
}

export function getGuardedWriteStatus(key: string): GuardedWriteStatus {
  return inFlight.get(key) ?? 'idle';
}

export function subscribeGuardedWrites(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function runGuardedWrite<T>(
  key: string,
  write: () => Promise<T>,
  opts: GuardedWriteOptions<T> = {}
): Promise<GuardedWriteResult<T>> {
  if (inFlight.has(key)) return { status: 'locked' };
  setStatus(key, 'saving'); // synchronous: a second tap in the same task already sees the lock

  let promise: Promise<T>;
  try {
    promise = write();
  } catch (error) {
    promise = Promise.reject(error);
  }

  // One callback records the outcome AND reopens the key, so "reopened" and
  // "outcome known" can never disagree, whatever the microtask order.
  let outcome: GuardedWriteSettlement<T> | undefined;
  const settled = promise.then(
    (value): GuardedWriteSettlement<T> => ({ ok: true, value }),
    (error): GuardedWriteSettlement<T> => ({ ok: false, error })
  ).then(result => {
    outcome = result;
    setStatus(key, 'idle');
    return result;
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<null>(resolve => {
    timer = setTimeout(() => resolve(null), opts.timeoutMs ?? WRITE_PENDING_TIMEOUT_MS);
  });
  const first = await Promise.race([settled, timedOut]);
  clearTimeout(timer);

  const result = first ?? outcome;
  if (!result) {
    setStatus(key, 'waiting-network');
    void settled.then(late => opts.onLateSettle?.(late));
    return { status: 'waiting-network' };
  }
  if (!result.ok) throw result.error;
  return { status: 'done', value: result.value };
}

/** The live status of a key, for buttons and sheets that survive a remount. */
export function useGuardedWriteStatus(key: string): GuardedWriteStatus {
  return useSyncExternalStore(
    subscribeGuardedWrites,
    () => getGuardedWriteStatus(key),
    () => 'idle'
  );
}
```

**New `src/lib/firebase/pending-writes.ts`**
```ts
import { useSyncExternalStore } from 'react';

/**
 * Writes started by the UI that the server has not acknowledged yet.
 *
 * WHY: the Firestore cache is in memory. A queued write (updateDoc, addDoc,
 * deleteDoc) without network does not fail: it waits, and it is lost if the tab
 * is closed or reloaded before the network returns. The screen already shows the
 * change, so nothing tells the user. This counter feeds NetworkIndicator
 * («Salvataggio in attesa…») and the beforeunload warning. It is not a listener
 * on data (no onSnapshot): it only counts promises.
 *
 * Wrap the SDK write call itself at each door of lib/firebase (the label is the
 * Italian name of the area, shown to the user): trackWrite(updateDoc(...), 'cottura').
 */
export interface PendingWritesSnapshot {
  count: number;
  /** Date.now() when the oldest pending write started; null when none. */
  oldestMs: number | null;
  /** Distinct labels of the pending writes, oldest first. */
  labels: string[];
}

const EMPTY: PendingWritesSnapshot = { count: 0, oldestMs: null, labels: [] };

const pending = new Map<number, { label: string; startedAt: number }>();
const listeners = new Set<() => void>();
let nextId = 0;
let snapshot: PendingWritesSnapshot = EMPTY;

function publish(): void {
  if (pending.size === 0) {
    snapshot = EMPTY;
  } else {
    const entries = [...pending.values()]; // insertion order = start order
    snapshot = {
      count: entries.length,
      oldestMs: entries[0].startedAt,
      labels: [...new Set(entries.map(entry => entry.label))],
    };
  }
  listeners.forEach(listener => listener());
}

export function trackWrite<T>(write: Promise<T>, label: string): Promise<T> {
  const id = ++nextId;
  pending.set(id, { label, startedAt: Date.now() });
  publish();
  const release = () => {
    pending.delete(id);
    publish();
  };
  write.then(release, release);
  return write;
}

export function getPendingWrites(): PendingWritesSnapshot {
  return snapshot;
}

export function subscribePendingWrites(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePendingWrites(): PendingWritesSnapshot {
  return useSyncExternalStore(subscribePendingWrites, getPendingWrites, () => EMPTY);
}
```

**New `src/lib/utils/network-indicator.ts`**
```ts
import type { PendingWritesSnapshot } from '@/lib/firebase/pending-writes';

/**
 * What the network indicator says. Pure: the component feeds it the browser's
 * online state, the pending writes and the clock.
 *
 * A pending write is shown only after PENDING_VISIBLE_AFTER_MS: online, a write
 * is acknowledged in well under a second, and a pill flashing at every tap would
 * be noise. Declared offline (the browser says so), a pending write is shown at
 * once: it cannot be acknowledged.
 */
export const PENDING_VISIBLE_AFTER_MS = 3_000;

export type NetworkIndicatorState = 'hidden' | 'offline' | 'pending' | 'offline-pending';

export const NETWORK_INDICATOR_TEXT: Record<Exclude<NetworkIndicatorState, 'hidden'>, string> = {
  offline: 'Senza rete',
  pending: 'Salvataggio in attesa…',
  'offline-pending': 'Senza rete · salvataggio in attesa',
};

export function networkIndicatorState(input: {
  online: boolean;
  pending: PendingWritesSnapshot;
  now: number;
}): NetworkIndicatorState {
  const { online, pending, now } = input;
  if (!online) return pending.count > 0 ? 'offline-pending' : 'offline';
  const slow = pending.oldestMs !== null && now - pending.oldestMs >= PENDING_VISIBLE_AFTER_MS;
  return slow ? 'pending' : 'hidden';
}

/** Milliseconds until the oldest pending write becomes visible; null when nothing is waiting for that. */
export function msUntilPendingVisible(pending: PendingWritesSnapshot, now: number): number | null {
  if (pending.oldestMs === null) return null;
  const left = pending.oldestMs + PENDING_VISIBLE_AFTER_MS - now;
  return left > 0 ? left : null;
}

/** Screen-reader detail: which areas are waiting («dispensa, cottura»). */
export function describePendingLabels(labels: string[]): string {
  return labels.length === 0 ? '' : `In attesa: ${labels.join(', ')}`;
}
```

**New `src/lib/hooks/useStalledFlag.ts`**
```ts
'use client';

import { useEffect, useState } from 'react';
import { WRITE_PENDING_TIMEOUT_MS } from '@/lib/utils/guarded-write';

/**
 * True once `active` has stayed true for `afterMs`; false again as soon as it goes false.
 *
 * For dialogs that lock themselves while their action runs (ConfirmDialog's
 * isConfirming) but don't own a guarded-write key: past the same stopwatch as
 * runGuardedWrite they let the user close them instead of trapping them.
 */
export function useStalledFlag(active: boolean, afterMs: number = WRITE_PENDING_TIMEOUT_MS): boolean {
  const [stalled, setStalled] = useState(false);

  useEffect(() => {
    if (!active) {
      setStalled(false);
      return;
    }
    const timer = setTimeout(() => setStalled(true), afterMs);
    return () => clearTimeout(timer);
  }, [active, afterMs]);

  return active && stalled;
}
```

### 4.3 Components

**New `src/components/layout/network-indicator.tsx`** (the whole file):
```tsx
'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { CloudUpload, WifiOff } from 'lucide-react';
import { usePendingWrites } from '@/lib/firebase/pending-writes';
import {
  describePendingLabels,
  msUntilPendingVisible,
  NETWORK_INDICATOR_TEXT,
  networkIndicatorState,
} from '@/lib/utils/network-indicator';

const subscribeOnline = (listener: () => void) => onlineManager.subscribe(listener);
const getOnline = () => onlineManager.isOnline();
const getServerOnline = () => true;

/**
 * «Senza rete» / «Salvataggio in attesa…» — one small pill for the whole dashboard.
 *
 * Mounted once in the dashboard layout. It never blocks a tap (pointer-events
 * none), sits under the toasts (z-50 < react-hot-toast) and under any open sheet
 * or dialog (they are portalled outside the shell's stacking context). While a write is
 * pending it also asks the browser to confirm leaving the page: the queue lives
 * in memory and a closed tab loses it. That prompt helps, it does not guarantee:
 * Safari on iOS ignores beforeunload, and a phone may kill a background tab.
 */
export function NetworkIndicator() {
  const online = useSyncExternalStore(subscribeOnline, getOnline, getServerOnline);
  const pending = usePendingWrites();
  const [now, setNow] = useState(() => Date.now());

  // Re-render exactly when the oldest pending write crosses the visibility threshold.
  useEffect(() => {
    setNow(Date.now());
    const wait = msUntilPendingVisible(pending, Date.now());
    if (wait === null) return;
    const timer = setTimeout(() => setNow(Date.now()), wait);
    return () => clearTimeout(timer);
  }, [pending]);

  useEffect(() => {
    if (pending.count === 0) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending.count]);

  const state = networkIndicatorState({ online, pending, now });

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+0.5rem)] z-50 flex justify-center px-4"
    >
      {state === 'hidden' ? null : (
        <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground shadow-sm">
          {state === 'pending' ? (
            <CloudUpload className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          ) : (
            <WifiOff className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          )}
          {NETWORK_INDICATOR_TEXT[state]}
          {pending.count > 0 ? <span className="sr-only">{describePendingLabels(pending.labels)}</span> : null}
        </span>
      )}
    </div>
  );
}
```
The timer effect on `[pending]` re-renders exactly when the oldest write crosses 3 s, so render stays
pure; the `beforeunload` listener exists only while the count is above zero.

Placement checked against the fixed layers: the cooking timer chips are `fixed top-16 right-4`
(`cooking/page.tsx:496` today, 24's `CookingTimersOverlay` after it, same classes), the pill ends at ~40 px from the top and is centred: no overlap at 390 px.
`onlineManager` starts `online = true` and listens to `online`/`offline` (query-core
`onlineManager.js:4-21`): a cold start offline is not detected, and needs none (A3: no service worker,
the app does not load offline).

**`src/components/providers.tsx`** — `defaultOptions` (:22-30) gains, after `queries`:
```ts
          mutations: {
            // A write must reach Firestore's own queue at once, even when the browser
            // says offline: a mutation paused by React Query is invisible to the
            // pending-writes counter and is dropped without a trace when the tab closes.
            networkMode: 'always',
          },
```
Queries keep 27's explicit `networkMode: 'online'`.

**`src/components/ui/confirm-dialog.tsx`** — props unchanged. Delta on today's file (the
resulting file was type-checked in the planning session):
- `const isWaitingNetwork = useStalledFlag(isConfirming); const isLocked = isConfirming && !isWaitingNetwork;`
- dismissal guard (:49-52): `if (!isLocked) onOpenChange(next);`
- cancel button (:60-67): `disabled={isLocked}`, label `isWaitingNetwork ? 'Chiudi' : cancelLabel`;
  confirm stays `disabled={isConfirming}`;
- between header and footer, when waiting: `<p role="status" className="text-sm text-muted-foreground">`
  with `export const CONFIRM_WAITING_NOTE = 'Nessuna risposta dal server. Puoi chiudere: se torna la rete, l\'operazione si completa da sola.'`;
- `isConfirming` JSDoc (:22) adds «until WRITE_PENDING_TIMEOUT_MS, then it can be closed».

**`src/components/pantry/PantryDeductionDialog.tsx`** — new optional prop, last in the interface (:23-33):
```ts
/** The end of cooking waited past the stopwatch: the dialog may be dismissed, the write may still land. */
isWaitingNetwork?: boolean;
```
- guard (:118-120): `if (!isSubmitting || isWaitingNetwork) onOpenChange(next);`
- when `isWaitingNetwork`, above `DialogFooter` (:140): `<p role="status" className="text-sm text-muted-foreground">Nessuna risposta dal server. Puoi chiudere: se torna la rete, la cottura si chiude da sola.</p>`
- confirm label (:145): `isWaitingNetwork ? 'In attesa della rete…' : isSubmitting ? 'Aggiornamento…' : 'Aggiorna e termina'`.

**`src/components/pantry/PantryAddSheet.tsx`** (shape left by 10: wrapper + keyed `PantryItemForm`)
- Wrapper: `const [isBusy, setIsBusy] = useState(false);` `<Sheet open={open} onOpenChange={next => { if (!isBusy) onOpenChange(next); }}>`;
  the form gets `onBusyChange={setIsBusy}`.
- `PantryItemForm({ editItem, onDone, onBusyChange }: { editItem: PantryItem | null; onDone: () => void; onBusyChange: (busy: boolean) => void })`:
  - `const mountedRef = useRef(true)` with `useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, [])`.
  - `const [lockKey, setLockKey] = useState<string | null>(null); const status = useGuardedWriteStatus(lockKey ?? '');`
    and `useEffect(() => onBusyChange(status === 'saving'), [status, onBusyChange]);`
  - `handleSubmit`, after `pantryFormToWriteData(form)` is ok:
    ```ts
    const name = result.data.name;
    const key = target ? `pantry-edit:${target.id}` : `pantry-add:${canonicalIngredientKey(name)}`;
    setLockKey(key);
    try {
      const outcome = await runGuardedWrite(
        key,
        async () => {
          if (target) await updateItem.mutateAsync({ id: target.id, data: result.data });
          else await addItem.mutateAsync(result.data);
        },
        {
          onLateSettle: late => {
            if (late.ok) {
              toast.success(`${name} salvato in dispensa.`);
              if (mountedRef.current) onDone();
            } else {
              console.error('Error saving pantry item:', late.error);
              toast.error(`${name} non è stato salvato. Riprova.`);
            }
          },
        }
      );
      if (outcome.status === 'locked') toast(`${name} è già in salvataggio: comparirà appena torna la rete.`);
      if (outcome.status === 'done') onDone();
    } catch (err) {
      console.error('Error saving pantry item:', err);
      toast.error(isOfflineError(err) ? 'Serve la connessione per salvare il prodotto.' : 'Impossibile salvare il prodotto. Riprova.');
    }
    ```
    `isSubmitting` state goes; `status !== 'idle'` replaces it. The usePantry mutations keep their
    hook-level `onSuccess: invalidate` (`usePantry.ts:35`), which runs even after the form unmounts.
  - Footer: «Annulla» `disabled={status === 'saving'}` and labelled «Chiudi» when
    `status === 'waiting-network'`; submit `disabled={status !== 'idle'}` with labels «Salvataggio…» /
    «In attesa della rete…»; when waiting, above the footer:
    `<p role="status" className="text-sm text-muted-foreground">Nessuna risposta dal server. Puoi chiudere: {name} verrà salvato appena torna la rete.</p>`
    (`name` = `form.name.trim()`).

**`src/components/shopping-list/AddCheckedToPantrySheet.tsx`** (shape left by 10, 21 and 23: `savableCount`,
21's once-per-opening `builtRef` effect, 23's `storeInPantry: (rows: PantryDraftRow[]) => Promise<StoreInPantryResult>`
prop and its `const result = await storeInPantry(rows)` with 21's and 23's toasts over `result`)
- `const lockKey = 'pantry-batch:' + (user?.uid ?? ''); const saveStatus = useGuardedWriteStatus(lockKey);`
  `isSaving` state (:59) goes; `const isSaving = saveStatus === 'saving'; const isWaiting = saveStatus === 'waiting-network';`
- `mountedRef` as above; `openingRef = useRef(0)`, incremented in 21's effect in the branch that sets
  `builtRef.current = true` (once per opening).
- `handleOpenChange` (:79-82): `if (!isSaving) onOpenChange(next);` (waiting → closable).
- `handleSave` (:84-103):
  ```ts
  if (!user || savableCount === 0 || saveStatus !== 'idle') return;
  const opening = openingRef.current;
  // storeInPantry owns the optimistic ad-hoc marks and their inversion; the toasts are the sheet's.
  const succeed = (result: StoreInPantryResult) => {
    /* 21's and 23's toasts over `result` (describePantryBatchResult, describeSkippedPantryRows,
       the alreadyStored toast), moved verbatim from after `await storeInPantry(rows)` */
    if (mountedRef.current && openingRef.current === opening) onOpenChange(false);
  };
  const fail = (err: unknown) => {
    console.error('Error storing checked items in the pantry:', err);
    /* 21's error toast, moved verbatim from the catch */
  };
  try {
    const outcome = await runGuardedWrite(lockKey, () => storeInPantry(rows), {
      onLateSettle: late => (late.ok ? succeed(late.value) : fail(late.error)),
    });
    if (outcome.status === 'done') succeed(outcome.value);
  } catch (err) {
    fail(err); // the sheet stays open with the user's edits
  }
  ```
  `rows` are the draft rows of the gesture (23's contract: the save door takes rows, never prebuilt
  stock ops; `storeInPantry` passes `formatLocalDate(new Date())` as `today` to `storeCheckedInPantry`). 23's `storeInPantry` rejects after
  reverting its optimistic marks, so `fail` is reached for every failed write and the sheet stays
  open. A late success closes the sheet only if the same opening is still on screen; its toasts run
  in any case (react-hot-toast is global), and so does a late failure's. The comment at :96-97
  becomes: «A failed transaction wrote nothing; the lock keeps a retry out while the first one is
  still in flight.»
- Footer: «Annulla» `disabled={isSaving}`, label «Chiudi» when `isWaiting`; save `disabled={saveStatus
  !== 'idle' || savableCount === 0 || hasNamelessCreation}`, label «Salvataggio…» / «In attesa della
  rete…» / ``Salva in dispensa (${savableCount})``; when `isWaiting` a `role="status"` line: «Nessuna
  risposta dal server. Puoi chiudere: se torna la rete il salvataggio si completa, altrimenti te lo
  dico.»

**`src/components/pantry/PantryItemQuickSheet.tsx`** (21 hands «Consumato» here: `changeStock`
mutation, button `disabled={changeStock.isPending || item.qty <= 0}`) — the «Consumato» handler and
the chips call `runGuardedWrite('pantry-stock:' + item.id, () => changeStock.mutateAsync(change))`:
`'locked'` → nothing; `'waiting-network'` → `toast('Nessuna risposta dal server: la scorta si aggiorna
appena torna la rete.')` and `onClose()`; `'done'` → today's close; an early rejection → today's error
path. `onLateSettle`: ok → nothing (the hook's `onSuccess: invalidate` refreshes the list); error →
`toast.error(`La scorta di ${item.name} non è stata aggiornata. Riprova.`)` (the sheet is already
closed). The «Consumato» button and the chips are `disabled` also while
`useGuardedWriteStatus('pantry-stock:' + item.id) !== 'idle'`, so a sheet reopened on the same item
while the first change waits shows them disabled instead of answering a tap with a silent 'locked'.
Reason: `isPending` reaches the DOM only after a re-render, so two taps in one task subtract twice;
the key closes that, and the stopwatch frees the sheet.

### 4.4 Pages

**`src/app/(dashboard)/ricette/[id]/cooking/page.tsx`** (shape left by 21, 22, 24, 25, 27: 25's
`resumeSession`, `enterSetupMode`, `discardSession`, `openFoundSession`, `settleExistingSession`,
`trackSessionWrite`, `handleRestart`; 21's `handleFinishCooking`, `finalizeCooking`,
`leaveAlreadyFinished`, `finishCookingErrorMessage`; 22's `targetOptions`, `selectedTargetKey`,
`targetsReady`; 27's `sessionStatus: QueryView`)
- New: `mountedRef` (as above); `const startKey = 'start-cooking:' + recipeId; const startStatus =
  useGuardedWriteStatus(startKey);` `const finishKey = 'finish:' + (cookingSession?.id ?? ''); const
  finishStatus = useGuardedWriteStatus(finishKey);` `const restartKey = 'restart-cooking:' + recipeId;
  const restartStatus = useGuardedWriteStatus(restartKey);` (per recipe, § 3 item 15).
  Removed: `startLockRef`, `isStarting` and `isRestarting` state (25). Renamed: 21's `isFinishing`
  state (:72) becomes `isPreparingFinish`, set only by `handleFinishCooking` around its two reads.
- `handleStartCooking` — 25's body moves inside the guarded write; only the frame changes:
  ```ts
  const handleStartCooking = async () => {
    if (!user || !recipe) return;
    const uid = user.uid;
    setSessionError(null);
    const chosen = targetOptions.find((option) => option.key === selectedTargetKey);
    const targets = chosen ? [chosen.target] : [];
    // Resolves to the outcome; the new session reaches the screen only through `apply`, so a
    // late outcome on an unmounted page changes nothing.
    const start = async (): Promise<{ kind: 'opened' } | { kind: 'created'; session: CookingSession }> => {
      // Another tab or device may have started this recipe meanwhile: never create a second one.
      if ((await settleExistingSession(null)) === 'opened') return { kind: 'opened' };
      const sessionId = await createCookingSession(recipeId, uid, servings, targets);
      const now = Timestamp.now();
      return { kind: 'created', session: { id: sessionId, recipeId, userId: uid, servings,
        checkedIngredients: [], checkedSteps: [], startedAt: now, lastUpdatedAt: now,
        targets: targets.length > 0 ? targets : null } };
    };
    const apply = (outcome: Awaited<ReturnType<typeof start>>) => {
      if (outcome.kind === 'created') resumeSession(outcome.session);
      queryClient.invalidateQueries({ queryKey: cookingSessionsQueryKey(uid) });
    };
    try {
      const result = await runGuardedWrite(startKey, start, {
        onLateSettle: late => {
          if (!mountedRef.current) return;
          if (late.ok) apply(late.value);
          else setSessionError(startErrorMessage(late.error));
        },
      });
      if (result.status === 'done') apply(result.value);
    } catch (err) {
      console.error('Error starting cooking session:', err);
      setSessionError(startErrorMessage(err));
    }
  };
  ```
  25's `settleExistingSession(null)` (up to three re-reads, a duplicate resolved by `pickResumeSession`
  inside `getCookingSession`) and its `openFoundSession` touch the screen themselves (25's design:
  resume or ask); called inside `start` they may run after an unmount only if the READ answered
  late, and then only set state of an unmounted component (a no-op in React 18). `startErrorMessage(err: unknown): string` (new, page-local):
  `isOfflineError(err)` → «Serve la connessione per avviare la cottura. Riprova quando torna il
  segnale.», else 25's «Errore durante l'avvio della modalità cottura.».
- Start button (:475-482): `disabled={startStatus !== 'idle' || restartStatus !== 'idle' ||
  sessionStatus !== 'ready' || !targetsReady}`; label «Avvio…» while `saving`, «In attesa della rete…»
  while either key waits; under it, when waiting: `<p role="status" className="mt-3 text-center text-sm
  text-muted-foreground">Nessuna risposta dal server. Non serve toccare di nuovo: appena risponde, la
  cottura parte o ti dico che cosa non va.</p>`. A remounted page reads the same keys' status, so the
  button stays locked.
- `handleRestart` (25) — 25's two branches move unchanged into `restart`; only the frame changes:
  ```ts
  const handleRestart = async () => {
    if (!user || !recipe || !pendingResume) return;
    const uid = user.uid;
    const session = pendingResume;
    const restart = async () => {
      if (restartRecordsCooking(session)) {
        // Legacy: «Termina cottura» was confirmed and the stock scaled; only the history was missing.
        await finalizeCookingTx({
          userId: uid, sessionId: session.id, recipe, servings: session.servings ?? null,
          changes: [], aliases: [], targets: session.targets ?? [],
        });
        cookingTimers.clearSession(session.id);
        queryClient.invalidateQueries({ queryKey: cookingSessionsQueryKey(uid) });
        queryClient.invalidateQueries({ queryKey: cookingHistoryQueryKey(uid) });
      } else {
        await discardSession(session.id);
      }
    };
    const failed = (err: unknown) => {
      console.error('Error restarting cooking session:', err);
      toast.error('Non riesco a ricominciare: controlla la connessione e riprova.');
    };
    try {
      const result = await runGuardedWrite(restartKey, restart, {
        onLateSettle: late => { if (!late.ok) failed(late.error); },
      });
      if (result.status === 'locked') return;
      // Done, or waiting: the write lands with the network. Never resume what is being closed.
      setPendingResume(null);
      enterSetupMode();
    } catch (err) {
      failed(err); // dialog stays open
    }
  };
  ```
  The dialog's `isConfirming={restartStatus === 'saving'}` (25's `isRestarting` state goes). A late
  failure leaves the session in place: the next «Avvia» re-reads it through `settleExistingSession(null)`
  and asks again (D20), so nothing is lost or duplicated.
- `handleFinishCooking` (21's body, 27's `pantryReady` branch): `setIsFinishing` becomes
  `setIsPreparingFinish` (true at the top, false in the `finally`); after each of its two awaits
  (`isCookingSessionOpen`, the pantry `fetchQuery`) it returns at once when `!mountedRef.current`, so
  a read that answers after the user left neither calls `leaveAlreadyFinished()` (navigation) nor
  starts the end of cooking. It returns early also when `finishStatus !== 'idle'`.
- `finalizeCooking` (21's body) — the `finalizeCookingTx` call runs inside
  `runGuardedWrite('finish:' + sessionId, () => finalizeCookingTx({ /* 21's args */ }), { onLateSettle })`;
  the code after the call becomes `conclude(result)`, the catch body becomes `fail(err)`:
  ```ts
  const conclude = (outcome: FinalizeCookingResult) => {
    /* 21's three invalidations (pantry, cookingSessionsQueryKey, cookingHistoryQueryKey) */
    if (!mountedRef.current) {                      // never navigate from a page the user left
      toast.success(`Cottura di «${title}» conclusa.`);
      return;
    }
    if (outcome === 'already-finished') { leaveAlreadyFinished(); return; }
    setIsDeductionDialogOpen(false);
    toast.success('Piatto completato. Bel lavoro in cucina!');
    router.push('/cotture-in-corso');
  };
  const fail = (err: unknown) => {
    console.error('Error finishing cooking session:', err);
    if (!mountedRef.current) {
      toast.error(`La cottura di «${title}» non è stata chiusa: riaprila da In cucina.`);
      return;
    }
    setIsDeductionDialogOpen(false);
    setSessionError(finishCookingErrorMessage(err));   // 21: 'unavailable' → «Serve la connessione…»
  };
  // result.status === 'done' → conclude(result.value); onLateSettle: late.ok ? conclude(late.value) : fail(late.error)
  ```
  (`uid`, `sessionId`, `title` are captured before the call.) `finalizeCooking`'s own
  `setIsFinishing(true)` and its `finally` go: the key's status replaces them. The transaction is
  21's (with 22's `targets`), untouched.
- Footer (:612-619): `disabled={!isComplete || isPreparingFinish || finishStatus !== 'idle'}`, label
  `finishStatus === 'waiting-network' ? 'In attesa della rete…' : 'Termina cottura'`; when waiting and
  the dialog is closed, the same `role="status"` note as the dialog's under the button.
- Dialog (:623-630): `isSubmitting={finishStatus !== 'idle'}` `isWaitingNetwork={finishStatus === 'waiting-network'}`.
- Kept inside the new frames, unchanged: 24's `cookingTimers.pruneRecipe(recipeId, session.id)`, which
  25 moved into `resumeSession` (run by `apply` for `'created'`); 22's targets in `start`; 24's `cookingTimers.clearSession(sessionId)` and 22's `['shoppingList', uid]`
  / `adHocShoppingQueryKey(uid)` invalidations at the top of `conclude` (they run mounted or not); 22's
  `!targetsReady` in the start button's `disabled` (written above).
- Imports: `runGuardedWrite`, `useGuardedWriteStatus` from `@/lib/utils/guarded-write`;
  `isOfflineError` from `@/lib/firebase/server-read` (27).

**`src/app/(dashboard)/layout.tsx`** — `import { NetworkIndicator } from '@/components/layout/network-indicator';`
and `<NetworkIndicator />` right after `<Footer … />` (:141), inside `ProtectedRoute`: shown only to a
signed-in user, on every dashboard page.

**`src/app/(dashboard)/cotture-in-corso/page.tsx`** — `handleConfirmDeleteSession` (:72-86, with 24's
`clearSession` and 25's `cookingSessionsQueryKey`): `const id = pendingDeleteId;` at the top; every use
below reads `id`; `setPendingDeleteId(null)` (:81) becomes `setPendingDeleteId(current => (current ===
id ? null : current))`. Reason: the `ConfirmDialog` can now be closed while the delete waits; without
the capture a late delete would close the dialog of another session opened meanwhile (§ 3 item 18).

**`src/app/(dashboard)/ricette/[id]/page.tsx`** — `handleConfirmDelete` (:39-50): `router.push('/ricette')`
(:45) runs only when a `mountedRef` says the page is still mounted. Reason: the `ConfirmDialog` can
now be closed while the delete waits, so the user can leave before it lands (same class as § 1.2).

### 4.5 Hooks

**`src/lib/hooks/useMealPlanner.ts`** — 08's `runWeekCreation(content, replacePlanId)`:
- the per-instance `creatingRef` goes; the body after `setError(null); setIsGenerating(true)` runs as
  `runGuardedWrite('create-plan:' + content.weekStartDate, () => createOrReplace(), { onLateSettle })`
  where `createOrReplace` is today's read + `decideWeekCreation` + create/replace + `applyPlan` +
  `setStep('calendar')` + `invalidateShoppingList()` (unchanged, now inside).
- New in `useMealPlanner`: `const mountedRef = useRef(true)` with the mount/unmount effect (as § 4.3);
  `useGuardedWriteStatus` is not needed in the hook (the planner page reads `isGenerating`).
- The key's status is read first, before `setError(null); setIsGenerating(true)`:
  `getGuardedWriteStatus(key) === 'saving'` → `return false` in silence, state untouched (a double tap
  online: the first creation is about to land; the planner page toasts any `error`,
  `pianificatore/page.tsx:168-171`, so an error here would be a false message);
  `=== 'waiting-network'` → `setError(PLAN_WAITING_MESSAGE)` and `return false`. After the call,
  `'waiting-network'` → `setIsGenerating(false); setError(PLAN_WAITING_MESSAGE); return false`, and
  `'locked'` (unreachable after an `'idle'` read in the same synchronous step; handled for the type)
  → `setIsGenerating(false); return false`. `const PLAN_WAITING_MESSAGE = 'Il piano non risulta ancora salvato: aspetto la rete.
  Non serve ripetere.'`.
- `onLateSettle`: `invalidateShoppingList()` always; nothing else when unmounted. Mounted: ok →
  `setError(null); void loadPlanForWeek(content.weekStartDate)` (`useMealPlanner.ts:175`); error
  `PlannerError('week-taken')` (the week's read answered late and found a plan) → `setError(WEEK_TAKEN_MESSAGE)`
  and `void loadPlanForWeek(content.weekStartDate)` (the replace confirmation is not reopened: the user
  is no longer in that gesture); any other error → the same message mapping 08's catch uses.
- A `PlannerError('week-taken')` thrown inside before the stopwatch is rethrown by `runGuardedWrite`
  and handled by 08's catch as today (it rethrows it to open the replace confirmation). Reason for replacing `creatingRef`: a ref dies with the hook instance; leaving and
  re-entering the planner while the first create waits let a second create through.

**`src/lib/hooks/useShoppingList.ts`** — 06's `commitAdHocOp` (06 § 4.5, as 23 leaves it; 23's
`storeInPantry` shares the chain and is guarded by its sheet, § 4.3). The guard, `undo`, the
`pendingAdHocWritesRef` count and the optimistic `setQueryData` are 06's; 06's per-instance
`adHocWriteChainRef` becomes the module-level `adHocWriteChains` (same promise chain, one per uid, so
it outlives a remount; 23's `storeInPantry` queues on `adHocWriteChains` the same way); the success
and failure bodies move into two local functions, reached from the early result and from
`onLateSettle` (`AD_HOC_WAITING_MESSAGE`, `adHocOpSeq`, `adHocStallNotified` and `adHocWriteChains`
at module level, `commitAdHocOp` inside the hook as in 06):
```ts
const AD_HOC_WAITING_MESSAGE =
  'Nessuna risposta dal server: la lista si salva appena torna la rete. Puoi continuare a spuntare.';
// Module level, above the hook: a list page left and opened again while a write is stuck must
// queue behind it (absolute values per item: out of order, the older value would win on the
// server), must not reuse a key still in flight, and must not toast the same stall again.
const adHocWriteChains = new Map<string, Promise<void>>();
let adHocOpSeq = 0;
let adHocStallNotified = false;

function commitAdHocOp(op: AdHocShoppingOp): void {
  if (!user) return;
  const uid = user.uid;
  const key = ['adHocShopping', uid] as const;
  const before = queryClient.getQueryData<AdHocShoppingRecipe[]>(key);
  if (before === undefined || applyAdHocShoppingOp(before, op) === before) return;
  const undo = invertAdHocShoppingOp(before, op);
  pendingAdHocWritesRef.current += 1;
  const run = (adHocWriteChains.get(uid) ?? Promise.resolve()).then(() =>
    mutateAdHocShoppingList(uid, list => applyAdHocShoppingOp(list, op)));
  adHocWriteChains.set(uid, run.then(() => undefined, () => undefined));
  // One key per tap: a tap is never refused. The key carries only the stopwatch and the
  // late outcome; the chain above keeps the transactions in tap order.
  const opKey = `adhoc-op:${uid}:${++adHocOpSeq}`;
  const settleAdHoc = async (written: AdHocShoppingRecipe[]) => {
    if (pendingAdHocWritesRef.current === 1) {
      // Drain: a read started before the commit must not land after the adoption.
      await queryClient.cancelQueries({ queryKey: key, exact: true });
    }
    pendingAdHocWritesRef.current -= 1;
    if (pendingAdHocWritesRef.current === 0) {
      queryClient.setQueryData(key, written);
      adHocStallNotified = false; // drained: a later stall says so again
    }
  };
  const failAdHoc = (_error: unknown) => {
    pendingAdHocWritesRef.current -= 1;
    if (pendingAdHocWritesRef.current === 0) adHocStallNotified = false;
    queryClient.setQueryData<AdHocShoppingRecipe[]>(key, old => (old ? undo(old) : old));
    toast.error(SAVE_ERROR_MESSAGE);
    void queryClient.invalidateQueries({ queryKey: key, exact: true });
  };
  void (async () => {
    await queryClient.cancelQueries({ queryKey: key, exact: true });
    queryClient.setQueryData<AdHocShoppingRecipe[]>(key, old => (old ? applyAdHocShoppingOp(old, op) : old));
    try {
      const result = await runGuardedWrite(opKey, () => run, {
        onLateSettle: late => (late.ok ? void settleAdHoc(late.value) : failAdHoc(late.error)),
      });
      if (result.status === 'done') await settleAdHoc(result.value);
      // Once per stall: the same id alone would re-show a toast already gone at every stuck tap.
      else if (result.status === 'waiting-network' && !adHocStallNotified) {
        adHocStallNotified = true;
        toast(AD_HOC_WAITING_MESSAGE, { id: 'adhoc-waiting' });
      }
    } catch (error) {
      failAdHoc(error);
    }
  })();
}
```
- `'locked'` cannot happen (the key is new at every call); it falls through with nothing done.
- `failAdHoc` takes the error although 06's body does not read it: 29 branches on it
  (`isOfflineError`). 29's edits to the ad-hoc success and failure paths land in `settleAdHoc` and in `failAdHoc` (29 § 4.5, written on this shape), reached from both the early result and `onLateSettle`.
- Imports: `runGuardedWrite` from `@/lib/utils/guarded-write`. `commitPlanOp` is unchanged: plan
  fields are queued `updateDoc`s (06 § 3 item 2), which wait instead of failing and are counted by
  `trackWrite` in the doors.
- The hook's doc block (06's PERSISTENCE rule) gains: «An ad-hoc write that has not answered in
  WRITE_PENDING_TIMEOUT_MS says so once per stall; later taps, from a remounted list too, queue
  behind it, in order (the chain is module state per uid)».

### 4.6 Lib doors (tracking)

Each SDK write call becomes the direct argument of `trackWrite(<call>, '<label>')`; signatures unchanged.
The scan of test 11 is authoritative: every write call it finds in the six files at implementation
time is wrapped. The list below is what 06-27 leave in them.
- `src/lib/firebase/cooking-sessions.ts` — `createCookingSession` (`addDoc`, :97), `updateCookingSession`
  (`updateDoc`, :127), `deleteCookingSession` (`deleteDoc`, :146), 25's `setCookingSessionItemChecked`
  (`updateDoc`): label `'cottura'`.
- `src/lib/firebase/cooking-finalize.ts` (21, 22) — the `runTransaction(...)` inside
  `runFinalizeTransaction`, called by `finalizeCookingTx`'s retry loop: `'cottura'`. History is written
  only there after 21 (21 deletes `createCookingHistoryEntry`; `cooking-history.ts` keeps the pure
  `cookingHistoryEntryData` and no write call), so «history» is tracked through this door.
- `src/lib/firebase/pantry.ts` — `applyStockChanges`' own `runTransaction` calls (21; the `tx` branch is
  inside a tracked transaction already), `createPantryItem` (`addDoc`), `updatePantryItem`,
  `addPantryItemAlias` (`updateDoc`), `deletePantryItem` (`deleteDoc`): `'dispensa'`.
- `src/lib/firebase/meal-plans.ts` — `createMealPlan` (`addDoc`, :45), `deleteMealPlan` (`deleteDoc`, :208),
  09's `mutateMealPlan`, 08's `replaceMealPlanContent`, 22's `markMealPlanSlotsCooked` (`updateDoc`):
  `'piano'`; 06's `setMealPlanShoppingChecked`, `setMealPlanPantryIncluded`, `addMealPlanCustomItem`,
  `removeMealPlanCustomItem`, `mergeMealPlanShoppingState`, 23's `setMealPlanShoppingStored`
  (`updateDoc`): `'lista della spesa'`.
- `src/lib/firebase/shopping-adhoc.ts` — the `runTransaction` of 06's `mutateAdHocShoppingList`:
  `'lista della spesa'`. 06's `addRecipeToAdHocShoppingList` writes through `mutateAdHocShoppingList`
  and is not wrapped again (one count per write).
- `src/lib/firebase/shopping-to-pantry.ts` (23) — the `runTransaction` of `storeCheckedInPantry`:
  `'dispensa'`.
- Not tracked (outside this spec's set: pantry, plan, session, history, list): recipes, categories,
  `users/{uid}` profile and family, department overrides. Heir in § 10 (spec 30 adds `user-profile.ts`
  to the tracked doors and to the scan's list).

### 4.7 Indirect readers (same data or same component elsewhere)
- `ConfirmDialog` callers — `cotture-in-corso/page.tsx:130-137` (session delete, handler changed in
  § 4.4), `pianificatore/page.tsx:683-691` (plan delete; 08's replace dialog), `ricette/[id]/page.tsx:79-87`
  (recipe delete, guarded above), `PlanStructureCard.tsx:244-272` (09 transactions: offline they fail
  before 12 s), `PantryItemQuickSheet.tsx:206-212`, `AdHocRecipeGroup.tsx:90`: no code change, they
  inherit the unlock; the guided tour looks at one.
- `useMutation` callers, read again for `networkMode: 'always'`: `usePantry.ts` and
  `useAddToAdHocShoppingList.ts` (Firestore writes: an offline mutation now runs at once and waits
  inside the SDK, tracked, instead of pausing; `isPending` is true in both cases, so no disabled state
  changes); `useFamilyProfile.ts`, `useDepartmentOverrides.ts` (same, untracked doors);
  `useEstimateNutrition.ts:31` and `useReorganizeRecipe.ts:43` (they start with an AI `fetch`: offline
  the request now rejects at once and their existing `onError` toasts run, instead of a silent pause
  that resumed on reconnect); `useReorganizeRecipe.ts:66` (`updateRecipe`, untracked door: waits in
  the SDK, `isPending` as before).
- `PantryItemQuickSheet` (dispensa) changes in § 4.3; `dispensa/page.tsx:257` mounts `PantryAddSheet` (props unchanged); `ShoppingListContent.tsx:318`
  mounts `AddCheckedToPantrySheet` (props unchanged).
- `/cotture-in-corso` lists sessions: with AC1-AC2 it no longer shows twin sessions for one start.
- `useShoppingList`'s `commitPlanOp` (06) and `useMealPlanner`'s queue (09) are untouched: the
  tracking sits below them, in the doors. `commitAdHocOp` changes in § 4.5; its callers
  (`toggleAdHocItem`, `clearChecked`, `togglePantryIncluded`, `removeAdHocRecipe`, `removeAdHocItem`)
  do not change. `ShoppingListContent` and `AdHocRecipeGroup` read the same `adHocRecipes`: nothing
  to change there.
- Spec 29 builds on this: its device check log reads the same doors (`trackWrite` inside them).
  29's edits to the ad-hoc success and failure paths land in `settleAdHoc` and in `failAdHoc` (29 § 4.5, written on this shape), reached from both the early result and `onLateSettle`. 29's mention of 06's `adHocWriteChainRef` reads as `adHocWriteChains`: same chain,
  module level.

---

## 5. Constraints and traps

- **Setup Screen Pattern** (AGENTS.md:232-236, «don't create sessions in `useEffect`») — here this means
  the start stays a click handler; the re-read before creating is inside it, never in an effect.
- **History id = session id** (AGENTS.md:117, CLAUDE.md Pantry matching) — here this means no
  deterministic session id; duplicates are closed by the lock plus the strict re-read.
- **End-of-cooking write order / one transaction** (CLAUDE.md «Keep the finalizeCooking write order»,
  rewritten by 21) — here this means `runGuardedWrite` wraps `finalizeCookingTx` whole; nothing is
  reordered or split.
- **No `onSnapshot`** (CLAUDE.md React Query) — here this means the pending count is a promise
  counter, never a listener; `waitForPendingWrites` is not used (it would need the same promises and
  adds nothing).
- **Every auth-bound query uses `enabled: !!user`** (CLAUDE.md React Query) and **mutations
  `networkMode: 'always'`**, set by this spec in `providers.tsx` (handed over by 27) — here this means
  a write offline reaches the SDK at once, where `trackWrite` counts it and the stopwatch frees the
  UI; a mutation paused by React Query would be invisible to both and lost on close.
- **Destructive confirmations use `ConfirmDialog`** (CLAUDE.md Confirmations; AGENTS.md:85, :316) —
  here this means the shared component changes behaviour for all callers: documented in AGENTS.md.
- **Touch-primary, no hover-only controls** (CLAUDE.md) — here this means the waiting state is text on
  the button and a visible note, never a tooltip.
- **Semantic tokens only** (CLAUDE.md Theming; AGENTS.md:310) — here this means the pill is
  `bg-card border-border text-foreground`, no literal colour; dark mode follows.
- **Fixed layers on mobile** (AGENTS.md:19 «Semi-transparent fixed nav»: opaque backgrounds) — here this means the pill is `bg-card`, opaque.
- **`StatusBanner` / toasts for feedback** (AGENTS.md:68) — here this means sheet notes are one
  `role="status"` line inside the sheet, outcomes are toasts; no new banner style.
- **Never persist `undefined`** (CLAUDE.md Firebase) — here this means the local `CookingSession` built
  at start is never written; the write is 22's `createCookingSession` with `servings || null`.
- **Series labels never enter code** — here this means comments explain the mechanism («a write
  without network waits»), never «D45», a defect id or a spec number.
- **Ad-hoc writes one at a time, absolute values per item** (06 § 3 items 3-5) — here this means the
  stopwatch never releases the chain early and never reorders it; the chain is module state per uid,
  never per hook instance (a remounted list would start ahead of a stuck write); a per-tap key, never a
  shared one (a shared key would answer the second tap `'locked'` and leave its optimistic change
  unsettled).
- **Playwright false positives on async writes** (AGENTS.md:112) — here this means every E2E asserts
  on Firestore with `expect.poll` after releasing the held traffic, never on the pill alone.

---

## 6. Tests

Jest (pure and hooks, `jsdom`, fake timers where a stopwatch is involved):

`src/lib/utils/guarded-write.test.ts` (new)
1. «returns locked for a second write with the same key and runs the first once» — mutation: drop the
   `inFlight.has(key)` check → second write runs → red.
2. «runs writes with different keys independently» — mutation: a single global lock → red.
3. «returns waiting-network at the stopwatch and keeps the key locked until the write settles» —
   `advanceTimersByTimeAsync(12000)`; third call `locked`; resolve → `idle`; next call `done` —
   mutation: `setStatus(key, 'idle')` at the timeout → third call runs → red.
4. «hands the late outcome to onLateSettle» (ok and rejected) — mutation: drop the `settled.then(late
   => …)` line → callback never called → red.
5. «rethrows an early rejection and reopens the key» — mutation: return `waiting-network` on error →
   red.
6. «reports saving, waiting-network, idle to subscribers» — mutation: skip the `waiting-network`
   status → sequence differs → red.

`src/lib/firebase/pending-writes.test.ts` (new)
7. «counts a write until it settles, rejected included» — mutation: release only on fulfil → count
   stays 1 after a rejection → red.
8. «keeps the oldest start and the distinct labels» — mutation: `oldestMs` from the newest entry → red.

`src/lib/utils/network-indicator.test.ts` (new)
9. «hides a pending write for 3 s online and shows it at 3 s» (2999 → hidden, 3000 → pending) —
   mutation: `>` instead of `>=`, or threshold 0 → red.
10. «shows offline, and offline-pending at once with any pending write» — mutation: apply the 3 s
    threshold offline → red.

`src/lib/firebase/write-doors.test.ts` (new) — reads the six door files with `fs` and runs the scan
below, a local function of the test file (the one run in the planning session, § 4.2); the test
expects an empty list per file and prints `file:line call` for each hit:
```ts
/**
 * Every SDK write call in a tracked door file must be the direct argument of
 * trackWrite(...): `trackWrite(updateDoc(`. Transaction-internal writes
 * (tx.set / tx.update / tx.delete) are not SDK calls of their own and are not matched.
 */
const WRITE_CALL = /\b(addDoc|setDoc|updateDoc|deleteDoc|runTransaction)\(|\.commit\(\)/g;

function findUntrackedWrites(source: string): Array<{ line: number; call: string }> {
  const found: Array<{ line: number; call: string }> = [];
  for (const match of source.matchAll(WRITE_CALL)) {
    const start = match.index ?? 0;
    const before = source.slice(Math.max(0, start - 'trackWrite('.length), start);
    const isCommit = match[0] === '.commit()';
    // `.commit()` hangs off its batch: look for trackWrite( before the batch expression on the same line.
    const tracked = isCommit
      ? /trackWrite\([\w.]*$/.test(source.slice(source.lastIndexOf('\n', start) + 1, start))
      : before === 'trackWrite(';
    if (!tracked) {
      found.push({ line: source.slice(0, start).split('\n').length, call: match[0] });
    }
  }
  return found;
}
```
11. «every SDK write in the tracked doors goes through trackWrite» — mutation: remove one `trackWrite`
    (e.g. `updateCookingSession`) → red with file:line. Today's five existing files: 14 hits → red
    (§ 4.2); `shopping-to-pantry.ts` arrives with 23.

`src/components/layout/network-indicator.test.tsx` (new). The pending-write map and `onlineManager` are
module singletons that outlive a test: every test tracks a deferred promise (`let resolve; new
Promise(r => (resolve = r))`, never a promise that cannot settle), and `afterEach` resolves it, flushes
with `await act(async () => {})` and runs `act(() => onlineManager.setOnline(true))`; test 13 asserts
`getPendingWrites().count === 0` before dispatching the event.
12. «shows Salvataggio in attesa… after 3 s of a pending write» — `trackWrite(deferred, 'cottura')`,
    fake timers — mutation: drop the threshold timer effect → never shown → red.
13. «shows Senza rete on the offline event» — `window.dispatchEvent(new Event('offline'))` — mutation:
    hardcode `online = true` → red.
14. «cancels beforeunload only while a write is pending» — dispatch a cancelable `beforeunload` →
    `defaultPrevented` true; resolve the write → false — mutation: attach the listener always, or
    never → red.

`src/components/ui/confirm-dialog.test.tsx` (new)
15. «stays locked while the action runs, then lets the user close it after the stopwatch» — before
    12 s «Annulla» disabled and Esc ignored; after, «Chiudi» enabled, click → `onOpenChange(false)`,
    note visible, confirm still disabled — mutation: drop `useStalledFlag` → red; unlock at once →
    the before-12-s half goes red.

`src/components/pantry/PantryDeductionDialog.test.tsx` (new)
16. «ignores Esc while submitting and allows it once waiting for the network» — mutation: ignore
    `isWaitingNetwork` in the guard → red.

`src/components/pantry/PantryAddSheet.test.tsx` (10's file; two tests added; `usePantry` mocked with a
deferred `addItem.mutateAsync`)
17. «keeps the sheet open while saving and lets it close once the save waits» — mutation: pass
    `onOpenChange` straight to `Sheet` (10's shape) → closes while saving → red.
18. «refuses a second add of the same product while the first waits» — reopen, same name with other
    case/spacing, submit → toast «… è già in salvataggio…», `mutateAsync` called once — mutation: key
    on the raw name, or no lock → called twice → red.

`src/components/shopping-list/AddCheckedToPantrySheet.test.tsx` (21's file; two tests added; `usePantry`,
`useAuth`, `useDepartmentOverrides` mocked as 21 does; 23's `storeInPantry` prop supplied as a deferred
`jest.fn`)
19. «unlocks the sheet after the stopwatch» — «Chiudi» enabled after 12 s; `storeInPantry` called
    with the sheet's draft rows (an array of `PantryDraftRow`, 23's contract) — mutation: drop the
    timeout path (always `saving`) → red.
20. «does not start a second batch from a reopened sheet while the first waits» — close, reopen, save
    disabled with «In attesa della rete…», `storeInPantry` called once — mutation: status from a
    local `useState` instead of the key → second call → red.

`src/lib/hooks/useMealPlanner.test.tsx` (08's file; one test added; `createMealPlan` deferred)
21. «keeps the week locked after the stopwatch, across a remount» — first hook: create, 12 s →
    `error === PLAN_WAITING_MESSAGE`, `isGenerating` false; unmount; second hook: create same week →
    `createMealPlan` still called once; resolve — mutation: put back the per-instance `creatingRef`
    → called twice → red. 08's test 20 keeps its assertions and gains «`error` stays null after the
    double tap» (mutation: map `'locked'` to `PLAN_WAITING_MESSAGE` whatever the status → red); its
    mutation line becomes «bypass `runGuardedWrite`».

`src/components/pantry/PantryItemQuickSheet.test.tsx` (10/21's file; one test added)
22. «subtracts once on a double tap» — `act(() => { button.click(); button.click(); })` →
    `changeStock.mutateAsync` called once — mutation: call `changeStock.mutateAsync` directly (21's
    shape) → twice → red.

`src/components/providers.test.tsx` (new; `@/lib/context/auth-context` mocked to render its children,
`next-themes`' `ThemeProvider` mocked the same way)
22b. «sends every mutation to the SDK even when the browser says offline» — a probe child reads
    `useQueryClient().getDefaultOptions().mutations?.networkMode` → `'always'` — mutation: remove the
    `mutations` block → `undefined` → red.

`src/app/(dashboard)/cotture-in-corso/page.test.tsx` (25's file; one test added; `deleteCookingSession`
deferred)
22c. «closes only the dialog of the session it deleted» — trash on A, confirm, wait 12 s, «Chiudi»;
    trash on B (dialog open); resolve A's delete → B's dialog still open — mutation: put back
    `setPendingDeleteId(null)` → B's dialog closes → red.

`src/lib/hooks/useShoppingList.test.tsx` (06's file; one test added; fake timers, `mutateAdHocShoppingList`
mocked with one deferred per call, `react-hot-toast` mocked as 06 does)
22d. «caps a stuck ad-hoc write at the stopwatch without refusing the next tap» — ad-hoc group G1 with
    items 1 and 2; `toggleAdHocItem(G1, 1)`; `advanceTimersByTimeAsync(12000)` → `toast` called with
    `AD_HOC_WAITING_MESSAGE` and `{ id: 'adhoc-waiting' }`, item 1 still checked; `toggleAdHocItem(G1, 2)`
    → item 2 checked at once, `mutateAdHocShoppingList` still called once; `advanceTimersByTimeAsync(12000)`
    (the second tap's own stopwatch) → `toast` still called exactly once; resolve the first → called
    twice; resolve the second with the list holding both checks → `adHocRecipes` is that list, no
    `toast.error`. A second run rejects the first deferred after the stopwatch → item 1 unchecked,
    `toast.error(SAVE_ERROR_MESSAGE)`. A third run: `toggleAdHocItem(G1, 1)`, 12 s, unmount, a second
    `renderHook` (same user), its `toggleAdHocItem(G1, 2)` → `mutateAdHocShoppingList` still called
    once until the first deferred settles, then twice, in that order. Mutations (all five run in the
    planning session, § 4.2): `await run` without `runGuardedWrite` (06's shape) → no toast at 12 s → red;
    one shared key `'adhoc-op:' + uid` → the second tap is `'locked'`, its change is never settled,
    the final list is not adopted → red; the counter as a `useRef` in the hook → the second
    `renderHook` reuses key `…:1`, its tap is never settled → red; no `adHocStallNotified` flag →
    `toast` called twice → red; the chain back in a per-instance `useRef` (06's
    `adHocWriteChainRef`) → the remounted tap's `mutateAdHocShoppingList` is called at once → red.
    Every deferred is settled before each run ends (the key map, the chain map and the flag are
    module state). 06's «runs ad-hoc writes one at a time and adopts the server list» stays green
    unchanged (same chain, now module-level).

E2E — appended to 27's `e2e/offline.spec.ts` (tests 23-29; 27's throwaway user of the file), through
`e2e/support/backend.ts`, which gains (new) `holdFirestoreTraffic(page: Page, opts?: { match?: RegExp }):
Promise<{ release(): Promise<void> }>`: `page.route` on `http://${FIRESTORE_EMULATOR_HOST}/**` that parks
every request whose URL matches `opts.match` (all when absent) and lets the others through
(`route.continue()`); `release()` unroutes and runs `await Promise.allSettled(parked.map(r =>
r.continue()))`, because the SDK abandons and restarts its long-poll requests and `continue()` on an
abandoned one rejects (JSDoc says so). Two exported patterns, read from the SDK:
`FIRESTORE_WRITE_STREAM = /google\.firestore\.v1\.Firestore\/Write\//` (the channel of queued writes,
`index.esm2017.js:13924`) and `FIRESTORE_TRANSACTION_RPCS = /documents:(batchGet|commit)/` (the REST
RPCs of a transaction, :13722-13724, :17414, :17457). 27's `cutFirestore` (abort) stays for reads that
fail. Host from `demo-project.mjs` (no literal in a spec). Sessions are seeded
with 12's `seedCookingSession(user, recipeId, fields?)` (third parameter added by 25).

Tests (fixtures: recipe «Torta fenicottero» 2 servings, ingredients `farina 500 g` (id `i1`),
`zucchine 2` (id `i2`), steps `Mescolare.`, `Cuocere.`; pantry `zucchine 5 pz`). 25's «should create
one session on a double tap» keeps guarding AC1.
23. «should resume a session started on another device instead of creating one» — open setup, then
    `seedCookingSession(user, recipeId, { checkedSteps: ['step-1'] })` (fresh, so 25 resumes without
    asking), tap Avvia → «In cottura», step 1 checked, count = 1 — mutation: drop the re-read → 2
    sessions → red.
24. «should let the deduction dialog close while the end of cooking waits, and close it once» — all
    checked, «Termina cottura», dialog open, then hold, «Aggiorna e termina»; within 15 s the note is
    visible; Esc closes; footer disabled «In attesa della rete…»; release; URL `/cotture-in-corso`;
    `zucchine.qty` 3, sessions 0, history ids `[sessionId]` — mutation: never pass
    `isWaitingNetwork` → note never visible → red.
25. «should save a pantry entry once when it is added again while the first save waits» — hold, add
    «ornitorinco» 3 pz, 12 s, «Chiudi», reopen, add «Ornitorinco », toast; release; poll one doc —
    mutation: no lock → 2 docs → red.
26. «should show the pending save and warn before leaving while a check waits» — in cooking, hold, tick
    step 2; pill «Salvataggio in attesa…» visible within 5 s; cancelable `beforeunload` dispatched
    via `page.evaluate` → `true`; release; poll `checkedSteps` contains `step-2`; pill hidden —
    mutation: drop `trackWrite` in the session door → pill never shows → red.
27. «should go to setup when Ricomincia waits for the network» — session seeded 20 h ago (25 asks);
    dialog «Riprendere la cottura?»; hold; «Ricomincia»; within 15 s «Per quante persone cucini?»
    visible, the dialog gone, and «Avvia» disabled «In attesa della rete…»; release; poll the session
    doc absent; «Avvia» enabled — mutations: keep 25's `handleRestart` (no guarded write) → dialog stays
    locked, then the stall close resumes the session → «In cottura» → red; key the restart on the
    session id (`pendingResume?.id`) → «Avvia» enabled while the delete waits → red. Second case,
    25's legacy branch: a session seeded 20 h ago with `{ startedAt, pantryDeducted: true }`
    (`seedCookingSession`'s third parameter, 25); dialog «Riprendere la cottura?»; hold with
    `{ match: FIRESTORE_TRANSACTION_RPCS }` (the history write is `finalizeCookingTx`'s transaction);
    «Ricomincia»; within 15 s «Per quante persone cucini?» visible and «Avvia» disabled «In attesa
    della rete…»; release; poll history ids `[sessionId]` and the session doc absent — mutation:
    `restart` without `runGuardedWrite` on the legacy branch → dialog stays locked → red.
28. «should not navigate from a page the user left when the end of cooking lands» — no pantry match
    (recipe with only `farina`, no farina in stock: no dialog); all checked; hold with
    `{ match: FIRESTORE_TRANSACTION_RPCS }` (21's `isCookingSessionOpen` and the pantry `fetchQuery`
    read through the listen channel and pass, so the end of cooking starts); «Termina cottura»;
    click the «Dispensa» navigation link; release; poll history `[sessionId]`; URL still `/dispensa`
    after the poll — mutation: drop the `mountedRef` check in `conclude` → URL `/cotture-in-corso` → red.
29. «should keep Avvia locked after leaving and coming back while the start waits» — setup open; hold
    with `{ match: FIRESTORE_WRITE_STREAM }` (the strict re-read passes, the `addDoc` waits); «Avvia»;
    wait 12 s; click the «Dispensa» link, then back to the recipe and «Cucina» (SPA navigation, no
    reload); «Avvia» disabled with label «In attesa della rete…»; release; poll sessions count = 1 —
    mutation: a page-local `useState` in place of `useGuardedWriteStatus(startKey)` → the remounted
    «Avvia» is enabled → red.

---

## 7. Guided verification

Fixtures (throwaway script in `e2e/scratch/`, users from `createTestUser`, decoy words): recipe
«Crostata fenicottero» (2 servings, `farina 300 g`, `zucchine 2`, 2 steps), pantry `zucchine 4 pz`,
pantry `farina 1 kg`, a plan with Monday lunch = the recipe, two checked list items, an ad-hoc group
«Crostata fenicottero» with two unchecked items (06's `seedAdHocGroups`). A scratch script
`e2e/scratch/tieni-rete.mjs` calls `openTourWindows` with 27's `afterOpen`, which installs
`holdFirestoreTraffic` on the window's page and releases it when the file `e2e/scratch/rilascia`
appears (the agent creates it); the owner never types a credential nor is told where to click beyond
the item.

- **A — Invarianza.** Online: start a cooking, tick, finish with deduction; add a pantry entry; save
  «Aggiungi alla dispensa»; create a plan. Expected first: same results as before, no pill ever
  shown, Firestore counts 1/1/1/1. Automated (scratch script + Admin reads).
- **B — Cambio di contesto.** Traffic held. Expected: after 3 s from a tick the pill reads
  «Salvataggio in attesa…»; `offline` event → «Senza rete». Automated.
- **C — Comportamento nuovo.** Expected, each on Firestore after release: C1 double «Avvia» → 1
  session; C2 «Termina» held → dialog closable after ~12 s, one history, stock once; C3 «Termina»
  held, user navigates to `/dispensa`, release → no navigation to `/cotture-in-corso`, toast «Cottura
  di «Crostata fenicottero» conclusa.»; C4 pantry add held + re-add → 1 doc; C5 «Consumato» held → sheet closes
  after ~12 s with the toast, qty −1 exactly once after release.
  C6 a session seeded 20 h ago, «Ricomincia» held → setup after ~12 s, «Avvia» disabled, session doc
  absent after release (and the same with `pantryDeducted: true`: one history entry after release); C7 on `/lista-spesa`, transaction RPCs held
  (`FIRESTORE_TRANSACTION_RPCS`), tick ad-hoc item 1 → the toast «Nessuna risposta dal server: la
  lista si salva appena torna la rete. Puoi continuare a spuntare.» after ~12 s, tick item 2 → shown
  checked at once, no second toast even 12 s after it; release → `adHocShoppingRecipes` holds both checks. The stopwatch
  is measured: time from tap to unlock (or to the toast) printed per case (expected 12.0-12.5 s).
- **D — Sotto la UI.** Automated (scratch script).
  1. Nothing of the lock is persisted: after C1-C7, `localStorage` and `sessionStorage` of the page
     hold no key starting with `start-cooking`, `finish`, `pantry-`, `create-plan` or `adhoc-op`; the
     session created in C1 has the same field names as the one created online in A; no document
     carries a lock or pending marker.
  2. The hold is real and narrow: during C2 and C7 the script's counter of parked requests is above
     zero and every parked URL matches `FIRESTORE_TRANSACTION_RPCS`; during C1 with
     `{ match: FIRESTORE_WRITE_STREAM }` the strict re-read still answers (the page does not show 27's
     session banner).
  3. The leave warning follows the count: a cancelable `beforeunload` dispatched with `page.evaluate`
     is prevented while a tick is held and not prevented two seconds after the release.
  4. A reload empties the lock and the queue together: setup open, hold with
     `{ match: FIRESTORE_WRITE_STREAM }`, «Avvia», wait 12 s, `page.once('dialog', d => d.accept())`,
     `page.reload()` → «Avvia» enabled, no «In attesa della rete…»; release → after 5 s the user still
     has zero `cooking_sessions`; «Avvia» → one.
  5. The door scan bites: one `trackWrite(` removed from `updateCookingSession` turns
     `write-doors.test.ts` red with `cooking-sessions.ts` and the line in the message (put back before
     going on).
- **E — Casi negativi.** Automated (scratch script).
  1. A write that fails is not a write that waits: with 27's `cutFirestore` (requests aborted, not
     parked), «Consumato» on `zucchine` → 21's error toast within the stopwatch, the sheet still open,
     the button enabled again (the key reopened), `qty` unchanged in Firestore; after the restore, one
     tap → `qty` −1.
  2. «Termina cottura» under `cutFirestore` → 21's «Serve la connessione per terminare la cottura…»,
     the session still open, no history entry; after the restore, «Termina cottura» closes it once.
  3. Pair: a second user's `writeStatusAs(intruder, 'cooking_sessions/<owner's id>', …)` and
     `writeStatusAs(intruder, 'pantry_items/<owner's id>', …)` are 403 (13's helper), the owner's 200:
     the guards changed nothing in the rules.
  4. Two different products added while the first save waits: «ornitorinco» held past 12 s, «Chiudi»,
     then «pellicano» → both saved after the release, two documents (the key is per product, not per
     sheet).
- **F — Giro guidato** (at the owner's go, before the commit; windows opened by the agent at 390×844,
  then ≥1440 for item 2):
  1. Cooking page, traffic held, «Termina cottura» tapped: what to judge — the dialog note and the
     «Chiudi»/Esc behaviour read clearly; bug = the dialog cannot be closed or the text is unclear.
  2. The pill on the cooking page, light and dark (the owner picks «Scuro» in «Impostazioni», where
     spec 05 put the theme picker), phone and desktop: placement under the toasts, not
     on the timer chips; bug = overlap or unreadable contrast.
  3. «Aggiungi alla dispensa» held past 12 s: «Chiudi» and the note; bug = trapped or note missing.
  4. Pantry add held, then re-add: the toast wording.
  5. A delete `ConfirmDialog` (`/cotture-in-corso`) held past 12 s: «Chiudi».
  6. `/lista-spesa`, ad-hoc ticks held past 12 s: the toast wording, and that further ticks feel
     normal; bug = a tick refused, or a toast per tick.
  Not covered by the tour: real iOS Safari (beforeunload ignored by design), the installed app on
  Android, a real lie-fi network. Whatever the tour finds becomes an assertion before the session ends.
- **G — Ripristino.** Release traffic, close the windows with `--chiudi`, delete fixture users and data,
  delete the `e2e/scratch/` scripts and the `rilascia` flag file,
  `node ~/.claude/processi-collaudo.mjs` count at zero, record the outcome (one line in CLAUDE.md,
  details in `doc/guide/guided-testing.md`).

---

## 8. Rollout

- Firestore rules and indexes: none. Environment variables: none.
- Order: one commit; it depends on 06 (`commitAdHocOp` and its chain, `mutateAdHocShoppingList`),
  21 (`finalizeCookingTx`, `applyStockChanges`), 23 (`storeInPantry(rows)`, `storeCheckedInPantry`),
  25 (`settleExistingSession`, the two-branch `handleRestart`), 27 (`isOfflineError`, certified
  `getCookingSession`, `sessionStatus`, `e2e/offline.spec.ts`, `cutFirestore`), 08/09/10/22 as named.
  The mutations' `networkMode: 'always'` ships in this commit (handed over by 27); the ad-hoc time cap
  ships in this commit (handed over by 06). 29 comes after: 29's edits to the ad-hoc success and failure paths land in `settleAdHoc` and in `failAdHoc` (29 § 4.5, written on this shape), reached from both the early result and `onLateSettle`.
- Owner-only steps: none beyond the guided tour (phase F) and the commit's OK.
- Closing measure: `npx tsc --noEmit` clean; `npm run test` green including tests 1-22d; `npm run
  test:e2e` whole run green with the 7 tests appended to `e2e/offline.spec.ts` and 25's double-tap test,
  WORKFLOW § 3 «Browser tests» line rewritten with the new count and wall time.

---

## 9. Documentation

| Document | Change | Net delta |
|---|---|---|
| `CLAUDE.md` | Outside the two capped blocks (+424): «Firebase» + one bullet «- A write without network waits, never fails: SDK writes in the lib doors go through `trackWrite()` (`lib/firebase/pending-writes.ts`); creations and sheet-locking writes through `runGuardedWrite()` (`lib/utils/guarded-write.ts`). Rules: AGENTS.md «Write without network»» (+272); «React Query» + one bullet «- Mutations use `networkMode: 'always'`: a paused mutation never reaches the pending-writes counter» (+100); «Confirmations and touch», first bullet, starting from the text spec 22 leaves (22 rewrites only its «Deliberate exception…» sentence, which follows the insertion point): after «…never native `confirm()`/`alert()`» + «; it becomes closable 12 s into an action that waits» (+52). The detail (keys, stopwatch, late outcomes, ad-hoc chain) lives in the AGENTS.md row, not here. «Recent Changes»: this session's entry (≈ 600: guarded writes, pending-writes pill, ad-hoc time cap, measured stopwatch) REPLACES the previous one, ≈ 0 net. «Guided tests closed»: one line in, the oldest of the 8 out, ≈ 0 net. | ≈ +424 |
| `AGENTS.md` | (1) Quick Reference, new row next to 27's «Not read ≠ empty» (new row: no existing row covers it; 27 names this slot for it): «\| Write without network \| Offline or in lie-fi a Firestore write waits instead of failing: a live button re-sends a creation (two sessions, two pantry entries), a locked sheet traps the user, a late outcome navigates from a page already left, a stuck ad-hoc transaction holds the list's chain \| Every SDK write in the lib doors is the argument of `trackWrite()` (`write-doors.test.ts`; feeds `NetworkIndicator`, `beforeunload`). Creations and sheet-locking writes: `runGuardedWrite(key, …)`: one write per key, the 12 s stopwatch frees the UI, the key stays locked until the write settles; `onLateSettle` checks the caller's `mountedRef` (toast always, navigation only when mounted). Ad-hoc list: one key per tap, chain order kept \|» (+733). (2) Row «Cooking sessions» (`:31`), starting from the text spec 25 leaves («Duplicated if created in `useEffect`» \| «setup screen + start lock + re-read; resume via `pickResumeSession`»): problem cell → «Duplicated if created in `useEffect` or on a double tap»; fix cell → «setup screen + `runGuardedWrite('start-cooking:' + recipeId)` (survives a remount) + re-read; resume via `pickResumeSession`». Only 25's «start lock» is replaced; the re-read and `pickResumeSession` stay (+76). (3) § 4 Setup Screen Pattern (`:232-236`), starting from the text spec 25 leaves (the open flow: found → `cookingHistoryEntryExists` → `decideSessionOnOpen`; create only from the click, locked and re-reading first): «locked and re-reading first» → «locked by `runGuardedWrite('start-cooking:' + recipeId)` and re-reading first»; the rest of 25's open flow is unchanged (+50). (4) § 6 «Delight shared states», the `ConfirmDialog` bullet (`:316`; no earlier spec rewrites it, 02 adds an item elsewhere in the list and 27 rewrites the `StatusBanner` bullet above it): + «; locked while its action runs, closable («Chiudi») after `WRITE_PENDING_TIMEOUT_MS` (12 s)» (+91). | ≈ +950 |
| `doc/guide/pantry-matching.md` | Starting from the text specs 06, 07, 10, 15, 16, 18-25 and 27 leave. «Checked items → pantry» (the bullets as 21 and 23 leave them; 27's intro sentence untouched): + «The save is `runGuardedWrite('pantry-batch:' + uid, () => storeInPantry(rows))`: one batch in flight per user, the sheet unlocks after 12 s and keeps its rows; a failed transaction wrote nothing, so a retry once the key reopens is safe» (+230). «End-of-cooking deduction» (as 21 and 25 leave it): + «`finalizeCookingTx` runs inside `runGuardedWrite('finish:' + sessionId)`: past 12 s the dialog can be closed, and a late outcome never navigates from a page the user left» (+170). | ≈ +400 |
| `doc/guide/guided-testing.md` | «Traps», starting from the entry 27 adds (lie-fi = `cutFirestore`): + «`cutFirestore` aborts (a read that fails); `holdFirestoreTraffic` parks (a write that waits), optionally only the write stream or the transaction RPCs so the reads before it pass; release with `Promise.allSettled` of `continue()` — `setOffline` alone does not reproduce a hanging transaction» (+330). «Closed guided tests»: the record of this guided test (fixtures, phases A-G, measured stopwatch per case C1-C7) (+770). | ≈ +1,100 |
| `DESIGN.md` | § 5 Components, new item after the read-failure banner 27 adds (new item: no existing component covers it): «Network pill (`NetworkIndicator`): card surface, border, Label-size text, centred at the top under the toasts and under any sheet or dialog, never interactive; «Senza rete» / «Salvataggio in attesa…»». | ≈ +250 |
| `Draft Release Temp.md` | ✨ / 🐛 entries: «Senza rete» and «Salvataggio in attesa…» pill; no more double cooking sessions or double pantry entries from a double tap; sheets and dialogs never stuck on a save without network; a shopping-list tick without answer says so once and further ticks keep working. | ≈ +650 |
| `WORKFLOW.md` § 3 | «Browser tests» line re-measured after the whole run (new count and wall time). | ≈ ±20 |
| Code comments | `AddCheckedToPantrySheet.tsx:96-97` rewritten (§ 4.3); `cooking-sessions.ts:21`, starting from the text 25 leaves («…creation is locked against a double tap and re-reads first…»): «creation is locked per recipe by `runGuardedWrite` and re-reads first»; the cooking page header comment (as 25 and 27 leave it) + one sentence on the start, finish and restart keys; `useShoppingList.ts` doc block (06's PERSISTENCE rule) + the ad-hoc stopwatch sentence (§ 4.5). | n/a |

README, SETUP: no change (README's «Offline support» line is removed by 27).

---

## 10. Out of scope

- Durable shopping-list checks across a closed app (local log) → **29** shopping-offline-check-log
  (D45, D67: checks only, no quantity); its check writes stay counted by `trackWrite` inside the doors.
  29's edits to the ad-hoc success and failure paths land in `settleAdHoc` and in `failAdHoc` (29 § 4.5, written on this shape), reached from both the early result and `onLateSettle`.
- Optimistic display of a pantry entry still pending (the list shows it only after the ack) → next
  planning session, area **lista della spesa** (pantry/list surfaces).
- Final design and placement of `NetworkIndicator` next to 27's `QueryStateBanner`, and its shared
  top-centre with react-hot-toast (§ 3 item 17) → **32** app-shell (fixed bars and shell layers).
- Tracking the family-profile writes → **30** family-profile (it wraps the calls of `user-profile.ts`
  and adds the file to `write-doors.test.ts`).
- Tracking and guarding recipe, category and department-override writes, and guarding the
  family-profile save (recipe form
  save `recipe-form.tsx:508-524` navigates after an await) → next planning session, area **assistente
  AI sulla ricetta** (it rewrites the recipe write path, and its «Applica il suggerimento» is a write
  to run through `runGuardedWrite`). Specs 15 (double tap and timeout on «Crea Ricetta»/«Salva
  Modifiche») and 17 (a category save that waits forever) name the same heir. Until then those writes
  wait without the pill; their `ConfirmDialog`s already unlock after 12 s (§ 4.3).
- Two devices tapping «Avvia» in the same second (no deterministic id) and several sessions of one
  recipe → next planning session, area **Batch Cooking** (key per batch).
- Two tabs adding the same pantry entry → accepted limit, recorded here and in the AGENTS.md row.
- `beforeunload` ignored by iOS Safari / killed background tabs → accepted limit, documented in the
  component and AGENTS.md row.

---

## 11. Contracts and files

Created (identical names in later specs; the shared ones are in the series index § 6):
- `runGuardedWrite<T>(key: string, write: () => Promise<T>, opts?: { timeoutMs?: number; onLateSettle?: (r: { ok: true; value: T } | { ok: false; error: unknown }) => void }): Promise<{ status: 'done'; value: T } | { status: 'waiting-network' } | { status: 'locked' }>`;
  `useGuardedWriteStatus(key: string): 'idle' | 'saving' | 'waiting-network'`; `WRITE_PENDING_TIMEOUT_MS = 12000`
  — `src/lib/utils/guarded-write.ts`. **Made explicit**: an early rejection is rethrown. Also exported:
  `getGuardedWriteStatus`, `subscribeGuardedWrites`, types `GuardedWriteStatus`,
  `GuardedWriteSettlement<T>`, `GuardedWriteResult<T>`, `GuardedWriteOptions<T>`. **Made explicit**:
  `onLateSettle` is always called; the unmounted guard is the caller's (`mountedRef`): toast always,
  navigation and screen state only when mounted. `runGuardedWrite` cannot know which caller is mounted.
- `trackWrite<T>(p: Promise<T>, label: string): Promise<T>`; `usePendingWrites(): PendingWritesSnapshot`
  — `src/lib/firebase/pending-writes.ts`;
  `PendingWritesSnapshot = { count: number; oldestMs: number | null; labels: string[] }` (`oldestMs`
  is the start time of the oldest write, `Date.now()` based; `labels` are the distinct areas waiting). Also exported:
  `getPendingWrites`, `subscribePendingWrites`.
- `NetworkIndicator()` — `src/components/layout/network-indicator.tsx`, mounted once in the dashboard
  layout.
- New, local: `PENDING_VISIBLE_AFTER_MS`, `NetworkIndicatorState`, `NETWORK_INDICATOR_TEXT`,
  `networkIndicatorState`, `msUntilPendingVisible`, `describePendingLabels`
  (`src/lib/utils/network-indicator.ts`); `useStalledFlag(active: boolean, afterMs?: number): boolean`
  (`src/lib/hooks/useStalledFlag.ts`); `CONFIRM_WAITING_NOTE` (`confirm-dialog.tsx`);
  `PantryDeductionDialogProps.isWaitingNetwork?: boolean`; `PantryItemForm`'s `onBusyChange`;
  `holdFirestoreTraffic(page, opts?: { match?: RegExp })`, `FIRESTORE_WRITE_STREAM`,
  `FIRESTORE_TRANSACTION_RPCS` (`e2e/support/backend.ts`); `AD_HOC_WAITING_MESSAGE`, the
  module-level counter `adHocOpSeq`, flag `adHocStallNotified` and chain map
  `adHocWriteChains: Map<string, Promise<void>>` (`src/lib/hooks/useShoppingList.ts`),
  `settleAdHoc`/`failAdHoc` (local to 06's `commitAdHocOp`, where 29's edits to 06's success and
  catch paths land); page-local `startErrorMessage(err: unknown): string`,
  `PLAN_WAITING_MESSAGE` (`useMealPlanner.ts`).

Used:
- 27: `isOfflineError(e: unknown): boolean` (`src/lib/firebase/server-read.ts`), `READ_TIMEOUT_MS`,
  `getCookingSession` on `readQuery`, the cooking page's `sessionStatus: QueryView`, `pantryReady`,
  `e2e/offline.spec.ts`, `cutFirestore`, `openTourWindows`' `afterOpen` option (guided fixtures). 13:
  `writeStatusAs` (guided phase E). **Handed over by 27, done here**: mutations `networkMode:
  'always'` (`src/components/providers.tsx`).
- 23: `storeInPantry: (rows: PantryDraftRow[]) => Promise<StoreInPantryResult>` (on
  `UseShoppingListReturn`, passed to the sheet as a prop; rejects after reverting its optimistic
  ad-hoc marks), called as `runGuardedWrite(lockKey, () => storeInPantry(rows), …)`;
  `storeCheckedInPantry(userId: string, rows: PantryDraftRow[], today: string): Promise<StoreInPantryResult>`
  (`src/lib/firebase/shopping-to-pantry.ts`, a tracked door); `StoreInPantryResult`;
  `setMealPlanShoppingStored` (a tracked door). 22: also `markMealPlanSlotsCooked` (a tracked door),
  `FinalizeCookingArgs.targets`, `targetOptions`, `selectedTargetKey`.
- 21: `finalizeCookingTx(args): Promise<'done' | 'already-finished'>` (`cooking-finalize.ts`),
  `applyStockChanges(userId, { creations, changes }, tx?)` (`pantry.ts`).
- 09: `mutateMealPlan(planId, userId, op)` (`meal-plans.ts`). 08: `runWeekCreation`, `createManualPlan`,
  `generateShuffledPlan` (signatures unchanged), `replaceMealPlanContent`, `PlannerError`.
- 06: `setMealPlanShoppingChecked`, `setMealPlanPantryIncluded`, `addMealPlanCustomItem`,
  `removeMealPlanCustomItem`, `mergeMealPlanShoppingState`, `mutateAdHocShoppingList(userId, mutate):
  Promise<AdHocShoppingRecipe[]>`, `addRecipeToAdHocShoppingList`; in `useShoppingList.ts`
  `commitAdHocOp` (internals: `pendingAdHocWritesRef`, `SAVE_ERROR_MESSAGE`; **replaced**: 06's per-instance
  `adHocWriteChainRef` by the module-level `adHocWriteChains`),
  `applyAdHocShoppingOp`, `invertAdHocShoppingOp`, `AdHocShoppingOp`; `seedAdHocGroups` (`backend.ts`,
  guided fixtures). **Handed over by 06, done here**: the ad-hoc chain's time cap.
- 10: `PantryAddSheet` + `PantryItemForm`, `pantryFormToWriteData`, `savableCount`/`willSaveDraftRow`.
- 19: `canonicalIngredientKey` (name unchanged). 22: `createCookingSession(recipeId, userId, servings, targets)`,
  `targetsReady`, `adHocShoppingQueryKey`. 24: `cookingTimers.pruneRecipe`, `cookingTimers.clearSession`.
- 25: `resumeSession`, `enterSetupMode`, `discardSession`, `openFoundSession`,
  `settleExistingSession(resumeRequestId: string | null): Promise<'opened' | 'none'>` (called with `null` at «Avvia»),
  `trackSessionWrite`, `handleRestart` (page-local), `restartRecordsCooking`, `pickResumeSession`
  (inside `getCookingSession`), `cookingSessionsQueryKey`, `cookingHistoryQueryKey`,
  `setCookingSessionItemChecked` (a door of
  `cooking-sessions.ts`, tracked like the others). **Replaced**: 25's `startLockRef`/`isStarting`/
  `isRestarting` (as 25's spec hands over). 12: `seedCookingSession(user, recipeId, fields?)`.
- 21: also `leaveAlreadyFinished`, `finishCookingErrorMessage` (page-local), `changeStock` (`usePantry`).

Files touched:
- new: `src/lib/utils/guarded-write.ts`, `src/lib/firebase/pending-writes.ts`,
  `src/lib/utils/network-indicator.ts`, `src/lib/hooks/useStalledFlag.ts`,
  `src/components/layout/network-indicator.tsx`, the new test files of § 6 (`providers.test.tsx`
  included)
- changed: `src/components/ui/confirm-dialog.tsx`, `src/components/pantry/PantryDeductionDialog.tsx`,
  `src/components/pantry/PantryAddSheet.tsx` (+ its test), `src/components/pantry/PantryItemQuickSheet.tsx`
  (+ its test), `src/components/shopping-list/AddCheckedToPantrySheet.tsx`,
  `src/app/(dashboard)/ricette/[id]/cooking/page.tsx`, `src/app/(dashboard)/ricette/[id]/page.tsx`,
  `src/app/(dashboard)/layout.tsx`, `src/lib/hooks/useMealPlanner.ts` (+ its test),
  `src/lib/hooks/useShoppingList.ts` (+ 06's `useShoppingList.test.tsx`),
  `src/lib/firebase/cooking-sessions.ts`, `cooking-finalize.ts`, `pantry.ts`, `meal-plans.ts`,
  `shopping-adhoc.ts`, `shopping-to-pantry.ts`, `src/components/providers.tsx`,
  `src/app/(dashboard)/cotture-in-corso/page.tsx` (+ 25's test), `AddCheckedToPantrySheet.test.tsx`
  (21's file), `e2e/offline.spec.ts` (27's file), `e2e/support/backend.ts`
- docs: § 9.

---

## 12. Size and model

**M — Opus 5.5 · medium.** Many files but each edit is small and mechanical around two helpers that
are already written and run. Opus by the rubric: it creates shared contracts (`runGuardedWrite`,
`trackWrite`, `NetworkIndicator`) that 29, Batch Cooking and the AI recipe assistant reuse, and it
changes a shared component (`ConfirmDialog`). Medium suffices: every choice is fixed here and every
criterion closes on a test whose mutation is named.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **M**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/28-offline-guarded-writes.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/28-offline-guarded-writes.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 28 nella tabella dell'indice passano a «implemented <data>»
```
