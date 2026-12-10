# 08 — Meal plan: one plan per week, guarded generation, explicit loading and error states

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 06 · **Size**: M · **Model**: Opus 5.5 · medium

All line numbers: commit de6e64a, 2026-12-10, read in this session. Specs 01-07 run before this
one; none of them touches the lines quoted below except `useShoppingList.ts` and the shopping
writes of `meal-plans.ts` (specs 06-07), which this spec does not edit (see § 4, indirect readers).

Perimeter: the week (one plan, canonical reader, confirmed replace) and the planner's loading
states. The single transactional write door (`runPlanOp`/`mutateMealPlan`) is spec 09.

## 1. The problem today

**G1-firebase-4 — a week can hold several plans, and which one is "the week's plan" is arbitrary.** Severity: high.
- `src/lib/hooks/useMealPlanner.ts` `generateShuffledPlan` (:197-251) calls `createMealPlan` at :218, `createManualPlan` (:286-326) at :295, neither reads the week first. The only guard is in `copyPlanToWeek` (:268-271: `getMealPlanByWeek` → `throw new Error('Esiste già un piano per quella settimana')`).
- `src/app/(dashboard)/pianificatore/page.tsx` :442-459: when `viewedWeekHasSavedPlan` (:115) the banner says, at :447, «Puoi riaprirlo, oppure crearne uno nuovo qui sotto.» — the UI invites the duplicate.
- `src/lib/firebase/meal-plans.ts` `getMealPlanByWeek` (:119-136) runs `where userId` + `where weekStartDate` + `limit(1)` (:124-129) with no order: Firestore returns the lowest document id, unrelated to age. Four readers: `page.tsx:135` (init), `useMealPlanner.ts:178` (`loadPlanForWeek`: week arrows, «Apri il piano», chips, after a delete), `useMealPlanner.ts:268` (copy guard), `useShoppingList.ts:176` (shopping list).
- Concrete break: week W has P1; «Nuovo piano» → Genera → P2 for W. The planner shows P2 (`applyPlan`), the shopping list resolves W through `limit(1)` and shows P1's ingredients about half the time; after a reload the planner itself may open P1. The «Piani già salvati» chips (:475-485) carry `key={plan.id}` but open by week (:481 `handleOpenSavedPlan(plan.weekStartDate)`), so two identical chips open the same plan and the other one is unreachable.

**G1-planner-2 — a double tap on «Crea piano manuale» creates two plans.** Severity: medium.
- `createManualPlan` (:286-326) never calls `setIsGenerating`; `generateShuffledPlan` does (:204, finally :249).
- `src/components/meal-planner/MealPlanSetupForm.tsx` :426-435: the button is `disabled={!isValid || isLoading}` (:430) and the page passes `isLoading={isGenerating}` (page.tsx:513). Until `addDoc` (meal-plans.ts:45) is acknowledged the button stays live; two taps → two `meal_plans` documents with the same `weekStartDate`.

**G2-g2-offline-pending-writes-5 — the same duplicate, through a missing in-flight flag and a silent init.** Severity: medium.
- Same code as G1-planner-2 plus the init of § G2-3 below. Offline, `getDocs` answers from the in-memory cache (`src/lib/firebase/config.ts:18`, plain `getFirestore`), the page shows the empty setup, each tap queues an `addDoc`. This spec closes the online part (uniqueness guard, in-flight lock on manual creation, explicit init error). Server-certified reads are spec 27, the write lock with timeout is spec 28.

**G2-g2-loading-as-empty-shuffle-2 — Genera runs on recipes still loading or failed, and saves an empty plan.** Severity: medium.
- page.tsx:55 `const { recipes } = useRecipes();` — `loading` and `error` are ignored. `src/lib/hooks/useRecipes.ts:34` defaults `data: recipes = []`, :61 returns `{ recipes, loading, error, refreshRecipes }`; `retry: false` globally.
- page.tsx:504-511: `generateShuffledPlan(config, recipes)` with `[]` → `buildShuffledSlots` puts every meal type in `unfilledMealTypes` (`src/lib/utils/meal-plan-shuffle.ts:55-58`) → `createMealPlan` persists `slots: []` (useMealPlanner.ts:218-226) → toast «Alcuni pasti sono rimasti vuoti: non avevi ricette adatte» (page.tsx:507), which blames the cookbook. The week is now taken.

**G2-g2-loading-as-empty-shuffle-3 — an init error is shown as an empty setup.** Severity: medium.
- page.tsx:125-152: `Promise.all([getUserCategories, getMealPlanByWeek])` (:133-136); the catch (:144-145) only logs; `finally` (:146-148) unlocks the render gate (:418). `step` stays `'setup'`, `savedPlans` stays `[]` → «Nessun piano per questa settimana» (:461-466) and «Crea delle categorie…» (MealPlanSetupForm.tsx:398-402) to a user who has both. Genera then creates a duplicate.
- Also: `refreshSavedPlans` (:139) sits inside the same `try` BEFORE `loadPlan` (:141-143); if only the saved-plans read fails, the week's plan already read is thrown away.

**G2-g2-loading-as-empty-shuffle-4 — zero recipes: Genera is live and the toast says «alcuni».** Severity: low.
- New user, recipes loaded and empty: Genera enabled (MealPlanSetupForm.tsx:420), plan with `slots: []` saved, same toast «Alcuni pasti…» (page.tsx:507) though all meals are empty; no invitation to add recipes. The calendar then promises ↺ alternatives (page.tsx:552-565) that cannot exist.

**G2-g2-loading-as-empty-shuffle-5 — ↺ on unloaded recipes says «Non ho altre ricette adatte».** Severity: low.
- page.tsx:181-189 passes `recipes` to `reshuffleSlot` (useMealPlanner.ts:426-472); with `[]`, `pickReshuffledRecipe` returns null and :457-459 throws «Non ho altre ricette adatte per rimescolare questo slot». No write, false message. Same class: `hasRecipes={recipes.length > 0}` (page.tsx:543) and `addMealType(…, recipes, { autofill })` (page.tsx:263).

**G2-g2-loading-as-empty-shuffle-6 — the Genera flow has no test.** Severity: low.
- Only `src/lib/utils/meal-plan-shuffle.test.ts` covers the pure shuffle. `e2e/plan-shopping.spec.ts:30` and `e2e/pantry-cooking.spec.ts:31` seed the plan with `seedPlanWithMondayLunch` (`e2e/support/backend.ts:168-199`); setup → Genera → `createMealPlan` → calendar is never exercised, nor the second Genera on a taken week.

**G5-g5-plan-copy-carries-legacy-and-dangling-slots-2 — the AI-recipe save Sets survive a plan change.** Severity: medium (narrowed: legacy AI plans only).
- page.tsx:105-109 `savingSlotKeys`, `savedSlotKeys`, `expandedSlotKeys`, keyed by `slotKey` (:288-290) = `${dayIndex}-${mealType}`, no plan id. Reset only in `handleNewPlan` (:336-337) and `handleConfirmDeletePlan` (:358-359); `expandedSlotKeys` never. Week arrows (:314-330), chips (:372-375) and copy (:383-404) change plan without reset.
- Break: two legacy plans with an unsaved `newRecipe` on Mon-pranzo; save it in B → `savedSlotKeys = {'0-pranzo'}` → go to A → its card gets `isSaved` (page.tsx:605) → «Salvata» (`NewRecipeReviewCard.tsx:96-100`) and the panel stays closed (`expanded && !isSaved`, :125). Until a reload, A's recipe looks saved; saving it later creates a duplicate recipe. The card key (page.tsx:599) has no plan id, so React also reuses the card's local `expanded` state (:42).

**G5-g5-plan-copy-carries-legacy-and-dangling-slots-1 — a copy duplicates unsaved AI recipes.** Severity: low (narrowed).
- `src/lib/utils/meal-plan-slots.ts` `buildPlanCopy` (:141-163) copies `slots: plan.slots` verbatim (:156), `newRecipe` included. `saveNewRecipeToCookbook` (useMealPlanner.ts:620-684) always calls `createRecipe` and rewrites only `currentPlan.slots` (:667-680). After a copy, the same inline recipe is offered for saving in both weeks; two saves → two identical cookbook recipes. Only legacy AI plans have `newRecipe` slots (the shuffle writes `newRecipe: null`, meal-plan-shuffle.ts:68).

---

## 2. Goal and acceptance criteria

Goal: a week has one plan that every reader agrees on; creating a plan never silently adds a second one; the planner never treats "not loaded" or "failed" as "empty".

