# 29 — Shopping list: a local log of checks that survives closing the app offline

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 04, 06, 07, 15, 19, 23, 26, 27, 28 · **Size**: M · **Model**: Opus 5.5 · medium

Line numbers: commit de6e64a, 2026-12-10. Series labels (spec numbers, D-numbers, gap ids) appear
only in this spec, never in code, comments or test names. This spec starts from the code left by
specs 01-28; it uses or sits on the code of 06, 07, 15, 19, 20, 22, 23, 26, 27 and 28, whose names are
quoted from their specs and marked as such.

SDK read: Firebase JS 10.14.1 (`@firebase/firestore` 4.7.3, `node_modules/@firebase/firestore/dist/index.esm2017.js`).

## 1. The problem today

One audit id, G2-g2-offline-pending-writes-2 (GAP-1 below), closed by a NEW function decided by the
owner (D45). The gaps it closes, read on the code:

| id | where (de6e64a) | what the code does today, with proof | severity |
|---|---|---|---|
| GAP-1 = G2-g2-offline-pending-writes-2, plan check lost on close | `useShoppingList.ts:437-466` → `meal-plans.ts:186-198`; `config.ts:18` | `getFirestore(app)` with no persistence option = memory cache: a queued write lives in the page's JS heap. `updateDoc` returns the promise of the backend ack (`executeWrite`, `index.esm2017.js:21330-21334`; "resolved once the write was acked/rejected by the backend", `:16303-16306`), so offline it never rejects and the `.catch` fallback to localStorage (`useShoppingList.ts:458-461`) never runs. The `pagehide`/`visibilitychange` flush (`:472-492`) only pushes the write into the same memory queue. Case: supermarket, no signal, tick 5 rows, swipe the app away, reopen at home: the 5 ticks are gone. After spec 06 the same holds for `setMealPlanShoppingChecked` (same `updateDoc`, fallback removed). | medium |
| GAP-2 ad-hoc check undone offline | today `shopping-adhoc.ts:23-29` (`updateDoc`, same memory queue as GAP-1); after 06 `mutateAdHocShoppingList` (`runTransaction`) | A transaction needs the server: `unavailable` is retried (`index.esm2017.js:17570-17573`, non-permanent codes `:5665-5690`) up to `maxAttempts: 5` (`:21602`) with backoff from 1000 ms ×1.5 (`:14139-14160`), then rejects. Spec 06 answers any rejection with the inverse + toast «Modifica non salvata…» (06 spec § 4.5, `commitAdHocOp`): at the supermarket a «Voglio preparare questo» tick reverts after ~8 s. | medium |
| GAP-3 no durable device store for checks | `useShoppingList.ts:25-64` | The only localStorage state is the week WITHOUT a plan (`shopping_list:{uid}:{week}`); after 06 it is the only one, by rule. Nothing survives an app close for a week that has a plan, nor for ad-hoc groups. | medium |

