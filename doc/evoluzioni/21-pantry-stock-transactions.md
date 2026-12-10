# 21 — Pantry stock: transactional writes and idempotent end of cooking

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 07, 10, 12, 13, 18, 19, 20 · **Size**: M · **Model**: Opus 5.5 · medium

Scope: `applyStockChanges` and `finalizeCookingTx` — the end of a cooking in ONE transaction; it
rewrites, declaredly, the invariant «Keep the `finalizeCooking` write order». Line numbers: commit
de6e64a, 2026-12-10.

Starting point: the code left by specs 01-20. This spec relies on:
- **10** (pantry-form-quantities): `roundPantryQty(value)` and `scalePantryQty(item, remainingRatio)`
  exported from `src/lib/utils/ingredient-matching.ts`; `willSaveDraftRow(row)` and the new merge rule
  (`measureKey`) in `buildPantryBatchOps`; the private `roundQty` copies in `pantry-batch.ts` and
  `pantry-deduction.ts` are gone; `PantryItemQuickSheet` chips use `scalePantryQty` and are disabled when
  `scalePantryQty(item, ratio) === item.qty`; `PantryItemQuickSheet.test.tsx` exists; `seedPantryItem`
  takes optional `position/expires/notes/min/aliases`; `src/lib/utils/pantry-form.ts` exports
  `PantryItemWriteData`, `pantryItemToForm(item)` and `pantryFormToWriteData(form)`, with
  `pantry-form.test.ts`; `PantryAddSheet.tsx` holds the form in `PantryItemForm` (entry captured at mount as
  `target`), with `PantryAddSheet.test.tsx`.
- **12** (deleted-recipe-references): `isPermissionDeniedError(error)` in `src/lib/utils/firestore-errors.ts`;
  `getCookingSessionIdsForRecipe` and `seedCookingSession(user, recipeId)` exist.
- **13** (firestore-rules-first-access): `ownerUnchanged()` on every owned update; a `set` without merge on
  an existing owned document must carry the same `userId`.
- **07**: `seedAdHocGroup(user, group)` in `e2e/support/backend.ts`.
- **19/20**: `canonicalIngredientKey` and `classifyIngredientDepartment` keep name and signature (their
  outputs change there, so tests here never assert a literal canonical key or a fallback slug).

If one of these names or signatures is missing or differs, the implementation stops and reports it: the
contracts of 07, 10, 12, 13 and 19/20 are used as written here.

## 1. The problem today

### 1.1 G1-pantry-2 — stock written as an absolute qty computed from a cached copy (severity: high)

Every stock write sends `qty = cachedQty ± delta`, where `cachedQty` comes from the React Query copy of
`['pantryItems', uid]` (`staleTime` 2 min, `src/lib/hooks/usePantry.ts:23`, no `onSnapshot`). A write made
meanwhile on another device or tab on the same entry is overwritten (lost update).

| Path | Code (de6e64a) | Absolute write |
|---|---|---|
| End of cooking | `src/lib/utils/pantry-deduction.ts` `buildPantryDeductionUpdates` 153-172 | `qty: roundQty(Math.max(0, item.qty - total))` (:170) → `applyPantryDeductions` → `batch.update({qty})` (`src/lib/firebase/pantry.ts:42-45`, 58-66) |
| «Aggiungi alla dispensa» | `src/lib/utils/pantry-batch.ts` `buildPantryBatchOps` 221-286 | `qty: roundQty(Math.max(0, item.qty + increment))` (:276); `item` is the row's `existingItem`, frozen when the sheet opened (`AddCheckedToPantrySheet.tsx:64-70`) |
| «Consumato» on a count unit | `src/components/pantry/PantryItemQuickSheet.tsx` `handleConsumeTap` 76-83 | `updateQty(item.qty - 1)` (:82) → `updateItem.mutateAsync({ data: { qty } })` (:68) |
| «Consumato» chips | same file, 151-152 | `updateQty(roundToOneDecimal(item.qty * option.remainingRatio))` |

The cooking page reads the pantry once (`ricette/[id]/cooking/page.tsx:88-90`: «Cached pantry (≤ 2 min old)
is fine for the proposal») and keeps the screen awake (NoSleep, :134-142): during an hour of cooking no focus
event refetches it. Concrete case: cache says farina 700 g; another phone adds 1 kg through «Aggiungi alla
dispensa» (Firestore 1700 g); «Termina cottura» deducts 300 g → `max(0, 700 − 300) = 400` is written: the
kilo bought is gone. The opposite direction (batch from a stale sheet, «Consumato» from a stale list) erases a
consumption. No documented decision covers it: `doc/guide/pantry-matching.md:96-97` accepts a DISPLAY delay,
not an overwrite; AGENTS.md:115 («Array field rewritten from a cached copy») covers arrays only.

### 1.2 G1-cooking-stats-9 — `pantryDeducted` written outside the pantry batch (severity: medium)

`finalizeCooking` (`ricette/[id]/cooking/page.tsx:339-391`) is four commits: aliases one by one (:351-358),
the stock batch (:360-363), then `updateCookingSession(..., { pantryDeducted: true })` (:367), then the history
`setDoc` (:370-376), then `deleteCookingSession` (:377). The guard against a second deduction is
`pantryDeductedRef` (in memory, :148-150, set at :365) plus `cookingSession.pantryDeducted` read once at
`initSession` (:161-169). The Firestore client uses the default memory cache (`src/lib/firebase/config.ts:18`):
if the flag write is still pending or fails after the batch was acknowledged and the user reloads, the
session comes back without the flag, `handleFinishCooking` (:307-322) recomputes the rows on the already
scaled pantry and, on confirm, the stock goes down twice. The comment at :331-333 promises exactly the
coverage that is missing. The double deduction passes through a dialog the user sees.

### 1.3 G2-g2-two-devices-whole-array-writes-3 — the same session finished on two devices (severity: medium)

Session S open on PC and phone. PC finishes: farina 1000 → 700, history S, delete S. The phone, back in the
foreground after more than 2 min, refetches the pantry on focus (`src/components/providers.tsx:22-29` keeps
`refetchOnWindowFocus`), `handleFinishCooking` proposes 300 g on 700 (nothing tells it S is gone: :310 and
:344-348 read only the ref and the copy loaded at start), the user confirms → 400 written (:170). Then
`updateCookingSession(S)` (:367) on a deleted document is denied (`firebase/firestore.rules:52`,
`isOwner(resource.data.userId)` with `resource` null) → banner «Errore durante la chiusura della cottura.»
(:387). Each retry: no deduction (ref true), `setDoc` of history S (`cooking-history.ts:67-69`) REWRITES the
first device's `completedAt` and `servings`, then `deleteDoc` (:377) is denied again → the banner again.
Without pantry rows (`finalizeCooking(null)`, :320) the history rewrite and the error still happen.

### 1.4 G1-shopping-7 — new entries from «Aggiungi alla dispensa» are born in 'altro' (severity: high)

`buildPantryDraftRows` (`src/lib/utils/pantry-batch.ts:61-72`) calls `buildCreationRow` (:115-137) when nothing
matches, and that sets `categoryId: FALLBACK_PANTRY_CATEGORY_ID` (:130, `'altro'`), justified at :26-30 («a
wrong category is silently wrong»). The pantry entry's category is the FIRST link of the department chain:
`classifyIngredientDepartment` (`src/lib/utils/ingredient-departments.ts:250-273`) returns
`{ departmentId: 'altro', source: 'pantry' }` at :257-259 because 'altro' is a known slug. Case: the list shows
«zucchine» under Verdura (dictionary); the user checks them and saves with the prefilled select; from the next
list on, «zucchine» sits in «Altro» and `DepartmentSection.tsx:87` hides «Sposta in reparto» (`onMove`
undefined when `source === 'pantry'`). The only way out is editing the pantry entry's category. Every new
article saved with the defaults is affected. Decisions in conflict: `pantry-matching.md:116` (new entries in
`altro`) and :158 (a pantry match always wins).

---

## 2. Goal and acceptance criteria

Goal: every stock write is a delta applied to the qty read inside a Firestore transaction; ending a cooking is
one transaction that a second device or a reload can never repeat; a new pantry entry is filed under the
department the list shows.

- **AC1** — A deduction at «Termina cottura» subtracts from the qty saved at commit time, not from the one on
  screen. Proof: E2E `pantry-stock.spec.ts` «should subtract from the stock saved meanwhile, not from the one on
  screen» (Firestore qty 9 − 2 = 7, not 3); Jest `pantry.test.ts` «applies the change to the qty read in the
  transaction».
- **AC2** — «Aggiungi alla dispensa» adds the increment to the qty saved at commit time. Proof: E2E «should add
  the purchase to the stock saved meanwhile» (1200 + 300 = 1500 g, not 500); Jest `pantry-batch.test.ts`
  «accumulates two rows on the same existing entry into one add change». Category and position of an existing
  entry are written only when the user changed them in the sheet: Jest «writes category and position on an
  existing entry only when changed in the sheet».
- **AC3** — «Consumato» (−1 and chips) acts on the saved qty. Proof: E2E «should keep a consumption recorded
  elsewhere when tapping Consumato» (sheet shows 10, saved 6 → 5, not 9); `PantryItemQuickSheet.test.tsx` «sends a subtract
  change for −1» and «sends a scale change for a chip».
- **AC4** — The same session finished on two devices: stock scaled once, one history document whose
  `completedAt` is the first device's, the second device shows «Questa cottura è già stata chiusa altrove.»
  and lands on `/cotture-in-corso`, no error banner. Proof: E2E «should finish a cooking once when two devices
  end it» (two browser contexts, both dialogs open, Firestore qty 3 not 1, history ids `[sessionId]`,
  `completedAt` unchanged); Jest `cooking-finalize.test.ts` «returns already-finished when the session read is
  denied and the session is gone».
- **AC5** — No write sequence can leave the stock scaled while the session survives: stock, aliases, history and
  session delete commit together or not at all; `pantryDeducted` is never written. Proof: Jest
  `cooking-finalize.test.ts` «writes stock, history and delete in one transaction» (one `runTransaction`,
  `updateDoc`/`setDoc`/`deleteDoc` never called); Jest «rethrows an unavailable error and writes nothing».
- **AC6** — A session left half-way by the old code (`pantryDeducted: true`: stock already scaled, history never
  written) still opens and resumes like any other session, and «Termina cottura» closes it without deducting
  again: no dialog, history written at its id, session deleted. Proof: E2E «should close a session left half-way
  without deducting again» (the page resumes it: «Ricetta completata!» visible, no setup screen); Jest «skips the
  stock on a legacy pantryDeducted session».
- **AC7** — A pantry entry deleted between dialog and confirm does not block the end of cooking: the other rows
  are deducted, the session closes. Proof: Jest «runs again without an entry deleted meanwhile».
- **AC8** — A new entry created by «Aggiungi alla dispensa» is prefilled with the list's department (override →
  dictionary → fallback); an existing entry keeps its own category. Proof: E2E «should file a new pantry entry
  under the list's department» (`categoryId: 'verdura'`); Jest `pantry-batch.test.ts` «prefills a new row with
  the dictionary department» and «prefills a new row with the user's override»; `AddCheckedToPantrySheet.test.tsx`
  «passes the department overrides to the rows» and «waits for the overrides before building the rows».
- **AC9** — «Termina cottura» stops when a read it needs fails (the server check of the session, or the re-read
  of the pantry): no dialog, no write, the banner from `finishCookingErrorMessage` («Serve la connessione per
  terminare la cottura: non è stato salvato nulla. Riprova quando sei online.» for `unavailable`). The same
  holds when the transaction itself fails offline. Proof: Jest «rethrows an unavailable error and writes
  nothing»; guided phases C3 (offline before «Termina cottura») and C3b (offline inside the transaction); the pantry
  re-read branch: spec 27's `cooking/page.test.tsx` test 4.
- **AC10** — Editing a pantry entry («Modifica prodotto») writes only the fields the user changed: changing the
  expiry keeps a qty recorded elsewhere since the sheet opened. Proof: Jest `pantry-form.test.ts`
  «changedPantryFields keeps only the changed fields, qty and unit together»; `PantryAddSheet.test.tsx` «does not
  write qty when only the expiry changed».
- **AC11** — What worked keeps working: `e2e/pantry-cooking.spec.ts` (3 tests) green unchanged; the cooking
  without pantry matches still ends with «Piatto completato. Bel lavoro in cucina!». Proof: suite run; guided
  phase A.

---

## 3. Decisions

