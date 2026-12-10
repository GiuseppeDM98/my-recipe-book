# 12 — Deleted recipes: cooking sessions, plan slots and lists that still point to them

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 06, 07, 08, 09 · **Size**: L · **Model**: Opus 5.5 · medium

Line numbers: commit de6e64a, 2026-12-10. This spec starts from the code left by specs 01-11. Where an
earlier spec changes a file touched here (06 and 07 on the shopping list, 08 and 09 on the planner),
the spec names that spec's contract (section 11) and never line numbers that do not exist yet.

Perimeter: the whole deleted-recipe package (five defects), plus G1-planner-10 (stale title in the slot) and the
deleted-recipe half of G5-g5-adhoc-snapshot-vs-recipe-lifecycle-7. Owner decisions D27 and D28; the
adopted choice «copia del piano: pasto orfano scartato con avviso». The design is this spec's.

Root cause in one sentence: `deleteRecipe` cascades to nothing, and every owner rule reads
`resource.data.userId`, so any later `getDoc` of the deleted id is DENIED (not answered "missing") and
takes down whatever batch it belongs to.

## 1. The problem today

### 1.1 G1-firebase-2 — a deleted recipe still referenced makes `getRecipe` throw (severity: high)

- `firebase/firestore.rules:24`: `allow read: if isOwner(resource.data.userId);`. For a document
  that does not exist `resource` is null, the rule errors, the read is denied.
- `src/lib/firebase/firestore.ts`, `getRecipe`, lines 71-85: `getDoc` at :73 has no `try`; the
  branch `!recipeSnap.exists()` at :77 and the doc comment at :67-69 («Returns null for both
  non-existent recipes and unauthorized access») are never reached for a missing or foreign id: the
  call rejects with `permission-denied`.
- `getRecipesByIds`, lines 143-156: `Promise.all` at :148 rejects as a whole; its comment at
  :137-138 («Silently skips IDs that do not exist») is false.
- `deleteRecipe`, lines 170-173, deletes one document; the doc at :166-168 says sessions «must be
  cleaned up separately». Its only caller is `ricette/[id]/page.tsx:42`.
- Breaking cases: (1) a plan slot points to a deleted recipe → `useShoppingList.ts:179` rejects →
  after spec 06 the list shows the read-error banner forever (a retry fails the same way), before 06
  it showed «Questa settimana resta leggera»; (2) a session on a deleted recipe →
  `cotture-in-corso/page.tsx:64-69` rejects → «Nessuna cottura attiva» and every valid session
  hidden; (3) detail, edit and cooking pages of the id show «Errore nel caricamento».
- Same rule fact in `getMealPlan` (`src/lib/firebase/meal-plans.ts:61-70`, no caller today). After
  specs 08 and 09 it is called by `loadPlanById` and `refreshPlan`, which already map the denial to
  "plan gone" through `isPlanGoneError`; nothing left to fix there.

### 1.2 G2-g2-offline-writes-reads-3 — failed list query read as «no ingredients», permanent with a deleted recipe (severity: high)

- `src/lib/hooks/useShoppingList.ts:194-195`: `hasPlan = isFetched && data !== null` is true on
  error. Spec 06 closes the error half (`planError`, `hasPlan = data != null`, contract
  `UseShoppingListReturn`). What stays here: with a deleted recipe in the plan the read fails on
  every retry, because the failure is the rule, not the network. A network
  error must stay an error; only the denial of a single-document get may become "missing".

### 1.3 G2-g2-error-boundaries-2 — a link to a deleted recipe shows a red error (severity: medium)

- `src/app/(dashboard)/ricette/[id]/page.tsx:56-58`:
  `<p className="text-red-500">Errore nel caricamento della ricetta.</p>`; the not-found branch at
  :60-62 is unreachable for a missing id. Same in `ricette/[id]/edit/page.tsx:32-38` and
  `ricette/[id]/cooking/page.tsx:397-403`. No way back to the list.
- Entry point: «Vai alla ricetta» in `MealSlotCell.tsx:250-261` and `MealSlotEditorSheet.tsx:319-327`.

### 1.4 G1-recipes-categories-11 — deleting a recipe leaves its cooking session, with no warning (severity: medium)

- `ricette/[id]/page.tsx`, `handleConfirmDelete`, lines 39-50: calls `deleteRecipe(recipeId)` and
  invalidates `recipesQueryKey` only. The `ConfirmDialog` at :79-87 says only «Le cotture già
  concluse resteranno nello storico statistiche.» (:83).
- Sessions are created with `addDoc` and a random id (`cooking-sessions.ts:97`); the query by
  `(recipeId, userId)` is `getCookingSession`, lines 54-76, which returns only `docs[0]` (:68).
- Case: start cooking «Torta airone», leave, delete the recipe: the session stays. Today it breaks
  «In cucina» (1.1, case 2); with 1.1 fixed it would show a title-less «Ricetta non trovata» card
  (`cotture-in-corso/page.tsx:147-161`).

### 1.5 G1-planner-9 — a slot with a deleted recipe looks normal (severity: medium)

- `src/components/meal-planner/MealSlotCell.tsx:210-263` (cookbook branch): `slot.recipeTitle` at
  :230-232, `BookOpen` badge at :221-224, link `/ricette/${slot.existingRecipeId}` at :250-261, no
  existence check.
- `WeeklyCalendarGrid.tsx:83-86` builds `recipesById` and uses it only for `computeWeekNutrition`
  (:88-91); the two `<MealSlotCell>` (desktop :316-325, mobile :370-378) receive only `slot`.
- `MealSlotEditorSheet.tsx:313-337`: base title (:317) and «Vai alla ricetta» (:319-327) unchecked;
  only variants check (`recipeMissing`, :416-417), and that check is wrong while recipes load
  (`recipes` is `[]` → every variant «non è più nel ricettario»).
- Meanwhile `resolveBaseRecipe` (`ingredient-aggregator.ts:32-46`) returns null and
  `buildContributions` (:84-147) drops the dish in silence; `readSlotNutrition`
  (`meal-plan-calories.ts:91-107`) makes the day «≥» with no visible reason.

### 1.6 G5-g5-plan-copy-carries-legacy-and-dangling-slots-4 — the copy carries orphan ids into a new week (severity: medium)

- `src/lib/utils/meal-plan-slots.ts`, `buildPlanCopy`, lines 133-163: `slots: plan.slots` at :156.
- `src/lib/hooks/useMealPlanner.ts`, `copyPlanToWeek`, lines 255-277: `createMealPlan(user.uid,
  buildPlanCopy(currentPlan, targetWeekStartDate))` at :273; `recipes` from `useRecipes`
  (`pianificatore/page.tsx:55`) is never consulted. `handleConfirmCopy` at
  `pianificatore/page.tsx:383-404`, toast at :396.
- Case: plan A, Tue dinner `{existingRecipeId:'r9', recipeTitle:'Lasagne'}`, r9 deleted. «Copia
  piano» → plan B carries r9: next week inherits the orphan.

### 1.7 G1-planner-10 — renamed recipe: calendar shows the old title, list the new one (severity: low)

- Title copied at placement: `meal-plan-slots.ts:63`, `meal-plan-shuffle.ts:69`,
  `MealSlotEditorSheet.tsx:206`. Never refreshed.
- Readers of the copy: `MealSlotCell.tsx:159-161` and :230-232, `MealSlotEditorSheet.tsx:317`,
  :442, :467, `planner-members.ts:104-106` (chip description). The list reads the live title
  (`ingredient-aggregator.ts:42`, :138).
- Case: plan «Pasta al forno», rename it «Lasagne bianche»: the cell says «Pasta al forno», the list
  «Per ricetta» groups under «Lasagne bianche».

### 1.8 G5-g5-adhoc-snapshot-vs-recipe-lifecycle-7 (deleted-recipe half) — an orphan ad-hoc group gives no signal (severity: low)

- `src/components/shopping-list/AdHocRecipeGroup.tsx:48-69`: header shows `group.recipeTitle`
  (:54-57), no link, no state. `deleteRecipe` never touches `users/{uid}.adHocShoppingRecipes`.
- Dedup matches only `recipeId` (`shopping-adhoc.ts:44`): a recipe deleted and re-imported (new id)
  and added again gives two groups with the same title and nothing tells which one is stale.
- The other halves (cooked group, remove completed groups) are not here (section 10).

---

## 2. Goal and acceptance criteria

Goal: a deleted recipe never breaks a page, is named where it is still referenced, and is never
cleaned up by an implicit write. Deleting a recipe with a cooking in progress warns and closes it.

- **AC1** — `getRecipe` returns `null` when the rules deny the get (deleted or foreign recipe) and
  rethrows every other error. Proof: `firestore.test.ts` › «returns null when the rules deny the
  read of a recipe», «rethrows an offline error instead of reporting the recipe as missing»; E2E `deleted-recipes.spec.ts` › «should say a deleted recipe is
  gone on its page» asserts `readStatusAs(user, 'recipes/<deleted>') === 403`.
- **AC2** — The shopping list of a plan with a deleted recipe shows every other ingredient and ONE
  line naming the dishes it leaves out; the plan document is not written. Proof: E2E › «should keep the
  list of a plan whose recipe was deleted and name the missing dish» (Firestore: slots unchanged);
  Jest `findDeletedPlanMeals` (5 tests).
- **AC3** — A planner cell (desktop and mobile) whose base recipe is deleted shows «Ricetta eliminata»
  and a «Cambia ricetta» action that opens the slot editor; no «Vai alla ricetta». A cell is marked
  only after a read of that recipe's own document came back empty: an id merely absent from the cached
  recipe list (a recipe saved a moment ago, or on another device) is read on its own first, and while
  recipes load, a read fails or the app is offline nothing is marked. Proof: `MealSlotCell.test.tsx`
  (4 new tests); `useRecipeLookup.test.tsx` (6 tests, among them «should read an id missing from a
  list older than the plan and find it live»); E2E › «should mark the planned meal of a deleted recipe
  and replace it» (Firestore: slot points to the new recipe, `servingsPlanned` unchanged).
- **AC4** — Cell, chips and editor show the live title of a renamed recipe; the stored title is only
  the fallback. Proof: `MealSlotCell.test.tsx` › «should show the live title of a renamed recipe»;
  `MealSlotEditorSheet.test.tsx` › «should show the live title of the base recipe».
- **AC5** — The editor's base section says the recipe is no longer in the cookbook and offers no
  link; a variant is never called missing while recipes load. Proof: `MealSlotEditorSheet.test.tsx`
  (3 tests).