- **AC1** — Genera or «Crea piano manuale» on a week that already has a plan writes nothing and opens a confirmation. Closed by: hook test `should refuse to create a plan on a taken week and name the week's plan`; E2E `should ask before replacing the week's plan and keep one document` (count of `meal_plans` for the week stays 1 after «Annulla»).
- **AC2** — Confirming «Sostituisci piano» rewrites the SAME document: same id, new slots, `updatedAt` advanced, `shoppingCheckedIds`/`shoppingCustomItems`/`shoppingPantryIncludedIds` = `[]`, `weekStartDate`/`createdAt` untouched. Closed by: pure `buildPlanReplacement` test; firebase test `should rewrite the plan in a transaction on the same document`; same E2E (id equal, `shoppingCheckedIds` = `[]` on Firestore).
- **AC3** — Two invocations of a plan creation in the same tick write one document; the setup buttons are disabled while a creation runs (manual included). Closed by: hook test `should create one plan when manual creation is triggered twice in the same tick`; E2E `should create one plan on a double tap of the manual button`.
- **AC4** — "The week's plan" is the canonical one for every reader: newest `updatedAt`, then newest `createdAt`, then lowest id. Closed by: pure `pickCanonicalWeekPlan` tests; firebase test `should resolve the week to its most recently updated plan`; E2E `should show the most recently updated of two plans and flag the duplicate` (shopping list shows the newer plan's decoy ingredient).
- **AC5** — A week with more than one plan shows a warning banner with the count; the chips tell duplicates apart; deleting one leaves the other. Closed by: pure `rankPlansWithinWeek` test; same E2E (after «Elimina piano», Firestore holds only the older plan).
- **AC6** — A saved-plan chip opens THAT plan by id; a chip whose plan was deleted elsewhere shows «Questo piano non esiste più…», refreshes the chips and creates nothing. Closed by: hook test `should report a deleted plan as gone when opened by id`; E2E `should open a saved plan by id and report one deleted elsewhere` (zero `meal_plans` for that week afterwards).
- **AC7** — While recipes load or after a recipe read error with no recipe loaded, Genera is disabled with the reason; on error a «Riprova» refetches; «Crea piano manuale» stays available; a failed background refetch with recipes already loaded keeps Genera available on those recipes. Closed by: pure test `should tell loading, error, empty and ready recipes apart`; page tests `should disable Genera while recipes load and keep manual creation` and `should offer Riprova when recipes fail to load`.
- **AC8** — With zero recipes Genera is disabled with «Aggiungi la tua prima ricetta» (link to `/ricette/nuova`); nothing is written. Closed by: E2E `should disable Genera on an empty cookbook and write nothing`.
- **AC9** — A generation that fills no meal shows its own toast, distinct from «Alcuni pasti…». Closed by: pure `classifyUnfilledMealTypes` test; guided phase C3.
- **AC10** — ↺ and «Riempi con shuffle» never run on unloaded recipes: ↺ answers with a loading/error message and does not write; autofill is disabled unless recipes are ready, and its tooltip names the real reason (loading, read error, empty cookbook); the «Il piano è vuoto» banner promises ↺ only when recipes are ready. Closed by: page tests `should not re-roll a slot while recipes are unavailable` and `should not promise a re-roll on an empty plan when the cookbook is empty`.
- **AC11** — An init read error shows a danger banner «Non riesco a caricare il pianificatore» with «Riprova» instead of the setup; «Riprova» puts the page back in its loading state (banner gone) until the new read answers; a failure of the saved-plans read alone does not discard the week's plan. Closed by: page tests `should show an error with Riprova when the planner cannot load` and `should keep the week's plan when only the saved plans fail to load`.
- **AC12** — The AI-recipe save state (`saving`/`saved`/`expanded`) never leaks from one plan to another. Closed by: page test `should not show a recipe as saved after switching to another plan`.
- **AC13** — Copying a plan leaves unsaved AI recipes behind (cells empty in the copy) and says how many; other slots travel unchanged. Closed by: pure `buildPlanCopy` test; E2E `should leave unsaved AI recipes out of a copied plan`.
- **AC14** — Legacy invariance: opening, navigating and copying never rewrite a slot; a legacy `servingsPlanned == null` slot is carried by reference. Closed by: pure `buildPlanCopy` reference test; guided phase A (`updatedAt` unchanged after navigation).
- **AC15** — The Genera flow has a tracked test. Closed by: E2E `should generate a plan for every planned meal on a free week` (one document, every slot with `servingsPlanned` = 2, `defaultServingsPlanned` = 2).

---

## 3. Decisions

Owner (from the series index § 4):
- **D26 (2026-12-10)** — existing plan for the week: «Sostituisce, con conferma». Applies to Genera and «Crea piano manuale». Implemented as a rewrite of the same document, never delete + create.
- **D8 (2026-12-10)** — order: the AI assistant first, then the data that gets lost (list, plan, pantry, step quantities), then security, then the rest. This spec precedes the plan write door (09).
- **A1 (2026-12-10, adopted, reversible)** — the app requires the network; offline behaviour is not designed here (heirs 27/28).
- Planner choices adopted by the planner of the series (reversible): from the series index § 4 «Adopted by the planner (reversible)», «ricettario vuoto → Genera disattivato con invito» and «copia di un piano con ricette AI non salvate → quei pasti copiati vuoti»; from «Scelte minori che adotto io», «pianificatore a una nuova visita torna alla settimana corrente» (already today: init loads `getCurrentWeekMonday()`).

Adopted in this spec (reversible, with reason):
1. **Uniqueness by read-guard, no deterministic id, no rule, no index.** Reason: rules read `resource.data.userId` (`firebase/firestore.rules:64-69`), so a read of a non-existent deterministic id is denied; a rule change would couple this spec to spec 13. `pickCanonicalWeekPlan` already works as the dual read if a deterministic id comes later.
2. **Canonical order sorted on the client** (`updatedAt` desc, `createdAt` desc, id asc; missing timestamp last). Reason: two equality filters need no composite index; id ascending reproduces today's `limit(1)` choice on full ties. Consequence: a user who already has duplicates may now see the other plan (the newest), which is the point.
3. **`copyPlanToWeek` keeps BLOCKING** a taken week. Reason: D26 was asked about Genera/manual; the copy dialog already promises «Se quella settimana ha già un piano, non lo sovrascrivo» (page.tsx:645).
4. **A replace confirmed for a plan that has meanwhile disappeared creates a new plan** (week free); a replace confirmed while the week's canonical plan changed id asks again. Reason: never write onto a plan the user did not see; never block a free week.
5. **In-flight lock is a ref (`creatingRef`) plus `isGenerating`.** Reason: two `.click()` dispatched in one task run before React re-renders the disabled button; the flag alone does not stop them. Spec 28's `runGuardedWrite` later wraps the same calls.
6. **«Crea piano manuale» is not gated on recipes.** The form does not receive `isLoading={isGenerating || !recipesReady}`: the manual grid needs no recipe (audit note on G2-2), and disabling it during a recipe error would block the only path that still works.
7. **↺ stays visible; the page handler exits with a message.** Reason: `MealSlotCell.test.tsx:38-50` pins the button; disabling it per cell would need a new prop through `WeeklyCalendarGrid` for a transient state.
8. **An all-empty generation is still saved** (same document as «Crea manuale») with its own toast. Reason: the audit verification says the saved plan is identical to the manual one; only the message was wrong.
9. **Chips of a duplicated week get a suffix « · piano N»** (1 = canonical). Reason: identical labels made the second plan unreachable by eye even once opening by id works.
10. **The replaced plan's localStorage shopping fallback is not touched.** Reason: after spec 06, local state exists only for weeks without a plan and is migrated then removed once per plan id; a week with a plan to replace has none left in the normal path.
11. **Recipes already loaded win over a later refetch error** (`getRecipesAvailability` returns `'ready'` when `count > 0`, whatever `error` says). Reason: with `retry: false` and `refetchOnWindowFocus`, React Query keeps the last good `data` and sets `error` on a failed background refetch; those recipes come from a successful read, so blocking Genera and showing «Non riesco a leggere le tue ricette» next to them would be a false alarm. Spec 27's `queryView` later replaces this rule on the page.
12. **The AI-recipe save Sets are keyed by plan and slot** (`${planId}:${dayIndex}-${mealType}`), not reset by an effect. Reason: an effect on `currentPlan?.id` runs after the commit, so for one render the new plan's card would read the old plan's `isSaved`; a key carrying the plan id is never wrong, in any render.
13. **A failure of the saved-plans read alone stays silent** (`console.error`, chips and duplicate banner absent). Reason: the week's plan is already on screen and the week-taken guard reads the server at creation time, so no duplicate can follow; distinct offline/error states for secondary reads are spec 27's.
14. **The canonical order follows the last edit**: editing the older plan of a duplicated week makes it canonical and swaps the « · piano N» suffixes. Reason: «the plan you touched last is the week's plan» is the rule the banner states; a fixed ordinal by creation would contradict what the shopping list shows.

Previous choices reversed: none in this area (D22 → D46 concerns the recipe form, not this spec). The audit fix sketch «delete + create» for replacing is rejected (it changes the id cached by `useShoppingList`).

---

## 4. The solution

### 4.1 Schema and data
- No new field, no migration, no new index, no rule. `MealPlan` (`src/types/index.ts:516-544`) unchanged.
- Replace writes `[]` (never undefined) on the three shopping fields, `null` on absent `activeDays`/`defaultServingsPlanned`, `generatedByAI: false`.
- Existing duplicates are cleaned lazily by the user (banner + chips + existing delete ConfirmDialog, page.tsx:683-691). No script.

### 4.2 Pure modules — code written and run

Written and run in the planning session of 2026-12-10 (the runner is not in the repo; the code is below in full). The runner transpiled the three modules with the repo's `typescript` and loaded the real `meal-types.ts`, `planner-members.ts`, `family-context.ts`: **17 checks green** (the `getRecipesAvailability` check includes `{ error: 'x', count: 3 } → 'ready'`, red on an error-first body), the `buildPlanReplacement` key set green, strict `tsc` type-check with `@/*` on the repo's `src` OK; `npx jest src/lib/utils/meal-plan-slots.test.ts` on today's code → 18/18 green (the existing `buildPlanCopy` tests still hold with the filter: references are kept).

**New `src/lib/utils/planner-errors.ts`** (the whole file):

```ts
/**
 * Typed errors of the meal planner.
 *
 * WHY A CLASS WITH A KIND:
 * The page decides what to do from the kind — open the "Sostituisci" confirmation,
 * reload the week, show the message — never from the message text. The message is
 * always fixed Italian and safe to show as it is. Any other error (a raw FirebaseError,
 * a network failure) reaches the user only through plannerErrorMessage()'s fallback,
 * never with the SDK's English text.
 */
export type PlannerErrorKind = 'guard' | 'week-taken' | 'gone' | 'slot-changed' | 'write';

export class PlannerError extends Error {
  readonly kind: PlannerErrorKind;
  /** The plan the error is about, when there is one ('week-taken': the week's plan). */
  readonly planId: string | null;

  constructor(kind: PlannerErrorKind, message: string, planId: string | null = null) {
    super(message);
    this.name = 'PlannerError';
    this.kind = kind;
    this.planId = planId;
  }
}

export const WEEK_TAKEN_MESSAGE = 'Questa settimana ha già un piano';
export const PLAN_GONE_MESSAGE =
  'Questo piano non esiste più: forse è stato eliminato da un altro dispositivo';
/** Any other failure while creating or replacing a week's plan (the SDK text never reaches the user). */
export const CREATE_PLAN_FAILED_MESSAGE =
  'Non sono riuscito a creare il piano: controlla la connessione e riprova';

/**
 * True when a Firestore error means "the plan document is no longer there".
 *
 * WHY permission-denied TOO: the meal_plans rules read `resource.data.userId`, and on a
 * deleted document `resource` is null, so a read or update of an own plan deleted
 * elsewhere is refused rather than reported as not-found. Duck-typed on `code` so this
 * module stays free of the Firebase SDK.
 */
export function isPlanGoneError(err: unknown): boolean {
  if (err instanceof PlannerError) return err.kind === 'gone';
  if (typeof err !== 'object' || err === null || !('code' in err)) return false;
  const code = (err as { code: unknown }).code;
  return code === 'permission-denied' || code === 'not-found';
}

/** The text a toast may show: a PlannerError's own message, otherwise the fixed fallback. */
export function plannerErrorMessage(err: unknown, fallback: string): string {
  return err instanceof PlannerError ? err.message : fallback;
}
```

**`src/lib/utils/meal-plan-slots.ts`**: new `PlanContent` type; `buildPlanCopy` returns `PlanContent` and filters `slot.newRecipe == null`; new `countUnsavedRecipeSlots`, `sortWeekPlansCanonical`, `pickCanonicalWeekPlan`, `buildPlanReplacement`. From `buildPlanCopy`'s doc comment (today :141) to the end of the file, the module becomes:

```ts
/**
 * The structural content of a plan document: what creation writes, what a copy carries
 * and what "Sostituisci" rewrites. Shopping state, ids and timestamps are not part of it.
 */
export type PlanContent = Pick<
  MealPlan,
  | 'weekStartDate'
  | 'slots'
  | 'activeMealTypes'
  | 'season'
  | 'generatedByAI'
  | 'activeDays'
  | 'defaultServingsPlanned'
>;

/**
 * The structure copied when a plan is duplicated onto another week.
 *
 * Slots travel verbatim — `servingsPlanned` and `variants` included, and a legacy
 * `null` stays `null` — together with the plan's default people, so cells filled in the
 * copy behave like in the original. The shopping-list state (checked ids, custom items)
 * deliberately stays with the source week.
 *
 * WHY UNSAVED AI RECIPES STAY BEHIND: an inline `newRecipe` can be saved to the cookbook
 * once. Copied, it would be offered for saving in both weeks and the second save would
 * create a duplicate recipe. Those cells arrive empty; the caller warns with
 * countUnsavedRecipeSlots().
 */
export function buildPlanCopy(plan: MealPlan, targetWeekStartDate: string): PlanContent {
  return {
    weekStartDate: targetWeekStartDate,
    slots: plan.slots.filter(slot => slot.newRecipe == null),
    activeMealTypes: sortMealTypes(plan.activeMealTypes),
    season: plan.season,
    generatedByAI: false,
    activeDays: plan.activeDays ?? null,
    defaultServingsPlanned: plan.defaultServingsPlanned ?? null,
  };
}

/** Slots holding an AI recipe never saved to the cookbook (legacy AI plans only). */
export function countUnsavedRecipeSlots(plan: MealPlan): number {
  return plan.slots.filter(slot => slot.newRecipe != null).length;
}

/** Milliseconds of a Firestore Timestamp, or null when absent (pending or legacy). */
function timestampMillis(value: unknown): number | null {
  const toMillis = (value as { toMillis?: unknown } | null | undefined)?.toMillis;
  return typeof toMillis === 'function' ? (toMillis as () => number).call(value) : null;
}

/** Newest first; a missing value sorts after every present one. */
function compareMillisDesc(a: number | null, b: number | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
}

/**
 * Plans of ONE week in canonical order: updatedAt newest first, then createdAt newest
 * first, then id ascending. Element 0 is the week's plan for every reader.
 *
 * WHY SORTED HERE AND NOT WITH orderBy: two equality filters need no composite index,
 * an orderBy on a third field would. A week holds one plan by construction, a handful
 * at most in data written before the guard, so sorting on the client costs nothing.
 */
export function sortWeekPlansCanonical(plans: MealPlan[]): MealPlan[] {
  return [...plans].sort(
    (a, b) =>
      compareMillisDesc(timestampMillis(a.updatedAt), timestampMillis(b.updatedAt)) ||
      compareMillisDesc(timestampMillis(a.createdAt), timestampMillis(b.createdAt)) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

/**
 * The plan that stands for a week when the data holds more than one (written before
 * the week-taken guard, or by two devices in the same second). Planner, shopping list
 * and copy guard all resolve "the week's plan" through this, so they agree.
 */
export function pickCanonicalWeekPlan(plans: MealPlan[]): MealPlan | null {
  return sortWeekPlansCanonical(plans)[0] ?? null;
}

/**
 * The fields "Sostituisci" writes on the week's EXISTING plan document: the new
 * structure, plus every piece of per-plan state the old content owned, reset.
 *
 * WHY THE SAME DOCUMENT: the plan id is what the shopping list caches and what other
 * devices hold open; a delete + create would leave them pointing at nothing. The week
 * (`weekStartDate`) is the document's identity and is never rewritten here.
 *
 * WHY THE SHOPPING STATE GOES: check marks, custom items and re-included items were
 * made against the old meals (owner's choice: replacing loses them). `[]`, never
 * undefined: the object goes straight into a Firestore update.
 *
 * A new per-plan field that belongs to the plan's content (not to the week) must be
 * reset here too — the test pins the exact key set.
 */
export function buildPlanReplacement(content: PlanContent): Omit<PlanContent, 'weekStartDate'> &
  Required<Pick<MealPlan, 'shoppingCheckedIds' | 'shoppingCustomItems' | 'shoppingPantryIncludedIds'>> {
  return {
    slots: content.slots,
    activeMealTypes: content.activeMealTypes,
    season: content.season,
    generatedByAI: false,
    activeDays: content.activeDays ?? null,
    defaultServingsPlanned: content.defaultServingsPlanned ?? null,
    shoppingCheckedIds: [],
    shoppingCustomItems: [],
    shoppingPantryIncludedIds: [],
  };
}
```
The module header comment (:5-18) gets one line: it also holds the week-level rules (canonical plan, copy and replacement content).

**New `src/lib/utils/planner-flow.ts`** (the whole file):

```ts
import { MealPlan, MealPlanSetupConfig, MealSlot, MealType } from '@/types';
import { PlanContent, sortWeekPlansCanonical } from '@/lib/utils/meal-plan-slots';

/**
 * Pure decisions of the planner's setup step: whether "Genera" can run, what a
 * generated week says about its empty meals, and what creating a plan does to a week
 * that already has one.
 *
 * WHY OUT OF THE PAGE AND THE HOOK: each of these used to be an implicit default
 * (`recipes = []` read as "no recipes", any week treated as free) and each produced
 * wrong data silently. As named functions they are tested without mounting anything.
 */

/**
 * What the cookbook can offer the shuffle right now.
 * - `loading` / `error`: the list is not known — `[]` here does NOT mean "no recipes"
 * - `empty`: loaded, and really zero recipes
 *
 * WHY RECIPES ON SCREEN WIN OVER AN ERROR: a failed background refetch keeps the
 * last good list (React Query keeps `data` and sets `error`). Those recipes come from
 * a read that succeeded, so the shuffle may use them; only an error with nothing
 * loaded means the cookbook is unknown.
 */
export type RecipesAvailability = 'loading' | 'error' | 'empty' | 'ready';

export function getRecipesAvailability(state: {
  loading: boolean;
  error: string | null;
  count: number;
}): RecipesAvailability {
  if (state.count > 0) return 'ready';
  if (state.error) return 'error';
  if (state.loading) return 'loading';
  return 'empty';
}

/**
 * How many of the requested meal types the shuffle left empty.
 * `all` gets its own message: "some meals stayed empty" would be false comfort there.
 */
export function classifyUnfilledMealTypes(
  unfilled: MealType[],
  active: MealType[]
): 'none' | 'some' | 'all' {
  if (unfilled.length === 0) return 'none';
  return active.every(type => unfilled.includes(type)) ? 'all' : 'some';
}

/**
 * What creating a plan does to the week, given the week's canonical plan read just
 * before the write.
 * - no plan: create — also when a replacement was confirmed for a plan deleted since
 * - the plan the user confirmed replacing: replace it in place (same document id)
 * - any other plan: ask first — a week holds one plan
 */
export type WeekCreationDecision =
  | { action: 'create' }
  | { action: 'replace'; planId: string }
  | { action: 'ask'; planId: string };

export function decideWeekCreation(
  existing: MealPlan | null,
  confirmedReplacePlanId: string | null
): WeekCreationDecision {
  if (!existing) return { action: 'create' };
  if (existing.id === confirmedReplacePlanId) return { action: 'replace', planId: existing.id };
  return { action: 'ask', planId: existing.id };
}

/** The structural content of a plan built at setup (shuffled or empty). */
export function buildPlanContent(
  config: MealPlanSetupConfig,
  slots: MealSlot[],
  servingsPlanned: number
): PlanContent {
  return {
    weekStartDate: config.weekStartDate,
    slots,
    activeMealTypes: config.activeMealTypes,
    season: config.season,
    generatedByAI: false,
    activeDays: config.activeDays ?? null,
    defaultServingsPlanned: servingsPlanned,
  };
}

/**
 * Position of each plan inside its own week, in canonical order (1 = the week's plan),
 * with the week's plan count. Lets the saved-plan chips tell duplicates apart.
 */
export function rankPlansWithinWeek(
  plans: MealPlan[]
): Map<string, { ordinal: number; count: number }> {
  const byWeek = new Map<string, MealPlan[]>();
  for (const plan of plans) {
    byWeek.set(plan.weekStartDate, [...(byWeek.get(plan.weekStartDate) ?? []), plan]);
  }

  const ranks = new Map<string, { ordinal: number; count: number }>();
  byWeek.forEach(weekPlans => {
    sortWeekPlansCanonical(weekPlans).forEach((plan, index) => {
      ranks.set(plan.id, { ordinal: index + 1, count: weekPlans.length });
    });
  });
  return ranks;
}
```

### 4.3 Firestore layer — `src/lib/firebase/meal-plans.ts`

- Imports: add `runTransaction`; import `pickCanonicalWeekPlan`, `buildPlanReplacement`, `PlanContent` from `@/lib/utils/meal-plan-slots` and `PlannerError`, `PLAN_GONE_MESSAGE`, `isPlanGoneError` from `@/lib/utils/planner-errors` (precedent for firebase → utils imports: `shopping-adhoc.ts:5`, `user-profile.ts:4`).
- **New** `getMealPlansByWeek(userId: string, weekStartDate: string): Promise<MealPlan[]>` — the :124-129 query without `limit(1)`, `getDocs`, map to `MealPlan`.
- `getMealPlanByWeek(userId, weekStartDate): Promise<MealPlan | null>` — signature unchanged, body `return pickCanonicalWeekPlan(await getMealPlansByWeek(userId, weekStartDate));`. Doc comment: «the week's canonical plan — every reader resolves a week through this». The `limit` import stays: `getLatestMealPlan` (:97-111) still uses it.
- `createMealPlan` param type becomes `PlanContent` (structurally what all three callers pass today; `Omit<MealPlan,…>` admitted shopping fields nobody passes). Doc comment: «call only after the week-taken guard (useMealPlanner) or the copy guard».
- **New** `replaceMealPlanContent(planId: string, userId: string, content: PlanContent): Promise<MealPlan>`:

```ts
export async function replaceMealPlanContent(
  planId: string,
  userId: string,
  content: PlanContent
): Promise<MealPlan> {
  const planRef = doc(db, COLLECTION, planId);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(planRef);
      const data = snap.exists() ? snap.data() : null;
      if (!data || data.userId !== userId || data.weekStartDate !== content.weekStartDate) {
        throw new PlannerError('gone', PLAN_GONE_MESSAGE, planId);
      }
      const fields = buildPlanReplacement(content);
      tx.update(planRef, { ...fields, updatedAt: serverTimestamp() });
      // updatedAt here is the OLD value: the server stamp is unknown to the client.
      return { ...(data as Omit<MealPlan, 'id'>), ...fields, id: planId };
    });
  } catch (err) {
    if (err instanceof PlannerError) throw err;
    if (isPlanGoneError(err)) throw new PlannerError('gone', PLAN_GONE_MESSAGE, planId);
    throw err;
  }
}
```
- `getMealPlan` (:55-70) **becomes live with this spec**: at de6e64a it has no caller (grep: only its definition at meal-plans.ts:61), and `loadPlanById` (§ 4.4) is its first one. The dead-code elision after spec 34 must therefore leave it in place (§ 10). Body unchanged; the comment «Returns null for both non-existent plans and unauthorized access» is replaced by: «A plan deleted elsewhere is refused by the rules (they read resource.data.userId, null on a missing document), so the read throws permission-denied instead of returning null — callers handle it with isPlanGoneError». E2E E6 pins it: `readStatusAs(user, 'meal_plans/<id>')` on the deleted plan is 403 (`e2e/support/backend.ts:154-161`, REST read through the rules).

### 4.4 Hook — `src/lib/hooks/useMealPlanner.ts`

Final interface changes (`UseMealPlannerReturn`, :68-101):
```ts
generateShuffledPlan: (config: MealPlanSetupConfig, recipes: Recipe[], options?: { replacePlanId?: string | null }) => Promise<MealType[]>;
createManualPlan: (config: MealPlanSetupConfig, options?: { replacePlanId?: string | null }) => Promise<void>;
/** Opens a plan by id (saved-plan chips). Throws PlannerError('gone') when it no longer exists. */
loadPlanById: (planId: string) => Promise<void>;
```
Both creation functions throw `PlannerError('week-taken', WEEK_TAKEN_MESSAGE, planId)` when the week has a plan the caller has not confirmed replacing; every other failure is reported through `error` with a fixed Italian text.

Body (new `creatingRef = useRef(false)` next to `latestPlanRef`):
```ts
const runWeekCreation = useCallback(async (content: PlanContent, replacePlanId: string | null): Promise<boolean> => {
  if (!user || creatingRef.current) return false;
  creatingRef.current = true;
  setError(null);
  setIsGenerating(true);
  try {
    const decision = decideWeekCreation(await getMealPlanByWeek(user.uid, content.weekStartDate), replacePlanId);
    if (decision.action === 'ask') {
      throw new PlannerError('week-taken', WEEK_TAKEN_MESSAGE, decision.planId);
    }
    const plan: MealPlan = decision.action === 'replace'
      ? await replaceMealPlanContent(decision.planId, user.uid, content)
      : {
          id: await createMealPlan(user.uid, content),
          userId: user.uid,
          ...content,
          createdAt: null as unknown as Timestamp,
          updatedAt: null as unknown as Timestamp,
        };
    applyPlan(plan);
    setStep('calendar');
    invalidateShoppingList();
    return true;
  } catch (err) {
    if (err instanceof PlannerError && err.kind === 'week-taken') throw err;
    if (err instanceof PlannerError && err.kind === 'gone') {
      // Reload first: loadPlanForWeek clears `error` on both of its paths.
      await loadPlanForWeek(content.weekStartDate).catch(() => undefined);
      setError(PLAN_GONE_MESSAGE);
      return false;
    }
    console.error('Errore nella creazione del piano:', err);
    setError(CREATE_PLAN_FAILED_MESSAGE);
    return false;
  } finally {
    creatingRef.current = false;
    setIsGenerating(false);
  }
}, [user, applyPlan, invalidateShoppingList, loadPlanForWeek]);
```
- Only a `PlannerError` of kind `'gone'` means «the plan to replace disappeared»: `replaceMealPlanContent` already converts `permission-denied`/`not-found` inside its own catch. A `permission-denied` from `getMealPlanByWeek` or `createMealPlan` (expired token, a rule) has no plan to be gone and lands on `CREATE_PLAN_FAILED_MESSAGE`.
- Order on `'gone'`: reload, then `setError`. `loadPlanForWeek` clears `error` on both paths (`loadPlan` → `setError(null)` at useMealPlanner.ts:165; the no-plan branch at :186), so a message set before the reload would be erased. The page turns `error` into a toast through its effect (page.tsx:168-171).
- Imports from `@/lib/utils/planner-errors`: `PlannerError`, `WEEK_TAKEN_MESSAGE`, `PLAN_GONE_MESSAGE`, `CREATE_PLAN_FAILED_MESSAGE`, `isPlanGoneError` (used by `loadPlanById`).
- `generateShuffledPlan`: computes `servingsPlanned` and `buildShuffledSlots` as today (:207-216), then `const created = await runWeekCreation(buildPlanContent(config, slots, servingsPlanned), options?.replacePlanId ?? null); return created ? unfilledMealTypes : [];`. The duplicated `applyPlan({...})` literals (:228-240, :305-317) disappear.
- `createManualPlan`: `servingsPlanned` as today, then `await runWeekCreation(buildPlanContent(config, [], servingsPlanned), options?.replacePlanId ?? null)`.
- `loadPlanById(planId)` (the first caller of `getMealPlan`, § 4.3): `const plan = await getMealPlan(planId, user.uid).catch(err => { if (isPlanGoneError(err)) return null; throw err; }); if (!plan) throw new PlannerError('gone', PLAN_GONE_MESSAGE, planId); loadPlan(plan);`
- `copyPlanToWeek` (:263-277): the guard stays (now canonical through `getMealPlanByWeek`); its two fixed-text throws become typed so the copy toast keeps showing them through `plannerErrorMessage`: `throw new PlannerError('guard', 'Nessun piano da copiare')` (:265) and `throw new PlannerError('week-taken', 'Esiste già un piano per quella settimana', existing.id)` (:270). Its comment gains: unsaved AI recipes stay behind (see `buildPlanCopy`). Spec 09 changes its source to the write queue's confirmed plan (`queue.confirmed()`).
- The setError path for a generic error (:244-247, :322-325) stops showing `err.message` (English SDK text) — fixed Italian text.
- Comment block :38-64: add to the CHECKLIST «(4) a new plan is created only through runWeekCreation — it holds the week-taken guard and the in-flight lock». Spec 09 rewrites the rest of that block.

### 4.5 Components

**`src/components/meal-planner/MealPlanSetupForm.tsx`** — props (:19-28) gain:
```ts
/** Why Genera cannot run now; null/absent = it can. Crea manuale is never blocked by this. */
generateDisabledReason?: Exclude<RecipesAvailability, 'ready'> | null;
/** Refetches the recipes; shown with the 'error' reason. */
onRetryRecipes?: () => void;
```
- Genera (:417-425): `disabled={!isValid || isLoading || generateDisabledReason != null}`. Crea manuale (:426-435) unchanged.
- In the CTA bar (:410-416, add `sm:flex-wrap`), before the buttons, when a reason is set: `<p role="status" className="text-xs leading-5 text-muted-foreground sm:basis-full">` with
  - `loading`: «Sto caricando le tue ricette…»
  - `error`: «Non riesco a leggere le tue ricette.» + `<Button variant="ghost" size="sm" className="h-11 lg:h-9" onClick={onRetryRecipes}>Riprova</Button>`
  - `empty`: «Il ricettario è vuoto: lo shuffle non ha niente da pescare.» + `<Link href="/ricette/nuova" className="inline-flex min-h-11 lg:min-h-0 items-center font-medium text-primary underline-offset-4 hover:underline">Aggiungi la tua prima ricetta</Link>`

**`src/components/meal-planner/PlanStructureCard.tsx`** — the prop `hasRecipes: boolean` (:32, :61) is replaced by:
```ts
/** Why «Riempi con shuffle» cannot run now; null = it can. */
autofillDisabledReason: Exclude<RecipesAvailability, 'ready'> | null;
```
- «Riempi con shuffle» (:228-239): `disabled={isWorking || autofillDisabledReason != null}`; `title` from a module constant `AUTOFILL_DISABLED_TITLES: Record<Exclude<RecipesAvailability, 'ready'>, string>` = `loading` «Sto caricando le tue ricette…», `error` «Non riesco a leggere le tue ricette», `empty` «Non hai ancora ricette da cui pescare» (today's text, :236); `undefined` when the reason is null. Only caller: page.tsx:543.

### 4.6 Page — `src/app/(dashboard)/pianificatore/page.tsx`

- :55 → `const { recipes, loading, error, refreshRecipes } = useRecipes();` then `const recipesAvailability = getRecipesAvailability({ loading, error, count: recipes.length });` and `const recipesReady = recipesAvailability === 'ready';` (shared contract, redefined: see § 11). Every gate below reads `recipesReady`; the reason texts read `recipesAvailability`.
- New module constants (not exported) at the top of the page: `RECIPES_LOADING_MESSAGE` = «Sto ancora caricando le tue ricette: riprova tra un attimo», `RECIPES_ERROR_MESSAGE` = «Non riesco a leggere le tue ricette: riprova tra poco», `RECIPES_EMPTY_MESSAGE` = «Il ricettario è vuoto: aggiungi una ricetta prima di generare», `ALL_MEALS_EMPTY_MESSAGE` = «Nessun pasto riempito: nessuna ricetta corrisponde a stagione e regole scelte. Riempi le celle a mano o cambia le regole.», and `function toastRecipesUnavailable(availability: RecipesAvailability): void` (`'ready'` → nothing, `'loading'` → `toast(RECIPES_LOADING_MESSAGE)`, `'error'` → `toast.error(RECIPES_ERROR_MESSAGE)`, `'empty'` → `toast(RECIPES_EMPTY_MESSAGE)`).
- **Init** (:86-87, :124-152): `categoriesLoading` → `const [loadStatus, setLoadStatus] = useState<'loading' | 'error' | 'ready'>('loading')` plus `const [initAttempt, setInitAttempt] = useState(0)` in the effect deps. The effect starts with `setLoadStatus('loading')` (a «Riprova» empties the page for the time of the read: banner and button gone, no second click possible). `try { Promise.all([...]); setCategories; setSetupWeekStartDate; if (plan) loadPlan(plan); setLoadStatus('ready'); } catch { console.error; setLoadStatus('error'); return; }` then, outside the try, `refreshSavedPlans(currentUserId).catch(console.error)` (non-fatal). A `cancelled` flag in the effect cleanup guards a retry racing a late answer.
- Render (:418-420): `if (!user || loadStatus === 'loading') return null;` and, for `'error'`, inside `max-w-lg mx-auto`: `<StatusBanner tone="danger" icon={<AlertTriangle className="h-5 w-5" />} title="Non riesco a caricare il pianificatore" description="Controlla la connessione e riprova: finché non leggo il piano di questa settimana non ti propongo di crearne uno." action={<Button variant="outline" className="h-11 lg:h-9" onClick={() => setInitAttempt(n => n + 1)}>Riprova</Button>} />` — no header, no setup form (same pattern as `ricette/page.tsx:167-181`).
- **Creation handlers** (:504-512 become named functions):
```ts
const [pendingReplace, setPendingReplace] =
  useState<{ mode: 'generate' | 'manual'; config: MealPlanSetupConfig; planId: string } | null>(null);

