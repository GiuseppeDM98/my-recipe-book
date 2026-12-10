# 22 — Cooking target: which meal is being cooked, for how many people, and the cooked mark

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 06, 07, 08, 09, 12, 21 · **Size**: L · **Model**: Opus 5.5 · medium

Line numbers: commit de6e64a, 2026-12-10. Code that earlier specs of the series
change is named by its contract (spec number in this spec only, never in code, comments or test
names). Starting point of the implementation: the code left by specs 01-21.

Second of three specs on «cooked and stock»: this one is the cooking target, the cooked-mark keys
and `personsForPart`. The transactional stock and `finalizeCookingTx` are spec 21; the stock
allocation across rows and the «already added» memory are spec 23.

## 1. The problem today

### G4-g4-plan-servings-to-cooking-handoff-1 — severity: medium (audit «alta», verified down)

- Files: `src/components/meal-planner/MealSlotCell.tsx:250-261` (link `:253`),
  `src/components/meal-planner/MealSlotEditorSheet.tsx:319-327` (link `:321`),
  `src/app/(dashboard)/ricette/[id]/page.tsx:73-75` (link `:74`),
  `src/app/(dashboard)/ricette/[id]/cooking/page.tsx`, `CookingModePage` → `initSession` `:152-179`,
  `handleFinishCooking` `:307-322`.
- Today: the planner links carry nothing (`href={`/ricette/${slot.existingRecipeId}`}`), the recipe
  page links to `/ricette/${id}/cooking` with nothing, and no file of `src` reads the query string
  (grep `useSearchParams|location.search` in `src`: no hit). Setup proposes
  `const defaultServings = recipe.servings || 4;` (`:157`). The shopping list scaled the same meal to
  `servingsPlanned` (`ingredient-aggregator.ts:100-111`).
- Concrete case: recipe for 4 (pasta 320 g), slot `servingsPlanned: 6`. The list asks 480 g; the
  user buys and loads 480 g. From «Vai alla ricetta» → «Modalità Cottura» the stepper says 4; if
  the user starts without touching it, `computePantryDeductions(…, recipe.servings || 4, servings, …)`
  (`:313`) proposes 320 g: 160 g of phantom stock stay. A slot for 2 does the opposite and eats stock
  meant for other meals.
- Verified correction kept: the stepper (`:463`) and the editable deduction rows let the user fix
  it; the defect is a wrong default, not a forced base.

### G4-g4-plan-servings-to-cooking-handoff-2 — severity: low

- File: `MealSlotEditorSheet.tsx`, variant list `:410-476`; title is a plain `<p>` (`:441-443`);
  row actions are only «Modifica» (`:453-463`) and remove (`:464-471`). `MealSlotCell` renders
  `VariantChips` (`:35-61`), quiet and non-interactive by design (comment `:27-34`).
- Today: a variant recipe has no «Vai alla ricetta» anywhere. Case: slot for 6, variant minestrone
  (recipe for 4, verdure 800 g) for 2 members: the list buys 400 g
  (`ingredient-aggregator.ts:129-136`); cooked from the cookbook, setup proposes 4 people and the
  deduction proposes 800 g, clamped to stock: it erases the 400 g bought plus 400 g of other stock.

### G4-g4-week-list-ignores-cooked-meals-1 — severity: high

- Files: `src/lib/utils/ingredient-aggregator.ts`, `buildContributions` `:84-147`;
  `src/lib/hooks/useShoppingList.ts` queryFn `:175-191`, `pantryInfoById` `:541-556`,
  `pantryOwnedIds` `:563-576`, `progress` `:581-599`; types `CookingSession` `src/types/index.ts:317-334`,
  `MealSlot` `:476-499`, `MealPlan` `:516-544`.
- Today: every slot of the week contributes (`for (const slot of plan.slots)`, no filter), and the
  whole-week need is compared with the CURRENT stock, which «Termina cottura» already reduced. No
  type links a session to a slot.
