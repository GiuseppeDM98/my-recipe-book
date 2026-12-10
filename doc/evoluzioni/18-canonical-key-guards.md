# 18 — Canonical ingredient key: literal-output tests and guards before any change

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 06, 07, 10, 15, 16 · **Size**: S · **Model**: Opus 5.5 · medium

Line numbers are dated **commit de6e64a, 2026-12-10** unless a later spec is named. The session that
implements this spec starts from the code left by specs 01-17. Specs 01-17 do not change
`canonicalIngredientKey`, `singularizeWord` or `toSlug` (none of them touches them).
Two earlier specs move code this spec touches:
- spec 07 moves the ad-hoc group building from `addRecipeToAdHocShoppingList`
  (`src/lib/firebase/shopping-adhoc.ts:39-70`) into the pure `upsertAdHocRecipeGroup` in
  `src/lib/utils/shopping-state.ts` (file created by spec 06). Spec 07 also adds the empty-key guard to
  `setDepartmentOverride` (spec 07 § 4.2).
- spec 15 makes `buildContributions` skip ingredients whose `name.trim()` is empty, adds the same
  `name.trim() !== ''` term to the filter of `upsertAdHocRecipeGroup`, and drops blank rows when the
  recipe form saves.

Scope: the first of the three canonical-key specs (guards here; spec 19 changes the key, spec 20 the
department fallback). Zero behaviour change for any ingredient that has
a name. Can ship on its own.

## 1. The problem today

### G3-g3-persisted-canonical-key-formats-1 — department overrides are an undeclared persisted format
- Path: `src/lib/utils/ingredient-departments.ts`, `classifyIngredientDepartment`, lines 250-273;
  writer `src/lib/firebase/department-overrides.ts`, `setDepartmentOverride`, lines 32-40.
- Today: the override map on `users/{uid}.ingredientDepartmentOverrides` is keyed by the output of
  `canonicalIngredientKey`. The writer stores `{ ...current, [canonicalKey]: departmentId }`
  (`department-overrides.ts:38`); the reader looks up `overrides[canonicalKey]` with
  `canonicalKey = canonicalIngredientKey(name)` (`ingredient-departments.ts:255`, `:262`). The type comment
  says the same: «Key = canonicalIngredientKey(name) (stem)» (`src/types/index.ts:41`).
- The only warning about stored keys names aliases alone:
  ```ts
  // ingredient-aggregator.ts:272-273
   * WARNING: PantryItem.aliases stores keys produced by this function. Changing
   * the normalisation silently orphans every alias the user has confirmed.
  ```
  The guide section «Alias keys are a persisted format» (`doc/guide/pantry-matching.md:53-62`) and
  `CLAUDE.md:142` also cover aliases only.
- Concrete break, latent today: `pesca`, `pesche`, `pesce`, `pesci` all give `pesc` (run in the planning session, § 4.7).
  The guide tells the user to recover peaches with an override (`pantry-matching.md:171-177`). That stores
  `{ pesc: 'frutta' }`. A key change that moves peaches to their own key leaves `pesc → frutta` on
  fish: all fish goes to «Frutta». And `Finocchi` gives `finocc` while `Finocchio` gives `finocch`: an override
  made on «Finocchi» is orphaned if a fix merges the two. There is no UI to see or remove an override
  (`pantry-matching.md:192-193`).
- Severity: medium (no wrong outcome today; the first key change, spec 19, would cause one).

### G3-g3-persisted-canonical-key-formats-2 — shopping list ids are an undeclared persisted format
- Path: `src/lib/utils/ingredient-aggregator.ts`, `aggregateIngredients`, lines 186 and 228, and the
  private `toSlug`, lines 256-262.
- Today: a plan row's id is `toSlug(canonicalIngredientKey(name))` (`:186`, `:228`). The ids are stored in
  `MealPlan.shoppingCheckedIds` and `MealPlan.shoppingPantryIncludedIds` (`src/types/index.ts:534`, `:541`), read
  back at `src/lib/hooks/useShoppingList.ts:187`, `:189`. Plan row ids also reach localStorage under
  `shopping_list:{uid}:{week}` (`useShoppingList.ts:28-30`, fields `checkedIds` and `pantryIncludedIds` at
  `:32-36`): as the fallback when the plan write fails (`useShoppingList.ts:281-286`,
  `updateMealPlanShoppingState(...).catch(() => { savePersistedState(key, snapshot); })`, as long as spec 06
  keeps it) and as pre-migration legacy state. A week without a plan has no plan rows: its localStorage holds
  only the `crypto.randomUUID()` ids of custom items (`:641`, branch `:398-405`).
- Concrete break, latent today: recipe A has «Finocchi 2», recipe B «Finocchio 1». Today they are two rows,
  `finocc` and `finocch`. The user checks «Finocchio» only: `shoppingCheckedIds = ['finocch']`. A key change
  that merges the two forms produces one row `finocch` with quantity «3», which reads as checked. The user
  does not buy the 2 missing fennels. Nothing documents these ids as a stored format.
- Severity: medium (latent; spec 19 changes the key and needs the format declared first).

### G3-g3-persisted-canonical-key-formats-3 — no test pins the literal key
- Path: `src/lib/utils/ingredient-matching.test.ts`, lines 39-47 (and every other test that uses the key).
- Today: every test compares the function with itself:
  ```ts
  // ingredient-matching.test.ts:40
  expect(canonicalIngredientKey('pomodoro')).toBe(canonicalIngredientKey('pomodori'));
  ```
  Aliases in tests are built with the function (`ingredient-matching.test.ts:85`, `:97`;
  `pantry-deduction.test.ts:121`), so a stem change moves both sides. A search of `src/**/*.test.ts` for the
  literals `'pomodor'`, `'finocc'`, `'pesc'` finds none, and no test calls `singularizeWord` directly.
- Concrete break: change `singularizeWord` so `finocchi` gives `finocch`. The whole Jest suite stays green
  while every stored alias, override and checked id that used `finocc` is orphaned.
- Severity: low (test gap), but it is the guard spec 19 needs.

### G3-g3-persisted-canonical-key-formats-5 — an empty key produces a row, and «Sposta» fails on it
- Path: `src/lib/utils/ingredient-aggregator.ts`, `aggregateIngredients`, lines 185-190;
  `src/components/shopping-list/DepartmentSection.tsx`, line 87; `src/lib/firebase/shopping-adhoc.ts`,
  lines 54-55; `src/lib/firebase/department-overrides.ts`, lines 32-40.
- Today:
  - The recipe form can save an ingredient with `name: ''`. The empty row is created at
    `recipe-form.tsx:180-184` and `handleSubmit` copies every row (`:425-437`). The key of `''` and of `'   '`
    is `''`. `aggregateIngredients` has no guard, so the blank rows become one list row with id `''`. Run,
    § 4.7: `aggregateIngredients([c('', '1'), c('   ', '2'), c('Farina', '200 g')])` gives
    `[["","","3"],["farin","Farina","200 g"]]`. Two blank rows merged into one nameless row with a summed
    quantity «3».
  - The ad-hoc copy filters only trivial names (`shopping-adhoc.ts:55`), so a blank ingredient becomes a blank
    ad-hoc item.
  - In «Per reparto» the blank row gets `canonicalKey: ''` (`shopping-departments.ts:74`, `:94`) and falls
    into «Altro». `DepartmentSection.tsx:87` shows «Sposta» on every non-pantry row:
    `onMove={row.source !== 'pantry' ? () => onMove(row, section.id) : undefined}`.
  - Moving it calls `setDepartmentOverride(uid, '', dept)`. Firestore rejects an empty map key, so the user
    sees «Impossibile salvare il reparto. Riprova.» (`useDepartmentOverrides.ts:51`) every time.
  - `classifyIngredientDepartment('', [], { '': 'frutta' })` would even return `source: 'override'` (run,
    § 4.7) if such a key ever existed.