async function handleGenerate(config: MealPlanSetupConfig, replacePlanId: string | null = null) {
  if (!recipesReady) {
    // Reachable from the replace dialog when recipes turn unavailable after it opened.
    setPendingReplace(null);
    toastRecipesUnavailable(recipesAvailability);
    return;
  }
  try {
    const unfilled = await generateShuffledPlan(config, recipes, { replacePlanId });
    setPendingReplace(null);
    const filled = classifyUnfilledMealTypes(unfilled, config.activeMealTypes);
    if (filled === 'all') toast(ALL_MEALS_EMPTY_MESSAGE, { icon: 'ℹ️' });
    else if (filled === 'some') toast('Alcuni pasti sono rimasti vuoti: non avevi ricette adatte. Riempili a mano.', { icon: 'ℹ️' });
  } catch (err) {
    if (err instanceof PlannerError && err.kind === 'week-taken' && err.planId) {
      setPendingReplace({ mode: 'generate', config, planId: err.planId });
      return;
    }
    toast.error(plannerErrorMessage(err, 'Non sono riuscito a creare il piano'));
  }
}
```
  `handleCreateManual(config, replacePlanId = null)` mirrors it without the recipes gate and without the unfilled toast. The `setPendingReplace(null)` after a non-throwing call also closes the dialog when the hook reported a generic failure through `error`.
- **Replace confirmation** (new, next to the delete ConfirmDialog :683-691): `<ConfirmDialog open={pendingReplace !== null} onOpenChange={open => { if (!open) setPendingReplace(null); }} title="Sostituire il piano di questa settimana?" description="Il piano salvato viene riscritto da capo: si perdono i pasti, le spunte e le voci aggiunte a mano nella lista della spesa." confirmLabel="Sostituisci piano" isConfirming={isGenerating} onConfirm={async () => { if (!pendingReplace) return; if (pendingReplace.mode === 'generate') await handleGenerate(pendingReplace.config, pendingReplace.planId); else await handleCreateManual(pendingReplace.config, pendingReplace.planId); }} />` (variant default `destructive`; the block body keeps the handler's type `() => Promise<void>`, which `onConfirm: () => void | Promise<void>` at confirm-dialog.tsx:24 accepts under `strict`).
- Form wiring (:502-516): `onGenerate={config => handleGenerate(config)}`, `onCreateManual={config => handleCreateManual(config)}`, `isLoading={isGenerating}`, `generateDisabledReason={recipesAvailability === 'ready' ? null : recipesAvailability}`, `onRetryRecipes={() => { void refreshRecipes(); }}`.
- Week-taken banner text (:447) → «Puoi riaprirlo. Se ne crei uno nuovo qui sotto, sostituisce quello salvato: te lo chiedo prima.»
- **Duplicates**: `const weekPlanCount = savedPlans.filter(p => p.weekStartDate === viewedWeekStartDate).length;` and `const planRanks = useMemo(() => rankPlansWithinWeek(savedPlans), [savedPlans]);`. When `weekPlanCount > 1`, in BOTH steps, above the content: `<StatusBanner tone="warning" icon={<CalendarDays className="h-5 w-5" />} title={`Questa settimana ha ${weekPlanCount} piani`} description="Pianificatore e lista della spesa usano quello modificato più di recente. Apri gli altri da «Piani già salvati» ed elimina quelli che non ti servono." />`; in the calendar step the banner has `action` «Piani salvati» → `handleNewPlan()` (the setup lists the chips).
- **Chips by id** (:475-485): `onClick={() => handleOpenSavedPlan(plan)}`; label `formatWeekChipLabel(plan.weekStartDate) + (rank.count > 1 ? ` · piano ${rank.ordinal}` : '')`. `handleOpenSavedPlan(plan: MealPlan)`: `setSetupWeekStartDate(plan.weekStartDate); try { await loadPlanById(plan.id); } catch (err) { toast.error(plannerErrorMessage(err, 'Non riesco ad aprire il piano')); if (user) await refreshSavedPlans(user.uid).catch(() => undefined); }`. «Apri il piano» in the week-taken banner (:454) keeps `loadPlanForWeek(viewedWeekStartDate)` (canonical).
- **Recipe gating elsewhere**: `handleReshuffleSlot` (:181-189) starts with `if (recipesAvailability === 'loading' || recipesAvailability === 'error') { toastRecipesUnavailable(recipesAvailability); return; }`; `'empty'` falls through to the hook's existing message «Non ho altre ricette adatte…» (true there). `handleAddMealType` (:261-274) starts with `if (autofill && !recipesReady) { toastRecipesUnavailable(recipesAvailability); return; }`. `hasRecipes={recipes.length > 0}` (:543) → `autofillDisabledReason={recipesReady ? null : recipesAvailability}` (the card's tooltip then names the real reason, § 4.5). In the calendar step, when `recipesAvailability === 'error'`, a `StatusBanner tone="danger"` «Non riesco a leggere le tue ricette» with «Riprova» (`refreshRecipes`) above `PlanStructureCard`.
- **«Il piano è vuoto» banner** (:552-565): the sentence «Con ↺ ti propongo un'alternativa dal ricettario.» renders only when `recipesReady`; otherwise the description is «Tocca una cella per scegliere la ricetta.» alone, and with `recipesAvailability === 'empty'` it is followed by the link «Aggiungi la tua prima ricetta» (`/ricette/nuova`, same classes as in the setup form).
- **Per-plan Sets**: new `function planSlotKey(slot: MealSlot): string { return `${currentPlan?.id ?? ''}:${slotKey(slot)}`; }` next to `slotKey` (:288-290). `savingSlotKeys`, `savedSlotKeys`, `expandedSlotKeys` are read and written only through `planSlotKey` (:294, :298, :305, :576, :604-606), so a key saved on plan B never matches plan A, in any render, with no reset effect. The resets at :336-337 and :358-359 stay (they only free memory). Card wrapper key (:599) → `key={planSlotKey(slot)}` (a plan change remounts the card, so its local `expanded` state, NewRecipeReviewCard.tsx:42, starts fresh); the DOM `id` for the scroll target stays `new-recipe-${slotKey(slot)}` (one plan on screen at a time).
- **Copy notice** (`handleConfirmCopy`, :383-404): before the copy `const leftBehind = currentPlan ? countUnsavedRecipeSlots(currentPlan) : 0;`; success toast becomes, when `leftBehind > 0`: «Piano copiato. ${leftBehind === 1 ? '1 pasto con una ricetta AI non salvata è rimasto vuoto' : `${leftBehind} pasti con ricette AI non salvate sono rimasti vuoti`} nella copia: salvale qui nel ricettario e poi assegnale.» The copy dialog note (:659-661) gains «Le ricette AI non ancora salvate non vengono copiate.»
- Toasts of :244-245, :255-256, :270-271, :281-282, :398-399: only the copy (:398-399) changes here, to `plannerErrorMessage(err, 'Errore nella copia del piano')`. The other four can also surface a raw FirebaseError from `updateMealPlan` (English text: `removeDay` :497-500, `addDay` :520, `addMealType` :565-568, `removeMealType` :601-604 await it without a catch); they are left as they are here and typed by spec 09 (no raw Firebase message in a toast).

### 4.7 Other surfaces
- `e2e/support/backend.ts`: new helpers (§ 6).
- No route, no rule, no index, no env var.

### 4.8 Indirect readers (same data read elsewhere)
- `src/lib/hooks/useShoppingList.ts:176` — `getMealPlanByWeek` now returns the canonical plan: for a duplicated week the list may switch to the newest plan (intended). Re-measured by E2E E5. No edit.
- `useMealPlanner.ts:178` `loadPlanForWeek` and :268 copy guard — canonical through the same function. No signature change.
- `page.tsx:135` init — same.
- `handleConfirmDeletePlan` (page.tsx:345-370) reloads the CURRENT week (`getCurrentWeekMonday()`), not the viewed one: unchanged; with duplicates, deleting the canonical one makes the other canonical (E5 asserts on Firestore).
- `src/app/(dashboard)/dispensa/page.tsx:80,215` passes `recipes` to `CookableSuggestions` ignoring loading/error: display only, no write → spec 27.
- `WeeklyCalendarGrid` and `MealSlotEditorSheet` receive `recipes` for lookups: no write, unchanged.
- `src/components/meal-planner/MealSlotCell.test.tsx:38-50` pins ↺ presence: unchanged (↺ not disabled).
- `meal-plan-slots.test.ts:207-242` `buildPlanCopy` tests: still green with the filter (references kept; run today, 18/18).

---

## 5. Constraints and traps

- **Never persist `undefined`** (CLAUDE.md Firebase) — here `buildPlanContent`/`buildPlanReplacement` write `?? null` and `[]`; the pure tests assert no undefined value.
- **All user-owned queries filter by `userId`** — `getMealPlansByWeek` keeps `where('userId', '==', userId)`; `replaceMealPlanContent` re-checks `userId` inside the transaction.
- **`where + orderBy` needs a composite index** (CLAUDE.md) — here: no `orderBy`, two equalities, sort on the client; `firebase/firestore.indexes.json` unchanged.
- **`users/{uid}` and every collection are owner-only through `resource.data.userId`** (`firestore.rules:64-69`) — here a read of a deleted plan is refused, not "not found": `isPlanGoneError` treats `permission-denied` as gone.
- **No `onSnapshot`** (CLAUDE.md React Query) — here the week-taken guard is one `getDocs` at creation time; nothing listens.
- **Legacy invariant (sacred)** — here `buildPlanCopy` filters but never rebuilds a slot (reference-kept), the replace never touches another week, and no read path writes. A `servingsPlanned == null` slot copied stays byte for byte.
- **Every plan mutation goes through `applyPlan()` and calls `invalidateShoppingList()`** (CLAUDE.md Family plan, `useMealPlanner` CHECKLIST :61-63) — here `runWeekCreation` does both, for create and replace.
- **Destructive confirmations use `ConfirmDialog`; never native `confirm()`** — here «Sostituisci piano» is a ConfirmDialog (multi-slot destruction: the exception for single-slot edits does not apply).
- **Validation/error feedback uses `react-hot-toast`** — here gating messages are toasts; persistent states (init error, recipe error, duplicates) are `StatusBanner`s (tones: `info|success|warning|danger` — there is no `error` tone, `status-banner.tsx:5`).
- **Touch-primary: no hover-only controls; generous targets** — here «Riprova» and the invite link get `min-h-11 lg:min-h-0`/`h-11 lg:h-9`.
- **Semantic tokens only** (CLAUDE.md Theming) — no raw colors in the new reason line.
- **Dashboard pages add no outer padding** — the error state reuses `max-w-lg mx-auto` like the setup.
- **AGENTS.md gotcha "Two plan mutations in the same tick"** (Quick Reference row) — here the creation lock is a ref for the same reason: state is not visible to a second call in the same tick.
- **AGENTS.md gotcha "Playwright + async Firestore write: false positive"** — here every E2E waits on Firestore (`expect.poll`) or on a marker that exists only after the write, never on setup text.
- **WORKFLOW § 2: a fixed sleep becomes a condition** — the double-tap E2E proves "no second document" by a later write acknowledged in order (Firestore acks a client's writes in order), not by waiting.
- **Series rule** — no spec number, D-number or defect id in code, comments or test names.

---

## 6. Tests

Every test below names the mutation that turns it red. Test names are the `it(...)`/`test(...)` strings.

### 6.1 Jest, pure

`src/lib/utils/meal-plan-slots.test.ts` (extend; reuse `makePlan`/`makeSlot`; timestamps as `{ toMillis: () => n } as unknown as Timestamp`):
1. `should pick the most recently updated plan of the week, whatever the ids` — mutation: `return plans[0] ?? null` (today's id order) → red.
2. `should break an updatedAt tie on the newest createdAt` — mutation: drop the createdAt comparator → red.
3. `should break a full tie on the lowest id` — mutation: compare ids descending → red.
4. `should rank a plan without updatedAt after every dated plan` — mutation: `if (a === null) return -1` → red.
5. `should return null for a week without plans` — mutation: `return sortWeekPlansCanonical(plans)[0]` → `undefined`, `toBeNull` red.
6. `should leave unsaved AI recipes out of a copy and keep every other slot by reference` — mutation: `slots: plan.slots` → red (length) / `.map(s => ({ ...s }))` → red (`toBe`).
7. `should count unsaved AI recipes, ignoring slots without the newRecipe key` — mutation: `!== null` → red.
8. `should replace the content and reset every shopping field, never the week` — asserts exact sorted key set, `[]` ×3, no `weekStartDate`, no undefined — mutation: remove `shoppingCheckedIds: []` → red; spread `...content` → red.

`src/lib/utils/planner-flow.test.ts` (new):
9. `should tell loading, error, empty and ready recipes apart` (includes `{ loading: false, error: 'x', count: 3 }` → `'ready'`) — mutation: `count >= 0 ? 'ready'` → red; drop the error branch → red; test `error` before `count` → red.
10. `should classify unfilled meal types as none, some or all` — mutation: `some` for `every` → red.
11. `should create on a free week, replace only the confirmed plan, ask otherwise` (5 cases incl. confirmed-but-deleted → create, confirmed-but-other-id → ask) — mutation: always `create` → red; `replace` when `confirmedReplacePlanId != null` → red.
12. `should build plan content with null days and the chosen people` — mutation: `activeDays: config.activeDays` → undefined → red.
13. `should rank plans within their own week in canonical order` — mutation: rank in input order → red.

`src/lib/utils/planner-errors.test.ts` (new):
14. `should read permission-denied and not-found as a plan gone` — mutation: drop `permission-denied` → red.
15. `should show only a PlannerError's own message` — mutation: `err instanceof Error ? err.message` → red (Firebase English text leaks).