Owner (the series index § 4):
- **D7 (2026-12-10)** — «si correggono TUTTI i 27 pacchetti»: the four defects above are in.
- **D8 (2026-12-10)** — «Prima l'assistente AI», then the data that gets lost (shopping list, plan, pantry, …): this is
  a lost-data spec, placed after the shopping list and plan circuits.
- **A1 (2026-12-10, adopted by the planner, reversible)** — «l'app installata richiede la rete: nessun uso
  offline». A client transaction needs the server: offline the end of cooking fails cleanly (AC9).

Adopted earlier in the planning session (reversible), applied here:
1. End of cooking in ONE transaction (session guard → stock + aliases → history with `entryId` = session id →
   session delete). The logical order stays; atomicity replaces the «retry-safe order» invariant.
2. No change to `firestore.rules`, no new index: a read denied inside the transaction (deleted document) is
   caught outside and checked with an owner-scoped query.
3. Stock writes through `runTransaction` with ops `add`, `subtract-clamp`, `scale`, `set`; no `increment()`
   (no clamp at 0, no «keep half»).
4. «Rimane una parte» is applied to the re-read value (`scale`); the form edit stays a plain update (point 13).
5. Before the dialog: fresh session check and `fetchQuery` of the pantry with `staleTime: 0`.
6. New entries prefilled through the chain override → dictionary → fallback; entries already saved in 'altro'
   stay as they are (no migration).
7. `pantryDeducted` is no longer written; it stays read for old sessions and becomes `@deprecated`.

Adopted in this spec (reversible), with the reason:
8. **`StockChange.addAliases?: string[]`** (additive extension of the shared contract, § 11). Reason: an alias
   and a deduction on the same entry must be one update (AGENTS.md:116); a second `tx.update` on the same
   document built from the same base is exactly the trap that row names.
9. **A pantry entry deleted between dialog and confirm is skipped, the cooking closes** (the first
   draft of the planning session said «reload the pantry and reopen the dialog»). Reason: the user deleted it on purpose, there is nothing to
   deduct from it, and reopening a dialog the user just confirmed interrupts for no gain.
10. **`isCookingSessionOpen(sessionId, recipeId, userId)`** (new, `getDocsFromServer`) for the fresh check and
    for the recovery. Reason: offline `getDocs` answers from the memory cache, which could call «closed» a
    session that is not; a server-only read throws `unavailable` instead.
11. **`createCookingHistoryEntry` is deleted**, replaced by `cookingHistoryEntryData(input)` (the document
    shape, one place). Reason: its only caller (`cooking/page.tsx:370`) moves into the transaction.
12. **`buildPantryDeductionUpdates` and `buildPantryBatchOps` keep their names** with the new return types.
    Reason: fewer renames across code, tests and three documents; the names still say what they build.
13. **`PantryAddSheet` keeps `updatePantryItem`, and an edit writes only the fields the user changed**
    (`changedPantryFields`, new in `pantry-form.ts`; qty and unit travel together; nothing changed = no write).
    Reason: the form is prefilled from the ≤ 2 min cache, so writing every field back erased a purchase, a
    consumption or a move recorded elsewhere when the user only fixed the expiry (the same lost update as
    § 1.1). A changed qty is the figure the user typed and is written as such; `applyStockChanges` with `set`
    would add a read and change nothing. `PantryAddSheet` is therefore not a caller of `applyStockChanges`
    (§ 11).
14. **The finish path also invalidates `['cookingHistory', uid]`** (`statistiche/page.tsx:24`). Reason: one line
    on the same flow; the statistics otherwise miss the cooking for up to 2 min.
15. Italian copy (adopted 2026-12-10): «Questa cottura è già stata chiusa altrove.» (toast, neutral, the same
    for every way a session opened on this device can be gone: concluded on another device, abandoned from «In
    cucina», or closed together with its deleted recipe, D27 — in the last two cases nothing was concluded, so
    the copy does not say «conclusa»); «Serve la connessione per
    terminare la cottura: non è stato salvato nulla. Riprova quando sei online.» (banner);
    «Questo prodotto non è più in dispensa.» (quick sheet); «1 prodotto non era più in dispensa: riapri
    «Aggiungi alla dispensa» per crearlo.» / «N prodotti non erano più in dispensa: riapri «Aggiungi alla
    dispensa» per crearli.» (batch).
16. **The prefill persists the department the list shows, guess included.** After spec 20 a name the
    dictionary does not know exactly gets the nearest entry's department with `source: 'dictionary'`, the
    same tag as an exact entry; the prefill takes `departmentId` whatever the source. Saved, it becomes the
    entry's `categoryId`, the first link of the chain, and «Sposta in reparto» no longer shows for that row
    (`DepartmentSection.tsx` hides it on `source === 'pantry'`). Accepted: the select is visible and editable
    in the sheet before saving, the value is the one the list already displayed, and the remedy afterwards is
    the entry's category in the pantry — the same as for any pantry entry. Rejected: «altro» unless exact,
    which brings back the defect of § 1.4 for every unknown name.
17. **The sheet builds its rows only once the overrides query has answered** (`isFetched`, success or
    error). Reason: `useDepartmentOverrides` returns `{}` while loading
    (`src/lib/hooks/useDepartmentOverrides.ts:33`), and the once-per-opening guard would freeze rows
    prefilled without the user's overrides. The list page holds the same query from mount
    (`lista-spesa/page.tsx:33`), so in practice the wait is zero; an error builds with `{}` (dictionary).
18. **Category and position of an EXISTING entry are written by «Aggiungi alla dispensa» only when the user
    changed them in the sheet** (compared with the entry the row was built on). Reason: the row is prefilled
    from the copy the sheet opened with; writing it back would undo a move made on another device meanwhile.
19. **«Termina cottura» never goes on after a failed read** (adopted 2026-12-10; specs 25 and 27 follow it). If
    the server check of the session or the re-read of the pantry rejects, the finish stops: no deduction
    dialog, no write, the banner from `finishCookingErrorMessage` (`unavailable` → «Serve la connessione…»,
    anything else → «Errore durante la chiusura della cottura.»). Reason: a deduction proposed on a pantry
    that could not be re-read is the stale copy § 1.1 removes, and the transaction would need the server
    anyway (A1). Spec 27 makes the pantry re-read server-certified (its offline error carries `code:
    'unavailable'`) and lands in this same catch without changing it.
20. **A session left half-way by the old completion stays openable and closes with «Termina cottura»**
    (adopted 2026-12-10; specs 25 and 27 follow it). Such a session has `pantryDeducted: true` (stock already
    scaled) and no history. The open path treats it like any other session and resumes it (it never reads
    the flag);
    «Termina cottura» skips the dialog and `finalizeCookingTx` skips the stock, then writes the history at the
    session's id and deletes the session. Reason: no migration and no automatic close on open; the user ends
    the cooking with the same button as always, and the stock is scaled exactly once.

Overturned: the invariant «Keep the `finalizeCooking` write order: pantry → `pantryDeducted` → history →
delete» (CLAUDE.md:145, AGENTS.md:117 and :240, pantry-matching.md:133-135; 2026-09-15) is replaced on
2026-12-10 by «one transaction» (point 1). `pantry-matching.md:116` «Category `altro`» for new entries
(2026-09-15) is replaced by point 6.

---

## 4. The solution

### 4.1 Schema and data

- No new Firestore field, no migration, no rule, no index.
- `CookingSession.pantryDeducted` (`src/types/index.ts:324-330`): no longer written; read only inside
  `finalizeCookingTx` and in `handleFinishCooking` (old sessions). New comment:
  `/** @deprecated Written by the multi-step completion used until 2026-12: true once the stock was scaled. Still read so such a session closes without deducting again; never written. */`
- `pantry_items.aliases`: still written only with `arrayUnion` (now also inside `applyStockChanges`).
- `cooking_history/{sessionId}`: same shape (`userId, recipeId, recipeTitle, servings, completedAt`); written
  inside the transaction, never rewritten by a second device.
- Mixed versions during a deploy, old tab first: the old tab writes the four-step sequence; a new client
  then reads its `pantryDeducted` and skips the stock. No conflict.
- Mixed versions, new device first: the new client closes the session in its transaction; an old tab not yet
  reloaded, with its dialog open, then confirms and runs the old code (`ricette/[id]/cooking/page.tsx:351-363`):
  aliases and the absolute stock batch are written BEFORE `updateCookingSession` is denied on the deleted
  session — one more deduction. Accepted residual for the release window only: new code cannot reach a tab
  running the old bundle, and the window closes when that tab reloads. The release note asks to reload open
  tabs (§ 9).

### 4.2 Types — `src/types/pantry.ts`

`PantryBatchOp` (:25-31) is deleted (callers: `pantry.ts`, `pantry-batch.ts`). Added (final text, type-checked):

```ts
/** The fields of a new pantry entry; userId and timestamps are added by the writer. */
export type PantryCreateData = Omit<PantryItem, 'id' | 'userId' | 'createdAt' | 'updatedAt'>;

/**
 * How a stock write changes an entry's qty. Applied by applyStockChanges to the
 * qty read INSIDE the transaction, never to a cached copy.
 * - add: a purchase; subtract-clamp: a consumption, never below 0;
 * - scale: what is left after consuming a share (ratio 0 = finished);
 * - set: a figure the user typed.
 */
export type StockOp =
  | { kind: 'add'; amount: number }
  | { kind: 'subtract-clamp'; amount: number }
  | { kind: 'scale'; ratio: number }
  | { kind: 'set'; qty: number };

/**
 * One change to an existing entry. Several changes on the same itemId are
 * composed in order into ONE update (composeStockWrite).
 */
export interface StockChange {
  itemId: string;
  op: StockOp;
  /** Other fields written with the qty; an undefined key is never written. */
  extra?: Partial<Pick<PantryItem, 'categoryId' | 'position' | 'purchased' | 'expires' | 'unit'>>;
  /** canonicalIngredientKey() values added to `aliases` with arrayUnion in the same update. */
  addAliases?: string[];
}
```
`PantryItem.aliases` doc comment (:15-20): «Written only with arrayUnion (addPantryItemAlias, or
StockChange.addAliases inside applyStockChanges)».

### 4.3 Pure module — `src/lib/utils/pantry-stock.ts` (new, final)

```ts
import type { PantryItem, StockChange, StockOp } from '@/types/pantry';
import { roundPantryQty, scalePantryQty } from './ingredient-matching';

/**
 * Pure side of every stock write (applyStockChanges, lib/firebase/pantry.ts).
 *
 * WHY deltas: the caller's copy of an entry comes from a React Query cache up
 * to 2 minutes old (longer during a cooking, where no focus refetches it).
 * Writing an absolute qty computed from it erased a purchase or a consumption
 * recorded meanwhile on another device. The caller now says WHAT happened
 * (add 1 kg, subtract 300 g, keep half) and the new qty is computed here from
 * the qty read inside the transaction.
 */

type StockFields = NonNullable<StockChange['extra']>;

export interface StockWrite {
  /** New qty, ≥ 0, rounded with roundPantryQty. */
  qty: number;
  /** Extra fields to write with it; never an undefined value. */
  fields: StockFields;
  /** Alias keys to add with arrayUnion, deduplicated, in first-seen order. */
  aliases: string[];
}

/** The qty an entry has after one op, starting from `item.qty` (a negative or NaN qty counts as 0). */
export function nextStockQty(item: Pick<PantryItem, 'qty' | 'unit'>, op: StockOp): number {
  const current = Number.isFinite(item.qty) ? Math.max(0, item.qty) : 0;
  switch (op.kind) {
    case 'add':
      return roundPantryQty(Math.max(0, current + op.amount));
    case 'subtract-clamp':
      return roundPantryQty(Math.max(0, current - op.amount));
    case 'scale':
      return scalePantryQty({ qty: current, unit: item.unit }, op.ratio);
    case 'set':
      return roundPantryQty(Math.max(0, op.qty));
  }
}

/**
 * Composes every change aimed at ONE entry, in order, on its fresh qty.
 * One document gets one update (a second update on the same document in a
 * batch or transaction would be built from the same stale base).
 */
export function composeStockWrite(
  fresh: Pick<PantryItem, 'qty' | 'unit'>,
  changes: readonly StockChange[]
): StockWrite {
  let running = { qty: fresh.qty, unit: fresh.unit };
  const fields: StockFields = {};
  const aliases: string[] = [];

  for (const change of changes) {
    running = { ...running, qty: nextStockQty(running, change.op) };
    for (const [key, value] of Object.entries(change.extra ?? {})) {
      if (value === undefined) continue;
      (fields as Record<string, unknown>)[key] = value;
      if (key === 'unit') running = { ...running, unit: value as string };
    }
    for (const alias of change.addAliases ?? []) {
      if (alias && !aliases.includes(alias)) aliases.push(alias);
    }
  }

  return { qty: roundPantryQty(Math.max(0, running.qty)), fields, aliases };
}

/** Changes grouped per itemId, keeping the order in which items first appear. */
export function groupStockChanges(changes: readonly StockChange[]): Map<string, StockChange[]> {
  const grouped = new Map<string, StockChange[]>();
  for (const change of changes) {
    const list = grouped.get(change.itemId);
    if (list) list.push(change);
    else grouped.set(change.itemId, [change]);
  }
  return grouped;
}

/**
 * Adds confirmed alias links to a list of stock changes: each link becomes a
 * change that leaves the qty as it is (add 0) and carries the alias, so the
 * alias is written in the same update as that entry's stock.
 */
export function withAliasChanges(
  changes: readonly StockChange[],
  aliases: ReadonlyArray<{ itemId: string; canonicalKey: string }>
): StockChange[] {
  return [
    ...changes,
    ...aliases
      .filter(link => link.canonicalKey !== '')
      .map(link => ({ itemId: link.itemId, op: { kind: 'add', amount: 0 } as const, addAliases: [link.canonicalKey] })),
  ];
}

/** Changes whose entry is still in `existingIds`, and the ids that are not. */
export function partitionByExisting(
  changes: readonly StockChange[],
  existingIds: ReadonlySet<string>
): { kept: StockChange[]; missingIds: string[] } {
  const kept: StockChange[] = [];
  const missingIds: string[] = [];
  for (const change of changes) {
    if (existingIds.has(change.itemId)) kept.push(change);
    else if (!missingIds.includes(change.itemId)) missingIds.push(change.itemId);
  }
  return { kept, missingIds };
}
```