- Pantry deduction is NOT affected. `matchIngredientToPantry` returns
  `{ item: null, suggestions: [] }` for an empty key (`ingredient-matching.ts:86-87`), so
  `computePantryDeductions` produces no row for a blank name (run, § 4.7, even against a pantry
  entry named `'  '` with alias `''`).
- Severity: low (no corrupt data; a nameless row that cannot be moved and merges unrelated blanks).

---

## 2. Goal and acceptance criteria

Goal: before anyone changes the ingredient key, (a) freeze version 1 in its own file with its literal
outputs pinned, (b) make CI go red on any change to the live key or to the shopping id, (c) declare the four
stored formats in code and docs with the rule for changing them, and (d) stop a blank name from producing
a row, an ad-hoc item or a «Sposta» action.

- **AC1** — `src/lib/utils/ingredient-key-v1.ts` exists and its outputs equal the generated literals for
  every row of the golden table (§ 4.2).
  Proof: Jest `ingredient-key-v1.test.ts` › «keys "%s" as "%s" with id "%s"» (44 rows).
- **AC2** — Single-word stems of the frozen copy are pinned.
  Proof: Jest › «stems single words like the stored data».
- **AC3** — `V1_AMBIGUOUS_KEYS` is exactly `{gran, pesc, polp}` and each key is the v1 key of two unrelated
  words.
  Proof: Jest › «lists exactly the keys shared by two unrelated words».
- **AC4** — The live `canonicalIngredientKey` still returns the v1 literals. It equals the frozen copy on every
  dictionary entry.
  Proof: Jest › «live key of "%s" is still "%s"», «matches the frozen copy on every dictionary entry».
- **AC5** — A plan row's `ShoppingItem.id` is the v1 slug of its key.
  Proof: Jest › «uses the v1 slug as the shopping list item id».
- **AC6** — `aggregateIngredients` produces no row for a blank or whitespace-only name. Named rows are
  unchanged.
  Proof: Jest `ingredient-aggregator.test.ts` › «produces no row for a blank or whitespace-only name». The
  existing `ingredient-aggregator.test.ts` stays green unchanged.
- **AC7** — A recipe ingredient without a name is never copied into a «Voglio preparare questo» group.
  A refresh drops a stored blank item; a recipe with no named ingredient still makes an empty group.
  Proof: Jest `shopping-state.test.ts` › «never copies an ingredient without a name into a group», «drops a
  stored item without a name when the group is refreshed», «still adds a group when no ingredient has a name».
- **AC8** — A blank name never matches a pantry entry and never yields a deduction row.
  Proof: Jest `ingredient-matching.test.ts` › «never matches a blank name, not even a pantry entry without a
  name»; `pantry-deduction.test.ts` › «proposes nothing for an ingredient without a name».
- **AC9** — «Sposta» is not offered on a row whose `canonicalKey` is `''`. It is still offered on a named row
  that is not classified by the pantry.
  Proof: component test `DepartmentSection.test.tsx` › «should not offer the move on a row without a
  name», «should offer the move on a named row classified by the dictionary».
- **AC10** — `setDepartmentOverride` rejects `''` without writing (delivered by spec 07, kept green here).
  Proof: Jest `department-overrides.test.ts` › «rejects an empty key without writing» (spec 07).
- **AC11** — The stored formats hold end to end, on the emulators. Checking «farina» stores exactly
  `['farin']` on the plan. Moving «ornitorinco pelato» stores the key `ornitorinc pelat`.
  Proof: E2E `plan-shopping.spec.ts` › «should persist a check mark on the plan and keep it after a reload»
  (poll: `shoppingCheckedIds` equals `['farin']`); E2E `shopping-companions.spec.ts` › «should add a
  department override without touching the other keys» (poll: the map equals the three literal keys, § 6.3).
- **AC12** — The WARNING in `ingredient-aggregator.ts`, the guide and `CLAUDE.md` name the four formats
  and the rule «new frozen version + golden + lazy dual read».
  Proof: guided phase C, step 5 (grep of the phrase «versioned persisted format» in the three files, and the
  four formats read by eye in the WARNING, § 7).

---

## 3. Decisions

Owner (from the series index § 4):
- **D7 (2026-12-10)** — «si correggono TUTTI i 27 pacchetti»: the canonical-key package is in. This spec is its first block.
- **D53 (2026-12-10)** — pesca/pesce, grana/grano: «Sì, separali». It reverses the accepted limit in
  `pantry-matching.md:171-177`. Here this means the v1 keys `pesc`, `gran`, `polp` are named now, as
  `V1_AMBIGUOUS_KEYS`. Spec 19 needs them to turn a stored v1 alias on those keys into a suggestion.
- D51, D52, D54 do not apply here (spec 19 and spec 20).

Adopted earlier in the planning session (reversible), applied here:
- The frozen v1 copy lives forever, like the `categoryId` fallback. No script, no batch migration.
- Order 18 → 19 → 20, and 18 ships alone.
- «An empty key produces no row and does not allow «Sposta». `setDepartmentOverride` rejects `''`.»

Adopted in this spec (reversible):
1. **No guard in `pantry-deduction.ts`** (first planned at `:66`). It would add nothing:
   `matchIngredientToPantry` already returns no match and no suggestion for an empty key
   (`ingredient-matching.ts:87`), and the deduction builds rows only from those. One guard in one place
   covers deduction, list availability and department classification. Instead, two tests pin it (AC8).
2. **The ad-hoc blank filter is key-based**, `canonicalIngredientKey(name) !== ''`, not `name.trim() !== ''`.
   Today the two are equal except for a name made only of combining marks (e.g. U+0301 alone): its `trim()` is
   not empty and its key is `''`. The key-based filter drops it; a `trim()` filter would not. Under spec 19's
   v2 key, a punctuation-only name («—», «...») also has the key `''`, and the same filter keeps holding
   without an edit.
3. **Blank items already saved in ad-hoc groups stay until the group is refreshed.** No filter on read: a
   filter at render would hide a stored item, and the progress counter would no longer match the document.
   Such an item shows as a nameless row the user can remove. It gets no «Sposta» (AC9). A refresh
   («Già in lista · Aggiorna», spec 07) rebuilds the items from `fresh` through `carryOverAdHocItems`, which
   maps over `fresh` only: the blank item is not in `fresh`, so the refresh drops it, like an ingredient removed
   from the recipe. Pinned in § 6.2.
4. **Golden table and tripwire in one test file**, `ingredient-key-v1.test.ts`. The first block pins the frozen
   copy forever. The second block («live ingredient key is still v1») pins the live key; the next key version
   deletes it and moves the live-key golden into that version's own test file (spec 19: `ingredient-key.test.ts`).
   Until then, one table, one place to look.
5. **Diacritic class written with escapes** in the frozen copy (`/[\u0300-\u036f]/g`). The live code has the
   literal combining characters U+0300-U+036F (bytes `CC 80`-`CD AF` at `ingredient-aggregator.ts:278`).
   Same class, readable. The frozen copy run in the planning session uses the escaped line and equals the live key on 432
   names (§ 4.7).
6. **`singularizeWordV1` is exported** with the other v1 functions. The golden test pins it directly (AC2).
   It is not a shared contract: spec 19 builds `singularizeWordV2` separately.
7. **Literal assertions in the two existing E2E tests** instead of a new E2E file. They already reach
   Firestore through the real UI: changing `.length` into an exact value makes them guard the stored
   format at no extra run time.