### 6.2 Jest, Firestore layer

`src/lib/firebase/meal-plans.test.ts` (new; `jest.mock('firebase/firestore')` with `collection/query/where/getDocs/doc/runTransaction/serverTimestamp` fakes, `jest.mock('./config', () => ({ db: {} }))`):
16. `should resolve the week to its most recently updated plan` — `getDocs` returns [older id 'a', newer id 'b'] → `getMealPlanByWeek` returns 'b', and `limit` is never called — mutation: restore `limit(1)` + `docs[0]` → red.
17. `should rewrite the plan in a transaction on the same document` — fake tx with `get` (owner, same week) and `update` spy → `update` called once with `buildPlanReplacement(content)` + `updatedAt` sentinel on the planId ref; result id = planId — mutation: `createMealPlan` / a different ref → red.
18. `should report a plan deleted meanwhile as gone` — tx.get rejects `{ code: 'permission-denied' }` → rejects `PlannerError` kind `gone`; and `exists() === false` → same, `update` never called — mutation: remove the catch mapping → red (raw error); remove the existence check → red (`update` called).
19. `should refuse to replace another user's or another week's plan` — `userId` or `weekStartDate` differs → `gone`, no update — mutation: drop the `userId` check → red.

### 6.3 Jest, hook (`renderHook`)