### 4.4 Pure changes — `src/lib/utils/pantry-deduction.ts`

Imports: `StockChange` from `@/types/pantry`, `canonicalIngredientKey` from `./ingredient-matching`.
`ConfirmedDeduction` (:139-145) unchanged except the `aliasIngredientName` comment («the ingredient is saved as
an alias of the entry»). `buildPantryDeductionUpdates` (:147-172) is replaced, `buildDeductionAliases` added:

```ts
/**
 * Collapses confirmed deductions into one stock change per pantry entry.
 *
 * A change SUBTRACTS the summed amount from the qty read inside the transaction
 * (applyStockChanges), clamped to zero: an entry is never deleted, and a purchase
 * recorded elsewhere after the dialog opened is kept. Entries with nothing to
 * deduct produce no change.
 */
export function buildPantryDeductionUpdates(deductions: ConfirmedDeduction[]): StockChange[] {
  const totalsByItemId = new Map<string, number>();

  for (const deduction of deductions) {
    if (deduction.deductQty <= 0) continue;
    const id = deduction.pantryItem.id;
    totalsByItemId.set(id, (totalsByItemId.get(id) ?? 0) + deduction.deductQty);
  }

  return [...totalsByItemId].map(([itemId, total]) => ({
    itemId,
    op: { kind: 'subtract-clamp', amount: roundPantryQty(total) },
  }));
}

/** The alias links confirmed in the dialog (suggestion rows), one per entry and key. */
export function buildDeductionAliases(
  deductions: ConfirmedDeduction[]
): Array<{ itemId: string; canonicalKey: string }> {
  const links: Array<{ itemId: string; canonicalKey: string }> = [];
  for (const deduction of deductions) {
    if (!deduction.aliasIngredientName) continue;
    const canonicalKey = canonicalIngredientKey(deduction.aliasIngredientName);
    if (!canonicalKey) continue;
    const itemId = deduction.pantryItem.id;
    if (!links.some(link => link.itemId === itemId && link.canonicalKey === canonicalKey)) {
      links.push({ itemId, canonicalKey });
    }
  }
  return links;
}
```
`computePantryDeductions` and `proposeDeductQty` unchanged: the clamp to the stock shown (`clampedDeductQty`)
stays a PROPOSAL bound; the dialog now opens on a pantry fetched with `staleTime: 0` (4.8).

### 4.5 Pure changes — `src/lib/utils/pantry-batch.ts`

- Import `PantryCreateData, PantryItem, StockChange` (drop `PantryBatchOp`) and
  `classifyIngredientDepartment` from `./ingredient-departments` (no cycle: that module imports
  `ingredient-matching` and `pantry-utils` only).
- Module comment point 2 (:23): «buildPantryBatchOps: the rows the user kept → creations and stock changes,
  written in one transaction by applyStockChanges».
- `FALLBACK_PANTRY_CATEGORY_ID` stays (the sheet keeps it selectable, `AddCheckedToPantrySheet.tsx:38-42`);
  comment :26-30 becomes «Slug of the explicit fallback entry of PANTRY_CATEGORIES. Kept selectable in the
  sheet; a new row is no longer prefilled with it blindly (see buildPantryDraftRows)».
- `buildPantryDraftRows` (:61-72), final:

```ts
/**
 * One editable row per checked item.
 *
 * WHY a new row takes the list's department: the category saved on a pantry
 * entry is the FIRST link of the department chain, so an entry created in
 * 'altro' would pull that ingredient into "Altro" on every later list and hide
 * "Sposta in reparto". A new row is prefilled with the department the list
 * already shows for it (override → dictionary → fallback, through
 * classifyIngredientDepartment), a nearest-entry guess included; the user can
 * still change it in the sheet before saving.
 *
 * @param overrides users/{uid}.ingredientDepartmentOverrides (useDepartmentOverrides)
 */
export function buildPantryDraftRows(
  checked: CheckedShoppingEntry[],
  pantryItems: PantryItem[],
  overrides: Record<string, string>
): PantryDraftRow[] {
  return checked.map(entry => {
    const purchase = parsePurchasedQuantity(entry.quantity);
    const match = matchIngredientToPantry(entry.name, pantryItems);
    return match.item
      ? buildIncrementRow(entry, match.item, purchase)
      : buildCreationRow(entry, purchase, classifyIngredientDepartment(entry.name, pantryItems, overrides).departmentId);
  });
}
```
- `buildCreationRow(entry, purchase, categoryId: string)` (:115-137): `categoryId,` replaces
  `categoryId: FALLBACK_PANTRY_CATEGORY_ID,` (:130). `buildIncrementRow` unchanged (an existing entry keeps its
  own category).
- `buildPantryBatchOps(rows, today): { creations: PantryCreateData[]; changes: StockChange[] }` — loop and merge
  rules exactly as spec 10 left them; the doc comment bullet on existing entries becomes «An existing entry
  gets an `add` change: the increment is added to the qty read inside the transaction, so a purchase or a
  consumption recorded elsewhere since the sheet opened is kept. Several rows on the SAME entry sum into one
  change. Category and position go with it only when the user changed them in the sheet.» In the loop, `item`
  is the row's `existingItem` (the entry the row was built on), so `row.categoryId !== item.categoryId` means
  «changed in the sheet». The output part, final:

```ts
  const creationData: PantryCreateData[] = [];
  for (const { row, name, qty, parsed, units, expires } of creations.values()) {
    const stored = units.size === 1 ? null : toPantryUnits(parsed);
    creationData.push({
      name,
      qty: stored ? stored.qty : roundPantryQty(qty),
      unit: stored ? stored.unit : row.unit,
      categoryId: row.categoryId,
      position: row.position,
      purchased: today,
      expires: expires || null,
      min: 0,
      notes: null,
    });
  }

  const changes: StockChange[] = [];
  for (const { row, item, increment, expires } of updates.values()) {
    changes.push({
      itemId: item.id,
      op: { kind: 'add', amount: roundPantryQty(increment) },
      // Category and position only when the user changed them in the sheet: the
      // values prefilled from the copy the sheet opened with would undo a move
      // made on another device meanwhile.
      extra: {
        ...(row.categoryId !== item.categoryId ? { categoryId: row.categoryId } : {}),
        ...(row.position !== item.position ? { position: row.position } : {}),
        purchased: today,
        ...(expires ? { expires } : {}),
      },
    });
  }

  return { creations: creationData, changes };
}
```
- New export:

```ts
/** Toast copy for changed rows whose pantry entry was deleted elsewhere while the sheet was open. */
export function describeSkippedPantryRows(count: number): string {
  return count === 1
    ? '1 prodotto non era più in dispensa: riapri «Aggiungi alla dispensa» per crearlo.'
    : `${count} prodotti non erano più in dispensa: riapri «Aggiungi alla dispensa» per crearli.`;
}
```
- `describePantryIncrement` (:191-195) unchanged: its «→ diventa …» stays a preview on the copy the sheet opened
  with (§ 10).

### 4.6 Firestore layer — `src/lib/firebase/pantry.ts`

`applyPantryBatch` (:17-50) and `applyPantryDeductions` (:52-66) are deleted; `writeBatch` leaves the imports;
`runTransaction` and the type `Transaction` join; imports `isPermissionDeniedError` (spec 12),
`composeStockWrite, groupStockChanges, partitionByExisting`. New, final:

```ts
export interface StockChangesResult {
  /** One entry per updated item, with the qty actually written. */
  applied: Array<{ itemId: string; qty: number }>;
  /** Items that no longer exist (deleted elsewhere): nothing was written for them. */
  skipped: Array<{ itemId: string; reason: 'missing' }>;
}

/**
 * The ONE door for pantry stock writes: creations plus qty changes, in one transaction.
 *
 * WHY a transaction and not increment(): every change is applied to the qty READ
 * here, so a purchase or a consumption recorded on another device since the
 * caller's cache was filled is kept (the absolute qty computed from the cache
 * used to erase it). increment() cannot clamp a consumption at 0 nor keep "half
 * of what is left" (StockOp 'scale'), so it is not used.
 *
 * - Changes on the same item are composed into ONE update (composeStockWrite).
 * - Every read happens before any write (a transaction rejects the opposite).
 * - With `tx` the caller's transaction is reused (finalizeCookingTx): the caller
 *   must have done its own reads first, and handles a denied read itself.
 * - Without `tx`, a denied read (the rules deny a read of a deleted document:
 *   `isOwner(resource.data.userId)` with `resource` null) is checked with the
 *   owner query; the deleted items are reported in `skipped` and the
 *   rest is written in a second transaction.
 * - Offline it fails (a client transaction needs the server): nothing is written.
 */
export async function applyStockChanges(
  userId: string,
  input: { creations: PantryCreateData[]; changes: StockChange[] },
  tx?: Transaction
): Promise<StockChangesResult> {
  if (tx) return stageStockChanges(tx, userId, input);
  if (input.creations.length === 0 && input.changes.length === 0) return { applied: [], skipped: [] };

  try {
    return await runTransaction(db, transaction => stageStockChanges(transaction, userId, input));
  } catch (err) {
    if (!isPermissionDeniedError(err) || input.changes.length === 0) throw err;
    const existingIds = new Set((await getPantryItems(userId)).map(item => item.id));
    const { kept, missingIds } = partitionByExisting(input.changes, existingIds);
    if (missingIds.length === 0) throw err;

    const result = await runTransaction(db, transaction =>
      stageStockChanges(transaction, userId, { creations: input.creations, changes: kept })
    );
    return {
      applied: result.applied,
      skipped: [...result.skipped, ...missingIds.map(itemId => ({ itemId, reason: 'missing' as const }))],
    };
  }
}

async function stageStockChanges(
  tx: Transaction,
  userId: string,
  input: { creations: PantryCreateData[]; changes: StockChange[] }
): Promise<StockChangesResult> {
  const grouped = groupStockChanges(input.changes);
  const refs = [...grouped.keys()].map(itemId => doc(db, 'pantry_items', itemId));
  const snapshots = await Promise.all(refs.map(ref => tx.get(ref)));

  const applied: StockChangesResult['applied'] = [];
  const skipped: StockChangesResult['skipped'] = [];

  snapshots.forEach((snapshot, index) => {
    const ref = refs[index];
    const data = snapshot.exists() ? (snapshot.data() as PantryItem) : null;
    if (!data || data.userId !== userId) {
      skipped.push({ itemId: ref.id, reason: 'missing' });
      return;
    }
    const write = composeStockWrite({ qty: data.qty, unit: data.unit }, grouped.get(ref.id) ?? []);
    tx.update(ref, {
      qty: write.qty,
      ...write.fields,
      ...(write.aliases.length > 0 ? { aliases: arrayUnion(...write.aliases) } : {}),
      updatedAt: serverTimestamp(),
    });
    applied.push({ itemId: ref.id, qty: write.qty });
  });

  for (const data of input.creations) {
    tx.set(doc(collection(db, 'pantry_items')), {
      ...data,
      userId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  return { applied, skipped };
}
```
`getPantryItems`, `createPantryItem`, `updatePantryItem`, `addPantryItemAlias` (still used by
`useShoppingList.ts:694`), `deletePantryItem` stay; `updatePantryItem` gets the comment «Form edit
(PantryAddSheet): writes only the fields the user changed (changedPantryFields), never a computed qty».