8. **A recipe whose ingredients are all blank or trivial still makes a group, with `items: []`**, as a
   water-only recipe does today (`shopping-adhoc.ts:54-61` filters, then writes the group regardless). The
   button is enabled because `recipe.ingredients.length > 0` (`recipe-detail.tsx:34`, :85). The group shows
   its title and «0/0» (`AdHocRecipeGroup.tsx:40-59`) and leaves through «Togli». Why: skipping it would need a
   new result and a new toast in spec 07's flow for a case no real recipe reaches. Pinned in § 6.2.
9. **`canMoveRow` is a contract by behaviour, kept module-level.** It stays unexported in
   `DepartmentSection.tsx` (its only caller is line 87 of the same file). Spec 19 relies on its rule («a `''`
   key hides «Sposta»») without importing it: under v2 a punctuation-only name also has the key `''`, and the
   same helper hides «Sposta» on that row with no edit. Listed in § 11 so spec 19 can cite it.
10. **One sentence on blank names in the domain guide.** Spec 15 adds one sentence («nameless rows are skipped
   before aggregation», spec 15 § 9). This spec replaces that sentence with its own, which covers the
   aggregator, the ad-hoc copy and «Sposta» in one place (§ 9).

Reversed earlier: none for this spec. (D22 → D46 concerns the recipe form, not this spec.)

---

## 4. The solution

### 4.1 Schema and data
No new field, no write path changed, no migration. The four stored formats this spec declares:

| Format | Where | Written by | Read by |
|---|---|---|---|
| Alias keys | `pantry_items/{id}.aliases[]` (`types/pantry.ts:20`) | `addPantryItemAlias` (`useShoppingList.ts:692-694`, `ricette/[id]/cooking/page.tsx:353-355`) | `matchIngredientToPantry` (`ingredient-matching.ts:94-96`) |
| Override keys | `users/{uid}.ingredientDepartmentOverrides` (`types/index.ts:47`) | `setDepartmentOverride` (`department-overrides.ts:38-39`; spec 07: one `FieldPath` write) | `classifyIngredientDepartment` (`ingredient-departments.ts:262`) |
| Shopping list ids | `meal_plans/{id}.shoppingCheckedIds`, `.shoppingPantryIncludedIds` (`types/index.ts:534`, `:541`), and localStorage `shopping_list:{uid}:{week}` | `useShoppingList` | `useShoppingList` (`:187`, `:189`, `:527`), `buildDepartmentSections` (`shopping-departments.ts:68`) |
| Derived at load (not stored) | `DEPARTMENT_BY_KEY` (`ingredient-departments.ts:220-227`), `TRIVIAL_KEYS` (`ingredient-aggregator.ts:348`), `STOPWORD_TOKENS` (`ingredient-matching.ts:63-69`) | built from readable words at module load | follow any key change by themselves; their tests (dictionary «no collisions», `ingredient-departments.test.ts:58-78`) must be re-run |

`dismissedSuggestionIds` (`useShoppingList.ts:533`) uses the same ids but lives only in the session: not a
stored format.

### 4.2 New pure module — `src/lib/utils/ingredient-key-v1.ts` (new, FROZEN)

Code written and run (§ 4.7). It is a literal copy of `ingredient-aggregator.ts:256-317`. The comments are
shortened, and the diacritic class uses escapes (decision 5).

```ts
/**
 * FROZEN — version 1 of the ingredient key. Never edit this file.
 *
 * Keys produced by this code are stored in user data: PantryItem.aliases,
 * users/{uid}.ingredientDepartmentOverrides, and the shopping list's
 * shoppingCheckedIds / shoppingPantryIncludedIds (plus the same ids in the
 * per-week localStorage state). A later key version reads that data through
 * this copy; changing a single character here silently orphans it.
 *
 * The literal outputs are pinned by ingredient-key-v1.test.ts. See
 * doc/guide/pantry-matching.md, "Ingredient keys are a versioned persisted format".
 */

/**
 * v1 keys shared by two unrelated words (pesca/pesce, grana/grano, polpa/polpo).
 * A stored alias or override under one of these keys cannot say which word the
 * user meant.
 */
export const V1_AMBIGUOUS_KEYS: ReadonlySet<string> = new Set(['pesc', 'gran', 'polp']);

/** v1 canonical key: accents stripped, lowercase, whitespace collapsed, each word stemmed. */
export function canonicalIngredientKeyV1(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .map(singularizeWordV1)
    .join(' ');
}

/** v1 stem of one word. */
export function singularizeWordV1(word: string): string {
  if (word.length < 4) return word;
  let stem = word;

  if (/(chi|che)$/.test(stem)) {
    stem = stem.slice(0, -3) + 'c';
  } else if (/(ghi|ghe)$/.test(stem)) {
    stem = stem.slice(0, -3) + 'g';
  } else if (stem.endsWith('io')) {
    stem = stem.slice(0, -2) + 'i';
  }

  if (stem.length >= 4 && /[aeiou]$/.test(stem)) {
    stem = stem.slice(0, -1);
  }

  return stem;
}

/** v1 shopping list item id: the slug of a v1 key (ShoppingItem.id of plan rows). */
export function toSlugV1(key: string): string {
  return key
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9\-àèéìòùáíóú]/g, '');
}
```

No imports, so no dependency direction to respect. Nothing in `src` imports it in this spec except its test.
Spec 19 adds the readers.

### 4.3 `src/lib/utils/ingredient-aggregator.ts`

1. Guard in `aggregateIngredients`, right after the key (today `:186`):
   ```ts
   for (const c of contributions) {
     const key = canonicalIngredientKey(c.name);
     // A blank name has no key and is not an ingredient anyone can shop for.
     // buildContributions already skips blank names; this keeps the rule for every caller.
     if (!key) continue;
     // A filtered item's id may still sit in the plan's shoppingCheckedIds ...
     if (isTrivialIngredientKey(key)) continue;
   ```
   The existing comment at `:187-189` («A filtered item's id may still sit … inert») also covers a stored id
   `''` left by a blank row that was checked before this guard. No cleanup.
   Signature unchanged: `aggregateIngredients(contributions: IngredientContribution[]): ShoppingItem[]`.
2. WARNING of `canonicalIngredientKey` (`:272-273`) replaced by:
   ```ts
    * WARNING — ingredient keys are a versioned persisted format. This function's
    * output is stored as PantryItem.aliases and as the keys of
    * users/{uid}.ingredientDepartmentOverrides; its slug (toSlug) is stored as
    * MealPlan.shoppingCheckedIds / shoppingPantryIncludedIds and in the per-week
    * localStorage list state. Any change to this function, singularizeWord or
    * toSlug needs: a frozen copy of the current version (see ingredient-key-v1.ts),
    * a golden test of its literal outputs, and a lazy dual read of the stored data.
    * Derived at module load, not stored: DEPARTMENT_BY_KEY, TRIVIAL_KEYS and
    * STOPWORD_TOKENS follow any change by themselves, but their tests (dictionary
    * "no collisions") must be re-run.
    * ingredient-key-v1.test.ts turns red on any change. See
    * doc/guide/pantry-matching.md, "Ingredient keys are a versioned persisted format".
   ```
3. Doc comment of `toSlug` (`:252-255`): add one line, «Stored: plan rows' ids persist (see the WARNING on
   canonicalIngredientKey).»
No other change. `toSlug` stays private: the frozen `toSlugV1` is the only exported slug.

### 4.4 Ad-hoc copy — `upsertAdHocRecipeGroup` in `src/lib/utils/shopping-state.ts` (after spec 07)