- **AC6** — «Copia piano» reads every recipe the source plan references, one document each, right
  before writing; it drops meals whose base recipe came back missing and variants whose recipe came
  back missing (people unchanged), never an id that merely is absent from the cached list; the one
  toast names both what was not copied and the unsaved AI meals left empty (spec 08's notice); the
  source plan is untouched; a failed read aborts the copy with a toast and writes nothing. Proof: Jest
  `pruneDeletedRecipeSlots` (7 tests), `describePlanCopyResult` (5 tests), `useMealPlanner.test.tsx` (2 new
  tests); E2E › «should copy a plan
  without the meal whose recipe was deleted» (Firestore: target has 1 slot, source still 2).
- **AC7** — Deleting a recipe with an open session: the dialog warns, confirming deletes the recipe
  and ALL its sessions in one batch; without a session the dialog is unchanged; a recipe already
  deleted elsewhere is reported as such and the page goes back to the list. Proof: E2E › «should
  close the cooking session when its recipe is deleted» (Firestore: recipe and sessions gone);
  `firestore.test.ts` › «deleteRecipe deletes the recipe and every open session in one commit»,
  «deleteRecipe reports a recipe already deleted elsewhere», «deleteRecipe rethrows a denial when the
  recipe is still there».
- **AC8** — «In cucina» with a session on a recipe deleted before this release lists every other
  session and shows the orphan as «Ricetta eliminata» with «Chiudi la cottura». Proof: E2E › «should
  list the open cookings even when one recipe was deleted» (Firestore: orphan session deleted after
  the action).
- **AC9** — Detail, edit and cooking pages of a missing or foreign recipe show «Questa ricetta non
  c'è più» with «Torna alle ricette»; a foreign recipe looks exactly like a missing one. Proof: E2E ›
  «should say a deleted recipe is gone on its page», «should show a foreign recipe exactly like a
  missing one» (owner 200 / intruder 403 via `readStatusAs`).
- **AC10** — A «Voglio preparare questo» group whose recipe is deleted shows «Ricetta eliminata» and
  stays usable; a live group's title links to its recipe; adding another group while the list is open
  leaves the existing groups' link and marker in place (per-id cache). Proof: `AdHocRecipeGroup.test.tsx`
  (3 tests); `useRecipeLookup.test.tsx` › «should keep the answers already read when an id is added»; E2E › «should mark a "Voglio preparare questo" group whose recipe was deleted» (Firestore:
  both groups still stored).
- **AC11** — No page writes because a reference is orphan (lazy, never auto-cleaned). Proof: the
  Firestore assertions of AC2, AC3, AC10; guided phase A (byte-identical documents on the mirror).

---

## 3. Decisions

Owner (applied here):
- **D27 (2026-12-10)** — eliminare una ricetta con cottura in corso: «Avvisa e chiude la cottura».
- **D28 (2026-12-10)** — pasto che punta a una ricetta eliminata: «Ricetta eliminata» nella cella con
  azione; la lista salta il pasto e lo dice in una riga.
- Adopted by the planner of the series (2026-12-10, reversible): «copia del piano: pasto orfano
  scartato con avviso»; «membro rimosso dal profilo: nessun avviso sui piani (vale "mai pulizia
  automatica")» — the same principle governs orphan recipes on the source plan.
- Adopted by the planner of the series (2026-12-10, reversible): **in the plan copy, a meal whose
  base recipe was deleted is dropped whole, even when its variants are alive** (and even when they
  feed everybody, base for 0 people). The toast counts it as one meal. Reason: `MealSlot` has no shape
  for "no base, variants only" — both ids null is an empty slot (`types/index.ts:469`) — so keeping the
  variants would mean inventing a base or carrying the orphan id into the new week. Reversal: promote
  one live variant to base in `pruneDeletedRecipeSlots` (its members leave the variant list,
  `servingsPlanned` unchanged) and count it as a kept meal; test 6.1 #17 and the toast strings change.

Adopted here (reversible, with reason):
- **Client catch, rules untouched.** `getRecipe` maps `permission-denied` to `null`. Reasons: no rules
  deploy (an owner step); a foreign recipe and a missing one stay indistinguishable (the rule
  `resource == null || isOwner(...)` would answer 404 for missing and 403 for foreign: an existence
  probe, against the intent of `firestore.ts:67-69`). Only the single-document get maps the code; a
  query denial stays an error. Reversal: add `resource == null ||` to the recipes read rule and drop
  the catch; E2E AC1/AC9 then need 404 instead of 403.
- **One error primitive.** `firestoreErrorCode` and `isPermissionDeniedError` (new,
  `firestore-errors.ts`) are the shared classifiers; spec 08's `isPlanGoneError` is rewritten on them
  (`isPermissionDeniedError(err) || firestoreErrorCode(err) === 'not-found'`), same answers, its
  tests unchanged. Reason: three copies of the same code read would drift.
- **Delete in one batch with session ids re-read at confirm.** A delete on a missing document is
  denied by the same rule, so a session closed between opening the dialog and confirming would fail
  the batch; re-reading at confirm narrows that to milliseconds, and a failure leaves everything as it
  was (atomic) with the existing error toast. A denied commit is followed by one `getRecipe`: `null`
  means the recipe was already deleted elsewhere (`'already-gone'`), anything else rethrows.
- **"Deleted" only from a read of that id** (`live` / `deleted` / `unknown`). The cached recipe list
  (staleTime 2 min, `providers.tsx:25`) can be older than the plan: `saveNewRecipeToCookbook`
  invalidates the list (`useMealPlanner.ts:664`) and rewrites the slot right after (:667-680) while
  the refetch is in flight, and a second device can place a recipe the first device's list has not
  seen. So the list answers only "live"; every referenced id absent from it is read on its own
  (`getRecipe`, key `['recipe', id, uid]`, shared with the detail page), and only an empty answer makes
  it `deleted`. While the list loads, a read is pending or failed, or the app is offline (a paused
  query has no data), the id is `unknown` and renders as today. Accepted gap: a recipe deleted on
  another device while this device's list still holds it shows live until that list refetches (focus
  or 2 min); the copy is immune because it reads every id at confirm.
- **Plan copy reads every referenced recipe at confirm** (`getRecipesByIds` on
  `collectPlanRecipeIds(source)`, one `getDoc` per distinct id, about 5-15 per plan). Reason: the copy
  writes a new document, so a stale list must not decide; it also needs no gate on the recipe list
  (an empty cookbook or a paused list does not block it). A failed read aborts with
  «Non riesco a controllare le ricette del piano: controlla la connessione e riprova» and writes
  nothing.
- **Plan copy, variants.** A deleted base drops the whole slot (the planner's choice above). A
  deleted variant drops alone, `servingsPlanned` unchanged (its members return to the base); a
  member-less variant is dropped with its deleted recipe but not counted (the user never saw it).
  Inline AI slots are left to spec 08's `buildPlanCopy` filter; their count joins the same toast.
- **Live title for slots and variants; stored title for ad-hoc groups.** Ad-hoc groups are a snapshot
  (`types/index.ts:620-623`) and the department view's footnote reads the stored title
  (`shopping-departments.ts:93`): switching only the header would create the disagreement
  G1-planner-10 removes on the planner.
- **No relink of an orphan ad-hoc group to a re-created recipe.** A title match is a guess; the
  «Ricetta eliminata» tag plus the existing trash button resolve it in one tap.
- **Ad-hoc liveness uses the same per-id reads** (`useRecipeLookup(ids, NO_RECIPE_LIST)`, one
  `getDoc` per group under `['recipe', id, uid]`): no whole-cookbook read on the list page, and adding
  a group reads only the new id, so the other groups keep their link and marker. The deletion writes
  `null` into that key, so the marker appears without a read.

Reversed earlier: none for this area (D22 → D46 concerns the recipe form).

---

## 4. The solution

No schema change, no migration, no new field. Every existing orphan (slot, variant, ad-hoc group,
session) is read lazily and rendered; nothing rewrites it. `null`, never `undefined`, in the one
place that builds slots (`pruneDeletedRecipeSlots`).

### 4.1 Pure module — `src/lib/utils/recipe-refs.ts` (new)

```ts
import type { MealType, Recipe } from '@/types';
import { MEAL_LABELS } from '@/lib/constants/meal-types';

/**
 * References to cookbook recipes held outside the recipe itself: plan slots, plan
 * variants, "Voglio preparare questo" groups.
 *
 * WHY A RESOLVER AND NOT THE STORED TITLE:
 * A slot, a variant and an ad-hoc group copy the recipe title when the recipe is
 * placed. Deleting the recipe does not cascade to them (deleteRecipe), and renaming
 * it does not update them. The screen therefore reads the LIVE recipe by id and
 * falls back to the stored title only when there is nothing live to read.
 *
 * THREE ANSWERS, NEVER TWO — AND "DELETED" ONLY FROM A READ OF THAT ID:
 * The cached recipe list can be older than the plan (a recipe saved a moment ago, or
 * on another device, is not in it yet). An id absent from the list is therefore NOT
 * deleted: it is `unknown` until a read of that single document answers. The lookup
 * holds the live recipe, `null` for an id whose own read came back empty, and no key
 * at all for an id nobody has answered for yet.
 */

/** The fields of a live recipe a reference needs. */
export type RecipeRefSource = Pick<Recipe, 'id' | 'title'>;

/**
 * Answers about recipe ids: a recipe = live; null = its own read came back empty
 * (deleted); id absent = not answered yet (unknown).
 */
export type RecipeLookup = ReadonlyMap<string, RecipeRefSource | null>;

/** Pass as `listed` when no recipe list is at hand: every id is then read on its own. */
export const NO_RECIPE_LIST: readonly RecipeRefSource[] = [];

export type RecipeRef =
  | { kind: 'none' }
  | { kind: 'live'; recipeId: string; title: string }
  | { kind: 'deleted'; recipeId: string; title: string | null }
  | { kind: 'unknown'; recipeId: string; title: string | null };

/**
 * @param recipeId     The id stored in the slot, variant or group; null/undefined = no cookbook recipe.
 * @param storedTitle  The title copied when the recipe was placed.
 * @param lookup       Answers by id, or null while nothing can be answered (list loading).
 */
export function resolveRecipeRef(
  recipeId: string | null | undefined,
  storedTitle: string | null | undefined,
  lookup: RecipeLookup | null
): RecipeRef {
  if (!recipeId) return { kind: 'none' };
  const fallback = storedTitle ?? null;
  if (lookup === null || !lookup.has(recipeId)) return { kind: 'unknown', recipeId, title: fallback };
  const recipe = lookup.get(recipeId);
  if (!recipe) return { kind: 'deleted', recipeId, title: fallback };
  return { kind: 'live', recipeId, title: recipe.title };
}

/** The referenced ids the list does not contain, unique and sorted: each one needs its own read. */
export function missingRecipeIds(
  recipeIds: readonly string[],
  listed: readonly RecipeRefSource[]
): string[] {
  const inList = new Set(listed.map(recipe => recipe.id));
  return [...new Set(recipeIds.filter(id => !!id && !inList.has(id)))].sort();
}

/**
 * Merges the recipe list with the answers of single-document reads. A null answer wins
 * over the list (ids are never reused, so a document read as gone stays gone, while the
 * list may still be the copy cached before the deletion).
 */
export function buildRecipeLookup(
  listed: readonly RecipeRefSource[],
  certified: ReadonlyMap<string, RecipeRefSource | null>
): RecipeLookup {
  const lookup = new Map<string, RecipeRefSource | null>();
  for (const recipe of listed) lookup.set(recipe.id, recipe);
  certified.forEach((answer, id) => {
    if (answer === null || !lookup.has(id)) lookup.set(id, answer);
  });
  return lookup;
}

/** The label shown in place of a recipe that is no longer in the cookbook. */
export const DELETED_RECIPE_LABEL = 'Ricetta eliminata';

/** One dish of the plan that the shopping list leaves out because its recipe was deleted. */
export interface DeletedPlanMeal {
  dayIndex: number;
  mealType: MealType;
  /** 'base' for the slot's base meal, otherwise the variant id. */
  part: 'base' | string;
  /** Title stored in the slot or variant; null when none was stored. */
  title: string | null;
}

const DAY_SHORT = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'];

/**
 * The one line the shopping list shows above its rows when some planned dishes were
 * left out. null when nothing was left out.
 */
export function describeDeletedPlanMeals(meals: DeletedPlanMeal[]): string | null {
  if (meals.length === 0) return null;
  const listed = meals
    .map(meal => {
      const when = `${DAY_SHORT[meal.dayIndex] ?? '?'}, ${MEAL_LABELS[meal.mealType].toLowerCase()}`;
      return `${meal.title ?? 'senza titolo'} (${when})`;
    })
    .join(' · ');
  const head =
    meals.length === 1
      ? 'Manca 1 piatto del piano: la sua ricetta è stata eliminata.'
      : `Mancano ${meals.length} piatti del piano: la loro ricetta è stata eliminata.`;
  return `${head} ${listed}`;
}

/** What a plan copy left behind, for the toast that closes «Copia piano». */
export interface PlanCopyResult {
  /** Slots not copied because their base recipe was deleted. */
  droppedMeals: number;
  /** Visible variants (at least one member) not copied because their recipe was deleted. */
  droppedVariants: number;
  /** Slots with an unsaved AI recipe, copied as empty cells. */
  unsavedAiMeals: number;
}

/** The toast after a copy: the plain success message, plus what was not copied and why. */
export function describePlanCopyResult(result: PlanCopyResult): string {
  const notices: string[] = [];
  if (result.unsavedAiMeals > 0) {
    notices.push(
      `${result.unsavedAiMeals === 1
        ? '1 pasto con una ricetta AI non salvata è rimasto vuoto'
        : `${result.unsavedAiMeals} pasti con ricette AI non salvate sono rimasti vuoti`} nella copia: salvale qui nel ricettario e poi assegnale.`
    );
  }
  const parts: string[] = [];
  if (result.droppedMeals > 0) {
    parts.push(result.droppedMeals === 1 ? '1 pasto' : `${result.droppedMeals} pasti`);
  }
  if (result.droppedVariants > 0) {
    parts.push(result.droppedVariants === 1 ? '1 variante' : `${result.droppedVariants} varianti`);
  }
  if (parts.length > 0) {
    const total = result.droppedMeals + result.droppedVariants;
    notices.push(`Non ${total === 1 ? 'copiato' : 'copiati'}: ${parts.join(' e ')} con una ricetta eliminata.`);
  }
  if (notices.length === 0) return 'Piano copiato nella settimana selezionata';
  return `Piano copiato. ${notices.join(' ')}`;
}
```

### 4.2 Pure module — `src/lib/utils/firestore-errors.ts` (new)

```ts
/**
 * Classifies errors thrown by the Firestore client SDK.
 *
 * WHY permission-denied MEANS "NOT THERE" FOR A SINGLE-DOCUMENT GET:
 * Every owner rule reads `resource.data.userId`. On a document that does not exist
 * `resource` is null, so the rule errors and the read is DENIED: a get never answers
 * "missing", it throws. A deleted recipe and another user's recipe are therefore the
 * same error, and the caller that promised `null` for both must translate it.
 * Only a single-document get may do this: on a query a denial is a real fault.
 */

/** The SDK's error code (`'permission-denied'`, `'unavailable'`…), or null for anything else. */
export function firestoreErrorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : null;
}

export function isPermissionDeniedError(error: unknown): boolean {
  return firestoreErrorCode(error) === 'permission-denied';
}
```

`src/lib/utils/planner-errors.ts` (spec 08's file): `isPlanGoneError` keeps its signature and answers;
its body becomes

```ts
export function isPlanGoneError(err: unknown): boolean {
  if (err instanceof PlannerError) return err.kind === 'gone';
  return isPermissionDeniedError(err) || firestoreErrorCode(err) === 'not-found';
}
```

with `import { firestoreErrorCode, isPermissionDeniedError } from '@/lib/utils/firestore-errors';`.
Spec 08's and 09's tests on it run unchanged.

### 4.3 Pure addition — `src/lib/utils/ingredient-aggregator.ts`

New import `import { SELECTABLE_MEAL_TYPES } from '@/lib/constants/meal-types';` and
`import type { DeletedPlanMeal } from '@/lib/utils/recipe-refs';`. New function placed after
`buildContributions` (:147). `resolveBaseRecipe`'s doc (:27-31) gains «The dishes skipped this way
are listed by findDeletedPlanMeals()».

```ts
/**
 * The dishes buildContributions() leaves out because their cookbook recipe is gone
 * (id not in recipesById), so the list can say so in one line instead of dropping
 * them in silence.
 *
 * Mirrors buildContributions() exactly — same variant filter, same base-people rule —
 * so a dish is listed here if and only if it was skipped there for being deleted. A
 * base meal whose people are all covered by variants (basePersons 0) is not listed:
 * it would not be on the list even with its recipe alive.
 *
 * Order: day, then the canonical meal order (legacy meal types last).
 */
export function findDeletedPlanMeals(
  plan: MealPlan,
  recipesById: Map<string, Recipe>
): DeletedPlanMeal[] {
  const meals: DeletedPlanMeal[] = [];

  for (const slot of plan.slots) {
    const variants = (slot.variants ?? []).filter(
      variant => variant.existingRecipeId && variant.memberIds.length > 0
    );
    const variantPersons = variants.reduce((sum, variant) => sum + variant.memberIds.length, 0);
    const basePersons =
      slot.servingsPlanned == null ? null : Math.max(0, slot.servingsPlanned - variantPersons);

    if (slot.existingRecipeId && !recipesById.has(slot.existingRecipeId) && basePersons !== 0) {
      meals.push({ dayIndex: slot.dayIndex, mealType: slot.mealType, part: 'base', title: slot.recipeTitle });
    }
    for (const variant of variants) {
      if (!recipesById.has(variant.existingRecipeId!)) {
        meals.push({ dayIndex: slot.dayIndex, mealType: slot.mealType, part: variant.id, title: variant.recipeTitle });
      }
    }
  }

  const mealRank = (mealType: DeletedPlanMeal['mealType']) => {
    const index = SELECTABLE_MEAL_TYPES.indexOf(mealType);
    return index === -1 ? SELECTABLE_MEAL_TYPES.length : index;
  };
  return meals.sort((a, b) => a.dayIndex - b.dayIndex || mealRank(a.mealType) - mealRank(b.mealType));
}
```

Spec 22 will change `buildContributions` (`personsForPart`, `targetKey`). This function must then
use `personsForPart` for its base-people rule too; the cross-check test (6.1) turns red if the two
diverge.

### 4.4 Pure addition — `src/lib/utils/meal-plan-slots.ts`

Placed after `buildPlanCopy` (:163). `buildPlanCopy` itself is unchanged; its doc (:133-140) gains
«Deleted recipes are pruned BEFORE this, by pruneDeletedRecipeSlots in copyPlanToWeek».

```ts
/**
 * What a plan copy keeps of the source slots when some recipes were deleted from the
 * cookbook in the meantime.
 *
 * - A slot whose base recipe is gone is dropped whole, its variants included, even when
 *   the variants feed everybody: a slot with no base is an empty slot (MealSlot), so
 *   there is no shape that keeps the variants alone. The target cell stays empty and
 *   the toast counts it.
 * - A variant whose recipe is gone is dropped alone; `servingsPlanned` does NOT change,
 *   so its members go back to the base meal (people stay planned, like everywhere else).
 *   No variant left → `variants: null`, never [].
 * - A variant with no members is invisible (buildVariantChips and buildContributions
 *   skip it): dropped with its deleted recipe, never counted.
 * - Ids not in deletedRecipeIds are kept, whatever they are: only an id whose own read
 *   came back empty is judged deleted.
 *
 * Only the COPY prunes: the source plan is never rewritten (never auto-cleaned — an
 * implicit write would change that week's shopping list).
 *
 * @param deletedRecipeIds Ids whose single-document read came back empty right before the copy.
 */
export function pruneDeletedRecipeSlots(
  slots: MealSlot[],
  deletedRecipeIds: ReadonlySet<string>
): { slots: MealSlot[]; droppedMeals: number; droppedVariants: number } {
  const isDeleted = (id: string | null) => id !== null && deletedRecipeIds.has(id);
  let droppedMeals = 0;
  let droppedVariants = 0;
  const kept: MealSlot[] = [];

  for (const slot of slots) {
    if (isDeleted(slot.existingRecipeId)) {
      droppedMeals += 1;
      continue;
    }
    if (!slot.variants || slot.variants.length === 0) {
      kept.push(slot);
      continue;
    }
    const variants = slot.variants.filter(variant => !isDeleted(variant.existingRecipeId));
    droppedVariants += slot.variants.filter(
      variant => isDeleted(variant.existingRecipeId) && variant.memberIds.length > 0
    ).length;
    kept.push(
      variants.length === slot.variants.length
        ? slot
        : { ...slot, variants: variants.length > 0 ? variants : null }
    );
  }

  return { slots: kept, droppedMeals, droppedVariants };
}
```

### 4.5 Prototype run

Planning session of 2026-12-10 (the runner is not in the repo; every module it ran is in this
section in full). The runner transpiled the pure modules above (the resolver module, the error
classifiers, `findDeletedPlanMeals`, `pruneDeletedRecipeSlots`, the rewritten `isPlanGoneError`) with
the repo's `typescript`, together with the REAL `meal-types.ts`, `ingredient-scaler.ts` and
`ingredient-aggregator.ts`: **33 checks passed** — the resolver's four kinds on a
merged lookup (live from the list; an id absent from the list but read live; an id read empty =
deleted; an id not read = unknown; a null read beats a stale list entry; an empty list with nothing
read = unknown), `missingRecipeIds` (unique, sorted, empty ids ignored), `firestoreErrorCode` /
`isPermissionDeniedError` vs `unavailable` vs non-objects, `isPlanGoneError` on the shared primitive
(same answers as spec 08's body), `findDeletedPlanMeals` order and content on a 7-slot fixture
(deleted base legacy, deleted variant, base with basePersons 0, corrupt variant, legacy meal type,
inline AI slot), the cross-check that the real `buildContributions` contributes exactly the listed
parts when every recipe is alive and none when they are deleted, the copy pruning (whole slot,
variant alone with people unchanged, member-less variant dropped and not counted, ids not certified
kept, `null` never `[]`, no mutation), and the strings of the list line and of the copy toast (AI
alone with spec 08's wording, deleted alone, both together). `tsc --strict` on the pure files
and on the hook of 4.6b against the repo's `src`, `@tanstack/react-query` 5.99.0 and
`@types/react`: both exit 0. `npx jest
src/components/meal-planner/MealSlotCell.test.tsx`: 4/4 green today (they stay green: the new prop is
optional).

### 4.6 Firebase layer

`src/lib/firebase/firestore.ts` — imports: `writeBatch` in, `deleteDoc` out (its only use is today's
`deleteRecipe`, `firestore.ts:172`); new import of `isPermissionDeniedError`.

```ts
/**
 * Fetch a single recipe, validating ownership.
 *
 * @returns the recipe, or null when it does not exist or belongs to someone else.
 *
 * The rules answer both cases with permission-denied (they read resource.data.userId,
 * null on a missing document), so the denial is translated here: one "not there" for
 * both, never a hint that a foreign id exists. Any other error (offline, timeout)
 * propagates: it is not an answer about the recipe.
 */
export async function getRecipe(recipeId: string, userId: string): Promise<Recipe | null> {
  let recipeSnap;
  try {
    recipeSnap = await getDoc(doc(db, 'recipes', recipeId));
  } catch (error) {
    if (isPermissionDeniedError(error)) return null;
    throw error;
  }
  if (!recipeSnap.exists() || recipeSnap.data().userId !== userId) return null;
  return { id: recipeSnap.id, ...recipeSnap.data() } as Recipe;
}
```

- `getRecipesByIds`: body unchanged; doc (:134-142) becomes «Skips ids that do not exist or belong
  to another user (getRecipe returns null for them). Rejects on any other error: a network failure is
  not a deleted recipe.»
- `deleteRecipe` — final signature
  `deleteRecipe(recipeId: string, userId: string, sessionIds: string[]): Promise<'deleted' | 'already-gone'>`:

```ts
/**
 * Delete a recipe and close the cooking sessions still open on it, in one atomic batch.
 *
 * cooking_history is preserved (append-only analytics). Plan slots, plan variants and
 * "Voglio preparare questo" groups that point to the recipe are NOT touched: they render
 * «Ricetta eliminata» (resolveRecipeRef) and the shopping list names the dishes it
 * leaves out (findDeletedPlanMeals). No implicit write changes a shopping list.
 *
 * A delete on a missing document is DENIED by the rules, so a denied commit is checked
 * with one read: recipe gone → 'already-gone' (deleted on another device); recipe still
 * there → the denial is rethrown (e.g. a session closed between the read and the commit).
 *
 * @param sessionIds - From getCookingSessionIdsForRecipe, read right before this call.
 */
export async function deleteRecipe(
  recipeId: string,
  userId: string,
  sessionIds: string[]
): Promise<'deleted' | 'already-gone'> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'recipes', recipeId));
  for (const sessionId of sessionIds) batch.delete(doc(db, 'cooking_sessions', sessionId));
  try {
    await batch.commit();
    return 'deleted';
  } catch (error) {
    if (isPermissionDeniedError(error) && (await getRecipe(recipeId, userId)) === null) {
      return 'already-gone';
    }
    throw error;
  }
}
```

`src/lib/firebase/cooking-sessions.ts` — new function after `getCookingSession` (:76); same
equality-only query, no new index (`getCookingSession` runs it today):

```ts
/**
 * Ids of every session open on a recipe. Normally one; the query does not assume it,
 * so deleting the recipe closes all of them.
 */
export async function getCookingSessionIdsForRecipe(recipeId: string, userId: string): Promise<string[]> {
  const q = query(
    collection(db, 'cooking_sessions'),
    where('recipeId', '==', recipeId),
    where('userId', '==', userId)
  );
  const snapshot = await getDocs(q);
  return snapshot.docs.map(sessionDoc => sessionDoc.id);
}
```

### 4.6b Hook — `src/lib/hooks/useRecipeLookup.ts` (new)

Used by the planner (cells, editor) and by the shopping list (ad-hoc groups). Final signature
`useRecipeLookup(recipeIds: readonly string[], listed: readonly RecipeRefSource[] | null): RecipeLookup | null`.

```ts
'use client';

import { useCallback, useMemo } from 'react';
import { useQueries, type UseQueryResult } from '@tanstack/react-query';
import { Recipe } from '@/types';
import { getRecipe } from '@/lib/firebase/firestore';
import { useAuth } from '@/lib/hooks/useAuth';
import {
  buildRecipeLookup,
  missingRecipeIds,
  type RecipeLookup,
  type RecipeRefSource,
} from '@/lib/utils/recipe-refs';

/**
 * Answers "is this recipe still in the cookbook?" for the ids a screen shows.
 *
 * Ids found in `listed` (the cached recipe list) are live. Every other id gets its own
 * single-document read under the detail page's key ['recipe', id, uid] (shared cache,
 * and the deletion writes null there): a recipe saved a moment ago or on another
 * device, absent from a list older than the plan, comes back live; a deleted one comes
 * back null. Until its read answers an id stays unknown — never deleted.
 *
 * @param recipeIds Ids referenced on screen (any order, duplicates allowed).
 * @param listed    The recipe list, NO_RECIPE_LIST to read every id on its own, or null
 *                  while the list is still loading (no read is made, the lookup is null).
 */
export function useRecipeLookup(
  recipeIds: readonly string[],
  listed: readonly RecipeRefSource[] | null
): RecipeLookup | null {
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const missingKey = listed ? missingRecipeIds(recipeIds, listed).join('\u0000') : '';
  const missing = useMemo(() => (missingKey ? missingKey.split('\u0000') : []), [missingKey]);

  const combine = useCallback(
    (results: UseQueryResult<Recipe | null>[]) => {
      const certified = new Map<string, RecipeRefSource | null>();
      results.forEach((result, index) => {
        if (result.isSuccess) certified.set(missing[index], result.data ?? null);
      });
      return certified;
    },
    [missing]
  );

  const certified = useQueries({
    queries: missing.map(id => ({
      queryKey: ['recipe', id, uid],
      queryFn: () => getRecipe(id, uid),
      enabled: !!user,
    })),
    combine,
  });

  return useMemo(() => (listed ? buildRecipeLookup(listed, certified) : null), [listed, certified]);
}
```

`combine` is re-run by React Query only when a result or the `combine` reference changes, so the
lookup keeps its identity across renders while nothing new is answered. `getRecipe` resolves `null`
for a denied read (4.6), so a deleted id comes back as a successful `null`; an offline or failed read
has no `isSuccess` and stays out of the map (unknown). A query paused by the browser's `offline`
event has no data either (unknown).

### 4.7 Recipe pages

New component `src/components/recipe/recipe-not-found.tsx`, `export function RecipeNotFound(): JSX.Element`:
`EditorialEmptyState` (`components/ui/editorial-empty-state.tsx`) with icon `BookX` (lucide 0.545 has
it), eyebrow «Ricettario», title «Questa ricetta non c'è più», description «È stata eliminata, oppure
il link non porta a una tua ricetta.», action `<Button asChild><Link href="/ricette">Torna alle
ricette</Link></Button>`.

- `ricette/[id]/page.tsx`: :60-62 → `if (!recipe) return <RecipeNotFound />;`. New state
  `activeSessionCount: number` and `isCheckingSessions: boolean`. «Elimina» (:70) calls
  `handleOpenDelete` and is `disabled={isCheckingSessions}`:
  ```ts
  const handleOpenDelete = async () => {
    if (!user) return;
    setIsCheckingSessions(true);
    try {
      setActiveSessionCount((await getCookingSessionIdsForRecipe(recipeId, user.uid)).length);
      setDeleteDialogOpen(true);
    } catch {
      toast.error('Non riesco a controllare le cotture in corso. Controlla la connessione e riprova.');
    } finally {
      setIsCheckingSessions(false);
    }
  };
  const handleConfirmDelete = async () => {
    if (!user) return;
    setIsDeleting(true);
    try {
      // Re-read now: a session closed meanwhile would fail the batch, one opened meanwhile must close too.
      const outcome = await deleteRecipe(
        recipeId,
        user.uid,
        await getCookingSessionIdsForRecipe(recipeId, user.uid)
      );
      if (outcome === 'already-gone') toast('La ricetta era già stata eliminata.', { icon: 'ℹ️' });
      queryClient.invalidateQueries({ queryKey: recipesQueryKey(user.uid) });
      queryClient.invalidateQueries({ queryKey: ['shoppingList', user.uid] }); // kept from spec 07
      queryClient.invalidateQueries({ queryKey: ['cookingSessions', user.uid] });
      router.push('/ricette');
      // The cached document must not come back on Back, and every lookup reading this key
      // (planner cells, ad-hoc groups) sees the recipe as deleted without a read.
      queryClient.setQueryData(['recipe', recipeId, user.uid], null);
    } catch {
      toast.error('Errore nell\'eliminazione della ricetta.');
      setIsDeleting(false);
    }
  };
  ```
  Writing `null` (rather than marking the key stale) matters: a stale query still shows its cached
  data until the refetch answers, so a Back would show the deleted recipe with «Elimina» and
  «Modalità Cottura» active; with `null` the three pages render `RecipeNotFound` at once. While the
  navigation completes, the detail page may render `RecipeNotFound` for an instant: truthful.
  `ConfirmDialog` (:79-87): with `activeSessionCount > 0` description «Hai una cottura in corso di
  questa ricetta: eliminandola chiudi anche la cottura e perdi l'avanzamento. Le cotture già concluse
  restano nello storico statistiche.» and `confirmLabel` «Elimina e chiudi la cottura»; otherwise
  today's text and «Elimina ricetta».
- `ricette/[id]/edit/page.tsx:36-38` and `ricette/[id]/cooking/page.tsx:401-403`: `<RecipeNotFound />`.
  The error branches (:32-34, :397-399) stay as they are (section 10, spec 27).

### 4.8 «In cucina» — `src/app/(dashboard)/cotture-in-corso/page.tsx`

The `queryFn` (:54-70) stays: `getRecipe` now resolves `null` for a deleted recipe, so `Promise.all`
rejects only on a real error. The orphan card (:147-161) becomes: `<p className="font-medium
text-foreground">Ricetta eliminata</p>`, `<p className="mt-1 text-sm text-muted-foreground">La ricetta
di questa cottura non è più nel ricettario.</p>`, button (same `variant="destructive"`, same
`setPendingDeleteId`) labelled «Chiudi la cottura». The doc comment (:16-28) gains «A deleted recipe
resolves to undefined and renders the orphan card».

### 4.9 Planner

- `MealSlotCell.tsx` — new optional prop `recipeLookup?: RecipeLookup | null` (default `null` =
  unknown, today's rendering). After the empty-slot check: `baseRef =
  resolveRecipeRef(slot.existingRecipeId, slot.recipeTitle, recipeLookup)`; `chipVariants =
  (slot.variants ?? []).map(...)` with `recipeTitle` = live title, or
  `` `${ref.title ?? 'ricetta'} (ricetta eliminata)` `` when deleted, or the stored one when unknown.
  `VariantChips` takes `{ variants, members }` instead of `{ slot, members }` (both branches pass
  `chipVariants`). Cookbook branch (:210-263): title and `title=` attribute = `baseRef.kind === 'live'
  ? baseRef.title : slot.recipeTitle`. When `baseRef.kind === 'deleted'`: container `border-dashed
  bg-muted/30` instead of `bg-card`; badge `TriangleAlert` with sr-only «Ricetta eliminata» instead of
  `BookOpen`; title `text-muted-foreground`; footer instead of the link: `<span className="text-xs
  lg:text-[11px] text-muted-foreground">Ricetta eliminata</span>` and `<button type="button"
  onClick={e => { e.stopPropagation(); onClick(); }} className="inline-flex min-h-[32px] items-center
  text-sm lg:text-xs font-medium text-primary hover:underline">Cambia ricetta</button>`. ↺ stays
  (re-roll works on a deleted base: `useMealPlanner.ts:438-441` falls back to `null`).
  `isNewRecipeSlot` (:73-76) unchanged.
- `WeeklyCalendarGrid.tsx` — new prop `recipeLookup: RecipeLookup | null`; both cells (:316-325,
  :370-378) get `recipeLookup={recipeLookup}`. Its own `recipesById` (:83-86) and nutrition (:88-91)
  unchanged.
- `MealSlotEditorSheet.tsx` — new prop `recipeLookup: RecipeLookup | null`. `baseRef` as in the
  cell. Base block (:313-337): title as in the cell; when deleted, instead of the link a `<p
  className="mt-0.5 text-xs text-muted-foreground">Questa ricetta non è più nel ricettario: scegline
  un'altra.</p>`; link only for `live`/`unknown`; «Cambia ricetta» unchanged. Variants (:416-417):
  `variantRef = resolveRecipeRef(variant.existingRecipeId, variant.recipeTitle, recipeLookup)`,
  `recipeMissing = !variant.existingRecipeId || variantRef.kind === 'deleted'`; title at :442 and
  aria-label at :467 use the live title when live. The `recipes` prop stays for the picker.
- `pianificatore/page.tsx` — `const planRecipeIds = useMemo(() => (currentPlan ?
  collectPlanRecipeIds(currentPlan) : []), [currentPlan]);` and `const recipeLookup =
  useRecipeLookup(planRecipeIds, recipesAvailability === 'loading' ? null : recipes);`
  (`recipesAvailability` is spec 08's page-local value: `'empty'` and `'error'` pass the empty list, so
  every id is read on its own and an empty or failed list never marks anything). Grid (:567-586) and
  editor (:617-632) get `recipeLookup`. `handleConfirmCopy` (:383-404, spec 08's version):
  `const result = await copyPlanToWeek(targetWeek);`; spec 08's `leftBehind` line is removed and its
  toast replaced by `toast.success(describePlanCopyResult(result), { duration: result.droppedMeals +
  result.droppedVariants + result.unsavedAiMeals > 0 ? 6000 : undefined })`. The «Copia piano»
  button (:672-677) gets no recipe gate: the copy reads its own recipes.
- `useMealPlanner.ts` — interface (:77) becomes
  `copyPlanToWeek: (targetWeekStartDate: string) => Promise<{ planId: string } & PlanCopyResult>;`.
  Body, on spec 09's version (after `await queue.whenIdle()`, `const source = queue.confirmed()`, the
  guard and the week-taken check):
  ```ts
  // Read every referenced recipe now: the cached list may be older than the plan, and an id
  // is judged deleted only by its own read.
  const referencedIds = [...new Set(collectPlanRecipeIds(source))];
  let live: Map<string, Recipe>;
  try {
    live = await getRecipesByIds(referencedIds, user.uid);
  } catch {
    throw new PlannerError('guard', 'Non riesco a controllare le ricette del piano: controlla la connessione e riprova');
  }
  const pruned = pruneDeletedRecipeSlots(
    source.slots,
    new Set(referencedIds.filter(id => !live.has(id)))
  );
  const planId = await createMealPlan(user.uid, buildPlanCopy({ ...source, slots: pruned.slots }, targetWeekStartDate));
  invalidateShoppingList();
  return {
    planId,
    droppedMeals: pruned.droppedMeals,
    droppedVariants: pruned.droppedVariants,
    unsavedAiMeals: countUnsavedRecipeSlots(source),
  };
  ```
  Imports gain `getRecipesByIds` (`@/lib/firebase/firestore`), `collectPlanRecipeIds`
  (`@/lib/utils/ingredient-aggregator`), `pruneDeletedRecipeSlots` and `countUnsavedRecipeSlots`
  (`@/lib/utils/meal-plan-slots`), `type PlanCopyResult` (`@/lib/utils/recipe-refs`). Inline AI slots
  have no `existingRecipeId`, so the pruning leaves them to `buildPlanCopy`'s filter and
  `countUnsavedRecipeSlots(source)` counts the same slots spec 08 counted on the page. Doc (:255-262)
  gains the reading and pruning sentence. The page's `catch` shows the `PlannerError` message through
  spec 08's `plannerErrorMessage`.

### 4.10 Shopping list

- `useShoppingList.ts` — the plan `queryFn` adds `deletedMeals: findDeletedPlanMeals(plan,
  recipesById)` next to `items` (`ShoppingListQueryData`, spec 06, gains `deletedMeals:
  DeletedPlanMeal[]`). `UseShoppingListReturn` gains `deletedPlanMeals: DeletedPlanMeal[]` (= `data?.
  deletedMeals ?? []`, stable empty constant). 06's optimistic `setQueryData` spreads `old`, so the
  field survives every shopping op. Here `recipesById` comes from `getRecipesByIds` on
  `collectPlanRecipeIds(plan)` (`useShoppingList.ts:179`), one `getDoc` per id, so an id absent from
  it was read and came back empty: a certified deletion, never a stale-list absence.
- New component `src/components/shopping-list/DeletedMealsNote.tsx`,
  `export function DeletedMealsNote({ meals }: { meals: DeletedPlanMeal[] }): JSX.Element | null`:
  returns null when `describeDeletedPlanMeals(meals)` is null; otherwise `<p role="status"
  className="flex items-start gap-2 rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">`
  with `TriangleAlert` (aria-hidden), the line, and `<Link href="/pianificatore" className="font-medium
  text-foreground underline underline-offset-2">Apri il pianificatore</Link>`.
- `ShoppingListContent.tsx` — new props `deletedPlanMeals: DeletedPlanMeal[]` and
  `adHocRecipeLookup: RecipeLookup | null`. `<DeletedMealsNote>` renders above the empty state in the
  `isEmpty` branch (:108-141, a plan whose only dish was deleted is empty) and right after
  `ShoppingViewToggle` in the content branch (:227), both views. Each `<AdHocRecipeGroup>` (:288-296)
  gets `recipeRef={resolveRecipeRef(group.recipeId, group.recipeTitle, adHocRecipeLookup)}`.
- `AdHocRecipeGroup.tsx` — new prop `recipeRef?: RecipeRef` (default `{ kind: 'none' }`). Header
  (:54-57): `live` → the stored title inside `<Link href={`/ricette/${recipeRef.recipeId}`}
  className="inline-flex min-h-[32px] items-center hover:underline underline-offset-2">`; `deleted` →
  stored title plus `<span className="shrink-0 text-xs font-normal text-muted-foreground">Ricetta
  eliminata</span>` before the counter; otherwise as today. Items, counter, trash, dialog unchanged.
- `lista-spesa/page.tsx` — destructures `deletedPlanMeals`; `const adHocRecipeIds = useMemo(() =>
  adHocRecipes.map(group => group.recipeId).filter((id): id is string => !!id), [adHocRecipes]);`,
  `const adHocRecipeLookup = useRecipeLookup(adHocRecipeIds, NO_RECIPE_LIST);`; passes both to
  `ShoppingListContent` (:177-200). Each group id is read under `['recipe', id, uid]`: a group added
  while the list is open reads only its own id, the others keep their answers (no flicker).

### 4.11 Indirect readers (re-measured, not changed unless said)

- `meal-plan-calories.ts:91-107`, `:109-118`: a deleted recipe stays «no estimate», the day «≥»;
  the cell now shows why. No change.
- `planner-members.ts:87-115` `buildVariantChips`: signature unchanged; it receives already
  resolved titles from the cell.
- `shopping-departments.ts:93` and `ShoppingSection.tsx:25`: ad-hoc footnote reads the stored title;
  plan sources read the live title (`ingredient-aggregator.ts:113`, :138). Unchanged, consistent.
- `useMealPlanner.ts:426-448` `reshuffleSlot`: with a deleted base `currentRecipe` is `null`; the
  re-roll still works. No change.
- `statistiche/page.tsx:60`, :93, :115: `cooking_history.recipeTitle` is a historical snapshot. No change.
- `e2e/shopping-companions.spec.ts` (spec 07), «should drop a deleted recipe's ingredients from the
  list right away»: its assertion is «no row "pangolino"». After this spec the list LOADS and the new
  line names «Crostata pangolino (…)», and Playwright's `getByText` matches substrings, so a text
  assertion would see the line. This spec rewrites the assertion as `getByRole('checkbox', { name:
  /pangolino/ })` `toHaveCount(0)` (the row is `role="checkbox"`, `ShoppingItemRow.tsx:61-62`; same
  form as `pantry-cooking.spec.ts:65`) and adds `getByText(/Manca 1 piatto del piano/)` visible. Its
  confirm label stays «Elimina ricetta» (no session in that test).
- `e2e/plan-shopping.spec.ts`, `e2e/pantry-cooking.spec.ts`: no deleted recipe, no change.
- `getMealPlan` (`meal-plans.ts:61-70`): after specs 08/09 called by `loadPlanById` and
  `refreshPlan`, which already map permission-denied through `isPlanGoneError` (now built on
  `isPermissionDeniedError`, 4.2). No change.
- The detail, edit and cooking pages share `['recipe', id, uid]` with `useRecipeLookup`: same
  `queryFn` (`getRecipe`), so the cache is interchangeable. The `invalidateQueries` on that key in
  `recipe-form.tsx:521`, `useEstimateNutrition.ts:71`, `useReorganizeRecipe.ts:86` now also refresh a
  planner title. No change.

---

## 5. Constraints and traps

- **Rules deny a get AND a delete on a missing document** (`firestore.rules:24`, :52, all owner
  rules). Here this means: only `getRecipe` translates the denial; the delete batch re-reads session
  ids at confirm; a query denial is never translated (it means a missing `userId` filter, a bug).
- **Never persist `undefined`** (CLAUDE.md Firebase). Here this means: `pruneDeletedRecipeSlots`
  writes `variants: null` when the last variant goes, and spreads only existing keys.
- **Legacy invariant** (CLAUDE.md Family plan). Here this means: the copy never touches
  `servingsPlanned`; `findDeletedPlanMeals` keeps `basePersons === null` as «listed if deleted».
- **All user-owned queries filter by `userId`** (CLAUDE.md). Here this means:
  `getCookingSessionIdsForRecipe` keeps `where('userId', '==', userId)`; without it the rules deny
  the query.
- **Every auth-bound query `enabled: !!user`; no `onSnapshot`** (CLAUDE.md React Query). Here this
  means: every per-id query of `useRecipeLookup` is `enabled: !!user`.
- **Invalidate after every write that affects another page** (AGENTS.md:69-70). Here this means: the
  deletion invalidates recipes, shopping list and cooking sessions and writes `null` into
  `['recipe', id, uid]`; the copy keeps `invalidateShoppingList()`.
- **Never auto-cleaned** (AGENTS.md:374, adopted choice on removed members). Here this means: no page
  rewrites an orphan slot, variant, group or session; only the copy prunes, into a NEW document.
- **Slot mutations go through `runPlanOp`** (spec 09 contract). Here this means: «Cambia ricetta»
  only opens the editor; the replacement goes through the existing `onSelectBase` path.
- **Two render branches in the grid** (`WeeklyCalendarGrid.tsx:316`, :370). Here this means: pass
  `recipeLookup` to both; the E2E acts on `locator('visible=true')` like `plan-shopping.spec.ts`.
- **An id absent from a list is not a deleted recipe.** `useRecipes` returns `[]` while loading,
  after an error, and for a query paused offline (`useRecipes.ts:34-36`: `isLoading` is false for a
  paused query, so spec 08's availability reads `'empty'`), and its data can be older than the plan
  (staleTime 2 min, `providers.tsx:25`). Here this means: the list only answers "live"; `deleted`
  comes only from a successful single-document read that returned `null` (`useRecipeLookup`, the
  copy's `getRecipesByIds`). Spec 27, which reworks `useRecipes`' states, inherits this rule:
  whatever it exposes, `useRecipeLookup`'s `listed` stays `null` only while the first read is
  pending and never turns an absence into `deleted`.
- **Destructive confirmations use `ConfirmDialog`; touch-first** (CLAUDE.md). Here this means: the
  deletion keeps `ConfirmDialog`; «Cambia ricetta» and «Ricetta eliminata» are always visible, never
  `group-hover`; action targets `min-h-[32px]` like the existing cell actions.
- **Semantic tokens; Alert Rust only for destructive/error** (DESIGN.md:113). Here this means: the
  orphan marker is muted ink on `bg-muted`, not red; no `dark:` variants needed.
- **Spec 27 will route reads through `readDoc`/`readQuery`.** Here this means: `readDoc` must rethrow
  a `permission-denied` FirebaseError unchanged (not wrap it in `OfflineReadError`), or `getRecipe`'s
  catch stops working; `firestore.test.ts` turns red if it does.
- **Series labels never in code, comments or test names** (series rule). Here this means: no «D27»,
  «spec 12» or defect ids anywhere in the diff.

---

## 6. Tests

Each test names the mutation that turns it red.

### 6.1 Jest, pure

`src/lib/utils/recipe-refs.test.ts` (new):
1. «should read the live title of a recipe still in the cookbook» — red if `live` returns `storedTitle`.
2. «should report an id read as missing as deleted, keeping the stored title» — red if a `null` entry returns `live` or `none`.
3. «should report unknown for an id nobody has answered for» (lookup without the key, and `null`
   lookup) — red if `!lookup.has(id)` is read as deleted (the stale-list false alarm).
4. «should return none without a cookbook id» — red if `''`/`null` ids reach the lookup.
5. «should let a null read win over a stale list entry» (`buildRecipeLookup`) — red if the list is
   applied last.
6. «should list only the ids the list lacks, once and sorted» (`missingRecipeIds`) — red without the
   `Set` (duplicate reads) or with `inList` inverted.
7. «should describe one missing dish in one line» and «should describe several, in order, with
   untitled ones» — red if the count wording or the `(lun, cena)` format changes.
8. «should say nothing when no dish is missing» — red if `[]` returns a string (an empty note would render).
9. `describePlanCopyResult`: «plain success when nothing was left behind», «one meal», «meals and
   variants», «unsaved AI meals alone, with the earlier wording», «AI and deleted together in one
   message» — red if counts, agreement or the composition change (the last one is red if either
   notice is dropped).

`src/lib/utils/firestore-errors.test.ts` (new):
10. «should recognise permission-denied» / «should not take unavailable or a plain Error for it» —
    red if the check becomes `message.includes(...)` or matches any `code`.
11. «should read only string codes» (`firestoreErrorCode({ code: 7 })` → `null`) — red without the
    `typeof` check.
Spec 08's `planner-errors.test.ts` cases on `isPlanGoneError` (permission-denied and not-found → gone,
others not) run unchanged on the rewritten body; red if the `not-found` half is dropped.

`src/lib/utils/ingredient-aggregator.test.ts`, new `describe('findDeletedPlanMeals')`:
12. «should list a deleted base of a legacy slot» — red if `basePersons === null` is skipped.
13. «should list a deleted variant under its own id» — red if variants are ignored.
14. «should not list a deleted base whose people are all on variants» — red if the `basePersons !== 0` guard goes.
15. «should ignore corrupt variants and inline AI slots» — red if the variant filter differs from buildContributions'.
16. «should list exactly the parts buildContributions skips» (cross-check: every recipe alive →
    contributions exist for the listed parts; deleted → none) — red if either function changes its
    people rule alone.

`src/lib/utils/meal-plan-slots.test.ts`, new `describe('pruneDeletedRecipeSlots')`:
17. «should drop a slot whose base recipe was deleted, variants included» (also with live variants
    covering every person) — red if only the base id is nulled or variants are kept on an empty base.
18. «should drop a deleted variant alone and keep the people» — red if `servingsPlanned` is decremented.
19. «should write null, never [], when the last variant goes» (+ `expectNoUndefinedValues`) — red with `variants: []`.
20. «should leave inline AI slots and corrupt variants untouched» — red if `existingRecipeId: null` slots are dropped.
21. «should drop a member-less variant with a deleted recipe without counting it» — red if the count
    filter on `memberIds.length > 0` goes.
22. «should keep every id that was not read as deleted» (empty set → same slot objects, zero counts)
    — red if the function prunes on absence from a list.
23. «should not mutate the source slots» — red with in-place `splice`.

### 6.2 Jest, module with mocks — `src/lib/firebase/firestore.test.ts` (new)

`jest.mock('./config', () => ({ db: {} }))`; `jest.mock('firebase/firestore', ...)` with `doc` →
`{ path: `${collection}/${id}` }`, `getDoc`, `writeBatch` → `{ delete, commit }` as `jest.fn()`s.
1. «returns null when the rules deny the read of a recipe» (`getDoc` rejects `{ code:
   'permission-denied' }`) — red without the catch.
2. «rethrows an offline error instead of reporting the recipe as missing» (`{ code: 'unavailable' }`) —
   red if the catch swallows everything.
3. «getRecipesByIds keeps the readable recipes and skips a denied id» — red with the old `getRecipe`.
4. «deleteRecipe deletes the recipe and every open session in one commit» (`delete` called with
   `recipes/r1`, `cooking_sessions/s1`, `cooking_sessions/s2`; `commit` once; resolves `'deleted'`) —
   red with `deleteDoc` on the recipe alone.
5. «deleteRecipe reports a recipe already deleted elsewhere» (`commit` and `getDoc` both reject
   `permission-denied` → resolves `'already-gone'`) — red without the check after the commit.
6. «deleteRecipe rethrows a denial when the recipe is still there» (`commit` rejects
   `permission-denied`, `getDoc` resolves the recipe → rejects) — red if every denial becomes
   `'already-gone'`.

### 6.2b renderHook — `src/lib/hooks/useRecipeLookup.test.tsx` (new)

Mocks: `@/lib/hooks/useAuth` (user `u1`), `@/lib/firebase/firestore` (`getRecipe` per test). A real
`QueryClient` with `retry: false`, wrapped in `QueryClientProvider`.
1. «should answer listed ids without reading them» — `getRecipe` not called, id `live` — red if
   every id is read.
2. «should read an id missing from a list older than the plan and find it live» — list `[r1]`, ids
   `[r1, r7]`, `getRecipe('r7')` resolves a recipe → `r7` live — red if an absence from the list is
   reported as deleted.
3. «should report deleted only after the id's own read came back empty» — resolves `null` → `r9`
   deleted; before it resolves → no key (unknown) — red if pending means deleted.
4. «should leave a failed read unknown» — rejects `{ code: 'unavailable' }` → no key — red if
   errors map to `null`.
5. «should make no read and return null while the list is loading» (`listed = null`) — red if reads
   start before the list.
6. «should keep the answers already read when an id is added» — rerender with one more id: the first
   id's entry is present in the very next render, `getRecipe` called once for it — red with a single
   query keyed on the whole id set.

### 6.2c renderHook and page — the planner files of specs 08 and 09, extended

`src/lib/hooks/useMealPlanner.test.tsx` (08's file, extended by 09): its
`jest.mock('@/lib/firebase/firestore')` gains `getRecipesByIds`, resolving by default a `Map` with every
id it is asked for (so 08's and 09's copy tests keep their outcome); 09's «should copy the confirmed
plan once the queue drains» reads the new return shape (`{ planId, droppedMeals: 0, droppedVariants: 0,
unsavedAiMeals: 0 }`). New:
1. «should copy without the meals whose recipe read came back empty» — source with base `r1` and base
   `r9`, `getRecipesByIds` resolves a `Map` with `r1` only → `createMealPlan` called with one slot
   (`r1`), result `droppedMeals: 1`; `getRecipesByIds` called with `['r1', 'r9']` — red if the copy
   prunes on the `recipes` argument of the hook or skips the read.
2. «should abort the copy when a recipe cannot be read» — `getRecipesByIds` rejects `{ code:
   'unavailable' }` → rejects `PlannerError` kind `guard` with «Non riesco a controllare le ricette del
   piano: controlla la connessione e riprova», `createMealPlan` not called — red if the catch is dropped
   or the copy goes on with an empty map (every meal would be pruned).

`src/app/(dashboard)/pianificatore/page.test.tsx` (08's file): its `@/lib/firebase/firestore` mock gains
`getRecipe` (never resolving `null` by default) and `getRecipesByIds`; its tests stay as written.

### 6.3 Components (React Testing Library)

`src/components/meal-planner/MealSlotCell.test.tsx`, new `describe('MealSlotCell recipe references')`:
1. «should mark a deleted base recipe and offer to change it» (lookup `r1 → null`): text «Ricetta
   eliminata», no link «Vai alla ricetta», click «Cambia ricetta» → `onClick` once — red if the cell
   ignores `recipeLookup` or the button does not stop propagation (called twice).
2. «should mark nothing while the recipe is not answered» (`recipeLookup={null}`, and a lookup
   without `r1`): no «Ricetta eliminata», link present — red if an absent key becomes deleted.
3. «should show the live title of a renamed recipe» — red if the title reads `slot.recipeTitle`.
4. «should name a variant whose recipe was deleted» (sr-only description contains «(ricetta
   eliminata)») — red if chips get the stored titles.
The four existing tests stay green (prop optional).

`src/components/meal-planner/MealSlotEditorSheet.test.tsx` (new; `open`, `recipes`, members `[]`).
The sheet is `@radix-ui/react-dialog` (`components/ui/sheet.tsx`), the only Radix primitive installed
besides `react-slot` and `react-toast` (`package.json:15-17`); it needs neither `hasPointerCapture` (a
Select primitive need) nor `scrollIntoView` (the editor never calls it), so the file adds no stubs:
1. «should say the base recipe is no longer in the cookbook, without a link» (lookup `r1 → null`) —
   red if the base block ignores `baseRef`.
2. «should not call a variant missing while its recipe is not answered» (`recipeLookup={null}`,
   `recipes=[]`) — red with the old `recipes.some(...)`.
3. «should show the live title of the base recipe» — red if :317 reads `currentSlot.recipeTitle`.

`src/components/shopping-list/AdHocRecipeGroup.test.tsx` (new):
1. «should mark a group whose recipe was deleted and keep its items usable» (row toggle calls
   `onToggleItem`) — red if `recipeRef` is ignored.
2. «should link a live group's title to its recipe» (`href` `/ricette/r1`) — red without the Link.
3. «should show neither link nor marker while unknown» — red if `unknown` is treated as live.

### 6.4 E2E — `e2e/deleted-recipes.spec.ts` (new, own throwaway user, `test.describe.configure({ mode: 'serial' })`: tests 1-4 share the plan)

New helper in `e2e/support/backend.ts`: `seedCookingSession(user: TestUser, recipeId: string):
Promise<string>` — Admin `add` on `cooking_sessions` with `{ recipeId, userId, servings: null,
checkedIngredients: [], checkedSteps: [], startedAt: now, lastUpdatedAt: now }`. Uses `seedAdHocGroup`
(spec 07). Fixtures (decoy words): A «Sformato fenicottero» (servings 2: farina 500 g, ornitorinco 30 g),
B «Zuppa pangolino» (pangolino 200 g), C «Torta airone», D «Pappa pellicano», E «Crema gabbiano».
`seedPlanWithMondayLunch` with A for 4, then an Admin update adds Monday dinner B for 4. Ad-hoc
groups G1 (A, «Sformato fenicottero», «farina 500 g») and G2 (B, «Zuppa pangolino», «cicogna 1 l»).
Sessions on D and E. Admin deletes B and E at the end of `beforeAll`.

1. «should keep the list of a plan whose recipe was deleted and name the missing dish» — `/lista-spesa`:
   «1000 g» visible; the line «Manca 1 piatto del piano: la sua ricetta è stata eliminata. Zuppa
   pangolino (lun, cena)» visible; `getByRole('checkbox', { name: /pangolino/ })` count 0. Firestore:
   plan `slots.length === 2`, dinner `existingRecipeId === B`. Red without the `getRecipe` catch
   (read-error banner, no rows) or without `DeletedMealsNote`.
2. «should mark a "Voglio preparare questo" group whose recipe was deleted» — «Per ricetta»: G2 header
   contains «Ricetta eliminata»; link «Sformato fenicottero» has `href` `/ricette/<A>`. Firestore:
   `adHocShoppingRecipes.length === 2`. Red if the list page does not pass `adHocRecipeLookup`.
3. «should copy a plan without the meal whose recipe was deleted» — `/pianificatore`, button «Copia il
   piano in un'altra settimana», dialog «Copia piano»; toast «Piano copiato. Non copiato: 1 pasto con
   una ricetta eliminata.». Firestore poll: the user's other `meal_plans` doc (weekStartDate ≠
   `mondayOfThisWeek()`) has 1 slot with `existingRecipeId === A`; the source still has 2. Red without
   `pruneDeletedRecipeSlots` (2 slots). The recipe list of this page is warm and holds A only; the
   copy reads A and B on their own (B denied → `null` → pruned).
4. «should mark the planned meal of a deleted recipe and replace it» — `/pianificatore` (current
   week): visible «Ricetta eliminata»; visible «Cambia ricetta» → editor → «Cambia ricetta» → «Sformato
   fenicottero». Firestore poll: dinner `existingRecipeId === A`, `servingsPlanned === 4`. Red if the
   cell is not marked.
5. «should close the cooking session when its recipe is deleted» — `seedCookingSession(C)`;
   `/ricette/<C>` → «Elimina» → dialog contains «Hai una cottura in corso» → «Elimina e chiudi la
   cottura». Firestore poll: `recipes/<C>` absent and no session with `recipeId === C`;
   `cooking_history` for the user empty. Red with the one-document `deleteRecipe`.
6. «should list the open cookings even when one recipe was deleted» — `/cotture-in-corso`: «Pappa
   pellicano» and «Ricetta eliminata» visible; «Chiudi la cottura» → «Elimina sessione». Firestore poll:
   no session with `recipeId === E`; D's session still there. Red without the catch («Nessuna cottura
   attiva»).
7. «should say a deleted recipe is gone on its page» — `/ricette/<E>`: «Questa ricetta non c'è più»
   and link «Torna alle ricette»; `readStatusAs(user, 'recipes/<E>') === 403`. Red without the catch
   («Errore nel caricamento») or if the rule starts answering 404.
8. «should show a foreign recipe exactly like a missing one» — second user «intrusa»:
   `readStatusAs(user, 'recipes/<A>') === 200`, `readStatusAs(intrusa, 'recipes/<A>') === 403`;
   signed in as «intrusa», `/ricette/<A>` shows «Questa ricetta non c'è più». Red if the page
   distinguishes the two.

Plus, in `e2e/shopping-companions.spec.ts`, spec 07's «no row "pangolino"» assertion becomes
`getByRole('checkbox', { name: /pangolino/ })` `toHaveCount(0)` and gains `getByText(/Manca 1 piatto
del piano/)` visible (4.11). Red if the list stops naming the dish.

---

## 7. Guided verification

Scratch script in `e2e/scratch/` (deleted at G). Windows only via `scripts/collaudo-finestre.mjs`;
no click or credential is dictated.

- **A — Invarianza (mirror).** Dump + load the mirror (WORKFLOW § 3). Expected before running: a
  headless pass as the mirrored user over `/lista-spesa`, `/pianificatore`, `/cotture-in-corso` and
  three recipe pages shows no read-error banner and no «Nessuna cottura attiva» when sessions exist;
  SHA-256 of every `meal_plans`, `cooking_sessions` and `users/{uid}` document is identical before and
  after (no implicit write). Then `npm run test:e2e -- --dev e2e/plan-shopping.spec.ts` and
  `e2e/pantry-cooking.spec.ts`: green, unchanged.
- **B — Cambio di contesto.** Fixture user with the 6.4 data; the scratch script also creates
  «Torta airone bis» (C2) and `seedCookingSession(user, C2)` for step F4, before the tour.
  Expected: `readStatusAs` on the deleted recipe = 403 (the rule fact is real on the emulator), and the list query of the same user
  succeeds (rows present).
- **C — Comportamento nuovo.** `npm run test:e2e -- --dev e2e/deleted-recipes.spec.ts`. Expected:
  8/8 green. Then by script: delete a recipe WITHOUT a session → dialog text is today's and
  `confirmLabel` «Elimina ricetta».
- **D — Sotto la UI.** Client SDK in node, signed in as the fixture user: a batch deleting a live
  recipe plus an already-deleted session id. Expected: `commit` rejects with `permission-denied` and
  the recipe still exists (atomicity, and the reason for the re-read at confirm); `deleteRecipe`
  called with the same arguments rejects too (recipe still there, so not `'already-gone'`).
- **E — Casi negativi.** Pair with the same recipe: owner `readStatusAs` 200, intruder 403; the
  intruder's `/ricette/<id>` shows «Questa ricetta non c'è più», identical to a missing id.
- **F — Giro guidato** (fixtures alive, at the owner's go, one item per message):
  1. `/pianificatore` at 1600: the Monday dinner cell. Must: calm «Ricetta eliminata» with «Cambia
     ricetta». Bug: red tone, «Vai alla ricetta» still there, or it reads like a normal recipe.
  2. `/pianificatore` at 390: same cell in the day card. Bug: text clipped, action hard to tap.
  3. `/lista-spesa` at 390, both views: the one line above the rows. Bug: wraps into a block that
     hides the first rows, or missing in one view.
  4. `/ricette/<C2>`: «Elimina». Must: the dialog says the cooking will be closed. Bug: wording unclear about what is lost.
  5. `/cotture-in-corso` with one live and one orphan session side by side. Bug: the orphan card
     looks like an error or hides the live one.
  Not covered: dark mode (tokens only, no new color), the owner's real data (phase A covers it by
  probe).
- **G — Ripristino.** Fixtures and mirror deleted, scratch script deleted, `node
  ~/.claude/processi-collaudo.mjs` = 0, outcome recorded in `doc/guide/guided-testing.md` and as one
  line in CLAUDE.md «Guided tests closed» (the block's oldest line leaves, § 9).

---

## 8. Rollout

- Firestore rules: none. Indexes: none (equality-only query already in use). Env vars: none.
- Code only; no ordering constraint.
- Owner steps (after release, production):
  1. Open «In cucina». Expected: the page lists the open cookings; a cooking whose recipe was deleted
     before the release appears as «Ricetta eliminata» and «Chiudi la cottura» removes it.
  2. Open «Lista della spesa» of the current week. Expected: it loads; if a planned recipe was
     deleted, one line names the dish.
- Closing measure: `deleted-recipes.spec.ts` 8/8 green inside the whole suite, and the guided record.

---

## 9. Documentation

Net delta per document; the session measures each file before and after. Specs 01-11 edit none of the
CLAUDE.md bullets below nor AGENTS.md :238 and :376; spec 08 adds the Quick Reference row and specs 08
and 09 rewrite the § 9 «Copy plan» paragraph that this spec edits, so those two start from the text
they leave.

| Document | Change | Net Δ chars |
|---|---|---|
| CLAUDE.md | **Outside the two capped blocks (+~440, ≤ 450):** «Firebase» section, new bullet (no existing bullet covers it): «A get or delete on a missing document is DENIED by the owner rules, never answered "missing": `getRecipe` maps permission-denied to `null` (`isPermissionDeniedError`); a delete batch uses ids read just before it» (+214). «Family plan» section, new bullet (no existing bullet covers it): «A deleted recipe is never cleaned from slots, variants or ad-hoc groups: screens resolve it with `useRecipeLookup` + `resolveRecipeRef` ("deleted" only after that id's own read came back empty); list and copy: AGENTS.md § 9» (+~222); the function-level detail (`findDeletedPlanMeals`, `pruneDeletedRecipeSlots`) lives in AGENTS.md. **«Recent Changes»:** this spec's entry (≤ 600 characters: deleted recipes no longer break list, «In cucina» and recipe pages; «Ricetta eliminata» in planner and list; copy leaves deleted recipes out; deleting a recipe closes its cooking) REPLACES the block's single entry, which goes to `git log`. **«Guided tests closed»:** one line added («Deleted-recipe references»: phases A-E, tour F outcome) and the block's oldest line removed, so it keeps 8 lines (the full record stays in `doc/guide/guided-testing.md`), net ≈ 0. | +~440 outside the blocks |
| AGENTS.md | (1) Quick Reference, new row (new row: no existing row covers it — the Firebase rows :28-30 are about `undefined`, indexes and deploy): «Rules deny a get/delete on a missing document» \| «Every owner rule reads `resource.data.userId`, null on a missing document: a `getDoc` of a deleted id is DENIED (not "missing") and a batch deleting a missing document fails whole. A deleted recipe broke the shopping list, «In cucina» and the detail page» \| «Translate the denial only on a single-document get (`getRecipe` → `null` via `isPermissionDeniedError`, `lib/utils/firestore-errors.ts`); a query denial stays an error; read the ids a delete batch needs right before it (`deleteRecipe`) (2026-12-10, `firestore.test.ts`)» (+579). (2) Quick Reference row «`useRecipes()` returns `[]` while loading or failed», starting from the text spec 08 leaves: the gotcha cell gains «, and can be older than the plan»; the problem cell gains «, or «Ricetta eliminata» on a recipe saved a moment ago or on another device»; the fix cell gains «; never judge a recipe deleted from its absence: `useRecipeLookup` reads that id on its own» (+~195). (3) § 4 «Completion Pattern» (:238), from the de6e64a text; the full line becomes: «**Completion Pattern**: don't auto-delete the session at 100%. Show `Termina cottura` explicitly → only then: create `cooking_history` + delete `cooking_session`. The only other deletes are explicit user actions and write no history: «Elimina sessione» in «In cucina» (`deleteCookingSession`), and deleting the recipe, which deletes every open session of that recipe in the same batch as the recipe (`deleteRecipe`, ids from `getCookingSessionIdsForRecipe` re-read at confirm).» (+315). (4) § 9 «Shopping list scaling» (:376), from the de6e64a text: the sentence «use `collectPlanRecipeIds(plan)`, a variant left out is skipped as "deleted".» becomes «use `collectPlanRecipeIds(plan)`: a recipe left out of the fetch is treated as deleted — skipped AND named on the list as a dish whose recipe was deleted (`findDeletedPlanMeals`), so the helper is mandatory.» (+130). (5) § 9 «Copy plan» (:397), starting from the text specs 08 and 09 leave: the clause «verbatim except unsaved AI recipes (`newRecipe`), left empty in the copy with a notice» becomes «verbatim except unsaved AI recipes (`newRecipe`), left empty in the copy, and meals or variants whose recipe was deleted (`pruneDeletedRecipeSlots`, on ids read one by one at confirm; a deleted base drops the whole meal), left out; both named in one toast»; 09's closing sentence untouched (+169). | +~1,390 |
| doc/guide/guided-testing.md | Record of this guided test (phases, outcome, what the tour did not cover), appended to the record list (new entry: no existing entry covers it). | +700 |
| README.md | :175 copy plan, the sentence gains «(meals whose recipe was deleted are left out, and it tells you)»; planner section, new sentence «a meal whose recipe you deleted shows "Ricetta eliminata" with a button to change it»; cooking section, new sentence: deleting a recipe closes its open cooking after a warning. | +350 |
| Draft Release Temp.md | «🐛 Bug Fixes», four new bullets (list and «In cucina» no longer break on a deleted recipe; «Ricetta eliminata» in the planner and in the list; copy skips deleted recipes; deleting a recipe warns about and closes its cooking). | +700 |
| WORKFLOW.md § 3 | none | 0 |
| DESIGN.md | none (existing tokens and primitives) | 0 |
| Comments | `types/index.ts:471-474` (the stored title is the fallback for deleted/unknown recipes; screens read the live one via `resolveRecipeRef`); `:621` (`recipeId` may point to a deleted recipe → «Ricetta eliminata»); `firestore.ts` getRecipe/getRecipesByIds/deleteRecipe docs (4.6); `ingredient-aggregator.ts:27-31`; `meal-plan-slots.ts:133-140`; `useMealPlanner.ts:255-262`; `cotture-in-corso/page.tsx:16-28`. | n/a |

---

## 10. Out of scope

- Distinguishing a paused/offline recipe query from «not found», and the red error text of the three
  recipe pages → spec 27 (offline-certified-reads).
- Error banner with «Riprova» on «In cucina» when its query fails (G1-cooking-stats-13), duplicate
  sessions from a double tap (G1-cooking-stats-7), a cooking page left open on another device after the
  recipe is deleted → spec 25 (cooking-sessions-stats). Note for 25: the root of G1-cooking-stats-2
  («In cucina» empty on a deleted recipe) is closed here by `getRecipe`; 25 keeps only its banner part.
- The cooked state of an ad-hoc group («Cucinata il…», D57) → spec 22 (cooking-target-cooked-marks).
- A bulk «Togli i gruppi completati» and relinking an orphan ad-hoc group to a re-created recipe →
  next planning session, shopping list area.
- Misleading «Auto-deleted at 100%» comments in `cooking-sessions.ts:29`, :140 → spec 34
  (docs-tests-alignment).
- Kcal tooltip wording that counts a deleted recipe as «senza stima» → next planning session, redesign.
- Inline AI (`newRecipe`) slots in a copy: the filter stays spec 08's `buildPlanCopy` (adopted choice «quei pasti copiati vuoti»); this spec only carries their count into the shared toast.

---

## 11. Contracts and files

Created (identical names in later specs):
- `RecipeRef`, `RecipeRefSource`, `RecipeLookup = ReadonlyMap<string, RecipeRefSource | null>`, `NO_RECIPE_LIST`, `resolveRecipeRef(recipeId: string | null | undefined, storedTitle: string | null | undefined, lookup: RecipeLookup | null): RecipeRef`, `missingRecipeIds(recipeIds: readonly string[], listed: readonly RecipeRefSource[]): string[]`, `buildRecipeLookup(listed: readonly RecipeRefSource[], certified: ReadonlyMap<string, RecipeRefSource | null>): RecipeLookup`, `DELETED_RECIPE_LABEL` — `src/lib/utils/recipe-refs.ts`.
- `DeletedPlanMeal`, `describeDeletedPlanMeals(meals: DeletedPlanMeal[]): string | null`, `PlanCopyResult { droppedMeals: number; droppedVariants: number; unsavedAiMeals: number }`, `describePlanCopyResult(result: PlanCopyResult): string` — `src/lib/utils/recipe-refs.ts`.
- `findDeletedPlanMeals(plan: MealPlan, recipesById: Map<string, Recipe>): DeletedPlanMeal[]` — `src/lib/utils/ingredient-aggregator.ts`.
- `pruneDeletedRecipeSlots(slots: MealSlot[], deletedRecipeIds: ReadonlySet<string>): { slots: MealSlot[]; droppedMeals: number; droppedVariants: number }` — `src/lib/utils/meal-plan-slots.ts`.
- `firestoreErrorCode(error: unknown): string | null`, `isPermissionDeniedError(error: unknown): boolean` — `src/lib/utils/firestore-errors.ts`. The shared classifiers of Firestore error codes: later specs (27's offline classification included) read codes through `firestoreErrorCode`.
- `useRecipeLookup(recipeIds: readonly string[], listed: readonly RecipeRefSource[] | null): RecipeLookup | null`, per-id query key `['recipe', id, uid]` (the detail page's key, same `queryFn`) — `src/lib/hooks/useRecipeLookup.ts`.
- `getCookingSessionIdsForRecipe(recipeId: string, userId: string): Promise<string[]>` — `src/lib/firebase/cooking-sessions.ts`.
- `deleteRecipe(recipeId: string, userId: string, sessionIds: string[]): Promise<'deleted' | 'already-gone'>` — `src/lib/firebase/firestore.ts`. Signature CHANGED from today's `deleteRecipe(recipeId: string): Promise<void>` (`firestore.ts:170`); single caller today, `ricette/[id]/page.tsx`. Later specs call it in exactly this form: `const outcome = await deleteRecipe(recipeId, user.uid, sessionIds)`, both outcomes treated as "the recipe is gone".
- `getRecipe(recipeId, userId): Promise<Recipe | null>` — signature unchanged, semantics now true: `null` on permission-denied, rethrow otherwise.
- `RecipeNotFound()` — `src/components/recipe/recipe-not-found.tsx`; `DeletedMealsNote({ meals })` — `src/components/shopping-list/DeletedMealsNote.tsx`.
- `seedCookingSession(user: TestUser, recipeId: string): Promise<string>` — `e2e/support/backend.ts`.

Used:
- `UseShoppingListReturn` / `ShoppingListQueryData`, `planError` (spec 06) — CHANGED here: + `deletedPlanMeals: DeletedPlanMeal[]` on the return, + `deletedMeals: DeletedPlanMeal[]` on the query data.
- Invalidation of `['shoppingList', uid]` in `handleConfirmDelete` (spec 07) — kept; `seedAdHocGroup` (spec 07); spec 07's E2E assertion on the deleted «pangolino» row — CHANGED to a `checkbox` role query plus the new line (4.11).
- `recipesAvailability` (page-local in `pianificatore/page.tsx`, spec 08) — read, not changed.
- `isPlanGoneError(err: unknown): boolean` (spec 08, `src/lib/utils/planner-errors.ts`) — CHANGED here: same signature and answers, body built on `isPermissionDeniedError` / `firestoreErrorCode`.
- Spec 08's copy toast (`leftBehind = countUnsavedRecipeSlots(currentPlan)` and its message in `handleConfirmCopy`) — CHANGED here: the count moves into `copyPlanToWeek`'s result (`unsavedAiMeals`, on the confirmed source) and the message into `describePlanCopyResult`, word for word, composed with the deleted-recipe notice. `countUnsavedRecipeSlots` and `buildPlanCopy` (spec 08) unchanged.
- `copyPlanToWeek` on the confirmed plan (spec 09) — CHANGED here: `(targetWeekStartDate: string) => Promise<{ planId: string } & PlanCopyResult>`; `PlannerError` (spec 08) for the failed recipe read; `runPlanOp` (spec 09) for the slot replacement, untouched.
- Constraint handed to spec 27: `readDoc` rethrows `permission-denied` untouched; whatever states `useRecipes` gains, an id absent from the list never becomes `deleted` (only `useRecipeLookup`'s own reads decide).
- Constraint handed to spec 22: `findDeletedPlanMeals` follows `personsForPart` when `buildContributions` does.

Files touched:
`src/lib/utils/recipe-refs.ts` (new), `src/lib/utils/recipe-refs.test.ts` (new),
`src/lib/utils/firestore-errors.ts` (new), `src/lib/utils/firestore-errors.test.ts` (new),
`src/lib/utils/ingredient-aggregator.ts`, `src/lib/utils/ingredient-aggregator.test.ts`,
`src/lib/utils/meal-plan-slots.ts`, `src/lib/utils/meal-plan-slots.test.ts`,
`src/lib/firebase/firestore.ts`, `src/lib/firebase/firestore.test.ts` (new),
`src/lib/firebase/cooking-sessions.ts`, `src/lib/hooks/useShoppingList.ts`,
`src/lib/hooks/useMealPlanner.ts`, `src/lib/hooks/useRecipeLookup.ts` (new),
`src/lib/hooks/useRecipeLookup.test.tsx` (new), `src/lib/hooks/useMealPlanner.test.tsx` (spec 08's file,
extended), `src/app/(dashboard)/pianificatore/page.test.tsx` (spec 08's file, mock only),
`src/lib/utils/planner-errors.ts` (spec 08's file),
`src/components/recipe/recipe-not-found.tsx` (new),
`src/components/meal-planner/MealSlotCell.tsx`, `MealSlotCell.test.tsx`,
`src/components/meal-planner/WeeklyCalendarGrid.tsx`, `MealSlotEditorSheet.tsx`,
`MealSlotEditorSheet.test.tsx` (new), `src/components/shopping-list/ShoppingListContent.tsx`,
`AdHocRecipeGroup.tsx`, `AdHocRecipeGroup.test.tsx` (new), `DeletedMealsNote.tsx` (new),
`src/app/(dashboard)/ricette/[id]/page.tsx`, `ricette/[id]/edit/page.tsx`,
`ricette/[id]/cooking/page.tsx`, `cotture-in-corso/page.tsx`, `pianificatore/page.tsx`,
`lista-spesa/page.tsx`, `src/types/index.ts` (comments), `e2e/deleted-recipes.spec.ts` (new),
`e2e/support/backend.ts`, `e2e/shopping-companions.spec.ts` (one assertion), and the
documents of section 9.

---

## 12. Size and model

**L — Opus 5.5 · medium.** Four areas (recipe pages and deletion, «In cucina», planner, shopping list),
about 32 files, and it changes shared contracts from earlier specs (`UseShoppingListReturn` of 06,
`isPlanGoneError` and the copy toast of 08, `copyPlanToWeek` of 09) while creating ones later specs
reuse (`resolveRecipeRef`, `useRecipeLookup`, `firestoreErrorCode`, `findDeletedPlanMeals`). No
migration and no rules change; every choice is decided and the pure code and the hook are written and
type-checked, so medium effort is enough.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **L**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/12-deleted-recipe-references.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/12-deleted-recipe-references.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 12 nella tabella dell'indice passano a «implemented <data>»
```
