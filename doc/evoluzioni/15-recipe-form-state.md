# 15 — Recipe form: state isolated from refetches, exit confirmation plus draft, differential save

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 03, 04, 07, 08, 09, 11, 12, 13 · **Size**: L · **Model**: Opus 5.5 · medium

Line numbers: commit de6e64a, 2026-12-10. Series labels (spec numbers, D-numbers, defect ids) never enter
code, comments or test names. Base: the code left by specs 01-14 — in particular 11 (step tokens:
`inlineStepQuantityTokens`, `resolveSelectedIngredientId` already called by the form), 13 (`images` no
longer written, `Recipe.images` optional, `interface Technique` and the `techniques` rule removed), 07
(`['shoppingList', uid]` invalidation in the form's save path, `upsertAdHocRecipeGroup`,
`recipe-detail.test.tsx`), 04 (`buildRecipeDataFromPreview`), 09 (`buildPlannerRecipeData`,
`runTransaction` pattern in `mutateMealPlan`), 03 (`useEstimateNutrition` calls `requestNutritionEstimate`,
which throws `AiStreamError`; servings guard; `useEstimateNutrition.test.tsx`), 12
(`src/lib/firebase/firestore.test.ts`), 13 (`src/lib/context/auth-context.test.tsx`; `signOut` left as
today), 04 (D68: the confirmation before signing out lives in the header's «Logout», not in `signOut`).

## 1. The problem today

| id | file · function · lines | severity |
|---|---|---|
| G1-recipes-categories-2 | `recipe-form.tsx` `useEffect([recipe])` 240-284; `edit/page.tsx` 32 | high |
| G3-g3-unsaved-work-navigation-guard-2 | `recipe-form.tsx` state 62-116, «Annulla» 974 | high |
| G5-g5-g5-estimate-vs-edit-form-race-1 | `recipe-form.tsx` `handleSubmit` 508-514 | medium |
| G5-g5-g5-estimate-vs-edit-form-race-2 | `useEstimateNutrition.ts` `mutationFn` 32-58 | medium |
| G1-recipes-categories-3 | `recipe-form.tsx` `handleSubmit` 491, 508-514 | medium |
| G1-sections-steps-8 | `recipe-form.tsx` `moveStep` 308-315, `handleSubmit` 483; read at `section-assignments.ts` 241 | medium |
| G1-ai-save-path-9 | `recipe-form.tsx` `handleSubmit` 489 | medium |
| G4-g4-stale-nutrition-after-recipe-edit-3 | `useEstimateNutrition.ts` 20-22, 44-52 | medium |
| G1-recipes-categories-17 | no test on `handleSubmit` 475-515 | medium |
| G5-g5-g5-estimate-vs-edit-form-race-3 | `recipe-detail.tsx` 32, 161, 196; `useEstimateNutrition.ts` 31 | low |
| G5-g5-g5-estimate-vs-edit-form-race-4 | no test on `useEstimateNutrition.ts` 27-83 | low |
| G1-ai-save-path-18 | `recipe-form.tsx` 179-194, 286-291, 423-437, 483; `ingredient-aggregator.ts` `buildContributions` 105-117, 129-142 | low |
| G1-ai-save-path-19 | `recipe-form.tsx` duration input 864-867 | low |

**G1-recipes-categories-2.** Titles, steps and nutrition come from `useState` initializers (62-116), but
`ingredientSections` starts as `[]` (89) and is rebuilt by `useEffect(..., [recipe])` (240-284) at every new
`recipe` reference. `getRecipe` spreads `recipeSnap.data()` (`firestore.ts:81-84`), whose `Timestamp`s are not
plain objects for `replaceEqualDeep`, so every refetch hands a new reference. `edit/page.tsx:20-26` uses the
defaults (`staleTime` 2 min, `refetchOnWindowFocus` on, `providers.tsx:22-30`). Case: open the edit page of a
recipe loaded 3 minutes ago, add «zucchero 100 g», switch app and come back → the effect rewrites the saved
ingredients; «Salva Modifiche» persists them without «zucchero», and any `{{qty:…}}` token inserted for it is
orphaned. Second path: with `retry: false` (`providers.tsx:28`) a failed background refetch sets
`error` and keeps `data`; `edit/page.tsx:32` tests `if (error)` before `recipe` and unmounts the form.

**G3-…-guard-2.** All the form lives in `useState` (62-116); no dirty flag, no `beforeunload`, no draft.
«Annulla» is `onClick={() => router.back()}` (974). Bottom nav, sidebar, Android back and reload drop a
hand-typed recipe without a word (grep `beforeunload|sessionStorage` in `src`: no file).

**G5-race-1.** `handleSubmit` sends `caloriesPerServing: deleteField()` whenever the field is empty (511-513),
also when it was empty at mount. Case: on a recipe without kcal tap «Stima valori nutrizionali», then
«Modifica» (never disabled), change the title, save: the estimate written by the mutation in the meantime is
deleted. More generally 475-496 rewrites every field from the mount-time state (notes, difficulty, tags,
techniqueIds, source): last writer wins on fields the user never touched.

**G5-race-2.** `mutationFn` decides on the snapshot passed at click (`if (recipe.caloriesPerServing == null &&
…)`, 44-52) and writes with a plain `updateRecipe` (58). A manual «450» saved from the form while the AI call
runs is overwritten by the estimate.

**G1-recipes-categories-3.** `...(seasons.length > 0 ? { seasons } : {})` (491) and `updateDoc` merge: emptying
every season leaves `['estate']` stored. The legacy `season` is never deleted, and readers fall back to it
(`recipe-detail.tsx:76`, `ricette/page.tsx`, `meal-plan-shuffle.ts` `matchesSeason`).

**G1-sections-steps-8.** `moveStep` (308-315) renumbers `order` only; `sectionOrder` is never written by the
form; `orderedSectionNamesFromSteps` ranks sections by `step.sectionOrder ?? index` (`section-assignments.ts:241`).
Case: extracted recipe A (sectionOrder 1) steps 1-2, B (2) steps 3-4; the user moves B's steps on top; saved
array B,B,A,A; detail and cooking still show A first, with step numbers different from the form's.

**G1-ai-save-path-9.** No control exposes `notes`; the save writes `notes: recipe?.notes || ''` (489). A wrong
AI note («Attrezzature…» moved from the steps by the parser) stays forever; a manual recipe cannot have one.
`difficulty` is copied too (485) but nothing shows it: dead data, not a UX defect.

**G4-…-3.** Each field is filled independently (44-52) and Atwater is checked server-side only against the
kcal of the same response (`nutrition-estimate.ts:59-70`). Case A: servings 4→8, user clears only kcal →
stored kcal 300 next to weight 400 g and P30/C70/G25: the detail shows 75 kcal/100 g (true: 150) and macros
worth ≈625 kcal. Case B: clears only macros → P15/C35/G13 (≈317 kcal) next to the 600 kcal kept. The header
comment (20-22) tells developers to «clear the field», which produces exactly this.

**G1-recipes-categories-17 / G5-race-4.** No tracked test covers the edit save: `e2e/auth-recipes.spec.ts:70`
checks a title only; at de6e64a no `src/lib/hooks/*.test.*` exists (03 creates
`useEstimateNutrition.test.tsx` for its error paths only: refusal, servings, vague); the deleteField behaviour
was checked once in the 2026-09-15 guided test with deleted scripts.

**G5-race-3.** The double-tap guard is the local `estimateNutrition.isPending` (161, 196); no `mutationKey`
(`useEstimateNutrition.ts:31`). Leave the detail and come back during an estimate → the remounted observer is
idle, the button is enabled, a second AI call runs on the same empty snapshot.

**G1-ai-save-path-18.** Rows added with «+ Aggiungi ingrediente» / «+ Aggiungi Step» and left empty are saved
(423-437, 483). `buildContributions` forwards `ing.name` `''` (105-117, 129-142) → one nameless row in the
shopping list collecting every empty row of the week; cooking shows an empty numbered step.

**G1-ai-save-path-19.** `Math.max(1, parseInt(val, 10))` (866): `".5"` → `NaN`, stored as a double; the timer
never shows (`step.duration &&`) and «Auto-rileva durate» skips the step (`!== null`, 374).

Also handed to this spec: `servings || 0` (478: an emptied «Porzioni» saves 0, the detail prints «0 porzioni»
through the truthy gate at `recipe-detail.tsx:122`, the estimate refuses the recipe). The same line is today
the repair path of recipes stored with `servings: 0` or none (the planner writes `recipe.servings ?? 0`,
`useMealPlanner.ts:640`; 09 points to the form, which shows 4 from `recipe-form.tsx:64` and rewrites it on
every save): a diff patch must keep that repair. Also the `difficulty` default diverging across creation
flows (form `'facile'` 485, assistant `'media'`, planner none) — D15 — and `techniqueIds`, written `[]` by
the assistant and the planner and copied by the form (487), never read (A4).

## 2. Goal and acceptance criteria

- **AC1** The edit form is built once per recipe id; a refetch or a failed background refetch never resets
  or unmounts it. Proof: Jest `recipe-form.test.tsx` «should keep an added ingredient when the recipe prop is
  refetched»; Jest `edit/page.test.tsx` «should keep the form mounted when a background refetch fails».
- **AC2** Saving an edit writes only the fields whose persisted value changed, plus `servings` when the stored
  recipe has none ≥ 1; fields the form does not show are never written. Proof: Jest `recipe-form-state.test.ts`
  (title-only patch; «should write the shown 4 servings over a stored 0 on a title-only save»); E2E `should
  keep an estimate written after the form opened`.
- **AC3** An emptied kcal, weight, macro trio or season set leaves the key absent on Firestore; legacy
  `season` / `categoryId` are deleted only after their value is written into `seasons` / `categoryIds`.
  Proof: E2E `should delete emptied nutrition fields and seasons on save`, `should keep a legacy category and
  season when only the title changes`.
- **AC4** No blank ingredient or step is saved; a blank ingredient's step tokens become text first; `order`
  is 1..n; `sectionOrder` is the rank of each section's first appearance, `null` without section. The
  shopping list skips blank names already saved. Proof: Jest `recipe-form-state.test.ts`,
  `ingredient-aggregator.test.ts`, `shopping-state.test.ts`; E2E `should not save blank rows and keep the
  arranged section order`.
- **AC5** A step duration is a whole number ≥ 1 or `null`, never `NaN`. Proof: Jest
  `parseStepDurationInput` cases; same E2E as AC4 (`".5"` stored as `1`).
- **AC6** Notes are editable; a cleared note saves `''`. Proof: E2E `should save and clear the notes`.
- **AC7** Unsaved work survives in-app navigation and reload in the same tab, with the banner «Modifiche non
  salvate ripristinate · Scarta»; «Annulla» on a dirty form asks with `ConfirmDialog`, and leaves to the
  recipe (or `/ricette`) when the tab has no history entry; closing the tab asks the browser; signing out
  removes every draft of the tab before Firebase signs out. Proof: E2E `should restore unsaved changes after
  leaving the form`, `should ask before discarding changes with Annulla`, `should ask the browser before
  closing a tab with unsaved changes`; Jest `useRecipeDraft.test.ts`, `recipe-draft.test.ts`,
  `auth-context.test.tsx` «should remove the recipe drafts before signing out».
- **AC8** The nutrition estimate writes in a transaction on the document's current fields: a value present
  at write time is never overwritten, a gap is filled only when coherent with the values kept, and nothing
  is written when the stored servings differ from the ones the estimate was computed for. Proof: Jest
  `nutrition-estimate.test.ts` (`selectNutritionGaps`), `firestore.test.ts` (`fillRecipeGaps`, servings
  changed → no `update`); E2E `should not overwrite kcal typed while the estimate was running`.
- **AC9** While an estimate runs for a recipe, both estimate buttons stay disabled across unmount/remount.
  Proof: Jest `useEstimateNutrition.test.tsx` «should report a running estimate to a remounted detail»; E2E
  `should keep the estimate button disabled while an earlier estimate runs` (request count stays 1).
- **AC10** A recipe created from the form has `difficulty: 'media'`, like the other two creation flows, and
  no `techniqueIds` key; an edit never writes either; servings < 1 cannot be saved. Proof: Jest
  `recipe-form-state.test.ts` (`buildNewRecipeData`, `validateRecipeFormState`), `ai-assistant-state.test.ts`
  and `meal-plan-slots.test.ts` difficulty cases.
- **AC11** One `timestampMillis` exists in the app, in `src/lib/utils/timestamps.ts`: a Timestamp gives its
  milliseconds; `null`, `undefined`, a plain object and a non-finite result give `null`. Proof: Jest
  `timestamps.test.ts`.

## 3. Decisions

Owner:
- **D46 (2026-12-10)** «Conferma più bozza»: confirmation on exit **plus** a sessionStorage draft, banner
  «Modifiche non salvate ripristinate · Scarta». **Overturns D22** (same day, «Conferma prima di uscire», no
  draft): the confirmation alone does not cover the Android back gesture.
- **D15 (2026-12-10)** «Previsti, li tengo»: difficulty and tags stay written; only the difficulty default is
  aligned across flows; their visible part is planned with the redesign.
- **D14 (2026-12-10)** photos abandoned: `images` no longer written (done by 13; this spec never writes it).
- **D59 (2026-12-10)** wrong sums corrected on old lists too: the nameless row disappearing from legacy weeks
  is in line with it.
- **D7/D8** every package is fixed; lost data first.
- **D68 (2026-12-10)** signing out with unsaved work in the AI assistant asks first; the question lives in
  the exit control (the header's «Logout», spec 04), never inside `signOut`. This spec's `signOut` body
  therefore only clears device-local drafts and signs out.
- **D65 (2026-12-10)** a recipe without season is «Tutte le stagioni» under every season filter: a season
  set emptied in the form (key deleted) is read that way.
- **D61 (2026-12-10)** real AI calls for guided tests are authorized for specs 01-03 only: this spec makes
  none.

Adopted by planning (reversible), from the series index § 4: «il form modifica le note ma non la difficoltà»;
**A4** — the dead-code package's «recipe fields written and never read» belong to the form; «techniqueIds resta
nei documenti» (the `techniques` collection's rule and type go, the field stays).

Adopted here (reversible):
1. **Init once + `key={recipe.id}`**, no re-sync. Reason: re-syncing is the defect; Timestamps make
   every refetch differ. AGENTS.md:34 and :58 are rewritten accordingly.
2. **Patch by difference of two normalized states** (`buildRecipePatch`), `ingredients`/`steps` atomic. Reason:
   closes race-1 and the blind copies; the AI assistant will reuse it.
3. **Legacy keys deleted only when present, and together with the array they fold into.** Departs from the
   planning session's first design («`season`/`categoryId: deleteField()` always»): with a diff patch an unchanged legacy value would
   not be written into `seasons`/`categoryIds` and the delete would lose it (prototype case «legacy
   categoryId»). `RecipeFormState.legacyKeys` carries the fact.
4. **Normalization drops blank rows, trims names, recomputes `sectionOrder` and `order`** only for arrays the
   user changed (the diff compares normalized with normalized). Legacy blank rows stay stored until the user
   edits that array; the shopping list guard covers them. A row without a name is not unsaved work: a row
   holding only a quantity, or only blank rows, leaves the form clean (no draft, no confirmation, no
   `beforeunload`), and leaving drops it. Reason: it would not be saved either.
5. **Empty ingredient section saved as `section: null`** (today the key is omitted). Reason: CLAUDE.md «null
   where the model expects empties»; readers test truthiness.
6. **Servings < 1 blocks the save** with a toast «Indica almeno 1 porzione»; title blank after trim blocks
   with «Il titolo è obbligatorio». Same pattern as the partial macro trio.
7. **Duration**: `Math.round(Number(raw))`, `null` below 1 (`".5"` → 1, `".4"` → null).
8. **Draft**: sessionStorage only, key `recipe-draft:{uid}:{recipeId|new}`, value `{ version: 1, initial,
   current, baseUpdatedAtMs, savedAt }`, debounce 500 ms, flushed on unmount / hidden / pagehide, cleared after
   a successful save (before `router.push`), after a confirmed «Annulla», on «Scarta», at sign-out; older than
   7 days pruned. The restored draft keeps BOTH states, so the save writes only the user's changes over a
   document changed meanwhile; a changed `updatedAt` adds the «stale» sentence to the banner. A draft of
   another `version`, or one whose rows cannot be normalized, is ignored and the form starts from the recipe.
   A draft of a recipe deleted meanwhile is never read (the edit page shows spec 12's `RecipeNotFound` and does
   not mount the form); it stays inert until the 7-day prune, sign-out or the tab closing. A save on that
   deleted recipe fails in `updateDoc` with the existing error toast and keeps the draft.
9. **`beforeunload` only when dirty**, the browser's own prompt: the documented exception to «never
   `confirm()`» that 04 already writes next to that row. Links and `popstate` are not intercepted: the
   draft covers them.
10. **Nutrition coherence** (G4-3): kcal fills a gap only if the saved weight is absent or within ±30% of the
    estimate's weight; weight only if saved kcal are absent or within ±30%; macros only if Atwater is within
    ±30% of the kcal the recipe will have. Reason: AGENTS.md:102 places the Atwater check «before persisting»;
    with a partial fill-the-gaps that only holds if it is repeated against the kcal the recipe will have; the
    detail derives kcal/100 g from two fields.
11. **`useEstimateNutrition(recipeId)`** takes the id, so its `mutationKey` is `['estimateNutrition', id]`; it
    returns the mutation plus `isEstimating` (`useIsMutating` on that key, read inside the hook). Reason: the
    detail keeps calling one custom hook, and 07's `recipe-detail.test.tsx` mock needs one more field only.
    03's servings guard, `requestNutritionEstimate` and `onError` (server's Italian message) are kept.
12. **`DEFAULT_RECIPE_DIFFICULTY = 'media'`** in `constants.ts`: two of three flows already write it.
13. **The refetch E2E first planned becomes a component test**: Playwright cannot age the 2-minute
    `staleTime` without faking the Firebase SDK's timers; a prop change is the exact mechanism.
14. **The detail's `servings` gate** (`recipe-detail.tsx:122`) becomes `!= null && > 0` here; the
    prep/cook/total «0» gates of the same row stay with 17.
15. **`legacyKeys.servingsMissing`**: a stored recipe without servings ≥ 1 gets the form's servings (4 by
    default) written on any edit save, changed or not. Reason: it keeps the repair path that 09 documents
    for `servings: 0` written by the planner; without it the diff patch would never write the shown 4.
16. **Serving basis of the estimate**: `fillRecipeGaps(recipeId, estimate, basis: { servings })` writes
    nothing and returns `'stale'` when the stored `servings` differ from the ones sent to the AI; toast «La
    ricetta è cambiata durante la stima: riprova.». Reason: per-serving values are totals divided by the
    servings of the request (`nutrition-estimate.ts:37-41`); written on another basis every figure is wrong
    by that ratio. Ingredients changed meanwhile are not checked: that is the stale-estimate consequence the
    hook header already accepts (clear the three groups and estimate again).
17. **«Annulla» with no history entry** (edit page opened from a link or a restored tab):
    `leaveForm()` = `window.history.length > 1 ? router.back() : router.push(recipe ? '/ricette/' + recipe.id
    : '/ricette')`, for the clean and the confirmed path alike. Reason: after `draft.clear()` a page that
    stays would no longer be drafted or guarded.
18. **Estimate offline**: a client transaction needs the server; offline `runTransaction` rejects, `onError`
    shows 03's generic message, nothing is written and the estimate already received is lost; the user
    estimates again online. 28 changes one thing here: with its mutations `networkMode: 'always'` the
    estimate's `fetch` rejects at once offline instead of pausing (28 § 4.7).
19. **`techniqueIds`**: the form stops writing it, at creation and in edit (the diff patch does not know
    it); `Recipe.techniqueIds` becomes optional (`techniqueIds?: string[]`); documents that hold it keep
    it, nothing rewrites them. The assistant (04 `buildRecipeDataFromPreview`) and the planner (09
    `buildPlannerRecipeData`) keep writing `[]`: their builders belong to those specs. Reason: a grep of
    `techniqueIds` in `src` at de6e64a finds only writers (`recipe-form.tsx:487`, `assistente-ai/page.tsx:383`,
    `useMealPlanner.ts:646`), test fixtures and the type (`types/index.ts:228`, comment :384) — no reader;
    «techniqueIds resta nei documenti» protects stored documents, it does not require new ones to carry it.
20. **`timestampMillis` in a neutral module**: `src/lib/utils/timestamps.ts` (new), `(value: unknown):
    number | null`. `recipe-draft.ts` and `recipe-form.tsx` import it from there; 08's private copy in
    `meal-plan-slots.ts` is replaced by the import; spec 25 imports the same function instead of defining
    its own. Reason: one name, one file; `unknown` accepts 25's `TimestampLike`.
21. **Drafts cleared at sign-out without a question**: the recipe form is not part of D68's confirmation;
    «Logout» on a dirty form drops the draft with the session. Reason: a draft keyed by uid must not outlive
    the account in a shared tab; D68 names the assistant only.

## 4. The solution

### 4.1 Schema and data
No new field, rule or index. `Recipe.notes?: string` (`types/index.ts:261`) becomes editable.
`Recipe.techniqueIds: string[]` (`types/index.ts:228`) becomes `techniqueIds?: string[];` with the comment
«Legacy: written [] by the AI assistant and the planner, never by the recipe form; read by nothing. Documents that hold it keep it.»
Written values:
`Ingredient.section` string or `null`; `Step.section`, `Step.sectionOrder`, `Step.duration` number/string or
`null`, never `undefined`. Lazy dual read unchanged: `seasons ?? [season]`, `getRecipeCategoryIds()`; the
first edit save writes the arrays and deletes the legacy keys. No migration: blank rows, `NaN` durations,
stale `sectionOrder` already stored stay until the user edits that array.

### 4.2 Pure modules (complete, run with node)

Written and run in the planning session of 2026-12-10 (the runner is not in the repo; every module is
below in full): transpiled with the repo's `typescript` together with spec 11's `step-description.ts`;
type-checked with `tsc` (strict, target ES2017, `Recipe.images` optional as after 13,
`Recipe.techniqueIds` optional as here) — exit 0. The runner's checks → **26 passed**. Mutation probes,
each red then restored: unconditional nutrition write; legacy `categoryIds` not written; `sectionOrder` not
recomputed; blank-ingredient tokens not inlined; `buildContributions` without the blank-name guard;
`servingsMissing` write removed; draft `version` check removed; `bootRecipeForm` without the try/catch
(`TypeError` on `trim`); `techniqueIds: []` written back by `buildNewRecipeData`; `timestampMillis` without
the finite check.

#### `src/lib/utils/timestamps.ts` — new

```ts
/**
 * Firestore Timestamps as plain numbers, for code that compares or stores them.
 *
 * One helper for the whole app: anything with a `toMillis()` (a real Timestamp) gives its
 * milliseconds; null, undefined, a pending serverTimestamp() seen as null, a plain object
 * or a non-finite result give null. Never throws on unknown input.
 */
export function timestampMillis(value: unknown): number | null {
  const toMillis = (value as { toMillis?: unknown } | null | undefined)?.toMillis;
  if (typeof toMillis !== 'function') return null;
  const ms: unknown = toMillis.call(value);
  return typeof ms === 'number' && Number.isFinite(ms) ? ms : null;
}
```

#### `src/lib/utils/recipe-form-state.ts` — new

```ts
import { v4 as uuidv4 } from 'uuid';
import type { Ingredient, MacrosPerServing, Recipe, Season, Step } from '@/types';
import { getRecipeCategoryIds } from '@/lib/utils/recipe-categories';
import { inlineStepQuantityTokens } from '@/lib/utils/step-description';
import { DEFAULT_RECIPE_DIFFICULTY } from '@/lib/utils/constants';

/**
 * Recipe form state, as pure data and pure functions.
 *
 * The form keeps ONE object of this shape, built once per recipe id. It is never
 * re-synced from a refetch: a refetch that overwrote it is exactly how unsaved edits
 * were lost. Saving compares two of these objects — the one the form started from and
 * the one on screen — and writes only what differs (`buildRecipePatch`), so a value
 * written meanwhile by someone else (the nutrition estimate, another device) survives
 * unless the user changed that same field.
 *
 * Every value here is JSON-safe: the unsaved-changes draft stores it in sessionStorage.
 */

/** Name the form gives to ingredients saved without a section (round-trip artifact). */
export const DEFAULT_INGREDIENT_SECTION_NAME = 'Ingredienti';

/** Servings assumed when a recipe has none, as everywhere else in the app. */
const FALLBACK_SERVINGS = 4;

export interface IngredientSectionState {
  /** React key only, never persisted: sections are identified by name in storage. */
  id: string;
  name: string | null;
  ingredients: Ingredient[];
}

export interface RecipeFormState {
  title: string;
  description: string;
  servings: number;
  prepTime: number;
  cookTime: number;
  /** Strings, not numbers: '' means "no value" and must stay distinct from 0. */
  caloriesPerServing: string;
  servingWeightGrams: string;
  proteinGrams: string;
  carbsGrams: string;
  fatGrams: string;
  ingredientSections: IngredientSectionState[];
  steps: Step[];
  categoryIds: string[];
  seasons: Season[];
  notes: string;
  /**
   * Facts about the stored document that a difference of two states cannot see.
   * categoryId/season: legacy keys whose values were folded into categoryIds/seasons on
   * load; saving must write those arrays AND delete the legacy keys together, otherwise
   * an unchanged legacy category or season would be lost.
   * servingsMissing: the stored recipe has no servings ≥ 1 (absent, 0); the form shows
   * FALLBACK_SERVINGS, and the save writes it even when the user left it untouched.
   */
  legacyKeys: { categoryId: boolean; season: boolean; servingsMissing: boolean };
}

/** The persisted values the form produces, normalized. */
export interface RecipeFormFields {
  title: string;
  description: string;
  servings: number;
  prepTime: number;
  cookTime: number;
  totalTime: number;
  ingredients: Ingredient[];
  steps: Step[];
  categoryIds: string[];
  seasons: Season[];
  caloriesPerServing: number | null;
  servingWeightGrams: number | null;
  macrosPerServing: MacrosPerServing | null;
  notes: string;
}

export type NewRecipeData = Omit<Recipe, 'id' | 'userId' | 'createdAt' | 'updatedAt'>;

const SCALAR_FIELDS = ['title', 'description', 'servings', 'prepTime', 'cookTime', 'totalTime', 'notes'] as const;
const ARRAY_FIELDS = ['ingredients', 'steps'] as const;
const NUTRITION_FIELDS = ['caloriesPerServing', 'servingWeightGrams', 'macrosPerServing'] as const;

/**
 * Builds the form state from a stored recipe (edit) or from nothing (create).
 *
 * Ingredients are grouped by section in order of first appearance; ingredients without
 * a section go under "Ingredienti", shown first. Seasons read the legacy single
 * `season` when `seasons` is absent; categories go through getRecipeCategoryIds.
 * A stored duration that is not a whole number of minutes ≥ 1 (NaN included) becomes null.
 */
export function recipeToFormState(recipe?: Recipe): RecipeFormState {
  const sections: IngredientSectionState[] = [];
  const byName = new Map<string, IngredientSectionState>();
  for (const ingredient of recipe?.ingredients ?? []) {
    const name = ingredient.section || DEFAULT_INGREDIENT_SECTION_NAME;
    let section = byName.get(name);
    if (!section) {
      section = { id: uuidv4(), name, ingredients: [] };
      byName.set(name, section);
      sections.push(section);
    }
    section.ingredients.push(ingredient);
  }
  if (sections.length === 0) {
    sections.push({ id: uuidv4(), name: DEFAULT_INGREDIENT_SECTION_NAME, ingredients: [] });
  }
  const ordered = [
    ...sections.filter(section => section.name === DEFAULT_INGREDIENT_SECTION_NAME),
    ...sections.filter(section => section.name !== DEFAULT_INGREDIENT_SECTION_NAME),
  ];

  const macros = recipe?.macrosPerServing;
  return {
    title: recipe?.title ?? '',
    description: recipe?.description ?? '',
    servings: recipe?.servings || FALLBACK_SERVINGS,
    prepTime: recipe?.prepTime || 0,
    cookTime: recipe?.cookTime || 0,
    caloriesPerServing: recipe?.caloriesPerServing != null ? String(recipe.caloriesPerServing) : '',
    servingWeightGrams: recipe?.servingWeightGrams != null ? String(recipe.servingWeightGrams) : '',
    proteinGrams: macros != null ? String(macros.proteinGrams) : '',
    carbsGrams: macros != null ? String(macros.carbsGrams) : '',
    fatGrams: macros != null ? String(macros.fatGrams) : '',
    ingredientSections: ordered,
    steps: (recipe?.steps ?? []).map(step => ({ ...step, duration: wholeMinutesOrNull(step.duration) })),
    categoryIds: getRecipeCategoryIds(recipe ?? {}),
    seasons: recipe?.seasons ? recipe.seasons : recipe?.season ? [recipe.season] : [],
    notes: recipe?.notes ?? '',
    legacyKeys: {
      categoryId: recipe?.categoryId != null,
      season: recipe?.season != null,
      servingsMissing: recipe != null && !(typeof recipe.servings === 'number' && recipe.servings >= 1),
    },
  };
}

/**
 * The message that blocks the save, or null when the state can be saved.
 * Italian: shown as-is in a toast.
 */
export function validateRecipeFormState(state: RecipeFormState): string | null {
  if (state.title.trim() === '') {
    return 'Il titolo è obbligatorio';
  }
  if (!Number.isFinite(state.servings) || state.servings < 1) {
    return 'Indica almeno 1 porzione';
  }
  const filledMacros = [state.proteinGrams, state.carbsGrams, state.fatGrams]
    .filter(value => parseGrams(value, true) !== null).length;
  if (filledMacros > 0 && filledMacros < 3) {
    return 'Per i macronutrienti compila tutti e tre i campi (anche 0) oppure lasciali vuoti';
  }
  return null;
}

/**
 * The persisted values of a form state.
 *
 * - Ingredients: flattened in section order; name, quantity and section name trimmed; an
 *   empty section name is `null`. Ingredients without a name are dropped, and the step
 *   tokens that pointed at them become their text first (inlineStepQuantityTokens).
 * - Steps: blank ones dropped (after the inlining above), `order` renumbered 1..n,
 *   section trimmed (empty → null), `sectionOrder` recomputed as the rank of each
 *   section's first appearance (null for a step without section) — the form shows the
 *   steps as one list, so the order the user arranged is the order the detail shows.
 *   Duration: whole minutes ≥ 1, else null.
 * - Numbers: servings whole and ≥ 1; times whole and ≥ 0; kcal and weight > 0 or null;
 *   macros all three ≥ 0 or null. Values are rounded.
 */
export function formStateToRecipeFields(state: RecipeFormState): RecipeFormFields {
  const flat = state.ingredientSections.flatMap(section =>
    section.ingredients.map((ingredient): Ingredient => ({
      id: ingredient.id,
      name: ingredient.name.trim(),
      quantity: ingredient.quantity.trim(),
      section: trimmedOrNull(section.name),
    }))
  );
  const unnamed = flat.filter(ingredient => ingredient.name === '');
  const ingredients = flat.filter(ingredient => ingredient.name !== '');

  const keptSteps = inlineStepQuantityTokens(state.steps, unnamed)
    .filter(step => step.description.trim() !== '');
  const sectionRank = new Map<string, number>();
  const steps = keptSteps.map((step, index): Step => {
    const section = trimmedOrNull(step.section ?? null);
    if (section !== null && !sectionRank.has(section)) {
      sectionRank.set(section, sectionRank.size + 1);
    }
    return {
      id: step.id,
      order: index + 1,
      description: step.description,
      duration: wholeMinutesOrNull(step.duration),
      section,
      sectionOrder: section === null ? null : sectionRank.get(section)!,
    };
  });

  const servings = Number.isFinite(state.servings)
    ? Math.max(1, Math.round(state.servings))
    : FALLBACK_SERVINGS;
  const prepTime = wholeAtLeastZero(state.prepTime);
  const cookTime = wholeAtLeastZero(state.cookTime);

  const protein = parseGrams(state.proteinGrams, true);
  const carbs = parseGrams(state.carbsGrams, true);
  const fat = parseGrams(state.fatGrams, true);

  return {
    title: state.title.trim(),
    description: state.description.trim(),
    servings,
    prepTime,
    cookTime,
    totalTime: prepTime + cookTime,
    ingredients,
    steps,
    categoryIds: Array.from(new Set(state.categoryIds.filter(Boolean))),
    seasons: Array.from(new Set(state.seasons)),
    caloriesPerServing: parseGrams(state.caloriesPerServing, false),
    servingWeightGrams: parseGrams(state.servingWeightGrams, false),
    macrosPerServing:
      protein !== null && carbs !== null && fat !== null
        ? { proteinGrams: protein, carbsGrams: carbs, fatGrams: fat }
        : null,
    notes: state.notes.trim(),
  };
}

/**
 * The document of a recipe created from the form. The fields the form does not show get
 * their defaults (difficulty aligned with the other creation flows; tags empty);
 * techniqueIds is not written (nothing reads it; documents that have it keep it). Empty
 * seasons and missing nutrition are omitted, never undefined.
 */
export function buildNewRecipeData(state: RecipeFormState): NewRecipeData {
  const fields = formStateToRecipeFields(state);
  return {
    title: fields.title,
    description: fields.description,
    servings: fields.servings,
    prepTime: fields.prepTime,
    cookTime: fields.cookTime,
    totalTime: fields.totalTime,
    ingredients: fields.ingredients,
    steps: fields.steps,
    categoryIds: fields.categoryIds,
    difficulty: DEFAULT_RECIPE_DIFFICULTY,
    tags: [],
    source: { type: 'manual' },
    notes: fields.notes,
    ...(fields.seasons.length > 0 ? { seasons: fields.seasons } : {}),
    ...(fields.caloriesPerServing !== null ? { caloriesPerServing: fields.caloriesPerServing } : {}),
    ...(fields.servingWeightGrams !== null ? { servingWeightGrams: fields.servingWeightGrams } : {}),
    ...(fields.macrosPerServing !== null ? { macrosPerServing: fields.macrosPerServing } : {}),
  };
}

/**
 * The update of an edited recipe: only the fields whose persisted value differs between
 * the state the form started from and the current one. `ingredients` and `steps` are
 * written whole when anything in them changed. A field emptied by the user is deleted
 * with `del()` (deleteField, injected so this module needs no Firebase); a field that
 * was already empty is not written at all, so a value written meanwhile survives.
 * Legacy `categoryId` / `season` are deleted together with writing the arrays they were
 * folded into. A stored recipe without servings ≥ 1 gets the servings shown in the form
 * written even when unchanged. Fields the form does not show (difficulty, tags, techniqueIds, images,
 * source, aiSuggested) are never written.
 *
 * @returns An empty object when there is nothing to write
 */
export function buildRecipePatch(
  initial: RecipeFormState,
  current: RecipeFormState,
  del: () => unknown
): Record<string, unknown> {
  const before = formStateToRecipeFields(initial);
  const after = formStateToRecipeFields(current);
  const changed = new Set(changedRecipeFields(before, after));
  const patch: Record<string, unknown> = {};

  for (const key of [...SCALAR_FIELDS, ...ARRAY_FIELDS]) {
    if (changed.has(key)) patch[key] = after[key];
  }
  if (initial.legacyKeys.servingsMissing) {
    patch.servings = after.servings;
  }
  for (const key of NUTRITION_FIELDS) {
    if (changed.has(key)) patch[key] = after[key] === null ? del() : after[key];
  }
  if (changed.has('categoryIds') || initial.legacyKeys.categoryId) {
    patch.categoryIds = after.categoryIds;
  }
  if (initial.legacyKeys.categoryId) {
    patch.categoryId = del();
  }
  if (changed.has('seasons') || initial.legacyKeys.season) {
    patch.seasons = after.seasons.length > 0 ? after.seasons : del();
  }
  if (initial.legacyKeys.season) {
    patch.season = del();
  }
  return patch;
}

/** True when saving would change a persisted value the user can see in the form. */
export function isRecipeFormDirty(initial: RecipeFormState, current: RecipeFormState): boolean {
  return changedRecipeFields(formStateToRecipeFields(initial), formStateToRecipeFields(current)).length > 0;
}

/**
 * The value of the step "Durata (min)" input: whole minutes ≥ 1, or null for an empty,
 * unreadable or too small value. Never NaN (".5" used to become NaN and be saved).
 */
export function parseStepDurationInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  return wholeMinutesOrNull(Number(trimmed));
}

function changedRecipeFields(before: RecipeFormFields, after: RecipeFormFields): (keyof RecipeFormFields)[] {
  return (Object.keys(after) as (keyof RecipeFormFields)[]).filter(
    key => JSON.stringify(before[key]) !== JSON.stringify(after[key])
  );
}

function wholeMinutesOrNull(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const minutes = Math.round(value);
  return minutes >= 1 ? minutes : null;
}

function wholeAtLeastZero(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

/** kcal and weight: > 0; macros (allowZero): ≥ 0. Empty or unreadable → null. */
function parseGrams(value: string, allowZero: boolean): number | null {
  const n = Number(value);
  if (value.trim() === '' || !Number.isFinite(n)) return null;
  if (allowZero ? n < 0 : n <= 0) return null;
  const rounded = Math.round(n);
  // 0.3 kcal rounds to 0: "no value", never a stored 0 (0 kcal is unreachable by design).
  return !allowZero && rounded === 0 ? null : rounded;
}

function trimmedOrNull(value: string | null): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}
```

#### `src/lib/utils/recipe-draft.ts` — new

```ts
import type { Recipe } from '@/types';
import {
  isRecipeFormDirty,
  recipeToFormState,
  type RecipeFormState,
} from '@/lib/utils/recipe-form-state';
import { timestampMillis } from '@/lib/utils/timestamps';

/**
 * Unsaved recipe-form work, kept in sessionStorage (this tab only, gone when the tab
 * closes; never localStorage, never Firestore). One key per user and recipe:
 * `recipe-draft:{uid}:{recipeId|new}`. Restoring brings back BOTH states, the one the
 * form started from and the edited one, so the save still writes only what the user
 * changed, on top of whatever the document holds by then.
 */

export const RECIPE_DRAFT_PREFIX = 'recipe-draft:';
/**
 * Shape version of the stored draft. Bump it whenever RecipeFormState changes shape: a
 * draft written by an older shape is then discarded instead of restored.
 */
export const RECIPE_DRAFT_VERSION = 1;
/** A draft older than this is discarded on read and pruned at the next form mount. */
export const RECIPE_DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** Debounce of the draft write while typing; flushed on unmount, hidden tab, pagehide. */
export const RECIPE_DRAFT_DEBOUNCE_MS = 500;

export interface RecipeDraft {
  version: typeof RECIPE_DRAFT_VERSION;
  initial: RecipeFormState;
  current: RecipeFormState;
  /** updatedAt (ms) of the document the draft started from; null for a new recipe. */
  baseUpdatedAtMs: number | null;
  /** Date.now() of the last write. */
  savedAt: number;
}

/** What the form starts from. `restored` is non-null when a draft was brought back. */
export interface RecipeFormBoot {
  initial: RecipeFormState;
  current: RecipeFormState;
  baseUpdatedAtMs: number | null;
  restored: { stale: boolean } | null;
}

export type DraftStorage = Pick<Storage, 'length' | 'key' | 'getItem' | 'removeItem'>;

export function recipeDraftKey(uid: string, recipeId: string | null): string {
  return `${RECIPE_DRAFT_PREFIX}${uid}:${recipeId ?? 'new'}`;
}

/**
 * A stored draft, or null when absent, unreadable, of the wrong shape, or older than
 * RECIPE_DRAFT_MAX_AGE_MS. Never throws.
 */
export function parseRecipeDraft(raw: string | null, now: number): RecipeDraft | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  const { version, initial, current, baseUpdatedAtMs, savedAt } = value;
  if (version !== RECIPE_DRAFT_VERSION) return null;
  if (!isFormState(initial) || !isFormState(current)) return null;
  if (typeof savedAt !== 'number' || !Number.isFinite(savedAt)) return null;
  if (now - savedAt > RECIPE_DRAFT_MAX_AGE_MS) return null;
  if (baseUpdatedAtMs !== null && typeof baseUpdatedAtMs !== 'number') return null;
  return { version: RECIPE_DRAFT_VERSION, initial, current, baseUpdatedAtMs, savedAt };
}

/**
 * The form's starting point: the draft when there is one with real changes, else the
 * recipe (or an empty form). A restored edit draft is `stale` when the document's
 * updatedAt is no longer the one the draft started from. A draft whose content cannot be
 * normalized (a malformed row the shape check does not reach) is ignored, never thrown.
 */
export function bootRecipeForm(recipe: Recipe | undefined, draft: RecipeDraft | null): RecipeFormBoot {
  if (draft && isRestorableDraft(draft)) {
    return {
      initial: draft.initial,
      current: draft.current,
      baseUpdatedAtMs: draft.baseUpdatedAtMs,
      restored: { stale: recipe ? timestampMillis(recipe.updatedAt) !== draft.baseUpdatedAtMs : false },
    };
  }
  const fresh = recipeToFormState(recipe);
  return { initial: fresh, current: fresh, baseUpdatedAtMs: timestampMillis(recipe?.updatedAt), restored: null };
}

function isRestorableDraft(draft: RecipeDraft): boolean {
  try {
    return isRecipeFormDirty(draft.initial, draft.current);
  } catch {
    return false;
  }
}

/** Removes every recipe draft that is unreadable or expired. */
export function pruneRecipeDrafts(storage: DraftStorage, now: number): void {
  for (const key of draftKeys(storage)) {
    if (parseRecipeDraft(storage.getItem(key), now) === null) storage.removeItem(key);
  }
}

/** Removes every recipe draft (sign-out). */
export function clearRecipeDrafts(storage: DraftStorage): void {
  for (const key of draftKeys(storage)) storage.removeItem(key);
}

function draftKeys(storage: DraftStorage): string[] {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (key !== null && key.startsWith(RECIPE_DRAFT_PREFIX)) keys.push(key);
  }
  return keys;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Shape check of a stored RecipeFormState: every key with its JSON type. */
function isFormState(value: unknown): value is RecipeFormState {
  if (!isRecord(value)) return false;
  const strings = ['title', 'description', 'caloriesPerServing', 'servingWeightGrams', 'proteinGrams', 'carbsGrams', 'fatGrams', 'notes'];
  const numbers = ['servings', 'prepTime', 'cookTime'];
  const arrays = ['ingredientSections', 'steps', 'categoryIds', 'seasons'];
  if (!strings.every(key => typeof value[key] === 'string')) return false;
  if (!numbers.every(key => typeof value[key] === 'number')) return false;
  if (!arrays.every(key => Array.isArray(value[key]))) return false;
  const legacy = value.legacyKeys;
  return (
    isRecord(legacy) &&
    typeof legacy.categoryId === 'boolean' &&
    typeof legacy.season === 'boolean' &&
    typeof legacy.servingsMissing === 'boolean'
  );
}
```

#### `src/lib/utils/nutrition-estimate.ts` — appended (existing exports unchanged)

```ts
/** Tolerance when a new estimate must share the serving basis of a value already saved:
 *  kcal against the saved kcal, weight against the saved weight. Same ±30% as Atwater. */
export const SERVING_BASIS_TOLERANCE = 0.3;

/** The nutrition fields of a stored recipe, as read from the document. */
export interface StoredNutrition {
  caloriesPerServing?: number | null;
  servingWeightGrams?: number | null;
  macrosPerServing?: MacrosPerServing | null;
}

/** The fields an estimate may add to a recipe; absent = not written. */
export interface NutritionGaps {
  caloriesPerServing?: number;
  servingWeightGrams?: number;
  macrosPerServing?: MacrosPerServing;
}

/**
 * Which estimated values may fill the recipe's empty fields, given what it ALREADY has.
 *
 * Fill-the-gaps: a field with a value is never touched (it may be manual). A gap is
 * filled only when the new value is coherent with the values kept, because the three
 * are read together — kcal/100 g divides kcal by weight, Atwater compares macros with kcal:
 * - kcal: only if the recipe has no weight, or the estimate's weight is within
 *   SERVING_BASIS_TOLERANCE of it (same serving basis);
 * - weight: only if the recipe has no kcal, or the estimate's kcal is within
 *   SERVING_BASIS_TOLERANCE of them;
 * - macros: only if 4p+4c+9f is within MACRO_KCAL_TOLERANCE of the kcal the recipe will
 *   have (the saved ones, else the ones filled now); never when there are none.
 *
 * @returns The values to write; empty when nothing coherent is left to add
 */
export function selectNutritionGaps(current: StoredNutrition, estimate: DerivedNutrition): NutritionGaps {
  const gaps: NutritionGaps = {};
  const within = (value: number, reference: number, tolerance: number) =>
    Math.abs(value - reference) <= tolerance * reference;

  if (current.caloriesPerServing == null && estimate.caloriesPerServing != null) {
    const savedWeight = current.servingWeightGrams;
    if (
      savedWeight == null ||
      (estimate.servingWeightGrams != null &&
        within(estimate.servingWeightGrams, savedWeight, SERVING_BASIS_TOLERANCE))
    ) {
      gaps.caloriesPerServing = estimate.caloriesPerServing;
    }
  }

  if (current.servingWeightGrams == null && estimate.servingWeightGrams != null) {
    const savedKcal = current.caloriesPerServing;
    if (
      savedKcal == null ||
      (estimate.caloriesPerServing != null &&
        within(estimate.caloriesPerServing, savedKcal, SERVING_BASIS_TOLERANCE))
    ) {
      gaps.servingWeightGrams = estimate.servingWeightGrams;
    }
  }

  if (current.macrosPerServing == null && estimate.macrosPerServing != null) {
    const referenceKcal = current.caloriesPerServing ?? gaps.caloriesPerServing;
    const { proteinGrams, carbsGrams, fatGrams } = estimate.macrosPerServing;
    if (
      referenceKcal != null &&
      within(4 * proteinGrams + 4 * carbsGrams + 9 * fatGrams, referenceKcal, MACRO_KCAL_TOLERANCE)
    ) {
      gaps.macrosPerServing = estimate.macrosPerServing;
    }
  }

  return gaps;
}
```

#### `src/lib/utils/constants.ts` — appended

```ts
// Difficulty written by every flow that creates a recipe (form, AI assistant, planner).
// No screen shows or edits it yet; one default keeps the stored value consistent until
// a redesign gives it a control.
export const DEFAULT_RECIPE_DIFFICULTY = 'media' as const;
```

#### `src/lib/utils/ingredient-aggregator.ts` — `buildContributions` (84-144)

First line inside both loops (`for (const ing of base.ingredients)` at 105, `for (const ing of
variantRecipe.ingredients)` at 129): `if (ing.name.trim() === '') continue;` with the comment «A nameless
row (saved by the form before blank rows were dropped) would become one nameless list entry.» Legacy
`servingsPlanned == null` path otherwise untouched (byte-for-byte invariant).

#### `src/lib/utils/shopping-state.ts` — `upsertAdHocRecipeGroup` (spec 07)

The filter becomes `.filter(ingredient => ingredient.name.trim() !== '' && !isTrivialIngredient(ingredient.name))`;
the doc comment adds «nor nameless rows».

#### Creation builders of other specs
- `buildRecipeDataFromPreview` (`src/lib/utils/ai-assistant-state.ts`, spec 04): `difficulty: 'media'` →
  `difficulty: DEFAULT_RECIPE_DIFFICULTY`.
- `buildPlannerRecipeData` (`src/lib/utils/meal-plan-slots.ts`, spec 09): adds `difficulty:
  DEFAULT_RECIPE_DIFFICULTY` after `notes`.
- Same file, spec 08's private (not exported) `function timestampMillis(value: unknown): number | null`
  above `compareMillisDesc` is deleted and replaced by `import { timestampMillis } from
  '@/lib/utils/timestamps';`. Same signature; the shared one also returns `null` for a non-finite
  `toMillis()` result, which `compareMillisDesc` already ranks last. 08's `sortWeekPlansCanonical` and
  `pickCanonicalWeekPlan` tests stay as they are and green.

### 4.3 Data layer — `src/lib/firebase/firestore.ts`
`runTransaction` joins the import list (1-14); `selectNutritionGaps` and `RecipeNutritionEstimate` imported.

```ts
/**
 * Writes the nutrition estimate into the recipe's EMPTY fields, deciding on the document
 * as it is at write time (not on the snapshot the estimate started from): a value saved
 * meanwhile — by hand in the form, or by another estimate — is never overwritten, and a
 * gap is filled only when coherent with the values kept (selectNutritionGaps). Per-serving
 * values only hold for the servings they were computed for: when the stored servings are
 * no longer `basis.servings`, nothing is written.
 *
 * @returns 'already-filled' when the document has no empty field; 'stale' when its servings
 *          changed since the estimate was requested; otherwise the fields written (empty
 *          object: nothing coherent to add, nothing written)
 * @throws when the recipe no longer exists, the rules refuse the read, or the client is
 *         offline (a transaction needs the server)
 */
export async function fillRecipeGaps(
  recipeId: string,
  estimate: RecipeNutritionEstimate,
  basis: { servings: number }
): Promise<Partial<Recipe> | 'already-filled' | 'stale'> {
  const ref = doc(db, 'recipes', recipeId);
  return runTransaction(db, async transaction => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error('Ricetta non trovata');
    const current = snapshot.data() as Recipe;
    if (
      current.caloriesPerServing != null &&
      current.servingWeightGrams != null &&
      current.macrosPerServing != null
    ) {
      return 'already-filled';
    }
    if ((current.servings ?? 0) !== basis.servings) {
      return 'stale';
    }
    const gaps = selectNutritionGaps(current, estimate);
    if (Object.keys(gaps).length > 0) {
      transaction.update(ref, { ...gaps, updatedAt: serverTimestamp() });
    }
    return gaps;
  });
}
```
The doc comment of `updateRecipe` (113-124) gains: «Writes exactly the keys given: callers that edit a
recipe build them with buildRecipePatch, never by copying a loaded recipe.»

### 4.4 Hooks

#### `src/lib/hooks/useRecipeDraft.ts` — new (client)

```ts
'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { RecipeFormState } from '@/lib/utils/recipe-form-state';
import {
  RECIPE_DRAFT_DEBOUNCE_MS,
  RECIPE_DRAFT_VERSION,
  parseRecipeDraft,
  pruneRecipeDrafts,
  type RecipeDraft,
} from '@/lib/utils/recipe-draft';

/** The stored draft for this key, or null (server render, storage unavailable, none, expired). */
export function readRecipeDraft(storageKey: string): RecipeDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    return parseRecipeDraft(window.sessionStorage.getItem(storageKey), Date.now());
  } catch {
    return null;
  }
}

/**
 * Keeps the recipe form's unsaved work in sessionStorage and asks the browser before the
 * tab closes while there is some. Writes are debounced and flushed on unmount, hidden tab
 * and pagehide (same scheme as the shopping list). `clear()` ends the draft for good: call
 * it after a successful save, BEFORE navigating, and after a confirmed exit — otherwise
 * the unmount flush would write the draft back.
 *
 * The browser's own beforeunload prompt is a documented exception to «never confirm()»:
 * the page cannot style or replace it.
 */
export function useRecipeDraft(
  storageKey: string,
  initial: RecipeFormState,
  current: RecipeFormState,
  isDirty: boolean,
  baseUpdatedAtMs: number | null
): { clear: () => void } {
  const latest = useRef({ initial, current, isDirty, baseUpdatedAtMs });
  latest.current = { initial, current, isDirty, baseUpdatedAtMs };
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closed = useRef(false);

  const write = useCallback(() => {
    timer.current = null;
    if (closed.current) return;
    const state = latest.current;
    try {
      if (!state.isDirty) {
        window.sessionStorage.removeItem(storageKey);
        return;
      }
      const draft: RecipeDraft = {
        version: RECIPE_DRAFT_VERSION,
        initial: state.initial,
        current: state.current,
        baseUpdatedAtMs: state.baseUpdatedAtMs,
        savedAt: Date.now(),
      };
      window.sessionStorage.setItem(storageKey, JSON.stringify(draft));
    } catch {
      // Quota or private mode: the exit confirmation still guards the work.
    }
  }, [storageKey]);

  const flush = useCallback(() => {
    if (timer.current === null) return;
    clearTimeout(timer.current);
    write();
  }, [write]);

  useEffect(() => {
    try {
      pruneRecipeDrafts(window.sessionStorage, Date.now());
    } catch {
      // Storage unavailable: nothing to prune.
    }
  }, []);

  useEffect(() => {
    if (closed.current) return;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(write, RECIPE_DRAFT_DEBOUNCE_MS);
  }, [current, isDirty, write]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      flush();
    };
  }, [flush]);

  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (closed.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  const clear = useCallback(() => {
    closed.current = true;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    try {
      window.sessionStorage.removeItem(storageKey);
    } catch {
      // Nothing stored.
    }
  }, [storageKey]);

  return { clear };
}
```

#### `src/lib/hooks/useEstimateNutrition.ts` — rewritten on 03's version

Base: 03's hook (servings guard returning the `'servings'` outcome with its toast, `requestNutritionEstimate`
which throws `AiStreamError`, `onError` showing the server's Italian message). The guard, its toast and
`onError` keep 03's behaviour; 03's `{ updates, reason }` result becomes the `EstimateOutcome` union below;
what changes is the key, the write and the outcomes. Final signature `useEstimateNutrition(recipeId: string)`;
`mutate(recipe: Recipe)` unchanged.

```ts
export function estimateNutritionMutationKey(recipeId: string) {
  return ['estimateNutrition', recipeId] as const;
}

type EstimateOutcome =
  | { kind: 'servings' }
  | { kind: 'vague' }
  | { kind: 'already-filled' }
  | { kind: 'stale' }
  | { kind: 'nothing-usable' }
  | { kind: 'filled'; updates: Partial<Recipe> };

export function useEstimateNutrition(recipeId: string) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  // Keyed per recipe so a remounted detail page sees an estimate still running,
  // instead of offering a second concurrent AI call.
  const mutationKey = estimateNutritionMutationKey(recipeId);
  const isEstimating = useIsMutating({ mutationKey }) > 0;

  const mutation = useMutation({
    mutationKey,
    mutationFn: async (recipe: Recipe): Promise<EstimateOutcome> => {
      if (!user) throw new Error('Autenticazione richiesta');
      if (!recipe.servings) return { kind: 'servings' };
      // Throws AiStreamError on any failure (03): only a successful answer reaches below.
      const estimate = await requestNutritionEstimate(recipe.title, recipe.ingredients, recipe.servings);
      if (
        estimate.caloriesPerServing == null &&
        estimate.servingWeightGrams == null &&
        estimate.macrosPerServing == null
      ) {
        return { kind: 'vague' };
      }
      const result = await fillRecipeGaps(recipe.id, estimate, { servings: recipe.servings });
      if (result === 'already-filled') return { kind: 'already-filled' };
      if (result === 'stale') return { kind: 'stale' };
      if (Object.keys(result).length === 0) return { kind: 'nothing-usable' };
      return { kind: 'filled', updates: result };
    },
    onSuccess: outcome => {
      if (!user) return;
      if (outcome.kind === 'servings') {
        toast('Imposta il numero di porzioni della ricetta per stimare i valori nutrizionali.', { icon: 'ℹ️' });
        return;
      }
      if (outcome.kind === 'vague') {
        toast('Ingredienti troppo vaghi per una stima affidabile. Puoi inserire i valori a mano in modifica.', { icon: 'ℹ️' });
        return;
      }
      // 'already-filled' and 'stale' too: the document changed elsewhere, the cache is behind it.
      queryClient.invalidateQueries({ queryKey: ['recipe', recipeId, user.uid] });
      queryClient.invalidateQueries({ queryKey: recipesQueryKey(user.uid) });
      if (outcome.kind === 'already-filled') {
        toast('I valori nutrizionali erano già stati inseriti nel frattempo.', { icon: 'ℹ️' });
      } else if (outcome.kind === 'stale') {
        toast('La ricetta è cambiata durante la stima: riprova.', { icon: 'ℹ️' });
      } else if (outcome.kind === 'nothing-usable') {
        toast('Nessun valore aggiunto: la stima non copre i campi mancanti o non è coerente con quelli già salvati. Puoi inserirli a mano in modifica.', { icon: 'ℹ️' });
      } else {
        toast.success(
          outcome.updates.caloriesPerServing != null
            ? `Stima: ${outcome.updates.caloriesPerServing} kcal a porzione`
            : 'Valori nutrizionali stimati'
        );
      }
    },
    onError: error => {
      toast.error(
        error instanceof AiStreamError ? error.message : 'Impossibile stimare i valori nutrizionali in questo momento.'
      );
    },
  });

  return { ...mutation, isEstimating };
}
```
The servings toast text and the `onError` expression are 03's, verbatim. Imports: `useIsMutating` joins
`@tanstack/react-query`; `fillRecipeGaps` replaces `updateRecipe` from `@/lib/firebase/firestore`;
`requestNutritionEstimate` and `AiStreamError` stay as 03 imports them. Header comment 11-26 rewritten:
fill-the-gaps decided **in a transaction on the document** (never the click snapshot); coherence rule in one
sentence; nothing written when the servings changed meanwhile; «Accepted consequence» becomes «an estimate
goes stale when ingredients or servings change; to refresh it, clear all three groups in the form, then
estimate: a partial clear only gets values coherent with the ones kept».

### 4.5 Components

#### `src/components/recipe/recipe-form.tsx`
- Imports: drop `useEffect`, `getRecipeCategoryIds`, `uuidv4` stays (new sections/rows); add `useRef`,
  `History` (lucide), `StatusBanner`, `ConfirmDialog`, the pure functions, `useRecipeDraft`,
  `readRecipeDraft`, `recipeDraftKey`, `bootRecipeForm`, and `timestampMillis` from `@/lib/utils/timestamps`.
- `interface IngredientSection` (51-55) deleted → `IngredientSectionState`.
- State 62-116 and the effect 226-284 (comment included) replaced by:

```tsx
  // CHECKLIST: mount only with a signed-in user and, in edit, with the recipe already loaded and
  // key={recipe.id}. The state is built ONCE here and never re-synced from a refetch.
  const draftKey = recipeDraftKey(user?.uid ?? '', recipe?.id ?? null);
  const [boot] = useState(() => bootRecipeForm(recipe, readRecipeDraft(draftKey)));
  const initialRef = useRef(boot.initial);
  const baseUpdatedAtRef = useRef(boot.baseUpdatedAtMs);
  const [form, setForm] = useState<RecipeFormState>(boot.current);
  const [restored, setRestored] = useState(boot.restored);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const isDirty = isRecipeFormDirty(initialRef.current, form);
  const draft = useRecipeDraft(draftKey, initialRef.current, form, isDirty, baseUpdatedAtRef.current);
  const setField = <K extends keyof RecipeFormState>(key: K, value: RecipeFormState[K]) =>
    setForm(state => ({ ...state, [key]: value }));
```
  `loading`, `stepIngredientSelections`, the two summaries stay separate `useState`s (UI only, not saved).
- Every updater works on `form` through `setForm(state => …)`: sections and ingredients on
  `state.ingredientSections`, steps on `state.steps`. The spec-11 removals (`removeSection`,
  `removeIngredientFromSection`) become ONE `setForm` that filters the section/ingredient and applies
  `inlineStepQuantityTokens(state.steps, removed)` in the same update.
- `servings`/`prepTime`/`cookTime` inputs: `setField('servings', Number(e.target.value))`, etc.; nutrition
  inputs `setField('caloriesPerServing', e.target.value)`, etc.
- Duration input (864-867): `updateStep(step.id, 'duration', parseStepDurationInput(e.target.value))`.
- Step preview (783-788): `form.servings || 0` kept — original and target are equal, `scaleQuantity`
  returns the text unchanged (`ingredient-scaler.ts:35`).
- New «Note» block after «Preparazione»: `<label htmlFor="recipe-notes">Note</label>` and a `<textarea
  id="recipe-notes" rows={4} placeholder="Consigli, varianti, attrezzature…">` with the classes of the
  description textarea (548-555: `bg-background text-foreground placeholder:text-muted-foreground`).
- Restored-draft banner, first child of the form:

```tsx
      {restored && (
        <StatusBanner
          icon={<History className="h-5 w-5" />}
          title="Modifiche non salvate ripristinate"
          description={
            restored.stale
              ? 'Le avevi lasciate senza salvare. Nel frattempo la ricetta è cambiata: salvando, si applicano solo i campi che hai modificato.'
              : 'Le avevi lasciate senza salvare: sono di nuovo qui.'
          }
          action={<Button type="button" variant="outline" size="sm" onClick={handleDiscardDraft}>Scarta</Button>}
        />
      )}
```
  `handleDiscardDraft`: `const fresh = recipeToFormState(recipe); initialRef.current = fresh;
  baseUpdatedAtRef.current = timestampMillis(recipe?.updatedAt); setForm(fresh); setRestored(null);` — the
  draft effect then removes the stored item (not dirty).
- `handleSubmit` (400-531):

```tsx
    e.preventDefault();
    if (!user) return;
    const problem = validateRecipeFormState(form);
    if (problem) {
      toast.error(problem);
      return;
    }
    setLoading(true);
    try {
      let recipeId = recipe?.id;
      if (mode === 'create') {
        recipeId = await createRecipe(user.uid, buildNewRecipeData(form));
      } else if (recipeId) {
        // Only what the user changed: a value written meanwhile (estimate, other device) survives.
        const patch = buildRecipePatch(initialRef.current, form, deleteField);
        if (Object.keys(patch).length > 0) {
          await updateRecipe(recipeId, patch as unknown as Partial<Recipe>);
        }
      }
      draft.clear(); // before navigating: the unmount flush must not write the draft back
      // invalidations unchanged (recipes list, ['recipe', id, uid], ['shoppingList', uid] from 07)
      router.push(`/ricette/${recipeId}`);
    } catch { /* unchanged toast; the draft stays */ } finally { setLoading(false); }
```
- `leaveForm()`: `if (window.history.length > 1) router.back(); else router.push(recipe ? '/ricette/' + recipe.id :
  '/ricette');` (a tab opened on the edit URL has no entry to go back to).
- «Annulla» (974): `onClick={() => (isDirty ? setConfirmLeaveOpen(true) : leaveForm())}` plus

```tsx
      <ConfirmDialog
        open={confirmLeaveOpen}
        onOpenChange={setConfirmLeaveOpen}
        title="Uscire senza salvare?"
        description="Le modifiche fatte in questo modulo andranno perse."
        confirmLabel="Esci senza salvare"
        cancelLabel="Continua a modificare"
        onConfirm={() => {
          draft.clear();
          setConfirmLeaveOpen(false);
          leaveForm();
        }}
      />
```
- Header comment 27-44: DATA FLOW becomes «Load once (recipeToFormState / restored draft) → edit one state
  object → save: buildNewRecipeData (create) or buildRecipePatch (edit, differences only)».

#### `src/components/recipe/recipe-detail.tsx`
- 32: `const estimateNutrition = useEstimateNutrition(recipe.id);` (no other React Query import enters the
  component).
- 161, 165, 196, 200: `estimateNutrition.isPending` → `estimateNutrition.isEstimating`.
- 122: `{recipe.servings != null && recipe.servings > 0 && (`.

### 4.6 Pages
- `src/app/(dashboard)/ricette/[id]/edit/page.tsx`: 32 → `if (error && !recipe)`; 43 → `<RecipeForm
  key={recipe.id} mode="edit" recipe={recipe} />`; comment above 32: «A failed background refetch keeps
  `data`: the form stays mounted with the user's work».
- `ricette/new/page.tsx`: unchanged (one mount, key `new`).

### 4.7 Other surfaces
- `src/lib/context/auth-context.tsx` (as 13 leaves it; 13 does not change `signOut`): new import
  `import { clearRecipeDrafts } from '@/lib/utils/recipe-draft';`; `signOut` (doc comment and body, 157-163
  today) becomes, whole:

```tsx
  /**
   * Sign out current user.
   * User state cleared automatically via onAuthStateChanged listener.
   * Device-local work tied to the account leaves first: the recipe-form drafts of this tab.
   * No confirmation here: a control that can drop unsaved work asks BEFORE calling signOut
   * (the header's «Logout»).
   */
  const signOut = async () => {
    try {
      clearRecipeDrafts(window.sessionStorage);
    } catch {
      // Storage unavailable (private mode, blocked): no draft can exist.
    }
    await firebaseSignOut(auth);
  };
```
  This body is the starting point of spec 29, which adds `clearShoppingCheckLogs();` between the
  `try/catch` and `await firebaseSignOut(auth)`; the D68 confirmation stays in the exit controls (04).
- `e2e/support/backend.ts`: `seedRecipe`'s argument gains `extra?: Record<string, unknown>`, applied last:
  a key with a value overrides the default (e.g. `steps`, `seasons`, legacy `season`/`categoryId`,
  nutrition); a key whose value is `null` is removed from the seeded document (`{ seasons: null,
  categoryIds: null, season: 'inverno', categoryId }` gives a legacy recipe without arrays — the defaults
  `categoryIds: []` and `seasons: ['tutte_stagioni']` at :120-121 would otherwise stay). No test seeds a
  top-level `null` on a recipe; new
  `seedCategory(user: TestUser, name: string): Promise<string>` (owner, `order: 0`, `isDefault: false`,
  `color` from the palette, `createdAt`).
- No route, rule, index or environment change.

### 4.8 Indirect readers (same data elsewhere)
- `recipe-detail.tsx` notes (260-263), kcal/100 g (45-50), seasons fallback (76): read the new values, no
  change. `ricette/page.tsx` season filter and counts, `RecipePickerPanel`, `meal-plan-shuffle.ts`
  `matchesSeason`: an emptied season set is now absent, read as a recipe never seasoned — «Tutte le
  stagioni» under every season filter (D65; spec 17 aligns every reader on it).
- `techniqueIds`: no reader in `src` (grep at de6e64a); the fixtures that set it
  (`ingredient-aggregator.test.ts:214`, `meal-plan-calories.test.ts:17`, `meal-plan-shuffle.test.ts:14`) keep
  compiling against the optional field. The `types/index.ts:384` comment is 13's.
- `orderedSectionNamesFromSteps` (`section-assignments.ts:232-247`), `StepsListCollapsible`,
  `cooking/page.tsx`: consistent `sectionOrder` after a form save; `steps-list-collapsible.test.tsx:20` (mixed
  case) stays green — it is legacy data, not rewritten.
- `buildContributions` and `upsertAdHocRecipeGroup`: blank-name guard (4.2). `pantry-deduction.ts:65` gets
  no blank name from new saves; a legacy one matches nothing (`canonicalIngredientKey('')` is `''`): no row.
- `cooking_sessions` keep ingredient/step ids only (`types/index.ts:317-333`): dropping blank rows or
  renumbering `order` breaks no session.
- `computeWeekNutrition` / `computeDayNutrition`: receive only coherent kcal/macros from now on.
- `useMealPlanner.ts:644` copies `recipe.notes ?? ''`: unchanged.

## 5. Constraints and traps

- **«Never persist `undefined`»** (CLAUDE.md Firebase). Here: every step carries `section`, `sectionOrder`,
  `duration` as value or `null`; `buildNewRecipeData` omits empty seasons and missing nutrition.
- **«Optional numeric field as string; empty → `deleteField()`»** (AGENTS.md:99). Here: delete only when the
  initial value was `!= null`; the gate is `!= null`, never truthiness (`fatGrams: 0`).
- **`deleteField()` cast** (AGENTS.md:290). Here: `buildRecipePatch` takes `del` injected and returns
  `Record<string, unknown>`; the form casts once (`as unknown as Partial<Recipe>`).
- **«React Query + useEffect init»** (AGENTS.md:58) and «useState prop → sync useEffect» (:34). Here: no
  effect at all; the edit page remounts on id via `key`. Row :34 is wrong for forms and is rewritten.
- **`retry: false`** (`providers.tsx:28`). Here: `error && data` is a live state; the edit page checks
  `!recipe` too.
- **Debounced persistence must flush** (AGENTS.md:47-48). Here: the draft flushes on unmount, hidden, pagehide;
  `clear()` must run before `router.push`, or the flush resurrects the draft.
- **`ConfirmDialog`, never `confirm()`** (AGENTS.md:85). Here: «Annulla» uses it; `beforeunload` is the
  browser's prompt (exception written by 04, extended to the form).
- **Native textarea colors** (AGENTS.md §6). Here: the «Note» textarea carries `bg-background
  text-foreground placeholder:text-muted-foreground`.
- **Sections in order of first appearance; `Ingredienti` artifact decided** (AGENTS.md:107-108, :288). Here:
  `sectionOrder` is recomputed from first appearance; the `Ingredienti` round trip is unchanged.
- **Step ordering renormalized 1..n** (AGENTS.md:284). Here: renumbered after blank steps are dropped.
- **Legacy invariant of the shopping list** (CLAUDE.md Family plan). Here: the guard skips a row before
  any scaling; a `servingsPlanned == null` slot still never enters `scaleQuantity()`.
- **Fill-the-gaps** (CLAUDE.md Nutrition) and **Atwater «before persisting»** (AGENTS.md:102). Here: both
  decided inside the transaction on the stored values, together with the servings basis.
- **Target ES2017, no lookbehind** (`tsconfig.json:3`). Here: none used.
- **Users are owner-only; drafts private.** Here: key includes the uid; sessionStorage dies with the tab;
  cleared at sign-out, inside `signOut` and before `firebaseSignOut` (a throw from storage never blocks the
  sign-out).
- **Confirmation before signing out lives in the exit control** (D68, 04's header). Here: `signOut` never
  asks; a later spec that adds device-local cleanup (29) appends to this body, it does not rewrite it.
- **One helper per concept.** Here: `timestampMillis` lives only in `src/lib/utils/timestamps.ts`; 08's
  private copy in `meal-plan-slots.ts` gives way to the import, and 25 imports it instead of defining one.
- **A type field made optional** (`techniqueIds?`). Here: no reader exists, so no `?? []` is needed anywhere;
  a future reader must treat it as absent on recipes created from the form.
- **Safari iOS ignores `beforeunload`.** Here: the draft is the guard there; stated in the guide.
- **Touch: no hover-only controls.** Here: the banner's «Scarta» and the dialog buttons are always visible.

## 6. Tests

Jest, pure:
- `src/lib/utils/recipe-form-state.test.ts` (new): unchanged → `{}` and not dirty (red if `del()` is written
  for every empty nutrition field); title-only → `{ title }` on a recipe without nutrition (red with the old
  unconditional deletes); emptied kcal/weight/macros → three deletes, `fatGrams: 0` kept (red with a truthy
  gate); emptied seasons → `seasons: del` (red with the old omit-on-empty); legacy `season` → `seasons:
  ['inverno']` + `season: del` (red if the arrays are written only on change); legacy `categoryId` →
  `categoryIds: [id]` + `categoryId: del`, not dirty (same mutation); blank ingredient dropped and its token
  inlined as «50 g» (red if the inlining is skipped); blank step dropped and `order` 1..n (red without the
  filter); moved steps → `sectionOrder` 1,2 in the new order and `null` for no section (red if `sectionOrder`
  is copied); `NaN` stored duration loads as `null` and is no change (red if durations are copied raw);
  `parseStepDurationInput` `''`/`'0'`/`'-3'`/`'abc'`/`'.4'` → null, `'.5'` → 1, `'1.6'` → 2 (red with
  `parseInt`); notes edited/cleared/absent (red if `notes` is missing from the scalar list);
  «should write the shown 4 servings over a stored 0 on a title-only save» (stored `servings: 0` and absent →
  patch `{ title, servings: 4 }`; red if the `servingsMissing` write is removed, seen red in the prototype);
  `validateRecipeFormState` three messages (red if a check is removed); `buildNewRecipeData` → `difficulty
  'media'`, `tags: []`, no `techniqueIds` key, no `images`, no `seasons`, `caloriesPerServing: '0.3'`
  omitted, no `undefined` value (red with `'facile'`, with `images: []` or with `techniqueIds: []` written
  back, the last seen red in the prototype); null section loads as `Ingredienti`, first (red if the
  partition is dropped).
- `src/lib/utils/timestamps.test.ts` (new): `{ toMillis: () => 1234 }` → 1234; a class instance with a
  `toMillis` method → its value; `null`, `undefined`, `{ seconds: 1, nanoseconds: 0 }`, a string → `null`;
  `toMillis` returning `NaN` → `null` (red without the finite check, seen red in the prototype).
- `src/lib/utils/recipe-draft.test.ts` (new): key format; round trip; expired, corrupt, wrong-shape → null
  (red if the age check goes); `version` 2 or absent → null (red if the version check goes, seen red in the
  prototype); a draft with a nameless ingredient object → `bootRecipeForm` returns the recipe with
  `restored: null` (red without the try/catch: `TypeError` on `trim`, seen red in the prototype); `bootRecipeForm` restores, flags `stale` on a different `updatedAt`, ignores a
  no-change draft (red if the dirty check goes); after a stale restore the patch is only the user's field;
  `pruneRecipeDrafts` keeps a valid draft and foreign keys (red if it removes by prefix only);
  `clearRecipeDrafts` removes drafts only.
- `src/lib/utils/nutrition-estimate.test.ts` (extended, `selectNutritionGaps`): empty recipe takes all; a
  saved value never overwritten; case A and case B → `{}` (red if the basis or Atwater check is removed);
  manual kcal 450 + coherent estimate → weight and macros; kcal skipped for basis takes the macros with it
  (red if the macro reference falls back to the estimate's kcal).
- `src/lib/utils/ingredient-aggregator.test.ts` (extended): base and variant recipes with a `' '` ingredient
  → no contribution with an empty name (red without the guard, seen red in the prototype); the legacy
  quantities test at :267-300 unchanged.
- `src/lib/utils/shopping-state.test.ts` (extended): `upsertAdHocRecipeGroup` drops a nameless row (red
  without the filter).
- `src/lib/utils/ai-assistant-state.test.ts` and `src/lib/utils/meal-plan-slots.test.ts` (extended): the
  built document has `difficulty: 'media'` (red if the planner builder omits it). 08's ranking cases in
  `meal-plan-slots.test.ts` run unchanged on the imported `timestampMillis`.

Jest, auth — `src/lib/context/auth-context.test.tsx` (from 13, extended; 13's mocks stay, `firebase/auth`'s
`signOut` mock is the one 13 declares): «should remove the recipe drafts before signing out» — jsdom
`sessionStorage` seeded with `recipe-draft:u1:new` and `altro`; the probe calls `signOut()`; the
`firebase/auth` `signOut` mock, when called, records `sessionStorage.getItem('recipe-draft:u1:new')`.
Assertions: recorded value `null`, `altro` still there, the mock called once. Red if the clear is removed,
or moved after `await firebaseSignOut(auth)` (the recorded value is the draft). 29 later extends this test
file with its own case on the body written here.

Jest, Firestore boundary — `src/lib/firebase/firestore.test.ts` (from 12, extended): 12's
`jest.mock('./config', () => ({ db: {} }))` stays; 12's `firebase/firestore` factory gains `runTransaction`
(calls the callback with a fake `{ get, update }` and returns its result) and `serverTimestamp`; 12's cases
stay. New cases: document with kcal saved between click and write → no `update` of kcal (red if the gate
reads anything but `transaction.get`); complete document → `'already-filled'` and no `update`; empty document
with `servings: 4`, basis 4 → one `update` with the three fields and `updatedAt`; same document with
`servings: 8`, basis 4 → `'stale'` and no `update` (red without the basis check); missing document →
rejects.

Jest, hooks (`renderHook`, `@testing-library/react`):
- `src/lib/hooks/useRecipeDraft.test.ts` (new, fake timers, jsdom `sessionStorage`): dirty → written after
  500 ms, not before (red without the debounce); back to clean → key removed; `pagehide` and unmount flush a
  pending write (red if the flush is dropped); after `clear()` an unmount writes nothing (red if `closed` is
  not checked); a `beforeunload` event is prevented only while dirty (red if the listener is unconditional).
- `src/lib/hooks/useEstimateNutrition.test.tsx` (from 03, extended): 03's mocks stay (`useAuth`,
  `requestNutritionEstimate`, `react-hot-toast`), `updateRecipe` is replaced by `fillRecipeGaps` in the
  `@/lib/firebase/firestore` mock; real `QueryClient`. 03's three cases stay (refusal → server message,
  servings guard, all-null → «vaghi»). Added: `fillRecipeGaps` resolving `'already-filled'`, `'stale'` and
  `{}` → their three toasts, never the «vaghi» one (red if those outcomes fall through to «vaghi»);
  `fillRecipeGaps` called with `{ servings: 4 }` for a 4-serving recipe (red if the basis is not passed);
  «should report a running estimate to a remounted detail»: start a mutation with a never-resolving
  `requestNutritionEstimate`, unmount, a second `renderHook(() => useEstimateNutrition('r1'))` reports
  `isEstimating` true (red without `mutationKey`).

Jest, components:
- `src/components/recipe/recipe-form.test.tsx` (new). Mocks: `next/navigation`, `@/lib/hooks/useAuth`,
  `./category-selector` (`CategorySelector`), `@/lib/firebase/firestore` (`createRecipe`, `updateRecipe` as
  `jest.fn()`), `@/lib/hooks/useRecipes` (`recipesQueryKey: (uid) => ['recipes', uid]`) and
  `@/lib/firebase/client-auth` (`getFirebaseAuthHeader`, reached through `recipe-parser`). Reason: those
  modules import `@/lib/firebase/config`, which calls `getAuth(app)` on import (`config.ts:15-17`); under
  Jest `next/jest` loads no `.env.local` (test mode), the API key is undefined and `getAuth` throws
  `auth/invalid-api-key` before the first case. `QueryClientProvider` around the form. «should keep an added ingredient when the recipe prop is refetched»: render
  with a recipe, add «zucchero», `rerender` with a copy carrying a new `updatedAt` object → «zucchero» still
  in the inputs (red with the old `useEffect([recipe])`). «should restore a stored draft with the banner»:
  seed `sessionStorage` → banner title and restored title visible; «Scarta» → fields back to the recipe and
  key removed (red if `bootRecipeForm` is bypassed).
- `src/app/(dashboard)/ricette/[id]/edit/page.test.tsx` (new): `useQuery`, `RecipeForm`, `next/navigation`
  (`useParams`), `@/lib/hooks/useAuth` and `@/lib/firebase/firestore` mocked (same reason); `{ data,
  error, isLoading: false }` → the form stub renders (red with `if (error)`); `{ data: undefined, error }` →
  «Errore nel caricamento della ricetta.».
- `src/components/recipe/recipe-detail.test.tsx` (from 07, changed): its `useEstimateNutrition` mock returns
  `isEstimating: false` too; 07's three cases unchanged. Not a new assertion: the field keeps 07's tests
  compiling against the new return type.

E2E — `e2e/auth-recipes.spec.ts` (extended; owner `cuoco`; seeds through `seedRecipe(…, { extra })` and
`seedCategory`; assertions on Firestore through `db`, polled):
1. `should delete emptied nutrition fields and seasons on save` — «Torta fenicottero» with kcal 410,
   weight 120, macros 8/60/14, seasons `['estate']`; clear the five fields, toggle «Estate», save → none of
   `caloriesPerServing`, `servingWeightGrams`, `macrosPerServing`, `seasons`, `season` in the document. Red
   with the old omit-on-empty seasons.
2. `should keep a legacy category and season when only the title changes` — recipe seeded with `extra: {
   categoryIds: null, seasons: null, categoryId: <seeded «Fenicotteri»>, season: 'inverno' }` (the `null`s
   remove the seed's default arrays); change the title → `categoryIds: [id]`,
   `seasons: ['inverno']`, no `categoryId`, no `season`. Red with an unconditional delete of the legacy keys.
3. `should keep an estimate written after the form opened` — no nutrition; open edit; admin writes
   kcal 410 / weight 320; change the title, save → both values still there. Red with the old unconditional
   deletes.
4. `should not overwrite kcal typed while the estimate was running` — `page.route('**/api/estimate-calories')`
   held, then fulfilled `{ caloriesPerServing: 400, servingWeightGrams: 330, macrosPerServing: { proteinGrams:
   20, carbsGrams: 45, fatGrams: 14 }, confidence: 'media' }`; «Stima valori nutrizionali», «Modifica», kcal
   «450», save, wait for 450 on Firestore, release → kcal 450, weight 330, macros written (Atwater 386 vs 450).
   Red with the snapshot gate (kcal becomes 400).
5. `should keep the estimate button disabled while an earlier estimate runs` — route held; click the button,
   «Modifica», «Annulla» (clean form, no dialog) → button disabled; request count 1; release → count still 1.
   Red without `mutationKey`/`useIsMutating`.
6. `should not save blank rows and keep the arranged section order` — steps A1 («Per la base», 1), B1 («Per
   la crema», 2); «Sposta in alto» on B1, add a blank ingredient and a blank step, type «.5» in B1's
   duration, save → 2 steps, B1 `order` 1 `sectionOrder` 1 `duration` 1, A1 `sectionOrder` 2, no blank
   ingredient. Red without the recompute.
7. `should save and clear the notes` — type «Usare stampo da 24 cm» → `notes` equals it; clear → `''`. Red
   if `notes` is not in the patch.
8. `should restore unsaved changes after leaving the form` — `/ricette/new`, title «Crostata pangolino» +
   one ingredient; poll `sessionStorage` key `recipe-draft:{uid}:new`; sidebar «Le mie ricette», then
   «Nuova ricetta» → banner «Modifiche non salvate ripristinate», title restored; «Crea Ricetta» → document
   with that title, key gone. Red if the hook never writes.
9. `should ask before discarding changes with Annulla` — edit, change title, «Annulla» → «Uscire senza
   salvare?»; «Continua a modificare» stays; «Annulla» → «Esci senza salvare» → URL leaves `/edit`, title on
   Firestore unchanged, key gone. Red if «Annulla» calls `router.back()` directly.
10. `should ask the browser before closing a tab with unsaved changes` — `click()` on the title field first
    (a trusted input event, so Chromium's sticky user activation holds whatever `fill()` does), change the
    title, `page.close({ runBeforeUnload: true })` → a `dialog` of type `beforeunload` (dismissed). Red
    without the listener.

`e2e/plan-shopping.spec.ts` untouched; 07's «edited quantity on the list» E2E stays green (the invalidation
line is kept).

## 7. Guided verification

Fixtures (throwaway script in `e2e/scratch/`, deleted at G; decoy words only): user `collaudo-form`;
«Torta fenicottero» (sections «Per la base»/«Per la crema», kcal 410, weight 120, macros, seasons
`['estate']`, note «Nota fenicottero»); «Zuppa ornitorinco» (legacy `season: 'inverno'`, legacy
`categoryId` of category «Fenicotteri», no nutrition); «Crostata pangolino» (a blank ingredient and a blank
step stored, `duration: NaN` on one step, planned Monday lunch with `servingsPlanned: null`). Windows opened
with `node scripts/collaudo-finestre.mjs --url=…` already signed in; the owner never types credentials.

- **A — Invarianza.** Expected: creating a recipe from the form, editing the title, the shopping list of the
  seeded week and the cooking page behave as before; the 10 E2E above plus the whole suite as left by 14
  green (count in WORKFLOW § 3 at the start of the session).
- **B — Cambio di contesto.** Expected, mirror loaded (read-only count script on the emulators, numbers only, no
  content): counts of recipes with blank ingredient names, blank steps, non-finite durations, legacy
  `season`, legacy `categoryId`, steps whose `sectionOrder` disagrees with first appearance. Stated before
  running: each count may be non-zero; none is rewritten by this spec.
- **C — Comportamento nuovo.** Expected: «Crostata pangolino» list shows no nameless row (D59); opening and saving
  its title leaves the blank rows stored (diff only), editing its steps removes them; «Zuppa ornitorinco»
  title save writes `categoryIds`/`seasons`, deletes the legacy keys; draft restore after reload and after
  sidebar navigation; «Scarta» empties the key; «Logout» with a stored draft (no assistant work, so no
  D68 dialog) leaves no `recipe-draft:` key in the tab.
- **D — Sotto la UI.** Expected: `fillRecipeGaps` through the client SDK on the owner's recipe writes only
  gaps (Firestore read after each call); after the admin sets kcal 500
  on the document, a second call leaves 500 in place and fills only the other gaps.
- **E — Casi negativi.** Expected: the intruder's `readStatusAs` on the owner's recipe → 403 with the owner's 200
  as control (the transaction starts with that read); `fillRecipeGaps` through the client SDK signed in as
  the intruder on the owner's recipe rejects and the document's `updateTime` is unchanged. In the form:
  «Porzioni» emptied, «Salva Modifiche» → toast «Indica almeno 1 porzione», `updateTime` unchanged; only
  «Proteine» filled of the three macros → the macro toast, `updateTime` unchanged; a title of spaces only →
  «Il titolo è obbligatorio», `updateTime` unchanged.
- **F — Giro guidato (owner, at their go, before the commit; ≤ 5 items, one window at a time):** (1) phone
  390×844, «Torta fenicottero» edit with a restored draft: banner readable, «Scarta» reachable, light and
  dark; (2) «Annulla» on a dirty form: dialog wording and buttons; (3) «Note» textarea: placement and
  colors; (4) «Torta fenicottero» after moving «Per la crema» first: detail and cooking show it first in
  both columns. Not covered: iPhone Safari (no `beforeunload`; the draft only); the estimate button
  disabled across a remount (the tour windows of `scripts/collaudo-finestre.mjs` intercept no request, so an
  estimate in flight would be a real Anthropic call: closed by E2E 5); a real AI estimate (D61 authorizes
  no real call for this spec); the installed app
  on Android killed in the background (needs the deployed app: live check in § 8).
- **G — Ripristino.** Fixtures and the mirror removed, scratch script deleted, `node
  ~/.claude/processi-collaudo.mjs` at zero.

## 8. Rollout

- No Firestore rule or index to deploy: `runTransaction` reads and updates one owned recipe, allowed by
  `firestore.rules` 23-29. No environment variable.
- Order: code only; no migration.
- Owner steps: (1) the tour F, expected «each of the 4 items as described»; (2) OK on the commit after the
  diff summary; (3) after the production deploy, live check on the Android phone with the app installed
  (05): «Nuova ricetta», type the title «Prova bozza» without saving, switch app, kill the app's process in
  the background (Developer options → «Non mantenere attività»), reopen the app. Expected: the form comes
  back with the banner «Modifiche non salvate ripristinate» (Chrome keeps the session storage of the tabs it
  restores); then «Scarta». If the banner is absent, `doc/guide/guided-testing.md` records that the draft
  does not survive the system killing the installed app and that «Annulla» and in-app navigation stay
  covered. Nothing is saved to Firestore.
- Closing measure: Jest green; `npx tsc --noEmit`; `npx next build --webpack`; `npm run test:e2e` whole run
  green, launched last; WORKFLOW § 3 «Browser tests» line updated with the new count and wall time.

## 9. Documentation

Net delta per document; the session measures each file before and after.

- **CLAUDE.md** — outside «Recent Changes» and «Guided tests closed»: net ≈ +420.
  - «Nutrition» bullet on `useEstimateNutrition()` (:120), rewritten in place; no earlier spec of the series
    touches it: «`useEstimateNutrition(recipeId)` (`lib/hooks/useEstimateNutrition.ts`) is
    **fill-the-gaps**, decided in a transaction on the stored document (`fillRecipeGaps`): a value present at
    write time is never overwritten, a gap is filled only when coherent with the values kept, nothing is
    written if the servings changed meanwhile» (+132).
  - New «### Recipe form» heading under Critical Patterns, after «Recipe categories», one bullet (new: no
    existing bullet covers the form): «Built once per id (`key={recipe.id}`), never re-synced from a
    refetch; an edit writes only `buildRecipePatch()` differences (`lib/utils/recipe-form-state.ts`); unsaved
    work is a sessionStorage draft (`useRecipeDraft`). Detail: AGENTS.md «React Query + useEffect init»»
    (≈ +290). The rest of the form's rules lives in AGENTS.md.
  - «Recent Changes»: this spec's dated entry REPLACES the one standing (this entry ≈ 600 characters: form
    state kept across refetches, differential save, editable notes, unsaved-changes draft with «Scarta» and
    confirmation on «Annulla», nutrition estimate in a transaction, blank rows and «.5» durations).
  - «Guided tests closed»: one line added for this guided test (≈ 150), the oldest line standing removed
    (its full record is already in `doc/guide/guided-testing.md`): net ≈ 0.
