# 26 — Planner shuffle fixes and the week handed from planner to shopping list

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 06, 08, 09, 12, 17, 22, 23 · **Size**: M · **Model**: Opus 5.5 · medium

Line numbers are dated **commit de6e64a, 2026-12-10** unless a later spec is named. The session that
implements this spec starts from the code left by specs 01-25. Earlier specs that move code this spec
touches (read in their specs):
- **spec 08** (plan-week-uniqueness-loading): `pianificatore/page.tsx` init gets `loadStatus` /
  `initAttempt` (spec 08 § 4.6), chips open a plan by id (`handleOpenSavedPlan(plan)`, label
  `formatWeekChipLabel(...) + rank suffix`), `recipesAvailability` gating; new test files
  `src/lib/hooks/useMealPlanner.test.tsx` and `src/app/(dashboard)/pianificatore/page.test.tsx`; new E2E
  helpers `mondayOfWeekFromNow(weeks)`, `seedWeekPlan(user, plan)`, `weekPlans(user, week)` in
  `e2e/support/backend.ts`.
- **spec 09** (plan-transactional-writes): `addMealType` becomes `plan = latestPlanRef.current` →
  `prefilled = buildShuffledSlots(...)` → `runPlanOp(fresh => withMealType(fresh, mealType, prefilled))`
  (spec 09 § 4.3); `reshuffleSlot` keeps its pick on `latestPlanRef.current`.
- **spec 17** (categories-seasons-filters): `reshuffleSlot(dayIndex, mealType, recipes, knownCategoryIds)`;
  `getRecipeCategoryIds(recipe, knownCategoryIds?)` (optional second argument); `matchesSeason` body becomes
  a delegate of `recipeMatchesSeasonFilter` (`src/lib/utils/recipe-seasons.ts`, spec 17 § 4; signature
  unchanged); AGENTS.md:387 rewritten (spec 17 § 9).