Today (`de6e64a`) the copy is at `shopping-adhoc.ts:54-55`. After spec 07 it is the `fresh` list in
`upsertAdHocRecipeGroup` (spec 07 § 4.1); spec 15 put `ingredient.name.trim() !== ''` in front of the
trivial check. That first term becomes key-based (decision 2):
```ts
  const fresh = recipe.ingredients
    // No row for a blank name, nothing to shop for; no row for tap water or ice.
    .filter(
      ingredient =>
        canonicalIngredientKey(ingredient.name) !== '' && !isTrivialIngredient(ingredient.name)
    )
    .map((ingredient): AdHocShoppingItem => ({ ... unchanged ... }));
```
`canonicalIngredientKey` is already imported there by spec 07. Signature unchanged:
`upsertAdHocRecipeGroup(list: AdHocShoppingRecipe[], recipe: Pick<Recipe, 'id' | 'title' | 'ingredients'>, deps: AdHocUpsertDeps): AdHocUpsertResult`.
The doc comment's last line becomes «Trivial ingredients (water, ice) and ingredients without a name are never
copied.»
Precondition at session start: `grep -n "export function upsertAdHocRecipeGroup" src/lib/utils/shopping-state.ts`
finds one line. If not, stop: spec 07 has not landed, and that is a finding for the owner.

### 4.5 Component — `src/components/shopping-list/DepartmentSection.tsx`

Line 87 becomes:
```tsx
onMove={canMoveRow(row) ? () => onMove(row, section.id) : undefined}
```
with a module-level helper in the same file (not exported, no new module):
```tsx
/**
 * "Sposta in reparto" is offered only where an override can take effect and be
 * stored: not on rows classified by their pantry entry (precedence), and not on a
 * row whose canonical key is empty (a nameless row; Firestore refuses an empty map key).
 */
function canMoveRow(row: DepartmentRow): boolean {
  return row.source !== 'pantry' && row.canonicalKey !== '';
}
```
The `onMove` prop comment (`:14-18`) gets the second condition: «Not called for rows whose department comes
from the matched pantry entry (source === 'pantry') … nor for a row without a canonical key.»
Props unchanged. `ShoppingSection` (per-recipe view) has no move action: untouched.

### 4.6 What does not change (indirect readers re-measured)
- `setDepartmentOverride` (`department-overrides.ts`) — spec 07 already throws `Error('Empty canonical key')`
  before writing (spec 07 § 4.2, AC3 there). This spec does not touch the file. Precondition check at session
  start: `grep -n "Empty canonical key" src/lib/firebase/department-overrides.ts` finds one line.
- `lista-spesa/page.tsx` `handleAddCustom` (`:85-97`) writes an override for a custom item's key. The sheet
  refuses a blank name (`AddCustomItemSheet.tsx:31`, `:122`), so under v1 the key is never `''`. Under v2 a
  punctuation-only custom name can give `''`: heir spec 19 (§ 10).
- `buildDepartmentSections` (`shopping-departments.ts:45-108`) — unchanged. It keeps classifying a stored blank
  ad-hoc item. That row has `canonicalKey: ''` and no «Sposta» after § 4.5.
- `matchIngredientToPantry` (`ingredient-matching.ts:86-87`) — unchanged, now pinned by a test (AC8).
- `pantry-batch.ts:240-241` — already skips a blank name (`const name = row.name.trim(); if (!name) continue;`).
- `computePantryDeductions` (`pantry-deduction.ts:65-79`) — unchanged (decision 1), pinned by a test.
- `useShoppingList` — unchanged. Ids are produced exactly as before for every named ingredient (§ 4.7: the guarded
  aggregator equals the live one on 430 named contributions).
- `classifyIngredientDepartment` — unchanged (it can still return a classification for `''`. The UI no longer
  offers to write it, and the writer refuses it).
- `cooking/page.tsx:353-355` and `useShoppingList.ts:692-694` alias writes — reached only from a suggestion,
  and an empty key never yields a suggestion. Unchanged.
- Step render stem check (spec 11, `ingredientNameInContext`) and the pantry batch creation key
  (`pantry-batch.ts`, spec 10: `` `${canonicalIngredientKey(name)}|${measureKey(parsed)}` ``) — in memory
  only, they follow a key change by themselves; not stored formats. Unchanged.

### 4.7 What was run in the planning session, and the outcome
Run on 2026-12-10 (the runner is not in the repo). It transpiles the repo's TypeScript with the repo's
`typescript` (target ES2017, like `tsconfig.json:3`), loads the live `ingredient-aggregator.ts`,
`ingredient-departments.ts`, `ingredient-matching.ts`, `pantry-deduction.ts` from the repo at de6e64a, and
the frozen copy of § 4.2 (same text, escaped diacritic line). Outcome (all asserts passed):
- golden literals generated by the live code: 44 rows, printed and copied into § 6.1;
- frozen v1 == live `canonicalIngredientKey` on 432 names (the 44 golden names plus the 388 keys of
  `RAW_INGREDIENT_DEPARTMENTS`); `toSlugV1(key)` == the `ShoppingItem.id` from `aggregateIngredients` on all
  42 rows that produce an item;
- `V1_AMBIGUOUS_KEYS`: each of `pesc`, `gran`, `polp` is the key of both words of its pair;
- today: `[["","","3"],["farin","Farina","200 g"]]`; with the guard of § 4.3 applied to a copy:
  `[["farin","Farina","200 g"]]`, and the guarded aggregator equals the live one on 430 named contributions;
- a blank name: no pantry match, no suggestion, no deduction row, even against a pantry entry named `'  '`
  with alias `''`;
- `classifyIngredientDepartment('', [], { '': 'frutta' })` → `{"departmentId":"frutta","source":"override","canonicalKey":""}`;
- `singularizeWordV1` on `finocchio, finocchi, funghi, aglio, uva, zio,
  pesche` gives `finocch, finocc, fung, agl, uva, zio, pesc`; with `word.length < 3` it gives `zi` for `zio`;
  without the `-io` branch `finocchi`/`agli`; without the velar `-chi/-che` branch `finocch` for `finocchi` and
  `pesch` for `pesche`. These are the mutations of § 6.1.
Also run: `npx jest src/components/shopping-list/DepartmentSection.test.tsx` at de6e64a → 4 passed (the
baseline the new component tests extend).

---

## 5. Constraints and traps

- **«`PantryItem.aliases` holds `canonicalIngredientKey()` output, a persisted format»** (CLAUDE.md, Pantry
  matching). Here this means the frozen file must reproduce today's output to the byte. The tripwire block
  must go red on any change, including a change to `toSlug`. Nothing in this spec may alter a key for a named
  ingredient.
- **«A non-match is the safe failure»** (CLAUDE.md; `pantry-matching.md:32-38`). Here this means the blank
  guard only removes rows that have no name. It never merges or hides a named ingredient, and
  `matchIngredientToPantry` keeps its own guard.
- **«The trivial list (water, ice) is closed; custom list items are never filtered»** (CLAUDE.md). Here this
  means the blank filter is not a trivial-list entry. `''` is not added to `TRIVIAL_INGREDIENT_NAMES`, and
  custom items are not filtered (the sheet already refuses a blank name).
- **«Never persist `undefined`»** (CLAUDE.md, Firebase). Here this means no write path changes; the ad-hoc
  filter only drops elements before the write spec 06/07 already build.
- **Labels of the series never enter code, comments or test names.** Here this means comments say «frozen
  version 1», never a spec number or a defect id. The golden test title says what it pins.
- **Dependency direction matching → aggregator only** (`pantry-matching.md:29-30`). Here this means
  `ingredient-key-v1.ts` imports nothing, and the aggregator does not import it in this spec.
- **Target ES2017** (`tsconfig.json:3`). Here this means no `\p{…}` classes and no `u` flag. The frozen copy
  uses the same regex features as today.
- **Touch-primary controls** (CLAUDE.md, Confirmations and touch). Here this means hiding «Sposta» on a
  nameless row is an absence, not a hover trick. Named rows keep the always-visible icon
  (`ShoppingItemRow.tsx:109-117`).