- **AGENTS.md** — net ≈ +940, row by row:
  - Quick Reference «useState prop» (:34) — fix cell rewritten; no earlier spec of the series rewrites it:
    «For a form that is the point: build the state once and remount with `key={id}` when the entity
    changes; never sync it from the prop by effect (a refetch would overwrite unsaved edits)» (+161; the old
    «Add a sync `useEffect`» goes).
  - Quick Reference «React Query + useEffect init» (:58) — symptom and fix rewritten; no earlier spec of the
    series rewrites it (31 cites a different row, «React Query stale cache after write»): symptom «Cache
    revalidation re-ran `useEffect([recipe])` and rebuilt the recipe form: unsaved edits lost on returning to
    the app (Timestamps make every refetch a new object)»; fix «Build once (`bootRecipeForm`,
    `lib/utils/recipe-draft.ts`) under `key={recipe.id}`; save an edit with `buildRecipePatch()` (differences
    only; legacy `categoryId`/`season` deleted together with writing their arrays; blank rows dropped;
    `sectionOrder` recomputed); keep unsaved work in `useRecipeDraft` (sessionStorage) and call its `clear()`
    before `router.push` (2026-12)». The `sessionInitialized` ref advice goes (+434).
  - Quick Reference «Native `confirm()`/`alert()`» (:85) — starting from the text spec 04 leaves (04 appends
    the `beforeunload` exception «(assistant page)»): «(assistant page)» becomes «(assistant page, recipe
    form)» (+13).
  - Quick Reference «Optional numeric field as `number` in state» (:99) — starting from the text spec 10
    leaves (10 appends the `type=number` + `step` sentence): the clause «an empty value must become
    `deleteField()`» gains «— only when the loaded value was `!= null` (`buildRecipePatch()`), else a value
    written meanwhile is deleted» (+105).
  - Quick Reference «`?? 999` fallback as sort key» (:108) — the parenthesis «(steps created from the form
    have no `sectionOrder`)» becomes «(steps saved by the form before 2026-12 have no `sectionOrder`; since
    then the form writes it)»; no earlier spec rewrites it (+42).
  - §5 «Step Ordering» (:284) — one sentence appended; no earlier spec rewrites it: «The recipe form
    recomputes `sectionOrder` from first appearance on save.» (+72).
  - «Recipe Categories (multi)» (:290) — the sentence «On save (edit), the legacy `categoryId` is explicitly
    removed with `categoryId: deleteField()` (imported from `firebase/firestore`) to avoid drift» becomes «On
    an edit save, `buildRecipePatch()` removes a legacy `categoryId` with `categoryId: deleteField()`
    (imported from `firebase/firestore`) only when the loaded document had one, and in the same write stores
    its value in `categoryIds` (same for `season` → `seasons`)»; no earlier spec rewrites it (17 edits the
    same paragraph later) (+118).