- Concrete case (verified with the audit's script): Monday «Pane» (Farina 500 g, Uova 2), Friday
  «Torta» (farina 500 g), legacy slots. List: farina 1 kg, uova 2; pantry 1 kg + 2 pz → both «Hai già
  in casa». Monday's cooking deducts 500 g and 2 pz. Monday evening farina shows «mancano 500 g»
  and uova lose every pantry info: both leave «Hai già in casa». Checked rows come back checked
  (misleading badge); rows never checked come back as things to buy.

### G4-g4-week-list-ignores-cooked-meals-3 — severity: medium

- Files: `cooking/page.tsx`, `finalizeCooking` `:339-391` (writes pantry, `pantryDeducted`, history,
  session delete; invalidates only `pantryQueryKey` `:366` and `['cookingSessions', uid]` `:378`);
  `useShoppingList.ts:541-576`; `ShoppingListContent.tsx:214-223`; `AdHocRecipeGroup.tsx:39-44`.
- Today: a «Voglio preparare questo» group has no link to cooking. After cooking with deduction its
  items are re-classified on the reduced stock and reappear, often still checked, and re-enter
  `checkedForPantry`: a second «Aggiungi alla dispensa» adds back a purchase already recorded and
  already used. The group stays until removed by hand.

---

## 2. Goal and acceptance criteria

- **AC1** — `personsForPart(slot, part)` returns base = `servingsPlanned − Σ` planned variants'
  members clamped to 0, variant = its members, `null` on a legacy base or an unknown/corrupt
  variant. `buildContributions` takes its base people from it; legacy quantities stay byte for byte.
  Closed by: Jest `meal-plan-slots.test.ts` «should count the base people net of planned variants…»
  and the existing `legacy invariant` tests in `ingredient-aggregator.test.ts` (unchanged, green).
- **AC2** — Each contribution carries `targetKey = "day|meal|part|recipeId"`; the literal format is
  pinned. Closed by: Jest «should key each contribution by day, meal, part and recipe».
- **AC3** — The planner's «Vai alla ricetta» (cell and editor) carries
  `?piano=&giorno=&pasto=&parte=base`; the editor shows a «Vai alla ricetta» per variant whose recipe
  exists, `parte=<variant id>`; the recipe page forwards those four keys to cooking mode, and
  «Indietro» from cooking setup hands them back to the recipe page. Closed by: component tests on
  `MealSlotCell` / `MealSlotEditorSheet` hrefs; E2E E1 (navigation by clicks, «Indietro» included).
- **AC4** — Without a session, cooking setup shows «Per quale pasto?» when the recipe is a candidate
  (uncooked meal of the plan named by the link, else of the current week, or an open ad-hoc group),
  plus «Fuori dal piano». Preselected: from a planner link, the linked meal if still a candidate,
  else none; from the cookbook, the single candidate, else none. Choosing
  a meal sets the stepper to its people (none for legacy slot / ad-hoc / «Fuori dal piano» →
  `recipe.servings || 4`). A resumed session never shows the picker. Setup reads that do not settle
  in 5 s leave the picker hidden and «Avvia modalità cottura» enabled. Closed by: Jest
  `cooking-targets.test.ts` (test 42 for the time limit); component test `cooking-target-picker.test.tsx`; E2E E1 (Firestore:
  `cooking_sessions/{id}.servings === 1`, `targets` = the variant target) and E2 (picker, then
  `targets` = Monday base).
- **AC5** — `createCookingSession` persists `targets: CookingTarget[]` or `null`, never `undefined`.
  Closed by: Jest `cooking-sessions.test.ts` «should store null targets when cooking outside the
  plan»; E2E E1/E2 assert the field.
- **AC6** — On «Termina cottura» with result `'done'`: an ad-hoc target's group gets `cookedAt`
  inside the closing transaction (only the same group: `id` and `addedAt` equal, not already
  cooked); slot targets are added to `meal_plans/{planId}.cookedSlotKeys` with `arrayUnion` after the
  commit, best effort; `'already-finished'` writes no mark. Closed by: Jest `cooking-finalize.test.ts`
  (four cases, § 6.2); E2E E1 (`cookedSlotKeys` = `['0|pranzo|<variantId>|<zuppaId>']`), E4
  (`adHocShoppingRecipes[0].cookedAt` is a number).
- **AC7** — The list compares each plan row with the pantry on its pending quantity (meals not
  cooked); a row whose meals are all cooked leaves list, progress, «Hai già in casa» and «Aggiungi
  alla dispensa» and shows in the closed section «Già cucinato» at the bottom. A partly cooked row
  parked in «Hai già in casa» shows its pending quantity, and «Aggiungi alla dispensa» prefills the
  pending quantity. A plan without marks gives exactly today's list. Closed by: Jest `aggregatePendingNeeds` tests; hook test
  `useShoppingList.test.tsx` and `ShoppingListContent.test.tsx` test 43 (§ 6.3); E2E E2 (stock 500 g + Monday cooked → farina in «Hai già in
  casa» with «In dispensa: 500 g») and E3 («Già cucinato», no checkbox).
- **AC8** — A cooked ad-hoc group renders closed: title, «Cucinata il <giorno mese>», «Togli dalla
  lista» (one tap, no dialog, removes the group); its items are out of progress, pantry info,
  department view and batch. Re-adding the recipe restarts the group fresh. Closed by: Jest
  `shopping-state.test.ts`; component test `AdHocRecipeGroup.test.tsx`; E2E E4 (group gone from
  Firestore after the tap).
- **AC9** — «Sostituisci piano» resets `cookedSlotKeys` to `[]`; a copy never carries it. Closed by:
  Jest `buildPlanReplacement` key-set test (extended) and a `buildPlanCopy` test.

---

## 3. Decisions

Owner (2026-12-10, the series index § 4):
- **D55** — cooking started from the cookbook with the recipe in the plan: «chiede "Per quale pasto?"
  con un tocco (pasti della settimana, "Voglio preparare questo", "Fuori dal piano")».
- **D57** — «gruppo ad-hoc cucinato: si chiude in "Cucinata il…" con "Togli dalla lista"».
- **D58** — «ingredienti di soli pasti già cucinati: sezione chiusa "Già cucinato" in fondo».
- **D59** — aggregation fixes apply to old lists too; «l'invariante legacy resta sullo SCALING, non
  sulla somma». Here: the pending sum reuses `aggregateIngredients` as it stands after spec 16.
- **D44** — two phones on the plan: «Unire da sole». Here: marks are written with `arrayUnion`.
- **D61** (2026-12-10) — real Anthropic calls for the guided tests: 15, all to specs 01-03. This spec
  touches no AI route and makes none.
- Adopted by the planner (reversible, in the series index § 4): «link alla ricetta delle varianti solo nella
  finestra di modifica del pasto» — the cell stays quiet.

Adopted in this spec (reversible, with the reason):
1. **The ad-hoc cooked mark is a field on the group, `AdHocShoppingRecipe.cookedAt?: number | null`,
   written in the closing transaction** — not the `users/{uid}.adHocCookedKeys` array of the first draft, made of
   `"groupId|addedAt"`. Reasons: D57 shows a date and the key array has none; the list already reads
   the groups, a separate field would cost one more `users/{uid}` read per list opening; removing the
   group removes the mark (no orphan keys); since spec 06 every ad-hoc write is a transaction on a
   fresh read, so a group field is no longer exposed to a cached rewrite (the first draft's reason for a
   separate field). `upsertAdHocRecipeGroup` (spec 07) already rebuilds group fields explicitly, which
   is where a refresh decides. Explicit contract change, § 11.
2. **Only the same group is marked**: `id` and `addedAt` as at cooking start, and not yet cooked (the
   first date wins). Re-adding the recipe during cooking is a new intention and stays open.
3. **A cooked group re-added from the recipe page restarts fresh** (same id and position, new
   `addedAt`, no `cookedAt`, items unchecked, result `'added'`), and the recipe page treats a cooked
   group as absent (label «Voglio preparare questo», no refresh dialog). Reason: carrying check marks
   would claim purchases already used.
4. **Preselection**: from a planner link, the linked meal if still a candidate, otherwise nothing
   (a link to a meal already cooked never falls back to another meal, even when only one is left);
   from the cookbook, the only candidate, otherwise nothing («Fuori dal piano» pressed). Reason: a
   wrong mark hides a need from the list, no mark leaves today's list (the safe failure).
5. **Candidates from the cookbook entry = the current week only** (`getMealPlanByWeek(uid,
   getCurrentWeekMonday())`); from a planner link = that plan (another week included). Reason: one
   read, and «Per quale pasto?» in D55 speaks of «pasti della settimana».
6. **The query string is read with `window.location.search` inside effects, not `useSearchParams`.**
   Reason: the value is read once on the client; no Suspense boundary and no prerender question for
   the build (`node_modules/next/dist/docs/01-app/03-api-reference/04-functions/use-search-params.md:80-90,
   182-184`). The App Router writes the URL in `useInsertionEffect` (`node_modules/next/dist/client/components/app-router.js:73-74`),
   before the page's effects run.
7. **The plan mark does not touch `updatedAt`.** Reason: it is not an edit of the plan; `updatedAt`
   orders plans of a week (spec 08) and drives spec 09's remote-change detection.
8. **«Togli dalla lista» skips `ConfirmDialog`** — a second deliberate exception next to the
   planner's single-slot edits: the dish is cooked and the group is rebuilt with one tap from the
   recipe page. CLAUDE.md «Confirmations» updated.
9. **The picker is a list of toggle buttons (`aria-pressed`)**, not `role="radio"`: no roving
   tabindex to maintain, every row is a 44 px target.
10. **Marks are never removed in this spec.** A slot cleared and refilled with the same recipe on
    the same meal of the same week gets its old mark back (the key is identical). Rare and visible
    (the rows sit in «Già cucinato»); the un-mark gesture belongs with the mark in the cell (§ 10).
11. **«Già cucinato» rows show name, the week's quantity and the recipe titles**, no checkbox, no
    action: nothing is left to buy.

Reversed earlier: none for this area. (D22 → D46 concerns the recipe form.)

---

## 4. The solution

No migration, no Firestore rule, no index, no environment variable. New fields are optional and read
lazily: absent = no mark, no target. `null` or omitted, never `undefined`.

### 4.1 Schema — `src/types/index.ts`

- New, after `CookingHistoryEntry` (`:343-351`):
  ```ts
  /**
   * The meal a cooking session is for. 'slot': one part of a plan slot (part = 'base' or a
   * variant id). 'adhoc': a «Voglio preparare questo» group as it was when cooking started.
   * An array on the session so a later batch cooking can name several meals.
   */
  export type CookingTarget =
    | { kind: 'slot'; planId: string; dayIndex: number; mealType: MealType; part: 'base' | string; recipeId: string }
    | { kind: 'adhoc'; groupId: string; groupAddedAt: number; recipeId: string };
  ```
- `CookingSession` (`:317-334`): `targets?: CookingTarget[] | null;` — absent/`null` = outside the plan.
- `MealPlan` (`:516-544`): `cookedSlotKeys?: string[] | null;` — doc: «Meal parts already cooked,
  `slotTargetKey()` format (persisted). Written only with `arrayUnion` by `markMealPlanSlotsCooked`;
  reset by «Sostituisci»; never copied. Cooked = the need left the pantry at "Termina cottura", not
  "eaten".»
- `AdHocShoppingRecipe` (`:619-625`): `cookedAt?: number | null;` — «`Date.now()` when a cooking for
  THIS group ended. Absent = open. Written only by the closing transaction; a refresh drops it.»
- The comment on `CookingSession.pantryDeducted` is spec 21's; not touched here.

### 4.2 Pure — `src/lib/utils/meal-plan-slots.ts` (additions, run in the planning session)

```ts
/**
 * The variants that feed somebody: a cookbook recipe and at least one member. Corrupt
 * variants (no recipe, no members) are ignored BEFORE counting people, otherwise they
 * would take servings away from the base and feed nobody. The one filter shared by the
 * shopping list, the people handed to cooking mode and the cooking target picker.
 */
export function plannedVariants(slot: MealSlot): MealSlotVariant[] {
  return (slot.variants ?? []).filter(
    variant => variant.existingRecipeId && variant.memberIds.length > 0
  );
}

/**
 * People one part of a slot is cooked for.
 *
 * - 'base': servingsPlanned − the people of the planned variants, clamped to 0. null on a
 *   legacy slot (servingsPlanned == null): it has no people count, its quantities are
 *   used as written (the legacy invariant) and cooking keeps the recipe's own servings.
 *   0 = the variants cover everyone, the base dish is not cooked.
 * - a variant id: that variant's members (also on a legacy slot — a variant is by
 *   definition a meal for N people). null when the id is not a planned variant.
 */
export function personsForPart(slot: MealSlot, part: 'base' | string): number | null {
  const variants = plannedVariants(slot);
  if (part === 'base') {
    if (slot.servingsPlanned == null) return null;
    const variantPersons = variants.reduce((sum, variant) => sum + variant.memberIds.length, 0);
    return Math.max(0, slot.servingsPlanned - variantPersons);
  }
  const variant = variants.find(candidate => candidate.id === part);
  return variant ? variant.memberIds.length : null;
}

/**
 * Key of one cooked meal part, stored in MealPlan.cookedSlotKeys:
 * "dayIndex|mealType|part|recipeId", part = 'base' or the variant id.
 *
 * PERSISTED FORMAT — changing it orphans every mark already written (same warning as
 * PantryItem.aliases). The recipe is part of the key on purpose: a dish swap or a ↺
 * re-roll leaves the old key inert, so the new dish is not born "cooked". An inline AI
 * recipe has no cookbook id and passes '' — it can never be cooked, so its key never
 * matches a mark.
 */
export function slotTargetKey(
  dayIndex: number,
  mealType: MealType,
  part: 'base' | string,
  recipeId: string
): string {
  return `${dayIndex}|${mealType}|${part}|${recipeId}`;
}
```

Also in this file:
- `buildPlanReplacement` (spec 08): add `cookedSlotKeys: []` to the returned object and
  `'cookedSlotKeys'` to its `Required<Pick<MealPlan, …>>`. Its doc already says «a new per-plan field
  must be reset here too».
- `buildPlanCopy`: unchanged (returns `PlanContent`, which has no `cookedSlotKeys`); its doc gains
  «Cooked marks stay with the source week».
- Header comment (`:5-18`): one line, «also the meal-part rules (planned variants, people per part,
  cooked key)».

### 4.3 Pure — `src/lib/utils/ingredient-aggregator.ts` (run in the planning session)

- Import `personsForPart, plannedVariants, slotTargetKey` from `@/lib/utils/meal-plan-slots`
  (dependency direction aggregator → meal-plan-slots; meal-plan-slots imports nothing from here).
- `IngredientContribution` (`:4-11`) gains:
  ```ts
  /**
   * The meal part this need belongs to: slotTargetKey(day, meal, part, recipeId). The
   * shopping list compares it with MealPlan.cookedSlotKeys to tell what is still to cook.
   */
  targetKey: string;
  ```
- `buildContributions` loop (`:90-144`) becomes (quantities unchanged; comment `:91-92` moves to
  `plannedVariants`):
  ```ts
  for (const slot of plan.slots) {
    // People come from personsForPart(), the rule cooking mode uses for its default too:
    // null = legacy slot, quantities as-is; 0 = variants cover everyone, the base recipe
    // is not cooked and must not enter the list.
    const basePersons = personsForPart(slot, 'base');
    const base = resolveBaseRecipe(slot, recipesById);

    if (base && basePersons !== 0) {
      const targetKey = slotTargetKey(slot.dayIndex, slot.mealType, 'base', slot.existingRecipeId ?? '');
      for (const ing of base.ingredients) {
        contributions.push({
          name: ing.name,
          quantity:
            basePersons === null
              ? ing.quantity
              : scaleQuantity(ing.quantity, base.servings, basePersons),
          section: ing.section ?? null,
          recipeTitle: base.title,
          dayIndex: slot.dayIndex,
          mealType: slot.mealType,
          targetKey,
        });
      }
    }

    // (comment :120-122 unchanged)
    for (const variant of plannedVariants(slot)) {
      const variantRecipe = recipesById.get(variant.existingRecipeId!);
      // (comment :125-126 unchanged)
      if (!variantRecipe) continue;

      const targetKey = slotTargetKey(slot.dayIndex, slot.mealType, variant.id, variantRecipe.id);
      for (const ing of variantRecipe.ingredients) {
        contributions.push({
          name: ing.name,
          quantity: scaleQuantity(ing.quantity, variantRecipe.servings || DEFAULT_RECIPE_SERVINGS, variant.memberIds.length),
          section: ing.section ?? null,
          recipeTitle: variantRecipe.title,
          dayIndex: slot.dayIndex,
          mealType: slot.mealType,
          targetKey,
        });
      }
    }
  }
  ```
- `findDeletedPlanMeals` (spec 12, same file) replaces its inline variant filter and base-people
  computation with `plannedVariants(slot)` and `personsForPart(slot, 'base')` — the constraint spec
  12 handed over; its cross-check test stays green.
- New, before the «Name normalisation» block (`:241`):
  ```ts
  /** What a list row still needs once the cooked meals are taken out. */
  export interface PendingNeed {
    /**
     * The quantity of the meals not cooked yet, merged exactly like displayQuantity.
     * Equal to displayQuantity when nothing behind the row is cooked; null when allCooked.
     */
    pendingQuantity: string | null;
    /** Every meal behind the row is cooked: the row moves to «Già cucinato». */
    allCooked: boolean;
  }

  /**
   * Splits each list row into what is still to cook and what is already cooked, keyed by
   * the row id aggregateIngredients() gives.
   *
   * The pending quantity is aggregateIngredients() run again on the contributions whose
   * targetKey is not cooked: same grouping, same trivial filter, same merge. With no cooked
   * key it is byte for byte the row's displayQuantity, so a plan without marks (every plan
   * saved before them) compares with the pantry exactly as before.
   *
   * The row keeps the week's quantity (ids and check marks unchanged): only the comparison
   * with the pantry uses pendingQuantity. "Cooked" means the need already left the pantry
   * at "Termina cottura" — not "eaten".
   */
  export function aggregatePendingNeeds(
    contributions: IngredientContribution[],
    cookedKeys: ReadonlySet<string>
  ): Map<string, PendingNeed> {
    const pendingById = new Map(
      aggregateIngredients(contributions.filter(c => !cookedKeys.has(c.targetKey))).map(
        item => [item.id, item.displayQuantity] as const
      )
    );
    const needs = new Map<string, PendingNeed>();
    for (const item of aggregateIngredients(contributions)) {
      const pendingQuantity = pendingById.get(item.id);
      needs.set(
        item.id,
        pendingQuantity === undefined
          ? { pendingQuantity: null, allCooked: true }
          : { pendingQuantity, allCooked: false }
      );
    }
    return needs;
  }
  ```
  Why two `aggregateIngredients` calls and not a parallel merge: one definition of grouping and
  merging; specs 16 (parser) and 19 (canonical key v2) change `aggregateIngredients` and the pending
  quantity follows them with no edit here.

### 4.4 Pure — `src/lib/utils/cooking-targets.ts` (new, run in the planning session)

```ts
import { AdHocShoppingRecipe, CookingTarget, MealPlan, MealType } from '@/types';
import { MEAL_LABELS, SELECTABLE_MEAL_TYPES } from '@/lib/constants/meal-types';
import { personsForPart, plannedVariants, slotTargetKey } from '@/lib/utils/meal-plan-slots';
import { isAdHocGroupCooked } from '@/lib/utils/shopping-state';

/**
 * Which meal a cooking session cooks — the link between the stove and the shopping list.
 *
 * WHY THE URL CARRIES THE SLOT, NOT THE PEOPLE:
 * the planner's «Vai alla ricetta» names the meal (plan, day, meal, part) and cooking mode
 * re-reads the plan to get the people with personsForPart(). People in the URL would go
 * stale the moment the slot is edited after the link was opened.
 *
 * WHY A PICKER WHEN COOKING STARTS FROM THE COOKBOOK:
 * the same recipe can sit in several meals of the week, with different people. The cook
 * says which one with one tap; nothing is guessed when there is more than one candidate,
 * because a wrong "cooked" mark hides a need from the shopping list, while no mark only
 * leaves the list as it was before the marks existed (the safe failure).
 */

/** One meal of a plan, as the planner names it in a link. part = 'base' or a variant id. */
export interface PlanSlotRef {
  planId: string;
  dayIndex: number;
  mealType: MealType;
  part: 'base' | string;
}

const DAY_NAMES = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];

function planSlotParams(ref: PlanSlotRef): URLSearchParams {
  return new URLSearchParams({
    piano: ref.planId,
    giorno: String(ref.dayIndex),
    pasto: ref.mealType,
    parte: ref.part,
  });
}

/** The planner's «Vai alla ricetta» for one meal part. */
export function planRecipeHref(recipeId: string, ref: PlanSlotRef): string {
  return `/ricette/${recipeId}?${planSlotParams(ref).toString()}`;
}

/**
 * Reads the meal a page was opened for from its query string (`location.search`).
 * null when any of the four keys is missing or malformed: the page then behaves as if
 * opened from the cookbook.
 */
export function parsePlanSlotQuery(search: string): PlanSlotRef | null {
  const params = new URLSearchParams(search);
  const planId = params.get('piano');
  const day = params.get('giorno');
  const mealType = params.get('pasto');
  const part = params.get('parte');
  if (!planId || !day || !mealType || !part) return null;
  if (!/^[0-6]$/.test(day)) return null;
  if (!Object.prototype.hasOwnProperty.call(MEAL_LABELS, mealType)) return null;
  return { planId, dayIndex: Number(day), mealType: mealType as MealType, part };
}

/** The query the recipe page forwards to cooking mode: the four plan keys only, or ''. */
export function planSlotQueryString(search: string): string {
  const ref = parsePlanSlotQuery(search);
  return ref ? `?${planSlotParams(ref).toString()}` : '';
}

/** Identity of a target inside the picker (not persisted). */
export function cookingTargetKey(target: CookingTarget): string {
  return target.kind === 'slot'
    ? `slot|${target.planId}|${slotTargetKey(target.dayIndex, target.mealType, target.part, target.recipeId)}`
    : `adhoc|${target.groupId}|${target.groupAddedAt}`;
}

export interface CookingTargetOption {
  key: string;
  target: CookingTarget;
  /** Italian label of the row in «Per quale pasto?». */
  label: string;
  /** People to cook for; null = keep the recipe's own servings (legacy slot, ad-hoc). */
  persons: number | null;
}

function mealRank(mealType: MealType): number {
  const index = SELECTABLE_MEAL_TYPES.indexOf(mealType);
  return index === -1 ? SELECTABLE_MEAL_TYPES.length : index;
}

/**
 * Everything this recipe could be cooked for, in day then canonical meal order, then the
 * «Voglio preparare questo» group. Left out: parts already cooked, a base whose people are
 * all covered by variants (personsForPart 0), corrupt variants, a cooked ad-hoc group.
 */
export function listCookingTargetOptions(
  recipeId: string,
  plan: MealPlan | null,
  adHocGroups: AdHocShoppingRecipe[]
): CookingTargetOption[] {
  const options: CookingTargetOption[] = [];

  if (plan) {
    const cooked = new Set(plan.cookedSlotKeys ?? []);
    const slots = [...plan.slots].sort(
      (a, b) => a.dayIndex - b.dayIndex || mealRank(a.mealType) - mealRank(b.mealType)
    );
    for (const slot of slots) {
      const when = `${DAY_NAMES[slot.dayIndex] ?? '?'} · ${MEAL_LABELS[slot.mealType]}`;

      if (slot.existingRecipeId === recipeId) {
        const persons = personsForPart(slot, 'base');
        if (persons !== 0 && !cooked.has(slotTargetKey(slot.dayIndex, slot.mealType, 'base', recipeId))) {
          const target: CookingTarget = {
            kind: 'slot',
            planId: plan.id,
            dayIndex: slot.dayIndex,
            mealType: slot.mealType,
            part: 'base',
            recipeId,
          };
          options.push({ key: cookingTargetKey(target), target, label: when, persons });
        }
      }

      for (const variant of plannedVariants(slot)) {
        if (variant.existingRecipeId !== recipeId) continue;
        if (cooked.has(slotTargetKey(slot.dayIndex, slot.mealType, variant.id, recipeId))) continue;
        const target: CookingTarget = {
          kind: 'slot',
          planId: plan.id,
          dayIndex: slot.dayIndex,
          mealType: slot.mealType,
          part: variant.id,
          recipeId,
        };
        options.push({
          key: cookingTargetKey(target),
          target,
          label: `${when} · variante`,
          persons: variant.memberIds.length,
        });
      }
    }
  }

  for (const group of adHocGroups) {
    if (group.recipeId !== recipeId || isAdHocGroupCooked(group)) continue;
    const target: CookingTarget = {
      kind: 'adhoc',
      groupId: group.id,
      groupAddedAt: group.addedAt,
      recipeId,
    };
    options.push({ key: cookingTargetKey(target), target, label: 'Voglio preparare questo', persons: null });
  }

  return options;
}

/**
 * The row selected when the picker opens.
 * - Opened from a planner link: that meal if it is still a candidate, otherwise none
 *   («Fuori dal piano»). A link to a meal already cooked never falls back to another
 *   meal: the cook named one meal, and marking a different one would hide its need.
 * - Opened from the cookbook: the only candidate, otherwise none.
 */
export function pickInitialTargetKey(
  options: CookingTargetOption[],
  ref: PlanSlotRef | null,
  recipeId: string
): string | null {
  if (ref) {
    const refKey = cookingTargetKey({ kind: 'slot', ...ref, recipeId });
    return options.some(option => option.key === refKey) ? refKey : null;
  }
  return options.length === 1 ? options[0].key : null;
}

/** Slot targets grouped by plan, as the keys MealPlan.cookedSlotKeys stores. */
export function slotTargetKeysByPlan(targets: CookingTarget[]): Map<string, string[]> {
  const byPlan = new Map<string, string[]>();
  for (const target of targets) {
    if (target.kind !== 'slot') continue;
    const keys = byPlan.get(target.planId) ?? [];
    keys.push(slotTargetKey(target.dayIndex, target.mealType, target.part, target.recipeId));
    byPlan.set(target.planId, keys);
  }
  return byPlan;
}

/** How long cooking setup waits for the plan and the ad-hoc groups before starting without them. */
export const TARGET_READS_TIMEOUT_MS = 5000;

/**
 * Settles like `promise`, or rejects after `ms`: a slow network must not keep
 * «Avvia modalità cottura» disabled. A late result is dropped by the caller (it is
 * no longer awaited), so the cooking starts outside the plan — the safe failure.
 */
export function settleWithin<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
```

### 4.5 Pure — `src/lib/utils/shopping-state.ts` (spec 06 module; additions, run in the planning session)

```ts
/** A «Voglio preparare questo» group closed by a finished cooking. */
export function isAdHocGroupCooked(group: AdHocShoppingRecipe): boolean {
  return group.cookedAt != null;
}

/**
 * Closes the group a finished cooking was for. Only the same group as it was when the
 * cooking started: re-adding the recipe meanwhile refreshes addedAt, and that new
 * intention ("I want to cook it again") must stay open. A group already closed keeps its
 * first date. Same reference when nothing changes, so the caller can skip the write.
 */
export function markAdHocGroupCooked(
  list: AdHocShoppingRecipe[],
  target: Pick<Extract<CookingTarget, { kind: 'adhoc' }>, 'groupId' | 'groupAddedAt'>,
  cookedAt: number
): AdHocShoppingRecipe[] {
  const index = list.findIndex(
    group =>
      group.id === target.groupId &&
      group.addedAt === target.groupAddedAt &&
      !isAdHocGroupCooked(group)
  );
  if (index < 0) return list;
  return list.map((group, i) => (i === index ? { ...group, cookedAt } : group));
}

/** «9 dicembre» — the date shown in «Cucinata il …». */
export function formatAdHocCookedDate(cookedAt: number): string {
  return new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long' }).format(new Date(cookedAt));
}
```

`upsertAdHocRecipeGroup` (spec 07): right after `const previous = list[index];` insert
```ts
  if (isAdHocGroupCooked(previous)) {
    // A cooked group starts over: its items were bought and used, so nothing carries
    // over (a kept check mark would claim a purchase that is gone). Same id and position,
    // no cookedAt; for the user it is a new addition.
    const restarted: AdHocShoppingRecipe = {
      id: previous.id,
      recipeId: previous.recipeId,
      recipeTitle: recipe.title,
      addedAt: deps.now,
      items: fresh,
    };
    return { list: list.map((group, i) => (i === index ? restarted : group)), result: 'added' };
  }
```
The open-group refresh of spec 07 is untouched (it already rebuilds the group without `cookedAt`).
Spec 06's ops (`set-checked`, `remove-group`, `clear-checks`…) spread groups, so `cookedAt` survives
them and «Togli dalla lista» (`remove-group`) takes it away with the group.

**Run in the planning session** (2026-12-10; the runner is not in the repo, the code is in §§ 4.2-4.5).
It transpiles with the repo's `typescript` and loads the real `meal-types.ts`, `planner-members.ts`,
`family-context.ts`, `ingredient-scaler.ts`, `ingredient-matching.ts`, plus spec 07's `shopping-state`
code with the branch above → **55 checks green** (the stale-link preselection case and three
`settleWithin` cases included); `tsc` (strict, types with the four new fields) → **exit 0**;
`npx jest src/lib/utils/ingredient-aggregator.test.ts` on today's code → **35/35 green** (the baseline
the refactor must keep).