`src/lib/hooks/useMealPlanner.test.tsx` (new; mocks `@/lib/firebase/meal-plans`, `@/lib/firebase/firestore`, `@/lib/firebase/categories`, `@/lib/hooks/useAuth` → `{ user: { uid: 'u1' } }`, `@/lib/hooks/useFamilyProfile` → `{ familyProfile: null }`, `@tanstack/react-query` `useQueryClient` → `{ invalidateQueries: jest.fn() }`):
20. `should create one plan when manual creation is triggered twice in the same tick` — `createMealPlan` returns a deferred promise; two `createManualPlan` calls inside one `act`; `isGenerating` true while pending, false after; `createMealPlan` called once — mutation: remove `creatingRef` → called twice; remove `setIsGenerating(true)` → red.
21. `should refuse to create a plan on a taken week and name the week's plan` — `getMealPlanByWeek` resolves `{ id: 'p1', ... }` → `generateShuffledPlan` rejects `PlannerError` (`kind` `week-taken`, `planId` 'p1'); `createMealPlan` and `replaceMealPlanContent` not called — mutation: skip the guard → red.
22. `should replace the confirmed plan in place` — same plan, `{ replacePlanId: 'p1' }` → `replaceMealPlanContent('p1', 'u1', content)`; `result.current.currentPlan.id === 'p1'`; `step === 'calendar'` — mutation: create instead → red.
23. `should reload the week and explain when the plan to replace is gone` — `replaceMealPlanContent` rejects `PlannerError('gone')`, the second `getMealPlanByWeek` resolves another plan → the call resolves (no throw), `error === PLAN_GONE_MESSAGE` after the `act`, `getMealPlanByWeek` called twice — mutation: rethrow → red; `setError` before the reload → red (`loadPlan` clears it).
23b. `should report a failed week read as a creation failure, not as a plan gone` — `getMealPlanByWeek` rejects `{ code: 'permission-denied' }` → `error === CREATE_PLAN_FAILED_MESSAGE`, `getMealPlanByWeek` called once — mutation: map with `isPlanGoneError(err)` → red.
24. `should report a deleted plan as gone when opened by id` — `getMealPlan` rejects `{ code: 'permission-denied' }` → `loadPlanById` rejects `PlannerError` `gone`; resolves `null` → same — mutation: swallow and return → red.
24b. `should refuse to copy onto a taken week with its own message` — `getMealPlanByWeek` resolves a plan → `copyPlanToWeek` rejects `PlannerError` kind `week-taken`, message «Esiste già un piano per quella settimana», `createMealPlan` not called — mutation: back to `new Error(...)` → red (`instanceof PlannerError`).