- **doc/guide/pantry-matching.md** — net ≈ +150. «Trivial ingredients» (:73-79), starting from the text specs
  06, 07 and 10 leave (none of them touches :73-79): one sentence appended, «Nameless rows (blank
  ingredients saved by the form before 2026-12) are skipped too, in `buildContributions` and
  `upsertAdHocRecipeGroup`, before any scaling.»
- **doc/guide/guided-testing.md** — net ≈ +900: the closed-test record (≈ +700); one line under
  browser-suite traps: intercepting `/api/estimate-calories` with `page.route` for estimate timing (≈ +200).
- **WORKFLOW.md § 3**: «Browser tests» line, numbers only (≈ 0).
- **README.md** — net ≈ −10: :63 drops «difficulty level», adds «notes»; :1387 type sample unchanged (it
  shows the stored shape).
- **Draft Release Temp.md** — net ≈ +1,250: New Features — editable recipe notes; unsaved changes restored
  with «Scarta», confirmation on «Annulla» (≈ +350). Bug Fixes — ingredient edits lost on returning to the
  app; seasons impossible to clear; nutrition estimate erased or overwriting a manual value, double
  estimates; blank rows in the list and in cooking; «.5» minute durations; section order after moving steps
  (≈ +900).
- **Comments**: `recipe-form.tsx` header, `useEstimateNutrition.ts` header, `updateRecipe` doc,
  `edit/page.tsx`, `auth-context.tsx` `signOut` doc (§ 4.7), `types/index.ts:228`; `section-assignments.ts:238`
  («added from the recipe form» → «legacy steps saved by the form before it wrote sectionOrder»),
  `steps-list-collapsible.tsx:85` and the comment at `steps-list-collapsible.test.tsx:22` (same rewording).