### 4.6 Firestore layer

- `src/lib/firebase/cooking-sessions.ts`, `createCookingSession` (`:90-110`):
  `createCookingSession(recipeId: string, userId: string, servings?: number, targets: CookingTarget[] = []): Promise<string>`;
  the written object gains `targets: targets.length > 0 ? targets : null,`. Header CHECKLIST (`:37-41`)
  gains «targets: set once at creation, read by finalizeCookingTx».
- `src/lib/firebase/meal-plans.ts` (new export; imports add `arrayUnion`):
  ```ts
  /**
   * Marks meal parts of a plan as cooked (MealPlan.cookedSlotKeys, slotTargetKey format).
   * arrayUnion: idempotent, merges with a mark written by another device, never rewrites
   * the array from a cached copy. updatedAt is NOT touched: a mark is not an edit of the
   * plan. A deleted plan rejects (the rules read resource.data.userId): callers treat the
   * mark as best effort.
   */
  export async function markMealPlanSlotsCooked(planId: string, keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    await updateDoc(doc(db, COLLECTION, planId), { cookedSlotKeys: arrayUnion(...keys) });
  }
  ```
  `mutateMealPlan` (spec 09) needs no change: `PlanPatch` holds only `slots`/`activeDays`/
  `activeMealTypes`, so a slot write never rewrites the marks.
