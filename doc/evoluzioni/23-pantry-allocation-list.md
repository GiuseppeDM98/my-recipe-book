# 23 — Shopping list: pending needs, stock allocation across rows, already-added memory

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 06, 07, 08, 10, 12, 16, 19, 21, 22 · **Size**: L · **Model**: Opus 5.5 · medium

Line numbers: commit de6e64a, 2026-12-10.
Builds on the series contracts of 06 (shopping persistence), 07 (ad-hoc lifecycle), 08 (plan replacement), 19 (canonical key v2), 21 (transactional stock), 22 (cooking targets and cooked marks). Implement after 22. Spec 22 already delivers: `IngredientContribution.targetKey`, `aggregatePendingNeeds`/`PendingNeed`, the hook output `cookedItemIds`, the «Già cucinato» section (`CookedItemsSection.tsx`), the ad-hoc mark `AdHocShoppingRecipe.cookedAt` with `isAdHocGroupCooked(group)`, and the skip of cooked rows and cooked groups in `pantryInfoById`, `pantryOwnedIds`, `progress`, `visibleItems` and `checkedForPantry`. This spec does not recreate any of them.

## 1. The problem today

**G4-g4-pantry-coverage-double-counted-plan-adhoc-2** — severity high (items silently never bought).
`src/lib/hooks/useShoppingList.ts` `pantryInfoById` :541-556 calls `classifyPantryAvailability(name, quantity, pantryItems)` once per row: plan rows :551, each ad-hoc group's items :552-554. Nothing accumulates. `classifyPantryAvailability` (`src/lib/utils/ingredient-matching.ts` :273-299) returns `in-pantry` when that one row fits the whole stock (:285-287). Proof: pantry «Spaghetti 500 g», plan row «spaghetti 500 g», ad-hoc row «Spaghetti 400 g» → both `in-pantry`; `pantryOwnedIds` :563-576 parks both in «Hai già in casa»; `progress` :581-599 skips both. 400 g are never bought. Spec 22 keeps one classification per row (with the pending quantity), so the defect survives it.

**G4-g4-pantry-coverage-double-counted-plan-adhoc-4** — severity medium.
Same loop; the shortfall `amountToBuyBase` (:310-315) subtracts the whole stock from each row. Stock 300 g, rows 500 g + 400 g → «mancano 200 g» and «mancano 100 g» = 300 g, real need 600 g. `src/lib/utils/pantry-batch.ts` `buildIncrementRow` :139-172 prefills with the same formula (:153-155) and `buildPantryBatchOps` :221-286 sums the increments: +300 g.

**G5-g5-adhoc-snapshot-vs-recipe-lifecycle-6** — severity medium.
`src/lib/firebase/shopping-adhoc.ts` `addRecipeToAdHocShoppingList` :39-70 copies ingredients one by one (:54-61): «burro 50 g» and «burro 30 g» of one recipe are two rows. Each is classified alone (useShoppingList :552-554): 50 ≤ 60 and 30 ≤ 60, both `in-pantry`, both parked; the missing 20 g appear nowhere. Same across two ad-hoc groups.

**G1-pantry-6** — severity medium (narrow trigger).
`matchIngredientToPantry` :82-100 returns the exact entry whatever its stock (:89-92); the alias branch (:94-97) is never reached. With [«Parmigiano» 0 g, «Parmigiano Reggiano» 300 g aliased `parmigian`] the match is the empty exact entry → `comparePantryStock` 'empty' (:210) → `none` (:296-297): the list says to buy, and `pantry-deduction.ts` :82-84 excludes the line, so the 300 g are never deducted. `ingredient-matching.test.ts` :93 pins "exact wins over alias even with less stock" only with stock > 0. Trigger: the exact entry is created or renamed after the alias was confirmed.

**G4-g4-week-list-ignores-cooked-meals-2** — severity medium.
After «Aggiungi alla dispensa» the saved rows stay checked (`AddCheckedToPantrySheet.tsx` :51-52 comment, `handleSave` :84-103 never touches checks). Parking depends only on current stock (useShoppingList :563-576). When cooking deducts stock below the need, the row leaves «Hai già in casa», is back in `visibleItems` (`ShoppingListContent.tsx` :166) still checked, re-enters `checkedForPantry` (:214-223), the button returns (:301-306) and `buildIncrementRow` proposes the shortfall again: the same purchase can be added twice. `doc/guide/pantry-matching.md` :123-124 ("prevents adding the same purchase twice") only holds while stock covers the row. The cooked-meals half of the defect (the week list counting meals already cooked) is closed by spec 22's `aggregatePendingNeeds`; the batch still prefills `displayQuantity` (`ShoppingListContent.tsx` :214-217), the week's quantity, after 22.

**G5-g5-adhoc-snapshot-vs-recipe-lifecycle-8** — severity low.
`removeAdHocItem` (useShoppingList :629-636) filters items and keeps the group with `items: []`; a recipe of only trivial ingredients also yields `items: []` (shopping-adhoc :54-61). `AdHocRecipeGroup.tsx` :44 needs `items.length > 0` for «Hai già tutto in casa», so the header shows «Titolo 0/0» (:58-60) over nothing; `ShoppingListContent.tsx` :85-86 sets `hasAdHoc` true, so the empty state never shows.

**G1-shopping-13** — severity medium.
A check is tied to the id only (`aggregateIngredients` :228 `id = toSlug(key)`; checks restored at useShoppingList :187, `checkedIds` :527). Buying 200 g, then adding a dinner or raising people to 4, brings the same row to 500 g still checked: the extra 300 g show struck through. «Aggiungi alla dispensa» then prefills 500 g (`ShoppingListContent.tsx` :214-217) for a 200 g purchase. AGENTS.md :376 keeps checks across scaling but never distinguished an increase after the purchase.

## 2. Goal and acceptance criteria

The list shares each pantry entry's stock among the rows that match it, remembers what was already put in the pantry, and stops calling "bought" a row that grew after the check.

- **AC1** Stock 300 g, plan «spaghetti 500 g», ad-hoc «Spaghetti 400 g» → plan row «mancano 200 g», ad-hoc row «Resta in dispensa: 0 g · mancano 400 g»; saving both adds +600 g to the entry. Proof: Jest `shares one entry's stock between the plan and the ad-hoc rows`; E2E `adds the real shortfall of plan and ad-hoc rows to one entry` (pantry doc `qty` = 900).
- **AC2** Contested stock goes first to rows already added with «Aggiungi alla dispensa», then to plan rows by nearest pending meal (day, then canonical meal order), then to ad-hoc groups by `addedAt`, then list position. Proof: Jest `gives the stock to the nearest plan meal first`, `serves ad-hoc groups by when they were added`, `serves plan rows before ad-hoc rows`, `a row already added keeps the stock it brought`.
- **AC3** Two rows of one recipe (burro 50 g + 30 g, stock 60 g): the first parks, the second shows «Resta in dispensa: 10 g · mancano 20 g». Proof: Jest `parks only the first of two rows the stock covers one at a time`, `allocationBadgeLabel shows what is left for the row`.
- **AC4** A row re-included with «Mi serve comunque» is classified and takes no stock. Proof: Jest `a re-included row takes no stock`.
- **AC5** One row alone classifies exactly as `classifyPantryAvailability`. A merged row («200 g + q.b.») keeps its badge without amount and takes its readable part (200 g) from the entry. Proof: Jest `a single row matches classifyPantryAvailability` (table of 8 cases), `a merged row takes its readable part of the entry`; the tests of `ingredient-matching.test.ts` as left by spec 19 stay green.
- **AC6** An exact entry at 0 yields to a confirmed alias with stock; exact with stock still wins. Proof: Jest `an empty exact entry yields to a stocked alias`, `exact with stock wins over a richer alias`; E2E `uses a stocked alias when the exact entry is empty`.
- **AC7** Cooked meals (spec 22): rows of only cooked meals and cooked groups ask the pantry for nothing; a partly cooked plan row shows «Ancora da cucinare: 250 g», takes its pending share of stock, and sends that share to the batch. The «Già cucinato» section, the count and the parking of cooked rows stay as 22 delivers them. Proof: Jest `demands skip cooked rows and cooked groups and use the pending quantity`, `the first pending meal skips cooked meals`; E2E `adds only the share of meals still to cook`.
- **AC8** A dismissed suggestion («Non è lo stesso») stays dismissed. Proof: hook test `a dismissed suggestion stays dismissed`.
- **AC9** A check records the quantity on screen; if the row later asks for more, it shows unchecked with «Spuntato con 200 g: ora ne servono 500 g»; a tap re-checks it at the new quantity. Equal or smaller keeps the check; checks without a recorded quantity behave as today. Proof: Jest `hasQuantityIncreased` table, `only checked rows whose quantity grew`, `a tap clears the stored mark of the tapped row only and records its quantity`; hook test `tapping a grown row re-checks it at the new quantity`; E2E `a row that grew after the check is to buy again` (asserts `shoppingCheckedQuantities.<id>`).
- **AC10** After «Aggiungi alla dispensa» the saved rows stay checked and are never offered to the batch again (reload, stock drop after cooking). While a saved row is in the visible list it shows «Già messo in dispensa»; a saved row parked in «Hai già in casa» shows its stock caption only, as every parked row. A tap on the row clears its mark. Ad-hoc marks are written in the same transaction as the stock; plan marks right after it. A second device with a stale list does not add again an ad-hoc row another device already saved. Proof: Jest `a tap clears the stored mark of the tapped row only and records its quantity`, `Azzera spunti clears stored marks`, `undo restores the stored mark`, `local migration keeps stored marks and quantities`; firebase unit tests `storeCheckedInPantry writes stock and ad-hoc marks in one transaction`, `storeCheckedInPantry skips ad-hoc rows already stored`, `storeCheckedInPantry retries without a deleted entry`; E2E `remembers rows already added to the pantry` (asserts `shoppingStoredIds` and `adHocShoppingRecipes[i].items[j].storedInPantry`).
- **AC11** Removing the last item of a group removes the group; a persisted empty group renders «Nessun ingrediente da comprare» with its trash icon and does not hide the empty state. Proof: Jest `removing the last item removes the group`; component test `an empty group does not block the empty list`.
- **AC12** No `undefined` reaches Firestore; ad-hoc flags are `true` or absent. Proof: Jest `no undefined anywhere` (JSON replacer).
- **AC13** Owner-only holds for the new fields. Proof: E2E negative pair: the intruder's `writeStatusAs` (spec 13) on `shoppingStoredIds` → 403, the owner's → 200, owner data unchanged after the denied write.

## 3. Decisions