### 4.7 Firestore layer — sessions, history, finalize

**`src/lib/firebase/cooking-sessions.ts`** — `getDocsFromServer` joins the imports; new function after
`getCookingSessionIdsForRecipe` (spec 12), same equality query (no index):

```ts
/**
 * Whether a session is still open, asked to the SERVER: a cached answer could
 * call "closed" a session that is not (or the opposite). Offline it throws
 * (code 'unavailable'), which the caller shows as "serve la connessione".
 */
export async function isCookingSessionOpen(sessionId: string, recipeId: string, userId: string): Promise<boolean> {
  const q = query(
    collection(db, 'cooking_sessions'),
    where('recipeId', '==', recipeId),
    where('userId', '==', userId)
  );
  const snapshot = await getDocsFromServer(q);
  return snapshot.docs.some(sessionDoc => sessionDoc.id === sessionId);
}
```
The lifecycle comment (:25-30) point 4 becomes «Completion: finalizeCookingTx (lib/firebase/cooking-finalize.ts)
deletes it in the same transaction that writes the history».

**`src/lib/firebase/cooking-history.ts`** — `createCookingHistoryEntry` (:41-74) and
`CreateCookingHistoryEntryInput` (:22-32) deleted; `addDoc`, `setDoc`, `doc` leave the imports. New:

```ts
export interface CookingHistoryEntryInput {
  userId: string;
  recipeId: string;
  recipeTitle: string;
  servings: number | null;
}

/**
 * The cooking_history document of one completed cooking. finalizeCookingTx writes
 * it at the id of the session it closes, in the transaction that deletes that
 * session: a second device finds the session gone and never rewrites it.
 */
export function cookingHistoryEntryData({ userId, recipeId, recipeTitle, servings }: CookingHistoryEntryInput) {
  return { userId, recipeId, recipeTitle, servings: servings ?? null, completedAt: serverTimestamp() };
}
```

**`src/lib/firebase/cooking-finalize.ts`** — new, final (type-checked):

```ts
import { doc, runTransaction } from 'firebase/firestore';
import { db } from './config';
import { applyStockChanges, getPantryItems } from './pantry';
import { cookingHistoryEntryData } from './cooking-history';
import { isCookingSessionOpen } from './cooking-sessions';
import { isPermissionDeniedError } from '@/lib/utils/firestore-errors';
import { partitionByExisting, withAliasChanges } from '@/lib/utils/pantry-stock';
import type { Recipe } from '@/types';
import type { StockChange } from '@/types/pantry';

export type FinalizeCookingResult = 'done' | 'already-finished';

export interface FinalizeCookingArgs {
  userId: string;
  sessionId: string;
  recipe: Recipe;
  /** Servings actually cooked; null when unknown. */
  servings: number | null;
  /** Confirmed deductions (buildPantryDeductionUpdates); [] for "Salta" or no match. */
  changes: StockChange[];
  /** Confirmed alias links (buildDeductionAliases), written with arrayUnion. */
  aliases: Array<{ itemId: string; canonicalKey: string }>;
}

/**
 * Ends a cooking in ONE transaction: session guard → stock and aliases →
 * history at the session's id → session delete.
 *
 * WHY one transaction: the old completion was four separate commits guarded by
 * an in-memory flag and a `pantryDeducted` field written after the stock. A
 * reload between two commits, or the same session finished on a second device,
 * scaled the pantry twice and rewrote the history's completedAt. Here the
 * session is read inside the transaction: the first device to commit deletes
 * it, and the second finds it gone and writes nothing.
 *
 * - A session whose legacy `pantryDeducted` is true (left half-way by the old
 *   completion) closes without touching the stock again.
 * - A read denied by the rules means a document was deleted: an owner query
 *   tells which. Session gone → 'already-finished'. A pantry entry gone → the
 *   transaction runs again without it (nothing to deduct from a deleted entry).
 * - Offline it fails (a client transaction needs the server) and writes nothing.
 */
export async function finalizeCookingTx(args: FinalizeCookingArgs): Promise<FinalizeCookingResult> {
  let pending = withAliasChanges(args.changes, args.aliases);

  for (let attempt = 1; ; attempt++) {
    try {
      return await runFinalizeTransaction(args, pending);
    } catch (err) {
      if (!isPermissionDeniedError(err)) throw err;
      if (!(await isCookingSessionOpen(args.sessionId, args.recipe.id, args.userId))) return 'already-finished';
      if (attempt === 2) throw err;

      const existingIds = new Set((await getPantryItems(args.userId)).map(item => item.id));
      const { kept, missingIds } = partitionByExisting(pending, existingIds);
      if (missingIds.length === 0) throw err;
      pending = kept;
    }
  }
}

function runFinalizeTransaction(args: FinalizeCookingArgs, changes: StockChange[]): Promise<FinalizeCookingResult> {
  const sessionRef = doc(db, 'cooking_sessions', args.sessionId);

  return runTransaction(db, async tx => {
    const session = await tx.get(sessionRef);
    if (!session.exists() || session.data().userId !== args.userId) return 'already-finished';

    const stock = session.data().pantryDeducted === true ? [] : changes;
    await applyStockChanges(args.userId, { creations: [], changes: stock }, tx);

    tx.set(
      doc(db, 'cooking_history', args.sessionId),
      cookingHistoryEntryData({
        userId: args.userId,
        recipeId: args.recipe.id,
        recipeTitle: args.recipe.title,
        servings: args.servings,
      })
    );
    tx.delete(sessionRef);
    return 'done';
  });
}
```
Order inside the transaction: the session read, then every pantry read (inside `stageStockChanges`), then all
writes. The `!session.exists()` branch covers a future rule that answers «missing» instead of denying.

### 4.8 Page — `src/app/(dashboard)/ricette/[id]/cooking/page.tsx`

- Imports: drop `updateCookingSession`'s use in finish (it stays for servings/toggles), `deleteCookingSession`,
  `createCookingHistoryEntry`, `addPantryItemAlias`, `applyPantryDeductions`, `canonicalIngredientKey`; add
  `isCookingSessionOpen`, `finalizeCookingTx`, `getPantryItems`, `buildDeductionAliases`.
- `:88-90` comment: «Pantry shown during cooking; «Termina cottura» refetches it (staleTime 0) before proposing
  the deduction».
- `pantryDeductedRef` (:148-150) deleted.
- `initSession` (:152-179) unchanged: it never reads `pantryDeducted`, so a session left half-way by the old
  completion (stock scaled, history never written) resumes like any other (§ 3 point 20). Its «Termina
  cottura» goes through `handleFinishCooking` below: rows `[]` (no dialog), then `finalizeCooking(null)`, whose
  transaction reads the flag again and skips the stock.
- New module-level function (page-local, the one source of the finish banner; specs 27 and 28 use it as written
  here):

```ts
/** Banner text when ending a cooking fails: offline is said as such, nothing was written either way. */
function finishCookingErrorMessage(err: unknown): string {
  const code = err && typeof err === 'object' && 'code' in err ? (err as { code: unknown }).code : null;
  return code === 'unavailable'
    ? 'Serve la connessione per terminare la cottura: non è stato salvato nulla. Riprova quando sei online.'
    : 'Errore durante la chiusura della cottura.';
}
```
- `handleFinishCooking` (:301-322), final:

```ts
  /**
   * "Termina cottura": checks on the server that the session is still open, refetches
   * the pantry (the copy on screen can be an hour old), then proposes the deduction
   * or finishes right away. Abandoning a session from /cotture-in-corso never deducts.
   *
   * If either read rejects, the finish STOPS here: no dialog, nothing written, the
   * banner says why (session check offline → "serve la connessione"). A deduction proposed on a
   * pantry that could not be re-read would be the stale copy this refetch replaces.
   */
  const handleFinishCooking = async () => {
    if (!user || !cookingSession || !recipe) return;
    setIsFinishing(true);
    try {
      if (!(await isCookingSessionOpen(cookingSession.id, recipe.id, user.uid))) {
        leaveAlreadyFinished();
        return;
      }
      const freshPantry = await queryClient.fetchQuery({
        queryKey: pantryQueryKey(user.uid),
        queryFn: () => getPantryItems(user.uid),
        staleTime: 0,
      });
      // A session left half-way by the old multi-step completion already scaled the stock.
      const rows =
        cookingSession.pantryDeducted === true
          ? []
          : computePantryDeductions(recipe.ingredients, recipe.servings || 4, servings, freshPantry);

      if (rows.some(row => row.kind !== 'excluded')) {
        setDeductionRows(rows);
        setIsDeductionDialogOpen(true); // completion continues from onConfirm / onSkip
      } else {
        await finalizeCooking(null);
      }
    } catch (err) {
      console.error('Error preparing the end of cooking:', err);
      setSessionError(finishCookingErrorMessage(err));
    } finally {
      setIsFinishing(false);
    }
  };

  /**
   * The session is gone: concluded on another device, abandoned from /cotture-in-corso,
   * or closed with its deleted recipe. Say so neutrally and go where open cookings are listed.
   */
  const leaveAlreadyFinished = () => {
    if (!user) return;
    setIsDeductionDialogOpen(false);
    queryClient.invalidateQueries({ queryKey: ['cookingSessions', user.uid] });
    queryClient.invalidateQueries({ queryKey: pantryQueryKey(user.uid) });
    toast('Questa cottura è già stata chiusa altrove.');
    router.push('/cotture-in-corso');
  };
```
  The two behaviours later specs follow, as this code fixes them: (a) a rejected `isCookingSessionOpen` or
  `fetchQuery` lands in the `catch` before `setDeductionRows`/`finalizeCooking` are reached, so nothing is
  proposed and nothing is written, and `finishCookingErrorMessage` shows the connection copy for `code:
  'unavailable'` (spec 27's certified pantry read throws exactly that code and reuses this catch unchanged);
  (b) `cookingSession.pantryDeducted === true` gives `rows = []`, hence `finalizeCooking(null)` and no dialog.
- `finalizeCooking` (:324-391), final (the WRITE ORDER comment :327-338 is replaced by «Everything is written
  by finalizeCookingTx in one transaction; see its comment»):

```ts
  const finalizeCooking = async (deductions: ConfirmedDeduction[] | null) => {
    if (!user || !cookingSession || !recipe) return;

    setIsFinishing(true);
    try {
      const confirmed = deductions ?? [];
      const result = await finalizeCookingTx({
        userId: user.uid,
        sessionId: cookingSession.id,
        recipe,
        servings: servings || null,
        changes: buildPantryDeductionUpdates(confirmed),
        aliases: buildDeductionAliases(confirmed),
      });
      queryClient.invalidateQueries({ queryKey: pantryQueryKey(user.uid) });
      queryClient.invalidateQueries({ queryKey: ['cookingSessions', user.uid] });
      queryClient.invalidateQueries({ queryKey: ['cookingHistory', user.uid] });
      if (result === 'already-finished') {
        leaveAlreadyFinished();
        return;
      }
      setIsDeductionDialogOpen(false);
      // Celebrate completion (peak-end): the finished dish deserves a warm beat
      // before we navigate away to the in-progress overview.
      toast.success('Piatto completato. Bel lavoro in cucina!');
      router.push('/cotture-in-corso');
    } catch (err) {
      console.error('Error finishing cooking session:', err);
      setIsDeductionDialogOpen(false);
      setSessionError(finishCookingErrorMessage(err));
    } finally {
      setIsFinishing(false);
    }
  };
```
- The button (:612-618) keeps `onClick={handleFinishCooking}` (now `() => void handleFinishCooking()`) and
  `disabled={!isComplete || isFinishing}`; the dialog wiring (:623-630) is unchanged.
- The page header comment (:53-55) «Pantry deduction: "Termina cottura" proposes scaling down the stock used»
  stays.

### 4.9 Components and hook

**`src/lib/hooks/usePantry.ts`** — imports `applyStockChanges` and `StockChange`; new mutation, returned with the
others:
```ts
  /** A stock change from the pantry screens («Consumato»): applied to the saved qty, in a transaction. */
  const changeStock = useMutation({
    mutationFn: (change: StockChange) => applyStockChanges(user!.uid, { creations: [], changes: [change] }),
    onSuccess: invalidate,
  });
```
Return `{ items, isLoading, addItem, updateItem, changeStock, deleteItem }` (spec 27 later extends the same
object; no conflict).

**`src/components/pantry/PantryItemQuickSheet.tsx`** — `const { updateItem, changeStock, deleteItem } =
usePantry();`; `updateQty` (:65-74, spec 10's body) becomes:
```ts
  async function consume(op: StockOp) {
    if (!item) return;
    try {
      const result = await changeStock.mutateAsync({ itemId: item.id, op });
      if (result.skipped.length > 0) toast.error('Questo prodotto non è più in dispensa.');
      onClose();
    } catch (err) {
      console.error('Error updating pantry item qty:', err);
      toast.error('Impossibile aggiornare il prodotto. Riprova.');
    }
  }
```
`handleConsumeTap` (:82) → `void consume({ kind: 'subtract-clamp', amount: 1 });`. Chips → `onClick={() => void
consume({ kind: 'scale', ratio: option.remainingRatio })}`, `disabled={changeStock.isPending ||
scalePantryQty(item, option.remainingRatio) === item.qty}` (spec 10's guard kept, computed on the copy shown).
«Consumato» button (:138): `disabled={changeStock.isPending || item.qty <= 0}`. `handleMove` keeps `updateItem`.
Import `StockOp` from `@/types/pantry`.

**`src/lib/hooks/useDepartmentOverrides.ts`** — the query also returns `isFetched`:
`const { data: overrides = {}, isFetched } = useQuery({ … })` and `return { overrides, isFetched, setOverride };`
(additive; the list page ignores it).

**`src/lib/utils/pantry-form.ts`** (spec 10's module) — new export, final (type-checked and run in the planning session, § 4.12):
```ts
/**
 * The fields an edit actually changed, compared with the form the sheet opened with.
 *
 * WHY: the entry shown comes from a cache up to 2 minutes old; writing back every
 * field would erase a purchase, a consumption or a move recorded on another device
 * meanwhile when the user only fixed the expiry. qty and unit travel together:
 * one without the other would describe a different amount.
 */
export function changedPantryFields(
  opened: PantryItemWriteData,
  edited: PantryItemWriteData
): Partial<PantryItemWriteData> {
  const changed: Partial<PantryItemWriteData> = {};
  for (const key of Object.keys(edited) as Array<keyof PantryItemWriteData>) {
    if (key === 'qty' || key === 'unit') continue;
    if (edited[key] !== opened[key]) Object.assign(changed, { [key]: edited[key] });
  }
  if (edited.qty !== opened.qty || edited.unit !== opened.unit) {
    changed.qty = edited.qty;
    changed.unit = edited.unit;
  }
  return changed;
}
```

**`src/components/pantry/PantryAddSheet.tsx`** (spec 10's `PantryItemForm`) — the edit branch of `handleSubmit`:
```ts
      if (target) {
        // Only what the user changed: the form was filled from a cached copy.
        const opened = pantryFormToWriteData(pantryItemToForm(target));
        const data = opened.ok ? changedPantryFields(opened.data, result.data) : result.data;
        if (Object.keys(data).length > 0) await updateItem.mutateAsync({ id: target.id, data });
      } else {
```
`opened` is the round trip of the entry the form opened with (`target`, captured at mount), so a qty shown as
«0,5» and left untouched compares equal. `opened.ok` is false only for an entry whose saved name is blank;
then every field is written, as today. With nothing changed the sheet closes without a write.

**`src/components/shopping-list/AddCheckedToPantrySheet.tsx`**:
- imports: `applyStockChanges` (drop `applyPantryBatch`), `useDepartmentOverrides`, `describeSkippedPantryRows`.
- `const { overrides, isFetched: overridesFetched } = useDepartmentOverrides();` (same query the list page
  already holds, `lista-spesa/page.tsx:33`). The effect (:64-70) builds once per opening, and only after the
  overrides answered (§ 3 point 17); final:
```ts
  // Build the rows once per opening, after the department overrides answered:
  // the hook returns {} while loading, and rows built then would never see them.
  // checkedItems/pantryItems get new identities on every parent render, so
  // rebuilding on each change would wipe the user's edits while the sheet is open.
  const builtRef = useRef(false);
  useEffect(() => {
    if (!open) {
      builtRef.current = false;
      return;
    }
    if (!builtRef.current && overridesFetched) {
      builtRef.current = true;
      setRows(buildPantryDraftRows(checkedItems, pantryItems, overrides));
    }
  }, [open, overridesFetched, checkedItems, pantryItems, overrides]);
```
  Until then `rows` is `[]` (the save button counts 0 and is disabled, as for an empty list).
- `handleSave` (:84-103):
```ts
    const { creations, changes } = buildPantryBatchOps(rows, formatLocalDate(new Date()));
    setIsSaving(true);
    try {
      const result = await applyStockChanges(user.uid, { creations, changes });
      void queryClient.invalidateQueries({ queryKey: pantryQueryKey(user.uid) });
      if (creations.length + result.applied.length > 0) {
        toast.success(describePantryBatchResult(creations.length, result.applied.length));
      }
      if (result.skipped.length > 0) toast.error(describeSkippedPantryRows(result.skipped.length));
      onOpenChange(false);
    } catch (err) {
      // The sheet stays open with the user's edits: the transaction wrote nothing,
      // so retrying is safe.
      console.error('Error applying pantry stock changes:', err);
      toast.error('Impossibile aggiornare la dispensa. Riprova.');
    } finally {
      setIsSaving(false);
    }
```
- Component doc (:47-53): «confirming writes everything in one transaction (applyStockChanges)».
- No visible change in the sheet other than the prefilled category select (the select at :236-237 is already
  editable).

### 4.10 Routes, rules, other surfaces

No API route, no `firestore.rules` change, no index. Rules after spec 13, checked against every write:
`tx.update` on `pantry_items` keeps `userId` (partial update) → `ownerUnchanged()` holds; `tx.set` on
`cooking_history/{sessionId}` carries `userId` (create rule, and the update rule for a legacy retry where the
document already exists); `tx.delete` on the owned session; creations carry `userId`.

### 4.11 Indirect readers (same data read elsewhere)

| Reader | Effect | Action |
|---|---|---|
| `PantryDeductionDialog.tsx:229` («5 pz → 3 pz») | preview on the pantry fetched at dialog open; the write applies the same delta to the qty at commit | none; E2E asserts the text still shows |
| `describePantryIncrement` (sheet «→ diventa …») | preview on the copy the sheet opened with | none (§ 10) |
| Shopping list «Hai già in casa», badges (`useShoppingList`) | read `['pantryItems', uid]`, invalidated after every write | none |
| `classifyIngredientDepartment` / `buildDepartmentSections` (`shopping-departments.ts:60`, :83), `lista-spesa/page.tsx:90` toast | a new entry now carries the dictionary/override department: the row stays in that department with `source 'pantry'` | none; E2E asserts the category written |
| Pantry page grouping by category | new entries land in their department instead of «Altro» | none |
| Statistics (`statistiche/page.tsx:24`, `aggregateCookingHistoryByRecipe`) | one document per cooking, `completedAt` no longer rewritten | invalidated after finish |
| `/cotture-in-corso` (`['cookingSessions', uid]`) | session deleted by the transaction | invalidated (as today) |
| `e2e/pantry-cooking.spec.ts:68-94` | same UI path, same assertions | re-run unchanged |
| `src/lib/utils/pantry-deduction.test.ts:143-165`, `pantry-batch.test.ts:33`, :81-89, :132-219 | new shapes and signature | rewritten (§ 6) |
| `PantryItemQuickSheet.test.tsx` (spec 10) | expects `updateItem.mutateAsync({ data: { qty } })` | rewritten on `changeStock` (§ 6) |

### 4.12 What was run in the planning session

Run on 2026-12-10 on copies of the files of §§ 4.2-4.7 and 4.9 (`src/types/pantry.ts`,
`src/lib/utils/pantry-stock.ts`, `pantry-batch.ts`, `pantry-deduction.ts`, `pantry-form.ts` as spec 10 leaves
them and edited here, `src/lib/firebase/pantry.ts`, `cooking-finalize.ts`, `cooking-sessions.ts`,
`cooking-history.ts`, spec 12's `firestore-errors.ts`); the runner is not in the repo, the code is in this
section's siblings.
- `tsc` (strict, the repo's TypeScript) → **exit 0**.
- The check runner → **22 checks passed**. It transpiles the modules and runs the Firestore layer against an
  in-memory fake: optimistic transactions that re-run on a stale read, a read of a missing document thrown as
  `permission-denied` (the owner rule), `arrayUnion`, `serverTimestamp`, no `undefined` value accepted. Measured:
  700 g cached / 1700 g saved − 300 → 1400; add 1000 ∥ subtract 300 on 700 → 1400 (one retry); a write landing
  between read and commit (1 L → 3 L) then «Metà» → 1,5; 0,1 kg × 0,75 → 0,075; 501 g × 0,5 → 251; one update
  per document with aliases `['bucatin','spaghett']`; a deleted entry skipped, the rest written; two
  `finalizeCookingTx` in parallel → `['already-finished','done']`, stock 5 → 3 once, one history document; a
  second finalize after the first → `already-finished`, history byte-identical; legacy `pantryDeducted` → stock
  untouched, history written; «Salta» → `servings: null`, stock untouched; `unavailable` rethrown, nothing
  written. Department prefill: «zucchine» → `verdura`, «melanzane» → `verdura`, «farina 00» → `cereali`, with an
  override on the zucchine key → `surgelati`; «Ornitorinco» → `altro` on de6e64a's dictionary (after spec 20 a
  name with a nearest entry takes that entry's department, § 3 point 16); an existing «zucchine» in the unknown
  slug `reparto-dismesso` keeps it on the increment row while the chain would answer `verdura`; an increment
  row left as prefilled → `extra: { purchased }` only, a row moved to `frigo` in the sheet → `extra: { position:
  'frigo', purchased }`; `changedPantryFields` on «Uova» 6 pz: unchanged → `{}`, expiry only → `{ expires }`,
  unit only → `{ qty: 6, unit: 'g' }`; «gives up after one retry»: `gone1` missing at run 1, `gone2` deleted
  after the owner listing → rejects `permission-denied` after exactly 2 transaction runs and 1 listing, stock
  and session untouched.
- Mutations tried, each turns the run red: legacy check removed; recovery returning `'done'` instead of
  `'already-finished'`; `composeStockWrite` fed a fixed cached qty; `if (attempt === 2) throw err;` removed
  («Missing expected rejection»: a third run resolves); `categoryId: row.categoryId` written unconditionally on
  an increment (the `extra` deep-equal fails).
- `npx jest src/lib/utils/pantry-batch.test.ts` on de6e64a → 25/25 green (baseline before the rewrite).
- Not runnable here: the real emulator rules and the client SDK (E2E, § 6.4).

---

## 5. Constraints and traps

- **Never persist `undefined`** (CLAUDE.md Firebase) — here this means `composeStockWrite` drops undefined keys
  of `extra`; `servings: servings ?? null` in the history; the batch spreads `expires` only when filled.
- **All user-owned queries filter by `userId`** — here this means `isCookingSessionOpen` and the recovery
  `getPantryItems` keep `where('userId', '==', userId)`: without it the rules deny the query itself.
- **No `onSnapshot`** (CLAUDE.md React Query) — here this means freshness comes from the transaction's read and
  from one `fetchQuery` with `staleTime: 0`, not from a listener.
- **Every auth-bound query uses `enabled: !!user`** — here this means `fetchQuery` runs only inside a handler
  guarded by `user`.
- **Match only through `ingredient-matching.ts`; aliases hold `canonicalIngredientKey()` output, written with
  `arrayUnion`** (CLAUDE.md Pantry matching) — here this means `buildDeductionAliases` computes the key once;
  `addAliases` is written with `arrayUnion`, never by rewriting the array.
- **«Multi-document pantry writes go through `applyPantryBatch()`, accumulated per document first»** — here
  this means the door becomes `applyStockChanges()`; accumulation per document is now `groupStockChanges` +
  `composeStockWrite` inside it, so callers may pass several changes for one item.
- **«Keep the `finalizeCooking` write order»** — rewritten by this spec (§ 3): one transaction; reads before
  writes.
- **Department precedence chain and `PANTRY_CATEGORIES` as single taxonomy** — here this means the prefill calls
  `classifyIngredientDepartment` itself (no second chain), and the slug it returns is a pantry category.
- **`cooking_history` is append-only analytics** (CLAUDE.md Cooking data; spec 13 § 5) — here this means the
  history is written once per session inside the transaction; a second device never reaches the `set`.
- **Rules deny a read of a missing document** (spec 09/12/13) — here this means a deleted session or entry
  surfaces as `permission-denied` from `runTransaction`; never read it as a generic failure, never as «gone»
  without the owner query confirming it.
- **Transactions need the server** (A1; spec 09 § 5) — here this means offline the finish and the batch fail
  with nothing written; the sheet stays open, the cooking screen stays, the banner says why. A failed read
  before the dialog (session check or pantry re-read) is never «skipped» to go on with the copy on screen:
  `handleFinishCooking` stops in its `catch` (§ 3 point 19).
- **A legacy `pantryDeducted` session is a normal open session** — here this means no code on the open path
  filters, closes or migrates it; only «Termina cottura» ends it, and both the page and the transaction read
  the flag (§ 3 point 20).
- **Destructive confirmations and feedback** (CLAUDE.md Confirmations) — here this means every new message is a
  `react-hot-toast` or the existing `StatusBanner`; no `alert()`.
- **Touch-primary** — here this means no control is added or hidden; only copy and behavior change.
- **AGENTS.md «Playwright + async Firestore write: false positive»** — here this means E2E tests wait on
  Firestore with `expect.poll`, and on a marker of the NEXT step (`/cotture-in-corso` URL, the toast), never on
  text that was already on screen.
- **AGENTS.md «Setup screen pattern» (session created on click)** — here this means the second E2E device opens
  the cooking URL after the session exists, so it resumes instead of creating one.
- **Series labels never in code, comments or test names** — here this means no «D7», «G1-pantry-2», «spec 21»
  in any identifier, comment or test title.

---

## 6. Tests

### 6.1 Jest, pure

`src/lib/utils/pantry-stock.test.ts` (new):
- «nextStockQty applies each op to the qty it is given» (add 700+1000 → 1700; subtract 200−300 → 0;
  1,25−0,3 → 0,95; scale 0,1 kg×0,75 → 0,075; set 2,5; negative qty + 2 → 2). Red if: `subtract-clamp` loses
  `Math.max(0, …)`; `scale` multiplies without `scalePantryQty`.
- «composeStockWrite composes changes on one entry in order» (5 pz: add 2, subtract 10, add 0 → 0; extras
  merged, `expires: undefined` absent; aliases deduplicated). Red if: changes are applied to `fresh.qty` each
  instead of the running value; an undefined extra is copied.
- «withAliasChanges turns each link into a qty-neutral change and drops empty keys». Red if: the empty-key filter
  goes.
- «partitionByExisting keeps the changes of existing entries and lists the others once». Red if: duplicates in
  `missingIds`.

`src/lib/utils/pantry-deduction.test.ts`: the two `buildPantryDeductionUpdates` tests (:143-165) rewritten:
- «sums deductions per entry into one subtract change» (burro 80+80 → `{ itemId: 'burro', op: { kind:
  'subtract-clamp', amount: 160 } }`, farina 0,3). Red if: per-entry accumulation is dropped (two changes for
  burro) or the result carries a `qty`.
- «skips link-only confirmations with nothing to deduct» (kept). Red if: `deductQty <= 0` check goes.
- New «buildDeductionAliases keeps one link per entry and key» (pasta + «Spaghetti» twice → one link; a row
  without alias → none). Red if: deduplication goes.

`src/lib/utils/pantry-batch.test.ts`: `draftFor` (:31-35) passes `{}`; every direct call gets a third argument.
- «uses the explicit "altro" category…» (:81-89) is replaced by «prefills a new row with the dictionary
  department» (`zucchine` → `categoryId` equal to `classifyIngredientDepartment('zucchine', [], {}).departmentId`
  AND equal to `'verdura'`, position `dispensa`). Red if: `buildCreationRow` sets `FALLBACK_PANTRY_CATEGORY_ID`
  again.
- New «prefills a new row with the user's override» (override map built from the classification's
  `canonicalKey` → `'surgelati'`). Red if: `overrides` is not forwarded (`{}` hard-coded).
- New «keeps an existing entry's own category» (entry «zucchine» with `categoryId: 'reparto-dismesso'`, an
  unknown slug the chain skips → increment row `'reparto-dismesso'`). Red if: the classification is applied to
  increment rows too (it answers `'verdura'` from the dictionary).
- `buildPantryBatchOps` tests (:132-219) re-expressed on `{ creations, changes }`: «accumulates two rows on the
  same existing entry into one add change» (`op: { kind: 'add', amount: … }`, no `qty`); «only writes expires on
  a change when the user filled it in» (`extra` has no `expires` key); creations unchanged in content. Red if:
  `changes` carries an absolute `qty` (`item.qty + increment`).
- New «writes category and position on an existing entry only when changed in the sheet» (row left as
  prefilled → `extra` equals `{ purchased: today }`; same row with `position: 'frigo'` → `{ position: 'frigo',
  purchased: today }`). Red if: `categoryId`/`position` are written unconditionally.
- New «describeSkippedPantryRows says one and many». Red if: the plural branch goes.

`src/lib/utils/pantry-form.test.ts` (spec 10's file): new «changedPantryFields keeps only the changed fields, qty
and unit together» (opened = round trip of «Uova» 6 pz; unchanged → `{}`; expiry only → `{ expires }`; unit
only → `{ qty: 6, unit: 'g' }`). Red if: the function returns `edited` whole; the qty/unit coupling goes (unit
only → `{ unit }`).

### 6.2 Jest, Firestore boundary

Same harness as spec 09 (`meal-plans.test.ts`): `jest.mock('firebase/firestore', …)` with `runTransaction`
calling the update function on a fake `tx` (`get` resolves an in-memory snapshot or rejects
`{ code: 'permission-denied' }` for a missing path; `set/update/delete` recorded), `doc`, `collection`,
`serverTimestamp`, `arrayUnion` stubbed; `jest.mock('./config', () => ({ db: {} }))`.

`src/lib/firebase/pantry.test.ts` (new):
- «applies the change to the qty read in the transaction» (stored 1700, change subtract 300 → `tx.update` with
  `qty: 1400`). Red if: the qty is taken from anything but the snapshot.
- «writes one update per entry with the aliases by arrayUnion» (two changes + alias on one item → one
  `tx.update`, `aliases` = the `arrayUnion` sentinel). Red if: `groupStockChanges` is bypassed.
- «creates new entries with the user id in the same transaction». Red if: creations leave the transaction
  (`addDoc` called).
- «reports an entry deleted meanwhile and writes the rest» (first run rejects, `getDocs` lists only `a` → second
  run updates `a`, `skipped: [{ itemId: 'gone', reason: 'missing' }]`). Red if: the recovery is removed (the
  call rejects).
- «rethrows an error that is not a denied read» (`unavailable`). Red if: every error is treated as missing.
- «reuses the caller's transaction without opening one» (`tx` passed → `runTransaction` not called). Red if:
  the `tx` branch is dropped.

`src/lib/firebase/cooking-finalize.test.ts` (new). `getPantryItems` and `applyStockChanges` live in the same
module, so the real `applyStockChanges` is kept and records on the fake `tx`:
`jest.mock('./pantry', () => ({ ...jest.requireActual('./pantry'), getPantryItems: jest.fn() }))`;
`jest.mock('./cooking-sessions', () => ({ isCookingSessionOpen: jest.fn() }))`; `firebase/firestore` and
`./config` mocked as above.
- «writes stock, history and delete in one transaction» (one `runTransaction`; records in order: `get` session,
  `get` entry, `update` entry, `set cooking_history/s1` with `userId`, `delete cooking_sessions/s1`; `updateDoc`,
  `setDoc`, `deleteDoc` never called). Red if: any write moves outside, or the history id is not the session id.
- «returns already-finished when the session read is denied and the session is gone» (no write recorded).
  Red if: the recovery returns `'done'` or rethrows.
- «skips the stock on a legacy pantryDeducted session» (no `update` on the entry, history and delete present).
  Red if: the `pantryDeducted === true` check goes.
- «runs again without an entry deleted meanwhile» (session open, entry `gone` missing → second run without it,
  result `'done'`). Red if: `partitionByExisting` is skipped.
- «gives up after one retry» (session open throughout; run 1 denied on `gone1`, `getPantryItems` lists `a` and
  `gone2`; run 2 denied on `gone2`, deleted between the runs → rejects `permission-denied` after exactly 2
  `runTransaction` calls and 1 `getPantryItems` call, no write recorded). Red if: the `attempt === 2` check is
  removed (a second listing without `gone2` starts a third run that resolves `'done'`).
- «rethrows a denied read with nothing missing» (session open, `getPantryItems` lists every id → rejects at the
  first run, 1 `runTransaction` call). Red if: `if (missingIds.length === 0) throw err;` goes (the same changes
  run again).
- «rethrows an unavailable error and writes nothing». Red if: the catch swallows it.

### 6.3 Jest, components (renderHook / React Testing Library)

- `src/components/pantry/PantryItemQuickSheet.test.tsx` (spec 10's file; `usePantry` mock gains `changeStock`):
  «sends a subtract change for −1» (entry «Uova» 6 pz, tap «Consumato» → `changeStock.mutateAsync({ itemId,
  op: { kind: 'subtract-clamp', amount: 1 } })`, `onClose` called); «sends a scale change for a chip» («Burro»
  0,1 kg, «Un po'» → `op: { kind: 'scale', ratio: 0.75 }`), replacing spec 10's `updateItem` expectation;
  «says the entry is gone» (`skipped: [{…}]` → `toast.error('Questo prodotto non è più in dispensa.')`); spec
  10's «Sale 1 g chip disabled» kept. Red if: the sheet writes `updateItem` with a computed qty again; the
  skipped branch goes.
- `src/components/pantry/PantryAddSheet.test.tsx` (spec 10's file): spec 10's «writes every field and no aliases
  on Aggiorna» becomes «writes only the changed fields and no aliases on Aggiorna» (edit «Uova», change the
  notes → `data` equals `{ notes: … }`); new «does not write qty when only the expiry changed» (edit, change the
  expiry → `data` has no `qty` key); new «closes without writing when nothing changed» (`updateItem.mutateAsync`
  not called, `onOpenChange(false)`). Red if: the edit branch passes `result.data` whole again.
- `src/components/shopping-list/AddCheckedToPantrySheet.test.tsx` (new; mocks `useAuth`, `usePantry`
  (`items: []`), `useDepartmentOverrides` (`overrides` = `{ [classifyIngredientDepartment('zucchine', [],
  {}).canonicalKey]: 'surgelati' }`, `isFetched: true`), `applyStockChanges` resolving `{ applied: [], skipped: [] }`,
  `react-hot-toast`): open with checked «zucchine 500 g» → «Salva in dispensa (1)» → `applyStockChanges` called
  with `creations[0].categoryId === 'surgelati'`; «says which rows were not saved» (`skipped` of 1 →
  `toast.error(describeSkippedPantryRows(1))`); «waits for the overrides before building the rows» (mock first
  `{ overrides: {}, isFetched: false }` → open → «Salva in dispensa (0)» disabled; rerender with the override
  and `isFetched: true` → save → `creations[0].categoryId === 'surgelati'`). Red if: the sheet calls
  `buildPantryDraftRows` without `overrides`; the `overridesFetched` gate goes (rows built with `{}` →
  `'verdura'`); the skipped toast goes.

### 6.4 E2E — `e2e/pantry-stock.spec.ts` (new, own throwaway user via `createTestUser('scortista')`)

Fixtures (invented): recipe «Sformato fenicottero» (`servings: 2`; `fenicottero 2`, `farina 500 g`), pantry
«fenicottero» 5 pz (`verdura`); recipe «Torta pellicano» (`pellicano 2`), pantry «pellicano» 5 pz; pantry «cardo
ornitorinco» 200 g; pantry «airone» 10 pz. Each test touches only its own entries. Helpers: `seedRecipe`,
`seedPantryItem`, `seedCookingSession` (12), `seedAdHocGroup` (07), `signIn`, `db`.

1. «should subtract from the stock saved meanwhile, not from the one on screen»: start cooking «Sformato
   fenicottero», check all, «Termina cottura» → dialog shows «5 pz → 3 pz»; Admin sets `qty: 9`; «Aggiorna e
   termina» → poll `qty` = 7; session gone; history ids `[sessionId]`. Red if: absolute write (qty 3).
2. «should finish a cooking once when two devices end it»: context A starts and checks all on «Torta
   pellicano»; context B (`browser.newContext()`, `signIn`) opens the same URL (resumes, «Ricetta completata!»),
   clicks «Termina cottura» → dialog open; A clicks «Termina cottura» → «Aggiorna e termina» → poll qty 3, read
   history `completedAt`; B clicks «Aggiorna e termina» → B URL `/cotture-in-corso`, toast «Questa cottura è
   già stata chiusa altrove.» visible; Firestore: qty still 3, history ids `[sessionId]`, `completedAt` equal to
   A's (`isEqual`). Red if: the transaction's session guard or the recovery goes (qty 1 or banner), or history
   is `set` outside the guard (`completedAt` changes).
3. «should close a session left half-way without deducting again»: `seedCookingSession(user, recipeId)` on
   «Sformato fenicottero» + Admin update `{ pantryDeducted: true }`; open the cooking URL → the session resumes
   (no setup screen, `cooking_sessions` count still 1), check all, «Ricetta completata!» visible, «Termina
   cottura» → no dialog, URL `/cotture-in-corso`; fenicottero qty unchanged; history ids `[thatSessionId]`;
   session gone. Red if: the legacy check goes in `handleFinishCooking` AND in the transaction (dialog appears /
   qty drops); the open path skips or drops a `pantryDeducted` session (setup screen, a second session).

The stop on a failed read (§ 3 point 19): in this spec guided phase C3 pins the session-check branch (offline,
`isCookingSessionOpen` rejects first; red if the `catch` of `handleFinishCooking` goes on to `setDeductionRows`
or `finalizeCooking`), and C3b pins the transaction. The pantry re-read branch has no red/green here:
`getPantryItems` reads through `getDocs`, which offline answers from the cache instead of rejecting. Spec 27
makes that read server-certified, and its `cooking/page.test.tsx` test «should say the connection is needed
when the pantry cannot be re-read at Termina» is that branch's red/green.
4. «should add the purchase to the stock saved meanwhile»: `seedAdHocGroup` with item «cardo ornitorinco 500 g»
   `checked: true`; `/lista-spesa` → «Aggiungi alla dispensa (1)» → row prefilled 300 g (shortfall); Admin sets
   `qty: 1200`; «Salva in dispensa (1)» → poll qty 1500. Red if: `item.qty + increment` (500).
5. «should file a new pantry entry under the list's department»: `seedAdHocGroup` with «melanzane 500 g»
   `checked: true`, no pantry entry → sheet → save → poll the `pantry_items` doc named «melanzane»:
   `categoryId: 'verdura'`, `qty: 500`, `unit: 'g'`. Red if: prefill back to `'altro'`.
6. «should keep a consumption recorded elsewhere when tapping Consumato»: «airone» seeded at 10 pz;
   `/dispensa`, open «airone» (the quick sheet shows 10 pz); Admin sets `qty: 6`; tap «Consumato» → poll qty 5.
   Red if: the sheet writes `item.qty - 1` from its copy again (9).

`e2e/pantry-cooking.spec.ts`: unchanged, must stay green (AC11).

---

## 7. Guided verification

Fixtures (throwaway script `e2e/scratch/collaudo-scorta.ts`, decoy words, emulators, own user «collaudo-scorta»):
recipe «Sformato fenicottero» (2 porzioni: fenicottero 2, farina 500 g), pantry fenicottero 5 pz, farina 1 kg,
«airone» 10 pz; ad-hoc group «Torta pellicano» with checked «melanzane 500 g» and «cardo ornitorinco 500 g»
(pantry 200 g). Windows opened with `scripts/collaudo-finestre.mjs` (already signed in, closing by themselves);
no click or credential dictated.

- **A — Invarianza.** Expected: `e2e/pantry-cooking.spec.ts` 3/3 green; a cooking with no pantry match ends with
  «Piatto completato…» and one history document; «Aggiungi alla dispensa» on an existing entry still says «1
  prodotto aggiornato in dispensa».
- **B — Cambio di contesto.** Expected: with two contexts on the same session, both show «Ricetta completata!»
  (the second resumed, did not create a session: `cooking_sessions` count 1).
- **C — Comportamento nuovo** (scripted, outcomes on Firestore). C1 lost update on cooking: 9 − 2 = 7. C2 two
  devices: qty 3, one history doc, B toast + `/cotture-in-corso`. C3 offline: `context.setOffline(true)` before
  «Termina cottura» → banner «Serve la connessione per terminare la cottura…» (raised by `isCookingSessionOpen`,
  `getDocsFromServer`), no deduction dialog, session and qty unchanged. C3b offline inside the transaction: dialog open, THEN
  `context.setOffline(true)`, then «Aggiorna e termina» → the same banner, session and qty unchanged; the SDK
  retries a non-permanent error such as `unavailable` up to 5 attempts with backoff before rejecting
  (`node_modules/@firebase/firestore/dist/index.esm2017.js:17566-17572`, `maxAttempts: 5` at :21602), so the
  script waits up to 60 s, records the seconds to the banner and the error code the transaction actually
  rejected with (console), and both go into `doc/guide/guided-testing.md`. Any code other than `unavailable`
  shows the generic «Errore durante la chiusura della cottura.» with nothing written; the recorded code decides
  nothing in this spec and is kept for spec 28's write timeout. C4
  batch: 1200 + 300 = 1500; «melanzane» created with `verdura`. C5 «Consumato» on a changed qty: 6 − 1 = 5. C6 form edit: open «Modifica prodotto» on «airone», Admin sets
  `qty: 4`, change only the expiry and save → Firestore `qty` 4, `expires` the new date.
- **D — Sotto la UI.** A scratch script with the CLIENT SDK on the emulators, signed in as the fixture user:
  `tx.get` of a deleted `cooking_sessions` document. Expected: the transaction rejects with code
  `permission-denied` (the fact the recovery relies on); `finalizeCookingTx` called twice in parallel on one
  session → `['already-finished', 'done']`, one history document.
- **E — Casi negativi** (pair, same file). Own entry «airone» and an entry of a second throwaway user in the same
  `applyStockChanges` call. Expected: own entry updated; the foreign id lands in `skipped` (`missing`), its
  document byte-identical (Admin read before/after); no foreign write ever succeeds.
- **F — Giro guidato** (owner's go, at most three items, one at a time):
  1. Two windows side by side at 390 px on the same cooking, both on «Termina cottura» dialog; the right one
     confirms after the left (the script drives the left). Look: the right window says «Questa cottura è già
     stata chiusa altrove.» and lands on «In cucina»; bug: an error banner or a second deduction shown.
  2. `/lista-spesa` → «Aggiungi alla dispensa»: look at the «melanzane» card. Expected: category «Verdura»
     preselected; bug: «Altro».
  3. `/dispensa` → «airone» (10 pz) → «Consumato». Expected: the quick sheet closes and the row says 9 pz;
     bug: no feedback or a wrong number.
  Not covered by the tour: the offline banner (C3, C3b, scripted), the legacy session (E2E 3).
- **G — Ripristino.** Fixtures removed, scratch script deleted, `processi-collaudo.mjs` count zero, record in
  `doc/guide/guided-testing.md` and the one-line entry in CLAUDE.md «Guided tests closed» (the block's oldest line
  removed, § 9).

---

## 8. Rollout

- Firestore rules: none. Indexes: none. Environment variables: none.
- Order: code only; deploy as usual. Old open tabs keep the old four-step finish until reloaded; the new code
  reads their `pantryDeducted`.
- Owner steps: none beyond the guided tour's go (F).
- Closing measure: `npm run test` green, `npx tsc --noEmit` exit 0, `npx next build --webpack` green, `npm run
  test:e2e` whole run green with the 6 new tests, guided phases A-G recorded.

---

## 9. Documentation

| Document | Change | Net Δ chars |
|---|---|---|
| CLAUDE.md — outside the two capped blocks | «Pantry matching», starting from the text specs 18 and 19 leave: bullet `:142` keeps 18's and 19's text and only its sentence «Write aliases only with `addPantryItemAlias()` (`arrayUnion`)» becomes «Write aliases only with `arrayUnion` (`addPantryItemAlias()`, or `StockChange.addAliases` inside `applyStockChanges()`)» (+58). Bullet `:144` (no earlier spec of the series rewrites it) → «Every stock write goes through `applyStockChanges()`: deltas applied in a transaction to the qty read there, never an absolute qty from the cache; the pantry form writes only the changed fields» (+101). Bullet `:145` (no earlier spec rewrites it) → «End a cooking only through `finalizeCookingTx()`: ONE transaction (session guard → stock + aliases → history with `entryId` = session id → session delete); a session already gone = `'already-finished'`, nothing written; `pantryDeducted` is legacy, read only» (+137). New bullet after `:146` (new: no existing bullet covers the prefill; spec 20 rewrites `:146` and this one sits below it) «A new entry from «Aggiungi alla dispensa» is prefilled with the list's department (`classifyIngredientDepartment`)» (+117). «Database Collections» `:256` comment «(+ pantryDeducted once the stock was scaled)» → «(pantryDeducted: legacy, read only)» (−9). The rules on a failed read at «Termina cottura» and on the half-way legacy session live in AGENTS.md `:240` and in the guide, not here. Measured with node on the exact strings. | +404 (≤ 450) |
| CLAUDE.md — «Recent Changes» | This spec's dated entry (≤ 500 characters: pantry stock written as deltas in a transaction, the end of a cooking in one transaction and never twice, new entries from the list in their department, the pantry form saving only changed fields) REPLACES the block's single entry, which goes to `git log`; nothing is summed. | new entry − replaced entry |
| CLAUDE.md — «Guided tests closed» | One line for this guided test added; the oldest line the block holds at that moment removed, so it keeps the latest 8 (the full record stays in `doc/guide/guided-testing.md`). | ≈ 0 |
| AGENTS.md | No earlier spec of the series rewrites `:116`, `:117`, `:240` or `:414` (spec 12 extends `:238`, the line above `:240`, and is left as it is). Row `:116` «Two updates on one doc in a `writeBatch`» rewritten in its slot as «Stock written as an absolute qty» \| «Writing `qty = cached ± delta` from the React Query copy (up to 2 min old, longer during a cooking) erases a purchase or a consumption recorded on another device meanwhile, with no error» \| «`applyStockChanges` with `StockChange` deltas (`add`/`subtract-clamp`/`scale`/`set`) applied in a transaction to the qty read there; changes on one document composed into ONE update by `composeStockWrite` (2026-12-10, `pantry-stock.test.ts`, `pantry.test.ts`)» (the accumulation-per-document fix of the old row lives on inside `composeStockWrite`). Row `:117` «Retried multi-write completion» rewritten in its slot as «Multi-write completion» \| «Separate commits for stock, flag, history and delete: a reload or a second device between two of them deducted the stock twice and rewrote the history's `completedAt`» \| «One transaction that reads the session first (`finalizeCookingTx`): the first device deletes it, the second gets `'already-finished'` and writes nothing (2026-12-10, `cooking-finalize.test.ts`)». Paragraph `:240` «Pantry deduction at completion» rewritten: «`Termina cottura` first checks on the server that the session is still open and re-reads the pantry; if either read fails it stops, writes nothing and says why (`finishCookingErrorMessage`: `unavailable` → «Serve la connessione…»). With matches it opens `PantryDeductionDialog`; `finalizeCookingTx` then writes stock, aliases, history (`entryId` = session id) and the session delete in ONE transaction. A session already closed elsewhere (another device, abandoned, recipe deleted) gets the neutral toast «Questa cottura è già stata chiusa altrove.». A session left half-way by the old multi-step completion (`pantryDeducted: true`, no history) still opens and closes with `Termina cottura` without deducting again. The abandon path never deducts nor writes history. Details: [doc/guide/pantry-matching.md](doc/guide/pantry-matching.md#end-of-cooking-deduction).» Paragraph `:414`: in its list of gotcha names, «Two updates on one doc in a `writeBatch`» → «Stock written as an absolute qty». Each change replaces the text it names; measured with node (old `:116` 312, `:117` 463, `:240` 391 characters; new 487, 391, 898; `:414` −8). | +602 |
| doc/guide/pantry-matching.md | Starting from the text specs 06, 07, 10, 15, 16, 18, 19 and 20 leave. «Where it lives» table as 10, 18 and 19 leave it: row «Firestore writes» → `src/lib/firebase/pantry.ts` — `applyStockChanges`, `addPantryItemAlias`; `src/lib/firebase/cooking-finalize.ts` — `finalizeCookingTx`; new row «Stock arithmetic» → `src/lib/utils/pantry-stock.ts`. Tests list as 10, 18 and 19 leave it: + `pantry-stock.test.ts` (and, outside `src/lib/utils/`, `src/lib/firebase/pantry.test.ts`, `cooking-finalize.test.ts`). The alias section as 18 and 19 leave it (18 keeps the `arrayUnion` sentence of `:60-62`): that sentence → «Write aliases only with `arrayUnion`: `addPantryItemAlias()`, or `StockChange.addAliases` inside `applyStockChanges()` (one update with the stock change on the same entry)». `:96-97` (no earlier spec rewrites it): + «Stock writes are deltas applied in a transaction, so the 2-min cache delays the DISPLAY only». `:116` (no earlier spec rewrites it) «Category `altro` (the explicit fallback …)» → «Category: the department the list shows (`classifyIngredientDepartment`: override → dictionary → nearest entry → fallback); an existing entry keeps its own, and its category and position are written only when changed in the sheet». The `:117-120` bullets as spec 10 rewrites them: the clause on several rows on one existing entry becomes «one `add` change per entry, composed in the transaction» and the reason «(two updates on one doc in a batch keep only the last)» goes. «End-of-cooking deduction» `:133-135` (no earlier spec rewrites it) rewritten: one transaction (`finalizeCookingTx`: session guard → stock + aliases → history at the session id → delete); before the dialog a server check of the session and a pantry re-read, and if either fails the finish stops with nothing written («Serve la connessione…» offline); a session gone = the neutral toast «Questa cottura è già stata chiusa altrove.»; a legacy `pantryDeducted` session stays openable and closes with «Termina cottura» without deducting; an entry deleted meanwhile is skipped; stock clamps to 0, entries are never deleted. One sentence on the pantry form (`changedPantryFields`: only the changed fields, qty and unit together) in the paragraph spec 10 adds on the pantry page. | +1,200 |
| doc/guide/guided-testing.md | Record of this guided test (fixtures, phases, outcomes, what the tour did not cover) and the measured facts «a transaction's read of a deleted document is `permission-denied` on the emulators» and the C3b seconds and error code. | +800 |
| Draft Release Temp.md | Bug Fixes: «La dispensa non perde più un acquisto o un consumo registrato da un altro dispositivo» · «Terminare la stessa cottura su due dispositivi scala la dispensa una volta sola e non dà errore» · «I prodotti nuovi aggiunti dalla lista finiscono nel loro reparto, non più in "Altro"» · «Modificare un prodotto in dispensa salva solo i campi cambiati». Note for the release: «Dopo l'aggiornamento ricarica le schede dell'app già aperte». | +750 |
| WORKFLOW.md § 3 | Starting from the text spec 20 leaves: the `Browser tests:` line keeps its words, its test count (+6) and whole-run wall time are re-measured after the run. | ≈ 0 |
| README.md, SETUP, DESIGN.md | none (flows and visuals unchanged) | 0 |
| Comments | `types/pantry.ts` (4.2), `types/index.ts:324-330` (`@deprecated`), `pantry-batch.ts:16-31`, `pantry-deduction.ts:147-152`, `cooking-sessions.ts:25-30`, `cooking-history.ts`, `cooking/page.tsx:88-90`, :148-150 (deleted), :301-338, `AddCheckedToPantrySheet.tsx:47-53`, :61-70, :95-97, `pantry.ts` (4.6), `pantry-form.ts` (`changedPantryFields`), `PantryAddSheet.tsx` (edit branch). | — |

---

## 10. Out of scope

- Cooking target (`CookingTarget`, `CookingSession.targets`), «cucinato» marks, `targets` in
  `finalizeCookingTx` → **22** cooking-target-cooked-marks.
- Stock allocation across rows, the «already added» memory after «Aggiungi alla dispensa» (D56), the alias
  exception when exact entries are empty (G1-pantry-6) → **23** pantry-allocation-list.
- Stale cooking sessions, «Riprendi/Ricomincia» (D20) → **25** cooking-sessions-stats.
- Server-certified reads for `getPantryItems` (the `fetchQuery` before the dialog and the sheet's rows still use
  `getDocs`), the cooking page's offline state, and building «Aggiungi alla dispensa» rows on a fresh read (the
  «→ diventa …» preview and the create-vs-increment choice on a ≤ 2 min copy) → **27** offline-certified-reads.
- Double-tap lock, write timeout and pending indicator on «Termina cottura», «Salva in dispensa», «Consumato»
  (`runGuardedWrite`) → **28** offline-guarded-writes.
- Pantry entries already saved in «Altro» by the old batch: no migration (adopted, § 3 point 6); the remedy is the
  entry's category in the pantry. Any bulk «sistema reparti» → next planning session, shopping-list area.
- Batch Cooking (one session, several targets, one stock write) and flour blends (one demand on several entries)
  → next planning session; `applyStockChanges(…, tx)` and `finalizeCookingTx` are their doors.

---

## 11. Contracts and files

**Created (shared across the series):**
- `applyStockChanges(userId: string, input: { creations: PantryCreateData[]; changes: StockChange[] }, tx?:
  Transaction): Promise<{ applied: Array<{ itemId: string; qty: number }>; skipped: Array<{ itemId: string;
  reason: 'missing' }> }>` — `src/lib/firebase/pantry.ts` (return type named `StockChangesResult`).
  **Explicit change to the callers first listed in the planning session:** `PantryAddSheet` is not a caller (the form edit stays
  `updatePantryItem`, writing only the changed fields, § 3 point 13); the `set` op stays in the type for future
  callers. Callers here: `finalizeCookingTx`, `AddCheckedToPantrySheet`, `usePantry().changeStock`
  (`PantryItemQuickSheet`).
- `StockChange = { itemId: string; op: StockOp; extra?: Partial<Pick<PantryItem, 'categoryId' | 'position' |
  'purchased' | 'expires' | 'unit'>>; addAliases?: string[] }`, `StockOp`, `PantryCreateData` —
  `src/types/pantry.ts`. **Explicit change to the contract as first drafted:** `addAliases?: string[]` is ADDED
  (additive; every value of the first shape stays valid). Reason: an alias and a deduction on one entry must be one
  update (§ 3 point 8).
- `finalizeCookingTx(args: FinalizeCookingArgs): Promise<'done' | 'already-finished'>` with `FinalizeCookingArgs
  = { userId: string; sessionId: string; recipe: Recipe; servings: number | null; changes: StockChange[];
  aliases: Array<{ itemId: string; canonicalKey: string }> }` — `src/lib/firebase/cooking-finalize.ts` (new).
  **Explicit change:** created WITHOUT the `targets: CookingTarget[]` of the first draft, because `CookingTarget` is
  born in spec 22. Spec 22 therefore CHANGES this signature, it does not find it unchanged: `FinalizeCookingArgs`
  gains `targets: CookingTarget[]` (required), the page call adds `targets: cookingSession.targets ?? []`, and the
  transaction gains the writes that use it. spec 22 states it in its § 4 (`cooking-finalize.ts`, «Spec 21
  creates `FinalizeCookingArgs` WITHOUT…») and in its § 11 («extended here»). Every other field is identical.

**Created (behaviours other specs follow; page-local in `src/app/(dashboard)/ricette/[id]/cooking/page.tsx`):**
- `finishCookingErrorMessage(err: unknown): string` — module-level, page-local: `code === 'unavailable'` →
  «Serve la connessione per terminare la cottura: non è stato salvato nulla. Riprova quando sei online.», anything
  else → «Errore durante la chiusura della cottura.». Used by 27 and 28.
- `leaveAlreadyFinished(): void` — inside the page component: closes the dialog, invalidates
  `['cookingSessions', uid]` and the pantry, toast «Questa cottura è già stata chiusa altrove.», navigates to
  `/cotture-in-corso`. Used by 25 and 28.
- Rule (a), § 3 point 19: «Termina cottura» with the session check (`isCookingSessionOpen`) or the pantry re-read
  (`fetchQuery` with `staleTime: 0`) rejected STOPS in the `catch` of `handleFinishCooking`: no dialog, nothing
  written, banner from `finishCookingErrorMessage`. Spec 27 makes the pantry read server-certified and follows
  this catch unchanged.
- Rule (b), § 3 point 20: a session left half-way by the old completion (`pantryDeducted: true`, history never
  written) stays openable (the open path does not read the flag) and closes with «Termina cottura» without
  deducting (page rows `[]`, transaction skips the stock). Specs 25 and 27 follow it.

**Created (local):** `nextStockQty`, `composeStockWrite`, `groupStockChanges`, `withAliasChanges`,
`partitionByExisting`, `StockWrite` — `src/lib/utils/pantry-stock.ts` (new); `buildDeductionAliases(deductions:
ConfirmedDeduction[]): Array<{ itemId: string; canonicalKey: string }>` — `pantry-deduction.ts`;
`describeSkippedPantryRows(count: number): string` — `pantry-batch.ts`; `changedPantryFields(opened:
PantryItemWriteData, edited: PantryItemWriteData): Partial<PantryItemWriteData>` — `pantry-form.ts`;
`useDepartmentOverrides()` also returns `isFetched: boolean` (additive); `isCookingSessionOpen(sessionId: string,
recipeId: string, userId: string): Promise<boolean>` — `cooking-sessions.ts`; `cookingHistoryEntryData(input:
CookingHistoryEntryInput)` — `cooking-history.ts`; `usePantry().changeStock` (mutation of `StockChange`).
Changed signatures: `buildPantryDraftRows(checked, pantryItems, overrides: Record<string, string>)`;
`buildPantryDeductionUpdates(deductions): StockChange[]`; `buildPantryBatchOps(rows, today): { creations:
PantryCreateData[]; changes: StockChange[] }`. Deleted: `applyPantryBatch`, `applyPantryDeductions`,
`PantryBatchOp`, `createCookingHistoryEntry`, `CreateCookingHistoryEntryInput`.

**Used:** `roundPantryQty`, `scalePantryQty`, `willSaveDraftRow`, `pantryItemToForm`, `pantryFormToWriteData`,
`PantryItemWriteData` (10); `isPermissionDeniedError`,
`seedCookingSession` (12); `ownerUnchanged()` rule constraint (13); `seedAdHocGroup` (07);
`classifyIngredientDepartment`, `canonicalIngredientKey`, `matchIngredientToPantry` (unchanged signatures,
19/20); `seedPantryItem` with optional fields (10).

**Files touched:** `src/types/pantry.ts`, `src/types/index.ts`, `src/lib/utils/pantry-stock.ts` (new),
`src/lib/utils/pantry-deduction.ts`, `src/lib/utils/pantry-batch.ts`, `src/lib/utils/pantry-form.ts`,
`src/lib/hooks/useDepartmentOverrides.ts`, `src/components/pantry/PantryAddSheet.tsx`, `src/lib/firebase/pantry.ts`,
`src/lib/firebase/cooking-finalize.ts` (new), `src/lib/firebase/cooking-sessions.ts`,
`src/lib/firebase/cooking-history.ts`, `src/lib/hooks/usePantry.ts`,
`src/app/(dashboard)/ricette/[id]/cooking/page.tsx`, `src/components/pantry/PantryItemQuickSheet.tsx`,
`src/components/shopping-list/AddCheckedToPantrySheet.tsx`; tests `src/lib/utils/pantry-stock.test.ts` (new),
`pantry-deduction.test.ts`, `pantry-batch.test.ts`, `src/lib/firebase/pantry.test.ts` (new),
`cooking-finalize.test.ts` (new), `src/lib/utils/pantry-form.test.ts`, `src/components/pantry/PantryAddSheet.test.tsx`,
`src/components/pantry/PantryItemQuickSheet.test.tsx`,
`src/components/shopping-list/AddCheckedToPantrySheet.test.tsx` (new), `e2e/pantry-stock.spec.ts` (new); docs
CLAUDE.md, AGENTS.md, `doc/guide/pantry-matching.md`, `doc/guide/guided-testing.md`, `Draft Release Temp.md`,
WORKFLOW.md § 3 (test line).

---

## 12. Size and model

Size **M** (one area: pantry stock and the end of cooking; 16 source files, most edits small; two new Firestore
modules). Model **Opus 5.5 · medium**: it creates shared contracts (`applyStockChanges`, `StockChange`,
`finalizeCookingTx`) that 22, 23 and the Batch Cooking session reuse, and it is concurrency work on
transactions. Medium is enough: the code is already written and type-checked, and every criterion is closed by
a test.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **M**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/21-pantry-stock-transactions.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/21-pantry-stock-transactions.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 21 nella tabella dell'indice passano a «implemented <data>»
```