- `src/lib/firebase/cooking-finalize.ts` (spec 21). Spec 21 creates `FinalizeCookingArgs` WITHOUT
  `targets` and hands this spec the field (spec 21 § 11). This spec adds it, required:
  ```ts
  export interface FinalizeCookingArgs {
    // …spec 21's fields unchanged…
    /** The meals this cooking was for (CookingSession.targets); [] = outside the plan. */
    targets: CookingTarget[];
  }
  ```
  Every caller changes: `cooking/page.tsx` passes `targets: cookingSession.targets ?? []`; spec 21's
  calls in `cooking-finalize.test.ts` gain `targets: []`. `finalizeCookingTx` today returns from
  inside its retry loop (`return await runFinalizeTransaction(args, pending);`, spec 21 § 4.7). It
  becomes:
  ```ts
  export async function finalizeCookingTx(args: FinalizeCookingArgs): Promise<FinalizeCookingResult> {
    let pending = withAliasChanges(args.changes, args.aliases);
    const cookedAt = Date.now();                     // before the loop: a retry keeps the same date
    let result: FinalizeCookingResult;

    for (let attempt = 1; ; attempt++) {
      try {
        result = await runFinalizeTransaction(args, pending, cookedAt);
        break;
      } catch (err) {
        // …spec 21's catch body unchanged (its `return 'already-finished'` stays a return:
        // no mark is written when another device finished)…
      }
    }

    if (result === 'done') {
      for (const [planId, keys] of slotTargetKeysByPlan(args.targets)) {
        try {
          await markMealPlanSlotsCooked(planId, keys);
        } catch (err) {
          // Best effort: without the mark the list counts the meal as before (safe failure).
          console.error('Cooked mark not saved on the plan:', err);
        }
      }
    }
    return result;
  }
  ```
  `runFinalizeTransaction(args, changes, cookedAt: number)` gains the user read after the session read
  and before `applyStockChanges(…, tx)`, and the group write next to the history/session writes:
  ```ts
  const adHocTargets = args.targets.filter(
    (t): t is Extract<CookingTarget, { kind: 'adhoc' }> => t.kind === 'adhoc'
  );
  const userRef = doc(db, 'users', args.userId);
  // READ phase: after the session read, before applyStockChanges (which reads the pantry, then writes).
  const userSnap = adHocTargets.length > 0 ? await tx.get(userRef) : null;
  // …applyStockChanges, history, session delete as in spec 21…
  if (userSnap?.exists()) {
    const list = (userSnap.data().adHocShoppingRecipes ?? []) as AdHocShoppingRecipe[];
    const next = adHocTargets.reduce((acc, t) => markAdHocGroupCooked(acc, t, cookedAt), list);
    if (next !== list) tx.update(userRef, { adHocShoppingRecipes: next });
  }
  ```
  The function's doc gains «targets: the ad-hoc group is closed inside the transaction; plan parts are
  marked after the commit, outside it, because a deleted plan would make a transactional get fail and
  with it the end of cooking». An ad-hoc target implies the user document exists (the group was read
  from it); when it is missing, `userSnap.exists()` is false and no group write happens.

### 4.7 Hooks

- `src/lib/hooks/useShoppingList.ts` (after spec 06/12):
  - `ShoppingListQueryData` gains `pendingById: Map<string, PendingNeed>`; the queryFn adds
    `pendingById: aggregatePendingNeeds(contributions, new Set(plan.cookedSlotKeys ?? []))`.
  - Module constant `const EMPTY_PENDING = new Map<string, PendingNeed>();`; derived
    `pendingById = data?.pendingById ?? EMPTY_PENDING`,
    `cookedItemIds = useMemo(() => new Set([...pendingById].filter(([, need]) => need.allCooked).map(([id]) => id)), [pendingById])`,
    `openAdHocGroups = useMemo(() => adHocRecipes.filter(group => !isAdHocGroupCooked(group)), [adHocRecipes])`.
  - `pantryInfoById` (`:541-556`): plan rows in `cookedItemIds` are skipped; the others classify
    `pendingById.get(item.id)?.pendingQuantity ?? item.displayQuantity`; ad-hoc loop over
    `openAdHocGroups`.
  - `pantryOwnedIds` (`:563-576`) and `progress` (`:581-599`): skip `cookedItemIds`; ad-hoc loops over
    `openAdHocGroups`.
  - `UseShoppingListReturn` gains `cookedItemIds: Set<string>` (doc: «Plan rows whose meals are all
    cooked: shown in "Già cucinato", out of progress, pantry and batch») and
    `pendingById: ReadonlyMap<string, PendingNeed>` (doc: «What each plan row still needs once the
    cooked meals are out: the quantity «Hai già in casa» and «Aggiungi alla dispensa» use»).
    `adHocRecipes` keeps every group.
  - Doc comment DATA FLOW (`:118-124`) gains «2b. aggregatePendingNeeds splits each row by
    MealPlan.cookedSlotKeys».
- `src/lib/hooks/useAddToAdHocShoppingList.ts` (spec 07), `useAdHocGroupStatus`: `'present'` only for
  a group of this recipe that is not cooked:
  `data.some(group => group.recipeId === recipeId && !isAdHocGroupCooked(group)) ? 'present' : 'absent'`.

### 4.8 Components

- `src/components/recipe/cooking-target-picker.tsx` (new):
  ```tsx
  'use client';

  import { cn } from '@/lib/utils/cn';
  import type { CookingTargetOption } from '@/lib/utils/cooking-targets';

  interface CookingTargetPickerProps {
    options: CookingTargetOption[];
    /** Key of the chosen option; null = «Fuori dal piano». */
    selectedKey: string | null;
    onSelect: (key: string | null) => void;
  }

  /**
   * «Per quale pasto?» on the cooking setup screen: which planned meal (or «Voglio
   * preparare questo» group) this cooking is for. One tap picks it and sets the people.
   * Hidden when the recipe is not a candidate anywhere. Toggle buttons (aria-pressed),
   * each a 44 px target, always visible — no hover-only state.
   */
  export function CookingTargetPicker({ options, selectedKey, onSelect }: CookingTargetPickerProps) {
    if (options.length === 0) return null;

    const rows = [
      ...options.map(option => ({
        key: option.key as string | null,
        label: option.label,
        detail: option.persons ? `${option.persons} ${option.persons === 1 ? 'persona' : 'persone'}` : null,
      })),
      { key: null, label: 'Fuori dal piano', detail: null },
    ];

    return (
      <section aria-labelledby="cooking-target-title" className="mb-8 space-y-3">
        <h2 id="cooking-target-title" className="font-display text-2xl font-semibold text-center">
          Per quale pasto?
        </h2>
        <div className="space-y-2">
          {rows.map(row => {
            const selected = row.key === selectedKey;
            return (
              <button
                key={row.key ?? 'fuori-piano'}
                type="button"
                aria-pressed={selected}
                onClick={() => onSelect(row.key)}
                className={cn(
                  'flex w-full min-h-11 items-center justify-between gap-3 rounded-lg border px-4 py-2 text-left text-base transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                  selected ? 'border-primary bg-primary/10 text-foreground' : 'border-border bg-card text-foreground hover:bg-muted'
                )}
              >
                <span className="font-medium">{row.label}</span>
                {row.detail && <span className="text-sm text-muted-foreground">{row.detail}</span>}
              </button>
            );
          })}
        </div>
      </section>
    );
  }
  ```
- `src/components/shopping-list/CookedItemsSection.tsx` (new): same structure and classes as
  `PantryOwnedSection.tsx:32-96` (collapsed button with chevron, `aria-expanded`, grid-rows
  animation with `motion-reduce:transition-none`), icon `ChefHat` `text-accent`, label «Già cucinato»,
  count; body line «Servivano solo a pasti già cucinati: non li contiamo nella spesa.»; each row:
  name, `displayQuantity`, and a muted line with the distinct `recipeSource[].recipeTitle` joined by
  « · ». No checkbox, no action. Signature
  `export function CookedItemsSection({ items }: { items: ShoppingItem[] }): JSX.Element | null`.
- `src/components/shopping-list/AdHocRecipeGroup.tsx`: after the hooks (`:37`), a closed branch:
  ```tsx
  if (isAdHocGroupCooked(group)) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-muted/60 px-3 py-2">
        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{group.recipeTitle}</span>
        <span className="text-xs text-muted-foreground">Cucinata il {formatAdHocCookedDate(group.cookedAt!)}</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-11 lg:h-9"
          onClick={onRemoveGroup}
          aria-label={`Togli ${group.recipeTitle} dalla lista della spesa`}
        >
          Togli dalla lista
        </Button>
      </div>
    );
  }
  ```
  Doc comment (`:21-28`) gains «A cooked group is closed («Cucinata il…»): no rows, and one tap removes
  it, with no ConfirmDialog, because the dish is done and the recipe page rebuilds it.»