Ids that a replay can rely on (checked, so no new id scheme is needed):
- plan rows: today `toSlug(key)` (`ingredient-aggregator.ts:228`); after spec 19 `shoppingItemId(key)`
  (`k2-` + the v2 canonical key), with the v1 ids still read from `shoppingCheckedIds` (19's dual read:
  `effectivePlanItemIds`, `planItemIdChange`). Deterministic across reloads; an id whose ingredient left
  the plan is inert in `shoppingCheckedIds`. The id is the stemmed ingredient name (checked on
  today's aggregator in the planning session: «Farina fenicottero» → `farin-fenicotter`).
- custom rows: `crypto.randomUUID()` at creation (`useShoppingList.ts:640-641`), stored on the plan and
  immutable (06 invariant) — stable once written.
- ad-hoc items: `crypto.randomUUID()` at add time (`shopping-adhoc.ts:57`), stored; spec 07 keeps the id
  of an unchanged item on re-add (07 spec AC: «keeps that item's id»).

---

## 2. Goal and acceptance criteria

Goal: a check mark made without signal survives closing the app and reaches Firestore at the next
start or when the signal returns, without erasing what another phone did; the device keeps check marks
only.

- **AC1** — A plan check and an ad-hoc check made with the Firestore network cut survive closing the
  page and land on Firestore after reopening the app on ANY page. Proof: E2E
  `shopping-check-log.spec.ts › a check made without network survives closing the app` (Admin: absent
  before reopening, present after; log key gone).
- **AC2** — A tap is written to the log before its Firestore write and leaves it when acknowledged.
  Proof: renderHook `useShoppingList › logs a check before its write and forgets it once acknowledged`.
- **AC3** — Offline, an ad-hoc check stays on screen, no error toast, and stays in the log; a refusal
  for good (permission, missing document) still rolls back with the toast and leaves the log. Proof:
  renderHook `› keeps an ad-hoc check on screen and in the log when the transaction fails offline`,
  `› rolls back and forgets an ad-hoc check refused by the server`.
- **AC4** — The screen shows stored checks over a server state that does not have them yet, and acts
  on what it shows (untick, «Azzera spunti»), legacy v1 check ids included. Proof: renderHook `› shows a
  stored check over the server state`, `› unticks a stored check the server never saw`, `› «Azzera spunti»
  also clears checks still waiting`, `› a stored check on a legacy row counts as checked`, `› a waiting
  untick of a legacy row shows it unchecked`.
- **AC5** — Replay touches only the logged items: a check added meanwhile by another phone survives.
  Proof: E2E `› the replay keeps a check made on another phone`; Jest store `replay applies ad-hoc entries
  in one transaction on the server list` (other groups kept by reference).
- **AC6** — A plan deleted meanwhile: the replay's server read finds nothing or is refused, nothing is
  written, the entry leaves the log. Proof: E2E `› a check on a plan deleted meanwhile creates nothing and
  leaves the log`; Jest store `replay drops a deleted plan and someone else's plan, keeps an offline one`.
- **AC7** — A stored entry for someone else's plan is refused by the rules and dropped; the own entry
  in the same log lands. Proof: E2E `› a stored check for another user's plan is refused and dropped`.
- **AC8** — Sign-out removes the log of every account on the device and still removes the recipe-form
  drafts spec 15 clears there, both before `firebaseSignOut`. Proof: E2E `› signing out removes the
  log`; Jest `auth-context › should remove the recipe drafts and the shopping check logs before signing
  out`, `› should remove the shopping check logs even when session storage throws`.
- **AC9** — The device stores scope, plan/group id, item id, value, time, and no quantity (D67). A plan row id is derived from
  the ingredient name (stemmed slug): no recipe, quantity, pantry entry or free text. Proof: Jest `parse:
  round trip keeps only the five fields`, `plan op entries: only set-checked, ids deduplicated` (an op
  carrying 23's `quantities` logs the five keys only); phase C(4).
- **AC10** — Replay is idempotent and never doubles a write this page is already sending. Proof: Jest
  store `replay: skips entries in flight…`, `two concurrent triggers never send the same entry twice`.
- **AC11** — A tap unconfirmed for 3 s or more shows the notice «Spunte salvate su questo telefono»; a tap
  acknowledged within 3 s never shows it. Proof: renderHook `useWaitingShoppingCheckCount counts a tap only
  after 3 s`; E2E of AC1 (notice visible before closing); phase F.
- **AC12** — `npx tsc --noEmit`, `npm run test`, `npm run test:e2e` green; phases A-E green, tour F closed.
- **AC13** — The replay never rewrites an item already at its logged value: on the plan, the recorded
  quantity and the «già in dispensa» mark of spec 23 stay; on an ad-hoc item, `storedInPantry` stays. A
  replayed plan check that the server did not have is written with no quantity (D67), so 23's note
  «Spuntato con …» does not appear for that row (declared limit). Proof: Jest store `replay
  settles an item the server already has without a write`, `replay passes an empty quantity map`; Jest pure
  `apply to ad-hoc: absolute, missing skipped, idempotent` (stored mark kept on an unchanged item).
- **AC14** — The replay is the shopping list's second named write outside a user gesture (decision 15)
  and runs only when the log holds entries: with an empty log, a visit that fires every replay trigger
  (start, `online`, page visible again) makes no replay read and no write. Proof: E2E `› with an empty
  log a visit without gestures writes nothing`; Jest store `replay reads and writes nothing when the log
  is empty`; 06's E2E `shopping-list.spec.ts › a visit without gestures leaves both documents untouched`
  green unchanged (its log is empty).
- **AC15** — A check made offline and removed afterwards on another phone is checked again by the
  replay, as long as the entry is younger than 24 h (decision 13). Proof: Jest store `replay puts back a
  check another phone removed after the offline tap`; Jest pure `plan entries to write: only those whose
  value differs`.

---

## 3. Decisions

Owner (from the series index § 4):
- **D45 (2026-12-10)** — «Registro subito»: the local log of the ONLY check marks, surviving the app's
  close, enters this series as its own spec, after the list circuit and after the offline specs. The
  option text the owner chose: «Le spunte vengono annotate sul telefono e riapplicate alla riapertura, senza
  cancellare quelle fatte da un altro telefono. Sul dispositivo restano solo le spunte, non le ricette
  né la dispensa.»
- **A1 (2026-12-10, adopted, still valid)** — the app requires the network: no offline start. Here: the
  log replays only after a start with network; a cold offline start shows the offline state of spec 27.
- **D29 (2026-12-10)** — «Azzera spunti» clears plan and ad-hoc ticks: it also writes «unchecked» entries.
- **D44 (2026-12-10)** — two phones: «Unire da sole» («unione per pasto, sullo stesso pasto vince
  l'ultimo»). Here: per-item absolute operations, never an array; on the same item the last write to
  arrive wins (decision 13).
- **D56 (2026-12-10)** — after «Aggiungi alla dispensa» the app remembers the item was added. Here: the
  replay does not rewrite an item already at its value, so the mark stays (AC13).
- **D67 (2026-12-10)** — the device log holds check marks only, no quantity. Here: a plan entry keeps the
  five fields; the replay passes `{}` as 23's `quantities`. A replayed check the server did not have
  reads as a check with no recorded quantity, so 23's note «Spuntato con … : ora ne servono …» never
  appears for that row. Declared limit; a live tap made later on the row records a quantity again.
- **D68 (2026-12-10)** — signing out with unsaved work in the AI assistant asks for confirmation. Here:
  that confirmation lives in the header's «Logout» (spec 04), never in `signOut`; checks still waiting
  in the log do not open it (decision 11).

Adopted here, reversible (each with its reason):
1. **Write-ahead, settle on ack.** Every check tap is written to the log synchronously BEFORE its
   Firestore write and removed when the server acknowledges it; an entry exists only while its write is
   unconfirmed. Reason: the moment the app is killed cannot be observed; a log written "on failure"
   would miss the plan writes, which never fail offline (GAP-1). Cost: one `localStorage.setItem` and
   one `removeItem` per tap (synchronous, sub-millisecond).
2. **Only check marks.** Logged: plan `set-checked` (each id) and ad-hoc `set-checked` / `clear-checks`
   (one «false» per checked item). Not logged: custom items, «Mi serve comunque», group/item removal,
   the week without plan (already in localStorage); no quantity (D67). Reason: D45's and D67's words, and a custom item's name is
   user text (privacy).
3. **Format.** Key `shopping_check_log:{uid}`; value `{"v":1,"entries":[{scope,targetId,itemId,checked,at}]}`.
   Latest tap per item wins; 24 h age limit; 500-entry cap. Reason: the uid in the key keeps accounts
   apart even if a sign-out cleanup never ran; a day covers «chiudo al supermercato, riapro a casa», and
   an older tap would more likely undo a newer change made elsewhere (e.g. «Azzera spunti» for the next
   shop). A payload of another version reads as empty.
4. **Replay triggers**: user known (app start), `online`, page visible again — mounted once in the
   dashboard layout, not on the list page. Skipped while `navigator.onLine === false`. Reason: the user
   may reopen the app on any page; lie-fi never fires `online`, coming back to the app does.
5. **Replay writes**: per (plan, value), a server read `getMealPlan(planId, uid)` (through 27's `readDoc`),
   then — with no await in between — one `setMealPlanShoppingChecked(planId, ids, checked, {})` (23's
   signature) for the entries still live in the log whose value differs from the server's
   `shoppingCheckedIds`; the others are settled without a write. One `mutateAdHocShoppingList` for all
   ad-hoc entries, applying only entries still live in the log at each attempt (`setAdHocItemChecked`
   leaves an item already at its value untouched). Reason: the same per-item contracts as the live list
   (idempotent, commutative with other phones), no new write door; the read keeps 23's quantity and
   «già in dispensa» marks of a check that already landed (D56) and writes nothing on a deleted plan.
6. **Failure classes**: `permission-denied`, `not-found`, `invalid-argument` → drop the entries; the plan
   read returning `null` → drop. A deleted plan and someone else's plan both answer the read with
   `permission-denied` (`firebase/firestore.rules:65`: `resource` is null for a missing document). Anything
   else → keep for the next trigger, `failed-precondition` and `aborted` included (transaction
   contention: the SDK retried 5 times and gave up, `index.esm2017.js:17568-17572`); the age limit ends
   it. A missing `users/{uid}` makes `mutateAdHocShoppingList` throw `Error('Profilo utente non trovato')`
   with no code → keep: retried at each trigger until the entries are 24 h old. Reason: retrying a
   refusal for good would retry forever; dropping on contention would lose a tap another phone raced.
7. **Offline ad-hoc check**: on `isOfflineError` (spec 27) and a log that was stored, no rollback, no
   toast; the tick stays (overlay) and the replay sends it. Any other error: 06's rollback + toast.
8. **Overlay**: the list shows server state + stored entries (`overlayPlanCheckedIds`,
   `applyShoppingChecksToAdHoc`); actions compute their absolute value from what is shown.
9. **In-flight set** in memory: entries whose write runs in this page are skipped by the replay.
10. **Notice**: `StatusBanner` tone `info`, icon `CloudOff`, title «Spunte salvate su questo telefono»,
    description «N spunte non ancora confermate: restano su questo telefono e partono da sole quando c'è
    segnale, anche se chiudi l'app.» («1 spunta non ancora confermata: resta…» for one), shown when a tap
    is unconfirmed for ≥ 3 s, counted from the tap. Only on the list page. The text holds on a slow
    network too: ad-hoc transactions run one after another (06's chain, the module-level
    `adHocWriteChains` after 28), so the fourth quick tap at ~1 s per round trip waits more than 3 s and
    is counted although the network is there. 28's toast for an ad-hoc write unanswered after 12 s
    («Nessuna risposta dal server: la lista si salva appena torna la rete…») stays as 28 writes it: the
    toast says the list waits, this notice says the checks survive a close.
11. **Sign-out** removes every `shopping_check_log:` key on the device (all accounts), before
    `firebaseSignOut` and after spec 15's clearing of the recipe-form drafts, which stays as 15 writes it
    (its own `try/catch`, so a storage error there never skips the check log). Unsent checks are lost by
    design and ask no confirmation: logging out is an explicit act, and D68's dialog covers the AI
    assistant's work only. The same holds
    for 27's «Esci» on the startup error banner, which calls the same `signOut`: an offline start with
    unsent checks loses them if the user presses «Esci». Reason: the log carries plan and item ids of
    the account; leaving them to the next person on the device breaks the privacy rule.
12. **Check writes stay tracked by spec 28.** `trackWrite` sits inside the doors
    (`setMealPlanShoppingChecked`, `mutateAdHocShoppingList`) and 28's `write-doors.test.ts` requires it,
    so live and replayed check writes count in «Salvataggio in attesa…» and in the `beforeunload` warning
    like any list write. Offline, a plan check keeps the pill on until it is acknowledged; an ad-hoc
    check leaves the count when its transaction gives up, and the notice of decision 10 stays. Reason: no
    exception to 28's door scan; the pill says a write waits, the notice says the checks survive a close.
13. **Same item changed elsewhere after an offline tap**: the later write to arrive wins (D44); an
    offline tap replayed at reopening arrives after a change another phone made later in wall-clock time,
    an untick or «Azzera spunti» included, and puts that one item back: a check made offline and removed
    afterwards on another phone is checked again by the replay, as long as the entry is younger than
    24 h (AC15). Same for a plan replaced in
    place by spec 08 (same document id, `shoppingCheckedIds` = `[]`): an entry whose id is also a row of
    the new plan checks that row. Declared limit, bounded by the 24 h age limit; per-item server
    timestamps are out of scope (§ 10).
14. **Clock moved**: `parseShoppingCheckLog` drops an entry dated 24 h or more in the future, like one
    24 h or more in the past; an entry dated in the future counts as waiting at once and arms no timer.
15. **Gesture rule of spec 06, exception 2.** 06's adopted rule 12: nothing writes the shopping fields
    outside a user gesture except the exceptions it numbers; 06 names exception 1 (the one-shot
    localStorage merge). This spec appends exception 2, with its condition, to 06's PERSISTENCE comment
    in `useShoppingList.ts` (§ 4.5) and to 06's AGENTS row (§ 9): the replay of the device check log
    (`useShoppingCheckLogReplay`, dashboard layout), which sends only check marks the user made while
    their write was unconfirmed, and runs only when the log holds entries. With an empty log the replay
    returns before any read or write (`replayShoppingCheckLog`, `pending.length === 0`). Reason: 06's
    rule asks every background write to be named; 06's E2E «a visit without gestures leaves both
    documents untouched» stays valid because its log is empty, and AC14 proves the condition.

Overturned earlier decisions:
- Spec 06 adopted rule 12 (one named write outside a gesture) — extended by its own mechanism with
  exception 2 (decision 15).
- Spec 06 adopted decision 4 / A1 reading «an ad-hoc tap offline fails with a rollback» — narrowed by
  D45 (2026-12-10): for check marks only, the tap is kept and logged.
- The planning session's earlier rejection of a «registro delta delle spunte» for use without
  network — reinstated by D45.
- AGENTS.md:50 (localStorage fallback, already closed by 06) and the 06 rule «localStorage only for a week
  without plan» — rewritten: the device also holds the check log (§ 9).

---

## 4. The solution

### 4.1 Schema and data

No Firestore field, rule or index. Writes reuse the shapes of 06 as changed by 23 (`setMealPlanShoppingChecked`:
`arrayUnion`/`arrayRemove` on `shoppingCheckedIds`; on a check one `shoppingCheckedQuantities` entry per
id present in `quantities`, on an uncheck `deleteField()` per id; `shoppingStoredIds` untouched; a transaction on `users/{uid}.adHocShoppingRecipes`), so
`firebase/firestore.rules:64-69` (`meal_plans`) and `:14-20` (`users`) already cover them. Device data (new):
localStorage key `shopping_check_log:{uid}`, payload version 1 inside the value. No `undefined` can reach
Firestore: replayed values are booleans, the quantity map is `{}` (on a replayed check 23's writer then adds
no quantity entry; on a replayed untick it deletes the entry of each id), the ad-hoc change goes through `setAdHocItemChecked` (key `checked`, and 23's
`storedInPantry` removed on a change). No migration: the log starts empty.

### 4.2 Pure module — `src/lib/utils/shopping-check-log.ts` (new)

Complete code. Type-checked with the repo's `tsc` (strict, `TSC-OK`) against `src/types` and a copy of
the `shopping-state.ts` functions it imports as 06 creates them and 23 leaves them (`set-checked` with
`quantities`, `setAdHocItemChecked` clearing `storedInPantry` on a change); run with node (transpiled by
the repo's `typescript`) in the planning session of 2026-12-10 (runner not in the repo): **31 checks
passed**, and **16/16 mutations turned it red** (§ 6).

```ts
import type { AdHocShoppingRecipe } from '@/types';
import { setAdHocItemChecked } from '@/lib/utils/shopping-state';
import type { AdHocShoppingOp, PlanShoppingOp } from '@/lib/utils/shopping-state';

/**
 * The device log of shopping-list check marks — pure functions, no storage, no Firestore.
 *
 * WHY: a check written while the phone has no signal waits in the Firestore SDK's
 * in-memory queue (plan) or fails (ad-hoc transaction). Closing the app loses it. Each
 * check is therefore written to localStorage BEFORE its Firestore write and removed once
 * the server acknowledged it; whatever is left is replayed at the next app start.
 *
 * WHAT IS STORED: only check marks — scope, plan or group id, item id, value, time.
 * A plan row id is derived from the ingredient name (the stemmed canonical key); nothing
 * else of a recipe, no quantity, no pantry entry, no free text (privacy).
 *
 * VALUES ARE ABSOLUTE ("checked: true"), never "toggle", and only the LAST tap per item
 * is kept: replaying an entry twice, or on a list another phone changed meanwhile,
 * sets that one item and touches nothing else.
 */

/** Payload version, stored inside the value: a payload of another version reads as empty. */
export const SHOPPING_CHECK_LOG_VERSION = 1;

/**
 * Entries older than this are dropped unread: replaying a day-old tap would undo newer work.
 * An entry dated further than this in the future (a clock moved back) is dropped too.
 */
export const SHOPPING_CHECK_LOG_TTL_MS = 24 * 60 * 60 * 1000;

/** Hard cap on stored entries; the oldest go first. A weekly list stays far below it. */
export const SHOPPING_CHECK_LOG_MAX_ENTRIES = 500;

/** A check still unconfirmed after this long counts as "waiting for the network" on screen. */
export const SHOPPING_CHECK_WAITING_DELAY_MS = 3000;

export const SHOPPING_CHECK_LOG_KEY_PREFIX = 'shopping_check_log:';

export type ShoppingCheckScope = 'plan' | 'adhoc';

export interface ShoppingCheckEntry {
  scope: ShoppingCheckScope;
  /** meal_plans document id (scope 'plan') or ad-hoc group id (scope 'adhoc'). */
  targetId: string;
  itemId: string;
  checked: boolean;
  /** Date.now() of the tap. */
  at: number;
}

export function shoppingCheckLogKey(uid: string): string {
  return `${SHOPPING_CHECK_LOG_KEY_PREFIX}${uid}`;
}

function isEntry(value: unknown): value is ShoppingCheckEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return (
    (entry.scope === 'plan' || entry.scope === 'adhoc') &&
    typeof entry.targetId === 'string' &&
    entry.targetId.length > 0 &&
    typeof entry.itemId === 'string' &&
    entry.itemId.length > 0 &&
    typeof entry.checked === 'boolean' &&
    typeof entry.at === 'number' &&
    Number.isFinite(entry.at)
  );
}

/**
 * Reads a stored payload. Anything unreadable — not JSON, another version, a malformed
 * entry — is skipped, never thrown: a broken log must not break the shopping list.
 */
export function parseShoppingCheckLog(raw: string | null, now: number): ShoppingCheckEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { v?: unknown; entries?: unknown };
    if (!parsed || parsed.v !== SHOPPING_CHECK_LOG_VERSION || !Array.isArray(parsed.entries)) return [];
    return parsed.entries
      .filter(isEntry)
      .filter(entry => Math.abs(now - entry.at) < SHOPPING_CHECK_LOG_TTL_MS)
      .map(({ scope, targetId, itemId, checked, at }) => ({ scope, targetId, itemId, checked, at }));
  } catch {
    return [];
  }
}

export function serializeShoppingCheckLog(entries: ShoppingCheckEntry[]): string {
  return JSON.stringify({ v: SHOPPING_CHECK_LOG_VERSION, entries });
}

function isSameItem(a: ShoppingCheckEntry, b: ShoppingCheckEntry): boolean {
  return a.scope === b.scope && a.targetId === b.targetId && a.itemId === b.itemId;
}

/** Identity of one tap: same item, same value, same time. */
export function shoppingCheckEntryKey(entry: ShoppingCheckEntry): string {
  return `${entry.scope}|${entry.targetId}|${entry.itemId}|${entry.checked ? 1 : 0}|${entry.at}`;
}

/** Adds taps: the latest tap per item replaces any earlier one; the oldest entries go past the cap. */
export function recordShoppingCheckEntries(
  log: ShoppingCheckEntry[],
  added: ShoppingCheckEntry[]
): ShoppingCheckEntry[] {
  if (added.length === 0) return log;
  const latest = added.filter((entry, index) => !added.slice(index + 1).some(later => isSameItem(entry, later)));
  const next = [...log.filter(entry => !latest.some(tap => isSameItem(entry, tap))), ...latest];
  return next.length > SHOPPING_CHECK_LOG_MAX_ENTRIES
    ? next.slice(next.length - SHOPPING_CHECK_LOG_MAX_ENTRIES)
    : next;
}

/**
 * Removes acknowledged taps — compare-and-delete: an entry goes only if it is still the
 * SAME tap. A newer tap on the same item, recorded while the old write was in flight,
 * stays. Same reference when nothing is removed.
 */
export function settleShoppingCheckEntries(
  log: ShoppingCheckEntry[],
  settled: ShoppingCheckEntry[]
): ShoppingCheckEntry[] {
  if (settled.length === 0) return log;
  const keys = new Set(settled.map(shoppingCheckEntryKey));
  const next = log.filter(entry => !keys.has(shoppingCheckEntryKey(entry)));
  return next.length === log.length ? log : next;
}

/** The entries a plan operation must log before its write: only check marks. */
export function planOpCheckEntries(planId: string, op: PlanShoppingOp, at: number): ShoppingCheckEntry[] {
  if (op.kind !== 'set-checked') return [];
  return op.ids
    .filter((id, index) => op.ids.indexOf(id) === index)
    .map(itemId => ({ scope: 'plan' as const, targetId: planId, itemId, checked: op.checked, at }));
}

/**
 * The entries an ad-hoc operation must log before its transaction: only check marks.
 * `list` is the list ON SCREEN (pending checks applied), so «Azzera spunti» also
 * un-checks an item whose check is itself still waiting in the log.
 */
export function adHocOpCheckEntries(
  list: AdHocShoppingRecipe[],
  op: AdHocShoppingOp,
  at: number
): ShoppingCheckEntry[] {
  if (op.kind === 'set-checked') {
    const exists = list.some(group => group.id === op.groupId && group.items.some(item => item.id === op.itemId));
    return exists
      ? [{ scope: 'adhoc', targetId: op.groupId, itemId: op.itemId, checked: op.checked, at }]
      : [];
  }
  if (op.kind === 'clear-checks') {
    return list.flatMap(group =>
      group.items
        .filter(item => item.checked)
        .map(item => ({ scope: 'adhoc' as const, targetId: group.id, itemId: item.id, checked: false, at }))
    );
  }
  return [];
}

/** Plan check marks as they must look on screen: the server's ids plus the waiting taps on that plan. */
export function overlayPlanCheckedIds(
  checkedIds: string[],
  planId: string,
  entries: ShoppingCheckEntry[]
): string[] {
  let result = checkedIds;
  for (const entry of entries) {
    if (entry.scope !== 'plan' || entry.targetId !== planId) continue;
    const has = result.includes(entry.itemId);
    if (entry.checked && !has) result = [...result, entry.itemId];
    if (!entry.checked && has) result = result.filter(id => id !== entry.itemId);
  }
  return result;
}

/**
 * Applies the waiting ad-hoc taps to a list: for the screen, and inside the replay
 * transaction (on the server's list). A group or item that no longer exists is skipped.
 * Same reference when nothing changes.
 */
export function applyShoppingChecksToAdHoc(
  list: AdHocShoppingRecipe[],
  entries: ShoppingCheckEntry[]
): AdHocShoppingRecipe[] {
  return entries.reduce(
    (acc, entry) => (entry.scope === 'adhoc' ? setAdHocItemChecked(acc, entry.targetId, entry.itemId, entry.checked) : acc),
    list
  );
}

export interface PlanCheckBatch {
  planId: string;
  checked: boolean;
  ids: string[];
  entries: ShoppingCheckEntry[];
}

/** Plan entries grouped into one write per (plan, value), in log order. */
export function planCheckBatches(entries: ShoppingCheckEntry[]): PlanCheckBatch[] {
  const batches: PlanCheckBatch[] = [];
  for (const entry of entries) {
    if (entry.scope !== 'plan') continue;
    let batch = batches.find(b => b.planId === entry.targetId && b.checked === entry.checked);
    if (!batch) {
      batch = { planId: entry.targetId, checked: entry.checked, ids: [], entries: [] };
      batches.push(batch);
    }
    if (!batch.ids.includes(entry.itemId)) batch.ids.push(entry.itemId);
    batch.entries.push(entry);
  }
  return batches;
}

/**
 * The plan entries whose value differs from the server's stored check marks: only those
 * are written. An entry the server already has (its write landed before the app was
 * closed, or another phone made the same check) is settled without a write, so the
 * quantity recorded with that check and its "already in the pantry" mark stay.
 */
export function planEntriesToWrite(
  entries: ShoppingCheckEntry[],
  serverCheckedIds: readonly string[]
): ShoppingCheckEntry[] {
  return entries.filter(entry => serverCheckedIds.includes(entry.itemId) !== entry.checked);
}

/**
 * What a failed replay does with its entries. 'drop': the target is gone or refused for
 * good (deleted plan, someone else's plan, a malformed request) — retrying would fail
 * forever. 'keep': no network, a timeout, transaction contention (failed-precondition,
 * aborted: the SDK retried and gave up) or anything unknown — the next trigger or app
 * start retries, and the age limit ends it.
 */
export function replayErrorAction(error: unknown): 'drop' | 'keep' {
  const code = error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : '';
  return code === 'permission-denied' || code === 'not-found' || code === 'invalid-argument' ? 'drop' : 'keep';
}

/**
 * How many taps have been unconfirmed at least `delayMs` (the on-screen notice). A tap
 * dated in the future (the clock moved back after it) counts at once.
 */
export function waitingShoppingCheckCount(entries: ShoppingCheckEntry[], now: number, delayMs: number): number {
  return entries.filter(entry => entry.at > now || now - entry.at >= delayMs).length;
}

/** Milliseconds until the next tap crosses `delayMs`, or null when none is still under it. */
export function nextWaitingChangeMs(entries: ShoppingCheckEntry[], now: number, delayMs: number): number | null {
  let next: number | null = null;
  for (const entry of entries) {
    if (entry.at > now) continue;
    const left = entry.at + delayMs - now;
    if (left > 0 && (next === null || left < next)) next = left;
  }
  return next;
}
```

### 4.3 Store and replay — `src/lib/firebase/shopping-check-log-store.ts` (new)

Complete code, same planning-session run (fake `window.localStorage`; `setMealPlanShoppingChecked` stubbed with
23's four-parameter signature, `getMealPlan` with today's `meal-plans.ts:61` signature; `mutateAdHocShoppingList`
with 06's).

```ts
import { getMealPlan, setMealPlanShoppingChecked } from '@/lib/firebase/meal-plans';
import { mutateAdHocShoppingList } from '@/lib/firebase/shopping-adhoc';
import {
  SHOPPING_CHECK_LOG_KEY_PREFIX,
  applyShoppingChecksToAdHoc,
  parseShoppingCheckLog,
  planCheckBatches,
  planEntriesToWrite,
  recordShoppingCheckEntries,
  replayErrorAction,
  serializeShoppingCheckLog,
  settleShoppingCheckEntries,
  shoppingCheckEntryKey,
  shoppingCheckLogKey,
  type PlanCheckBatch,
  type ShoppingCheckEntry,
} from '@/lib/utils/shopping-check-log';

/**
 * The device's shopping check log: localStorage store + replay.
 *
 * FLOW: the shopping list records a check here BEFORE its Firestore write
 * (recordShoppingChecks) and settles it when the server acknowledged
 * (settleShoppingChecks). An ad-hoc transaction that failed for lack of network
 * releases its entries (releaseShoppingChecks): they stay stored, and the next replay
 * sends them. replayShoppingCheckLog runs at app start, on 'online' and when the page
 * becomes visible again (useShoppingCheckLogReplay).
 *
 * IN FLIGHT: entries whose write is running in THIS page are kept in memory and skipped
 * by the replay, so a replay never doubles a write the SDK is already sending. A reload
 * empties both the set and the SDK queue together: everything left in storage is then
 * fair game for the replay.
 *
 * Storage errors (private mode, quota) are swallowed: the list then behaves as without
 * the log, and recordShoppingChecks reports it so the caller does not count on it.
 */

const EMPTY: ShoppingCheckEntry[] = [];
const listeners = new Set<() => void>();
const inFlight = new Set<string>();
let snapshot: { uid: string; raw: string | null; entries: ShoppingCheckEntry[] } | null = null;

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function readRaw(uid: string): string | null {
  try {
    return storage()?.getItem(shoppingCheckLogKey(uid)) ?? null;
  } catch {
    return null;
  }
}

function notify(): void {
  for (const listener of [...listeners]) listener();
}

/** Writes the entries (removes the key when empty). false when storage refused. */
function writeEntries(uid: string, entries: ShoppingCheckEntry[]): boolean {
  const store = storage();
  let ok = store !== null;
  try {
    if (entries.length === 0) store?.removeItem(shoppingCheckLogKey(uid));
    else store?.setItem(shoppingCheckLogKey(uid), serializeShoppingCheckLog(entries));
  } catch {
    ok = false;
  }
  snapshot = null;
  notify();
  return ok;
}

/** The stored entries of `uid`, expired ones excluded. Stable reference until the log changes. */
export function readShoppingCheckLog(uid: string): ShoppingCheckEntry[] {
  const raw = readRaw(uid);
  if (snapshot && snapshot.uid === uid && snapshot.raw === raw) return snapshot.entries;
  const entries = raw ? parseShoppingCheckLog(raw, Date.now()) : EMPTY;
  snapshot = { uid, raw, entries };
  return entries;
}

export function subscribeShoppingCheckLog(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Stores taps before their write and marks them in flight.
 *
 * @returns false when the log could not be stored (the taps then survive only as long as the page)
 */
export function recordShoppingChecks(uid: string, entries: ShoppingCheckEntry[]): boolean {
  if (entries.length === 0) return true;
  for (const entry of entries) inFlight.add(shoppingCheckEntryKey(entry));
  return writeEntries(uid, recordShoppingCheckEntries(readShoppingCheckLog(uid), entries));
}

/** The server acknowledged these taps (or refused them for good): they leave the log. */
export function settleShoppingChecks(uid: string, entries: ShoppingCheckEntry[]): void {
  if (entries.length === 0) return;
  for (const entry of entries) inFlight.delete(shoppingCheckEntryKey(entry));
  const current = readShoppingCheckLog(uid);
  const next = settleShoppingCheckEntries(current, entries);
  if (next !== current) writeEntries(uid, next);
}

/** The write failed for lack of network: the taps stay stored and the next replay sends them. */
export function releaseShoppingChecks(_uid: string, entries: ShoppingCheckEntry[]): void {
  for (const entry of entries) inFlight.delete(shoppingCheckEntryKey(entry));
  notify();
}

/** Sign-out: removes the log of EVERY account on this device. */
export function clearShoppingCheckLogs(): void {
  const store = storage();
  try {
    if (store) {
      const keys: string[] = [];
      for (let index = 0; index < store.length; index += 1) {
        const key = store.key(index);
        if (key?.startsWith(SHOPPING_CHECK_LOG_KEY_PREFIX)) keys.push(key);
      }
      for (const key of keys) store.removeItem(key);
    }
  } catch {
    // Storage unavailable: nothing was stored either.
  }
  inFlight.clear();
  snapshot = null;
  notify();
}

export interface ShoppingCheckReplayResult {
  /** Plan ids that received at least one acknowledged check. */
  planIds: string[];
  /** true when the ad-hoc transaction committed. */
  adHocWritten: boolean;
  dropped: number;
  kept: number;
}

/** The entries still stored as they are: a newer tap on the same item replaced the older one. */
function liveEntries(uid: string, entries: ShoppingCheckEntry[]): ShoppingCheckEntry[] {
  const live = new Set(readShoppingCheckLog(uid).map(shoppingCheckEntryKey));
  return entries.filter(entry => live.has(shoppingCheckEntryKey(entry)));
}

function failBatch(
  uid: string,
  entries: ShoppingCheckEntry[],
  error: unknown,
  result: ShoppingCheckReplayResult
): void {
  if (replayErrorAction(error) === 'drop') {
    settleShoppingChecks(uid, entries);
    result.dropped += entries.length;
  } else {
    releaseShoppingChecks(uid, entries);
    result.kept += entries.length;
  }
}

async function replayPlanBatch(uid: string, batch: PlanCheckBatch, result: ShoppingCheckReplayResult): Promise<void> {
  try {
    // Server read first: a deleted plan or someone else's plan is never written (the read
    // is refused or finds nothing), and an item already at its value is not rewritten.
    const plan = await getMealPlan(batch.planId, uid);
    if (plan === null) {
      settleShoppingChecks(uid, batch.entries);
      result.dropped += batch.entries.length;
      return;
    }
    // No await from here to the write: a tap made during the read either replaced its entry
    // (not live: the newer tap's own write carries the newer value) or is issued after this
    // write, and the SDK sends writes in issue order. An item another phone unticked after
    // the offline tap is checked again: on the same item the later arrival wins.
    const toWrite = planEntriesToWrite(liveEntries(uid, batch.entries), plan.shoppingCheckedIds ?? []);
    settleShoppingChecks(uid, batch.entries.filter(entry => !toWrite.includes(entry)));
    if (toWrite.length === 0) return;
    // No quantity: the device keeps check marks only, so a replayed check carries none.
    await setMealPlanShoppingChecked(batch.planId, toWrite.map(entry => entry.itemId), batch.checked, {});
    settleShoppingChecks(uid, toWrite);
    if (!result.planIds.includes(batch.planId)) result.planIds.push(batch.planId);
  } catch (error) {
    failBatch(uid, batch.entries, error, result);
  }
}

async function replayAdHoc(
  uid: string,
  entries: ShoppingCheckEntry[],
  result: ShoppingCheckReplayResult
): Promise<void> {
  try {
    // Re-read at every attempt: a tap made since the replay started replaced its entry,
    // and the newer tap's own transaction carries the newer value. An item already at its
    // value is left as it is (its "already in the pantry" mark included).
    await mutateAdHocShoppingList(uid, list => applyShoppingChecksToAdHoc(list, liveEntries(uid, entries)));
    settleShoppingChecks(uid, entries);
    result.adHocWritten = true;
  } catch (error) {
    failBatch(uid, entries, error, result);
  }
}

/**
 * Sends every stored tap not already in flight: per (plan, value) a server read, then one
 * write of the items whose value differs; one transaction for all ad-hoc taps. Never rejects.
 *
 * The only write to the shopping fields that runs outside a user gesture besides the
 * one-shot localStorage merge (see the PERSISTENCE comment in useShoppingList): it sends
 * only checks the user made, and with nothing stored it reads and writes nothing.
 */
export async function replayShoppingCheckLog(uid: string): Promise<ShoppingCheckReplayResult> {
  const result: ShoppingCheckReplayResult = { planIds: [], adHocWritten: false, dropped: 0, kept: 0 };
  const pending = readShoppingCheckLog(uid).filter(entry => !inFlight.has(shoppingCheckEntryKey(entry)));
  if (pending.length === 0) return result;
  for (const entry of pending) inFlight.add(shoppingCheckEntryKey(entry));

  const tasks = planCheckBatches(pending).map(batch => replayPlanBatch(uid, batch, result));
  const adHoc = pending.filter(entry => entry.scope === 'adhoc');
  if (adHoc.length > 0) tasks.push(replayAdHoc(uid, adHoc, result));
  await Promise.all(tasks);
  return result;
}
```

### 4.4 Hooks — `src/lib/hooks/useShoppingCheckLog.ts` (new)

Complete code, type-checked in the planning session against the repo's `useAuth`, React and React Query types
(`adHocShoppingQueryKey` stubbed with spec 07's signature).

```ts
'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/hooks/useAuth';
import { adHocShoppingQueryKey } from '@/lib/hooks/useAddToAdHocShoppingList';
import {
  readShoppingCheckLog,
  replayShoppingCheckLog,
  subscribeShoppingCheckLog,
} from '@/lib/firebase/shopping-check-log-store';
import {
  SHOPPING_CHECK_WAITING_DELAY_MS,
  nextWaitingChangeMs,
  waitingShoppingCheckCount,
  type ShoppingCheckEntry,
} from '@/lib/utils/shopping-check-log';

const NO_ENTRIES: ShoppingCheckEntry[] = [];

/** The check marks of `uid` still waiting for the server (stored on this device). */
export function usePendingShoppingChecks(uid: string | null | undefined): ShoppingCheckEntry[] {
  return useSyncExternalStore(
    subscribeShoppingCheckLog,
    () => (uid ? readShoppingCheckLog(uid) : NO_ENTRIES),
    () => NO_ENTRIES
  );
}

/**
 * How many of `entries` have waited at least SHOPPING_CHECK_WAITING_DELAY_MS. A tap
 * acknowledged within that delay (the normal online case) never shows a notice.
 */
export function useWaitingShoppingCheckCount(entries: ShoppingCheckEntry[]): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const wait = nextWaitingChangeMs(entries, Date.now(), SHOPPING_CHECK_WAITING_DELAY_MS);
    if (wait === null) return;
    const timer = setTimeout(() => setTick(value => value + 1), wait);
    return () => clearTimeout(timer);
  }, [entries, tick]);
  // tick re-runs the count once the next entry crosses the delay.
  return useMemo(
    () => waitingShoppingCheckCount(entries, Date.now(), SHOPPING_CHECK_WAITING_DELAY_MS),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entries, tick]
  );
}

/**
 * Sends the check marks left on this device by an app closed without signal.
 *
 * Mounted ONCE, in the dashboard layout: the replay must not wait for the user to open
 * the shopping list. Runs when the user is known, on 'online' and when the page becomes
 * visible again (a phone back from the background). Skipped while the browser says it is
 * offline; the store skips what this page is already sending.
 */
export function useShoppingCheckLogReplay(): void {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const uid = user?.uid ?? null;

  useEffect(() => {
    if (!uid) return;
    const run = () => {
      if (navigator.onLine === false) return;
      void replayShoppingCheckLog(uid).then(result => {
        if (result.planIds.length > 0) void queryClient.invalidateQueries({ queryKey: ['shoppingList', uid] });
        if (result.adHocWritten) void queryClient.invalidateQueries({ queryKey: adHocShoppingQueryKey(uid) });
      });
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') run();
    };
    run();
    window.addEventListener('online', run);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('online', run);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [uid, queryClient]);
}
```

### 4.5 `src/lib/hooks/useShoppingList.ts` — on top of the code left by 06, 19, 20, 22, 23, 27 and 28

Signature unchanged: `useShoppingList(weekStartDate: string): UseShoppingListReturn`, with ONE additive
field: `pendingCheckCount: number` (taps unconfirmed ≥ 3 s, all plans and groups).

New imports: `isOfflineError` (`@/lib/firebase/server-read`, spec 27); `readShoppingCheckLog`,
`recordShoppingChecks`, `releaseShoppingChecks`, `settleShoppingChecks` (§ 4.3);
`usePendingShoppingChecks`, `useWaitingShoppingCheckCount` (§ 4.4); `planOpCheckEntries`,
`adHocOpCheckEntries`, `overlayPlanCheckedIds`, `applyShoppingChecksToAdHoc` (§ 4.2).

Shown state. The log overlays the STORED state; everything derived from it stays as 19, 20, 22 and 23
left it:

```ts
const pendingChecks = usePendingShoppingChecks(user?.uid);
const pendingCheckCount = useWaitingShoppingCheckCount(pendingChecks);
// Server check ids + taps still waiting in the device log. 19's dual read and 23's
// checkedEarlierQuantities subtraction are computed on top of this set, unchanged.
const storedCheckedIds = useMemo(
  () => new Set(data ? overlayPlanCheckedIds(shoppingState.checkedIds, data.planId, pendingChecks) : shoppingState.checkedIds),
  [data, shoppingState.checkedIds, pendingChecks]
);
// The ad-hoc list as read from the query, with the waiting taps applied; every reader of the
// list in the hook (20's trivial filter, 22's cooked groups, 23's allocation, progress,
// pantryOwnedIds, pantryInfoById, the returned adHocRecipes) reads this one.
const shownAdHoc = useMemo(() => applyShoppingChecksToAdHoc(adHocRecipes, pendingChecks), [adHocRecipes, pendingChecks]);
```

`storedCheckedIds` is 19's memo (today `new Set(shoppingState.checkedIds)`), body replaced as above. The
exposed `checkedIds` stays `effectivePlanItemIds(planItemIds, legacyIdsByItemId, storedCheckedIds,
isPlanItemChecked)` minus 23's `checkedEarlierQuantities` keys. A week without a plan (`data === null`)
has no overlay: its state lives in `shopping_list:{uid}:{week}` already.

`commitPlanOp` (06) — inside the `current !== null` branch, around the write:

```ts
const uid = user.uid;
const planId = current.planId;
const logged = planOpCheckEntries(planId, op, Date.now());
recordShoppingChecks(uid, logged);              // BEFORE the write: an app closed offline keeps the tap
const write = writePlanShoppingOp(planId, op);  // 06's helper; 23's quantities and 28's trackWrite inside
// …
  try {
    await write;
    settleShoppingChecks(uid, logged);
    // … 06 unchanged
  } catch {
    settleShoppingChecks(uid, logged);          // refused for good (deleted plan): never replayed
    // … 06 rollback, toast, invalidate unchanged
  }
```

`commitAdHocOp` (06, in the shape 28 leaves: module-level chain `adHocWriteChains`, one
`runGuardedWrite` key per tap, the success and failure bodies in the local `settleAdHoc` and
`failAdHoc`, reached from the early result and from `onLateSettle`) — entry guard, first line of
`settleAdHoc`, branch in `failAdHoc`:

```ts
const before = queryClient.getQueryData<AdHocShoppingRecipe[]>(key);
if (before === undefined) return;
const logged = adHocOpCheckEntries(applyShoppingChecksToAdHoc(before, readShoppingCheckLog(uid)), op, Date.now());
// A tap on a check that exists only in the log changes nothing in the cache but must still be sent.
if (applyAdHocShoppingOp(before, op) === before && logged.length === 0) return;
const durable = logged.length > 0 && recordShoppingChecks(uid, logged);
// … 06 and 28 unchanged: undo, pending count, chain, per-tap key, optimistic setQueryData
const settleAdHoc = async (written: AdHocShoppingRecipe[]) => {
  settleShoppingChecks(uid, logged);            // acknowledged: the taps leave the log
  // … 28 unchanged (drain, adoption of the written list, stall flag)
};
const failAdHoc = (error: unknown) => {
  pendingAdHocWritesRef.current -= 1;
  if (pendingAdHocWritesRef.current === 0) adHocStallNotified = false;
  if (durable && isOfflineError(error)) {
    releaseShoppingChecks(uid, logged);         // no network: kept on screen and in the log, replayed later
    return;
  }
  settleShoppingChecks(uid, logged);
  // … 06 undo, toast, invalidate unchanged
};
```

The early `return` of `failAdHoc` leaves 06's undo, toast and invalidation unrun: the optimistic value
stays in the cache and the overlay keeps showing it. 28's stopwatch is untouched: a tap that waits past
12 s still gets 28's one toast per stall, and its late outcome reaches these same two functions.

Actions read the shown state:
- `toggleItem(id)` keeps 19's body (`isPlanItemChecked` + `planItemIdChange`), fed with the overlaid
  `storedCheckedIds`; 23's `quantities` on the `add` op unchanged. Each resulting `commitPlanOp` logs its
  ids through `planOpCheckEntries` (v1 ids of a legacy untick included).
- `toggleAdHocItem` → `!item.checked` of the item in `shownAdHoc`.
- `clearChecked()` → plan `set-checked false` with `[...new Set([...shoppingState.checkedIds, ...storedCheckedIds])]`
  when that list is not empty; ad-hoc `clear-checks` when any `shownAdHoc` item is checked.

Return: `adHocRecipes` = `shownAdHoc` (after 20's filter, as today), `pendingCheckCount`.

Doc comment, starting from the PERSISTENCE text spec 06 leaves (its list of named exceptions ends «(1) the
one-shot merge of a week's localStorage onto its new plan, only when that key holds state.»): the list
gains «(2) the replay of the device check log (useShoppingCheckLogReplay, mounted in the dashboard
layout): it sends only check marks the user made while their write was unconfirmed, and runs only when
the log holds entries.»; after the list, one sentence: «Check marks are also written ahead to the device
log (shopping-check-log-store.ts) and shown over the server state until acknowledged; the device keeps
check marks only, never a quantity.»

### 4.6 Other surfaces

- `src/app/(dashboard)/layout.tsx` — `DashboardLayout` (`:28`) calls `useShoppingCheckLogReplay()` once.
- `src/app/(dashboard)/lista-spesa/page.tsx` — destructure `pendingCheckCount`; between the week
  navigation (`:138-150`) and the content (`:153`):
  ```tsx
  {pendingCheckCount > 0 && (
    <StatusBanner
      tone="info"
      icon={<CloudOff className="h-5 w-5" />}
      title="Spunte salvate su questo telefono"
      description={pendingCheckCount === 1
        ? "1 spunta non ancora confermata: resta su questo telefono e parte da sola quando c'è segnale, anche se chiudi l'app."
        : `${pendingCheckCount} spunte non ancora confermate: restano su questo telefono e partono da sole quando c'è segnale, anche se chiudi l'app.`}
    />
  )}
  ```
- `src/lib/context/auth-context.tsx` — starting from the `signOut` spec 15 leaves (doc comment and body,
  `:157-163` today; 15 § 4.7). New import `import { clearShoppingCheckLogs } from
  '@/lib/firebase/shopping-check-log-store';`; `signOut` becomes, whole:
  ```tsx
  /**
   * Sign out current user.
   * User state cleared automatically via onAuthStateChanged listener.
   * Device-local work tied to the account leaves first: the recipe-form drafts of this tab and the
   * device log of shopping check marks (it holds plan, group and item ids of the account).
   * No confirmation here: a control that can drop unsaved work asks BEFORE calling signOut
   * (the header's «Logout»).
   */
  const signOut = async () => {
    try {
      clearRecipeDrafts(window.sessionStorage);
    } catch {
      // Storage unavailable (private mode, blocked): no draft can exist.
    }
    // Outside the try: a storage error on the drafts never keeps the check log. It never throws.
    clearShoppingCheckLogs();
    await firebaseSignOut(auth);
  };
  ```
- E2E and tour use 27's `cutFirestore(page)` (`e2e/support/backend.ts`, aborts the whole emulator origin)
  and 27's `openTourWindows` option `afterOpen(page, index)` unchanged; a throwaway script gets the
  context from `page.context()`. No new helper.

### 4.7 Indirect readers (same data elsewhere)

- `ShoppingListContent` / `DepartmentSection` / `ShoppingSection` / `AdHocRecipeGroup`: receive the shown
  values through the same props; no change.
- `AddCheckedToPantrySheet` (via `ShoppingListContent`): a tap still in the log counts as checked and can
  be added to the pantry — consistent with what the screen shows.
- 23's `checkedEarlierQuantities`, `storedIds`: read server fields (`shoppingCheckedQuantities`,
  `shoppingStoredIds`, `storedInPantry`); a waiting tap has no quantity there, so no «Spuntato con…» note
  until a live tap writes one. A replayed check that the server lacked keeps no quantity (D67).
- `useAddToAdHocShoppingList` (07): a re-added group keeps unchanged item ids, so their stored entries
  still apply; a regenerated item's entry becomes a no-op and leaves at the next replay.
- `pianificatore/page.tsx:350-354` (plan delete): stored entries for the deleted plan are dropped by the
  replay (AC6). 08's «Sostituisci piano» keeps the id: decision 13. Planner pages never read the log.
- Spec 28 `NetworkIndicator` / `beforeunload`: count check writes like any list write, replayed ones
  included (decision 12); no code change there.
- 27's startup error banner «Esci»: calls `signOut`, so it clears the log (decision 11).
- Other localStorage keys (`shopping_list:{uid}:{week}`, `shopping_list_view:{uid}`, timers of spec 24):
  untouched by `clearShoppingCheckLogs` (prefix match on `shopping_check_log:` only; Jest pins it).

---

## 5. Constraints and traps

- **Array rewritten from a cached copy** (AGENTS.md:115, extended by 06). Here this means: the replay
  never writes `shoppingCheckedIds` or `adHocShoppingRecipes` from the log or the cache; plan = per-id
  `arrayUnion`/`arrayRemove`, ad-hoc = transaction over the server array.
- **Never persist `undefined`** (CLAUDE.md Firebase). Here this means: replayed values are booleans and
  the ad-hoc change goes through `setAdHocItemChecked`, which writes only `checked`.
- **Ad-hoc checks live in `AdHocShoppingItem.checked`** (AGENTS.md:409). Here this means: the log keys
  ad-hoc entries by group id + item id, never by `shoppingCheckedIds`.
- **No `onSnapshot`** (CLAUDE.md React Query). Here this means: `useSyncExternalStore` listens to the
  in-memory log store, not to Firestore; convergence after a replay is an `invalidateQueries`.
- **Privacy as a feature** (CLAUDE.md Design principles; the planning session rejected IndexedDB for it,
  A1).
  Here this means: the stored value carries no recipe, quantity, pantry entry or free text (a plan row id
  carries the ingredient stem, AC9); sign-out removes it.
- **`enabled: !!user`** (CLAUDE.md). Here this means: the replay hook does nothing until `user` exists.
- **A1 + spec 27 certified reads**. Here this means: nothing is replayed or shown from a list that was
  not read from the server; the overlay sits on server data only.
- **Rule «no fake empty» of spec 27**: the notice is not an error banner; it coexists with
  `QueryStateBanner`.
- **Touch, no hover-only control** (CLAUDE.md). The notice has no control; nothing to hide.
- **Semantic tokens** (CLAUDE.md Theming). Here this means: reuse `StatusBanner` `info`; no new color.
- **Playwright false positives / reload races** (AGENTS.md:112, :122). Here this means: every E2E asserts
  on Firestore with `expect.poll`; closing the page is `page.close()` (kills the in-memory queue), the
  reopening is a NEW page in the same context (localStorage survives, the SDK queue does not).
- **Fixed sleeps** (WORKFLOW § 2 obligation 4). Here this means: no `waitForTimeout`; the 3 s notice is
  awaited with `toBeVisible()`.
- **Spec 06 invariant: custom items immutable**. Untouched: the log never edits a custom item.
- **Gesture rule of spec 06** (adopted rule 12, PERSISTENCE comment, AGENTS row). Here this means: the
  replay is named as exception 2 in both places, with its condition (only when the log holds entries);
  no other code of this spec writes outside a gesture.
- **Spec 28 door scan** (`write-doors.test.ts`: every SDK write in the doors is the direct argument of
  `trackWrite`). Here this means: no write outside the doors; the store calls `setMealPlanShoppingChecked`
  and `mutateAdHocShoppingList`, never `updateDoc`/`runTransaction`.
- **Spec 27 read door** (every read through `readQuery`/`readDoc`). Here this means: the replay reads the
  plan with `getMealPlan`, which goes through `readDoc`; no `getDoc` in the store.
- **Spec 19 dual read**. Here this means: the overlay acts on stored ids (v1 and `k2-`), before
  `effectivePlanItemIds`; a legacy untick logs both ids.

---

## 6. Tests

### 6.1 Jest, pure — `src/lib/utils/shopping-check-log.test.ts` (new)

All run in the planning session (§ 4.2). Mutations marked ✓ were applied there and turned the run red.

| test | asserts | mutation → red |
|---|---|---|
| `parse: round trip keeps only the five fields` | extra `name` dropped | spreading the parsed entry |
| `parse: garbage, other version and malformed entries read as empty` | `[]` / skipped | `v` not checked |
| `parse: entries older than the age limit are dropped` | 24 h boundary | ✓ age filter removed |
| `parse: an entry dated a day or more in the future is dropped` | far future out, near future kept | ✓ past-only age filter |
| `record: the latest tap per item wins` | earlier tap replaced, order kept | ✓ append without dedupe |
| `record: the same id under another plan or scope is another item` | 3 entries | item key without scope |
| `record: the cap drops the oldest` | 500, oldest out | `slice(0, MAX)` |
| `settle: compare-and-delete keeps a newer tap` | same reference; newer removed only by itself | ✓ delete by item |
| `plan op entries: only set-checked, ids deduplicated` | `[]` for other kinds; an op with `quantities: { a: '500 g' }` gives exactly the five keys | logging every op; spreading `op.quantities` into the entry |
| `ad-hoc op entries: set-checked, clear-checks, others none` | one `false` per checked item | ✓ clear-checks not logged |
| `overlay plan: adds, removes, ignores other plans` | same ref when idle | ✓ un-checks ignored |
| `apply to ad-hoc: absolute, missing skipped, idempotent` | other groups by reference; an item already at its value keeps `storedInPantry`, a change removes it | toggle semantics; writing `checked` on an unchanged item |
| `plan batches: one per (plan, value)` | grouping, order | one batch per entry |
| `plan entries to write: only those whose value differs` | server `['a','c']` → `b` true, `c` false; an entry `a` true on a server without `a` is written | returning every entry; ✓ only unticks written |
| `replay error action: gone/refused drop; network, contention and unknown keep` | 3 drop; `failed-precondition`, `aborted`, `unavailable`, an Error without code keep | ✓ `failed-precondition` back in the drop list |
| `waiting count and next change` | 1 waiting, 2000 ms left; a future-dated tap counts at once, no timer | delay ignored |

### 6.2 Jest — `src/lib/firebase/shopping-check-log-store.test.ts` (new)

jsdom `localStorage` (cleared `beforeEach`); `jest.mock('@/lib/firebase/meal-plans')` and
`('@/lib/firebase/shopping-adhoc')`. All run in the planning session.

| test | mutation → red |
|---|---|
| `record before the write, settle after the ack empties the key` | settle not removing the key when empty |
| `the snapshot keeps its reference until the log changes` | re-parse on every read (infinite re-render under `useSyncExternalStore`) |
| `refused storage is reported, nothing thrown` | `setItem` outside try |
| `sign-out clears every account and nothing else` | ✓ clearing one account only; or clearing `shopping_list_view:` |
| `replay skips entries in flight and settles on ack` | ✓ in-flight filter removed |
| `replay passes an empty quantity map` (`setMealPlanShoppingChecked` called with `('P1', ['a','b'], true, {})`) | ✓ a quantity map of its own |
| `replay settles an item the server already has without a write` (`getMealPlan` → `shoppingCheckedIds: ['a']`, entries `a` true, `b` false → no write, key absent) | ✓ server filter removed |
| `replay does not send an entry replaced during the plan read` (untick recorded inside the mocked `getMealPlan`) | ✓ live filter removed |
| `replay drops a deleted plan and someone else's plan, keeps an offline one` (`getMealPlan` → `null`; rejects `permission-denied`; rejects `unavailable`; fourth plan written) | ✓ write on a `null` read |
| `replay applies ad-hoc entries in one transaction on the server list` | building the list from the log |
| `replay does not apply an entry replaced during the transaction` | ✓ no live filter in `mutate` |
| `replay keeps ad-hoc entries offline and sends them next time` | release → settle |
| `replay reads and writes nothing when the log is empty` (`getMealPlan`, `setMealPlanShoppingChecked`, `mutateAdHocShoppingList` never called) | ✓ early return removed and the ad-hoc transaction run unconditionally |
| `replay puts back a check another phone removed after the offline tap` (entry `a` true one minute old, `getMealPlan` → `shoppingCheckedIds: []` → `('P1', ['a'], true, {})`, key absent) | ✓ only unticks written |
| `two concurrent replays never send the same entry` | ✓ (in-flight filter) |

### 6.3 renderHook — `src/lib/hooks/useShoppingList.test.tsx` (06's file, new `describe('device check log')`)

06's setup as 28 leaves it (the real `guarded-write.ts`; every deferred settled before a test ends,
because the chain map and the key map are module state), plus
`jest.mock('@/lib/firebase/server-read', () => ({ isOfflineError: (e) => e?.code === 'unavailable' }))`
and the real store (jsdom localStorage, cleared `beforeEach`). Fixture plan `P1`, item «farina ornitorinco».

| test | asserts | mutation → red |
|---|---|---|
| `logs a check before its write and forgets it once acknowledged` | deferred write: key holds `{plan,P1,id,true}` before resolve, absent after | `recordShoppingChecks` after `await write`; no settle |
| `shows a stored check over the server state` | seeded entry, server without it → `checkedIds.has(id)`, `progress.checked` 1 | overlay removed |
| `keeps an ad-hoc check on screen and in the log when the transaction fails offline` | reject `{code:'unavailable'}` → item checked, no `toast.error`, entry kept | 06 rollback kept for offline |
| `rolls back and forgets an ad-hoc check refused by the server` | reject `{code:'permission-denied'}` → unchecked, one toast, key absent | release on every error |
| `unticks a stored check the server never saw` | entry `i1 true`, cache false → toggle → `mutateAdHocShoppingList` called, entry now false, shown unchecked | 06's early return without the `logged.length` clause |
| `«Azzera spunti» also clears checks still waiting` | plan entry true, server none → `setMealPlanShoppingChecked('P1', [id], false, {})` | clear on cached ids only |
| `does not log a week without plan` | `data === null` → no `shopping_check_log:` key | logging in the null branch |
| `does not log what is not a check` | `addCustomItem`, `togglePantryIncluded` → no key | `planOpCheckEntries` logging every kind |
| `a stored check on a legacy row counts as checked` | server `shoppingCheckedIds: [v1 id]`, empty log → `checkedIds.has(k2 id)` | `checkedIds = new Set(overlay…)` replacing 19's `effectivePlanItemIds` |
| `a waiting untick of a legacy row shows it unchecked` | server `[v1 id]`, log `k2 id false`, `v1 id false` → `checkedIds.has(k2 id)` false | overlay applied after `effectivePlanItemIds` instead of on the stored set |

### 6.4 renderHook — `src/lib/hooks/useShoppingCheckLog.test.tsx` (new)

Mocks: `@/lib/hooks/useAuth`, `@/lib/firebase/shopping-check-log-store` (`replayShoppingCheckLog` resolves
`{ planIds: ['P1'], adHocWritten: true, dropped: 0, kept: 0 }`), a real `QueryClient` with a spy on
`invalidateQueries`.

| test | mutation → red |
|---|---|
| `replays at start when signed in and refreshes both lists` (keys `['shoppingList', uid]`, `['adHocShopping', uid]`) | no invalidation |
| `replays again on 'online' and when the page is visible again` | a listener missing |
| `does nothing while the browser says offline` (`navigator.onLine` false, then `online` with true → one call) | guard removed |
| `does nothing without a user` | guard removed |
| `useWaitingShoppingCheckCount counts a tap only after 3 s` (fake timers: 0 at 2999 ms, 1 at 3000 ms) | delay ignored |

### 6.4b Jest — 26's `src/app/(dashboard)/lista-spesa/page.test.tsx` (as 27 leaves it), one new test

Its `useShoppingList` mock gains `pendingCheckCount: 0` (every existing test runs with it).

| test | asserts | mutation → red |
|---|---|---|
| `should say how many checks wait on this phone` | `pendingCheckCount: 2` → «Spunte salvate su questo telefono» and «2 spunte non ancora confermate» visible; with `0` both absent; with `1` «1 spunta non ancora confermata» | the banner rendered unconditionally; the plural text for one |

### 6.5 Jest — 13's `src/lib/context/auth-context.test.tsx` (as 15 and 27 leave it), two new tests

Adds `jest.mock('@/lib/firebase/shopping-check-log-store', () => ({ clearShoppingCheckLogs: jest.fn() }))`
to the file's mocks; 15's setup (jsdom `sessionStorage`, the `firebase/auth` `signOut` mock 13 declares)
unchanged, and 15's «should remove the recipe drafts before signing out» stays as 15 writes it.

| test | asserts | mutation → red |
|---|---|---|
| `should remove the recipe drafts and the shopping check logs before signing out` | `sessionStorage` seeded with `recipe-draft:u1:new`; the `firebase/auth` `signOut` mock, when called, records `sessionStorage.getItem('recipe-draft:u1:new')` and `clearShoppingCheckLogs.mock.calls.length` → recorded draft `null`, recorded count 1, `firebase/auth` `signOut` called once | either clear removed; either clear moved after `await firebaseSignOut(auth)` |
| `should remove the shopping check logs even when session storage throws` | `jest.spyOn(window, 'sessionStorage', 'get')` throws → `signOut()` resolves, `clearShoppingCheckLogs` called once, `firebase/auth` `signOut` called once | `clearShoppingCheckLogs()` moved inside 15's `try` after `clearRecipeDrafts` |

### 6.6 E2E — `e2e/shopping-check-log.spec.ts` (new)

`beforeAll`: user «registro», recipe «Sformato fenicottero» (farina fenicottero 500 g, ornitorinco 30 g,
pane airone 1, servings 2); a second user «intruso» with its own plan. `beforeEach`: `deleteMealPlansOf`
(06), `seedPlanWithMondayLunch`, `seedAdHocGroups` (06) with G1 «Torta gru» (`i-a1` «Burro gru», `i-a2`
«Uova gru», none checked). Log read with `page.evaluate` on `shopping_check_log:${uid}`; plan row ids read
from the log, never computed in the spec. Network cut with 27's `cutFirestore(page)`; the cut dies with the
closed page, so no restore call follows `page.close()`; reopening is a new page of the same context.

| test | steps → assertions | mutation → red |
|---|---|---|
| `a check made without network survives closing the app` | list loaded → `cutFirestore(page)` → tick «Farina fenicottero», «Burro gru» → notice «Spunte salvate su questo telefono» visible → log has 2 entries → `page.close()` → Admin: farina id absent, `i-a1.checked` false → NEW page `goto('/ricette')` → poll: farina id present, `i-a1.checked` true; log key null | log written only on failure; replay hook on the list page only; no notice |
| `the replay keeps a check made on another phone` | cut → tick farina → close → a second browser context (the other phone, signed in, online) ticks «Pane airone» → Admin: pane id present → new page in the first context → poll: farina and pane ids both present | replay writing the whole array |
| `a check on a plan deleted meanwhile creates nothing and leaves the log` | cut → tick → close → Admin deletes the plan → new page → poll: no `meal_plans` doc for the user; log key null | replay writing with `setDoc(…, {merge:true})` instead of reading first (ghost doc); `permission-denied` kept |
| `a stored check for another user's plan is refused and dropped` | `addInitScript` (once, sessionStorage guard) seeds entries for the own plan and the intruder's plan, item id `k2-prova` → `goto('/ricette')` → poll: own plan has `k2-prova`, intruder plan `updateTime` unchanged, log key null | one `writeBatch` for all plans (own entry lost); refusal kept forever |
| `signing out removes the log` | cut → tick → log has 1 entry → «Logout» → `/login` → log key null → close → Admin: farina absent | no clear in `signOut` |
| `with an empty log a visit without gestures writes nothing` | Admin reads the `updateTime` of the plan and of `users/{uid}`; log key null → `goto('/ricette')`, then the list, rows visible; `context.setOffline(true)` then `false` (fires `online`); a new page of the same context on `/ricette` (start trigger again); `page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))` (the page is visible, so the replay trigger runs) → with the observation of 06's `a visit without gestures leaves both documents untouched`: both `updateTime` equal, log key still null | regression guard: this E2E pins that no write reaches the server on any trigger; the mutation proof of the empty-log return is Jest store `replay reads and writes nothing when the log is empty` (with an empty log the ad-hoc transaction returns the same list and 06's door writes nothing, so only the store test sees it run) |

---

## 7. Guided verification

Emulators + `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true npm run dev`; throwaway scripts in `e2e/scratch/`, users
and seeds from `e2e/support/backend.ts`; decoy words *fenicottero, ornitorinco, gru, airone*. Expected
outcome first. No mirror, by the rule's own reason: the data this spec reads besides the empty log are
legacy list shapes, and they are reproduced exactly by an invented fixture in phase C(5) (WORKFLOW.md:268-271
asks for the mirror when a test touches pre-existing data whose shapes are not known; here they are
listed by 19 and 23).

- **A — Invarianza.** Expected: 06's and 07's list E2E files green unchanged (06's «a visit without
  gestures leaves both documents untouched» included: its log is empty); online, a tick leaves no
  `shopping_check_log:` key once its write is acknowledged (scratch polls `localStorage` after 10 ticks:
  key absent) and the notice never appears.
- **B — Cambio di contesto.** Expected: on the dev server, with the Firestore origin cut, one tick creates
  the key with exactly one entry — the served bundle is the new one.
- **C — Comportamento nuovo.** Expected: the six E2E green on `--dev`; then scratch cases: (1) ad-hoc
  tick with the origin cut → entry kept, the tick still on screen after the transaction gives up (time
  from tap to release measured and recorded; expected ≈ 5-12 s); (2) same page, `context.setOffline(true)`
  then `false` → the `online` replay lands the ad-hoc tick without reload; (3) two tabs of one context
  reopened together → `users/{uid}` `updateTime` changes once for the ad-hoc replay (the second
  transaction finds nothing to change); (4) every stored entry has exactly the keys `scope, targetId, itemId,
  checked, at`, and the value contains neither the recipe title «Sformato» nor «500» nor «Torta» (AC9; the
  plan row id carries the ingredient stem, by design); (5) legacy fixture: a plan with `shoppingCheckedIds:
  ['farin-fenicotter']` (the v1 id) and no `shoppingCheckedQuantities`, plus an ad-hoc group without
  `storedInPantry` → the row shows checked; untick it with the origin cut → the log holds the `k2-` id and
  the v1 id, both `false` → close, reopen → `shoppingCheckedIds` holds neither, the row shows unchecked.
- **D — Sotto la UI.** Expected: a hand-written `shopping_check_log:{uid}` with `{"v":2,…}` and one with
  invalid JSON: the app loads, the list works, the next tick overwrites the key with a valid `v:1` payload.
- **E — Casi negativi.** Expected: the pair of AC7 (own plan entry lands, the intruder plan's entry is
  refused with its `updateTime` unchanged, the entry dropped) — already the E2E; repeated on `--dev`.
- **F — Giro guidato** (at the owner's go, before the commit). A scratch script imports `openTourWindows`
  with `width: 390` and 27's `afterOpen(page, index)`, which waits for the rows, cuts the Firestore origin
  with the same pattern as 27's `cutFirestore` (host read from `e2e/support/demo-project.mjs`; the route
  stays on the page across reloads) and ticks «Farina fenicottero» and «Burro gru». Closed by the agent
  after each OK.
  1. Light theme: the two ticks are on, the notice says how many ticks wait and that they leave by
     themselves even closing the app; no red toast. Bug: a reverted tick, an error toast, a notice that
     alarms or is unclear.
  2. Same in dark mode (`afterOpen` also runs `page.emulateMedia({ colorScheme: 'dark' })`). Bug: notice
     unreadable or off-palette.
  3. «Reopening»: `afterOpen` ticks, reloads with the origin cut (the queue dies, as when the app is
     swiped away), removes the route and reloads again: the ticks are there and the notice is gone.
     Bug: a missing tick or a notice that stays.
  Not covered: a real phone in airplane mode with the installed app killed by the system (owner step in
  § 8), two real phones (asserted by E2E).
- **G — Ripristino.** Windows closed with `--chiudi`, fixture users and documents deleted, scratch scripts
  deleted, `node ~/.claude/processi-collaudo.mjs` count zero, outcome recorded in
  `doc/guide/guided-testing.md` and as one «Guided tests closed» line in CLAUDE.md.

---

## 8. Rollout

- Firestore rules and indexes: none. Environment variables: none. Order: code only.
- A tab still on the old bundle neither writes nor replays a log; nothing to migrate.
- Owner-only steps:
  1. After the Vercel deploy, reload the app on each phone. Expected: nothing changes on screen.
  2. On the phone, list open with a plan: airplane mode on, tick two items, swipe the app away, airplane
     mode off, reopen the app (any page), then open the list. Expected: the two ticks are there; on the
     PC, after reopening the list, the same ticks.
  3. Optional, same as 2 on a «Voglio preparare questo» group. Expected: the tick does not revert while
     offline; the notice «Spunte salvate su questo telefono» appears after a few seconds.
- Closing measure: `npm run test:e2e` whole run green with the new file (+6 tests), its line remeasured in
  WORKFLOW.md § 3; owner step 2 reported as seen; guided test recorded in CLAUDE.md and the guide.

---

## 9. Documentation

| document | change | net delta (est.) |
|---|---|---|
| AGENTS.md | Row «Shopping list persistence = per-item operations», starting from the text spec 06 leaves: in its fix cell, the numbered list of writes outside a gesture «(1) one-shot localStorage merge, only when the week's key holds state» gains «; (2) replay of the device check log, only checks the user made while their write was unconfirmed, only when the log holds entries» (+130); the same fix cell gains «a check mark is also written ahead to the device log (`shopping-check-log-store.ts`: ids, value, time, no quantity; removed on ack; replayed at start/online/visible after a server read that skips items already at their value; offline ad-hoc checks are kept, not rolled back)» (+330). Bullet `:403` of «Shopping List — Derived View», starting from the text spec 06 leaves (06 drops its debounce sentence and keeps «localStorage fallback only if no plan exists for that week.»): that sentence → «On the device: the state of a week without plan and the check log (`shopping_check_log:{uid}`, check marks only), nothing else; sign-out clears the log.» (+150, −60). Bullet `:409` «Global checked state» (no earlier spec of the series rewrites it): «; a check made offline stays on screen and is replayed» appended (+60). | **≈ +610** |
| CLAUDE.md — outside the two blocks | Project Overview shopping bullet: «; ticks made without signal are kept on the device (check marks only) and sent at the next start» (+90). Firebase section, after 06's per-item bullet: «Shopping check marks are written ahead to `shopping_check_log:{uid}` and replayed by `useShoppingCheckLogReplay` in the dashboard layout; never a recipe, a quantity or free text there» (+180). | **≈ +270** (≤ 450) |
| CLAUDE.md — «Recent Changes» | This spec's dated entry REPLACES the one present (one entry only): ticks made without signal kept on the device and sent at the next start, check marks only (D45, D67), sign-out clears them. | the session measures new entry − replaced entry |
| CLAUDE.md — «Guided tests closed» | One line for this guided test added; the oldest line the block holds at that moment removed (the block keeps the latest 8; the full record stays in `doc/guide/guided-testing.md`). | ≈ 0 |
| WORKFLOW.md § 3 | `Browser tests:` line remeasured (count and wall time). | **±10** (ceiling 12,000) |
| doc/guide/guided-testing.md | One line added to 27's «Lie-fi pattern (`cutFirestore`…)» trap: «to simulate an app swiped away, close with `page.close()` and reopen in a new page of the same context: localStorage survives, the SDK queue does not». Record entry of this guided test. | **≈ +700** |
| README.md | «Checkboxes» bullet: add «— ticks made without signal are kept on your phone and saved when the connection returns, even if you close the app». | **≈ +120** |
| Draft Release Temp.md | New Features: «Added offline check-off: items you tick at the supermarket without signal stay ticked and are saved as soon as the connection returns, even if you close the app meanwhile.» | **≈ +190** |
| code comments | `useShoppingList.ts` PERSISTENCE doc (§ 4.5, exception 2), store and pure module headers (§ 4.2-4.3), `auth-context.tsx` `signOut` doc (§ 4.6). | n/a |
| DESIGN.md, SETUP.md, pantry-matching.md | none (reused `StatusBanner`; no matching change). | 0 |

---

## 10. Out of scope

| item | heir |
|---|---|
| Custom items added or removed, «Mi serve comunque», group/item removal made offline and lost on close (D45: check marks only) | next planning session — shopping list area |
| Ad-hoc taps queued by the SDK instead of a transaction (map keyed by id) | next planning session — shopping list area |
| Per-item timestamps on the server to resolve the same item changed on two phones (today: later arrival wins) | next planning session — shopping list area |
| Clearing `shopping_list:{uid}:{week}` (week-without-plan state, holds custom item names) at sign-out | next planning session — shopping list area |
| Live sync of the log between two tabs (`storage` event); today a second tab may replay an entry the first is still sending, with no quantity, so the quantity the first tab recorded can be lost (the check value is right) | next planning session — shopping list area |
| A quantity stored with a plan check in the log, so a replayed check keeps 23's «Spuntato con…» note | none: excluded by the owner (D67, 2026-12-10) |
| Visual design of the notice next to `NetworkIndicator` / `QueryStateBanner` | next planning session — redesign |
| Offline start (service worker, cached reads) | none in this series (A1, A3); a future owner decision |
| Documentation that the code contradicts, found after this spec | 34 docs-tests-alignment |

---

## 11. Contracts and files

Created (new names; signatures final):
- `src/lib/utils/shopping-check-log.ts`: `interface ShoppingCheckEntry { scope: 'plan' | 'adhoc'; targetId: string; itemId: string; checked: boolean; at: number }`; `type ShoppingCheckScope`; constants `SHOPPING_CHECK_LOG_VERSION`, `SHOPPING_CHECK_LOG_TTL_MS`, `SHOPPING_CHECK_LOG_MAX_ENTRIES`, `SHOPPING_CHECK_WAITING_DELAY_MS`, `SHOPPING_CHECK_LOG_KEY_PREFIX`; `shoppingCheckLogKey(uid: string): string`; `parseShoppingCheckLog(raw: string | null, now: number): ShoppingCheckEntry[]`; `serializeShoppingCheckLog(entries): string`; `shoppingCheckEntryKey(entry): string`; `recordShoppingCheckEntries(log, added): ShoppingCheckEntry[]`; `settleShoppingCheckEntries(log, settled): ShoppingCheckEntry[]`; `planOpCheckEntries(planId: string, op: PlanShoppingOp, at: number): ShoppingCheckEntry[]`; `planEntriesToWrite(entries: ShoppingCheckEntry[], serverCheckedIds: readonly string[]): ShoppingCheckEntry[]`; `adHocOpCheckEntries(list: AdHocShoppingRecipe[], op: AdHocShoppingOp, at: number): ShoppingCheckEntry[]`; `overlayPlanCheckedIds(checkedIds: string[], planId: string, entries): string[]`; `applyShoppingChecksToAdHoc(list, entries): AdHocShoppingRecipe[]`; `interface PlanCheckBatch`; `planCheckBatches(entries): PlanCheckBatch[]`; `replayErrorAction(error: unknown): 'drop' | 'keep'`; `waitingShoppingCheckCount(entries, now, delayMs): number`; `nextWaitingChangeMs(entries, now, delayMs): number | null`.
- `src/lib/firebase/shopping-check-log-store.ts`: `readShoppingCheckLog(uid: string): ShoppingCheckEntry[]`; `subscribeShoppingCheckLog(listener: () => void): () => void`; `recordShoppingChecks(uid: string, entries: ShoppingCheckEntry[]): boolean`; `settleShoppingChecks(uid, entries): void`; `releaseShoppingChecks(uid, entries): void`; `clearShoppingCheckLogs(): void`; `interface ShoppingCheckReplayResult { planIds: string[]; adHocWritten: boolean; dropped: number; kept: number }`; `replayShoppingCheckLog(uid: string): Promise<ShoppingCheckReplayResult>`.
- `src/lib/hooks/useShoppingCheckLog.ts`: `usePendingShoppingChecks(uid: string | null | undefined): ShoppingCheckEntry[]`; `useWaitingShoppingCheckCount(entries): number`; `useShoppingCheckLogReplay(): void`.

Used (identical names), with the spec that creates them:
- 06, as changed by 23: `setMealPlanShoppingChecked(planId: string, ids: string[], checked: boolean, quantities: Record<string, string>): Promise<void>` (`meal-plans.ts`); `mutateAdHocShoppingList(userId, mutate): Promise<AdHocShoppingRecipe[]>` (`shopping-adhoc.ts`); `PlanShoppingOp` (`set-checked` with `quantities`), `AdHocShoppingOp`, `setAdHocItemChecked` (clears `storedInPantry` on a change), `applyAdHocShoppingOp`, `invertAdHocShoppingOp` (`shopping-state.ts`); `commitPlanOp`/`commitAdHocOp`/`writePlanShoppingOp` internals; `deleteMealPlansOf`, `seedAdHocGroups` (`backend.ts`).
- 07: `adHocShoppingQueryKey(uid: string): readonly ['adHocShopping', string]` (`useAddToAdHocShoppingList.ts`).
- 15: `clearRecipeDrafts(storage: DraftStorage): void` (`src/lib/utils/recipe-draft.ts`) and the `signOut` body it leaves in `src/lib/context/auth-context.tsx` (`try { clearRecipeDrafts(window.sessionStorage); } catch {}` then `await firebaseSignOut(auth)`), extended here; 15's auth-context test (untouched).
- 04: the header's «Logout» confirmation (D68), untouched.
- 19: `effectivePlanItemIds`, `isPlanItemChecked`, `planItemIdChange` (`src/lib/utils/shopping-list-ids.ts`), the hook's `storedCheckedIds` memo (body replaced, § 4.5).
- 23: `checkedEarlierQuantities` subtraction in the hook (untouched), fields `shoppingCheckedQuantities`, `shoppingStoredIds`, `storedInPantry` (read only through the writers above).
- 27: `isOfflineError(e: unknown): boolean`, `readDoc` (inside `getMealPlan`) (`src/lib/firebase/server-read.ts`); `cutFirestore(page: Page): Promise<() => Promise<void>>` (`e2e/support/backend.ts`); `openTourWindows({ …, afterOpen?: (page, index) => Promise<void> })` (`scripts/collaudo-finestre.mjs`); `planState` on `UseShoppingListReturn` (untouched).
- 28: `trackWrite` (`src/lib/firebase/pending-writes.ts`) — unchanged, inside the doors; check writes stay tracked (decision 12); `commitAdHocOp`'s shape (`adHocWriteChains`, `settleAdHoc`, `failAdHoc`, `adHocStallNotified`), where § 4.5's ad-hoc edits land.
- 26: `src/app/(dashboard)/lista-spesa/page.test.tsx` and its `useShoppingList` mock (as 27 leaves them), extended in § 6.4b.
- Existing and live: `getMealPlan(planId: string, userId: string): Promise<MealPlan | null>` (`meal-plans.ts:61`; called by this store's replay, and by 08, 09 and 22; the dead-code elision of the series index § 10 skips it), `StatusBanner`, `useAuth`, `seedPlanWithMondayLunch`, `createTestUser`, `signIn`, `db`.

Explicit contract change: `UseShoppingListReturn` (06, `useShoppingList.ts`) gains `pendingCheckCount: number`
(additive); `checkedIds` and `adHocRecipes` now include taps waiting in the device log. Callers unaffected.

Files touched:
- new `src/lib/utils/shopping-check-log.ts`, `src/lib/utils/shopping-check-log.test.ts`, `src/lib/firebase/shopping-check-log-store.ts`, `src/lib/firebase/shopping-check-log-store.test.ts`, `src/lib/hooks/useShoppingCheckLog.ts`, `src/lib/hooks/useShoppingCheckLog.test.tsx`, `e2e/shopping-check-log.spec.ts`
- `src/lib/hooks/useShoppingList.ts`, `src/lib/hooks/useShoppingList.test.tsx`, `src/app/(dashboard)/layout.tsx`, `src/app/(dashboard)/lista-spesa/page.tsx`, `src/app/(dashboard)/lista-spesa/page.test.tsx` (26's), `src/lib/context/auth-context.tsx`, `src/lib/context/auth-context.test.tsx`
- docs: AGENTS.md, CLAUDE.md, WORKFLOW.md § 3, `doc/guide/guided-testing.md`, README.md, Draft Release Temp.md

---

## 12. Size and model

**M — Opus 5.5 · medium.** One area (the shopping list) and about eight source files, but it sits on the
shared contracts of 06, 07, 15, 19, 23, 27 and 28 (the hook's commit paths and dual read, 06's gesture
rule, `UseShoppingListReturn`, 15's `signOut` body, 23's four-parameter writer, 27's read door and E2E
helpers), adds device storage
with a privacy rule and an offline E2E file: the rubric puts a shared contract on Opus even at size M. Medium suffices: every choice is fixed here, the pure module and
the store are already written and run, and every criterion closes on a test.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **M**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/29-shopping-offline-check-log.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/29-shopping-offline-check-log.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 29 nella tabella dell'indice passano a «implemented <data>»
```