- **A spec asserts on Firestore or on an HTTP status, never on page appearance alone** (CLAUDE.md, Guided
  testing tooling). Here this means the two E2E changes assert stored values with `expect.poll`. The «Sposta»
  absence is proven by the component test, not by a screenshot.
- **The full suite runs last, when no file is left to change** (WORKFLOW § 2, obligation 4). Here this means
  `npm run test:e2e` is the last gate, after the docs are edited.
- **Golden literals are generated, not typed.** Here this means the implementer re-runs the
  generator on the session's starting code: a temporary `it` in `ingredient-key-v1.test.ts` that prints
  `V1_GOLDEN.map(([n]) => [n, canonicalIngredientKey(n), toSlugV1(canonicalIngredientKey(n))])`, removed
  before the commit. The output is compared with § 6.1. If any row differs, stop: an earlier spec changed the key, and that is a finding for the owner.

---

## 6. Tests

Every test below names the mutation that turns it red.

### 6.1 Jest, pure — `src/lib/utils/ingredient-key-v1.test.ts` (new)

```ts
import {
  aggregateIngredients,
  canonicalIngredientKey,
  isTrivialIngredient,
} from '@/lib/utils/ingredient-aggregator';
import { RAW_INGREDIENT_DEPARTMENTS } from '@/lib/utils/ingredient-departments';
import {
  canonicalIngredientKeyV1,
  singularizeWordV1,
  toSlugV1,
  V1_AMBIGUOUS_KEYS,
} from '@/lib/utils/ingredient-key-v1';

/**
 * Literal outputs of version 1 of the ingredient key, GENERATED by running the code
 * (never written by hand). These strings are stored in user data (aliases, department
 * overrides, shopping list ids): see doc/guide/pantry-matching.md, "Ingredient keys
 * are a versioned persisted format". Columns: name, v1 key, v1 shopping list id.
 */
const V1_GOLDEN: ReadonlyArray<readonly [string, string, string]> = [
  ['Pomodori', 'pomodor', 'pomodor'],
  ['pomodoro', 'pomodor', 'pomodor'],
  ['Pomodori pelati', 'pomodor pelat', 'pomodor-pelat'],
  ['Funghi', 'fung', 'fung'],
  ['fungo', 'fung', 'fung'],
  ['Finocchio', 'finocch', 'finocch'],
  ['Finocchi', 'finocc', 'finocc'],
  ['Salsiccia', 'salsicci', 'salsicci'],
  ['Salsicce', 'salsicc', 'salsicc'],
  ['Arancia', 'aranci', 'aranci'],
  ['Arance', 'aranc', 'aranc'],
  ['Ciliegie', 'ciliegi', 'ciliegi'],
  ['Pesca', 'pesc', 'pesc'],
  ['Pesche', 'pesc', 'pesc'],
  ['Pesce', 'pesc', 'pesc'],
  ['Pesci', 'pesc', 'pesc'],
  ['Grana', 'gran', 'gran'],
  ['Grano', 'gran', 'gran'],
  ['Polpa', 'polp', 'polp'],
  ['Polpo', 'polp', 'polp'],
  ['Polpa di pomodoro', 'polp di pomodor', 'polp-di-pomodor'],
  ['Olio E.V.O.', 'oli e.v.o.', 'oli-evo'],
  ['olio evo', 'oli evo', 'oli-evo'],
  ["olio d'oliva", "oli d'oliv", 'oli-doliv'],
  ['olio di oliva', 'oli di oliv', 'oli-di-oliv'],
  ['Sale q.b.', 'sal q.b.', 'sal-qb'],
  ['Caffè', 'caff', 'caff'],
  ['Baccalà', 'baccal', 'baccal'],
  ['Burro (morbido)', 'burr (morbido)', 'burr-morbido'],
  ['Farina 00', 'farin 00', 'farin-00'],
  ['Farina (tipo 1)', 'farin (tip 1)', 'farin-tip-1'],
  ['Aglio', 'agl', 'agl'],
  ['Uova', 'uov', 'uov'],
  ['uovo', 'uov', 'uov'],
  ['Acqua', 'acqu', 'acqu'],
  ['Cubetti di ghiaccio', 'cubett di ghiacc', 'cubett-di-ghiacc'],
  ['Pepe nero', 'pep ner', 'pep-ner'],
  ['Zucchine', 'zucchin', 'zucchin'],
  ['  Spaghetti   fini ', 'spaghett fin', 'spaghett-fin'],
  ['Uva', 'uva', 'uva'],
  ['Pistacchi', 'pistacc', 'pistacc'],
  ['Prezzemolo tritato', 'prezzemol tritat', 'prezzemol-tritat'],
  ['', '', ''],
  ['   ', '', ''],
];

describe('ingredient key v1 (frozen)', () => {
  it.each(V1_GOLDEN)('keys "%s" as "%s" with id "%s"', (name, key, id) => {
    expect(canonicalIngredientKeyV1(name)).toBe(key);
    expect(toSlugV1(key)).toBe(id);
  });

  it('stems single words like the stored data', () => {
    expect(
      ['finocchio', 'finocchi', 'funghi', 'aglio', 'uva', 'zio', 'pesche'].map(singularizeWordV1)
    ).toEqual(['finocch', 'finocc', 'fung', 'agl', 'uva', 'zio', 'pesc']);
  });

  it('lists exactly the keys shared by two unrelated words', () => {
    expect([...V1_AMBIGUOUS_KEYS].sort()).toEqual(['gran', 'pesc', 'polp']);
    for (const [a, b, key] of [['pesca', 'pesce', 'pesc'], ['grana', 'grano', 'gran'], ['polpa', 'polpo', 'polp']]) {
      expect([canonicalIngredientKeyV1(a), canonicalIngredientKeyV1(b)]).toEqual([key, key]);
    }
  });
});

/**
 * Tripwire: the live key is still version 1. Changing canonicalIngredientKey,
 * singularizeWord or toSlug turns this block red ON PURPOSE. The change needs a frozen
 * copy of the outgoing version, its golden test and a lazy dual read of the stored
 * data; the live-key golden then moves to the new version's test file and this
 * block is deleted.
 */
describe('live ingredient key is still v1', () => {
  it.each(V1_GOLDEN)('live key of "%s" is still "%s"', (name, key) => {
    expect(canonicalIngredientKey(name)).toBe(key);
  });

  it('matches the frozen copy on every dictionary entry', () => {
    const names = Object.keys(RAW_INGREDIENT_DEPARTMENTS);
    expect(names.map(canonicalIngredientKey)).toEqual(names.map(canonicalIngredientKeyV1));
  });

  it('uses the v1 slug as the shopping list item id', () => {
    const listed = V1_GOLDEN.filter(([name, key]) => key !== '' && !isTrivialIngredient(name));
    const ids = listed.map(
      ([name]) =>
        aggregateIngredients([
          { name, quantity: '1', section: null, recipeTitle: 'Ricetta', dayIndex: 0, mealType: 'pranzo' },
        ])[0].id
    );
    expect(ids).toEqual(listed.map(([, , id]) => id));
  });
});
```