### 6.4 Jest, page component

`src/app/(dashboard)/pianificatore/page.test.tsx` (new; same module mocks as 6.3 plus `@/lib/hooks/useRecipes` (controllable), `react-hot-toast` (spy); the real `useMealPlanner`; `MealPlanSetupForm`/grid render for real):
25. `should show an error with Riprova when the planner cannot load` — `getUserCategories` rejects → text «Non riesco a caricare il pianificatore», no «Genera piano (shuffle)»; resolve and click «Riprova» → the form appears — mutation: today's catch-and-finally → red.
26. `should keep the week's plan when only the saved plans fail to load` — `getUserMealPlans` rejects, week plan resolves → calendar rendered, no error banner — mutation: `await refreshSavedPlans` back inside the fatal try before `loadPlan` → red.
27. `should disable Genera while recipes load and keep manual creation` — `useRecipes` `{ loading: true }` → Genera disabled, «Sto caricando le tue ricette…», «Crea piano manuale» enabled — mutation: omit `generateDisabledReason` → red; pass `isLoading={isGenerating || !recipesReady}` → red (manual disabled).
28. `should offer Riprova when recipes fail to load` — `{ error: 'x' }` → click «Riprova» → `refreshRecipes` called — mutation: not wiring `onRetryRecipes` → red.
29. `should not re-roll a slot while recipes are unavailable` — plan loaded, recipes error → click «Rimescola questo slot» → `toast.error` with «Non riesco a leggere le tue ricette: riprova tra poco», `updateMealPlanSlots` not called, never «Non ho altre ricette adatte»; «Riempi con shuffle» disabled after choosing a meal to add, with `title` «Non riesco a leggere le tue ricette» — mutation: remove the gate → red; keep the fixed «Non hai ancora ricette da cui pescare» title → red.
30. `should not show a recipe as saved after switching to another plan` — plan A and plan B (different ids, both with an unsaved `newRecipe` on Mon-pranzo); save A's card (mocks resolve) → «Settimana successiva» loads B → B's card shows the «Salva nel ricettario» button, not «Salvata» — mutation: Sets keyed by `slotKey` again → red.
31. `should not promise a re-roll on an empty plan when the cookbook is empty` — `useRecipes` resolves `[]`, week plan with `slots: []` → «Il piano è vuoto» banner contains «Tocca una cella per scegliere la ricetta.», not «alternativa dal ricettario», and the link «Aggiungi la tua prima ricetta» — mutation: render the ↺ sentence unconditionally → red.

### 6.5 E2E — `e2e/plan-week.spec.ts` (new)

One throwaway user per file (`createTestUser('settimanale')`); tests run in declaration order (workers 1, `fullyParallel: false`); each test seeds or creates the plans of its own weeks and reaches them with the week arrows from the current week, which it never needs to hold a plan (the arrows exist in both steps), so a failed test does not fail the next one. Weeks: E1/E2 W0, E4 W+1, E5 W+2, E6 W+3 (chips read from W+7, free), E7 W+4 → W+5, E3 W+6. New helpers in `e2e/support/backend.ts`:
- `mondayOfWeekFromNow(weeks: number): string` — `mondayOfThisWeek()` shifted by whole weeks (local date math as there).
- `seedWeekPlan(user: TestUser, plan: { id?: string; weekStartDate: string; slots: Array<Record<string, unknown>>; updatedAt?: Timestamp; shoppingCheckedIds?: string[] | null }): Promise<string>` — like `seedPlanWithMondayLunch` (:168-199) but with an optional explicit document id (`db.collection('meal_plans').doc(id).set(...)`), week, slots and `updatedAt`.
- `weekPlans(user: TestUser, weekStartDate: string): Promise<Array<{ id: string; data: FirebaseFirestore.DocumentData }>>` — Admin query on `userId` + `weekStartDate`.

Tests (decoy words invented):
- **E1** `should disable Genera on an empty cookbook and write nothing` — before any recipe: «Genera piano (shuffle)» `toBeDisabled()`, link «Aggiungi la tua prima ricetta» with `href="/ricette/nuova"`, «Crea piano manuale» enabled; `weekPlans(user, W0)` empty — mutation: drop the `empty` reason → red.
- `test.describe('with recipes')`, `beforeAll` seeds «Sformato fenicottero», «Zuppa ornitorinco», «Torta pangolino» (servings 2, `tutte_stagioni`):
- **E2** `should generate a plan for every planned meal on a free week` — Genera on W0 → `expect.poll(weekPlans count) = 1`; 14 slots (7 days × pranzo+cena), each `servingsPlanned === 2`, `variants === null`; `defaultServingsPlanned === 2` — mutation: `buildShuffledSlots` without `defaultServingsPlanned` → red.
- **E3** `should ask before replacing the week's plan and keep one document` — `seedWeekPlan` on W+6 with one slot («Zuppa ornitorinco») and `shoppingCheckedIds: ['farina']`; planner → «Settimana successiva» ×6 → «Nuovo piano» → banner text «sostituisce quello salvato» → Genera → dialog «Sostituire il piano di questa settimana?» → «Annulla» → doc unchanged (`updatedAt` equal); Genera → «Sostituisci piano» → `expect.poll(updatedAt changed)`; still one doc, same id, `shoppingCheckedIds` = `[]` — mutation: no guard → 2 docs; delete + create → id differs; no reset → `['farina']`.
- **E4** `should create one plan on a double tap of the manual button` — «Settimana successiva» (W+1); `getByRole('button', { name: 'Crea piano manuale' }).evaluate(b => { b.click(); b.click(); })`; then fill one cell («Aggiungi ricetta» → «Scegli la ricetta base» → «Sformato fenicottero», as `plan-shopping.spec.ts:68-71`) and `expect.poll` its slot on the on-screen plan; then `weekPlans(W+1)` length 1 (a second `addDoc`, if issued, was issued before the cell write and is acknowledged before it) — mutation: remove `creatingRef` → 2.
- **E5** `should show the most recently updated of two plans and flag the duplicate` — W+2: `seedWeekPlan` id `'0-older'` (slot «Zuppa ornitorinco», `updatedAt` 2 days ago) and `'1-newer'` (slot «Torta pangolino», now); planner → «Settimana successiva» ×2 → banner «Questa settimana ha 2 piani»; `/lista-spesa` → press «Settimana successiva» until the week label equals W+2's label, computed in the test with the page's rule (`formatWeekLabel`, lista-spesa/page.tsx:22-27: «d-d mese anno» in `it-IT`; zero presses if the list already opens on that week, at most 3) → the newer recipe's decoy ingredient «pangolina candita» visible and the older's «ornitorinco secco» absent; back to the planner W+2 → «Elimina piano corrente» → confirm → `weekPlans(W+2)` = `['0-older']` — mutation: `getMealPlanByWeek` back to `limit(1)` → the lowest id `'0-older'` shows → red.
- **E6** `should open a saved plan by id and report one deleted elsewhere` — W+3: seed one plan; open the planner → «Settimana successiva» ×7 (W+7, free: the setup lists the chips); delete the W+3 doc with `db`; click its chip → toast «Questo piano non esiste più…»; `weekPlans(W+3)` empty; `expect(await readStatusAs(user, `meal_plans/${id}`)).toBe(403)` (the rules refuse a deleted plan rather than answer not-found: the fact the `getMealPlan` comment states) — mutation: chip opens by week → no toast → red.
- **E7** `should leave unsaved AI recipes out of a copied plan` — W+4: seed a plan with one `newRecipe` slot («Crostata axolotl», inline ingredients) and one cookbook slot; open it, copy to W+5 (dialog date input) → `weekPlans(W+5)[0].slots` length 1, no `newRecipe`; toast mentions «1 pasto» — mutation: `slots: plan.slots` → length 2 → red.