## 10. Out of scope

- The «Ingredienti» round-trip artifact (G1-sections-steps-9, G1-known-items-8) → next planning session,
  redesign (sections).
- Deleted category ids kept by the form (G2-g2-deleted-category-dangling-ids-2) and the prep/cook/total «0»
  gates in detail and cards (G1-defect-classes-6) → **17** categories-seasons-filters.
- Recipe deletion tests asked by G1-recipes-categories-17 → **12** deleted-recipe-references.
- Double-tap lock and write timeout on «Crea Ricetta»/«Salva Modifiche» → next planning session, area
  **assistente-ai-ricetta**, which rewrites the recipe write path (28 § 10 leaves recipe writes there;
  28's `runGuardedWrite` is the tool); offline reads of the edit page → **27**.
- Legacy blank steps still rendered in detail and cooking (measured at B) → next planning session, redesign
  (recipe detail and cooking).
- Difficulty and tags controls (D15) → next planning session, redesign. `techniqueIds` is decided here (adopted
  19: the form never writes it, the type makes it optional); the `[]` written by the assistant and the
  planner stays with 04 and 09; the `Technique` interface and the `techniques` rule are removed by 13.
- The sign-out confirmation (D68) → **04** (header «Logout»); the shopping check log cleared at sign-out → **29**,
  on the `signOut` body of § 4.7.
- Conflict dialog between devices, AI proposals as patches, the click-snapshot pattern of
  `useReorganizeRecipe` → next planning session, AI assistant on the recipe.
- Notes editable in the extraction preview → next planning session, AI assistant.
- Unsaved-work guards on the family profile → **30**; quantity parsing → **16**.

## 11. Contracts and files

Created (identical in every later spec):
- `RecipeFormState` (with `legacyKeys: { categoryId: boolean; season: boolean; servingsMissing: boolean }`), `IngredientSectionState`, `RecipeFormFields`, `NewRecipeData` — `src/lib/utils/recipe-form-state.ts`
- `recipeToFormState(recipe?: Recipe): RecipeFormState` — same file
- `formStateToRecipeFields(state: RecipeFormState): RecipeFormFields` — same file
- `buildRecipePatch(initial: RecipeFormState, current: RecipeFormState, del: () => unknown): Record<string, unknown>` — same file
- `buildNewRecipeData(state: RecipeFormState): NewRecipeData`; `validateRecipeFormState(state): string | null`; `isRecipeFormDirty(initial, current): boolean`; `parseStepDurationInput(raw: string): number | null` — same file
- `recipeDraftKey(uid: string, recipeId: string | null): string` (`recipe-draft:{uid}:{recipeId|new}`), `RECIPE_DRAFT_VERSION = 1`, `RecipeDraft { version; initial; current; baseUpdatedAtMs; savedAt }`, `parseRecipeDraft`, `bootRecipeForm`, `pruneRecipeDrafts`, `clearRecipeDrafts(storage: DraftStorage): void` — `src/lib/utils/recipe-draft.ts`. A later change to `RecipeFormState`'s shape bumps `RECIPE_DRAFT_VERSION`
- `timestampMillis(value: unknown): number | null` — `src/lib/utils/timestamps.ts` (new; the only definition in the app: 08's private copy in `meal-plan-slots.ts` is replaced by the import, 25 imports it)
- `Recipe.techniqueIds?: string[]` (optional; required at de6e64a, `types/index.ts:228`) — `src/types/index.ts`
- `signOut` body in `src/lib/context/auth-context.tsx`: `clearRecipeDrafts(window.sessionStorage)` in a `try/catch`, then `await firebaseSignOut(auth)` (§ 4.7, whole); 29 appends `clearShoppingCheckLogs()` before the `await`
- `useRecipeDraft(storageKey, initial, current, isDirty, baseUpdatedAtMs): { clear(): void }`, `readRecipeDraft(storageKey): RecipeDraft | null` — `src/lib/hooks/useRecipeDraft.ts`
- `fillRecipeGaps(recipeId: string, estimate: RecipeNutritionEstimate, basis: { servings: number }): Promise<Partial<Recipe> | 'already-filled' | 'stale'>` — `src/lib/firebase/firestore.ts`
- `selectNutritionGaps(current: StoredNutrition, estimate: DerivedNutrition): NutritionGaps`, `SERVING_BASIS_TOLERANCE` — `src/lib/utils/nutrition-estimate.ts`
- `estimateNutritionMutationKey(recipeId) = ['estimateNutrition', recipeId]`; `useEstimateNutrition(recipeId: string)` returning the `useMutation` result plus `isEstimating: boolean` — `src/lib/hooks/useEstimateNutrition.ts`
- `DEFAULT_RECIPE_DIFFICULTY = 'media'` — `src/lib/utils/constants.ts`

Changes to the contracts first fixed in the planning session, stated: (1) `fillRecipeGaps` takes the existing `RecipeNutritionEstimate`
(`recipe-parser.ts:603`); `NutritionEstimate` does not exist. (2) `useRecipeDraft` gains `baseUpdatedAtMs` and
returns `{ clear }`; the key format and the stored shape are the ones first fixed, but key builder and parsing live in
`src/lib/utils/recipe-draft.ts` (pure, testable). (3) `buildRecipePatch` deletes `categoryId`/`season` only
when the loaded document had them, and then always writes `categoryIds`/`seasons` (an unconditional delete
loses a legacy value under a diff patch). (4) `useEstimateNutrition` takes `recipeId` and returns
`isEstimating`; `useIsMutating` lives in the hook, not in the detail. (5) `fillRecipeGaps` gains `basis: {
servings }` and the `'stale'` result (per-serving values computed for other servings are never written).
(6) `RecipeDraft` gains `version`. (7) `timestampMillis` lives in `src/lib/utils/timestamps.ts`, not in
`recipe-draft.ts`.

Used: `inlineStepQuantityTokens(steps: Step[], removed: Ingredient[]): Step[]` and
`resolveSelectedIngredientId` (11); `upsertAdHocRecipeGroup`, the `['shoppingList', uid]` invalidation and
`recipe-detail.test.tsx` (07); `buildRecipeDataFromPreview` (04); `buildPlannerRecipeData` (09);
`Recipe.images?` not written (13); `requestNutritionEstimate(recipeTitle: string, ingredients: Ingredient[], servings: number, options?:
AiRequestOptions): Promise<RecipeNutritionEstimate>` (03, as 04 leaves it; called here without `options`),
`AiStreamError` and `useEstimateNutrition.test.tsx` (03);
`src/lib/firebase/firestore.test.ts` and its mock factory (12); `src/lib/context/auth-context.test.tsx` and
its mocks (13); `sortWeekPlansCanonical` and its private `timestampMillis` in `meal-plan-slots.ts` (08); the
header «Logout» confirmation (04, D68; not touched); `orderedSectionNamesFromSteps` (unchanged, existing).

Files: new `src/lib/utils/recipe-form-state.ts`, `src/lib/utils/recipe-draft.ts`, `src/lib/utils/timestamps.ts`,
`src/lib/hooks/useRecipeDraft.ts`, and the tests `src/lib/utils/recipe-form-state.test.ts`,
`src/lib/utils/recipe-draft.test.ts`, `src/lib/utils/timestamps.test.ts`, `src/lib/hooks/useRecipeDraft.test.ts`,
`src/components/recipe/recipe-form.test.tsx`, `src/app/(dashboard)/ricette/[id]/edit/page.test.tsx`; changed
tests `src/lib/firebase/firestore.test.ts` (12), `src/lib/context/auth-context.test.tsx` (13),
`src/lib/hooks/useEstimateNutrition.test.tsx` (03),
`src/components/recipe/recipe-detail.test.tsx` (07), `src/lib/utils/nutrition-estimate.test.ts`,
`src/lib/utils/ingredient-aggregator.test.ts`, `src/lib/utils/shopping-state.test.ts`,
`src/lib/utils/ai-assistant-state.test.ts`, `src/lib/utils/meal-plan-slots.test.ts`,
`src/components/recipe/steps-list-collapsible.test.tsx` (comment only); changed
`src/lib/utils/section-assignments.ts` and `src/components/recipe/steps-list-collapsible.tsx` (comments only), `src/components/recipe/recipe-form.tsx`,
`src/components/recipe/recipe-detail.tsx`, `src/app/(dashboard)/ricette/[id]/edit/page.tsx`,
`src/lib/hooks/useEstimateNutrition.ts`, `src/lib/firebase/firestore.ts`, `src/lib/utils/nutrition-estimate.ts`,
`src/lib/utils/constants.ts`, `src/lib/utils/ingredient-aggregator.ts`, `src/lib/utils/shopping-state.ts`,
`src/lib/utils/ai-assistant-state.ts`, `src/lib/utils/meal-plan-slots.ts`, `src/lib/context/auth-context.tsx`,
`src/types/index.ts`, `e2e/support/backend.ts`, `e2e/auth-recipes.spec.ts`; docs `CLAUDE.md`, `AGENTS.md`,
`doc/guide/pantry-matching.md`, `doc/guide/guided-testing.md`, `WORKFLOW.md`, `README.md`, `Draft Release Temp.md`.

## 12. Size and model

**L** — form state rewrite, draft, transactional estimate, shared contracts used by the AI assistant and the
redesign. **Opus 5.5 · medium** (shared contracts, a cross-device race closed in a transaction).

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **L**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/15-recipe-form-state.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/15-recipe-form-state.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 15 nella tabella dell'indice passano a «implemented <data>»
```