- **specs 06 / 12 / 22 / 23** add fields to `useShoppingList`'s return and to `lista-spesa/page.tsx`
  (`planError`, `adHocError`, `retry`, `deletedPlanMeals`, spec 22's `cookedItemIds: Set<string>`), and the
  page calls 12's `useRecipeLookup` (spec 12 § 4.6b); spec 22 creates `src/components/shopping-list/ShoppingListContent.test.tsx`. The week state of the list page
  (`useState(getCurrentWeekMonday)`, `:30`) is untouched by all of them.
- **spec 17** also adds a 13th test to `meal-plan-shuffle.test.ts` («should read the legacy season»).

Scope: the shuffle, the week labels and the week handed between planner and list. No Firestore schema change, no
rule, no index, no route.

## 1. The problem today

### G1-planner-4 — «Riempi con shuffle» on an added meal repeats recipes already in the week
- Path: `src/lib/hooks/useMealPlanner.ts`, `addMealType`, lines 537-570 (call at :549-555);
  `src/lib/utils/meal-plan-shuffle.ts`, `buildShuffledSlots`, lines 45-77.
- Today: `addMealType` calls `buildShuffledSlots(recipes, { activeMealTypes: [mealType], ... })` with no
  knowledge of the plan's slots, and the generator starts from an empty set:
  ```ts
  // meal-plan-shuffle.ts:50
  const usedRecipeIds = new Set<string>();
  ```
  `ShuffleConfig` (:19-30) has no field to seed it. Case: 30 recipes, pranzo + cena already filled with 14
  distinct recipes, add colazione with autofill → at least one recipe already in the week in 99.5% of runs
  (planning-session run, § 4.6; analytic 1 − C(16,7)/C(30,7) = 99.4%), while 16 recipes are unused. AGENTS.md:390
  promises «no repeats within the week as long as the pool allows».
- Class sibling: `reshuffleSlot` (`useMealPlanner.ts:443-448`) seeds `usedRecipeIds` from base recipes only;
  a recipe used as a variant (`variants[].existingRecipeId`) can come back as the re-rolled base.
- Severity: medium.

### G1-planner-5 — the same recipe at lunch and dinner on the same day
- Path: `src/lib/utils/meal-plan-shuffle.ts`, `pickForDays`, lines 165-185 (reuse loop :173-182).
- Today: once the unused recipes run out, the reuse loop only avoids the previous pick of the same meal type:
  ```ts
  // meal-plan-shuffle.ts:178-180
  const isBackToBack =
    result.length > 0 && result[result.length - 1].id === recipe.id && shuffledAll.length > 1;
  if (isBackToBack) continue;
  ```
  It has no idea which recipes a day already has. Case: 10 recipes, pranzo + cena, 7 days → 34.5% of plans
  have a day with lunch = dinner (planning-session run, 10,000 draws), though an assignment without it always exists.
  `addMealType` (G1-planner-4) makes it possible with any cookbook size.
- Severity: medium.

### G1-planner-6 — the preferred category is ignored, or shrunk to one dish, because the season is relaxed first
- Path: `src/lib/utils/meal-plan-shuffle.ts`, `buildCandidatePool`, lines 140-158.
- Today: the seasonal threshold is measured on every allowed recipe (:148-149); the preferred-category filter
  runs after, inside the seasonal pool (:151-155):
  ```ts
  const seasonal = allowed.filter(r => matchesSeason(r, season));
  const base = seasonal.length >= MIN_SEASONAL_POOL ? seasonal : allowed;
  ...
  const preferredOnly = base.filter(r => getRecipeCategoryIds(r).includes(preferredId));
  if (preferredOnly.length > 0) return preferredOnly;
  ```
  Case 1 (summer, pranzo prefers «Primi»): 10 summer desserts + 6 winter primi → the pool is the 10 desserts,
  no primo at all. Case 2: add 1 summer primo → pool `[that primo]` → the same dish on all 7 lunches
  (planning-session run, § 4.6). `pickReshuffledRecipe` (:106-111) applies the opposite order (category, then season).
- Severity: medium.

### G1-planner-11 — saved-plan chip «30-6 dic» on a week across two months
- Path: `src/app/(dashboard)/pianificatore/page.tsx`, `formatWeekChipLabel`, lines 701-707 (used at :484).
- Today: `` `${start.getDate()}-${end.getDate()} ${end month}` `` — `'2026-11-30'` → «30-6 dic».
  `PlannerHeader.formatWeekLabel` (`PlannerHeader.tsx:151-168`) handles the case (:161-165).
- Severity: low.

### G1-defect-classes-17 — shopping list header «28-3 gennaio 2027»
- Path: `src/app/(dashboard)/lista-spesa/page.tsx`, `formatWeekLabel`, lines 22-27 (used at :145).
- Today: same pattern as above with month and year of the Sunday: `'2026-12-28'` → «28-3 gennaio 2027»,
  `'2026-11-30'` → «30-6 dicembre 2026». Three formatters for one concept; only the header's is right.
- Severity: low.

### G6-g6-g6-week-handoff-planner-to-list-1 — the list always opens the current week
- Path: `src/app/(dashboard)/lista-spesa/page.tsx`, `ListaSpesaPage`, line 30 (+ :103-109, :138-150).
- Today: `const [weekStartDate, setWeekStartDate] = useState(getCurrentWeekMonday);`. No channel carries the
  planner's week: every entry is a fixed `href="/lista-spesa"` (`sidebar.tsx:41`, `more-sheet.tsx:20`,
  `PantryDesktopSidebar.tsx:66`); no `useSearchParams` and no `sessionStorage` in `src`. Case: Sunday, the
  user plans next week in the planner (`handleNextWeek`, `pianificatore/page.tsx:320-324`) and opens the list
  → it shows the current week («Nessun piano per questa settimana» or last week's list, already checked).
  Recoverable with one tap on →; no data lost.
- Severity: medium (verified, downsized from high).

### G6-g6-g6-week-handoff-planner-to-list-2 — checks and «Aggiungi alla dispensa» act on the week shown, which is the wrong one
- Path: `src/lib/hooks/useShoppingList.ts` persistence effect :437-466;
  `src/components/shopping-list/ShoppingListContent.tsx` `checkedForPantry` :212-223, button :301-306.
- Today: writes are consistent with the screen (they go to the plan of the week shown), but the week shown is
  the calendar week, not the one being shopped for (root: `lista-spesa/page.tsx:30`). A user who does not
  read the date checks items on last week's plan; «Aggiungi alla dispensa» proposes last week's checked rows
  not covered by stock (a sheet to confirm, so one tap writes nothing).
- Severity: medium. Same root as -1; closed by it.

### G6-g6-g6-week-handoff-planner-to-list-3 — «Vai al pianificatore» loses the list's week
- Path: `src/components/shopping-list/ShoppingListContent.tsx`, empty state, lines 119-136 (`<Link
  href="/pianificatore">` at :128); planner `init()` `pianificatore/page.tsx:129-143`.
- Today: from the list on week N+1 (no plan), the CTA opens the planner on the current week N; if N has no plan
  the setup is preset on N (`initialWeekStartDate`, :514; `MealPlanSetupForm` has no week picker, :69, :91),
  so «Crea» writes N.
- Severity: medium.

### G6-g6-g6-week-handoff-planner-to-list-4 — back on the planner, the week is lost
- Path: `src/app/(dashboard)/pianificatore/page.tsx`, line 88 and `init()` 124-152;
  `useMealPlanner.ts:107`.
- Today: the viewed week is React state only; every remount (return from a recipe opened in a cell,
  `MealSlotCell.tsx:253`, or from the list) runs `init()` on `getCurrentWeekMonday()` (:130, :135, :138).
  No risk of a duplicate plan (verified); the user re-navigates by hand.
- Class sibling: `handleNewPlan` (:332-338) uses `currentPlan?.weekStartDate ?? getCurrentWeekMonday()`: on
  the setup of a week without a plan (`currentPlan` null), «Nuovo piano» silently moves the setup back to
  the current week.
- Severity: medium.

### G6-g6-g6-week-handoff-planner-to-list-5 — the list never says which week is «this week» and has no way back
- Path: `src/app/(dashboard)/lista-spesa/page.tsx`, lines 30, 138-150.
- Today: the strip shows «Settimana del» + range; no current-week mark, no return button (the planner has
  «Oggi», `PlannerHeader.tsx:89-100`, computed per render from `isCurrentWeek`, `pianificatore/page.tsx:112`).
  The midnight case is secondary: neither page re-renders on its own.
- Severity: low.

---

## 2. Goal and acceptance criteria

- **AC1** — Autofill of an added meal type never places a recipe already in the week as shown on this device
  (base or variant) while an unused recipe of its pool exists; the week's recipes stay usable when the pool
  runs out (no empty slot). A slot another phone wrote after this screen loaded is not seen by the seeding
  (D44: the transaction merges, it does not re-shuffle). Proof: Jest `meal-plan-shuffle.test.ts` T1-T3;
  `useMealPlanner.test.tsx` H1; guided C2.
- **AC2** — The shuffle never serves one recipe twice on the same day while another candidate exists; same
  day is avoided before back-to-back. Proof: T4-T6.
- **AC3** — With a preferred category that has at least one allowed recipe, the pool is that category only:
  in-season recipes first, then its out-of-season ones (D38), never another category. Without allowed
  preferred recipes, today's rule applies. Proof: T7-T9 + the existing «honours a preferred category»; guided C1.
- **AC4** — A meal type without preference keeps today's pool (season relaxed below 5 seasonal recipes) and
  today's no-repeat phase. Only the reuse order changes (same day avoided before back-to-back). Proof: the 13
  existing tests of `meal-plan-shuffle.test.ts` (12 today, run 12/12 green, + spec 17's legacy-season test),
  unchanged and green.
- **AC5** — ↺ re-roll does not return a recipe used as a variant this week while an unused one exists. A
  recipe used only as a variant now counts as used like a base: when every other recipe is used this week,
  `pickReshuffledRecipe` returns `null` and the slot shows today's toast «Non ho altre ricette adatte per
  rimescolare questo slot» (`useMealPlanner.ts:457-459`), exactly as it already does when the others are all
  bases. Proof: H2.
- **AC6** — Every week label names both months when the week crosses them (list header, saved-plan chips);
  the planner header text is byte-identical to today. Proof: `week-labels.test.ts` L1-L2; page test P3;
  the comparison over 104 weeks run in the planning session (§ 4.6).
- **AC7** — The list opens on the last week viewed in the planner in this app session (D30). The week is
  remembered in memory only: a new start of the app (a reload, a new or duplicated tab, a relaunch of the
  installed app) opens the current week, and so does a week remembered during an earlier calendar week (an
  app left in the background for days). No idle timeout. Proof: `planner-week-memory.test.ts` M1-M5; list
  page test S1-S2; E2E W1 (check written on the next week's plan document), W4 (after a reload a meal lands
  on the current week's plan); guided E (calendar week changed under a running app).
- **AC8** — The list labels the week «Questa settimana» / «Settimana prossima» / «Settimana scorsa» (else
  «Settimana del») and shows «Questa settimana» when not on the current week; the button returns to it.
  Proof: S3; E2E W1 (check written on the current plan after the button).
- **AC9** — The planner reopens the remembered week after a detour inside the app and opens the current week
  after a reload or a new start of the app (adopted). Proof: P1-P2; E2E W2 (a meal added after the detour
  lands on the next week's plan), W4.
- **AC10** — «Vai al pianificatore» from the list's empty state opens the planner on the list's week. Proof:
  S4; E2E W3 (manual plan created with the list's week).
- **AC11** — «Nuovo piano» from the setup of a week without a plan keeps that week. Proof: P4.
- **AC12** — Browsing the list (← → and «Questa settimana») never writes the remembered week; only «Vai al
  pianificatore» hands the list's week over. Proof: S5 (browsing), S4 (hand-over).
- **AC13** — Nothing is written to browser storage (no sessionStorage, no localStorage, no URL parameter)
  and a malformed week is never remembered, so no stored value can bring a page to a wrong week. Proof:
  M4 (a malformed, non-Monday or impossible week is never remembered); M5 (after a remember,
  `sessionStorage` and `localStorage` stay empty and a fresh module forgets the week).

---

## 3. Decisions

Owner (from the series index § 4):
- **D38 (2026-12-10)** — shuffle, preferred category with few in-season recipes: «Usa anche le fuori
  stagione».
- **D30 (2026-12-10)** — shopping list: opens «L'ultima vista nel pianificatore»; button «Questa
  settimana»; «a una nuova apertura dell'app riparte dalla corrente».
- **D44 (2026-12-10)** — two phones on the plan: «Unire da sole» (spec 09's transaction): the autofill's
  `prefilled` slots are computed on the screen state and merged by `withMealType` on the fresh document;
  unchanged here.

Adopted by the planner (reversible, in the series index § 4), made precise on 2026-12-10: «pianificatore a una
nuova visita torna alla settimana corrente» means — the week viewed is remembered **in memory**, between
planner and list, for the whole app session; it returns to the current week at a new start of the app (a
reload included) **and** when the calendar week has changed since it was remembered (an app left open in
the background for days). No idle timeout. The rule is pure code with «today» passed in, tested under
mutation. This answers the question the defect record put to the owner: «se a una nuova visita (non a una
navigazione interna) il pianificatore debba comunque tornare alla settimana corrente» (defect
G6-g6-g6-week-handoff-planner-to-list-4): internal navigation keeps the week; a new start returns to the current one.

Adopted here (reversible):
1. **Remembered week in a module-level `Map`** (`plannerWeekMemory` in `planner-week-memory.ts`), keyed by
   uid, value `{ weekStartDate, rememberedInWeek }`. Why: the memory lives exactly as long as the loaded
   JavaScript — client navigation keeps it; a reload, a new tab, a duplicated tab or a relaunch of the
   installed app starts empty, which is the adopted lifetime (sessionStorage would survive a reload and be
   copied into a duplicated tab; localStorage would reach the next opening). No URL parameter, so no
   `useSearchParams` + `<Suspense>` boundary in two client pages and the fixed sidebar/bottom-bar links keep
   working. An app resumed from the background is still the same JavaScript: `rememberedInWeek` drops a
   value written during an earlier calendar week, so on Monday both pages start from the new current week.
   Keyed by uid because signing out and in as another user does not reload the page. All of this is
   written in the module's WHY comment.
2. **Only the planner writes it**, plus the list's «Vai al pianificatore», which hands its week over before
   navigating. Why: D30 says «l'ultima vista nel pianificatore»; browsing the list does not move the planner.
3. **No hint «c'è un piano per la settimana dopo»** on the list. Why: the root (wrong initial week) is
   closed by D30; the hint costs an extra plan read per list open. Heir in § 10.
4. **Preferred category = hard filter with the season relaxed inside it, as ordered tiers**: in-season
   preferred recipes are drawn before any out-of-season one; no threshold. Why: D38 is literally «use the
   out-of-season ones rather than repeat»; tiers keep in-season first whenever they suffice, without inventing
   a number. Meal types without preference keep `MIN_SEASONAL_POOL = 5` (out of scope to change).
5. **Same-day avoidance beats back-to-back avoidance** when both cannot hold. Why: lunch = dinner is the
   defect the user sees; yesterday's dinner again tonight is the lesser repeat.
6. **Existing slots seed the generator; they are never removed from the pool.** Why: a small cookbook must
   still fill every slot (verification note of G1-planner-4).
7. **Cross-year long label keeps today's header text** («28 dicembre – 3 gennaio 2027», no start year). Why:
   byte-identical header (no layout risk at 390 px next to «Oggi»); it reads unambiguously.
8. **List week button text «Questa settimana»** (D30's word) on the list only; the planner keeps «Oggi».
   Alignment of the two goes to the redesign (§ 10).
9. **The list reads the remembered week in its `useState` initializer.** Why: `ProtectedRoute`
   (`components/auth/protected-route.tsx:21-28`) renders dashboard pages only once `user` is set, so the
   first render already knows the uid and the list never fetches the wrong week first.
10. **A variant counts as used for the ↺ re-roll, with no extra fallback tier in `pickReshuffledRecipe`.**
    Why: the generator and the re-roll then share one notion of «used this week»; a tiny cookbook already
    gets «Non ho altre ricette adatte» when every other recipe is a base, and adding a «reuse» tier would
    change that existing, tested behaviour («returns null when no alternative exists»,
    `meal-plan-shuffle.test.ts:189-199`).
11. **One slot-level helper for «the recipes a slot puts on the table»**: new `collectSlotRecipeIds(slot)` in
    `ingredient-aggregator.ts`, used by `collectPlanRecipeIds` and by the shuffle's week seeding. Why: no
    second copy of the base + variants rule; it lives next to `collectPlanRecipeIds`, whose docblock already
    owns that contract (`ingredient-aggregator.ts:47-55`).
12. **Short chip labels carry no year**, as today. Why: chips are ordered newest first
    (`getUserMealPlans`, `orderBy('weekStartDate', 'desc')`, `meal-plans.ts:84`) and 8 are shown before
    «Mostra tutti (n)» (`MAX_SAVED_PLAN_CHIPS = 8`, `pianificatore/page.tsx:699`), so two same-named weeks a year apart sit far apart in a list read top-down; a
    year in the chip is a redesign choice (§ 10).

No earlier decision is reversed.

---

## 4. The solution

### 4.1 Schema and data
- Firestore: nothing. `MealSlot`, `MealPlan`, rules, indexes unchanged. No migration.
- Browser: nothing persisted. One in-memory value per uid, `{ weekStartDate: 'YYYY-MM-DD', rememberedInWeek:
  'YYYY-MM-DD' }` (both Mondays), held by the module-level `plannerWeekMemory`; never in sessionStorage,
  localStorage or the URL.

### 4.2 Pure modules (written and run, § 4.6)

**`src/lib/utils/meal-plan-shuffle.ts`** — full new content. Public API: `buildShuffledSlots`,
`pickReshuffledRecipe`, `matchesSeason`, `ShuffleConfig` (+ `existingSlots`), `ShuffleResult` — all names and
signatures kept. Private: `buildCandidatePool` → `buildCandidateTiers`; `pickForDays` gets days and the
per-day map. The week seeding reads slots through the new `collectSlotRecipeIds` (below). `matchesSeason`
keeps the body spec 17 leaves (the `recipeMatchesSeasonFilter` delegate) and is not shown.

**`src/lib/utils/ingredient-aggregator.ts`** — new export next to `collectPlanRecipeIds` (`:56-63`), which
becomes a one-liner over it (its docblock `:47-55` stays):
```ts
/**
 * Cookbook recipes one slot puts on the table: the base meal and every variant.
 * The single place that knows where a slot keeps its recipe ids — collectPlanRecipeIds
 * and the shuffle's week seeding both go through it.
 */
export function collectSlotRecipeIds(slot: MealSlot): string[] {
  return [
    ...(slot.existingRecipeId ? [slot.existingRecipeId] : []),
    ...(slot.variants ?? [])
      .map(variant => variant.existingRecipeId)
      .filter((id): id is string => !!id),
  ];
}

export function collectPlanRecipeIds(plan: MealPlan): string[] {
  return plan.slots.flatMap(collectSlotRecipeIds);
}
```
`MealSlot` is already imported (`:1`). Output of `collectPlanRecipeIds` identical, order included (guarded by
the existing `ingredient-aggregator.test.ts:539-559`, run today: green).

**`src/lib/utils/meal-plan-shuffle.ts`**:
```ts
import { MealSlot, MealType, MealTypeConfig, Recipe, Season } from '@/types';
import { collectSlotRecipeIds } from '@/lib/utils/ingredient-aggregator';
import { getRecipeCategoryIds } from './recipe-categories';
import { recipeMatchesSeasonFilter } from './recipe-seasons'; // as spec 17 leaves it, for matchesSeason

/**
 * Local (no-AI) meal-plan generator.
 *
 * Builds a candidate weekly plan purely from the user's own cookbook, honouring
 * the season and the per-meal-type category preferences/exclusions. It only
 * assigns existing recipes — it never invents new ones — and the result is meant
 * to be edited by hand afterwards.
 */

const FULL_WEEK = [0, 1, 2, 3, 4, 5, 6];

// Below this many seasonal candidates the season filter is relaxed, so a sparse
// cookbook still produces a usable plan instead of mostly empty slots. Applies to a
// meal type WITHOUT a preferred category; a preferred category relaxes the season
// inside itself instead (see buildCandidateTiers).
const MIN_SEASONAL_POOL = 5;

export interface ShuffleConfig {
  season: Season;
  activeMealTypes: MealType[];
  activeDays?: number[] | null;
  mealTypeConfigs?: Partial<Record<MealType, MealTypeConfig>> | null;
  /**
   * People every generated slot is planned for (MealSlot.servingsPlanned).
   * Omitted/null produces legacy slots whose quantities are never scaled — callers
   * that know the family size must pass it, the generator has no profile access.
   */
  defaultServingsPlanned?: number | null;
  /**
   * Slots already in the plan (a meal type added to a running week). Their recipes,
   * base and variants, count as used this week and as already eaten on their day:
   * the generator avoids them while the pool allows, never removes them from it.
   * Omitted/null = an empty week (setup).
   */
  existingSlots?: MealSlot[] | null;
}

export interface ShuffleResult {
  slots: MealSlot[];
  /** Meal types left empty because no recipe matched their filters. */
  unfilledMealTypes: MealType[];
}

/**
 * Generates slots for every active meal type across the active days.
 *
 * Recipes are spread to avoid repetition across the whole week first (existing
 * slots included); when a pool is too small to avoid it, a reused recipe is
 * kept off a day that already has it and off the previous day of the same meal
 * type, as long as another candidate exists. A meal type whose candidate pool is
 * empty is reported in `unfilledMealTypes` and its slots are left blank.
 */
export function buildShuffledSlots(recipes: Recipe[], config: ShuffleConfig): ShuffleResult {
  const days = config.activeDays && config.activeDays.length > 0 ? config.activeDays : FULL_WEEK;

  const slots: MealSlot[] = [];
  const unfilledMealTypes: MealType[] = [];
  const usedRecipeIds = new Set<string>();
  const recipesByDay = new Map<number, Set<string>>();

  const markUsed = (dayIndex: number, recipeId: string) => {
    usedRecipeIds.add(recipeId);
    const onDay = recipesByDay.get(dayIndex) ?? new Set<string>();
    onDay.add(recipeId);
    recipesByDay.set(dayIndex, onDay);
  };

  for (const slot of config.existingSlots ?? []) {
    for (const recipeId of collectSlotRecipeIds(slot)) markUsed(slot.dayIndex, recipeId);
  }

  for (const mealType of config.activeMealTypes) {
    const tiers = buildCandidateTiers(recipes, config.season, config.mealTypeConfigs?.[mealType] ?? null);

    if (tiers.length === 0) {
      unfilledMealTypes.push(mealType);
      continue;
    }

    const assignments = pickForDays(tiers, days, usedRecipeIds, recipesByDay);
    days.forEach((dayIndex, i) => {
      const recipe = assignments[i];
      markUsed(dayIndex, recipe.id);
      slots.push({
        dayIndex,
        mealType,
        existingRecipeId: recipe.id,
        newRecipe: null,
        recipeTitle: recipe.title,
        servingsPlanned: config.defaultServingsPlanned ?? null,
        variants: null,
      });
    });
  }

  return { slots, unfilledMealTypes };
}

// pickReshuffledRecipe (today :79-116) and matchesSeason (:118-123, as spec 17 leaves it): unchanged.

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Builds the candidate recipes for one meal type, as tiers drawn in order: a
 * recipe of a later tier is used only once the earlier tiers have no unused
 * recipe left. Excluded categories are always removed.
 *
 * - With a preferred category that has at least one allowed recipe, the category
 *   is a hard filter and the season is relaxed INSIDE it: its in-season recipes
 *   first, then its out-of-season ones — never a recipe of another category, and
 *   an out-of-season recipe rather than a repeat.
 * - Otherwise one tier: the in-season recipes when at least MIN_SEASONAL_POOL of
 *   them exist, else every allowed recipe.
 *
 * The pool is deliberately NOT meal-specific: nothing here knows that a
 * spuntino should be lighter than a cena. Without a mealConfig every meal type
 * draws from the whole cookbook — the per-meal category rules of the setup form
 * are the user's only lever, and since they are never persisted on the plan a
 * meal type added later (addMealType with autofill) always gets `null` here.
 *
 * @returns Non-empty tiers only; [] when no recipe is allowed at all.
 */
function buildCandidateTiers(
  recipes: Recipe[],
  season: Season,
  mealConfig: MealTypeConfig | null
): Recipe[][] {
  const excluded = new Set(mealConfig?.excludedCategoryIds ?? []);
  const allowed = recipes.filter(r => !getRecipeCategoryIds(r).some(id => excluded.has(id)));

  const preferredId = mealConfig?.preferredCategoryId ?? null;
  if (preferredId) {
    const preferred = allowed.filter(r => getRecipeCategoryIds(r).includes(preferredId));
    if (preferred.length > 0) {
      const inSeason = preferred.filter(r => matchesSeason(r, season));
      const outOfSeason = preferred.filter(r => !matchesSeason(r, season));
      return [inSeason, outOfSeason].filter(tier => tier.length > 0);
    }
  }

  const seasonal = allowed.filter(r => matchesSeason(r, season));
  const pool = seasonal.length >= MIN_SEASONAL_POOL ? seasonal : allowed;
  return pool.length > 0 ? [pool] : [];
}

/**
 * Returns one recipe per entry of `days`, in the same order.
 *
 * Recipes not yet used anywhere in the week come first (no repeats), tier by
 * tier. When they run out, recipes are reused in a shuffled rotation, skipping
 * a candidate already on that day (another meal or a variant) or equal to the
 * previous day's pick, as long as another candidate exists — a pool of one
 * still fills every day.
 */
function pickForDays(
  tiers: Recipe[][],
  days: number[],
  usedRecipeIds: Set<string>,
  recipesByDay: Map<number, Set<string>>
): Recipe[] {
  const fresh = tiers.flatMap(tier => shuffle(tier.filter(r => !usedRecipeIds.has(r.id))));
  const rotation = shuffle(tiers.flat());
  const result: Recipe[] = [];
  let cursor = 0;

  days.forEach((dayIndex, i) => {
    if (i < fresh.length) {
      result.push(fresh[i]);
      return;
    }

    const onDay = recipesByDay.get(dayIndex);
    const previousId = result.length > 0 ? result[result.length - 1].id : null;
    const sameDay = (r: Recipe) => !!onDay?.has(r.id);
    const backToBack = (r: Recipe) => r.id === previousId;
    // Strictest first; the last check accepts anything, so a pick always exists.
    const checks: Array<(r: Recipe) => boolean> = [
      r => !sameDay(r) && !backToBack(r),
      r => !sameDay(r),
      r => !backToBack(r),
      () => true,
    ];

    for (const check of checks) {
      const offset = rotation.findIndex((_, k) => check(rotation[(cursor + k) % rotation.length]));
      if (offset === -1) continue;
      const index = (cursor + offset) % rotation.length;
      result.push(rotation[index]);
      cursor = index + 1;
      return;
    }
  });

  return result;
}

// shuffle (today :187-195): unchanged.
```
Notes: a fresh recipe is never on any day (`recipesByDay` ⊆ `usedRecipeIds`), so the fresh phase needs no
day check. `tiers.length === 0` replaces `pool.length === 0` for `unfilledMealTypes`. Explicit `null`s on
every slot as today.

**`src/lib/utils/week-labels.ts`** (new):
```ts
import { addWeeksToDateString } from '@/lib/constants/seasons';

/**
 * Labels for a planner week (a Monday as local "YYYY-MM-DD").
 *
 * One formatter for every place that names a week — planner header, saved-plan chips,
 * shopping list — so a week across two months always names both months.
 */

export type WeekLabelStyle = 'long' | 'short';

/**
 * Formats the Monday-Sunday range of a week.
 *
 * - long:  "7 – 13 dicembre 2026", "30 novembre – 6 dicembre 2026",
 *          "28 dicembre – 3 gennaio 2027" (year of the Sunday only, as the header always did)
 * - short: "7-13 dic", "30 nov-6 dic" — compact, for chips
 */
export function formatWeekRange(weekStartDate: string, style: WeekLabelStyle): string {
  const start = new Date(weekStartDate + 'T00:00:00');
  const end = new Date(start);
  end.setDate(start.getDate() + 6);

  const month = style === 'long' ? 'long' : 'short';
  const startMonth = start.toLocaleDateString('it-IT', { month });
  const endMonth = end.toLocaleDateString('it-IT', { month });
  const crossesMonth = start.getMonth() !== end.getMonth();

  if (style === 'short') {
    return crossesMonth
      ? `${start.getDate()} ${startMonth}-${end.getDate()} ${endMonth}`
      : `${start.getDate()}-${end.getDate()} ${endMonth}`;
  }

  return crossesMonth
    ? `${start.getDate()} ${startMonth} – ${end.getDate()} ${endMonth} ${end.getFullYear()}`
    : `${start.getDate()} – ${end.getDate()} ${endMonth} ${end.getFullYear()}`;
}

export type WeekRelation = 'previous' | 'current' | 'next';

export const WEEK_RELATION_LABELS: Record<WeekRelation, string> = {
  previous: 'Settimana scorsa',
  current: 'Questa settimana',
  next: 'Settimana prossima',
};

/**
 * Where a week sits relative to the current one; null when it is further away.
 * Computed at render time, never stored: after midnight on Sunday the same week
 * moves from "current" to "previous" on the next render.
 */
export function getWeekRelation(
  weekStartDate: string,
  currentWeekStartDate: string
): WeekRelation | null {
  if (weekStartDate === currentWeekStartDate) return 'current';
  if (weekStartDate === addWeeksToDateString(currentWeekStartDate, 1)) return 'next';
  if (weekStartDate === addWeeksToDateString(currentWeekStartDate, -1)) return 'previous';
  return null;
}
```

**`src/lib/utils/planner-week-memory.ts`** (new):
```ts
import { getWeekMonday } from '@/lib/constants/seasons';

/**
 * The week the user is working on in the planner, remembered for this app session.
 *
 * WHY IN MEMORY (a module-level value, no browser storage):
 * The shopping list opens on the last week viewed in the planner, and the planner
 * reopens on it after a detour (a recipe, the list). The memory lives exactly as long
 * as the loaded JavaScript: client navigation keeps it; a reload, a new tab, a
 * duplicated tab or a relaunch of the installed app starts from the current week.
 * sessionStorage would survive a reload and be copied into a duplicated tab.
 *
 * WHY THE WEEK OF REMEMBERING IS KEPT TOO:
 * An app left in the background for days is the same session. A week remembered during
 * an earlier calendar week is ignored, so on Monday the list and the planner start from
 * the new current week instead of a week picked last Sunday. No idle timeout: the
 * calendar week is the only rule.
 *
 * `today` is always passed in, so the rule is pure and testable. Only the planner writes
 * (its own navigation, and the list's "Vai al pianificatore", which hands its week over);
 * writes happen in effects and event handlers, which never run on the server.
 */

export interface RememberedPlannerWeek {
  weekStartDate: string;
  /** Monday of the calendar week in which the value was written. */
  rememberedInWeek: string;
}

/** Remembered week per user id. */
export type PlannerWeekMemory = Map<string, RememberedPlannerWeek>;

export function createPlannerWeekMemory(): PlannerWeekMemory {
  return new Map();
}

/** The app session's memory, shared by the planner and the shopping list. */
export const plannerWeekMemory: PlannerWeekMemory = createPlannerWeekMemory();

/** True for a local "YYYY-MM-DD" that is a real date and a Monday. */
function isWeekStart(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00');
  return !Number.isNaN(date.getTime()) && getWeekMonday(date) === value;
}

/** The remembered week, or null when nothing was remembered during today's calendar week. */
export function readRememberedPlannerWeek(
  memory: PlannerWeekMemory,
  uid: string,
  today: Date
): string | null {
  const remembered = memory.get(uid);
  if (!remembered || remembered.rememberedInWeek !== getWeekMonday(today)) return null;
  return remembered.weekStartDate;
}

/** Remembers the week on screen in the planner. A malformed week is ignored. */
export function rememberPlannerWeek(
  memory: PlannerWeekMemory,
  uid: string,
  weekStartDate: string,
  today: Date
): void {
  if (!isWeekStart(weekStartDate)) return;
  memory.set(uid, { weekStartDate, rememberedInWeek: getWeekMonday(today) });
}

/** The week the planner and the shopping list open on: the remembered one, else the current. */
export function resolveInitialPlannerWeek(
  memory: PlannerWeekMemory,
  uid: string,
  today: Date
): string {
  return readRememberedPlannerWeek(memory, uid, today) ?? getWeekMonday(today);
}
```

### 4.3 Hook — `src/lib/hooks/useMealPlanner.ts` (as spec 09 left it)
- `addMealType` (signature unchanged, interface :94): the `buildShuffledSlots` config gains
  `existingSlots: plan.slots` (`plan = latestPlanRef.current`, the display). Docblock (:523-536) adds:
  «The shuffle is seeded with the week's slots, so the new row avoids recipes already planned and keeps a
  reused one off a day that already has it.»
- `reshuffleSlot` (signature as spec 17 left it): `usedRecipeIds` (:443-448) becomes
  `new Set(collectPlanRecipeIds(plan))` — import `collectPlanRecipeIds` from
  `@/lib/utils/ingredient-aggregator` (`:56`, base + variants). Comment: «Recipes already on the table this
  week, variants included». `pickReshuffledRecipe` is unchanged: when every recipe but the current one is in
  that set it returns `null` and the hook throws today's error (`:457-459`), shown as a toast by
  `handleReshuffleSlot` (`pianificatore/page.tsx:181-188`).
- `generateShuffledPlan`: unchanged (no `existingSlots`: the plan is new).

### 4.4 Components
- **`src/components/meal-planner/PlannerHeader.tsx`**: delete the private `formatWeekLabel` (:148-168);
  `const weekLabel = formatWeekRange(weekStartDate, 'long');` (import from `@/lib/utils/week-labels`).
  Output byte-identical (§ 4.6).
- **`src/components/shopping-list/ShoppingListContent.tsx`**: `ShoppingListContentProps` gains
  ```ts
  /** Called when the empty state's "Vai al pianificatore" is followed: hands the list's week over. */
  onOpenPlanner: () => void;
  ```
  The link (:128) becomes `<Link href="/pianificatore" onClick={onOpenPlanner}>`. Nothing else. Required, not
  optional (adopted, reversible): the only page caller (`lista-spesa/page.tsx:177`) must pass it, so the
  hand-over cannot be dropped silently; spec 22's `ShoppingListContent.test.tsx` adds `onOpenPlanner:
  jest.fn()` to its render props.

### 4.5 Pages
**`src/app/(dashboard)/pianificatore/page.tsx`**
- Imports: `formatWeekRange` from `@/lib/utils/week-labels`; `plannerWeekMemory`,
  `rememberPlannerWeek`, `resolveInitialPlannerWeek` from `@/lib/utils/planner-week-memory`.
- `init()` (:129-143, with spec 08's `loadStatus`): first line
  `const initialWeekStartDate = resolveInitialPlannerWeek(plannerWeekMemory, currentUserId, new Date());`
  replaces `getCurrentWeekMonday()`; `getMealPlanByWeek(currentUserId, initialWeekStartDate)` and
  `setSetupWeekStartDate(initialWeekStartDate)`.
- New effect, after the `currentPlan` → setup sync (:154-158):
  ```ts
  // The week on screen is the one the shopping list opens on, and the one this page
  // reopens on after a detour (lib/utils/planner-week-memory.ts). Written only once the
  // page has loaded: before that, setupWeekStartDate is still the placeholder week.
  useEffect(() => {
    if (!user || loadStatus !== 'ready') return;
    rememberPlannerWeek(plannerWeekMemory, user.uid, viewedWeekStartDate, new Date());
  }, [user, loadStatus, viewedWeekStartDate]);
  ```
- `handleNewPlan` (:332-338): `const targetWeekStartDate = viewedWeekStartDate;`.
- Chips (:484): `formatWeekRange(plan.weekStartDate, 'short')` (+ spec 08's rank suffix); delete
  `formatWeekChipLabel` (:701-707).
- Page docblock «ON MOUNT» (:48-50): «Opens the week remembered in memory for this app session (the last
  one viewed here, during the current calendar week), else the current week; a reload starts from the
  current week.»
- `handleGoToToday`, `handleConfirmDeletePlan` (→ current week), `handleConfirmCopy` (→ target week): no code
  change; the effect remembers whatever they show.

**`src/app/(dashboard)/lista-spesa/page.tsx`**
- Delete `formatWeekLabel` (:22-27). Imports: `formatWeekRange`, `getWeekRelation`, `WEEK_RELATION_LABELS`;
  `plannerWeekMemory`, `rememberPlannerWeek`, `resolveInitialPlannerWeek`.
- State (:30-31, `useAuth` first):
  ```ts
  const { user } = useAuth();
  // ProtectedRoute renders this page only once the user is known: the remembered week is
  // read on the first render, so the list never loads the wrong week first.
  const [weekStartDate, setWeekStartDate] = useState(() =>
    user
      ? resolveInitialPlannerWeek(plannerWeekMemory, user.uid, new Date())
      : getCurrentWeekMonday()
  );
  // Every render, never stored: a list left open past Sunday midnight relabels itself.
  const weekRelation = getWeekRelation(weekStartDate, getCurrentWeekMonday());

  function goToCurrentWeek() {
    setWeekStartDate(getCurrentWeekMonday());
  }

  function handleOpenPlanner() {
    if (!user) return;
    rememberPlannerWeek(plannerWeekMemory, user.uid, weekStartDate, new Date());
  }
  ```
  `goToPrevWeek` / `goToNextWeek` unchanged (they never write the remembered week, AC12).
- Week strip (:138-150) becomes:
  ```tsx
  <div className="space-y-2 rounded-lg border bg-muted/30 px-3 py-2">
    <div className="flex items-center gap-3">
      {/* ← button unchanged */}
      <div className="flex-1 text-center" aria-live="polite">
        <p className="text-xs text-muted-foreground uppercase tracking-wide">
          {weekRelation ? WEEK_RELATION_LABELS[weekRelation] : 'Settimana del'}
        </p>
        <p className="font-medium text-sm">{formatWeekRange(weekStartDate, 'long')}</p>
      </div>
      {/* → button unchanged */}
    </div>
    {weekRelation !== 'current' && (
      <div className="flex justify-center">
        <Button variant="outline" size="sm" className="h-11 lg:h-9" onClick={goToCurrentWeek}>
          Questa settimana
        </Button>
      </div>
    )}
  </div>
  ```
  Second row, not beside the arrows: at 390 px the centre column must keep room for «30 novembre – 6
  dicembre 2026».
- `ShoppingListContent` receives `onOpenPlanner={handleOpenPlanner}`.

### 4.6 What was run in the planning session, and the outcome
Run on 2026-12-10 with a runner that is not in the repo; the code exercised is the code of § 4.2.
- The repo's REAL `seasons.ts`, `recipe-categories.ts` and today's `meal-plan-shuffle.ts`, plus the new
  modules of § 4.2, transpiled with the repo's `typescript` and run with `TZ=Europe/Rome`.
  Outcome **all green, 57 checks**: today's 9 behavioural cases of `meal-plan-shuffle.test.ts` pass on old
  and new; addMealType duplicate rate old 99.5% / new 0.0% (2000 draws); same-day old 34.5% / new 0.0% (10,000
  draws, no back-to-back); D38 cases 1-2 old wrong / new right; long label byte-identical to
  `PlannerHeader.formatWeekLabel` over 104 consecutive weeks from 2026-01-05; memory cases with `today`
  injected: read in the same calendar week, ignored after Sunday → Monday, ignored after days in the
  background (Sunday 13 → Thursday 24, the remembered week differs from the new current week), per uid,
  malformed / non-Monday / impossible date not remembered, a fresh memory = current week, the singleton
  starts empty.
- The planned assertions M1-M5 on `planner-week-memory.ts` and on 5 mutants, each killed: read always null
  → M1; calendar-week check dropped → M2; one entry for every user → M3; `isWeekStart` dropped → M4;
  singleton backed by sessionStorage (a fresh evaluation of the module reads the week back) → M5.
- 6 mutations of the new shuffle against the planned Jest assertions T1-T5, T8-T9: every mutation turns at
  least one red (swap of same-day/back-to-back order → T5; no seeding → T1, T2; base-only seeding → T2;
  flat preferred tier → T8, T9; drop same-day → T3, T4, T5; filtering existing ids out of the pool → T3).
- The four modules type-checked with the repo's `tsc` against `src/types` under `strict`: clean.
- The guided-test fixture of § 7 (2000 draws each): with the current plan in season `estate` and pranzo +
  cena = the 14 «Zuppa lemure», an added colazione never draws a soup (0.0%); the same fixture in `inverno`
  70.5%, `tutte_stagioni` / `autunno` 100% (the pool is only the 14 soups or has fewer than 7 unused
  recipes) — hence the fixture fixes the season. C1 setup (summer, pranzo prefers primi): 0 failures (7
  distinct primi, «Spaghetti» included).
- `npx jest src/lib/utils/meal-plan-shuffle.test.ts` on today's code: 12/12 green;
  `npx jest src/lib/utils/ingredient-aggregator.test.ts -t collectPlanRecipeIds`: 1/1 green.

### 4.7 Indirect readers (same data read elsewhere)
| Reader | Reads | Effect |
|---|---|---|
| `generateShuffledPlan` (`useMealPlanner.ts:210-216`) | `buildShuffledSlots` without `existingSlots` | Same-day rule, new reuse rotation and preferred tiers apply; a no-preference meal type keeps today's pool and no-repeat phase. Re-measured by the 13 existing tests and guided C1. |
| `pickReshuffledRecipe` (`meal-plan-shuffle.ts:88-116`) | same file | Untouched; now consistent with the generator (category, then season). |
| `useShoppingList(weekStartDate)` (`useShoppingList.ts:147`, key `['shoppingList', uid, week]` :166, local fallback `shopping_list:{uid}:{week}` :28-30) | the page's week | Receives the remembered week from the first render; no extra fetch. The hook resets on week change (:357-366), so «Questa settimana» is safe. |
| Spec 29's local check log (keyed by the list's week) | the page's week | Must take the week from the same `weekStartDate`; nothing to change here. |
| `MealPlanSetupForm` `initialWeekStartDate` (`MealPlanSetupForm.tsx:69`, :91) | `setupWeekStartDate` | Now the remembered week on remount; the form has no picker, so the plan is created on the week shown (AC10). |
| `PantryDesktopSidebar.tsx:66`, `sidebar.tsx:41`, `more-sheet.tsx:20` | fixed `/lista-spesa` | Unchanged: Next `<Link>`, a client navigation, so the in-memory week survives it. |
| E2E `plan-shopping.spec.ts`, `pantry-cooking.spec.ts` | `mondayOfThisWeek()` plans | Each test signs in on a fresh browser context and opens pages with `page.goto` (a full load) → empty memory → current week, as today. Must stay green (phase A). |
| E2E `plan-week.spec.ts` E5 (spec 08) | the list's week label | The label is now `formatWeekRange(week, 'long')`: E5 computes W+2's label with `formatWeekRange` (`src/lib/utils/week-labels.ts`) instead of the deleted `formatWeekLabel`; otherwise it never matches and goes red. |
| `src/components/shopping-list/ShoppingListContent.test.tsx` (spec 22) | `ShoppingListContentProps` | Renders the component; the new required prop breaks its type-check (`tsconfig.json` includes `**/*.tsx`, so `next build` checks it). Its render props gain `onOpenPlanner: jest.fn()`. |
| `collectPlanRecipeIds` callers: `useShoppingList.ts:179`, `ingredient-aggregator.test.ts:539-559` | base + variant ids of a plan | Body now `plan.slots.flatMap(collectSlotRecipeIds)`; same ids, same order. Re-measured by the existing test. |
| `MealSlotCell.test.tsx`, `DepartmentSection.test.tsx` | — | Not affected. |

---

## 5. Constraints and traps

- **Never persist `undefined`; `null` where the model expects empties** (CLAUDE.md Firebase) — here the
  generated slots keep `servingsPlanned: config.defaultServingsPlanned ?? null` and `variants: null`; the
  existing test «produces legacy (unscaled) slots» stays.
- **Legacy invariant (sacred)** — here `existingSlots` is read only; no existing slot is rewritten, and
  `addMealType` still appends through spec 09's `withMealType`.
- **Every plan mutation goes through `runPlanOp()` and invalidates the list** (spec 09 contract) — here the
  only hook change is the input of the pure shuffle; the write path is untouched.
- **Randomness outside the transaction** (spec 09 CHECKLIST «randomness computed outside») — here
  `prefilled` is computed once on the display; the transaction re-applies `withMealType` on the fresh
  document without re-shuffling.
- **Week strings are local dates; `new Date(str + 'T00:00:00')`** (AGENTS.md «YYYY-MM-DD string parsing») —
  here every formatter and `isWeekStart` use the local suffix and `getWeekMonday`.
- **`useSearchParams` in a client page needs a `<Suspense>` boundary in Next 16** (verification notes) —
  here avoided entirely: no URL parameter.
- **SSR / hydration** (AGENTS.md ThemePicker «mounted» pattern) — here a module-level value also exists in
  the server's copy of the module, shared by every request: it is written only in the planner's effect and
  in the list's click handler, which never run on the server, and read only in the list's `useState`
  initializer and the planner's `init()` effect; the dashboard pages render nothing on the server
  (`ProtectedRoute` returns null while `loading`, `auth-context.tsx:69`). If a later spec renders dashboard
  children before auth resolves, the list must re-resolve its week when `user` appears (trap carried to
  spec 31/32, § 10).
- **A full page load empties the memory** (the adopted lifetime) — here the E2E tests that need the
  remembered week move between planner and list by clicking the app's own links (client navigation);
  `page.goto` opens only the first page of a test, and W4 reloads on purpose; every in-app entry to the list
  and the planner is a Next `<Link>`.
- **`users/{uid}` and data are owner-only; no personal data in URLs** (CLAUDE.md, privacy) — here the week
  stays in the page's memory, keyed by uid; nothing in the URL or in browser storage.
- **Touch-primary, generous targets; no hover-only controls** (CLAUDE.md) — here «Questa settimana» is
  `h-11 lg:h-9`, always visible when relevant.
- **Semantic tokens only** (CLAUDE.md theming) — here only `border`, `bg-muted/30`, `text-muted-foreground`,
  outline button: dark mode adapts.
- **Labels of the series never enter code** — the new tests and comments name behaviours, not D-numbers or
  defect ids.
- **Tests must not depend on luck** — T1, T2, T4 loop with real `Math.random`: after the fix the property holds
  for every random draw (deterministic guarantee); before it, the probability of a false green is below 1e-30.

---

## 6. Tests

Every test below was checked to go red under the named mutation (shuffle and week memory: the mutation runs
of § 4.6; the others by reading the assertion against the mutated line).

### 6.1 Jest, pure
`src/lib/utils/meal-plan-shuffle.test.ts` (existing 13 unchanged — 12 today + spec 17's — +9; fixtures with `makeRecipe`):
- **T1** `should not reuse a recipe already in the week when adding a meal type` — 30 recipes; `existingSlots`
  pranzo+cena on 7 days with 14 of them; `activeMealTypes: ['colazione']`; 20 runs → no new slot in the 14.
  Mutation: drop the `existingSlots` seeding loop → red.
- **T2** `should count the variants of existing slots as used` — 9 recipes; one existing slot base r0 with a
  variant r1; cena, 50 runs → never r0 or r1. Mutation: seed base ids only → red.
- **T3** `should keep existing recipes usable when the pool runs out` — 3 recipes, all lunches on days 0-2;
  add cena → 7 slots, `unfilledMealTypes` `[]`, dinner ≠ lunch on days 0-2. Mutation: filter existing ids out
  of the pool → red.
- **T4** `should not serve the same recipe twice on one day` — 10 recipes, pranzo+cena, 200 runs → every day
  has distinct recipes. Mutation: back-to-back check only → red.
- **T5** `should rather repeat yesterday's meal than serve lunch again at dinner` — recipe A (cat x), B (cat
  y); pranzo prefers x (A only), cena free; 20 runs → lunch ≠ dinner every day. Mutation: back-to-back
  check before same-day → red.
- **T6** `should fill every day from a single recipe` — 1 recipe, pranzo+cena → 14 slots, all that recipe.
  Mutation: drop the accept-anything fallback → red (undefined recipe).
- **T7** `should use out-of-season recipes of the preferred category before other categories` — summer; 10
  summer `dolci`, 6 winter `primi`; pranzo prefers primi → every slot a primo. Mutation: today's order
  (season over all allowed first) → red.
- **T8** `should add out-of-season recipes of the preferred category instead of repeating one` — + 1 summer
  primo; 20 runs → day 0 is the summer primo, 7 distinct primi. Mutation: one flat preferred tier → red;
  today's code → red (one recipe ×7).
- **T9** `should keep to in-season recipes of the preferred category when they suffice` — 8 summer + 6 winter
  primi; 20 runs → only summer ones. Mutation: one flat preferred tier → red.

`src/lib/utils/week-labels.test.ts` (new):
- **L1** `should name both months when a week crosses them` — `'2026-11-30'` long «30 novembre – 6 dicembre
  2026», short «30 nov-6 dic»; `'2026-12-28'` long «28 dicembre – 3 gennaio 2027», short «28 dic-3 gen».
  Mutation: drop the `crossesMonth` branch → red.
- **L2** `should keep the planner header wording within a month` — `'2026-12-07'` long «7 – 13 dicembre 2026»,
  short «7-13 dic». Mutation: long without spaces around the dash → red.
- **L3** `should tell the previous, current and next week` — incl. `'2027-01-04'` next of `'2026-12-28'`,
  `'2026-12-21'` vs `'2026-12-07'` → null. Mutation: remove the `next` branch → red.

`src/lib/utils/planner-week-memory.test.ts` (new; every date is a fixed `today` passed in — Sunday
`new Date('2026-12-13T21:00:00')`, Monday `new Date('2026-12-14T08:00:00')` — never the real clock; M1-M4
build their own memory with `createPlannerWeekMemory()`):
- **M1** `should return the week remembered this calendar week` (Sunday write, Sunday read →
  `'2026-12-14'`). Mutation: read returns null always → red.
- **M2** `should ignore a week remembered during an earlier calendar week` — Sunday write of `'2026-12-14'`;
  Monday read → null and `resolveInitialPlannerWeek` → `'2026-12-14'`; on Thursday
  `new Date('2026-12-24T10:00:00')` (eleven days later, an app left in the background) read → null and
  `resolveInitialPlannerWeek` → `'2026-12-21'`, not the remembered `'2026-12-14'`. Mutation: drop the
  `rememberedInWeek` comparison → red.
- **M3** `should keep each user's week apart` — write u1, read u2 → null. Mutation: one entry for every user
  → red.
- **M4** `should never remember a malformed week` — `'garbage'`, Tuesday `'2026-12-15'`, `'2026-02-30'` →
  the memory stays empty. Mutation: drop `isWeekStart` → red.
- **M5** `should forget the week at a new start of the app` — `rememberPlannerWeek(plannerWeekMemory, 'u1',
  '2026-12-14', sunday)`, then a fresh copy of the module through `jest.isolateModules(() =>
  require('./planner-week-memory'))` → `resolveInitialPlannerWeek(fresh.plannerWeekMemory, 'u1', sunday) ===
  '2026-12-07'`, and `window.sessionStorage.length === 0`, `window.localStorage.length === 0`. Mutation: the
  singleton backed by sessionStorage → red.

### 6.2 Jest, hook (`src/lib/hooks/useMealPlanner.test.tsx`, spec 08's file; `@/lib/utils/meal-plan-shuffle`
mocked with `requireActual` and `buildShuffledSlots` / `pickReshuffledRecipe` wrapped in `jest.fn`, as spec 17)
- **H1** `should seed the autofill with the plan's slots` — plan loaded with 2 slots; `addMealType('colazione',
  recipes, { autofill: true })` → `buildShuffledSlots` called with `expect.objectContaining({ existingSlots:
  plan.slots })`. Mutation: omit the field → red.
- **H2** `should treat variant recipes as used when re-rolling` — slot with base r1 and variant r2;
  `reshuffleSlot(...)` → `pickReshuffledRecipe` received `usedRecipeIds` containing r2. Mutation: base-only
  set (today's :444-448) → red.

### 6.3 Jest, pages
`src/app/(dashboard)/pianificatore/page.test.tsx` (spec 08's file and mocks; `plannerWeekMemory.clear()` in
`beforeEach`, since one Jest file shares one copy of the module):
- **P1** `should reopen the week remembered in this session` — seed
  `rememberPlannerWeek(plannerWeekMemory, 'u1', next, new Date())` with `next =
  addWeeksToDateString(getCurrentWeekMonday(), 1)` → `getMealPlanByWeek` called with `('u1', next)`; header
  shows `formatWeekRange(next, 'long')`. Mutation: init on `getCurrentWeekMonday()` → red.
- **P2** `should remember the week the planner moves to` — click «Settimana successiva» →
  `plannerWeekMemory.get('u1')?.weekStartDate === next`. Mutation: remove the effect → red.
- **P3** `should name both months on a saved-plan chip` — `getUserMealPlans` returns a plan for
  `'2026-11-30'` → button «30 nov-6 dic». Mutation: today's chip formatter → red («30-6 dic»).
- **P4** `should keep the viewed week on Nuovo piano from setup` — remembered `next`, no plan → click «Nuovo
  piano» → header still `next`. Mutation: `?? getCurrentWeekMonday()` → red.

`src/app/(dashboard)/lista-spesa/page.test.tsx` (new; `plannerWeekMemory.clear()` in `beforeEach`; mocks
`@/lib/hooks/useAuth` → `{ user: { uid: 'u1' } }`, `@/lib/hooks/usePantry` → `{ items: [] }`,
`@/lib/hooks/useDepartmentOverrides` → `{ overrides: {}, setOverride: { mutate: jest.fn() }, isFetched: true }`
(`isFetched` is spec 21's),
`@/lib/hooks/useRecipeLookup` → `{ useRecipeLookup: () => null }` (spec 12's hook: the page reads the ad-hoc
groups' recipes with it, and its `useQueries` needs a QueryClient),
`@/lib/hooks/useShoppingList` → `jest.fn` returning `{ isLoading: false, items: [], checkedIds: new Set(),
progress: { checked: 0, total: 0 }, adHocRecipes: [], hasPlan: false }` plus the fields specs 06/12/22/23 add
(06: `planError: false`, `adHocError: false`, `retry: jest.fn()`; 12: `deletedPlanMeals: []`; 22:
`cookedItemIds: new Set()`, `pendingById: new Map()`; 23: `pantryInfoById: new Map()`, `pendingQuantities: new Map()`, `checkedEarlierQuantities: new Map()`,
`storedIds: new Set()`, `storeInPantry: jest.fn()`), `@/components/shopping-list/ShoppingListContent` → stub
rendering a button «stub-open-planner» that calls `props.onOpenPlanner`):
- **S1** `should open on the week the planner remembered` — memory seeded with `next` → first call of
  `useShoppingList` is with `next`; text «Settimana prossima». Mutation: `useState(getCurrentWeekMonday)` → red.
- **S2** `should start from the current week when nothing was remembered this calendar week` — empty memory,
  and separately `next` remembered with `today` = seven days ago → called with the current week, text «Questa
  settimana». Mutation: the initializer reads `plannerWeekMemory.get(user.uid)?.weekStartDate` instead of
  `resolveInitialPlannerWeek` → red.
- **S3** `should go back to this week with Questa settimana` — current week → no «Questa settimana» button;
  click → twice → button present, label of the far week «Settimana del»; click it → last call with the
  current week. Mutation: button not rendered / sets the previous week → red.
- **S4** `should hand its week to the planner from the empty state` — click → twice, then «stub-open-planner»
  → `plannerWeekMemory.get('u1')?.weekStartDate` = current + 2. Mutation: `onOpenPlanner` not passed → red.
- **S5** `should not move the planner's week while browsing the list` — memory `next`; click → → memory
  still `next`. Mutation: writing in `goToNextWeek` → red.

### 6.4 E2E — `e2e/week-handoff.spec.ts` (new; one user `createTestUser('settimana-spesa')`)
Seeds (beforeAll, spec 08 helpers): recipe «Torta ornitorinco» (ingredient «farina fenicottero 200 g»),
recipe «Zuppa pellicano» («lenticchie capibara 300 g»); `currentPlanId = seedWeekPlan(user, { weekStartDate:
mondayOfWeekFromNow(0), slots: [Mon pranzo Torta, servingsPlanned 2] })`, `nextPlanId = seedWeekPlan(user,
{ weekStartDate: mondayOfWeekFromNow(1), slots: [Mon pranzo Zuppa, servingsPlanned 2] })`. Every test signs
in on its own page; inside a test, planner and list are reached by clicking the links of
`getByRole('navigation', { name: 'Navigazione principale' })` (client navigation keeps the memory);
`page.goto` opens only the first page of each test, and W4 reloads on purpose. Slot counts are read at the start of each
test and asserted as «before + 1» / «unchanged».
- **W1** `should open the shopping list on the week viewed in the planner` — `/pianificatore` → «Settimana
  successiva» → «Zuppa pellicano» visible → nav link «Lista della spesa» → check `/lenticchie capibara/` →
  poll `meal_plans/{nextPlanId}.shoppingCheckedIds` length 1 and `meal_plans/{currentPlanId}.shoppingCheckedIds`
  still null; click «Questa settimana» → check `/farina fenicottero/` → poll current plan length 1. Mutation:
  list on `getCurrentWeekMonday` → red; no button → red.
- **W2** `should bring the planner back to the week after a detour` — `/pianificatore` → «Settimana
  successiva» → nav link «Le mie ricette» → nav link «Pianificatore» → add «Torta ornitorinco» from an empty
  cell («Aggiungi ricetta» → «Scegli la ricetta base») → poll `nextPlanId` slots before + 1; `currentPlanId`
  slots unchanged. Mutation: init on the current week → red.
- **W3** `should hand the list's week to the planner` — `/lista-spesa` (fresh page → current week) → →
  twice → «Vai al pianificatore» → «Crea piano manuale» → poll `weekPlans(user, mondayOfWeekFromNow(2))` length
  1; `weekPlans(user, mondayOfWeekFromNow(0))` length 1. Mutation: link without `onOpenPlanner` → the planner
  opens the current week (grid, no setup) → red.
- **W4** `should start from the current week after a reload` — `/pianificatore` → «Settimana successiva» →
  «Zuppa pellicano» visible → `page.reload()` → «Torta ornitorinco» visible → add «Zuppa pellicano» from an
  empty cell → poll `currentPlanId` slots before + 1; `nextPlanId` slots unchanged. Mutation: the memory
  backed by sessionStorage → the reload reopens next week → red.

---

## 7. Guided verification

Fixtures (throwaway `e2e/scratch/settimana-spesa.mjs`, emulators, user created by `createTestUser`, decoy words
only): categories «Primi pellicano» and «Dolci capibara»; 6 winter primi «Ravioli ornitorinco 1-6», 1 summer
primo «Spaghetti fenicottero», 10 summer desserts «Crostata capibara 1-10», 14 all-season recipes «Zuppa
lemure 1-14»; plans: current week seeded with season `'estate'` (pranzo+cena filled with the 14 «Zuppa
lemure»), next week (one lunch), and two plans on `2026-11-30` and `2026-12-28` for the chips. The season is
fixed on purpose: with it the colazione pool has 11 unused recipes (1 summer primo + 10 desserts); in
`inverno` or `tutte_stagioni` the same fixture leaves fewer than 7 unused recipes and a soup at colazione is
correct (§ 4.6).

- **A — Invarianza.** Expected before running: `npm run test` green incl. the 13 old shuffle tests;
  `npm run test:e2e -- --dev e2e/plan-shopping.spec.ts` and `e2e/pantry-cooking.spec.ts` green, + spec 08's
  E5 (`e2e/plan-week.spec.ts`); the planner
  header shows exactly the same text as before for the current week. Script compares the header text with
  `formatWeekRange(..., 'long')`.
- **B — Cambio di contesto.** Expected: in one tab the planner moved to next week; a second page opened with
  `context.newPage()` (a new tab: a new copy of the JavaScript, empty memory) opens the list on the current
  week. Script checks an item there and asserts the write on the current plan document.
- **C — Comportamento nuovo.** Expected: C1 — generate a summer plan with pranzo preferring «Primi
  pellicano» on a free week (spec 08 path) → Firestore: all 7 pranzo slots are primi, «Spaghetti fenicottero»
  included, 7 distinct; no «Crostata» among the pranzo slots (cena, without preference, may draw them). C2 —
  on the current week (season `estate`) «Aggiungi colazione» with «Riempi con shuffle» → Firestore: the 7
  colazione slots are 7 distinct recipes among the 11 unused ones (1 summer primo + 10 desserts), no «Zuppa
  lemure». C3 — W1-W4 flows rerun by the script, asserted on Firestore.
- **D — Sotto la UI.** Expected, read by the script after the W1 flow (planner → next week → list → check):
  D1 — nothing of the week is stored in the browser: `sessionStorage.length` is 0, the `localStorage` keys
  are the same set as before the planner moved, `page.url()` has no query string on the planner or on the
  list. D2 — navigation writes nothing: the `updateTime` of both plan documents, read through the Admin
  `db`, is unchanged until the check, and the check moves only the next week's plan. D3 — the autofill of
  C2 is one write on one document: the current plan's `updateTime` changes once, the 7 new slots carry
  `servingsPlanned: 2` (the fixture's current plan is seeded with `defaultServingsPlanned: 2`) and `variants: null`, the 14 existing
  slots are deep-equal to the seeded ones.
- **E — Casi negativi.** Expected: E1 — planner moved to next week, then `page.reload()` → the planner is on
  the current week; nav link «Lista della spesa» → the list on the current week («Questa settimana», no
  button); no error toast; a check lands on the current plan document. E2 — calendar week changing under a
  running app: `page.clock.install({ time: <Sunday of the current week, 21:00> })` before the first load,
  planner → «Settimana successiva» twice (week +2), then `page.clock.setSystemTime(<the Monday after,
  09:00>)`, nav link «Lista della spesa» → the list opens the new current week (week +1, label «Questa
  settimana»), not week +2; a check lands on the week +1 plan document.
- **F — Giro guidato** (at the owner's go; one phone window opened with `node scripts/collaudo-finestre.mjs
  --email=<fixture> --password=<fixture> --url=/pianificatore --width=390`; credentials never dictated). Each
  window of that script is a new page in a new browser context (`collaudo-finestre.mjs:107-114`), so its
  memory starts empty and no script can move the planner inside it: the owner's own taps do. Six items:
  1. In that window the owner taps → («Settimana successiva»), then opens «Lista della spesa» from the app's
     navigation (the «Altro» sheet of the bottom bar, `more-sheet.tsx:20`).
     Expected: «Settimana prossima» above the range, «Questa settimana» on its own row, nothing cut.
     Bug: label missing, list on the current week, button overlapping the arrows.
  2. Tap «Questa settimana»: label «Questa settimana», button gone. Bug: button still shown.
  3. Planner setup on a free week: chips «30 nov-6 dic» and «28 dic-3 gen» fit on one line each. Bug:
     «30-6 dic», wrapped chip.
  4. Planner on next week → open a recipe from a cell → back: still next week. Bug: current week.
  5. Planner on next week → reload the window (F5): the planner opens the current week. Bug: still next week.
  6. Dark theme (the owner picks «Scuro» in «Impostazioni», where spec 05 put the theme picker), list
     strip: border and button readable. Bug: low contrast.
  Not covered by the tour: the shuffle (asserted in C), the new tab (B), the calendar-week change (E2).
- **G — Ripristino.** Expected: windows closed with `--chiudi`, `processi-collaudo.mjs` count zero, emulators
  stopped, `e2e/scratch/settimana-spesa.mjs` deleted, outcome recorded in
  `doc/guide/guided-testing.md` and one line in CLAUDE.md «Guided tests closed» (its oldest line removed).

---

## 8. Rollout

- Firestore rules / indexes: none. Environment variables: none.
- Code deploy only; no order constraint. Existing sessions pick up the new code on reload; no stored data
  changes shape, and nothing new is stored in the browser.
- Owner steps: none beyond the tour (phase F).
- Closing measure: the full suite (`npm run test:e2e`) green with `e2e/week-handoff.spec.ts` included, and
  the owner's OK on the six tour items.

---

## 9. Documentation

Net delta per document; the session measures each file before and after. Of the earlier specs, only spec 17
rewrites a line named below (AGENTS.md:387, spec 17 § 9); spec 08 adds a bullet to the CLAUDE.md «Family
plan» section, which this spec does not rewrite; README :182 and :199 are untouched by specs 01-25 (06 edits
:191, 07 :201, 23 :193-194). Every other line starts from the de6e64a text.

- **AGENTS.md** — net ≈ +920:
  - § 9 `buildShuffledSlots` season bullet (:387), starting from the text spec 17 leaves («(`matchesSeason`, a
    delegate of `recipeMatchesSeasonFilter`: the season, `tutte_stagioni`, or no season — the same rule as the
    cookbook list and the picker)»): its tail «; falls back to the full pool if < 5 seasonal recipes for that
    meal type» → «; without a preferred category, falls back to every allowed recipe below 5 seasonal ones»
    (+40).
  - § 9 `mealTypeConfigs` bullet (:388) rewritten: «`preferredCategoryId` = **hard** filter (only that
    category) if it yields at least one recipe» → «`preferredCategoryId` = **hard** filter (only that
    category) if it yields at least one allowed recipe, with the season relaxed inside it: in-season first,
    then out-of-season, never another category» (+90).
  - § 9 «no repeats» bullet (:390) rewritten: «no repeats within the week as long as the pool allows» →
    «no repeats within the week as long as the pool allows — the slots already in the plan (base and
    variants) seed it through `existingSlots`; a reused recipe avoids a day that already has it before
    avoiding back-to-back» (+150).
  - § 9 `pickReshuffledRecipe` paragraph (:393) rewritten: «not already used in the week» → «not already used
    in the week (variants included; when every other recipe is used, ↺ answers «Non ho altre ricette
    adatte»)» (+90).
  - Quick Reference row «Shuffle `preferredCategoryId` hard filter» (:51), symptom cell rewritten: «(all
    lunches the same)» → «; with few in-season recipes it adds the category's out-of-season ones and repeats
    only when the category has fewer recipes than days» (+90).
  - Quick Reference row «Planner week across pages» — new row: no existing row covers it. Symptom «the list or
    the planner reopens the wrong week»; fix «`lib/utils/planner-week-memory.ts`: an in-memory value
    (module-level `Map`, gone on reload), written only by the planner and the list's "Vai al pianificatore",
    ignored once the calendar week changes; never sessionStorage or a URL parameter (Next 16
    `useSearchParams` needs Suspense); an E2E test that needs the remembered week moves between pages by
    clicking links (`page.goto` is a full load and empties it)» (+460).
- **CLAUDE.md**:
  - Outside the two capped blocks — net ≈ +230 (≤ 450): «Family plan» section, new bullet (no existing bullet
    covers it): «The week on screen is remembered in memory for the app session (`planner-week-memory.ts`;
    gone on reload, ignored once the calendar week changes): the shopping list opens on it; every week label
    goes through `formatWeekRange()`».
  - «Recent Changes»: this spec's dated entry (≤ 600 characters: added meals no longer repeat the week's
    recipes, no same dish at lunch and dinner, preferred category kept out of season, week labels across two
    months, the list opens on the planner's week with «Questa settimana») REPLACES the block's single entry,
    which goes to `git log`. Net = new entry − replaced entry, measured by the session.
  - «Guided tests closed»: one line for this guided test added (≈ 170 characters: phases A-E, tour F
    outcome) and the block's oldest line removed, so it keeps the latest 8 (the full record stays in
    `doc/guide/guided-testing.md`). Net ≈ 0.
- **README.md** — net ≈ +150: :182 «the current week is restored automatically on your next visit» → «the
  planner reopens the week you were working on while the app stays open, and the current week after a reload
  or a new opening» (+70); :199 «Week navigation» bullet gains «; it opens on the week you were planning, with
  a "Questa settimana" shortcut» (+80).
- **Draft Release Temp.md** — net ≈ +800: «Improvements» +420 (list opens on the planner's week, «Questa
  settimana», planner keeps its week while the app is open; shuffle keeps to the preferred category out of
  season); «Bug Fixes» +380 (an added meal no longer repeats the week's recipes; no same dish at lunch and
  dinner; «30 nov-6 dic» labels; «Vai al pianificatore» keeps the week).
- **doc/guide/guided-testing.md** — net ≈ +600: record of the closed guided test.
- **WORKFLOW.md § 3** — net ±10: the `Browser tests:` line re-measured (new whole-run time, +4 tests).
- **Comments**: `meal-plan-shuffle.ts` header comments as in § 4.2; `planner-week-memory.ts` WHY comment;
  `useMealPlanner.ts` `addMealType` docblock; `pianificatore/page.tsx` «ON MOUNT» docblock and the new
  effect's comment; `lista-spesa/page.tsx` state comments; `ShoppingListContent.tsx` prop doc.
- DESIGN.md, SETUP, doc/guide/pantry-matching.md: no change.

---

## 10. Out of scope

| Item | Heir |
|---|---|
| Hint on the list «c'è un piano per la settimana dopo» (extra read per open) | next planning session — shopping list |
| One word for «back to this week» in both pages (planner «Oggi», list «Questa settimana») and the week relation shown in `PlannerHeader` | next planning session — redesign |
| List arrows at 40 px (`size="icon"`) below the 44 px target | spec 33 colors-touch-a11y |
| Per-meal category rules not persisted, so an added meal type has no category rule (documented choice, AGENTS.md:389) | next planning session — redesign (planner setup) |
| Re-resolving the list's initial week if dashboard pages ever render before auth resolves | spec 31 startup-reads-performance (recorded in its indirect readers: pages mount only with `user` set); spec 32 changes only what `ProtectedRoute` renders while loading and keeps children gated on `user` |
| A year on saved-plan chips for same-named weeks of different years | next planning session — redesign (planner) |
| Offline / error state of the list and planner reads on the remembered week | spec 27 offline-certified-reads |
| The local check log keyed by week | spec 29 shopping-offline-check-log |
| Assistant / Batch Cooking slots added through the shuffle (they must pass `existingSlots`) | next planning session — Batch Cooking, AI assistant |

---

## 11. Contracts and files

Contracts created:
- `ShuffleConfig.existingSlots?: MealSlot[] | null` — `src/lib/utils/meal-plan-shuffle.ts` (extends the
  public config; every future caller that adds slots to a running plan passes the plan's slots).
- `formatWeekRange(weekStartDate: string, style: 'long' | 'short'): string`; `getWeekRelation(weekStartDate:
  string, currentWeekStartDate: string): WeekRelation | null`; `WEEK_RELATION_LABELS: Record<WeekRelation,
  string>`; `type WeekRelation = 'previous' | 'current' | 'next'` — `src/lib/utils/week-labels.ts` (new).
- `interface RememberedPlannerWeek { weekStartDate: string; rememberedInWeek: string }`;
  `type PlannerWeekMemory = Map<string, RememberedPlannerWeek>`; `createPlannerWeekMemory():
  PlannerWeekMemory`; `const plannerWeekMemory: PlannerWeekMemory` (the app session's instance);
  `readRememberedPlannerWeek(memory: PlannerWeekMemory, uid: string, today: Date): string | null`;
  `rememberPlannerWeek(memory: PlannerWeekMemory, uid: string, weekStartDate: string, today: Date): void`;
  `resolveInitialPlannerWeek(memory: PlannerWeekMemory, uid: string, today: Date): string` —
  `src/lib/utils/planner-week-memory.ts` (new).
- `ShoppingListContentProps.onOpenPlanner: () => void` — `src/components/shopping-list/ShoppingListContent.tsx`.
- `collectSlotRecipeIds(slot: MealSlot): string[]` — `src/lib/utils/ingredient-aggregator.ts` (new export;
  `collectPlanRecipeIds(plan: MealPlan): string[]` keeps its signature and output).

Contracts used (unchanged):
- spec 09: `runPlanOp`, `withMealType`, `latestPlanRef` as display; spec 08: `loadStatus`,
  `handleOpenSavedPlan(plan)`, `rankPlansWithinWeek`, `getMealPlanByWeek` canonical, E2E
  `mondayOfWeekFromNow`, `seedWeekPlan`, `weekPlans`; spec 17: `reshuffleSlot(…, knownCategoryIds)`,
  `getRecipeCategoryIds(recipe, knownCategoryIds?)`, `matchesSeason(recipe, season)` as the
  `recipeMatchesSeasonFilter` delegate; spec 06: `UseShoppingListReturn` (with 12's, 22's and
  23's fields); spec 22: `ShoppingListContent.test.tsx` (extended); spec 12: `useRecipeLookup(recipeIds,
  listed)` (`src/lib/hooks/useRecipeLookup.ts`, mocked in the list page test).
- Existing: `collectPlanRecipeIds` (`ingredient-aggregator.ts:56`), `getWeekMonday`,
  `addWeeksToDateString`, `getCurrentWeekMonday` (`lib/constants/seasons.ts:82`, :93, :130); E2E
  `createTestUser`, `signIn` (`e2e/support/backend.ts:47`, :83).
- No shared contract of the series index § 6 changes.

Files touched:
- `src/lib/utils/meal-plan-shuffle.ts`, `src/lib/utils/meal-plan-shuffle.test.ts`
- `src/lib/utils/ingredient-aggregator.ts`
- `src/components/shopping-list/ShoppingListContent.test.tsx` (spec 22's file: `onOpenPlanner: jest.fn()`)
- `src/lib/utils/week-labels.ts` (new), `src/lib/utils/week-labels.test.ts` (new)
- `src/lib/utils/planner-week-memory.ts` (new), `src/lib/utils/planner-week-memory.test.ts` (new)
- `src/lib/hooks/useMealPlanner.ts`, `src/lib/hooks/useMealPlanner.test.tsx`
- `src/components/meal-planner/PlannerHeader.tsx`
- `src/components/shopping-list/ShoppingListContent.tsx`
- `src/app/(dashboard)/pianificatore/page.tsx`, `src/app/(dashboard)/pianificatore/page.test.tsx`
- `src/app/(dashboard)/lista-spesa/page.tsx`, `src/app/(dashboard)/lista-spesa/page.test.tsx` (new)
- `e2e/week-handoff.spec.ts` (new)
- `e2e/plan-week.spec.ts` (spec 08's file: label computation)
- `AGENTS.md`, `CLAUDE.md`, `README.md`, `Draft Release Temp.md`, `doc/guide/guided-testing.md`,
  `WORKFLOW.md` (§ 3 line)

---

## 12. Size and model

**M — Opus 5.5 · medium.** Two areas (planner and shopping list) joined by a new cross-page contract
(the remembered week), built on spec 08/09's shared contracts (`runPlanOp`, `withMealType`, the page's
`loadStatus`) and extending the public `ShuffleConfig`. No migration, no security, no performance work; the
pure code is already written and proven, so medium suffices.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **M**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/26-planner-shuffle-week-handoff.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/26-planner-shuffle-week-handoff.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 26 nella tabella dell'indice passano a «implemented <data>»
```