Expected suite growth: 7 tests, about +35 s on the whole run (today 68 s / 17 tests, WORKFLOW § 3). The `Browser tests:` line in WORKFLOW § 3 is rewritten with the measured run.

---

## 7. Guided verification

Throwaway script `e2e/scratch/settimana-unica.mjs` (Admin SDK on the emulators, `npm run emulators` + `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true npm run dev`). Fixtures, invented: user `collaudo-settimana@e2e.test` with one category «Piatti di prova» and recipes «Sformato fenicottero», «Zuppa ornitorinco», «Torta pangolino», all three with `categoryIds: [<id of «Piatti di prova»>]` (the per-meal filter of the setup appears only with `categories.length > 0`, MealPlanSetupForm.tsx:398-402); a second user `collaudo-vuoto@e2e.test` with no recipe; for the first user: a legacy plan on W-1 with `servingsPlanned` absent on every slot and one `newRecipe` slot «Crostata axolotl» on Monday pranzo; a second legacy plan on W-2 with one `newRecipe` slot «Sformato lemure» on the same Monday pranzo (same `${dayIndex}-${mealType}` key, so the old Sets would leak between them); two plans on W+2 (`'0-older'`, `'1-newer'`). The mirror of the real account is not needed (no pre-existing data semantics change beyond duplicates, which fixtures cover).