| Test | Mutation that turns it red |
|---|---|
| «keys "%s" as "%s" with id "%s"» | in `ingredient-key-v1.ts` remove the `-io` branch (`Finocchio` → `finocchi`), or drop `.replace(/\s+/g, '-')` from `toSlugV1` (`pomodor pelat` → `pomodorpelat`) |
| «stems single words like the stored data» | in `singularizeWordV1` change `word.length < 4` to `< 3` (`zio` → `zi`), remove the `-io` branch (`finocchio` → `finocchi`), or remove the velar `-chi/-che` branch (`pesche` → `pesch`); all three measured in § 4.7 |
| «lists exactly the keys shared by two unrelated words» | add `'mel'` to `V1_AMBIGUOUS_KEYS`, or remove `'polp'` |
| «live key of "%s" is still "%s"» | any change to the live `singularizeWord` (e.g. `finocchi` → `finocch`) or to `canonicalIngredientKey` (e.g. stripping `.`) |
| «matches the frozen copy on every dictionary entry» | same mutations; also an `-cchio` rule added to the live stemmer (`radicchio`, `finocchio` are dictionary keys) |
| «uses the v1 slug as the shopping list item id» | change the live `toSlug` (e.g. keep dots: `oli-e.v.o.`), or make `aggregateIngredients` use `id: key` |

### 6.2 Jest, pure — edits to existing files

`src/lib/utils/ingredient-aggregator.test.ts`, a new sibling `describe('aggregateIngredients blank names')`
placed after `describe('aggregateIngredients trivial-ingredient filter')` (`:144`):
```ts
it('produces no row for a blank or whitespace-only name', () => {
  const items = aggregateIngredients([
    contribution('', '1'),
    contribution('   ', '2'),
    contribution('Farina', '200 g'),
  ]);
  expect(items.map(item => item.id)).toEqual(['farin']);
});
```
Red if the `if (!key) continue;` line is removed (result `['', 'farin']`, measured in § 4.7).

`src/lib/utils/ingredient-matching.test.ts`, in the `matchIngredientToPantry` describe:
```ts
it('never matches a blank name, not even a pantry entry without a name', () => {
  const blank = pantryItem({ name: '  ', aliases: [''], qty: 5 });
  expect(matchIngredientToPantry('', [blank])).toEqual({ item: null, suggestions: [] });
  expect(matchIngredientToPantry('   ', [blank])).toEqual({ item: null, suggestions: [] });
});
```
Red if `if (!key) return { item: null, suggestions: [] };` (`ingredient-matching.ts:87`) is removed (exact match on
the blank entry).

`src/lib/utils/pantry-deduction.test.ts`:
```ts
it('proposes nothing for an ingredient without a name', () => {
  const blank = pantryItem({ name: '  ', qty: 500, unit: 'g' });
  expect(computePantryDeductions([ingredient('', '100 g')], 4, 4, [blank])).toEqual([]);
});
```
Red with the same mutation (a `proposed` row on the blank entry appears).

`src/lib/utils/shopping-state.test.ts` (file of specs 06/07):
```ts
it('never copies an ingredient without a name into a group', () => {
  const { list } = upsertAdHocRecipeGroup(
    [],
    {
      id: 'r1',
      title: 'Torta fenicottero',
      ingredients: [
        { id: 'a', name: '', quantity: '1' },
        { id: 'b', name: '   ', quantity: '' },
        { id: 'd', name: '\u0301', quantity: '1' }, // a combining mark alone: trim() keeps it, its key is ''
        { id: 'c', name: 'Pane fenicottero', quantity: '1' },
      ],
    },
    { now: 0, newId: () => 'x' }
  );
  expect(list[0].items.map(item => item.name)).toEqual(['Pane fenicottero']);
});

it('drops a stored item without a name when the group is refreshed', () => {
  const stored: AdHocShoppingRecipe = {
    id: 'g1',
    recipeId: 'r1',
    recipeTitle: 'Torta fenicottero',
    addedAt: 0,
    items: [
      { id: 'old-blank', name: '', quantity: '1', checked: false },
      { id: 'old-pane', name: 'Pane fenicottero', quantity: '1', checked: true },
    ],
  };
  const { list, result } = upsertAdHocRecipeGroup(
    [stored],
    {
      id: 'r1',
      title: 'Torta fenicottero',
      ingredients: [
        { id: 'a', name: '', quantity: '1' },
        { id: 'c', name: 'Pane fenicottero', quantity: '1' },
      ],
    },
    { now: 1, newId: () => 'x' }
  );
  expect(result).toBe('updated');
  expect(list[0].items.map(item => [item.id, item.name, item.checked])).toEqual([
    ['old-pane', 'Pane fenicottero', true],
  ]);
});

it('still adds a group when no ingredient has a name', () => {
  const { list, result } = upsertAdHocRecipeGroup(
    [],
    { id: 'r2', title: 'Ricetta vuota', ingredients: [{ id: 'a', name: '  ', quantity: '1' }] },
    { now: 0, newId: () => 'x' }
  );
  expect(result).toBe('added');
  expect(list).toHaveLength(1);
  expect(list[0].items).toEqual([]);
});
```
- «never copies an ingredient without a name into a group» — red if the
  `canonicalIngredientKey(ingredient.name) !== ''` condition is removed, or goes back to spec 15's
  `ingredient.name.trim() !== ''` (the combining-mark row is copied). Spec 15's own case on the nameless
  row stays in the file, green.
- «drops a stored item without a name when the group is refreshed» — red with the same mutation: the fresh
  blank item inherits `old-blank` (same key `''`, same quantity) and stays.
- «still adds a group when no ingredient has a name» — red if an early return skips the group when `fresh` is
  empty (decision 8).
`AdHocShoppingRecipe` is imported from `@/types` (`src/types/index.ts:619-625`).

### 6.3 Component — `src/components/shopping-list/DepartmentSection.test.tsx` (edit)

New `describe('DepartmentSection move action')`, reusing `makeRow`/`makeSection` (`:28-44`) and rendering with
an `onMove` spy:
- «should not offer the move on a row without a name» — `makeRow({ name: '', canonicalKey: '', source:
  'fallback' })` → `screen.queryByRole('button', { name: /in un altro reparto/ })` is `null`.
  Red if `canMoveRow` drops `row.canonicalKey !== ''`.
- «should offer the move on a named row classified by the dictionary» — `makeRow({ name: 'Farina', canonicalKey:
  'farin', source: 'dictionary' })` → click the button `Sposta Farina in un altro reparto` → `onMove` called once
  with `(row, 'pasta-cereali')`. Red if the guard is written as `row.canonicalKey === ''` or `canMoveRow`
  returns false for every row (positive control).
- «should not offer the move on a row classified by its pantry entry» — `makeRow()` (default `source:
  'pantry'`) → no button. Red if the `source !== 'pantry'` half is lost while refactoring into `canMoveRow`.

### 6.4 Not written (no possible red)
- A test of `setDepartmentOverride('')`: spec 07 owns it (`department-overrides.test.ts` › «rejects an empty key
  without writing»). Duplicating it here adds no red.
- A test that the WARNING text exists: a comment cannot be tested. AC12 is closed by the guided phase.

### 6.5 E2E — tightened assertions (existing files, `e2e/support/backend.ts` unchanged)
- `e2e/plan-shopping.spec.ts` › «should persist a check mark on the plan and keep it after a reload» (`:46-61`):
  the poll on `shoppingCheckedIds` asserts the exact array, not the length:
  ```ts
  await expect
    .poll(async () => (await db.doc(`meal_plans/${planId}`).get()).get('shoppingCheckedIds') ?? [])
    .toEqual(['farin']);
  ```
  The seeded ingredient is `farina` (`:26`). Red if the live key changes for it (e.g. a stemmer that keeps
  the final vowel stores `farina`), or if the id stops being the key's slug.
- `e2e/shopping-companions.spec.ts` (spec 07) › «should add a department override without touching the other
  keys»: the two polls assert the map exactly:
  first `{ 'ornitorinc pelat': 'spezie' }`, then
  `{ 'ornitorinc pelat': 'spezie', fenicotter: 'verdura', pangolin: 'legumi' }`.
  Keys computed with the v1 rules: «ornitorinco pelato» → `ornitorinc pelat`; «pangolino» → `pangolin`. The
  admin-written `fenicotter` is a literal of the test. Red if the key written by «Sposta» stops being the v1 key
  of the row's name.