- `src/components/shopping-list/ShoppingListContent.tsx`: new props `cookedItemIds: Set<string>` and
  `pendingById: ReadonlyMap<string, PendingNeed>`. Local
  `const pendingQuantityOf = (item: ShoppingItem) => pendingById.get(item.id)?.pendingQuantity ?? item.displayQuantity;`.
  - `openAdHocRecipes = adHocRecipes.filter(group => !isAdHocGroupCooked(group))`,
    `cookedAdHocRecipes = adHocRecipes.filter(isAdHocGroupCooked)`.
  - `visibleItems` (`:166`): `!pantryOwnedIds.has(item.id) && !cookedItemIds.has(item.id)`;
    `cookedItems = items.filter(item => cookedItemIds.has(item.id))`.
  - `pantryOwnedRows` plan loop (`:168-178`): `quantity: pendingQuantityOf(item)` — a partly cooked row
    parked in «Hai già in casa» shows what is still to cook (500 g), not the week (1 kg), next to
    «In dispensa: 500 g». The main list row keeps `displayQuantity` (the week; the «Ancora da cucinare»
    line on it is spec 23's).
  - Plan part of `checkedForPantry` (`:215-217`): `quantity: pendingQuantityOf(item)` — the batch
    prefills what was bought for meals still to cook, never the share already used.
  - `pantryOwnedRows` ad-hoc loop (`:179-192`), `visibleAdHocRecipes` (`:197-200`) and the ad-hoc part
    of `checkedForPantry` (`:218-222`) iterate `openAdHocRecipes`.
  - Render: per-recipe view maps `adHocRecipes` (closed ones render compact in place); department
    view renders `cookedAdHocRecipes` (compact) right after the department sections, so «Togli dalla
    lista» is reachable in both views; then `<CookedItemsSection items={cookedItems} />` after the
    ad-hoc block, before «Aggiungi alla dispensa».
- `src/app/(dashboard)/lista-spesa/page.tsx`: passes `cookedItemIds` and `pendingById` from the hook.
- `src/components/meal-planner/MealSlotCell.tsx`: new optional prop `planId?: string` (doc: «Plan the
  cell belongs to; makes «Vai alla ricetta» name the meal»). Link `:253`:
  `href={planId ? planRecipeHref(slot.existingRecipeId, { planId, dayIndex: slot.dayIndex, mealType: slot.mealType, part: 'base' }) : `/ricette/${slot.existingRecipeId}`}`.
  `VariantChips` unchanged (adopted choice, § 3).
- `src/components/meal-planner/WeeklyCalendarGrid.tsx` (`:316-325`, `:370-378`): `planId={plan.id}`.
- `src/components/meal-planner/MealSlotEditorSheet.tsx`: new prop `planId: string | null`. Base link
  (`:320-326`): same `planRecipeHref(…, part: 'base')` when `planId`. Each variant row whose recipe is
  present (the row does not show the missing/deleted-recipe state, `:416-417` as spec 12 leaves it)
  gets, under the title (`:441-443`), the link markup of `:320-326` with `min-h-11 lg:min-h-[32px]`
  in place of `min-h-[32px]` (44 px on touch, the row already holds two buttons), `part: variant.id`,
  text «Vai alla ricetta» and
  `aria-label={`Vai alla ricetta ${variant.recipeTitle ?? ''}`.trim()}`.
- `src/app/(dashboard)/pianificatore/page.tsx` (`:618-631`): `planId={currentPlan?.id ?? null}`.

### 4.9 Pages

- `src/app/(dashboard)/ricette/[id]/page.tsx`: `const [planQuery, setPlanQuery] = useState('');`
  `useEffect(() => setPlanQuery(planSlotQueryString(window.location.search)), [id]);` link `:74` →
  `href={`/ricette/${id}/cooking${planQuery}`}`.
- `src/app/(dashboard)/ricette/[id]/cooking/page.tsx` (as spec 21 leaves it):
  - State: `targetOptions: CookingTargetOption[]` (`[]`), `selectedTargetKey: string | null` (`null`),
    `targetsReady: boolean` (`false`).
  - `initSession` (`:156-176`): the resume branch (`:162-169`) is unchanged and sets
    `targetsReady(true)`; the no-session branch calls `loadTargetChoices(user.uid, recipe)`; the catch
    (`:173-175`) also sets `targetsReady(true)`.
  - New, inside the component:
    ```ts
    const defaultServingsFor = (r: Recipe) => r.servings || 4;

    const applyTargetChoice = (key: string | null, options: CookingTargetOption[], r: Recipe) => {
      setSelectedTargetKey(key);
      const persons = options.find(option => option.key === key)?.persons ?? null;
      setServings(persons !== null && persons > 0 ? Math.min(persons, 99) : defaultServingsFor(r));
    };

    // Reads the plan the link named (falling back to this week's) and the ad-hoc groups.
    // Any failure leaves the picker hidden: cooking starts outside the plan, the list
    // stays as it was (safe failure).
    const loadTargetChoices = async (uid: string, r: Recipe) => {
      const ref = parsePlanSlotQuery(window.location.search);
      try {
        const reads = (async () => {
          const linkedPlan = ref ? await getMealPlan(ref.planId, uid).catch(() => null) : null;
          return Promise.all([
            linkedPlan ? Promise.resolve(linkedPlan) : getMealPlanByWeek(uid, getCurrentWeekMonday()),
            getUserProfile(uid),
          ]);
        })();
        // A hanging read (weak network) starts the cooking outside the plan after 5 s.
        const [plan, profile] = await settleWithin(reads, TARGET_READS_TIMEOUT_MS);
        const options = listCookingTargetOptions(r.id, plan, profile?.adHocShoppingRecipes ?? []);
        setTargetOptions(options);
        applyTargetChoice(pickInitialTargetKey(options, ref, r.id), options, r);
      } catch (err) {
        console.error('Error loading the meals for this cooking:', err);
      } finally {
        setTargetsReady(true);
      }
    };
    ```
  - Setup render (`:451-484`): `<CookingTargetPicker options={targetOptions} selectedKey={selectedTargetKey}
    onSelect={key => applyTargetChoice(key, targetOptions, recipe)} />` above «Per quante persone
    cucini?»; «Avvia modalità cottura» gets `disabled={!targetsReady}` — at most 5 s
    (`TARGET_READS_TIMEOUT_MS`), then enabled with the picker hidden.
  - «Indietro» (`:435`): `router.push(`/ricette/${id}${planSlotQueryString(window.location.search)}`)`
    — going back and in again keeps the meal the planner named.
  - `handleStartCooking` (`:210`): `const chosen = targetOptions.find(o => o.key === selectedTargetKey);`
    `createCookingSession(recipeId, user.uid, servings, chosen ? [chosen.target] : [])`.
  - Finish: `finalizeCookingTx({ …, targets: cookingSession.targets ?? [] })`; on `'done'` also
    `queryClient.invalidateQueries({ queryKey: ['shoppingList', user.uid] })` and
    `queryClient.invalidateQueries({ queryKey: adHocShoppingQueryKey(user.uid) })`.
  - Header comment (`:39-56`) gains «Setup also asks which meal this cooking is for (cooking-targets.ts)».

### 4.10 Other surfaces and indirect readers

Touched or re-measured:
- `findDeletedPlanMeals` (spec 12): switched to `plannedVariants`/`personsForPart` (§ 4.3).
- `buildPlanReplacement` (spec 08): resets `cookedSlotKeys` (§ 4.2).
- `addRecipeToAdHocShoppingList` → `upsertAdHocRecipeGroup` (spec 07): cooked group restarts (§ 4.5);
  `recipe-detail.tsx` behaves through `useAdHocGroupStatus` (§ 4.7), no code change there.
- `buildDepartmentSections` (`ShoppingListContent.tsx:204-210`): receives the filtered arrays — no
  change inside.
- `AddCheckedToPantrySheet`: receives `checkedForPantry` without cooked rows/groups and with pending
  quantities — no change inside.
- `MealSlotEditorSheet.tsx:249-250` counts every variant, corrupt ones included («Base per N · M con
  variante»): a deliberate difference, kept. The editor shows what the user typed and lists the corrupt
  row so it can be fixed or removed; the list, cooking and the picker use `plannedVariants`.

Read and unaffected (checked): `meal-plan-calories.ts` (`servingsPlanned` and marks never enter kcal);
`cotture-in-corso/page.tsx` (`:217` «Continua» resumes, `targets` ride on the session);
`statistiche` and `cooking_history` (no new field); `copyPlanToWeek`/`buildPlanCopy` (no marks);
shuffle and ↺ (`withBaseRecipe` changes `existingRecipeId` → old key inert); spec 06's per-item plan
writes (`updateDoc` on other fields); `e2e/mirror-*.mjs` (copy documents whole).

---

## 5. Constraints and traps

- **Legacy invariant** (CLAUDE.md Family plan; `ingredient-aggregator.ts:78-82`). Here this means: a
  slot with `servingsPlanned == null` still never enters `scaleQuantity()`; `personsForPart` returns
  `null` and cooking keeps `recipe.servings || 4`. A legacy slot CAN be marked cooked — that is a user
  action, not a list changing by itself after a deploy.
- **Never persist `undefined`** (CLAUDE.md Firebase). Here this means: `targets` is an array or
  `null`; a `CookingTarget` has only defined keys; `cookedAt` is written as a number inside a group
  that came from Firestore; `cookedSlotKeys` is only ever `arrayUnion`ed.
- **Array field rewritten from a cached copy** (AGENTS.md:115). Here this means: the plan marks use
  `arrayUnion`; the ad-hoc mark rewrites `adHocShoppingRecipes` only inside a transaction from the
  fresh `tx.get`, like spec 06's `mutateAdHocShoppingList`.
- **Firestore transactions: all reads before any write.** Here this means: `tx.get(userRef)` sits in
  `finalizeCookingTx`'s read phase.
- **A read of a missing document is DENIED, not empty** (`firebase/firestore.rules:64-69`, spec 12's
  `isPermissionDeniedError`). Here this means: the plan is marked outside the transaction; a deleted
  linked plan in cooking setup falls back to the current week (`getMealPlan(...).catch(() => null)`).
- **Setup screen pattern** (AGENTS.md:232-236). Here this means: the picker data is loaded in the
  init effect, the session is still created only by the «Avvia» click.
- **All user-owned queries filter by `userId`; `enabled: !!user`.** Here this means: `getMealPlanByWeek`
  and `getMealPlan(planId, uid)` already do; no new React Query key is added.
- **Touch-primary, no hover-only controls; 44 px targets** (CLAUDE.md, DESIGN.md §6). Here this means:
  picker rows `min-h-11`; «Togli dalla lista» `h-11 lg:h-9`; editor variant link
  `min-h-11 lg:min-h-[32px]` (the base link's `min-h-[32px]` at `:322` is left as it is).
- **Semantic tokens only** (CLAUDE.md Theming). Here this means: `bg-primary/10`, `border-primary`,
  `bg-muted/60`, `text-muted-foreground`; no new colour.
- **Never nested cards** (DESIGN.md §5). Here this means: the picker is a section inside the existing
  `shell-panel`, its rows are bordered buttons, not cards.
- **Confirmations use `ConfirmDialog`** (CLAUDE.md). Here this means: «Togli dalla lista» is a declared
  exception (decision 8), documented next to the planner's.
- **Both list views render from the same filtered arrays** (AGENTS.md «Per reparto»). Here this means:
  `openAdHocRecipes` and `visibleItems` feed both; cooked rows/groups are excluded upstream, once.
- **Shared contracts identical across specs.** Here this means: `FinalizeCookingArgs` gains exactly
  `targets: CookingTarget[]` (the field spec 21 hands over), nothing else; `CookingTarget`, `cookedSlotKeys`, `slotTargetKey`, `personsForPart`,
  `aggregatePendingNeeds` keep the names and shapes of the series index § 6; the ad-hoc mark change is declared (§ 11).
- **Series labels never enter code, comments or test names.**

---

## 6. Tests

Each test names the mutation that turns it red. Names are the `it(...)`/`test(...)` strings. Numbers
are references inside this spec; 42 and 43 sit next to the tests they belong with.

### 6.1 Jest, pure

`src/lib/utils/meal-plan-slots.test.ts` (extend):
1. `should count the base people net of planned variants and ignore corrupt ones` — 6 people, one
   variant of 2, one without members, one without recipe → 4 — mutation: drop the `existingRecipeId`
   check in `plannedVariants` → 3 → red.
2. `should return null people for a legacy base and keep counting a variant on it` — mutation:
   `slot.servingsPlanned ?? 0` → 0 → red.
3. `should return 0 when the variants cover everyone and null for an unknown variant` — mutation:
   remove `Math.max(0, …)` → −1 → red.
4. `should build the cooked key as day, meal, part and recipe` — literal `'2|cena|base|rB'` —
   mutation: any other separator/order → red.
5. `should reset the cooked marks when a plan is replaced` (extends spec 08's key-set test: sorted keys
   include `cookedSlotKeys`, value `[]`) — mutation: drop the field → red.
6. `should leave the cooked marks behind when a plan is copied` — source with
   `cookedSlotKeys: ['0|pranzo|base|r1']` → copy has no such key — mutation: `...plan` spread → red.

`src/lib/utils/ingredient-aggregator.test.ts` (extend; `contribution()` helper gains `targetKey: '0|pranzo|base|r'`):
7. `should key each contribution by day, meal, part and recipe` — base, variant, inline AI (`''`) —
   mutation: variant keyed with `'base'` → red.
8. `should leave legacy quantities byte for byte with the shared people rule` — the existing legacy
   tests stay unchanged and green — mutation: `basePersons ?? DEFAULT_RECIPE_SERVINGS` (a legacy slot
   scaled to 4) → in the existing `should copy quantities byte for byte when servingsPlanned is an
   explicit null` (`ingredient-aggregator.test.ts:290-301`, recipe for 6) `1/2 tazza` becomes a scaled
   quantity → red. (`basePersons ?? base.servings` would NOT go red: `scaleQuantity` returns the
   quantity unchanged when both servings are equal, `ingredient-scaler.ts:35-37`.)
9. `should give every row its own quantity as pending when nothing is cooked` — compares with
   `aggregateIngredients` for the `awkwardIngredients` fixture — mutation: pending computed with a
   different merge (e.g. `quantities.join(' + ')`) → red.
10. `should keep only the uncooked meals in the pending quantity` — Pane Monday cooked: farina
    `'500 g'`, uova `allCooked` — mutation: filter inverted → red.
11. `should treat a mark for another recipe on the same meal as inert` — mutation: key without
    recipeId → uova cooked → red.
12. `should mark a variant cooked without touching its base` — mutation: variant key built with
    `'base'` → red.
13. `should list deleted dishes with the shared people rule` (spec 12's cross-check, kept) — a
    non-regression check for the refactor: it stays green. Mutation that turns it red: `plannedVariants`
    without the `memberIds.length > 0` filter → a variant with no members takes people away in both
    functions, and the base count of the cross-check fixture (6 people, one empty variant) changes →
    red.

`src/lib/utils/cooking-targets.test.ts` (new):
14. `should round-trip a planner link through the query string` — mutation: `giorno` written 1-based → red.
15. `should reject malformed meal links` — day `7`, `1.5`, meal `brunch`, `toString`, missing part —
    mutation: `in` instead of `hasOwnProperty` → `toString` accepted → red.
16. `should forward only the four plan keys` — mutation: forward the whole search → `utm` kept → red.
17. `should list uncooked candidates in day and meal order, ad-hoc last` — plan `p1` with recipe `rB`
    as base on Thursday dinner (3 people), Monday dinner (6 people, variant `v1` of `rB` for one
    member), Monday lunch (legacy, no `servingsPlanned`), Tuesday lunch (1 person, wholly covered by a
    variant of another recipe), another recipe on Wednesday lunch, `cookedSlotKeys:
    ['3|cena|base|rB']`; groups `g1` (`rB`, `addedAt: 100`) and `g2` (another recipe) → labels and
    people, in order: `Lunedì · Pranzo` `null`, `Lunedì · Cena` 5, `Lunedì · Cena · variante` 1,
    `Voglio preparare questo` `null` — mutations:
    no sort → red; cooked filter removed → `Giovedì · Cena` appears → red; `persons !== 0` removed →
    covered base appears → red.
18. `should not offer a cooked ad-hoc group` — mutation: drop `isAdHocGroupCooked` → red.
19. `should preselect the linked meal, else the only candidate, else nothing` — five cases: link to a
    candidate; no link with several candidates → none; no link with one candidate → it; nothing → none;
    link to a meal already cooked with ONE candidate left → none — mutations: `options[0]?.key ?? null`
    → several-candidates case red; `if (options.some(…)) return refKey;` followed by the
    single-candidate fallback → stale-link case red.
20. `should group slot targets by plan and skip ad-hoc ones` — mutation: include ad-hoc → red.
42. `should give up on a hanging read after the time limit` — fake timers: a never-settling promise
    rejects after `advanceTimersByTime(5000)`, a resolved one passes through, a rejected one keeps its
    error — mutation: return `promise` without the race → still pending → red.

`src/lib/utils/shopping-state.test.ts` (extend):
21. `should close only the group cooking started for` — other `addedAt` → same reference —
    mutation: match on id only → red.
22. `should keep the first cooked date` — mutation: drop `!isAdHocGroupCooked(group)` → red.
23. `should restart a cooked group fresh when the recipe is added again` — `result 'added'`, same id,
    no `cookedAt`, items unchecked — mutation: remove the cooked branch → `'updated'` with carried
    check → red.
24. `should format the cooked date in Italian` — `new Date(2026, 11, 9, 12)` → `'9 dicembre'` —
    mutation: `month: 'short'` → red.

### 6.2 Jest, Firestore layer (mocked `firebase/firestore`, `./config` → `{ db: {} }`)

`src/lib/firebase/cooking-sessions.test.ts` (new):
25. `should store null targets when cooking outside the plan` and the given array otherwise —
    mutation: `targets` written as `undefined`/`[]` → red.

`src/lib/firebase/meal-plans.test.ts` (spec 08 file, extend):
26. `should add cooked keys with arrayUnion and leave updatedAt alone` — `updateDoc` called once with
    `{ cookedSlotKeys: arrayUnion(...) }` only; no call for `[]` — mutation: add `updatedAt` → red;
    drop the empty guard → red.

`src/lib/firebase/cooking-finalize.test.ts` (spec 21 file, extend; fake `runTransaction` with `get`/`update`):
27. `should close the ad-hoc group inside the closing transaction` — `tx.get(users/u1)` before any
    write; `tx.update` with the group's `cookedAt` — mutation: mark after the commit with
    `mutateAdHocShoppingList` → no `tx.update` on users → red.
28. `should mark plan parts after the commit, one write per plan` — two slot targets on `p1`, one on
    `p2` → `markMealPlanSlotsCooked` twice, after `runTransaction` resolved — mutation: call before
    the transaction → order assertion red.
29. `should finish even when the plan mark fails` — mark rejects → result `'done'` — mutation: let it
    throw → red.
30. `should write no mark when another device already finished` — `'already-finished'` → no
    `markMealPlanSlotsCooked`, no users update — mutation: marks before the session check → red.

### 6.3 Hooks and components (React Testing Library)

`src/lib/hooks/useShoppingList.test.tsx` (spec 06 file, extend; mocked firebase modules):
31. `should compare a row with the pantry on its pending quantity` — plan Pane (Mon, cooked) + Torta
    (Fri), pantry farina 500 g → farina `in-pantry`, in `pantryOwnedIds` — mutation: classify with
    `displayQuantity` → `badge` → red.
32. `should leave cooked rows and cooked groups out of progress and pantry` — `cookedItemIds` has uova;
    a cooked group's items absent from `pantryInfoById`; `progress.total` excludes both — mutation:
    iterate `adHocRecipes` instead of `openAdHocGroups` → red.
33. `should give a plan without marks the same pantry info as before` — pending map with no marks →
    every row classified with its `displayQuantity` — mutation: classify every row with `''` when
    pending is missing → red.

`src/components/shopping-list/ShoppingListContent.test.tsx` (new):
34. `should show cooked rows in «Già cucinato» and not in «Aggiungi alla dispensa»` — one checked
    cooked row, one checked open row → button «Aggiungi alla dispensa (1)», «Già cucinato» button
    with count 1, no checkbox for the cooked row — mutation: `visibleItems` without the cooked filter →
    «(2)» → red.
43. `should show the pending quantity in «Hai già in casa» and in the batch` — a plan row with
    `displayQuantity '1 kg'`, `pendingById` `'500 g'`, parked and checked earlier → the parked row reads
    «500 g»; a checked open row with pending `'250 g'` reaches `AddCheckedToPantrySheet` (mocked) with
    `quantity '250 g'` — mutation: `quantity: item.displayQuantity` in either place → red.
35. `should render a cooked ad-hoc group in the department view too` — `viewMode='reparto'` →
    «Togli dalla lista» present — mutation: render cooked groups only in `'ricetta'` → red.

`src/components/shopping-list/AdHocRecipeGroup.test.tsx` (spec 12 file, extend):
36. `should close a cooked group with its date and remove it in one tap` — «Cucinata il 9 dicembre»,
    no item checkbox, click «Togli dalla lista» → `onRemoveGroup` called once, no dialog — mutation:
    open the ConfirmDialog → not called → red.

`src/components/recipe/cooking-target-picker.test.tsx` (new):
37. `should press the chosen meal and offer «Fuori dal piano»` — `selectedKey=null` → «Fuori dal
    piano» `aria-pressed=true`; click a meal → `onSelect(key)` — mutation: omit the «Fuori dal piano»
    row → red.
38. `should render nothing without candidates` — mutation: drop the early return → heading found → red.

`src/components/meal-planner/MealSlotCell.test.tsx` (existing file, extended; spec 12 adds tests to it too):
39. `should name the meal in «Vai alla ricetta»` — `planId='p1'`, Monday lunch → href
    `/ricette/r1?piano=p1&giorno=0&pasto=pranzo&parte=base` — mutation: bare href → red.

`src/components/meal-planner/MealSlotEditorSheet.test.tsx` (spec 12 file, extend):
40. `should link each variant recipe with its own part` — link «Vai alla ricetta Zuppa» href ends
    `parte=v1`; a variant whose recipe is missing has no link — mutation: `part: 'base'` → red;
    drop the presence check → link on the missing one → red.

`src/components/recipe/recipe-detail.test.tsx` (spec 07 file, extend):
41. `should treat a cooked group as a new addition` — group with `cookedAt` → label «Voglio preparare
    questo», click → `mutate` called directly — mutation: `'present'` without the cooked check →
    dialog → red.

### 6.4 E2E — `e2e/cooking-targets.spec.ts` (new file, own throwaway user)

Helpers used: `createTestUser`, `signIn`, `seedRecipe`, `seedPantryItem`, `db`, `mondayOfThisWeek`,
`mondayOfWeekFromNow` (spec 08);
`seedWeekPlan` (spec 08) **extended** with an optional `cookedSlotKeys?: string[] | null` written
as given; `seedAdHocGroup` (spec 07). Every Firestore assertion uses `expect.poll`. Navigation by
clicks (sidebar, planner cell, links), viewport 1600.

Weeks, one plan per week for the one user of the file: E1 on next week (`mondayOfWeekFromNow(1)`,
spec 08), E2 and E4 on the current week (the cookbook entry reads the current week only), E3 on the
week after next (`mondayOfWeekFromNow(2)`). Every `cookedSlotKeys` assertion reads the plan of its own
test, by id returned from `seedWeekPlan`.

- **E1** `should cook a variant for its members from the meal editor` — recipes «Sformato
  fenicottero» (servings 4, farina fenicottera 400 g) and «Zuppa ornitorinco» (servings 4); plan of
  next week: Monday lunch Sformato `servingsPlanned 3` with variant `{ id: 'v1', memberIds: ['m1'],
  existingRecipeId: zuppaId }`, and Tuesday dinner Zuppa as base, `servingsPlanned 2` — two
  candidates for the Zuppa. Planner → «Settimana successiva» → open the Monday lunch cell → link «Vai
  alla ricetta Zuppa ornitorinco» → recipe page → «Modalità Cottura» → «Indietro» → «Modalità
  Cottura» again → «Lunedì · Pranzo · variante» `aria-pressed=true` and «Fuori dal piano»
  `aria-pressed=false` → «Avvia modalità cottura» → poll the
  session: `servings === 1`, `targets[0].part === 'v1'` → check all → «Termina cottura» → poll
  that plan's `cookedSlotKeys` = `['0|pranzo|v1|<zuppaId>']` — mutations: recipe page not forwarding
  the query → cooking falls back to the current week, which has no Zuppa → picker hidden, `targets
  === null` → red; editor
  link with `part: 'base'` → the link names Monday's base (not a Zuppa candidate) → nothing
  preselected, `targets === null` → red; «Indietro» pushing the bare `/ricette/${id}` → the second
  entry reads the current week → picker hidden → red.
- **E2** `should ask which meal from the cookbook and keep the rest of the week's need` — «Torta
  pangolino» (servings 2, farina pangolina 500 g), planned in the current week Monday lunch and
  Thursday dinner, 2 people each; pantry «farina pangolina» 1000 g. Go to the recipe from «Le mie
  ricette» → «Modalità Cottura»: «Fuori dal piano» pressed (two candidates) → press «Lunedì · Pranzo» →
  start → finish → deduction dialog «Aggiorna e termina» → poll this plan's `cookedSlotKeys` =
  `['0|pranzo|base|<id>']` and pantry qty 500 → «Lista della spesa»: «Hai già in casa» visible, its
  farina pangolina row reads «500 g» (pending quantity) with «In dispensa: 500 g», and no checkbox for
  farina pangolina — mutations: classification on `displayQuantity` (1 kg) → farina back with a badge
  and a checkbox → red; «Hai già in casa» row on `displayQuantity` → «1 kg» → red.
- **E3** `should move rows needed only by cooked meals to «Già cucinato»` — `seedWeekPlan` (week after
  next) with «Crostata axolotl» (Mon) and «Sformato fenicottero» (Tue),
  `cookedSlotKeys: ['0|pranzo|base|<crostataId>']`. List → «Settimana successiva» twice → button «Già
  cucinato» visible, no checkbox `/axolotl/`, progress text counts only the open rows — mutation: no
  `cookedItemIds` filter in `visibleItems` → checkbox present → red.
- **E4** `should close a cooked «Voglio preparare questo» group and remove it with one tap` —
  `seedAdHocGroup` for «Biscotti quokka» (`addedAt: 0`), recipe not in any plan. Cooking from the
  cookbook: single candidate «Voglio preparare questo» pressed → start → finish → poll
  `users/{uid}.adHocShoppingRecipes[0].cookedAt` is a number → list, view «Per ricetta»: «Cucinata
  il» visible → «Togli dalla lista» → poll `adHocShoppingRecipes` length 0 — mutation: no `tx.update`
  on users → `cookedAt` undefined → red.

WORKFLOW § 3 `Browser tests:` line re-measured (+4 tests).

---

## 7. Guided verification

Fixtures: throwaway `e2e/scratch/collaudo-22-seed.ts` through `e2e/support/backend.ts` on the
emulators; one user it creates (credentials generated by the script, never dictated); decoy recipes
«Sformato fenicottero», «Zuppa ornitorinco», «Torta pangolino», «Biscotti quokka»; a family profile
with two invented members («Aurelio», «Brunilde»); plan this week: Monday lunch Sformato for 3 with
variant Zuppa for Brunilde, Monday and Thursday Torta for 2; pantry «farina pangolina» 1000 g; one
ad-hoc group «Biscotti quokka»; plus a legacy plan two weeks ahead (`servingsPlanned` absent).

- **A — Invarianza.** Before any cooking, the list of this week and of the legacy week equals the one
  read on the commit this spec's branch starts from (the code after spec 21, not de6e64a: spec 16 and
  D59 already changed old sums) — same rows, same quantities, same «Hai già in casa». Expected: identical;
  the legacy week shows «1/2 tazza» as written. Automated (script reads the page and Firestore).
- **B — Cambio di contesto.** Start the Zuppa from the editor link. Expected: session doc `servings 1`,
  `targets[0].part === 'v1'`. Automated.
- **C — Comportamento nuovo.** (1) Torta from the cookbook: picker with two rows + «Fuori dal piano»
  pressed; pick Monday → stepper 2; finish with deduction. Expected: `cookedSlotKeys` has the Monday
  key only; list keeps Thursday's need, farina in «Hai già in casa» with 500 g. (2) Biscotti cooked →
  `cookedAt` set, list shows «Cucinata il …», «Togli dalla lista» removes it in Firestore. (3) Zuppa
  finished → its rows only in «Già cucinato», the Sformato rows unchanged. Automated.
- **D — Sotto la UI.** No route changes; the writes are owner updates through the existing rules.
  Expected: Admin reads confirm each field; nothing else of the plan changed (`updatedAt` equal before
  and after the mark). Automated.
- **E — Casi negativi.** No rule and no route changes (`firebase/firestore.rules:14-20`, `:64-69`
  untouched); the negatives are on the new links and marks. Expected: (1) a link with a malformed
  meal (`?piano=<id>&giorno=9&pasto=pranzo&parte=base`) opens the recipe as from the cookbook: after C(1)
  Thursday is the Torta's only candidate, so cooking from that link shows «Giovedì · Cena» pressed
  (the cookbook rule), and the URL of the cooking page carries no plan key; (2) a link naming the plan
  of a second throwaway user (`piano=<their plan id>`) falls back to the fixture user's current week,
  and after «Termina cottura» the other user's plan has no `cookedSlotKeys` (Admin read, `updateTime`
  unchanged); (3) a link to the Monday Torta once it is cooked preselects nothing, although Thursday
  is the only candidate left; (4) the intruder's `readStatusAs` on the fixture user's plan and on
  `users/<fixture uid>` → 403, the owner's → 200. Automated.
- **F — Giro guidato** (owner's go; windows by `node scripts/collaudo-finestre.mjs --email=… --password=… --url=…`,
  one item per message, closed after each OK). At most five:
  1. `/pianificatore` at `--width=390`: editor of Monday lunch — the variant row shows «Vai alla
     ricetta»; bug: link missing, cramped, or the cell itself got links.
  2. `/ricette/<tortaId>/cooking`: «Per quale pasto?» — the words, the pressed state, the stepper
     moving to 2 on tap; bug: unclear selection, no feedback.
  3. `/lista-spesa`: «Già cucinato» closed at the bottom, opens with the Zuppa rows; bug: rows with
     checkboxes or counted in the progress bar.
  4. `/lista-spesa` «Per ricetta» and «Per reparto»: the closed «Biscotti quokka» card with «Cucinata
     il …» and «Togli dalla lista»; bug: missing in one view, button too small on the phone.
  5. Items 2-4 in dark theme. Bug: unreadable pressed state or section header.
  Not covered by the tour: picker keyboard order (component test), timing of the plan mark (E2E).
- **G — Ripristino.** Delete the scratch script and its user/fixtures, stop windows and emulators,
  `node ~/.claude/processi-collaudo.mjs` at zero. Record the outcome in CLAUDE.md «Guided tests
  closed» (one line added, the oldest of the eight removed) and in full in `doc/guide/guided-testing.md`.

---

## 8. Rollout

- Firestore rules and indexes: none to deploy. New fields ride the existing owner rules
  (`firebase/firestore.rules:14-20` users, `:47-53` sessions, `:64-69` plans).
- Environment variables: none.
- Real Anthropic calls: none (D61 allots none to this spec; no AI route is touched).
- Code order: lands after specs 06, 07, 08, 09, 12 and 21 (it extends their files). No migration:
  plans without `cookedSlotKeys`, sessions without `targets`, groups without `cookedAt` read as
  «nothing cooked».
- Owner-only steps: none beyond the guided tour and the merge OK. A session open on the old build
  when the deploy lands has no `targets`: it finishes as «outside the plan» (expected, one-off).
- Closing measure: `npm run test` green, `npx tsc --noEmit` clean, `npx next build --webpack` clean,
  `npm run test:e2e` whole run green with the 4 new tests, collaudo count zero.

---

## 9. Documentation

Net delta per document; the session measures each file before and after. Lines are named at
de6e64a. Specs 01-21 that touch the same lines: 21 rewrites CLAUDE.md :145 and the `cooking_sessions`
line :256, and pantry-matching.md :133-135; 07 rewrites the AGENTS.md «Dedup on `recipeId`» bullet
(:408); 12 and 16 rewrite the AGENTS.md «Shopping list scaling» paragraph (:376). Those edits start
from the text those specs leave. No spec of 01-21 touches CLAUDE.md :167, :253, :258, AGENTS.md
:232, :374 or pantry-matching.md :99-107.

| Document | Change | Net Δ chars |
|---|---|---|
| CLAUDE.md — outside the two capped blocks | (1) «Family plan», new bullet (new bullet: no existing bullet covers cooked marks): «- Cooked marks: `MealPlan.cookedSlotKeys` holds `slotTargetKey()` keys (`day\|meal\|part\|recipeId`, persisted format), only `arrayUnion`ed, reset by «Sostituisci», never copied; people per meal part from `personsForPart()` — AGENTS.md § 9 "Cooked marks"» (+252). (2) «Pantry matching» :145, starting from the text spec 21 leaves («End a cooking only through `finalizeCookingTx()` … `pantryDeducted` is legacy, read only»): appended «; `targets` close the ad-hoc group (`cookedAt`) inside it, plan parts are marked after it» (+89). (3) «Confirmations and touch» :167, from the de6e64a text: «Deliberate exception: single-slot planner edits (removing a variant, "Svuota slot") skip it — rebuilt in two taps.» → «Deliberate exceptions: single-slot planner edits (removing a variant, "Svuota slot") and «Togli dalla lista» on a cooked ad-hoc group skip it — rebuilt in two taps.» (+50). (4) «Database Collections»: :253 «(items may carry pantryIncluded)» → «(groups may carry cookedAt, items pantryIncluded)» (+17); :256, starting from the text spec 21 leaves, «(pantryDeducted: legacy, read only)» → «(+ targets; pantryDeducted: legacy, read only)» (+11); :258 «; + shopping state:» → «; cookedSlotKeys; + shopping state:» (+16). Measured with node on the exact strings. | **+435** (≤ 450) |
| CLAUDE.md — «Recent Changes» | This spec's dated entry REPLACES the block's single entry (spec 21's, which goes to `git log`); nothing is summed. Entry (594 characters): «### <session date> — Cooking names its meal» · «**Cooking target**: the planner's «Vai alla ricetta» (base and, in the meal editor, each variant) names the meal; cooking from the cookbook asks «Per quale pasto?»; the people come from the plan (`personsForPart`), `CookingSession.targets` records the choice» · «**Cooked marks**: «Termina cottura» marks the plan part (`MealPlan.cookedSlotKeys`, `arrayUnion`) and closes a «Voglio preparare questo» group («Cucinata il…», «Togli dalla lista»); the list compares the pantry with what is still to cook and parks rows of cooked meals in «Già cucinato»». | entry 594 minus spec 21's entry |
| CLAUDE.md — «Guided tests closed» | New first line (≈ 130): «- **<session date> — Cooking target + cooked marks**: A-G on the emulators, tour F <outcome>; <what the tour did not cover>»; the oldest of the eight lines the block holds at that point is removed (its full record is already in `doc/guide/guided-testing.md`), so the block keeps 8. | ≈ 0 |
| AGENTS.md | (1) § 4 «Setup Screen Pattern» :232, first sentence, from the de6e64a text: «**Setup Screen Pattern**: don't create sessions in `useEffect`.» → «… in `useEffect`; the effect only reads (the session, and the meals «Per quale pasto?» offers, `loadTargetChoices`). The meal a planner link names is read with `window.location.search` inside the effect, never `useSearchParams` (it would need a Suspense boundary).» (+247). (2) § 9 «Family model» :374, from the de6e64a text: «The base meal feeds `servingsPlanned − Σ variants[].memberIds.length`, clamped to 0.» → «The base meal feeds `personsForPart(slot, 'base')`: `servingsPlanned` − the members of the planned variants, clamped to 0.» (+38). (3) § 9 «Shopping list scaling» :376, starting from the text specs 12 and 16 leave (12's `collectPlanRecipeIds` sentence and 16's «(non adattata)» clause stay): the first sentence «`buildContributions` scales each contribution with `scaleQuantity(qty, recipe.servings \|\| 4, people)`; variants contribute their own recipe for `memberIds.length` people under their own `recipeTitle`.» → «`buildContributions` takes each part's people from `personsForPart(slot, part)` and scales with `scaleQuantity(qty, recipe.servings \|\| 4, people)`; variants (only `plannedVariants(slot)`: a recipe and at least one member) contribute their own recipe under their own `recipeTitle`; every contribution carries `targetKey` (`slotTargetKey`).» (+138). (4) § 9 «Dedup on `recipeId`» bullet :408, starting from the text spec 07 leaves (ending «group fields are rebuilt, never spread»): appended «; a cooked group (`cookedAt`) restarts fresh: same id, new `addedAt`, items unchecked, no refresh dialog» (+104). (5) § 9, new paragraph «**Cooked marks**» right after «Shopping list scaling» (new paragraph: no existing paragraph covers the link between cooking and the plan): «a cooking session names its meal in `CookingSession.targets` (`CookingTarget[]`, `cooking-targets.ts`): the planner's «Vai alla ricetta» carries `piano`/`giorno`/`pasto`/`parte`, the cookbook entry asks «Per quale pasto?» among this week's uncooked parts and the open ad-hoc group, and a link to a meal already cooked preselects nothing. At «Termina cottura» `finalizeCookingTx` closes the ad-hoc group (`cookedAt`) inside its transaction and `arrayUnion`s the plan keys after the commit, best effort, `updatedAt` untouched. `slotTargetKey` (`day\|meal\|part\|recipeId`) is a PERSISTED format: changing it orphans every mark, like the pantry aliases. List side (pending quantity, «Già cucinato»): [doc/guide/pantry-matching.md](doc/guide/pantry-matching.md#cooked-meals-and-the-list).» (+801). No Quick Reference row is added: the persisted-format warning lives in (5). | **+1,328** |
| doc/guide/pantry-matching.md | (1) New section «Cooked meals and the list» before «Department classification» (new section: no existing section covers it): pending vs week quantity (`aggregatePendingNeeds`, same grouping and merge as the row), «Già cucinato» (`cookedItemIds`, out of progress, pantry info and batch), a cooked ad-hoc group closed in «Cucinata il…» with «Togli dalla lista», the safe failure when a mark is missing (the list is today's) (+~1,100). (2) «How much to buy» :99-107, from the de6e64a text: one sentence «With cooked marks the comparison, the badge and the prefill use the row's pending quantity (meals not cooked yet); the row keeps the week's quantity» (+~150). (3) «End-of-cooking deduction», the write-order bullet as spec 21 leaves it (:133-135, one transaction): appended «`targets` close the ad-hoc group (`cookedAt`) inside it; plan parts are marked after the commit, best effort» (+~120). | **+~1,370** |
| doc/guide/guided-testing.md | Record of this guided test appended to the record list (new entry: no existing entry covers it): fixtures, phases A-G, outcome, what the tour did not cover. | **+~700** |
| WORKFLOW.md § 3 | The `Browser tests:` line re-measured after the whole run (count +4, wall time); same line, new figures. | **≈ 0** |
| Draft Release Temp.md | «✨ New Features», one new bullet «Cucina per un pasto del piano»: the planner link and «Per quale pasto?», people from the plan, «Già cucinato» in the list, «Cucinata il…» on a «Voglio preparare questo» group. | **+~800** |
| README.md | «Weekly Meal Planner» list (:164-), one new line: cooking from a planned meal uses its people, and the shopping list stops counting meals already cooked. | **+~180** |
| DESIGN.md | None (the picker and sections use existing primitives; the cell mark is the redesign's). | 0 |
| Code comments | `meal-plan-slots.ts` header; `buildPlanCopy`/`buildPlanReplacement` docs; `ingredient-aggregator.ts` loop comment; `useShoppingList.ts` DATA FLOW; `cooking-sessions.ts` CHECKLIST; `AdHocRecipeGroup.tsx` doc; `cooking/page.tsx` header; types docs (§ 4.1). | n/a |

---

## 10. Out of scope

- Transactional stock, `finalizeCookingTx` itself, `applyStockChanges`, the end of `pantryDeducted`
  → **21** pantry-stock-transactions (before this spec).
- Stock allocation across rows (`allocatePantryStock`: cooked rows and cooked groups do not consume
  stock; plan first, nearest meal first, then ad-hoc), the «already added to the pantry» memory (D56,
  cooked-meals-2), G1-pantry-6, empty ad-hoc groups, the «Ancora da cucinare: …» line on a partly
  cooked row → **23** pantry-allocation-list. It extends what this spec creates (§ 11, downstream
  readers).
- «Riprendi»/«Ricomincia» for stale sessions (D20): a restart returns to setup and the picker asks
  again → **25** cooking-sessions-stats.
- Offline/error states of the setup reads (here: picker hidden on any failure or after 5 s) → **27**
  offline-certified-reads. Double tap on «Avvia» and write timeout → **28** offline-guarded-writes.
- The two extra reads at cooking setup (`users/{uid}`, the week plan) → **31** startup-reads-performance.
- The «cucinato» mark in the planner cell and an un-mark gesture (also fixes decision 10's
  refill case); visual design of the picker and of the two closed sections → **next planning
  session, redesign**.
- One session cooking several meals (several `targets`, summed people) → **next planning session,
  Batch Cooking** (the array and `slotTargetKeysByPlan` are ready).
- G1-shopping-13 (a checked row that later asks for more) → **23** pantry-allocation-list. G5-7
  («Togli i completati») → **next planning session, shopping list**.
- Doc drift outside what this spec rewrites → **34** docs-tests-alignment.

---

## 11. Contracts and files

Created (shared across the series):
- `type CookingTarget = { kind:'slot'; planId:string; dayIndex:number; mealType:MealType; part:'base'|string; recipeId:string } | { kind:'adhoc'; groupId:string; groupAddedAt:number; recipeId:string }`; `CookingSession.targets?: CookingTarget[] | null` — `src/types/index.ts`.
- `MealPlan.cookedSlotKeys?: string[] | null` — `src/types/index.ts`.
- `slotTargetKey(dayIndex: number, mealType: MealType, part: 'base' | string, recipeId: string): string` (`"d|meal|part|recipeId"`, persisted) — `src/lib/utils/meal-plan-slots.ts`.
- `personsForPart(slot: MealSlot, part: 'base' | string): number | null` — same file.
- `plannedVariants(slot: MealSlot): MealSlotVariant[]` — same file (the one variant filter).
- `IngredientContribution.targetKey: string`; `interface PendingNeed { pendingQuantity: string | null; allCooked: boolean }`; `aggregatePendingNeeds(contributions: IngredientContribution[], cookedKeys: ReadonlySet<string>): Map<string, PendingNeed>` — `src/lib/utils/ingredient-aggregator.ts`.
- **EXPLICIT CHANGE to the contract as first drafted in the planning session**: `adHocTargetKey(groupId, addedAt)` and a `adHocCookedKeys` array on the user document are **not created** (the user document type is `User`, `src/types/index.ts:26`). In their place: `AdHocShoppingRecipe.cookedAt?: number | null` (`src/types/index.ts`), `isAdHocGroupCooked(group: AdHocShoppingRecipe): boolean`, `markAdHocGroupCooked(list: AdHocShoppingRecipe[], target: Pick<Extract<CookingTarget,{kind:'adhoc'}>,'groupId'|'groupAddedAt'>, cookedAt: number): AdHocShoppingRecipe[]`, `formatAdHocCookedDate(cookedAt: number): string` — `src/lib/utils/shopping-state.ts`. Reasons in § 3 decision 1. The decay rule is kept: a refresh (new `addedAt`) never inherits the mark.
- `PlanSlotRef`, `planRecipeHref(recipeId: string, ref: PlanSlotRef): string`, `parsePlanSlotQuery(search: string): PlanSlotRef | null`, `planSlotQueryString(search: string): string`, `cookingTargetKey(target: CookingTarget): string`, `CookingTargetOption`, `listCookingTargetOptions(recipeId: string, plan: MealPlan | null, adHocGroups: AdHocShoppingRecipe[]): CookingTargetOption[]`, `pickInitialTargetKey(options: CookingTargetOption[], ref: PlanSlotRef | null, recipeId: string): string | null`, `slotTargetKeysByPlan(targets: CookingTarget[]): Map<string, string[]>` — `src/lib/utils/cooking-targets.ts` (new).
- `markMealPlanSlotsCooked(planId: string, keys: string[]): Promise<void>` — `src/lib/firebase/meal-plans.ts`.
- `createCookingSession(recipeId: string, userId: string, servings?: number, targets: CookingTarget[] = []): Promise<string>` — `src/lib/firebase/cooking-sessions.ts` (additive parameter with a default).
- `CookingTargetPicker({ options, selectedKey, onSelect })` — `src/components/recipe/cooking-target-picker.tsx`; `CookedItemsSection({ items })` — `src/components/shopping-list/CookedItemsSection.tsx`.
- `TARGET_READS_TIMEOUT_MS = 5000`, `settleWithin<T>(promise: Promise<T>, ms: number): Promise<T>` — `src/lib/utils/cooking-targets.ts`.
- `UseShoppingListReturn.cookedItemIds: Set<string>`; `UseShoppingListReturn.pendingById: ReadonlyMap<string, PendingNeed>`; `ShoppingListQueryData.pendingById: Map<string, PendingNeed>` — `src/lib/hooks/useShoppingList.ts`.
- `ShoppingListContentProps.cookedItemIds: Set<string>`, `ShoppingListContentProps.pendingById: ReadonlyMap<string, PendingNeed>` (required props) — `src/components/shopping-list/ShoppingListContent.tsx`; `MealSlotCellProps.planId?: string` — `src/components/meal-planner/MealSlotCell.tsx`; `MealSlotEditorSheetProps.planId: string | null` — `src/components/meal-planner/MealSlotEditorSheet.tsx`.

**The two sources of the «cucinato» mark in the series** (every later spec uses exactly these):
- plan rows: `UseShoppingListReturn.cookedItemIds: Set<string>` (row ids of `aggregateIngredients` whose
  meals are all in `MealPlan.cookedSlotKeys`). There is no `cookedOnlyIds`.
- «Voglio preparare questo» groups: `AdHocShoppingRecipe.cookedAt?: number | null`, read through
  `isAdHocGroupCooked(group: AdHocShoppingRecipe): boolean`. There is no `adHocTargetKey` and no
  `adHocCookedKeys`; a refresh (new `addedAt`) never inherits `cookedAt`.

Downstream readers (aligned with these names in their own specs):
- Spec 07 (`07-shopping-persistence-companions.md`): its `upsertAdHocRecipeGroup` rebuilds the
  group with named fields, never spread, so `cookedAt` and the `groupAddedAt` an ad-hoc `CookingTarget`
  recorded do not survive a refresh; this spec adds the cooked-group branch inside that function (§ 4.5).
- Spec 23 (`23-pantry-allocation-list.md`): extends `PendingNeed` with `firstPending` (its own
  declared contract change), reuses `CookedItemsSection`, `cookedItemIds`, `pendingById` and
  `isAdHocGroupCooked`; its `checkedForPantry` pending quantity is already in place here.
- Spec 25 (`25-cooking-sessions-stats.md`): reads `riprendi` the same way,
  `window.location.search` inside an effect, and its `enterSetupMode` wraps the no-session path that
  calls `loadTargetChoices` (which reads the four plan keys through `parsePlanSlotQuery`).
- Spec 26 (`26-planner-shuffle-week-handoff.md`): its `lista-spesa/page.test.tsx` mock carries
  this spec's `cookedItemIds: new Set()` and spec 23's fields. `pendingById` can stay out because the
  page only forwards it to the stubbed `ShoppingListContent`. The spec also extends this spec's
  `ShoppingListContent.test.tsx` with `onOpenPlanner`.

Used:
- Spec 21: `finalizeCookingTx(args: FinalizeCookingArgs): Promise<'done' | 'already-finished'>` — **extended here**: `FinalizeCookingArgs` gains `targets: CookingTarget[]` (required), the field spec 21 created the interface without and handed to this spec; `runFinalizeTransaction` gains a `cookedAt: number` parameter. Result: `{ userId; sessionId; recipe; servings; changes; aliases; targets }`.
- Spec 06: `mutateAdHocShoppingList`, module `shopping-state.ts` (ops spread groups, so `cookedAt` survives), `ShoppingListQueryData`, `UseShoppingListReturn` (both extended additively).
- Spec 07: `upsertAdHocRecipeGroup` (**behaviour change**: cooked group restarts, result `'added'`), `useAdHocGroupStatus` (**behaviour change**: a cooked group is `'absent'`; type unchanged), `adHocShoppingQueryKey`, `seedAdHocGroup`.
- Spec 08: `getMealPlanByWeek`, `PlanContent`, `buildPlanReplacement` (**extended**: `cookedSlotKeys: []`), `seedWeekPlan` (**extended**: optional `cookedSlotKeys`).
- Spec 09: `PlanPatch`/`mutateMealPlan` unchanged — relied on: the patch never carries `cookedSlotKeys`.
- Spec 12: `findDeletedPlanMeals` (now built on `plannedVariants`/`personsForPart`, the constraint it handed over); its test files for `MealSlotCell`, `MealSlotEditorSheet`, `AdHocRecipeGroup`.
- Existing: `getMealPlan(planId: string, userId: string): Promise<MealPlan | null>` (`src/lib/firebase/meal-plans.ts:61`) — **live**: `loadTargetChoices` calls it (so do specs 08, 09 and 29), so the dead-code elision after spec 34 skips it, as spec 13 § 10 states; `getUserProfile(userId: string): Promise<User | null>` (`src/lib/firebase/user-profile.ts:6`); `getCurrentWeekMonday(): string` (`src/lib/constants/seasons.ts:130`); `MEAL_LABELS`, `SELECTABLE_MEAL_TYPES` (`src/lib/constants/meal-types.ts`); `aggregateIngredients` (`src/lib/utils/ingredient-aggregator.ts`); the query key `['shoppingList', uid]` (as `invalidateShoppingList` uses it, `src/lib/hooks/useMealPlanner.ts:153`).

Files touched:
- New: `src/lib/utils/cooking-targets.ts`, `src/lib/utils/cooking-targets.test.ts`, `src/components/recipe/cooking-target-picker.tsx`, `src/components/recipe/cooking-target-picker.test.tsx`, `src/components/shopping-list/CookedItemsSection.tsx`, `src/components/shopping-list/ShoppingListContent.test.tsx`, `src/lib/firebase/cooking-sessions.test.ts`, `e2e/cooking-targets.spec.ts`.
- Changed: `src/types/index.ts`, `src/lib/utils/meal-plan-slots.ts` (+test), `src/lib/utils/ingredient-aggregator.ts` (+test), `src/lib/utils/shopping-state.ts` (+test), `src/lib/firebase/meal-plans.ts` (+test), `src/lib/firebase/cooking-sessions.ts`, `src/lib/firebase/cooking-finalize.ts` (+test), `src/lib/hooks/useShoppingList.ts` (+test), `src/lib/hooks/useAddToAdHocShoppingList.ts`, `src/components/shopping-list/ShoppingListContent.tsx`, `src/components/shopping-list/AdHocRecipeGroup.tsx` (+test), `src/components/meal-planner/MealSlotCell.tsx` (+test), `src/components/meal-planner/MealSlotEditorSheet.tsx` (+test), `src/components/meal-planner/WeeklyCalendarGrid.tsx`, `src/components/recipe/recipe-detail.test.tsx`, `src/app/(dashboard)/pianificatore/page.tsx`, `src/app/(dashboard)/lista-spesa/page.tsx`, `src/app/(dashboard)/ricette/[id]/page.tsx`, `src/app/(dashboard)/ricette/[id]/cooking/page.tsx`, `e2e/support/backend.ts`.
- Docs: `CLAUDE.md`, `AGENTS.md`, `doc/guide/pantry-matching.md`, `doc/guide/guided-testing.md`, `WORKFLOW.md` (§ 3 line), `Draft Release Temp.md`, `README.md`.

---

## 12. Size and model

**L** — four defects across planner, cooking setup, closing transaction and shopping list; two new
persisted fields plus one on the session; ~25 files with tests, 4 E2E tests. **Opus 5.5 · medium**:
it creates and uses shared contracts (`CookingTarget`, `slotTargetKey`, `personsForPart`,
`aggregatePendingNeeds`, `finalizeCookingTx`'s `targets`) that specs 23, 25 and the Batch Cooking
session build on, and it declares one contract change. Medium is enough: every choice is made here
and the pure code is already written and run; nothing calls for high effort.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **L**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/22-cooking-target-cooked-marks.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/22-cooking-target-cooked-marks.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 22 nella tabella dell'indice passano a «implemented <data>»
```