- **A — Invarianza** (expected first): opening the planner, the week arrows and «Apri il piano» on W-1 leave the W-1 document byte-for-byte equal (deep-equal of `slots` and `updatedAt` before/after); `e2e/plan-shopping.spec.ts` and `e2e/pantry-cooking.spec.ts` green.
- **B — Cambio di contesto**: the W+2 duplicates exist → expected: banner «Questa settimana ha 2 piani», chips «· piano 1» / «· piano 2», the shopping list on W+2 lists the newer plan's decoy ingredient (Firestore: the newer doc has the greater `updatedAt`).
- **C — Comportamento nuovo** (one by one, expected first): C1 Genera on a taken week → dialog, «Annulla» → `meal_plans` count unchanged; C2 «Sostituisci piano» → same id, `shoppingCheckedIds` `[]`; C3 Genera on W+3 with «Piatti di prova» excluded for both pranzo and cena (the per-meal category filter in the setup) → toast «Nessun pasto riempito…» and a document with `slots: []`; C4 copy W-1 → W+6: copy has every slot except «Crostata axolotl», legacy slots without `servingsPlanned` (deep-equal with the source minus one), toast «1 pasto…»; C5 save «Crostata axolotl» on W-1 (its card shows «Salvata»), then «Settimana precedente» to W-2 → the «Sformato lemure» card shows «Salva nel ricettario», not «Salvata», and its panel is closed.
- **D — Sotto la UI**: with the setup of W+7 open and the week free on screen, the script writes a plan for W+7 with the Admin SDK ("another device"); Genera → expected: the replace dialog (the guard reads the server, not the stale chip list), no second document.
- **E — Casi negativi** (the rules do not change, so the pair is a READ pair through them, with `readStatusAs`): the first user reads their `'1-newer'` plan → 200; `collaudo-vuoto` reads the same path → 403; a plan id the script has just deleted → 403 for its owner too (the fact `isPlanGoneError` relies on). Then the negative of the new flow: with the replace dialog open on a week whose plan is P, the script deletes P and writes another plan Q for that week with the Admin SDK; the owner's «Sostituisci piano» → expected: the dialog asks again (it now names Q), Q's `updatedAt` is unchanged and the week still holds one document — nothing is written onto a plan the user did not see (§ 3 #4).
- **F — Giro guidato** (at the owner's go, before the commit; windows opened with `MSYS_NO_PATHCONV=1 node scripts/collaudo-finestre.mjs --email=<fixture> --password=<fixture> --url=/pianificatore`, the fixture password from the seed script, never dictated; one item per message):
  1. Setup of the current week with a saved plan: the banner text and, after Genera, the dialog «Sostituire il piano di questa settimana?» — must read clearly that meals, checks and manual items are lost; bug: a plan created without the dialog.
  2. User `collaudo-vuoto`, `--width=390`: Genera disabled, the line «Il ricettario è vuoto…» with the link inside the sticky CTA bar, above the bottom navigation; bug: the line hidden behind the bar, or the link under 44 px.
  3. W+2 duplicates: warning banner and chip suffixes; bug: identical chips.
  4. Copy of W-1: the toast wording about the AI recipe left behind; bug: no mention, or a copy with the AI recipe.
  5. Dark theme of item 2, switched from the app's theme control in the same window (the script has no colour-scheme option): the reason line and the invite link legible; bug: low contrast.
  Not covered by the tour: the init error banner and the recipes-loading line (transient; covered by page tests 25-28); two real devices racing in the same second (accepted, made visible by the banner).
- **G — Ripristino**: `--chiudi` on the windows, delete both fixture users' data and the script, `node ~/.claude/processi-collaudo.mjs` at zero; record in `doc/guide/guided-testing.md` and one line in CLAUDE.md «Guided tests closed», the block's oldest line removed (§ 9).

---

## 8. Rollout

- Firestore rules and indexes: none to deploy.
- Environment variables: none.
- Order: code only. Old open tabs keep the old behaviour until reload (they can still create a duplicate; the new code makes it visible and deletable).
- Owner-only steps: none required. Optional, one line: open «Pianificatore» → «Nuovo piano» on the production account and look at «Piani già salvati» — expected: any duplicated week shows « · piano 2»; delete the one not wanted.
- Measure that closes: `npm run test` green (33 new tests), `npx tsc --noEmit`, `npx next build --webpack`, `npm run test:e2e` green with the 7 new tests, guided phases A-E green and tour F closed.

---

## 9. Documentation

Net deltas per document; the session measures each file before and after and checks the ceilings on the measured result. Specs 01-07 run first: none of them edits the CLAUDE.md «Family plan» section or the AGENTS.md § 9 paragraphs named below (:382, :397), so those lines start from the de6e64a text; the Quick Reference row added here is a new row.

- **CLAUDE.md** (net, outside the two blocks below: about +300, within the 450 per spec):
  - «Family plan» section (:124-131), new bullet (new bullet: no existing bullet covers week uniqueness): «One plan per week: every reader resolves a week through `getMealPlanByWeek()` (canonical = most recently updated); a plan is created only behind the week-taken guard of `useMealPlanner`, and «Sostituisci» rewrites the same document — details in AGENTS.md "One plan per week"» (+~300). The function-level detail (`pickCanonicalWeekPlan`, `replaceMealPlanContent`, `buildPlanReplacement`, the in-flight lock, the copy filter) lives in AGENTS.md, not here.
  - «Recent Changes»: the single entry is REPLACED by this spec's (≤ 600 characters: one plan per week with confirmed replace, canonical week plan for planner and shopping list, Genera gated on loaded recipes, init error banner, copies leave unsaved AI recipes behind); the entry the previous spec left goes to `git log`. Net: this entry's length minus the replaced one's, measured by the session.
  - «Guided tests closed»: one line added («One plan per week + planner loading states»: phases A-E green, tour F outcome, ~150 characters) and the oldest line of the block removed, so the block keeps 8 lines (the full record stays in `doc/guide/guided-testing.md`). Net ≈ 0.
- **AGENTS.md** (net about +1,200, no ceiling):
  - § 9 «Copy plan» paragraph (:397) rewritten: "verbatim" becomes "verbatim except unsaved AI recipes (`newRecipe`), left empty in the copy with a notice" (+~120).
  - § 9 «One plan per week», new paragraph right after «Copy plan» (new paragraph: no existing paragraph covers it): every reader resolves a week through `getMealPlanByWeek()` → `pickCanonicalWeekPlan()` (newest `updatedAt`, then `createdAt`, then lowest id; two equalities, no `orderBy`, no index); a plan is created only through `runWeekCreation` in `useMealPlanner` (week-taken guard read from the server + in-flight ref lock); «Sostituisci piano» rewrites the SAME document with `replaceMealPlanContent()` in a transaction, shopping state reset through `buildPlanReplacement()` (a new per-plan field must join it and its key-set test); existing duplicates are surfaced (banner, « · piano N» chips) and never auto-merged; the ordinal follows the last edit, so editing the older plan of a duplicated week makes it canonical — intended; a deleted plan read by id answers `permission-denied`, read as gone by `isPlanGoneError()` (+~800).
  - Quick Reference, new row (new row: no existing row covers it — «React Query + user null» :56 is about auth timing, not about data while loading): «`useRecipes()` returns `[]` while loading or failed» → an empty plan saved / «non hai ricette» shown to a user who has them → gate on `loading`/`error` through `getRecipesAvailability()` (+~280).
  - The «last write wins on the whole plan — accepted» sentence (:382) is not touched here (spec 09 rewrites it).
- **doc/guide/guided-testing.md** (net about +1,200): the record of this guided test (+~900) and the trap «a double tap is reproduced with two `.click()` in one `evaluate`; absence of a second write is proven by a later write acknowledged in order» (+~300), in the traps list (new entry: no existing trap covers it).
- **WORKFLOW.md § 3** (net ±20): the `Browser tests:` line rewritten with the measured whole run; § 3 stays under its 12,000-character ceiling.
- **Draft Release Temp.md** (net about +560; ceiling 60,000), «🐛 Bug Fixes», planner area: «Fixed the Meal Planner creating a second plan for a week that already had one: generating or creating a plan now asks before replacing it, and the shopping list always follows the week's most recent plan.» · «Fixed the Meal Planner treating recipes that were still loading, or failed to load, as an empty cookbook; with no recipes yet, Generate now invites you to add your first one.» · «Fixed copying a plan duplicating AI recipes that were never saved: they are now left out of the copy, with a notice.» (+~560). Line 36 («Added the Weekly Meal Planner…») is not rewritten.
- **Code comments**: `getMealPlanByWeek`, `getMealPlan` (measured), `createMealPlan`, `buildPlanCopy`, `useMealPlanner` CHECKLIST item (4), `MealPlanSetupForm` and `PlanStructureCard` new props, `getRecipesAvailability` (why loaded recipes win over a refetch error), page header comment «ON MOUNT» (:48-50) gains the error state.
- README, SETUP, DESIGN.md: no change (no new token or component; `StatusBanner`/`ConfirmDialog` reused).

---

## 10. Out of scope

- Single transactional write door (`PlanOp`, `mutateMealPlan`, `runPlanOp`, `applyPendingOps`), merge across devices, rollback, `servings || 4` and `categoryIds` dedup in `saveNewRecipeToCookbook`, AGENTS.md :382 and :120 → **spec 09**.
- Server-certified reads (`readQuery` inside `getMealPlansByWeek`, `getUserCategories`, `getUserMealPlans`), offline vs error vs empty states, `queryView` replacing `getRecipesAvailability` on this page, unhandled rejections of `loadPlanForWeek` from the week arrows (page.tsx:314-330), a failure of the saved-plans read alone (today: `console.error`, chips and duplicate banner absent, § 3 #13), `dispensa/page.tsx` `CookableSuggestions` on unloaded recipes → **spec 27**.
- Write lock with timeout and pending-writes indicator around `createManualPlan`/`generateShuffledPlan` (`runGuardedWrite`) → **spec 28**.
- Copying a slot whose recipe was deleted (orphan dropped with notice) → **spec 12**; it extends the same copy toast.
- Resetting per-plan cooking marks (`cookedSlotKeys`) on replace → **spec 22** adds the field to `buildPlanReplacement` and its key-set test; the "already added to pantry" memory → **spec 23**, which owns that field: a per-plan field joins `buildPlanReplacement` and its key-set test there.
- Shuffle rules (D38, out-of-season fallback) and the week handed to the shopping list (D30) → **spec 26**.
- `userId` immutable in the rules → **spec 13**.
- Dead-code elision after spec 34 → **elision prompt**. `getMealPlan` (`meal-plans.ts:61`) has no caller at de6e64a; from this spec on `loadPlanById` calls it (specs 09, 22 and 29 call it too), so it is live. Spec 13 § 10 states the same, and the elision prompt keeps it. The three dead functions of G1-firebase-12 (`getLatestMealPlan`, `toggleIngredientChecked`, `toggleStepChecked`) stay on its list.
- Deterministic plan id `${uid}_${weekStartDate}` (true uniqueness under a same-second race) → **next planning session**, area shopping list / Batch Cooking (`pickCanonicalWeekPlan` is its dual read).
- Chip layout and planner page states visual redesign, G1-planner-10 (title copied in the slot) → **next planning session**, redesign. Same heir: legacy slots with `newRecipe: null`, no `existingRecipeId` and only a `recipeTitle`, which `isNewRecipeSlot` (MealSlotCell.tsx:73-76) paints as new. Here `buildPlanCopy` copies them unchanged and `countUnsavedRecipeSlots` does not count them; no review card offers them for saving (the page renders cards only for `newRecipe !== null`, page.tsx:406), so a copy cannot turn them into a duplicate cookbook recipe.

---

## 11. Contracts and files

Contracts created (names, signatures and files are final; specs 09, 12, 22, 23, 26, 27, 28 use them identically):
- `PlannerError` — `class PlannerError extends Error { readonly kind: 'guard'|'week-taken'|'gone'|'slot-changed'|'write'; readonly planId: string | null; constructor(kind, message: string, planId: string | null = null) }` — `src/lib/utils/planner-errors.ts`. The `planId` field names the plan the error is about (the plan to replace). This file lands first, so it is the base: spec 09 EXTENDS `planner-errors.ts` (09 § 4 «planner-errors.ts — EXTENDED (created by 08)») — it keeps `planId` (third constructor argument, default `null`), `WEEK_TAKEN_MESSAGE`, `PLAN_GONE_MESSAGE`, `CREATE_PLAN_FAILED_MESSAGE` and `isPlanGoneError`, adds `toPlannerError` and a default message per kind, which leaves every call written here compiling.
- `PlannerErrorKind`, `WEEK_TAKEN_MESSAGE`, `PLAN_GONE_MESSAGE`, `CREATE_PLAN_FAILED_MESSAGE` (new, exported), `isPlanGoneError(err: unknown): boolean`, `plannerErrorMessage(err: unknown, fallback: string): string` — same file. Page-local, not exported (`pianificatore/page.tsx`): `RECIPES_LOADING_MESSAGE`, `RECIPES_ERROR_MESSAGE`, `RECIPES_EMPTY_MESSAGE`, `ALL_MEALS_EMPTY_MESSAGE`, `toastRecipesUnavailable`, `planSlotKey`.
- `getMealPlansByWeek(userId: string, weekStartDate: string): Promise<MealPlan[]>` and `getMealPlanByWeek(userId: string, weekStartDate: string): Promise<MealPlan | null>` (= `pickCanonicalWeekPlan(getMealPlansByWeek(...))`) — `src/lib/firebase/meal-plans.ts`.
- `pickCanonicalWeekPlan(plans: MealPlan[]): MealPlan | null`, `sortWeekPlansCanonical(plans: MealPlan[]): MealPlan[]` (new helper) — `src/lib/utils/meal-plan-slots.ts`.
- `PlanContent` type, `buildPlanReplacement(content: PlanContent): Omit<PlanContent,'weekStartDate'> & Required<Pick<MealPlan,'shoppingCheckedIds'|'shoppingCustomItems'|'shoppingPantryIncludedIds'>>`, `countUnsavedRecipeSlots(plan: MealPlan): number`; `buildPlanCopy(plan: MealPlan, targetWeekStartDate: string): PlanContent` (return type renamed, same shape) — `src/lib/utils/meal-plan-slots.ts`.
- `replaceMealPlanContent(planId: string, userId: string, content: PlanContent): Promise<MealPlan>` — runTransaction on the same document; throws `PlannerError('gone')` — `src/lib/firebase/meal-plans.ts`. It takes a typed `content: PlanContent` and returns the plan; the shopping reset is delegated to `buildPlanReplacement`, which later specs extend.
- `createMealPlan(userId: string, planData: PlanContent): Promise<string>` — parameter type narrowed.
- `recipesReady` — `const { recipes, loading, error, refreshRecipes } = useRecipes();` — `pianificatore/page.tsx`; `recipesReady = getRecipesAvailability({ loading, error, count: recipes.length }) === 'ready'`, never `!loading && !error`, so recipes already loaded stay usable after a failed background refetch (§ 3 #11); `RecipesAvailability` and `getRecipesAvailability(state: { loading: boolean; error: string | null; count: number }): RecipesAvailability` — `src/lib/utils/planner-flow.ts`. The form keeps `isLoading={isGenerating}`; the new prop is `generateDisabledReason?: Exclude<RecipesAvailability,'ready'> | null` (not `string`) plus `onRetryRecipes?: () => void` — `MealPlanSetupForm.tsx`; `PlanStructureCard`'s `hasRecipes: boolean` becomes `autofillDisabledReason: Exclude<RecipesAvailability,'ready'> | null`.
- `classifyUnfilledMealTypes`, `WeekCreationDecision`, `decideWeekCreation`, `buildPlanContent`, `rankPlansWithinWeek` — signatures in § 4.2 — `src/lib/utils/planner-flow.ts`.
- `useMealPlanner`: `generateShuffledPlan(config, recipes, options?: { replacePlanId?: string | null }): Promise<MealType[]>`, `createManualPlan(config, options?: { replacePlanId?: string | null }): Promise<void>` (both throw `PlannerError('week-taken')`), `loadPlanById(planId: string): Promise<void>` — `src/lib/hooks/useMealPlanner.ts`. Spec 28 wraps both creations in `runGuardedWrite` without changing these signatures.
- E2E helpers `mondayOfWeekFromNow`, `seedWeekPlan`, `weekPlans` — `e2e/support/backend.ts` (local to this spec's tests; spec 09 declares its own `seedPlan`).

Contracts used:
- `invalidateShoppingList()` — existing (`src/lib/hooks/useMealPlanner.ts:153`), the planner's entry to the shopping-list invalidation; called by `runWeekCreation`.
- `getMealPlan(planId: string, userId: string): Promise<MealPlan | null>` — existing (`src/lib/firebase/meal-plans.ts:61`), signature unchanged, comment rewritten; made live by `loadPlanById` (§ 4.3, § 10).
- `useRecipes()` → `{ recipes, loading, error, refreshRecipes }` — existing (`src/lib/hooks/useRecipes.ts:61`).
- `StatusBanner` (`src/components/ui/status-banner.tsx`) and `ConfirmDialog` (`src/components/ui/confirm-dialog.tsx`) — existing.
- `UseShoppingListReturn` (`src/lib/hooks/useShoppingList.ts`, as spec 06 leaves it) — read unchanged; its plan now resolves through the canonical `getMealPlanByWeek`.

Files touched:
- `src/lib/utils/planner-errors.ts` (new), `src/lib/utils/planner-errors.test.ts` (new)
- `src/lib/utils/planner-flow.ts` (new), `src/lib/utils/planner-flow.test.ts` (new)
- `src/lib/utils/meal-plan-slots.ts`, `src/lib/utils/meal-plan-slots.test.ts`
- `src/lib/firebase/meal-plans.ts`, `src/lib/firebase/meal-plans.test.ts` (new)
- `src/lib/hooks/useMealPlanner.ts`, `src/lib/hooks/useMealPlanner.test.tsx` (new)
- `src/app/(dashboard)/pianificatore/page.tsx`, `src/app/(dashboard)/pianificatore/page.test.tsx` (new)
- `src/components/meal-planner/MealPlanSetupForm.tsx`, `src/components/meal-planner/PlanStructureCard.tsx`
- `e2e/plan-week.spec.ts` (new), `e2e/support/backend.ts`
- `CLAUDE.md`, `AGENTS.md`, `WORKFLOW.md` (§ 3 line), `doc/guide/guided-testing.md`, `Draft Release Temp.md`

---

## 12. Size and model

Size **M**: one area (planner), no migration, 6 production files + 2 new pure modules, 7 E2E tests. Model **Opus 5.5 · medium**: the spec creates shared contracts (`PlannerError`, `getMealPlanByWeek`/`pickCanonicalWeekPlan`, `replaceMealPlanContent`, `recipesReady`) that specs 09, 12, 22, 23, 27 and 28 build on. Nothing requires high effort: every choice is decided here and the pure code is already written and run.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **M**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/08-plan-week-uniqueness-loading.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/08-plan-week-uniqueness-loading.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 08 nella tabella dell'indice passano a «implemented <data>»
```