Both stay in their file's throwaway user. Spec 19 rewrites both literals for v2: that is the point (§ 11).

### 6.6 Gates
`node ~/.claude/processi-collaudo.mjs` (zero) → `npx tsc --noEmit` → `npm run test` → `npx next build --webpack`
→ `npm run test:e2e` last, when no file is left to change.

---

## 7. Guided verification

Fixtures: a throwaway script in `e2e/scratch/` (gitignored) on the emulators (`npm run emulators`). It creates
the user `collaudo-chiave@example.test` with a local throwaway password. It seeds:
- the recipe «Torta fenicottero» (servings 2), with ingredients `{ name: '', quantity: '1' }`,
  `{ name: 'farina ornitorinco', quantity: '200 g' }`, `{ name: 'Pesche', quantity: '1 kg' }`,
  `{ name: 'Pesce', quantity: '500 g' }`;
- a plan for the current week with that recipe on Monday lunch, `servingsPlanned: 2`;
- an ad-hoc group «Pane pangolino» (its own `recipeId: 'r-pangolino'`, not the recipe above) with two items: `{ name: '', quantity: '1', checked: false }` and
  `{ name: 'Pane pangolino', quantity: '1', checked: false }`. This is a legacy blank item, written directly.

**A — Invarianza.** Expected before running: the Jest files of § 6 green; `npm run test:e2e -- --dev
e2e/plan-shopping.spec.ts` and `-- --dev e2e/shopping-companions.spec.ts` green. On the fixture plan the list
has exactly 2 plan rows, «farina ornitorinco» and one merged «Pesche/Pesce» row with quantity «1,5 kg»: the v1
key still merges them (`pesc`). This spec does not fix the merge (spec 19). Checked by script: the rows'
`ShoppingItem.id` are `farin-ornitorinc` and `pesc`.

**B — Cambio di contesto.** Expected, same script and browser: (1) «Per ricetta»: the same 2 plan rows and
2 ad-hoc rows, no move button anywhere (that view has none); back to «Per reparto»: the state of C2.
(2) The next week (no plan): only the ad-hoc group, 2 rows; the stored blank item is shown, without a move
button; no plan row. (3) A second fixture user whose recipe has only named ingredients: the list's rows and
ids are the ones `aggregateIngredients` gives at de6e64a for the same contributions (computed in node).

**C — Comportamento nuovo.** Script with a real browser (Playwright, signed in as the fixture user), outcomes
read from Firestore:
1. Expected: no plan row without a name. The script counts the list checkboxes: 2 plan rows plus 2 ad-hoc rows.
   The blank plan ingredient makes no row; the stored blank ad-hoc item stays.
2. Expected: in «Per reparto», the button `Sposta Pane pangolino in un altro reparto` exists, and the blank ad-hoc
   row has no move button (`getByRole('button', { name: /^Sposta\s+in un altro reparto$/ })` count 0).
3. Expected: checking «farina ornitorinco» → poll `meal_plans/{id}.shoppingCheckedIds` equals
   `['farin-ornitorinc']`.