Owner decisions:
- **D56** (owner): after «Aggiungi alla dispensa» the app remembers the item was added. Here: per-row mark, plan and ad-hoc, cleared by a tap on that row.
- **D58** (owner): closed section «Già cucinato». Delivered by spec 22; here rows in it also take no stock.
- **D57** (owner, spec 22): ad-hoc group shows «Cucinata il…» (`cookedAt`). Used, not changed: a cooked group's items take no stock.
- **D59** (owner): correct sums for old plans; the legacy invariant protects scaling only. Here: allocation applies to old plans too; legacy slots still never enter `scaleQuantity()`.
- **D29** (owner): «Azzera spunti» clears plan and ad-hoc checks. Here it clears stored marks and recorded quantities too.
- **A1** (adopted, reversible, 2026-12-10): the app needs the network. The store transaction is online-only like every write.
- **D67** (owner, 2026-12-10): the offline check log (spec 29) keeps check marks only, no quantity. Here: a check replayed from it reaches `set-checked` with `quantities: {}`, which keeps any entry already recorded and otherwise reads as a check without a recorded quantity (AC9's last clause). Nothing to build here.
- **D61** (owner, 2026-12-10): real Anthropic calls are authorized for specs 01-03 only. This spec makes none.
- Adopted earlier in the planning session (reversible): contested stock → plan meals first from the nearest, then ad-hoc; plan marks written best effort outside the transaction. The department of new pantry items is prefilled from the chain — spec 21's work, kept untouched.

Adopted, reversible (with reason):
- **Allocation computes from the single-row comparison plus a remainder**, not by cloning the pantry and calling `classifyPantryAvailability` per row (the first sketch of the planning session). Reason: one pass, keeps `missingQuantity` formatting and suggestion rules identical, and exposes `availableBase`/`buyBase` without re-parsing. Reversible: same signature.
- **Rows already added are served first.** Reason: the stock they brought is theirs; otherwise an unchecked plan row parks on an ad-hoc purchase and the stored ad-hoc row, excluded from the batch, never gets its share bought.
- **Not comparable rows take nothing** («q.b.», pieces vs grams); **a merged row takes its readable part** («200 g + q.b.» takes 200 g on a grams entry). Reason: a pure «q.b.» has no amount; a merged row has one, and ignoring it would let a later row park on stock it uses.
- **An exhausted entry still shows** (badge with the full quantity); an entry empty in the pantry says nothing as today. Reason: the user must see the earlier row took it.
- **Remainder rounded to 1e-6** base units. Reason: «2,3 hg» parses to 229.99999999999997 g.
- **Exact vs alias**: exact wins unless every exact entry is at 0 and the alias has stock. Reason: entries clamp at 0 and are never deleted; an emptied twin must not hide the shelf. Narrowest change that fixes G1-pantry-6; matching stays non-fuzzy.
- **Checked quantity = map `shoppingCheckedQuantities`** (id → quantity text), not a quantity encoded in the id. Reason: ids and check marks stay what 19 defined; the map entry is set/deleted with `FieldPath`, per item.
- **"Increased" fails safe**: unparsable or dimension change with different text counts as increased. Reason: one tap re-checks; hiding an amount not bought is the worse failure.
- **The stored mark is cleared by a tap on that row only**, as its own `set-stored` op; `set-checked` never touches it. Reason: 19's `planItemIdChange` re-checks siblings that share a v1 id; clearing marks inside `set-checked` would wipe theirs too.
- **Ad-hoc stored mark = `AdHocShoppingItem.storedInPantry?: true`**, not the `users/{uid}.adHocStoredItemIds` array of the first draft. Reason: since spec 06 every ad-hoc write is a transaction on a fresh read, so a field on the item is no longer exposed to a cached rewrite; the mark leaves with its item or group (no orphans); the list already reads the groups (no extra read). Same reasoning as 22's `cookedAt`.
- **Plan rows send `pendingQuantity` to the batch.** Reason: cooked meals' share was already taken from stock at cooking (spec 21/22 deduction).
- **Empty group removed with its last item** (changes 06's `removeAdHocItem`). Reason: an empty group is only a header.

Overturned: none.

## 4. The solution

### 4.1 Data (Firestore, lazy dual read, `null` never `undefined`)

`meal_plans/{id}` (`src/types/index.ts` `MealPlan` :516-544, shopping fields :534-541):
- `shoppingCheckedQuantities?: Record<string, string>` «nuovo». Absent or a map, **never null** (a nested `FieldPath` update on a null parent fails). Absent reads as `{}`. Written per entry by `setMealPlanShoppingChecked`; 08's `buildPlanReplacement` writes `{}`.
- `shoppingStoredIds?: string[] | null` «nuovo». `null`/absent reads as `[]`; arrayUnion/arrayRemove; `buildPlanReplacement` writes `[]`.
- `cookedSlotKeys` is spec 22's (read only here).

`users/{uid}.adHocShoppingRecipes[].items[]` (`AdHocShoppingItem` :595-606): `storedInPantry?: true` «nuovo», true or absent like `pantryIncluded`. 07's carry-over spreads the previous item, so the mark rides along on an open-group refresh; 22's restart of a cooked group rebuilds the items without it.

localStorage (week without a plan, 06): `PlanShoppingState` gains the two fields; `localMigrationOps` carries them.

No rule or index change: `firebase/firestore.rules` :64-69 (meal_plans) and :14-20 (users) are owner-only without field lists.

### 4.2 Pure modules (run in the planning session)

What ran on 2026-12-10 (the runner is not in the repo; the code is below): the de6e64a sources (`ingredient-aggregator.ts`, `ingredient-matching.ts`, `meal-types.ts`, `types/index.ts`) patched with spec 22's `targetKey` pushes and `cookedAt`, the code below, and spec 06's `shopping-state.ts` with these changes, transpiled with the repo's TypeScript: 37 checks, **37/37 green**. 30 mutations (listed in § 6): **30/30 red**. `tsc --strict --noEmit` on the patched modules with the repo's `src/types`: **0 errors**. `npx jest src/lib/utils/ingredient-matching.test.ts` at de6e64a: **44/44 green**; its exact-over-alias case (:93) has stock > 0 and was reproduced against the patched matcher.

**`src/lib/constants/meal-types.ts`** — new export:
```ts
/** Position of a meal in the day for ordering; legacy course types after every selectable one. */
export function mealTypeOrder(mealType: MealType): number {
  const index = SELECTABLE_MEAL_TYPES.indexOf(mealType);
  return index === -1 ? SELECTABLE_MEAL_TYPES.length : index;
}
```

**`src/lib/utils/ingredient-aggregator.ts`** (as left by 22):
- New export `earliestPlanMeal`, and spec 22's `PendingNeed`/`aggregatePendingNeeds` gain `firstPending` (explicit change to 22, §11). The body keeps 22's two `aggregateIngredients` calls; the pending aggregate's `recipeSource` gives the first meal:
```ts
/** The meal that comes first in the week: lower day, then canonical meal order. */
export function earliestPlanMeal(
  sources: ShoppingItem['recipeSource']
): { dayIndex: number; mealType: MealType } | null {
  let best: { dayIndex: number; mealType: MealType } | null = null;
  for (const s of sources) {
    if (
      !best ||
      s.dayIndex < best.dayIndex ||
      (s.dayIndex === best.dayIndex && mealTypeOrder(s.mealType) < mealTypeOrder(best.mealType))
    ) {
      best = { dayIndex: s.dayIndex, mealType: s.mealType };
    }
  }
  return best;
}

export interface PendingNeed {
  pendingQuantity: string | null;   // 22's doc unchanged
  allCooked: boolean;               // 22's doc unchanged
  /**
   * The earliest meal still to cook behind the row (day, then canonical meal order):
   * the pantry hands its stock to the nearest meal first. null when allCooked.
   */
  firstPending: { dayIndex: number; mealType: MealType } | null;
}

export function aggregatePendingNeeds(
  contributions: IngredientContribution[],
  cookedKeys: ReadonlySet<string>
): Map<string, PendingNeed> {
  const pendingById = new Map(
    aggregateIngredients(contributions.filter(c => !cookedKeys.has(c.targetKey))).map(
      item => [item.id, item] as const
    )
  );
  const needs = new Map<string, PendingNeed>();
  for (const item of aggregateIngredients(contributions)) {
    const pending = pendingById.get(item.id);
    needs.set(
      item.id,
      pending === undefined
        ? { pendingQuantity: null, allCooked: true, firstPending: null }
        : {
            pendingQuantity: pending.displayQuantity,
            allCooked: false,
            firstPending: earliestPlanMeal(pending.recipeSource),
          }
    );
  }
  return needs;
}
```

**`src/lib/utils/ingredient-matching.ts`**
- `matchIngredientToPantry` :89-97 becomes the code below. 19's v1 legacy-alias branch stays after the v2 alias check, unchanged. An empty exact entry with only a v1-keyed alias in stock still resolves to the exact entry (accepted: such an alias is re-confirmed under v2 on its first use).
```ts
  const exact = pickHighestStock(pantryItems.filter(item => canonicalIngredientKey(item.name) === key));
  const alias = pickHighestStock(pantryItems.filter(item => (item.aliases ?? []).includes(key)));
  // Exact wins over alias — unless every exact entry is empty and a confirmed alias still has
  // stock: stock clamps to 0 and entries are never deleted.
  if (exact && !(exact.qty <= 0 && alias !== null && alias.qty > 0)) return { item: exact, confidence: 'exact' };
  if (alias) return { item: alias, confidence: 'alias' };
```
  (`pickHighestStock` :102-108 picks the highest stock, so `exact.qty <= 0` means every exact entry is empty.)
- New, after `classifyPantryAvailability`:
```ts
export interface PantryDemand {
  rowId: string;
  name: string;
  /** What the row still needs: a plan row's pendingQuantity, an ad-hoc item's quantity. */
  quantity: string;
  /** Compared element by element, lower first; equal orders keep the input order. */
  order: number[];
  /** False for a row re-included with "Mi serve comunque": classified, never taking stock. */
  consumesStock: boolean;
}

export type PantryAllocation = PantryMatchInfo & {
  /** Stock left for this row when its turn came (base unit); null when not comparable. */
  availableBase: number | null;
  /** Base amount the row still buys (badge and batch prefill); null when not comparable. */
  buyBase: number | null;
};

const NOT_COMPARABLE = { availableBase: null, buyBase: null };

function compareDemandOrder(a: number[], b: number[]): number {
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

// Strips float noise from a running remainder (2,3 hg read as 229.99999999999997 g).
function roundBase(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

// Sum of the " + " segments that compare with the entry (same dimension; same count
// unit for counts); 0 when none does or the quantity is not a concatenation.
function comparablePartBase(quantity: string, item: PantryItem): number {
  if (!quantity.includes(' + ')) return 0;
  const stock = parsePantryQty(item);
  let sum = 0;
  for (const segment of quantity.split(' + ')) {
    const parsed = parseQuantity(segment);
    if (!parsed || parsed.dimension !== stock.dimension) continue;
    if (parsed.dimension === 'count' && !areSameCountUnit(parsed.unit, stock.unit)) continue;
    sum += parsed.baseValue;
  }
  return roundBase(sum);
}

/**
 * Classifies every shopping row against the pantry, sharing each entry's stock
 * among the rows that match it.
 *
 * WHY: classifying rows one by one against the whole stock lets two rows of 300 g
 * both count a 500 g entry as theirs — both park in "Hai già in casa" and 100 g are
 * never bought — and with partial stock every "mancano" comes out short. Here an
 * entry's stock is handed out in `order` (rows already added to the pantry first,
 * then plan meals, nearest first, then the "Voglio preparare questo" groups by when
 * they were added): a row covered by what is left takes it, the rows after it see
 * the remainder.
 *
 * - A row re-included with "Mi serve comunque" (consumesStock false) is classified
 *   against what is left and takes nothing: it is bought in full anyway.
 * - A row whose quantity does not compare with the entry ("q.b.", pieces vs grams)
 *   gets a badge without amount and takes nothing: there is no amount to take. A
 *   merged row ("200 g + q.b.") gets the same badge but takes its readable part of
 *   the entry's kind (200 g), so the rows after it see what is really left.
 * - An entry whose stock earlier rows took entirely still shows (a badge with the
 *   whole quantity to buy); an entry that is empty says nothing, as before.
 * - Matching, suggestions, comparability and the shortfall formula are the
 *   single-row rules (matchIngredientToPantry, comparePantryStock, amountToBuyBase
 *   with the remainder in place of the whole stock).
 */
export function allocatePantryStock(demands: PantryDemand[], pantryItems: PantryItem[]): Map<string, PantryAllocation> {
  const remainingById = new Map<string, number>();
  const allocation = new Map<string, PantryAllocation>();
  const ordered = demands
    .map((demand, index) => ({ demand, index }))
    .sort((a, b) => compareDemandOrder(a.demand.order, b.demand.order) || a.index - b.index);

  for (const { demand } of ordered) {
    const match = matchIngredientToPantry(demand.name, pantryItems);
    if (match.item === null) {
      const candidates = match.suggestions.filter(candidate => candidate.qty > 0);
      allocation.set(demand.rowId, candidates.length > 0
        ? { kind: 'suggestion', candidates, ...NOT_COMPARABLE }
        : { kind: 'none', ...NOT_COMPARABLE });
      continue;
    }
    const item = match.item;
    const stock = comparePantryStock(demand.quantity, item);
    if (!stock.comparable) {
      // A merged row ("200 g + q.b.") still uses its readable part of the entry's kind.
      if (stock.reason === 'unparsable' && demand.consumesStock) {
        const part = comparablePartBase(demand.quantity, item);
        if (part > 0) {
          const before = remainingById.get(item.id) ?? roundBase(parsePantryQty(item).baseValue);
          remainingById.set(item.id, roundBase(Math.max(0, before - part)));
        }
      }
      allocation.set(demand.rowId, stock.reason === 'empty'
        ? { kind: 'none', ...NOT_COMPARABLE }
        : { kind: 'badge', item, missingQuantity: null, ...NOT_COMPARABLE });
      continue;
    }
    const available = remainingById.get(item.id) ?? roundBase(stock.availableBase);
    const required = roundBase(stock.requiredBase);
    const buyBase = available > 0 && available < required ? roundBase(required - available) : required;
    if (demand.consumesStock) remainingById.set(item.id, roundBase(Math.max(0, available - required)));
    allocation.set(demand.rowId, available > 0 && available >= required
      ? { kind: 'in-pantry', item, availableBase: available, buyBase }
      : { kind: 'badge', item, missingQuantity: formatBaseAmount(buyBase, stock.dimension, item), availableBase: available, buyBase });
  }
  return allocation;
}
```
`parseQuantity` and `areSameCountUnit` are already imported/defined in this module (:1-11, :237-239).

**`src/lib/utils/shopping-state.ts`** (spec 06's module, with 22's `isAdHocGroupCooked`; changes only):
- `PlanShoppingState` += `checkedQuantities: Record<string, string>`, `storedIds: string[]`; `emptyPlanShoppingState`/`isPlanShoppingStateEmpty` include them.
- `PlanShoppingOp` `set-checked` += `quantities: Record<string, string>`; new `{ kind: 'set-stored'; ids: string[]; stored: boolean }`. `AdHocShoppingOp` += `{ kind: 'set-stored'; entries: AdHocItemRef[]; stored: boolean }` with `interface AdHocItemRef { groupId: string; itemId: string }` «nuovo».
- `applyPlanShoppingOp` `set-checked`: union/remove ids as before; on a check, entries are set only for the ids listed in `quantities` (siblings keep theirs); on an uncheck every entry of `ids` is deleted; same reference when unchanged; `storedIds` untouched. `set-stored`: union/remove. `remove-custom` also drops the id from `storedIds`.
- `invertPlanShoppingOp` `set-checked`: re-checks previously checked ids with their old quantities, unchecks previously unchecked ones; `set-stored` inverts like `set-pantry-included`; `remove-custom` restores the stored mark too.
- `localMigrationOps`: `set-checked` carries `local.checkedQuantities`; a `set-stored` op for `local.storedIds` is appended last (`set-checked` does not touch stored ids, so the order cannot wipe them).
- New:
```ts
/**
 * The operations of one tap on a plan row. `change` is spec 19's planItemIdChange. The
 * quantity on screen is recorded for the tapped id only; the stored mark is cleared for
 * the tapped id only — a sibling re-checked because it shares a legacy id was not
 * touched by the user. A grown row is re-checked with change = { remove: [], add: [id] }.
 */
export function planToggleOps(
  id: string,
  change: { remove: string[]; add: string[] },
  quantity: string | null,
  storedIds: ReadonlySet<string>
): PlanShoppingOp[] {
  const ops: PlanShoppingOp[] = [];
  if (change.remove.length > 0) ops.push({ kind: 'set-checked', ids: change.remove, checked: false, quantities: {} });
  if (change.add.length > 0) {
    const quantities: Record<string, string> = quantity !== null && change.add.includes(id) ? { [id]: quantity } : {};
    ops.push({ kind: 'set-checked', ids: change.add, checked: true, quantities });
  }
  if (storedIds.has(id)) ops.push({ kind: 'set-stored', ids: [id], stored: false });
  return ops;
}

/** True when a row now asks for more than when it was checked; unparsable differences count as more. */
export function hasQuantityIncreased(checkedQuantity: string, currentQuantity: string): boolean {
  if (normalizeQuantityText(checkedQuantity) === normalizeQuantityText(currentQuantity)) return false;
  const before = parseQuantity(checkedQuantity);
  const now = parseQuantity(currentQuantity);
  if (before && now && before.dimension === now.dimension &&
      (before.dimension !== 'count' || areSameCountUnit(before.unit, now.unit))) {
    return now.baseValue > before.baseValue + 1e-9;
  }
  return true;
}

/** Checked plan rows whose quantity grew since the check → the quantity checked. */
export function checkedQuantityIncreases(
  items: ShoppingItem[],
  checkedIds: ReadonlySet<string>,
  checkedQuantities: Readonly<Record<string, string>>
): Map<string, string> {
  const increases = new Map<string, string>();
  for (const item of items) {
    if (item.isCustom || !checkedIds.has(item.id)) continue;
    const checkedQuantity = checkedQuantities[item.id];
    if (checkedQuantity != null && hasQuantityIncreased(checkedQuantity, item.displayQuantity)) {
      increases.set(item.id, checkedQuantity);
    }
  }
  return increases;
}

/**
 * Rows asking the pantry for stock, in hand-out order: rows already added first (the
 * stock they brought is theirs), then plan rows by earliest pending meal, then ad-hoc.
 * order = [tier (0 already added, 1 the rest), kind (0 plan, 1 ad-hoc), …position].
 */
export function buildPantryDemands(
  planItems: ShoppingItem[],
  pendingById: ReadonlyMap<string, PendingNeed>,
  pantryIncludedIds: ReadonlySet<string>,
  adHocRecipes: AdHocShoppingRecipe[],
  storedIds: ReadonlySet<string>
): PantryDemand[] {
  const demands: PantryDemand[] = [];
  for (const item of planItems) {
    if (item.isCustom) continue;
    const need = pendingById.get(item.id);
    if (need?.allCooked) continue;
    const first = need ? need.firstPending : earliestPlanMeal(item.recipeSource);
    demands.push({
      rowId: item.id,
      name: item.name,
      quantity: need?.pendingQuantity ?? item.displayQuantity,
      order: [storedIds.has(item.id) ? 0 : 1, 0, first?.dayIndex ?? 0, first ? mealTypeOrder(first.mealType) : 0],
      consumesStock: !pantryIncludedIds.has(item.id),
    });
  }
  adHocRecipes.forEach((group, groupIndex) => {
    if (isAdHocGroupCooked(group)) return;
    group.items.forEach((item, itemIndex) => {
      demands.push({ rowId: item.id, name: item.name, quantity: item.quantity,
        order: [item.storedInPantry === true ? 0 : 1, 1, group.addedAt, groupIndex, itemIndex],
        consumesStock: item.pantryIncluded !== true });
    });
  });
  return demands;
}
```
`normalizeQuantityText` is 07's private helper in the same module; `parseQuantity`/`areSameCountUnit` are imported from `ingredient-matching.ts` (re-export of the aggregator's parser after 16), `earliestPlanMeal`/`PendingNeed` from the aggregator.
- Ad-hoc: private `withStored(item, stored)` (copy with `storedInPantry: true` or the key deleted); `setAdHocItemChecked` returns `withStored({ ...item, checked }, false)` on a change (one item, no siblings); new `setAdHocItemsStored(list, entries: AdHocItemRef[], stored: boolean): AdHocShoppingRecipe[]` (same reference when nothing changes); new `isAdHocItemStored(list, ref: AdHocItemRef): boolean`; `clearAdHocChecks` clears stored marks of the checks it clears; `removeAdHocItem` returns `list.filter(g => g.id !== groupId)` when the group is left empty; `invertAdHocShoppingOp` restores check **and** stored mark for `set-checked`/`clear-checks`, inverts `set-stored`, and undoes a `remove-item` that removed the group by re-inserting the whole old group at its index.

The plan-side functions as they end up (spec 06's bodies with the changes above; `unionIds` and `removeIds` are spec 06's, unchanged):
```ts
function setQuantityEntries(
  map: Record<string, string>,
  ids: string[],
  quantities: Record<string, string>,
  clearMissing: boolean
): Record<string, string> {
  let next = map;
  for (const id of ids) {
    const value = quantities[id];
    if (value != null && next[id] !== value) {
      next = { ...next, [id]: value };
    } else if (value == null && clearMissing && id in next) {
      next = { ...next };
      delete next[id];
    }
  }
  return next;
}

export function applyPlanShoppingOp(state: PlanShoppingState, op: PlanShoppingOp): PlanShoppingState {
  switch (op.kind) {
    case 'set-checked': {
      const checkedIds = op.checked ? unionIds(state.checkedIds, op.ids) : removeIds(state.checkedIds, op.ids);
      const checkedQuantities = op.checked
        ? setQuantityEntries(state.checkedQuantities, op.ids, op.quantities, false)
        : setQuantityEntries(state.checkedQuantities, op.ids, {}, true);
      if (checkedIds === state.checkedIds && checkedQuantities === state.checkedQuantities) return state;
      return { ...state, checkedIds, checkedQuantities };
    }
    case 'set-pantry-included': {
      const ids = [op.id];
      const pantryIncludedIds = op.included
        ? unionIds(state.pantryIncludedIds, ids)
        : removeIds(state.pantryIncludedIds, ids);
      return pantryIncludedIds === state.pantryIncludedIds ? state : { ...state, pantryIncludedIds };
    }
    case 'set-stored': {
      const storedIds = op.stored ? unionIds(state.storedIds, op.ids) : removeIds(state.storedIds, op.ids);
      return storedIds === state.storedIds ? state : { ...state, storedIds };
    }
    case 'add-custom':
      return state.customItems.some(item => item.id === op.item.id)
        ? state
        : { ...state, customItems: [...state.customItems, op.item] };
    case 'remove-custom': {
      const customItems = state.customItems.filter(item => item.id !== op.item.id);
      const checkedIds = removeIds(state.checkedIds, [op.item.id]);
      const storedIds = removeIds(state.storedIds, [op.item.id]);
      if (
        customItems.length === state.customItems.length &&
        checkedIds === state.checkedIds &&
        storedIds === state.storedIds
      ) {
        return state;
      }
      return { ...state, customItems, checkedIds, storedIds };
    }
  }
}

/**
 * The operations that undo `op`, computed against the state it was applied to.
 * Applied to the CURRENT cache after a failed write, not as a snapshot restore.
 */
export function invertPlanShoppingOp(before: PlanShoppingState, op: PlanShoppingOp): PlanShoppingOp[] {
  switch (op.kind) {
    case 'set-checked': {
      const ids = op.ids.filter((id, index) => op.ids.indexOf(id) === index);
      const wasChecked = ids.filter(id => before.checkedIds.includes(id));
      const wasUnchecked = ids.filter(id => !before.checkedIds.includes(id));
      const undo: PlanShoppingOp[] = [];
      if (wasChecked.length > 0) {
        const quantities: Record<string, string> = {};
        for (const id of wasChecked) {
          if (before.checkedQuantities[id] != null) quantities[id] = before.checkedQuantities[id];
        }
        undo.push({ kind: 'set-checked', ids: wasChecked, checked: true, quantities });
      }
      if (wasUnchecked.length > 0) undo.push({ kind: 'set-checked', ids: wasUnchecked, checked: false, quantities: {} });
      return undo;
    }
    case 'set-pantry-included':
      return before.pantryIncludedIds.includes(op.id) === op.included
        ? []
        : [{ kind: 'set-pantry-included', id: op.id, included: !op.included }];
    case 'set-stored': {
      const changed = op.ids.filter(
        (id, index) => op.ids.indexOf(id) === index && before.storedIds.includes(id) !== op.stored
      );
      return changed.length === 0 ? [] : [{ kind: 'set-stored', ids: changed, stored: !op.stored }];
    }
    case 'add-custom':
      return before.customItems.some(item => item.id === op.item.id)
        ? []
        : [{ kind: 'remove-custom', item: op.item }];
    case 'remove-custom': {
      const existing = before.customItems.find(item => item.id === op.item.id);
      if (!existing) return [];
      const undo: PlanShoppingOp[] = [{ kind: 'add-custom', item: existing }];
      if (before.checkedIds.includes(existing.id)) {
        undo.push({ kind: 'set-checked', ids: [existing.id], checked: true, quantities: {} });
      }
      if (before.storedIds.includes(existing.id)) undo.push({ kind: 'set-stored', ids: [existing.id], stored: true });
      return undo;
    }
  }
}
```
The ad-hoc half as it ends up (`mapAdHocItem`, `setAdHocItemPantryIncluded` and `removeAdHocGroup` are spec 06's, unchanged; `findAdHocItem` and `restoreAdHocItem` are private):
```ts
/** Copy of `item` with `storedInPantry` true or the key removed — never false/undefined inside a persisted array. */
function withStored(item: AdHocShoppingItem, stored: boolean): AdHocShoppingItem {
  if ((item.storedInPantry === true) === stored) return item;
  const next: AdHocShoppingItem = { ...item };
  if (stored) next.storedInPantry = true;
  else delete next.storedInPantry;
  return next;
}

/** A change of check state also clears "already added to the pantry": a new check is a new purchase. */
export function setAdHocItemChecked(
  list: AdHocShoppingRecipe[],
  groupId: string,
  itemId: string,
  checked: boolean
): AdHocShoppingRecipe[] {
  return mapAdHocItem(list, groupId, itemId, item =>
    item.checked === checked ? item : withStored({ ...item, checked }, false)
  );
}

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

/** "Already added to the pantry" on several items at once (the batch saves many). */
export function setAdHocItemsStored(
  list: AdHocShoppingRecipe[],
  entries: AdHocItemRef[],
  stored: boolean
): AdHocShoppingRecipe[] {
  return entries.reduce(
    (acc, entry) => mapAdHocItem(acc, entry.groupId, entry.itemId, item => withStored(item, stored)),
    list
  );
}

export function removeAdHocGroup(list: AdHocShoppingRecipe[], groupId: string): AdHocShoppingRecipe[] {
  return list.some(group => group.id === groupId) ? list.filter(group => group.id !== groupId) : list;
}

/** Removes one item; a group left without items goes with it (an empty group is only a header). */
export function removeAdHocItem(
  list: AdHocShoppingRecipe[],
  groupId: string,
  itemId: string
): AdHocShoppingRecipe[] {
  const group = list.find(g => g.id === groupId);
  if (!group || !group.items.some(item => item.id === itemId)) return list;
  const items = group.items.filter(item => item.id !== itemId);
  return items.length === 0
    ? list.filter(g => g.id !== groupId)
    : list.map(g => (g.id === groupId ? { ...g, items } : g));
}

/** "Azzera spunti" on the ad-hoc groups: checks (and their stored marks) only — "Mi serve comunque" survives. */
export function clearAdHocChecks(list: AdHocShoppingRecipe[]): AdHocShoppingRecipe[] {
  let changed = false;
  const next = list.map(group => {
    if (!group.items.some(item => item.checked)) return group;
    changed = true;
    return {
      ...group,
      items: group.items.map(item => (item.checked ? withStored({ ...item, checked: false }, false) : item)),
    };
  });
  return changed ? next : list;
}

export function applyAdHocShoppingOp(list: AdHocShoppingRecipe[], op: AdHocShoppingOp): AdHocShoppingRecipe[] {
  switch (op.kind) {
    case 'set-checked':
      return setAdHocItemChecked(list, op.groupId, op.itemId, op.checked);
    case 'set-pantry-included':
      return setAdHocItemPantryIncluded(list, op.groupId, op.itemId, op.included);
    case 'set-stored':
      return setAdHocItemsStored(list, op.entries, op.stored);
    case 'remove-group':
      return removeAdHocGroup(list, op.groupId);
    case 'remove-item':
      return removeAdHocItem(list, op.groupId, op.itemId);
    case 'clear-checks':
      return clearAdHocChecks(list);
  }
}

function findAdHocItem(list: AdHocShoppingRecipe[], ref: AdHocItemRef): AdHocShoppingItem | undefined {
  return list.find(g => g.id === ref.groupId)?.items.find(i => i.id === ref.itemId);
}

/** Whether the item, as the list holds it, is already marked as added to the pantry. */
export function isAdHocItemStored(list: AdHocShoppingRecipe[], ref: AdHocItemRef): boolean {
  return findAdHocItem(list, ref)?.storedInPantry === true;
}

/** Restores check and stored mark of one item as they were in `before`. */
function restoreAdHocItem(list: AdHocShoppingRecipe[], old: AdHocShoppingItem, groupId: string): AdHocShoppingRecipe[] {
  const checked = setAdHocItemChecked(list, groupId, old.id, old.checked);
  return setAdHocItemsStored(checked, [{ groupId, itemId: old.id }], old.storedInPantry === true);
}

/**
 * Undo of an ad-hoc operation after its transaction failed: restores, on the CURRENT
 * list, only what `op` touched, reading the old values from `before`.
 */
export function invertAdHocShoppingOp(
  before: AdHocShoppingRecipe[],
  op: AdHocShoppingOp
): (list: AdHocShoppingRecipe[]) => AdHocShoppingRecipe[] {
  switch (op.kind) {
    case 'set-checked': {
      const oldItem = findAdHocItem(before, op);
      if (!oldItem) return list => list;
      return list => restoreAdHocItem(list, oldItem, op.groupId);
    }
    case 'set-pantry-included': {
      const oldItem = findAdHocItem(before, op);
      if (!oldItem) return list => list;
      return list => setAdHocItemPantryIncluded(list, op.groupId, op.itemId, oldItem.pantryIncluded === true);
    }
    case 'set-stored': {
      const old = op.entries
        .map(entry => ({ entry, item: findAdHocItem(before, entry) }))
        .filter((x): x is { entry: AdHocItemRef; item: AdHocShoppingItem } => x.item !== undefined);
      return list =>
        old.reduce(
          (acc, { entry, item }) => setAdHocItemsStored(acc, [entry], item.storedInPantry === true),
          list
        );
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
      const groupIndex = before.findIndex(g => g.id === op.groupId);
      const oldGroup = groupIndex >= 0 ? before[groupIndex] : undefined;
      const index = oldGroup ? oldGroup.items.findIndex(i => i.id === op.itemId) : -1;
      if (!oldGroup || index < 0) return list => list;
      const item = oldGroup.items[index];
      return list => {
        // The group went with its last item: put the whole group back where it was.
        if (!list.some(g => g.id === oldGroup.id)) {
          const next = [...list];
          next.splice(Math.min(groupIndex, next.length), 0, { ...oldGroup, items: [item] });
          return next;
        }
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
      const wasChecked = before.flatMap(g => g.items.filter(i => i.checked).map(i => ({ groupId: g.id, item: i })));
      return list => wasChecked.reduce((acc, { groupId, item }) => restoreAdHocItem(acc, item, groupId), list);
    }
  }
}
```

**`src/components/shopping-list/pantry-row-props.ts`** — new, next to `pantryStockLabel` :20-22 (uses the exported `parsePantryQty` :189):
```ts
export function allocationStockLabel(info: Extract<PantryAllocation, { kind: 'in-pantry' | 'badge' }>): string {
  const stock = parsePantryQty(info.item);
  if (info.availableBase === null || info.availableBase >= stock.baseValue) return pantryStockLabel(info.item);
  return `Resta in dispensa: ${formatBaseAmount(info.availableBase, stock.dimension, info.item)}`;
}

export function allocationBadgeLabel(info: Extract<PantryAllocation, { kind: 'badge' }>): string {
  const stock = allocationStockLabel(info);
  if (!info.missingQuantity) return stock;
  return `${stock} · ${info.missingQuantity.startsWith('1 ') ? 'manca' : 'mancano'} ${info.missingQuantity}`;
}
```
`buildPantryRowProps` :29-71 takes `PantryAllocation`; the badge text :52-54 becomes `allocationBadgeLabel(info)`; the parked row's caption becomes `allocationStockLabel(info)`.

**`src/lib/utils/pantry-batch.ts`** (as left by 21)
- `CheckedShoppingEntry` (:55-59) and `PantryDraftRow` (:33-53) gain `adHocGroupId: string | null` «nuovo» (null for plan and custom rows; `sourceId` stays the item id).
- `buildPantryDraftRows(checked, pantryItems, overrides, allocation: ReadonlyMap<string, PantryAllocation>)` (21's signature + 4th param). Increment prefill (:153-155): `allocation.get(entry.id)?.buyBase` converted with `convertBaseToPantryUnit` (:332-335) when not null; otherwise today's `amountToBuyBase` (custom items, not comparable rows).
- New `writtenSourceIds(rows: PantryDraftRow[]): { planIds: string[]; adHoc: AdHocItemRef[] }` (rows that pass spec 10's `willSaveDraftRow` only).

### 4.3 Firebase writers

**`src/lib/firebase/meal-plans.ts`**
- `setMealPlanShoppingChecked(planId, ids, checked, quantities: Record<string, string>)` (06's writer + 4th param): one `updateDoc(ref, 'shoppingCheckedIds', arrayUnion|arrayRemove(...ids), ...fieldPairs)` where, on a check, `fieldPairs` = `new FieldPath('shoppingCheckedQuantities', id), quantities[id]` for each id in `quantities`; on an uncheck, `new FieldPath('shoppingCheckedQuantities', id), deleteField()` for each id. `shoppingStoredIds` is not touched.
- New `setMealPlanShoppingStored(planId: string, ids: string[], stored: boolean): Promise<void>`: arrayUnion/arrayRemove on `shoppingStoredIds`.
- 06's `removeMealPlanCustomItem` also `arrayRemove(id)` on `shoppingStoredIds`; 06's `mergeMealPlanShoppingState` unions stored ids and sets quantity entries.

**`src/lib/utils/meal-plan-slots.ts`** (08): `buildPlanReplacement` also writes `shoppingCheckedQuantities: {}` and `shoppingStoredIds: []`; its key-set test in `meal-plan-slots.test.ts` gains both keys.

**`src/lib/firebase/shopping-to-pantry.ts`** «nuovo»:
```ts
export interface StoreInPantryResult {
  stock: StockChangesResult;
  createdCount: number;
  /** The ad-hoc list as written (or read); null when no ad-hoc row was written. */
  adHoc: AdHocShoppingRecipe[] | null;
  /** Written ad-hoc rows another device had already added: left out of the stock and the marks. */
  alreadyStored: AdHocItemRef[];
}

export async function storeCheckedInPantry(
  userId: string,
  rows: PantryDraftRow[],
  today: string
): Promise<StoreInPantryResult>
```
One `runTransaction`, reads before writes:
1. `written = rows.filter(willSaveDraftRow)`. When some written row has `adHocGroupId !== null`: `tx.get(users/{uid})` (missing doc → `throw new Error('Profilo utente non trovato')`, as 06's `mutateAdHocShoppingList`), `list = adHocShoppingRecipes ?? []`, `alreadyStored` = written ad-hoc refs with `isAdHocItemStored(list, ref)`.
2. `kept` = written rows minus `alreadyStored`; `ops = buildPantryBatchOps(kept, today)`; `stock = await applyStockChanges(userId, ops, tx)` (21; its pantry reads follow the user read).
3. `next = setAdHocItemsStored(list, writtenSourceIds(kept).adHoc, true)`; `tx.update(userRef, { adHocShoppingRecipes: next })` only when `next !== list`.

On `permission-denied` (a changed entry deleted on another device: with `tx`, 21's `applyStockChanges` leaves a denied read to the caller) it repeats 21's pattern: `getPantryItems(userId)` → `partitionByExisting(ops.changes, existingIds)`; no missing id → rethrow; otherwise one second transaction with the same steps, where rows whose `existingItem` was deleted are dropped from `kept` (no stock, no mark) and reported in `stock.skipped` with `reason: 'missing'`. A denial on the second run rethrows. Plan marks are **not** written here (a `tx.update` on a plan deleted or replaced meanwhile would fail the pantry write): the hook writes them after the commit.

### 4.4 Hook `src/lib/hooks/useShoppingList.ts` (as left by 06, 07, 12, 19, 22)
- Plan queryFn: 22's `pendingById` (now with `firstPending`); reads `shoppingCheckedQuantities ?? {}` and `shoppingStoredIds ?? []` into `ShoppingListQueryData`; `planStateOf` carries them.
- `storedPlanIds = new Set(shoppingState.storedIds)`; output `storedIds: Set<string>` = plan stored ids plus ad-hoc item ids with `storedInPantry === true` (ids never collide, comment :537-538).
- `pantryIncludedIds` moves above `pantryInfoById` (today :558, after it). `pantryInfoById` (:541-556) becomes:
```ts
  const pantryInfoById = useMemo(() => {
    const infoById = new Map<string, PantryAllocation>();
    if (pantryItems.length === 0) return infoById;
    const demands = buildPantryDemands(planItems, pendingById, pantryIncludedIds, adHocRecipes, storedPlanIds);
    for (const [id, info] of allocatePantryStock(demands, pantryItems)) {
      // "Non è lo stesso": a dismissed suggestion says nothing, as before.
      infoById.set(id, info.kind === 'suggestion' && dismissedSuggestionIds.has(id)
        ? { kind: 'none', availableBase: null, buyBase: null }
        : info);
    }
    return infoById;
  }, [planItems, pendingById, pantryIncludedIds, adHocRecipes, storedPlanIds, pantryItems, dismissedSuggestionIds]);
```
  `buildPantryDemands` skips 22's all-cooked rows and cooked groups itself, so they get no entry (as 22's skip).
- `checkedEarlierQuantities = checkedQuantityIncreases(items, effectiveChecked, shoppingState.checkedQuantities)` where `effectiveChecked` is 19's `effectivePlanItemIds(…)`; the exposed `checkedIds` = `effectiveChecked` minus the keys of `checkedEarlierQuantities`.
- `pendingQuantities: Map<string, string>`: rows whose `pendingById` entry is not all-cooked and whose `pendingQuantity !== displayQuantity`.
- `toggleItem(id)`:
```ts
  function toggleItem(id: string) {
    const item = items.find(i => i.id === id);
    const quantity = item && !item.isCustom ? item.displayQuantity : null;
    const change = checkedEarlierQuantities.has(id)
      ? { remove: [], add: [id] }   // a grown row: re-check at the new quantity
      : planItemIdChange(id, !isPlanItemChecked(id, legacyIdsByItemId.get(id) ?? [], storedCheckedIds),
          legacyIdsByItemId, storedCheckedIds, isPlanItemChecked);
    for (const op of planToggleOps(id, change, quantity, storedPlanIds)) commitPlanOp(op);
  }
```
  `writePlanShoppingOp` (06) passes `op.quantities` to `setMealPlanShoppingChecked` and gains `case 'set-stored': return setMealPlanShoppingStored(planId, op.ids, op.stored);`.
- `clearChecked()`: 06's ops plus `commitPlanOp({ kind: 'set-stored', ids: shoppingState.storedIds, stored: false })` when not empty.
- `removeAdHocItem` (:629-636) uses the new pure `removeAdHocItem`.
- New `storeInPantry(rows: PantryDraftRow[]): Promise<StoreInPantryResult>`: queued on 06's ad-hoc write chain (pending counter, so a read landing meanwhile keeps the screen); applies `set-stored` for the written ad-hoc refs optimistically to the ad-hoc cache; calls `storeCheckedInPantry(uid, rows, formatLocalDate(new Date()))`; adopts `result.adHoc` when not null; invalidates the pantry query; then, when the written plan ids are not empty, `commitPlanOp({ kind: 'set-stored', ids: planIds, stored: true })` (06's circuit: optimistic, Firestore or localStorage for a week without a plan, inverse on failure — best effort, a failed mark only lets the row be offered once more). On a transaction failure it reverts the optimistic ad-hoc marks and rethrows (the sheet shows 21's error toast and stays open).
- New outputs on `UseShoppingListReturn` (:85-113): `pendingQuantities`, `checkedEarlierQuantities: Map<string, string>`, `storedIds`, `storeInPantry`. `cookedItemIds` stays 22's.

### 4.5 Components
- `ShoppingListContent.tsx`: `hasAdHoc` (:85) = some group with items; `checkedForPantry` (:214-223, after 22) excludes `storedIds`, uses `pendingQuantities.get(id) ?? displayQuantity`, carries `adHocGroupId` (the group for ad-hoc rows, null for plan and custom rows); row notes passed to `ShoppingItemRow` and to the department view's rows.
- `ShoppingItemRow.tsx`: new prop `notes?: string[]` rendered under the name, muted, one line each: «Spuntato con 200 g: ora ne servono 500 g» (`checkedEarlierQuantities`), «Ancora da cucinare: 250 g» (`pendingQuantities`), «Già messo in dispensa» (`storedIds`, only while the row is checked).
- `PantryOwnedSection.tsx` :79: the row receives a precomputed `stockLabel` (`allocationStockLabel`); no stored note there.
- `AdHocRecipeGroup.tsx`: an open group with no items renders «Nessun ingrediente da comprare» under the header (trash kept), no «0/0» counter (:58-60); 22's cooked branch comes first and is unchanged.
- `AddCheckedToPantrySheet.tsx` (as left by 21): rows built with `buildPantryDraftRows(checkedItems, pantryItems, overrides, pantryInfoById)`; `handleSave` replaces `applyStockChanges(user.uid, { creations, changes })` with `const result = await storeInPantry(rows)`; 21's toasts read `result.createdCount`, `result.stock.applied.length` and `result.stock.skipped.length` (`describePantryBatchResult`, `describeSkippedPantryRows`); when `result.alreadyStored.length > 0` a `toast` «Già aggiunti alla dispensa da un altro dispositivo: non li ho contati di nuovo.». The comment :51-52 becomes "checked rows stay checked and are marked as added". New props `pantryInfoById`, `storeInPantry` from the page.

Pages: `src/app/(dashboard)/lista-spesa/page.tsx` passes the new hook outputs. Routes: none.

### 4.6 Indirect readers
- `pantry-batch.ts` `buildPantryDraftRows` :67: increments the stocked alias entry instead of the empty exact one — adopted (it is the shelf the user confirmed).
- `ingredient-departments.ts` :257: department from the alias entry's `categoryId` — same item, accepted.
- `pantry-deduction.ts` :82-84: deducts from the alias entry instead of excluding the line — the fix.
- `shopping-departments.ts` `buildDepartmentSections` (:68 reads `checkedIds`): gets the effective set without grown rows, no code change.
- 22's `CookedItemsSection` and cooked ad-hoc branch: unchanged; they never read `pantryInfoById`.

## 5. Constraints and traps

- **Matching only through `ingredient-matching.ts`**: here this means allocation calls `matchIngredientToPantry`; demands never compare names themselves.
- **No count ↔ mass conversion**: here this means a pieces row on a grams entry is a badge without amount and takes no stock; a merged row's segments of another dimension are skipped.
- **No cross-block merge (AGENTS.md :411)**: here this means rows stay separate on screen; only the stock is shared.
- **Legacy invariant**: here this means pending quantities come from 22's `aggregatePendingNeeds`, which never scales; a legacy slot's «1/2 tazza» stays as written.
- **Never `undefined`**: here this means `storedInPantry` is deleted, not set to `undefined`/`false`, and quantity entries are removed with `deleteField()`.
- **`shoppingCheckedQuantities` is never `null`**: here this means every writer (including 08's replacement) writes `{}`, and the reader treats absent as `{}`.
- **Transactions read before writing**: here this means `storeCheckedInPantry` reads the user doc before calling `applyStockChanges(…, tx)`.
- **Asynchronous writes in E2E** (guided-testing.md :137): here this means every Firestore assertion uses `expect.poll`.
- **Viewport** (guided-testing.md :138): here this means the E2E runs the sheet at 390 px and at 1440 px.
- **19's ids**: here this means plan row ids are `shoppingItemId(key)`. `shoppingCheckedQuantities` and `shoppingStoredIds` are born after 19, so they only ever hold v2 ids and need no dual read; checks keep 19's `effectivePlanItemIds`.

## 6. Tests

Jest, pure (`ingredient-matching.test.ts`, `ingredient-aggregator.test.ts`, `shopping-state.test.ts`, `pantry-row-props.test.ts`, `pantry-batch.test.ts`, `meal-types.test.ts`), each with the mutation that turns it red (all run in the planning session):
- `shares one entry's stock between the plan and the ad-hoc rows` — red if rows never take stock.
- `gives the stock to the nearest plan meal first` / `serves ad-hoc groups by when they were added` — red if input order replaces demand order.
- `serves plan rows before ad-hoc rows` — red if the ad-hoc kind key precedes plan (`-1`).
- `a row already added keeps the stock it brought` (stock 700 g, stored ad-hoc 400 g, plan 500 g → ad-hoc in-pantry, plan «mancano 200 g») — red if stored rows follow the normal order.
- `parks only the first of two rows the stock covers one at a time` — red if rows never take stock.
- `a re-included row takes no stock` — red if `consumesStock` is ignored.
- `a merged row takes its readable part of the entry` (1 kg, «200 g + q.b.» then «900 g» → «mancano 100 g»; re-included merged row takes nothing) — red if the merged branch is removed or ignores `consumesStock`.
- `an exhausted entry still shows what to buy` — red if an exhausted entry returns `none`.
- `shares kilograms and decimal grams without float noise` — red if the remainder is not rounded.
- `a single row matches classifyPantryAvailability` — red on any change of single-row behaviour.
- `an empty exact entry yields to a stocked alias` — red if exact always wins. `exact with stock wins over a richer alias` — red if alias always wins.
- `the first pending meal skips cooked meals` (extends 22's `aggregatePendingNeeds` tests) — red if `firstPending` reads the whole week's `recipeSource`, or compares days only.
- `mealTypeOrder puts legacy types after the selectable ones` — red if `-1` is returned for legacy types.
- `a check records the quantity on screen; a check without entry keeps the old one` — red if `set-checked` records no quantity, or erases entries it does not carry.
- `an uncheck drops the recorded quantity` — red if entries survive an uncheck.
- `a tap clears the stored mark of the tapped row only and records its quantity` — red if `planToggleOps` drops the `set-stored` op, or clears the siblings in `change.add`.
- `hasQuantityIncreased` table — red if unparsable returns false, or if `>=` replaces `>`.
- `only checked rows whose quantity grew` — red if custom items or rows without a recorded quantity are included.
- `demands skip cooked rows and cooked groups and use the pending quantity` — red if `allCooked` rows, cooked groups, or `displayQuantity` leak in.
- `local migration keeps stored marks and quantities` — red if the `set-stored` migration op is dropped.
- `a check change clears the ad-hoc stored mark` / `Azzera spunti clears stored marks` / `undo restores the stored mark` — red if `withStored(…, false)` or the undo restore is dropped.
- `removing the last item removes the group` — red if the empty group is kept.
- `allocationBadgeLabel shows what is left for the row` — red if the whole stock is always shown.
- `writtenSourceIds lists only rows written` — red if a qty-0 row is listed.
- `no undefined anywhere` — red if `withStored(…, false)` sets `storedInPantry: undefined`.

Firebase unit (`src/lib/firebase/shopping-to-pantry.test.ts`, mocked `firebase/firestore` like 21's `pantry.test.ts`):
- `storeCheckedInPantry writes stock and ad-hoc marks in one transaction` (user read before the pantry reads, both updates on the same tx, no plan write) — red if the marks are written after the transaction.
- `storeCheckedInPantry skips ad-hoc rows already stored` (server item `storedInPantry: true` → no `add` change for it, `alreadyStored` lists it) — red if `kept` is `written`.
- `storeCheckedInPantry retries without a deleted entry` (first run denied, `getPantryItems` without the entry → second run, `skipped` lists it, its row unmarked) — red if the retry is removed.

renderHook / component (Testing Library, mocked firebase modules; `src/lib/hooks/useShoppingList.test.tsx` from 06, `src/components/shopping-list/ShoppingListContent.test.tsx` from 22):
- `useShoppingList` `a dismissed suggestion stays dismissed` — red if the dismissed mapping is dropped.
- `useShoppingList` `a grown row reads as unchecked` — red if `checkedEarlierQuantities` is not subtracted.
- `useShoppingList` `tapping a grown row re-checks it at the new quantity` (`setMealPlanShoppingChecked(planId, [id], true, { [id]: '500 g' })`) — red if `toggleItem` follows `planItemIdChange` for grown rows (it sends `checked: false`).
- `useShoppingList` `plan marks are written after the store` (`setMealPlanShoppingStored(planId, ids, true)` called after `storeCheckedInPantry` resolves, not on rejection) — red if the plan op is committed before the await.
- `an empty group does not block the empty list` — red if `hasAdHoc` ignores item count.

E2E, new file `e2e/shopping-pantry-allocation.spec.ts` (helpers: `createTestUser`, `signIn`, `seedRecipe`, `seedPantryItem`, `mondayOfThisWeek` from `e2e/support/backend.ts`; `seedWeekPlan` from 08 with 22's `cookedSlotKeys`, `seedAdHocGroup` from 07; fixtures invented):
- `adds the real shortfall of plan and ad-hoc rows to one entry`: pantry «Spaghetti» 300 g; plan Monday lunch «Pasta della lontra» (spaghetti 500 g, `servingsPlanned: null`); ad-hoc «Spaghetti 400 g». Check both, save the sheet → `expect.poll` pantry doc `qty` = 900. Red with per-row classification (600).
- `remembers rows already added to the pantry`: after the save, `meal_plans.shoppingStoredIds` contains the row id and the ad-hoc item has `storedInPantry: true`; reload → «Aggiungi alla dispensa» absent; tap the plan row → its id leaves `shoppingStoredIds`.
- `adds only the share of meals still to cook`: two meals with spaghetti 200 g each, `cookedSlotKeys: ['0|pranzo|base|<recipeId>']`, pantry 0 → caption «Ancora da cucinare: 200 g» → save → +200 g, not +400 g.
- `a row that grew after the check is to buy again`: check → `shoppingCheckedQuantities.<id>` = «200 g»; backend adds a Wednesday dinner with the same recipe → reload → row unchecked with the caption; tap → entry «400 g».
- `uses a stocked alias when the exact entry is empty`: pantry «Parmigiano» 0 g + «Parmigiano Reggiano» 300 g with `aliases: ['parmigian']`; plan row 50 g → parked in «Hai già in casa».
- `an intruder cannot mark another user's rows as added` — `writeStatusAs(intruder, 'meal_plans/<plan id>', { shoppingStoredIds: … })` (spec 13) → 403, the owner's → 200, the owner's fields as before the denied write. Red if the status is not asserted on both sides.
Sheet flows at 390 px and 1440 px.

## 7. Guided verification

Emulators, invented fixtures written by the throwaway script `e2e/scratch/collaudo-allocazione.ts` through `e2e/support/backend.ts` (decoy words «lontra», «axolotl»), one user the script creates. Pantry «Spaghetti lontra» 300 g, «Burro axolotl» 60 g; current week: Monday lunch «Pasta della lontra» (spaghetti lontra 500 g, legacy slot), Tuesday and Friday dinner «Zuppa della lontra» for 2 (ceci lontra 250 g a meal), `cookedSlotKeys` with Tuesday's key, Wednesday lunch «Frittata axolotl» (uova axolotl 2); ad-hoc group «Timballo axolotl» with «Spaghetti lontra 400 g», «burro axolotl 50 g», «burro axolotl 30 g»; next week: a plan with «Insalata axolotl» alone (no cooked mark, no ingredient shared with another row), pantry «Lattuga axolotl» 1 pz. Windows opened already signed in with `node scripts/collaudo-finestre.mjs --email=<fixture> --password=<fixture> --url=/lista-spesa` (prefix `MSYS_NO_PATHCONV=1` from Git Bash); no click and no credential dictated. One phase per message, expected outcome first, every check on Firestore.
- **A — Invarianza.** Expected: `e2e/plan-shopping.spec.ts` green unchanged; next week's list (no cooked mark, no shared ingredient) has the same rows, badge texts and «Hai già in casa» rows as the same script reads on the commit this spec's branch starts from (compared row by row); a check made there survives a reload.
- **B — Cambio di contesto.** Expected: «Per ricetta» and «Per reparto» show the same captions on the same rows and park the same rows; spec 22's «Già cucinato» holds what it held before this spec; on a week with no plan the ad-hoc rows keep their allocation and their marks (the group does not depend on the week); the sheet «Aggiungi alla dispensa» prefills the same amounts at 390 px and at 1440 px.
- **C — Comportamento nuovo.** Expected, by script and a headless browser: (1) the plan row «spaghetti lontra» reads «mancano 200 g», the ad-hoc row «Resta in dispensa: 0 g · mancano 400 g»; (2) «burro axolotl 50 g» is parked, «burro axolotl 30 g» reads «Resta in dispensa: 10 g · mancano 20 g»; (3) the ceci row reads «Ancora da cucinare: 250 g» and, checked and saved from the sheet, creates the pantry entry with 250 g; (4) both spaghetti rows checked and saved from the sheet → pantry 900 g, the rows still visible read «Già messo in dispensa», the button «Aggiungi alla dispensa» is gone after a reload; (5) the uova row checked at «2», then the script adds a Thursday dinner with the same recipe → after a reload the row is unchecked with «Spuntato con 2: ora ne servono 4», one tap re-checks it; (6) the last item of a second ad-hoc group removed → the group is gone.
- **D — Sotto la UI.** Expected, Admin SDK reads after C: «Spaghetti lontra» `qty` 900; the plan's `shoppingStoredIds` holds exactly the spaghetti row id and loses it after a tap on that row; `shoppingCheckedQuantities` holds the uova row id with «4» after the re-check and no entry for an unchecked row; the ad-hoc spaghetti item has `storedInPantry: true` and no item anywhere has `storedInPantry: false`; the new «ceci lontra» entry has `qty` 250, not 500.
- **E — Casi negativi.** Expected: (1) the intruder's `writeStatusAs` (spec 13) on the fixture user's plan with `shoppingStoredIds` → 403, the owner's same write → 200, the owner's fields unchanged after the denied one; (2) two browser contexts with the sheet open on the same checked ad-hoc row, both save → the entry grows once, the second context shows «Già aggiunti alla dispensa da un altro dispositivo: non li ho contati di nuovo.»; (3) a pantry entry deleted by the script between the opening of the sheet and the save → the other rows are saved, the toast of spec 21 names one product no longer in the pantry, the row of the deleted entry has no stored mark.
- **F — Giro guidato** (at the owner's go; one item per message, the window closed after each OK). At most four:
  1. `/lista-spesa` at `--width=390`, «Per ricetta», before any save: the two spaghetti captions of C1 and the burro caption of C2. Bug: a caption cut or overlapping the quantity, or both spaghetti rows in «Hai già in casa».
  2. The same list after the script saved the spaghetti rows: «Già messo in dispensa» under the checked rows. Bug: the button «Aggiungi alla dispensa» still counting them.
  3. The uova row of C5 before the tap: unchecked, with «Spuntato con 2: ora ne servono 4». Bug: the row struck through, or the caption hard to tell from the pantry caption.
  4. `/lista-spesa` at 1440 px in the dark theme: the captions, and an ad-hoc group with no items reading «Nessun ingrediente da comprare» with its trash icon. Bug: unreadable muted text, a «0/0» counter.
  Not covered by the tour: the two-device save and the deleted entry (E, scripted), the alias case (E2E).
- **G — Ripristino.** Fixtures and the scratch script deleted, `--chiudi` on the windows, emulators stopped, `node ~/.claude/processi-collaudo.mjs` at zero; the record in `doc/guide/guided-testing.md` and one line in CLAUDE.md «Guided tests closed» (the oldest of its 8 lines leaves).

## 8. Rollout

One squashed PR after 22. No rules or index deploy (owner-only rules without field lists). Environment variables: none. No migration: every new field is lazy (absent = empty). Old checks have no recorded quantity and keep today's behaviour until re-checked. Rows saved before release have no stored mark: the first release can offer them once more — stated in the release notes. Owner-only steps: the guided tour and the merge OK. Closing measure: `npm run test` green, `npx tsc --noEmit` clean, `npx next build --webpack` clean, `npm run test:e2e` whole run green with the new file; WORKFLOW §3's `Browser tests:` line re-measured (net ±10 characters).

## 9. Documentation

Net deltas per document; the session measures each file before and after.

- `doc/guide/pantry-matching.md` — net **+1,310**:
  - «Matching» step 2 (:44), starting from the text spec 19 leaves (19 adds step 2b in this section and keeps step 2's sentence): «Exact always wins over alias» → «Exact wins over alias, unless every exact entry is at 0 and a confirmed alias still has stock (entries clamp at 0 and are never deleted)». +110.
  - «How much to buy» (:100-107), starting from the text spec 22 leaves (22 adds one sentence on the pending quantity): the section is replaced by «Shared stock (`allocatePantryStock`)» — one remainder per entry; order: rows already added, then plan rows by first pending meal (day, canonical meal order), then ad-hoc groups by `addedAt`, then list position; a re-included row is classified and takes nothing; a not comparable row takes nothing, a merged row takes its readable part; an exhausted entry still shows «Resta in dispensa: 0 g · mancano …», an entry empty in the pantry says nothing; badge and batch prefill both read `buyBase`. +1,300, −650: +650.
  - «Checked items → pantry», «Existing entries» bullet (:117-118), starting from the text specs 10 and 21 leave (10 rewrites :117-120 on the exact prefill; 21 rewrites the several-rows clause and keeps the prefill clause): «prefilled with `amountToBuyBase`» → «prefilled with the row's `buyBase` from the allocation (`amountToBuyBase` for custom and not comparable rows); a plan row sends its pending quantity». +80.
  - The closing bullet (:123-124, «After saving … prevents adding the same purchase twice»), untouched by the earlier specs, becomes «Already added»: saved rows stay checked and carry a stored mark (`shoppingStoredIds`, `AdHocShoppingItem.storedInPantry`), never offered to the batch again; a tap on the row clears its mark; ad-hoc marks in the stock transaction (`storeCheckedInPantry`), plan marks right after it; a second device skips ad-hoc rows already stored. +450, −200: +250.
  - «Where it lives» table and «Tests» line, starting from the text spec 21 leaves (21 rewrites the «Firestore writes» row and adds its tests): «Checked items → pantry» row gains `src/lib/firebase/shopping-to-pantry.ts`; the tests line gains `src/lib/firebase/shopping-to-pantry.test.ts` and `src/components/shopping-list/pantry-row-props.test.ts`, each named with its folder, as 21 names `pantry.test.ts`. +220.
- `AGENTS.md` — net **+300**:
  - §9 «Shopping list scaling» paragraph (:376), starting from the text spec 22 leaves (22 rewrites it to name `personsForPart`/`plannedVariants` and `targetKey`): the sentence «Item ids don't depend on quantities, so check marks survive scaling» becomes «Item ids don't depend on quantities, so check marks survive scaling down; a row that asks for more than the quantity recorded at the check (`shoppingCheckedQuantities`) shows unchecked until tapped again». +120.
  - §9 «No cross-block merge» bullet (:411), untouched by the earlier specs: it gains «; only the pantry stock is shared across the blocks, through `allocatePantryStock` (never a per-row `classifyPantryAvailability` on list rows)». +180.
- `CLAUDE.md` — net outside the two capped blocks **+270**; «Recent Changes» and «Guided tests closed» as below:
  - «Pantry matching» section: new bullet «Classify list rows only through `allocatePantryStock` (rows already added, then plan by nearest meal, then ad-hoc); saved rows keep a stored mark». +180.
  - «Database Collections»: the `meal_plans` and `users` lines, starting from the text spec 22 leaves (22 adds `cookedSlotKeys` and the groups' `cookedAt`), gain `shoppingCheckedQuantities, shoppingStoredIds` and «items may carry storedInPantry». +90.
  - «Recent Changes»: the entry of this session replaces the previous entry (one entry kept).
  - «Guided tests closed»: one line in (+150), the oldest of the 8 lines out.
- `Draft Release Temp.md` — net **+900**: one entry: shared stock between plan and «Voglio preparare questo», «Già messo in dispensa», grown rows reopened, the one-time re-offer of rows saved before the release.
- `README.md` — net **+250**: :193 («"Hai già in casa"») and :194 («Stock hints»), untouched by the earlier specs, rewritten: the stock is shared among the rows that use it («Resta in dispensa: 0 g · mancano 400 g»), and items already added to the pantry are remembered.
- `WORKFLOW.md` §3 — net **±10**: the `Browser tests:` count line only.
- `doc/guide/guided-testing.md` — net **+700**: the closing record of the guided test.
- Code comments: `allocatePantryStock` and `buildPantryDemands` docs (§4.2), `useShoppingList.ts` DATA FLOW gains «allocatePantryStock shares the stock», `AddCheckedToPantrySheet.tsx` :51-52.

## 10. Out of scope

- Two pantry entries with the same key: allocation uses the matcher's single pick; the other entry's stock is not pooled → next planning session, area «lista della spesa».
- A second device with a stale list storing **plan** rows another device already stored: the plan marks are written outside the transaction (a plan read there would deny on a deleted plan), so that purchase can be added twice → next planning session, area «lista della spesa». Ad-hoc rows are protected here.
- Creation of an empty ad-hoc group from a recipe with only trivial ingredients (`shopping-adhoc.ts` :54-61): rendered correctly here; the guard at creation → next planning session, area «lista della spesa».
- Merging same-name rows inside an ad-hoc group on screen: elided (allocation already gives the right shortfall; AGENTS.md :411).
- Cooked portions stored for later (batch cooking) feeding the stock → area «Batch Cooking».
- Flour blends matching several entries → area «miscele di farine».
- Visual redesign of the list rows, notes and sections → area «redesign».
- Count ↔ mass conversion: elided by a non-negotiable rule.

## 11. Contracts and files

Created:
- `allocatePantryStock(demands: PantryDemand[], pantryItems: PantryItem[]): Map<string, PantryAllocation>` + `PantryDemand`, `PantryAllocation` — `src/lib/utils/ingredient-matching.ts` (shared contract).
- `earliestPlanMeal(sources: ShoppingItem['recipeSource']): { dayIndex: number; mealType: MealType } | null` — `ingredient-aggregator.ts`.
- `mealTypeOrder(mealType: MealType): number` — `src/lib/constants/meal-types.ts`.
- `planToggleOps(id: string, change: { remove: string[]; add: string[] }, quantity: string | null, storedIds: ReadonlySet<string>): PlanShoppingOp[]` — `src/lib/utils/shopping-state.ts`.
- `hasQuantityIncreased(checkedQuantity: string, currentQuantity: string): boolean` — `src/lib/utils/shopping-state.ts`.
- `checkedQuantityIncreases(items: ShoppingItem[], checkedIds: ReadonlySet<string>, checkedQuantities: Readonly<Record<string, string>>): Map<string, string>` — `src/lib/utils/shopping-state.ts`.
- `buildPantryDemands(planItems: ShoppingItem[], pendingById: ReadonlyMap<string, PendingNeed>, pantryIncludedIds: ReadonlySet<string>, adHocRecipes: AdHocShoppingRecipe[], storedIds: ReadonlySet<string>): PantryDemand[]` — `src/lib/utils/shopping-state.ts`.
- `setAdHocItemsStored(list: AdHocShoppingRecipe[], entries: AdHocItemRef[], stored: boolean): AdHocShoppingRecipe[]`, `isAdHocItemStored(list: AdHocShoppingRecipe[], ref: AdHocItemRef): boolean`, `interface AdHocItemRef { groupId: string; itemId: string }` — `src/lib/utils/shopping-state.ts`.
- `allocationStockLabel(info: Extract<PantryAllocation, { kind: 'in-pantry' | 'badge' }>): string`, `allocationBadgeLabel(info: Extract<PantryAllocation, { kind: 'badge' }>): string` — `src/components/shopping-list/pantry-row-props.ts`.
- `writtenSourceIds(rows: PantryDraftRow[]): { planIds: string[]; adHoc: AdHocItemRef[] }`, fields `CheckedShoppingEntry.adHocGroupId: string | null`, `PantryDraftRow.adHocGroupId: string | null` — `src/lib/utils/pantry-batch.ts`.
- `setMealPlanShoppingStored(planId: string, ids: string[], stored: boolean): Promise<void>` — `src/lib/firebase/meal-plans.ts`.
- `storeCheckedInPantry(userId: string, rows: PantryDraftRow[], today: string): Promise<StoreInPantryResult>` and `interface StoreInPantryResult { stock: StockChangesResult; createdCount: number; adHoc: AdHocShoppingRecipe[] | null; alreadyStored: AdHocItemRef[] }` — `src/lib/firebase/shopping-to-pantry.ts` (new). Inside, the stock ops are `buildPantryBatchOps(kept, today)` (21's signature).
- On `UseShoppingListReturn` (`src/lib/hooks/useShoppingList.ts`): `storeInPantry: (rows: PantryDraftRow[]) => Promise<StoreInPantryResult>` (calls `storeCheckedInPantry(uid, rows, formatLocalDate(new Date()))`; rejects after reverting its optimistic ad-hoc marks, the caller shows the error), `pendingQuantities: Map<string, string>`, `checkedEarlierQuantities: Map<string, string>`, `storedIds: Set<string>`. Later specs call the save door as `storeInPantry(rows)` with the sheet's draft rows, never with prebuilt stock ops.
- Fields `MealPlan.shoppingCheckedQuantities?: Record<string, string>`, `MealPlan.shoppingStoredIds?: string[] | null`, `AdHocShoppingItem.storedInPantry?: true` — `src/types/index.ts`.

Used (source spec): `PlanShoppingState`, `PlanShoppingOp`, `AdHocShoppingOp`, `applyPlanShoppingOp`, `invertPlanShoppingOp`, `invertAdHocShoppingOp`, `localMigrationOps`, `emptyPlanShoppingState`, `isPlanShoppingStateEmpty`, `setAdHocItemChecked`, `clearAdHocChecks`, `removeAdHocItem`, `mutateAdHocShoppingList`, `setMealPlanShoppingChecked`, `removeMealPlanCustomItem`, `mergeMealPlanShoppingState`, `commitPlanOp`, `writePlanShoppingOp`, `planStateOf`, `ShoppingListQueryData` (06); `upsertAdHocRecipeGroup`/`carryOverAdHocItems`, `normalizeQuantityText`, `seedAdHocGroup` (07); `buildPlanReplacement`, `seedWeekPlan` (08); `isPermissionDeniedError(error: unknown): boolean` (12, `src/lib/utils/firestore-errors.ts`); `parseQuantity` re-export (16); `shoppingItemId`, `effectivePlanItemIds`, `planItemIdChange`, `isPlanItemChecked` (19); `applyStockChanges(userId: string, input: { creations: PantryCreateData[]; changes: StockChange[] }, tx?: Transaction): Promise<StockChangesResult>`, `StockChangesResult`, `PantryCreateData`, `StockChange`, `partitionByExisting(changes, existingIds): { kept: StockChange[]; missingIds: string[] }`, `buildPantryBatchOps(rows: PantryDraftRow[], today: string): { creations: PantryCreateData[]; changes: StockChange[] }`, `buildPantryDraftRows(checked, pantryItems, overrides)`, `describeSkippedPantryRows` (21); `willSaveDraftRow(row: PantryDraftRow): boolean` (10, `src/lib/utils/pantry-batch.ts`); `IngredientContribution.targetKey`, `slotTargetKey`, `aggregatePendingNeeds`, `PendingNeed`, `MealPlan.cookedSlotKeys`, `cookedItemIds`, `CookedItemsSection`, `isAdHocGroupCooked`, `AdHocShoppingRecipe.cookedAt` (22). Existing at de6e64a: `classifyPantryAvailability`, `matchIngredientToPantry`, `comparePantryStock`, `parsePantryQty`, `formatBaseAmount`, `convertBaseToPantryUnit`, `amountToBuyBase`, `areSameCountUnit` (`ingredient-matching.ts`), `describePantryBatchResult` (`pantry-batch.ts`), `getPantryItems` (`src/lib/firebase/pantry.ts`), `formatLocalDate`, `SELECTABLE_MEAL_TYPES`, `pantryStockLabel`, `buildPantryRowProps`.

Explicit contract changes:
- 22 `PendingNeed` gains `firstPending: { dayIndex: number; mealType: MealType } | null`; `aggregatePendingNeeds` keeps its signature and its two `aggregateIngredients` calls, and maps the pending aggregate's `recipeSource` through `earliestPlanMeal`.
- 06 `setMealPlanShoppingChecked(planId, ids, checked)` → `(planId, ids, checked, quantities: Record<string, string>)`.
- 06 `PlanShoppingState` +2 fields; `PlanShoppingOp`/`AdHocShoppingOp` gain `set-stored`, `set-checked` (plan) gains `quantities`.
- 06 `removeAdHocItem` removes a group left empty; `setAdHocItemChecked`/`clearAdHocChecks` clear stored marks.
- 08 `buildPlanReplacement(content: PlanContent)` return type: the `Required<Pick<MealPlan, …>>` gains `'shoppingCheckedQuantities' | 'shoppingStoredIds'`.
- 21 `buildPantryDraftRows(checked, pantryItems, overrides)` → `buildPantryDraftRows(checked, pantryItems, overrides, allocation: ReadonlyMap<string, PantryAllocation>)`; `CheckedShoppingEntry`/`PantryDraftRow` gain `adHocGroupId`; the sheet saves through `storeInPantry(rows)` instead of calling `applyStockChanges` directly.
- Existing `UseShoppingListReturn.pantryInfoById: Map<string, PantryMatchInfo>` → `Map<string, PantryAllocation>` (a subtype: every reader of `PantryMatchInfo` keeps compiling).

Files touched: `src/types/index.ts`, `src/lib/constants/meal-types.ts`, `src/lib/constants/meal-types.test.ts`, `src/lib/utils/ingredient-aggregator.ts`, `src/lib/utils/ingredient-aggregator.test.ts`, `src/lib/utils/ingredient-matching.ts`, `src/lib/utils/ingredient-matching.test.ts`, `src/lib/utils/shopping-state.ts`, `src/lib/utils/shopping-state.test.ts`, `src/lib/utils/pantry-batch.ts`, `src/lib/utils/pantry-batch.test.ts`, `src/lib/utils/meal-plan-slots.ts`, `src/lib/utils/meal-plan-slots.test.ts`, `src/lib/firebase/meal-plans.ts`, `src/lib/firebase/shopping-to-pantry.ts` (new), `src/lib/firebase/shopping-to-pantry.test.ts` (new), `src/lib/hooks/useShoppingList.ts`, `src/lib/hooks/useShoppingList.test.tsx` from 06 (the hook tests of §6), `src/app/(dashboard)/lista-spesa/page.tsx`, `src/components/shopping-list/ShoppingListContent.tsx`, `src/components/shopping-list/ShoppingItemRow.tsx`, `src/components/shopping-list/PantryOwnedSection.tsx`, `src/components/shopping-list/AdHocRecipeGroup.tsx`, `src/components/shopping-list/AddCheckedToPantrySheet.tsx`, `src/components/shopping-list/pantry-row-props.ts`, `src/components/shopping-list/pantry-row-props.test.ts` (new), `src/components/shopping-list/ShoppingListContent.test.tsx` (the empty-group component test), `e2e/shopping-pantry-allocation.spec.ts` (new), `doc/guide/pantry-matching.md`, `AGENTS.md`, `CLAUDE.md`, `Draft Release Temp.md`, `README.md`, `WORKFLOW.md`, `doc/guide/guided-testing.md`.

## 12. Size and model

**L** — shared contracts (matcher, aggregator, 06/08/21/22 signatures), persisted schema on two collections, a new transaction with 21's retry. **Opus 5.5 · medium**: shared contracts and schema; no performance or security trade-off that would warrant high.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **L**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/23-pantry-allocation-list.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/23-pantry-allocation-list.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 23 nella tabella dell'indice passano a «implemented <data>»
```