4. Expected: «Voglio preparare questo» on «Torta fenicottero» from the recipe page (spec 07's button) → poll
   `users/{uid}.adHocShoppingRecipes`: the new group has 3 items (`farina ornitorinco`, `Pesche`, `Pesce`), none
   with an empty name.
5. Expected: `grep -c "versioned persisted format"` returns 2 in `src/lib/utils/ingredient-aggregator.ts` (the
   WARNING line and its guide pointer) and at least 1 in `doc/guide/pantry-matching.md` and `CLAUDE.md`; read by
   eye, the WARNING names the three stored formats (aliases, override keys, shopping list ids with their
   localStorage copy) and the derived-at-load keys (AC12).

**D — Sotto la UI.** Expected, Admin SDK reads after C: `meal_plans/{id}.shoppingCheckedIds` is exactly
`['farin-ornitorinc']`; after the script moves «Pane pangolino» to another department,
`users/{uid}.ingredientDepartmentOverrides` has the single key `pan pangolin` (equal to
`canonicalIngredientKeyV1('Pane pangolino')` computed in node) and no `''` key; the legacy ad-hoc group
«Pane pangolino» still holds its stored blank item (nothing is cleaned on read); the group created at C4
holds none.

**E — Casi negativi.** Expected: (1) `setDepartmentOverride(uid, '', 'frutta')` called through the client
SDK as the fixture user rejects with «Empty canonical key» (spec 07) and the profile's `updateTime` is
unchanged. (2) The intruder's `readStatusAs` on `users/<fixture uid>` → 403, the owner's → 200 (the
override map stays owner-only). (3) The tripwire goes red when it must: with the live stemmer changed in
the working tree so that `finocchi` gives `finocch`, `npx jest src/lib/utils/ingredient-key-v1.test.ts`
fails in «live ingredient key is still v1» and passes in «ingredient key v1 (frozen)»; the change is
reverted and the file is green again before any other step.

**F — Giro guidato** (one item, at the owner's go, before the commit). `node scripts/collaudo-finestre.mjs` with
the fixture user's throwaway credentials and `--url=/lista-spesa`, at the phone viewport 390×844. The window
opens already signed in, in «Per reparto». No click and no credential is dictated to the owner.
- Look at «Altro»: the row without a name has no folder icon; «Pane pangolino» and the other named rows have
  it. Bug: an icon on the nameless row, or a named row without it.
Not covered by the tour: the golden literals, the stored ids and keys (phases A and C), and the desktop
layout (the component is the same).

**G — Ripristino.** The script deletes the fixture user and its documents. The helper closes its windows by
the root (count zero). The scratch script is deleted. `node ~/.claude/processi-collaudo.mjs` returns zero.
Emulators stopped. The outcome is one line in CLAUDE.md «Guided tests closed» (the oldest of the eight
lines leaves it) and the full record in `doc/guide/guided-testing.md` (§ 9).

---

## 8. Rollout

- Firestore rules and indexes: none.
- Environment variables: none.
- Order: code only. No deploy step precedes or follows it.
- Steps only the owner can do: none beyond approving the commit after the tour.
- The measure that closes: CI and the gates of § 6.6 green, with `ingredient-key-v1.test.ts` among the Jest
  files. The first proof that the guard works comes with spec 19: its change must turn the tripwire block red;
  spec 19 then deletes that block and puts the v2 golden in its own `ingredient-key.test.ts`.

---

## 9. Documentation

| Document | Change | Chars |
|---|---|---|
| `src/lib/utils/ingredient-aggregator.ts` | WARNING `:272-273` rewritten (§ 4.3); blank-guard comment; one line on `toSlug` | +650 / −150 |
| `doc/guide/pantry-matching.md` | Starting from the text specs 06, 07, 10, 15 and 16 leave (06/07 edit «Override writes» and «Out of scope», 10 rewrites :117-120 and :137-138, edits the `CookableSuggestions` clause of «Out of scope», adds the «Pantry page» section, rows to «Where it lives» and the tests list, 15 adds one sentence on nameless rows, 16 the table row `:13`, «Contract» and «Stock comparison»; none touches `:53-62`). § «Alias keys are a persisted format» (`:53-62`) becomes «Ingredient keys are a versioned persisted format»: the four formats of § 4.1, the rule «a change = a frozen copy of the outgoing version (`ingredient-key-v1.ts`) + its golden test + a lazy dual read of every stored format; no batch migration», the tripwire test named. It states that the «don't change canonicalIngredientKey» constraint now means «don't change it without that procedure». The alias paragraph (permanent, no management UI, `arrayUnion`) stays. «Where it lives» table, as spec 10 leaves it: one row for `ingredient-key-v1.ts`. Tests list, as spec 10 leaves it: add `ingredient-key-v1.test.ts`. «Trivial ingredients» (`:73-79`): «at copy time in `addRecipeToAdHocShoppingList`» becomes «at copy time in `upsertAdHocRecipeGroup`» (the function spec 07 moves the copy into), and spec 15's sentence on nameless rows is replaced by: «A blank name has no key: it never makes a list row or an ad-hoc item, and «Sposta» is not offered on a stored blank item; a refresh of the group drops it.» (decision 10). The stem-collision paragraph (`:171-177`) stays: spec 19 rewrites it. | net +730 (+1.300 / −570) |
| `CLAUDE.md` | Outside the two capped blocks: «Pantry matching» bullet `:142` (141 characters today; specs 10 and 16 add their own bullets there and leave `:142` as it is) rewritten to: «Ingredient keys are a versioned persisted format: `PantryItem.aliases`, the keys of `ingredientDepartmentOverrides` and the shopping list ids (`shoppingCheckedIds`/`shoppingPantryIncludedIds`, localStorage) store `canonicalIngredientKey()` or its slug. A change needs a frozen copy (`ingredient-key-v1.ts`), its golden test and a lazy dual read; keys derived at load follow by themselves. Write aliases only with `addPantryItemAlias()` (`arrayUnion`)» (453 characters, measured). The names of the derived-at-load sets live in the WARNING and in the guide, not here. «Recent Changes»: this spec's entry (about 500 characters) replaces the previous spec's; nothing is summed. «Guided tests closed»: one line added, the oldest of the eight removed (its record stays in `doc/guide/guided-testing.md`). | net +312 outside the two blocks (≤ 450); about ±0 in «Guided tests closed» |
| `doc/guide/guided-testing.md` | The closed-test record of this spec's guided phases (A-G of § 7: fixtures, outcomes, what the tour did not cover). | +600 |
| `src/types/index.ts` | `:41` comment: «… Key = canonicalIngredientKey(name): a persisted format (see the WARNING on canonicalIngredientKey)». `:533` and `:541`: «ids are ShoppingItem.id (slug of the canonical key): a persisted format». | +200 |
| `src/types/pantry.ts` | `:15-19` comment: add «a persisted format, see the WARNING on canonicalIngredientKey». | +70 |
| `DepartmentSection.tsx` | `onMove` prop comment + `canMoveRow` doc (§ 4.5) | +300 |
| `Draft Release Temp.md` | One line under fixes, in the file's language (English): «An ingredient left without a name no longer shows up as an empty row in the shopping list, and is no longer copied into "Voglio preparare questo"». | +150 |
| `AGENTS.md` | No change: the rule lives in the domain guide and CLAUDE.md. Adds 0, removes 0. | 0 |
| `WORKFLOW.md` § 3, README, SETUP, DESIGN | No change. | 0 |

---

## 10. Out of scope

| Deferred | Heir |
|---|---|
| Key v2 (`STEM_EXCEPTIONS`, `-cchio`/`-cia` rules, punctuation and `d'`), dual read of aliases and overrides through `canonicalIngredientKeyV1`/`V1_AMBIGUOUS_KEYS`, `shoppingItemId` with the `k2-` prefix, `legacyShoppingIdsByItemId`, `isPlanItemChecked`/`isPlanItemPantryIncluded`, the dictionary rewrite, stopword `d` | spec 19 canonical-key-v2 |
| The slug collision «Olio E.V.O.»/«olio evo» → same id `oli-evo` (G3-g3-persisted-canonical-key-formats-4, pinned as a literal here) | spec 19 (`shoppingItemId` becomes injective) |
| Deleting the tripwire block (the v2 golden goes to `ingredient-key.test.ts`) and rewriting the two E2E literals to v2 | spec 19 |
| Custom item with a punctuation-only name: under v2 its key is `''` and `handleAddCustom` (`lista-spesa/page.tsx:85-97`) must skip the override | spec 19 |
| Live measurement on the mirror (stored aliases/overrides on `pesc`/`gran`/`polp`, checked ids that change) | spec 19 (guided phase) |
| Nearest-entry department fallback; trivial items with notes in parentheses | spec 20 department-fallback-trivial-notes |
| Dropping blank rows when the recipe form saves; skipping blank names in `buildContributions` | spec 15 recipe-form-state (lands before this spec) |
| Empty-key rejection in `setDepartmentOverride` | spec 07 shopping-persistence-companions (lands before this spec) |
| Removing stored blank ad-hoc items | none by decision 3: the user removes the row, or a refresh of the group drops it; no batch cleanup |

---

## 11. Contracts and files

Contracts created (shared):
- `canonicalIngredientKeyV1(name: string): string` — `src/lib/utils/ingredient-key-v1.ts` (new, FROZEN)
- `toSlugV1(key: string): string` — same file
- `V1_AMBIGUOUS_KEYS: ReadonlySet<string>` — same file, value `{'pesc','gran','polp'}`

- `canMoveRow(row: DepartmentRow): boolean` — `src/components/shopping-list/DepartmentSection.tsx` (new,
  module-level, not exported; spec 19 relies on its rule «a `''` key hides «Sposta»», decision 9)

Created, not shared: `singularizeWordV1(word: string): string` (same file; pinned by the golden test).

Contracts used:
- `canonicalIngredientKey(name: string): string` — `src/lib/utils/ingredient-aggregator.ts`, re-exported by
  `ingredient-matching.ts` (existing; name and signature kept by spec 19, which changes its semantics to v2).
- `setDepartmentOverride(userId: string, canonicalKey: string, departmentId: string): Promise<void>` — spec 07
  (throws on `''`).
- `upsertAdHocRecipeGroup(list, recipe, deps): AdHocUpsertResult` — spec 07, `src/lib/utils/shopping-state.ts`.
- `matchIngredientToPantry`, `classifyIngredientDepartment`, `aggregateIngredients` — existing, unchanged
  signatures.

Note for spec 19 (no contract changes here): the tripwire block in `ingredient-key-v1.test.ts` and the two E2E
literals (`['farin']`, the override map) go red with v2 by design. Spec 19 deletes the tripwire block, puts the
v2 golden in `ingredient-key.test.ts` and rewrites the two E2E literals; the first block (frozen v1) stays
untouched forever.

Files touched:
- `src/lib/utils/ingredient-key-v1.ts` (new), `src/lib/utils/ingredient-key-v1.test.ts` (new)
- `src/lib/utils/ingredient-aggregator.ts`, `src/lib/utils/ingredient-aggregator.test.ts`
- `src/lib/utils/shopping-state.ts`, `src/lib/utils/shopping-state.test.ts`
- `src/lib/utils/ingredient-matching.test.ts`, `src/lib/utils/pantry-deduction.test.ts`
- `src/components/shopping-list/DepartmentSection.tsx`, `src/components/shopping-list/DepartmentSection.test.tsx`
- `src/types/index.ts`, `src/types/pantry.ts` (comments)
- `e2e/plan-shopping.spec.ts`, `e2e/shopping-companions.spec.ts`
- `doc/guide/pantry-matching.md`, `doc/guide/guided-testing.md`, `CLAUDE.md`, `Draft Release Temp.md`

---

## 12. Size and model

- Size: **S** — one new 60-line frozen module, one golden test, three one-line guards, documentation.
- Model: **Opus 5.5 · medium**. By the rubric, a spec that creates a shared contract goes to Opus even when
  small. `ingredient-key-v1.ts` is read by spec 19 for every stored alias, override and checked id, so the frozen
  copy must be byte-exact and the golden table generated, not typed. Medium is enough: there is no design choice
  left open, and every criterion has a test.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **S**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/18-canonical-key-guards.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/18-canonical-key-guards.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 18 nella tabella dell'indice passano a «implemented <data>»
```
