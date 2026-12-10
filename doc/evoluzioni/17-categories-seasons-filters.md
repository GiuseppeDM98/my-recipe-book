# 17 — Categories, seasons and list filters

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 04, 08, 09, 13, 15 · **Size**: L · **Model**: Opus 5.5 · medium

Line numbers are at commit de6e64a, 2026-12-10, re-read on the code today.
Starting point: specs 01-16 have landed. What this spec relies on from them:
- **04** (ai-assistant-page-state): `normalizeCategoryNames` in `src/lib/utils/ai-assistant-state.ts`,
  `resolveCategoryIds(userId, names, resolveOne?)` in `src/lib/firebase/categories.ts` (serial, no
  repeated id), the store `src/lib/hooks/useAiAssistant.ts` whose `saveEntry` invalidates
  `recipesQueryKey(uid)`, `summarizeCookbook` in `src/lib/utils/cookbook-context.ts`, the controlled
  `ExtractedRecipePreview` and its test file. `useMealPlanner.saveNewRecipeToCookbook` resolves names with
  `resolveCategoryIds` (04 § 4.8).
- **08**: the planner page has `loadStatus: 'loading' | 'error' | 'ready'` and renders the calendar only
  when `'ready'`; `src/lib/hooks/useMealPlanner.test.tsx` exists with its mocks.
- **09**: `buildPlannerRecipeData` (dedupes category ids), `runPlanOp` inside `reshuffleSlot`.
- **13**: first-access seeding reads `DEFAULT_CATEGORIES` (this spec changes its values only).
- **15**: `recipeToFormState(recipe?)`, `formStateToRecipeFields(state)`, `buildNewRecipeData(state)`,
  `buildRecipePatch(initial, current, del)` in `src/lib/utils/recipe-form-state.ts`; `RecipeForm` keeps its
  state in `form` (`useState<RecipeFormState>`) and its initial snapshot in `initialRef`, creates with
  `createRecipe(user.uid, buildNewRecipeData(form))` and edits with a differential patch; in edit, a legacy
  `categoryId` is deleted with `deleteField()` and `categoryIds` is written (as an array, `[]` when empty)
  when it changed or when that legacy key existed.

09 keeps 04's `const categoryIds = await resolveCategoryIds(user.uid, categoryNames);` in
`saveNewRecipeToCookbook`, followed by `buildPlannerRecipeData`. `e2e/support/backend.ts` has 15's
`seedCategory(user, name)` and `seedRecipe`'s `extra`; `recipe-detail.test.tsx` exists from 07.

## 1. The problem today

Defects of the categories-and-seasons package plus `G1-ai-save-path-17` (from the planner package) and two items 04 handed over (read-side dedupe of
repeated `categoryIds`; «no season» in the filters, settled by D65).

### Seasons

**G1-recipes-categories-8 — medium.** `src/app/(dashboard)/ricette/page.tsx`, `RecipesPage`, :61-66
(`filteredRecipes`), :79-83 (`recipesForCategoryFilter`), :86-101 (`recipeCountBySeason`).
```ts
if (recipe.seasons) return recipe.seasons.includes(selectedSeason);
if (recipe.season) return recipe.season === selectedSeason;
return false;
```
A recipe with `seasons: ['tutte_stagioni']` is absent under «Estate» and not counted in «Estate (n)», nor
in the category counts under that filter; a recipe with no season is absent under every season pill. The
shuffle (`matchesSeason`, `src/lib/utils/meal-plan-shuffle.ts:119-123`) treats both as good in every season.
Owner decisions D25 and D65 settle the list.

**G1-planner-7 — medium.** `src/components/meal-planner/RecipePickerPanel.tsx`, `RecipePickerPanel`
(`filtered`), :62-66.
```ts
const hasSeasons = recipe.seasons && recipe.seasons.length > 0;
if (hasSeasons && !recipe.seasons!.includes(seasonFilter)) return false;
if (!hasSeasons && recipe.season && recipe.season !== seasonFilter) return false;
```
«Estate» hides `['tutte_stagioni']` (and legacy `season: 'tutte_stagioni'`) but keeps recipes with no
season: a third meaning, different from the list (:61-66) and from the shuffle. Three spellings of one
question («is this recipe good in this season?») live in three files.

**Inherited from 04 (§ 10).** The assistant now saves no `seasons` when nothing was chosen (it used to write
`['tutte_stagioni']`, `assistente-ai/page.tsx:443`). With today's list filter those recipes vanish from
every season pill; D65 says an untagged recipe counts as «Tutte le stagioni».

**Same class, read without a shared helper:** `recipe-card.tsx:38` and `recipe-detail.tsx:76`
(`recipe.seasons || legacy` — `[]` hides the legacy value), `recipe-form.tsx:107-111` (same),
`meal-plan-shuffle.ts:120` (`recipe.seasons ?? legacy`), `assistente-ai/page.tsx:93` (`recipe.seasons ?? []`,
legacy ignored; 04 moves it to `summarizeCookbook`). Four spellings of one dual-read.

### Category cache

**G1-recipes-categories-7 — medium; G1-tests-tooling-7 (categories half) — low.** Writers:
`src/app/(dashboard)/categorie/page.tsx` `handleCreateCategory` :69-90, `handleDeleteCategory` :92-101,
`handleUpdateCategory` :103-118; `createCategoryIfNotExists` callers `assistente-ai/page.tsx:363-368`
(04: the store's `saveEntry`) and `useMealPlanner.ts:629-632`. Reader: `ricette/page.tsx:42-46`
(`useQuery(['categories', uid])`, global `staleTime` 2 min, `src/components/providers.tsx:25`).
No `invalidateQueries` on `'categories'` anywhere in `src`. Case: open /ricette, create «Vegetariano» on
/categorie, go back within 2 minutes → the filter has no «Vegetariano» and the card drops its badge
(`recipe-card.tsx:23-25` discards ids it cannot resolve); a renamed or deleted category keeps its old
name/presence. Three other readers fetch directly (`categorie/page.tsx:54`, `category-selector.tsx:35`,
`pianificatore/page.tsx:134`) and are always fresh.

### Categorie page

**G1-recipes-categories-12 — low; G1-tests-tooling-6 (categories half) — low.** `categorie/page.tsx`
`loadCategories` :50-61, the three handlers above, delete dialog :270-292. The four `catch` blocks (:56, :87,
:98, :115) only `console.error`; the file does not import `react-hot-toast`. A failed load leaves
`categories = []` → «Nessuna categoria trovata» (:171-174). The delete confirmation is an ad-hoc `Dialog`
with no pending state (:287 has no `disabled`), against the shared `ConfirmDialog`
(`src/components/ui/confirm-dialog.tsx:22-23, 51, 64, 72`). «Crea Categoria» (:165) and «Salva Modifiche»
(:263) have no pending state: two taps create two identical categories.

**G1-recipes-categories-14 — low.** `categorie/page.tsx:71` checks `!newCategoryName` only: «   » passes
(and `required`, :146) and is saved as is (:74). No duplicate check on create or rename (:108). `order:
categories.length + 1` (:77): with A(6), B(7), delete A, create C → C gets 7 = B, tie broken by document id
in `getUserCategories` (`src/lib/firebase/categories.ts:74-78`).

**G1-firebase-11 — low.** `src/lib/firebase/categories.ts` `createCategoryIfNotExists` :226-255: each call
reads the whole collection (:232) and computes `maxOrder + 1` (:242-250); both callers ran in `Promise.all`
→ same `order` for two new names. 04 made the callers serial through `resolveCategoryIds`; still open here:
the comparison at :233-234 trims neither side («  Dolci » saved by hand ≠ «Dolci» suggested → a second
category), and the created name is not trimmed (:247).

### Colours

**G1-recipes-categories-13 — low; G1-known-items-9 — low.** `categorie/page.tsx:46, :85` default
`'#FF6B6B'`, `:254` edit fallback `'#FF6B6B'`; `categories.ts:47-53` `DEFAULT_CATEGORIES` with `#FF6B6B`,
`#4ECDC4` (teal), `#95E1D3`, `#F38181`, `#FFA07A`, written for every new account by
`initializeDefaultCategories` (:56-69, called from `src/lib/context/auth-context.tsx:98`);
`generateColorFromName` :146-159 adds `#45B7D1` (blue) and `#BB8FCE` (violet) for categories created by the
assistant and the planner. None is in `CATEGORY_COLOR_PRESETS` (`src/components/ui/color-palette-picker.tsx:15-28`),
so the picker selects no swatch (:46). AGENTS.md:323 and CLAUDE.md "Category swatches come from
CATEGORY_COLOR_PRESETS" are contradicted for every new category. `README.md:1447` repeats `"#FF6B6B"`.

### Deleted categories (orphan ids)

**G2-g2-deleted-category-dangling-ids-1 — low.** `categories.ts` `deleteCategory` :124-127 deletes only
`categories/{id}`; recipes keep the id in `categoryIds` (or legacy `categoryId`). The docstring :121, the
page docblock :37-38 and the dialog :278 say recipes «lose» it. True on screen (every view drops unresolved
ids), false in the data.

**G2-g2-deleted-category-dangling-ids-2 — low.** `src/components/recipe/recipe-form.tsx:91-93`
initializes `categoryIds` with every id, orphans included; `CategorySelector` draws chips only for loaded
categories (`category-selector.tsx:65-84`), so the orphan cannot be seen or removed, and the save rewrites
it (:484), turning a legacy orphan `categoryId` into `categoryIds` (:508-510). Trap: on load failure the
selector has `categories = []` (:37-41); pruning against that would strip every category.

**G2-g2-deleted-category-dangling-ids-4 — low.** `src/lib/utils/meal-plan-shuffle.ts`
`pickReshuffledRecipe` :99-115, caller `src/lib/hooks/useMealPlanner.ts:452`
(`categoryIds: currentRecipe ? getRecipeCategoryIds(currentRecipe) : []`). Recipes A, B, C share only a
deleted id; ↺ on A draws only from B and C (tiers 1-2, :108-109) instead of the whole cookbook. Run in
the planning session: 200 re-rolls today → always «B».

**G2-g2-deleted-category-dangling-ids-5 — low.** `src/lib/utils/recipe-categories.ts`
`getRecipeCategoryIds` :7-12 has no direct test. Branches: non-empty `categoryIds`; `[]` or missing with
legacy `categoryId` → legacy (:10-11); neither → `[]`. Only `meal-plan-shuffle.test.ts` crosses it, with
non-empty arrays.

**Inherited from 04 (§ 10): repeated ids.** Old assistant/planner saves can hold `categoryIds: ['X','X']`
(`Promise.all` returned the same id twice). `getRecipeCategoryIds` returns them as is: the card renders the
badge twice with a duplicate React key (`recipe-card.tsx:74-76`), `recipeCountByCategoryId` counts the
recipe twice (`ricette/page.tsx:106-107`).

### Stray «0»

**G1-defect-classes-6 — medium; G1-ai-chat-16 — low; G1-planner-12 — low.** The form saves `prepTime:
prepTime || 0`, `cookTime: cookTime || 0`, `totalTime` 0 (`recipe-form.tsx:479-481`), the assistant
`|| 0` (`assistente-ai/page.tsx:375-377`; 04's `buildRecipeDataFromPreview` keeps `|| 0`), the planner
`?? 0` (`useMealPlanner.ts:641-643`). A number gate `{x && <span/>}` renders `0` as text:
- `src/components/recipe/recipe-detail.tsx:122, :128, :134, :140` — up to three «0» in the meta row;
- `src/components/recipe/recipe-card.tsx:110, :112, :118, :119, :125` — «0 0» before «4 porz.»;
- `src/components/recipe/extracted-recipe-preview.tsx:123, :129` — `x && x > 0 &&` still yields `0`
  (servings line :117 is rewritten by 01);
- `src/components/meal-planner/NewRecipeReviewCard.tsx:121` — legacy AI slots only.

### Legacy planner review card

**G1-ai-save-path-17 — low.** `NewRecipeReviewCard.tsx:45-47` preselects `slot.suggestedCategoryName`
as written; chips iterate only `categories` and compare with exact `includes(c.name)` (:133-149). «zuppe»
suggested with «Zuppe» existing → no chip active; tapping «Zuppe» gives `['zuppe','Zuppe']`. «Minestre»
(unknown) stays selected but invisible and is created on save. `hover:text-primary-700` (:105) emits no CSS
(AGENTS.md:62).

---

## 2. Goal and acceptance criteria

One reading of a recipe's seasons and categories, one season rule for the cookbook list, the planner's
picker and the shuffle, one cached category query invalidated by every writer, and a Categorie page that
never fails silently.

- **AC1** In the cookbook list a season pill lists the recipes of that season, those marked «Tutte le
  stagioni» and those with no season (D65: untagged = «Tutte le stagioni»); the «Tutte le stagioni» pill
  lists the marked and the untagged ones, never a recipe of a single other season; the number next to each
  pill equals what the pill lists. Proof: Jest `recipe-seasons.test.ts`; E2E `should list «Tutte le
  stagioni» and untagged recipes under every season and count them`.
- **AC2** The planner's recipe picker applies the same rule. Proof: `RecipePickerPanel.test.tsx`.
- **AC3** Seasons are read in one place (`getRecipeSeasons`, legacy `season` included, `[]` falls back to
  legacy, no repeats) by the list, the picker, card, detail, form initial state, shuffle and the cookbook
  summary; list, picker and shuffle answer «is this recipe good in this season?» with one predicate
  (`recipeMatchesSeasonFilter`; `matchesSeason` only delegates), so the shuffle's draws are unchanged on
  every reachable recipe. Proof: `recipe-seasons.test.ts`; `meal-plan-shuffle.test.ts` "should read the
  legacy season, also behind an empty array".
- **AC4** Every category write (Categorie page create/rename/delete, assistant save, planner legacy save)
  invalidates `categoriesQueryKey(uid)`; /ricette, the form, its selector, the Categorie page and the
  planner's re-roll read the same query. Proof: E2E `should create a trimmed category once and show it in the cookbook filter at once`;
  `useMealPlanner.test.tsx` "should invalidate the categories after saving a legacy recipe";
  `useAiAssistant.test.ts` (04's file) "should invalidate the categories after a save".
- **AC5** Names are trimmed; empty names and case-insensitive duplicates are refused with a toast, on
  create and rename; a new category gets `order = max + 1`. Proof: `category-names.test.ts`; E2E (Firestore:
  one doc, trimmed name, order 8).
- **AC6** Categorie page: a failed load shows `StatusBanner` with «Riprova», never «Nessuna categoria
  trovata»; a failed write shows a toast; create/save/delete are locked while pending; delete goes through
  `ConfirmDialog`. Proof: `categorie/page.test.tsx` (three tests); E2E `should delete a category through the
  confirmation and drop it from the recipe at the next save` (Firestore: category gone).
- **AC7** Every new category gets a preset colour: the form's default, `DEFAULT_CATEGORIES`, and
  categories created by the assistant/planner (`pickCategoryColor`). Saved colours are never rewritten.
  Proof: `category-colors.test.ts`; `categories.test.ts` "should seed default categories with preset
  colours"; E2E (Firestore `color == '#C25A3C'`).
- **AC8** `createCategoryIfNotExists` matches names trimmed on both sides, stores the trimmed name, uses
  `max + 1`, refuses an empty name. Proof: `categories.test.ts` (04's file, extended).
- **AC9** A deleted category's id is tolerated in the data, dropped on read where it drives behaviour
  (re-roll, counts) and removed from a recipe at its next form save; nothing is pruned when the categories
  did not load or when the form has only a read older than its opening; repeated ids collapse on read.
  Proof: `recipe-categories.test.ts`; `useCategories.test.tsx` (three tests); `recipe-form.test.tsx` "should
  drop a deleted category at save only when the categories are known"; `useMealPlanner.test.tsx` "should
  ignore deleted categories when re-rolling"; E2E (Firestore `categoryIds` after save).
- **AC10** The three branches of `getRecipeCategoryIds`, `[] + legacy` included, are fixed by tests.
  Proof: `recipe-categories.test.ts`.
- **AC11** No stray «0» in card, detail, AI preview, legacy review card. Proof: `display-number.test.ts`,
  `recipe-card.test.tsx`, `recipe-detail.test.tsx`, `extracted-recipe-preview.test.tsx`,
  `NewRecipeReviewCard.test.tsx`.
- **AC12** The legacy review card shows a chip for every suggested or selected name, marks unknown ones
  «nuova», selects by case-insensitive name and never sends two spellings of one name. Proof:
  `NewRecipeReviewCard.test.tsx`.
- **AC13** Comments, dialog text, README and AGENTS say what the code does (orphans, palette, season
  filter). Proof: guided phase F item 3 (dialog text) and the doc diff.

---

## 3. Decisions

Owner:
- **D25 (2026-12-10)** — «nel filtro stagione dell'elenco le "Tutte le stagioni" compaiono sotto ogni
  stagione». Applied to the list and, for one rule, to the planner picker.
- **D65 (2026-12-10)** — a recipe without season counts as «Tutte le stagioni»: it appears under every
  season filter, in the cookbook list and in the planner's picker, as the shuffle already does. Here this
  means `recipeMatchesSeasonFilter` returns `true` for an untagged recipe under every pill, and the shuffle's
  `matchesSeason` delegates to it.
- **D7, D8 (2026-12-10)** — every package is fixed, in this order: the categories-and-seasons package belongs here.
- **D15 (2026-12-10)** — difficulty and tags are kept: untouched here.

Adopted, reversible:
1. **Deleted category → orphan tolerated, pruned on read and on save** (series index, 2026-12-10). No batch
   cleanup in `deleteCategory`: it would be a multi-document write per deletion for a cosmetic gain. Read
   pruning only where the id changes behaviour (re-roll, counts); save pruning in the recipe form.
2. **One season predicate for list, picker and shuffle** (`recipeMatchesSeasonFilter`,
   `src/lib/utils/recipe-seasons.ts`). Three meanings become one. `matchesSeason` keeps its name and
   signature as a one-line delegate, because 26 rebuilds `buildCandidatePool` around it; its results change
   only for the unreachable `seasons: [] + legacy season` (now the legacy season is read, as everywhere).
3. **The «Tutte le stagioni» pill lists marked and untagged recipes**, the consequence of D65 (an untagged
   recipe is «Tutte le stagioni»). The picker's local sentinel `'tutti'` becomes `SeasonFilter`'s `'all'`;
   its label stays «Tutte». The picker gains the «Tutte le stagioni» recipes under a season pill and keeps
   the untagged ones.
4. **Season counts overlap**: «Estate (n)» counts what «Estate» lists, so counts no longer sum to the total.
5. **Pruning only against a successful read made after the form opened.** `knownCategoryIds` is `null`
   unless the query succeeded; the recipe form calls `useCategories({ freshRead: true })`, which refetches
   on mount and gives `null` until a read newer than the form's mount has landed. A cache up to 2 minutes
   old (global `staleTime`) can miss a category created on another device and just assigned to the
   recipe: pruning against it would delete a live category silently. While the fresh read is in flight
   or failed, the save prunes nothing (the orphan stays until the next save).
6. **Categorie page, list, form, selector and the planner's re-roll share `useCategories()`** (React Query,
   same key). The planner page keeps its mount-time direct read for display (moving it is 31's) but builds
   the re-roll's known set from `useCategories().knownCategoryIds`, which `saveNewRecipeToCookbook`
   invalidates: a category created by «Salva nel ricettario» is known to the next ↺. A set that lags
   behind (refetch in flight) only widens the draw; nothing is written from it. The assistant page keeps
   its direct read (31).
7. **Same name = trimmed + Italian lower case**, inner spaces kept. 04's `normalizeCategoryNames` is
   re-based on `categoryNameKey` so the two never disagree.
8. **Palette constants move to `src/lib/constants/category-colors.ts`**; the picker re-exports them (lib
   must not import a client component).
9. **`pickCategoryColor` hashes the trimmed lower-cased name over the 12 presets**: same colour for
   «Zuppe» and « zuppe »; a name may get a different slot than with the old 10 colours — new categories only.
10. **Default categories**: Primi piatti `#C25A3C` terracotta, Secondi piatti `#A8442A` mattone, Contorni
    `#6E9A6B` salvia, Dolci `#7D4A5C` prugna, Antipasti `#D08A2E` ocra. Existing accounts untouched.
11. **One read per name in `createCategoryIfNotExists` is kept** (a handful of documents per user; 04's
    resolution is serial). No batch variant.
12. **Cooking-page halves of G1-tests-tooling-6/-7 go to 25**, which owns the same lines through
    G1-rq-perf-8, G1-defect-classes-13, G2-g2-two-devices-whole-array-writes-4 and G1-cooking-stats-13.
13. **Toast messages**: «Impossibile creare la categoria. Riprova.», «Impossibile salvare la categoria.
    Riprova.», «Impossibile eliminare la categoria. Riprova.»; validation «Scrivi un nome per la
    categoria», «Esiste già la categoria «X»».

Earlier decisions reversed: none. D22 → D46 does not touch this spec (the save pruning runs at submit and
does not mark the form dirty).

---

## 4. The solution

### 4.1 Schema and data

No new field, no rule, no index, no migration. Saved documents change only through user actions:
- a recipe saved from the form loses the ids of deleted categories (15's patch writes `categoryIds` when
  the pruned array differs from the initial one, or when a legacy `categoryId` existed). Repeated ids
  collapse on read (`getRecipeCategoryIds` dedupes, so the form's initial state has none); in the data
  they are rewritten only when `categoryIds` is written for another reason (orphan, legacy key, user
  change). A document whose only anomaly is a repeat (`['X','X']`) keeps it, harmlessly: every reader
  goes through the deduping helper;
- new categories have a trimmed name, a preset colour, `order = max + 1`.
Lazy dual read stays: `categoryIds` → legacy `categoryId`; `seasons` → legacy `season` (`[]` falls back in
both, mirroring `getRecipeCategoryIds`). Writers never put `seasons: []`
(`recipe-form.tsx:491`, 04, 09 omit it), so the `[] + legacy` branch changes nothing reachable today.

### 4.2 Pure modules (written and run)

Written and run in the planning session of 2026-12-10 (the runner is not in the repo; the five modules
are below in full). The runner transpiles the five modules with the repo's `typescript`, loads the real
`src/lib/constants/seasons.ts`, today's `recipe-categories.ts` and `meal-plan-shuffle.ts`, and checks them
→ **93 checks green** (includes: today's re-roll locked on a deleted category vs. the pruned one drawing
from >5 recipes; today's list filter hiding `tutte_stagioni` and untagged recipes under «Estate»; today's
picker showing untagged but hiding `tutte_stagioni`; the untagged recipe under every pill; `matchesSeason`
rebuilt as a delegate of `recipeMatchesSeasonFilter` identical to today's for every reachable fixture, the
only difference being the unreachable `[] + legacy`; the two § 6 mutations of the season predicate red). `tsc` (strict, `@/*` → repo `src`) →
**type-check OK**. `npx jest src/lib/utils/meal-plan-shuffle.test.ts` on today's code → 12/12 green.

**`src/lib/constants/category-colors.ts`** — new
```ts
/**
 * Earthy, brand-aligned category colours: the only palette a NEW category may get.
 *
 * WHY HERE AND NOT IN THE PICKER: the Firebase helpers (default categories, categories
 * created on the fly by the assistant and the planner) need the same palette, and lib
 * must not import a client component. `color-palette-picker.tsx` re-exports it.
 *
 * Existing categories keep whatever colour they were saved with (no migration).
 */
export const CATEGORY_COLOR_PRESETS = [
  '#C25A3C', // terracotta
  '#A8442A', // mattone / rust
  '#D08A2E', // ocra calda
  '#E0B04A', // miele / senape
  '#8A8B3D', // oliva
  '#6E9A6B', // salvia
  '#3F6B52', // pino / verde bosco
  '#2F7D6E', // petrolio erbaceo
  '#B6705F', // argilla rosata
  '#7D4A5C', // prugna calda
  '#6F4E37', // cacao / terra
  '#A98467', // tortora caldo
] as const;

/** Colour preselected in the "new category" form: a preset, so a swatch shows as chosen. */
export const DEFAULT_CATEGORY_COLOR: string = CATEGORY_COLOR_PRESETS[0];

/**
 * Stable preset colour for a category created without a user choice (AI or planner save).
 *
 * DJB2-style hash over the trimmed, lower-cased name: "Zuppe" and " zuppe " get the same
 * colour. The palette grew from the old 10 neon colours to the 12 presets, so a name may
 * map to a different slot than before — only new categories are affected.
 */
export function pickCategoryColor(name: string): string {
  const key = name.trim().toLocaleLowerCase('it-IT');
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = key.charCodeAt(i) + ((hash << 5) - hash);
    hash |= 0; // stay in 32-bit integer range on long names
  }
  return CATEGORY_COLOR_PRESETS[Math.abs(hash) % CATEGORY_COLOR_PRESETS.length];
}
```

**`src/lib/utils/category-names.ts`** — new
```ts
import type { Category } from '@/types';

/**
 * One rule for "is this the same category name?", shared by the Categorie page, the
 * Firebase create-if-missing helper, the AI assistant's name normalization and the
 * legacy planner review card.
 *
 * Same name = same text after trimming the ends, compared in Italian lower case.
 * Inner spaces are kept as typed: «Primi piatti» and «Primi  piatti» stay different,
 * which is visible and fixable on the Categorie page, while a silent rewrite is not.
 */

/** The name as it will be stored: ends trimmed. */
export function normalizeCategoryName(raw: string): string {
  return raw.trim();
}

/** Comparison key: trimmed, Italian lower case («Dolci» = « dolci » = «DOLCI»). */
export function categoryNameKey(name: string): string {
  return normalizeCategoryName(name).toLocaleLowerCase('it-IT');
}

/** The user's category with the same name, if any. */
export function findCategoryByName<T extends Pick<Category, 'name'>>(
  categories: readonly T[],
  name: string
): T | undefined {
  const key = categoryNameKey(name);
  if (!key) return undefined;
  return categories.find(category => categoryNameKey(category.name) === key);
}

/**
 * Order for a category appended at the end: highest saved order + 1 (1 for the first).
 * Never `length + 1`, which collides after a deletion.
 */
export function nextCategoryOrder(categories: readonly Pick<Category, 'order'>[]): number {
  let max = 0;
  for (const category of categories) {
    if (Number.isFinite(category.order) && category.order > max) max = category.order;
  }
  return Math.floor(max) + 1;
}

export type CategoryNameCheck =
  | { ok: true; name: string }
  | { ok: false; reason: 'empty' | 'duplicate'; message: string };

/**
 * Validates a name typed on the Categorie page (create, or rename when `editingId` is set:
 * a category may keep its own name, with a different case too).
 */
export function validateCategoryName(
  raw: string,
  categories: readonly Pick<Category, 'id' | 'name'>[],
  editingId: string | null = null
): CategoryNameCheck {
  const name = normalizeCategoryName(raw);
  if (!name) {
    return { ok: false, reason: 'empty', message: 'Scrivi un nome per la categoria' };
  }
  const existing = findCategoryByName(categories, name);
  if (existing && existing.id !== editingId) {
    return { ok: false, reason: 'duplicate', message: `Esiste già la categoria «${existing.name}»` };
  }
  return { ok: true, name };
}

export interface CategoryChoice {
  /** categoryNameKey of the name: stable React key and identity of the chip. */
  key: string;
  /** Spelling shown and saved: the existing category's, or the suggestion as written. */
  name: string;
  icon: string | null;
  /** True when no category of the user has this name: saving will create it. */
  isNew: boolean;
  selected: boolean;
}

/**
 * Chips for a "pick categories by name" panel (legacy planner AI recipe): every existing
 * category, plus a chip for each suggested or selected name that matches none of them,
 * so nothing selected is ever invisible. Selection is by name key, never by exact spelling.
 */
export function buildCategoryChoices(
  categories: readonly Pick<Category, 'name' | 'icon'>[],
  selectedNames: readonly string[],
  suggestedNames: readonly string[] = []
): CategoryChoice[] {
  const selectedKeys = new Set(selectedNames.map(categoryNameKey).filter(Boolean));
  const choices: CategoryChoice[] = [];
  const seen = new Set<string>();
  for (const category of categories) {
    const key = categoryNameKey(category.name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    choices.push({ key, name: category.name, icon: category.icon ?? null, isNew: false, selected: selectedKeys.has(key) });
  }
  for (const raw of [...suggestedNames, ...selectedNames]) {
    const key = categoryNameKey(raw);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    choices.push({ key, name: normalizeCategoryName(raw), icon: null, isNew: true, selected: selectedKeys.has(key) });
  }
  return choices;
}

/** Adds the name if no selected name has its key, otherwise removes every name with that key. */
export function toggleCategoryName(selectedNames: readonly string[], name: string): string[] {
  const key = categoryNameKey(name);
  if (!key) return [...selectedNames];
  const without = selectedNames.filter(selected => categoryNameKey(selected) !== key);
  return without.length === selectedNames.length ? [...selectedNames, normalizeCategoryName(name)] : without;
}

/** The names to save: one per selected chip, in chip order, existing spelling first. */
export function selectedChoiceNames(choices: readonly CategoryChoice[]): string[] {
  return choices.filter(choice => choice.selected).map(choice => choice.name);
}
```

**`src/lib/utils/recipe-categories.ts`** — replaced (signature extended with an optional parameter)
```ts
import type { Recipe } from '@/types';

/**
 * Removes repeated ids and, when the user's categories are known, ids of deleted
 * categories. `knownCategoryIds` null/omitted = the categories are not loaded (or failed
 * to load): nothing is pruned, because pruning against an empty list would strip every
 * category from the recipe.
 */
export function pruneCategoryIds(
  ids: readonly string[],
  knownCategoryIds?: ReadonlySet<string> | null
): string[] {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  return knownCategoryIds ? unique.filter(id => knownCategoryIds.has(id)) : unique;
}

/**
 * Dual-read categoria: preferisce categoryIds[]; fallback al legacy categoryId
 * per ricette pre-migrazione. Da usare OVUNQUE si legga la categoria di una ricetta.
 *
 * The result never repeats an id. Pass the ids of the user's categories to drop those of
 * deleted categories: a deleted category's id stays on its recipes (no batch cleanup)
 * and is pruned here on read and by the recipe form on the next save.
 */
export function getRecipeCategoryIds(
  recipe: Pick<Recipe, 'categoryIds' | 'categoryId'>,
  knownCategoryIds?: ReadonlySet<string> | null,
): string[] {
  const raw = recipe.categoryIds?.length
    ? recipe.categoryIds
    : recipe.categoryId ? [recipe.categoryId] : [];
  return pruneCategoryIds(raw, knownCategoryIds);
}
```
(The two Italian docblock lines are today's, kept verbatim.)

**`src/lib/utils/recipe-seasons.ts`** — new
```ts
import type { Recipe, Season } from '@/types';
import { ALL_SEASONS } from '@/lib/constants/seasons';

/**
 * Dual-read season: prefers `seasons[]`; falls back to the legacy single `season` for
 * recipes never re-saved since the migration. Same rule as getRecipeCategoryIds: an empty
 * array falls back too. Read a recipe's seasons only through here.
 */
export function getRecipeSeasons(recipe: Pick<Recipe, 'seasons' | 'season'>): Season[] {
  if (recipe.seasons?.length) return Array.from(new Set(recipe.seasons));
  return recipe.season ? [recipe.season] : [];
}

/** A season pill of a recipe list: one season, «Tutte le stagioni», or no filter. */
export type SeasonFilter = Season | 'all';

/**
 * The one season rule of the app: the cookbook list, the planner's recipe picker and
 * the shuffle (`matchesSeason`) all call it.
 *
 * - 'all': every recipe.
 * - a recipe with no season at all counts as «Tutte le stagioni» (owner's choice): nothing
 *   restricts it, so it is listed under every pill. The AI assistant saves no season when
 *   none was chosen, and those recipes must not vanish from a season filter.
 * - 'tutte_stagioni': recipes marked «Tutte le stagioni» and untagged ones.
 * - a season: recipes of that season, plus the two kinds above.
 */
export function recipeMatchesSeasonFilter(
  recipe: Pick<Recipe, 'seasons' | 'season'>,
  filter: SeasonFilter
): boolean {
  if (filter === 'all') return true;
  const seasons = getRecipeSeasons(recipe);
  if (seasons.length === 0) return true;
  return seasons.includes(filter) || seasons.includes('tutte_stagioni');
}

/**
 * Count shown next to each season pill, with the same predicate as the filter: the count
 * of «Estate» is exactly what «Estate» lists. Counts therefore overlap and do not sum to
 * the total («Tutte le stagioni» and untagged recipes are counted under every season).
 */
export function countRecipesBySeason(
  recipes: readonly Pick<Recipe, 'seasons' | 'season'>[]
): Record<Season, number> {
  const counts = Object.fromEntries(ALL_SEASONS.map(season => [season, 0])) as Record<Season, number>;
  for (const recipe of recipes) {
    for (const season of ALL_SEASONS) {
      if (recipeMatchesSeasonFilter(recipe, season)) counts[season] += 1;
    }
  }
  return counts;
}
```
(The comment says «owner's choice» without the D-number: series labels never enter code.)

**`src/lib/utils/display-number.ts`** — new
```ts
/**
 * The number to show for an optional recipe figure (minutes, servings), or null to show
 * nothing.
 *
 * WHY: `{recipe.prepTime && <span/>}` renders a bare «0» when the value is 0, and 0 is what
 * the form and the AI save store for "no time given". Gate on the result with `!= null`.
 */
export function positiveOrNull(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}
```

### 4.3 Hook — `src/lib/hooks/useCategories.ts` (new)

```ts
'use client';

import { useMemo, useState } from 'react';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { getUserCategories } from '@/lib/firebase/categories';
import { useAuth } from '@/lib/hooks/useAuth';
import type { Category } from '@/types';

/** The user's categories: one cache entry shared by every page that shows them. */
export const categoriesQueryKey = (uid: string) => ['categories', uid] as const;

/** Call after EVERY category write (page CRUD, assistant save, planner save). */
export function invalidateCategories(queryClient: QueryClient, uid: string): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: categoriesQueryKey(uid) });
}

export interface UseCategoriesResult {
  categories: Category[];
  /** Ids of the loaded categories; null while loading or after a failure (never prune then). */
  knownCategoryIds: ReadonlySet<string> | null;
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
}

const NO_CATEGORIES: Category[] = [];

export interface UseCategoriesOptions {
  enabled?: boolean;
  /**
   * For callers that WRITE based on the known ids (the recipe form prunes deleted ids at
   * save): refetch on mount and report `knownCategoryIds` only once a read newer than the
   * mount has landed. A cached list up to `staleTime` old can miss a category another
   * device just created and assigned — pruning against it would delete a live category.
   */
  freshRead?: boolean;
}

export function useCategories(options?: UseCategoriesOptions): UseCategoriesResult {
  const { user } = useAuth();
  const freshRead = options?.freshRead ?? false;
  const [mountedAt] = useState(() => Date.now());
  const query = useQuery({
    enabled: (options?.enabled ?? true) && !!user,
    queryKey: categoriesQueryKey(user?.uid ?? ''),
    queryFn: () => getUserCategories(user!.uid),
    ...(freshRead ? { refetchOnMount: 'always' as const } : {}),
  });
  const categories = query.data ?? NO_CATEGORIES;
  const trusted = query.isSuccess && (!freshRead || query.dataUpdatedAt >= mountedAt);
  const knownCategoryIds = useMemo(
    () => (trusted ? new Set(categories.map(category => category.id)) : null),
    [trusted, categories]
  );
  return {
    categories,
    knownCategoryIds,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: () => { void query.refetch(); },
  };
}
```
27 adds `status: queryView(...)` to this result (additive). After a failed refetch React Query keeps the
old `data` with `isError` true and `isSuccess` false: `categories` stays the cached list, `knownCategoryIds`
is `null`.

### 4.4 Firebase — `src/lib/firebase/categories.ts`

- Docblock :16-29: `generateColorFromName` → `pickCategoryColor` (`@/lib/constants/category-colors`).
- `DEFAULT_CATEGORIES` :47-53: colours of decision 10, otherwise unchanged (13 reads it).
- `generateColorFromName` :146-159: deleted.
- `deleteCategory` :113-127: docstring rewritten — «Recipes keep the id (no batch cleanup): readers drop
  unknown ids through `getRecipeCategoryIds(recipe, knownCategoryIds)` and the recipe form removes it at
  the next save.» Signature unchanged.
- `createCategoryIfNotExists(userId: string, categoryName: string): Promise<string>` — signature unchanged:
  ```ts
  const name = normalizeCategoryName(categoryName);
  if (!name) throw new Error('Nome categoria vuoto');
  const categories = await getUserCategories(userId);
  const existing = findCategoryByName(categories, name);
  if (existing) return existing.id;
  return createCategory(userId, {
    name,
    icon: generateIconFromName(name),
    color: pickCategoryColor(name),
    order: nextCategoryOrder(categories),
    isDefault: false,
  });
  ```
  JSDoc: «Matching: trimmed, case-insensitive (categoryNameKey)»; keeps 04's «only when calls do not
  overlap: use resolveCategoryIds».
- `resolveCategoryIds` (04): unchanged.

### 4.5 Components and pages

**`src/components/ui/color-palette-picker.tsx`** — the array :15-28 and its WHY comment move to
`category-colors.ts`; the file does `import { CATEGORY_COLOR_PRESETS } from '@/lib/constants/category-colors';`
and `export { CATEGORY_COLOR_PRESETS };`. Component unchanged.

**`src/app/(dashboard)/categorie/page.tsx`** — `GestioneCategoriePage`:
- Reads `const { categories, isLoading, isError, refetch } = useCategories();` — `loadCategories`, its
  effect and the `categories`/`loading` state go. `useAuth` from `@/lib/hooks/useAuth`.
- `isError` → `<StatusBanner tone="danger" icon={<AlertTriangle className="h-5 w-5" />} title="Impossibile
  caricare le categorie" description="Controlla la connessione e riprova." action={<Button variant="outline"
  onClick={refetch}>Riprova</Button>} />` (`AlertTriangle` from `lucide-react`, as on
  `ricette/page.tsx:16,19`; `icon` is required, `status-banner.tsx:8`). `const loadFailed = isError &&
  categories.length === 0;` — when `loadFailed`, the list and the create form are not rendered (they would
  compute order and duplicates on nothing); when a refetch fails with a list already cached, the banner
  shows above the list and form, which stay usable on the cached data.
- `const [pending, setPending] = useState<'create' | 'update' | 'delete' | null>(null);`
- Create: `if (!user || pending) return; const check = validateCategoryName(newCategoryName, categories);
  if (!check.ok) { toast.error(check.message); return; }` → `createCategory(user.uid, { name: check.name,
  icon: newCategoryIcon, color: newCategoryColor, order: nextCategoryOrder(categories), isDefault: false })`
  → reset fields (colour `DEFAULT_CATEGORY_COLOR`) → `await invalidateCategories(queryClient, user.uid)`;
  `catch` → `toast.error('Impossibile creare la categoria. Riprova.')`; `finally` → `setPending(null)`.
- Update: same shape with `validateCategoryName(editingCategory.name, categories, editingCategory.id)`;
  writes `{ name: check.name, icon: editingCategory.icon ?? '', color: editingCategory.color ||
  DEFAULT_CATEGORY_COLOR }` (never `undefined`; `||` like the picker's fallback, so a saved `color: ''`
  is written as the terracotta the picker shows); message «Impossibile salvare la categoria. Riprova.».
- Delete: the ad-hoc `Dialog` :270-292 is replaced by
  ```tsx
  <ConfirmDialog
    open={!!deletingCategory}
    onOpenChange={(open) => { if (!open) setDeletingCategory(null); }}
    title="Elimina categoria"
    description={`Vuoi eliminare «${deletingCategory?.name ?? ''}»? Le ricette che la usano non vengono eliminate: perdono soltanto questa categoria. L'azione non si può annullare.`}
    confirmLabel="Elimina"
    isConfirming={pending === 'delete'}
    onConfirm={handleDeleteCategory}
  />
  ```
  `handleDeleteCategory` closes the dialog only on success; failure → «Impossibile eliminare la categoria. Riprova.».
- Initial colour `useState(DEFAULT_CATEGORY_COLOR)` (:46); edit fallback `editingCategory.color ||
  DEFAULT_CATEGORY_COLOR` (:254) — a saved legacy colour is shown as is (no swatch selected) and is kept
  unless the user picks another.
- Buttons: «Crea Categoria» `disabled={pending !== null}`, label «Salvataggio…» while `pending === 'create'`;
  «Salva Modifiche» same with `'update'`.
- Docblock :27-39 rewritten: React Query read shared with /ricette and the form; deletion leaves the id on
  recipes, dropped on read and at the next save.

**`src/app/(dashboard)/ricette/page.tsx`** — `RecipesPage`:
- `const { categories, knownCategoryIds } = useCategories();` replaces :41-46 (and the
  `getUserCategories`/`useQuery` imports).
- :61-67 → `filtered = filtered.filter(recipe => recipeMatchesSeasonFilter(recipe, selectedSeason));`
  (`selectedSeason` keeps type `Season | 'all'`, i.e. `SeasonFilter`).
- :77-84 → `recipes.filter(recipe => recipeMatchesSeasonFilter(recipe, selectedSeason))`.
- :86-101 → `useMemo(() => countRecipesBySeason(recipes), [recipes])`.
- :104-111 → `for (const categoryId of getRecipeCategoryIds(recipe, knownCategoryIds))`, deps add
  `knownCategoryIds`.
- Docblock :22-32: «Season filter: `recipeMatchesSeasonFilter`, the rule shared with the planner's picker and
  the shuffle — a season also lists «Tutte le stagioni» recipes and recipes with no season».

**`src/components/recipe/category-selector.tsx`** — `CategorySelector({ selectedCategoryIds, onChange })`,
props unchanged: reads `useCategories()`; `isLoading` → «Caricamento categorie...»; `isError` → «Impossibile
caricare le categorie.» + a `type="button"` «Riprova» calling `refetch`, instead of «Nessuna categoria
disponibile…»; chips unchanged.

**`src/components/recipe/recipe-form.tsx`** (on 15's code) — at the top of `RecipeForm`:
`const { knownCategoryIds } = useCategories({ freshRead: true });`. In `handleSubmit`, after validation:
`const current = { ...form, categoryIds: pruneCategoryIds(form.categoryIds, knownCategoryIds) };` → create
`createRecipe(user.uid, buildNewRecipeData(current))`, edit `buildRecipePatch(initialRef.current, current,
deleteField)`. The draft and the dirty check keep reading `form`: the pruning runs at submit only, so opening
a recipe with an orphan does not mark the form dirty. With `knownCategoryIds === null` (fresh read in
flight or failed) `pruneCategoryIds` only dedupes. `recipeToFormState` reads seasons with
`getRecipeSeasons(recipe)` instead of its inline ternary (15 § `recipeToFormState`; body change in
`recipe-form-state.ts`, no signature change).

**`src/components/recipe/recipe-card.tsx`** — `RecipeCard`:
```tsx
const totalTime = positiveOrNull(recipe.totalTime);
const servings = positiveOrNull(recipe.servings);
const calories = positiveOrNull(recipe.caloriesPerServing);
const seasonsToShow = getRecipeSeasons(recipe);
```
Footer gate `{(totalTime != null || servings != null || calories != null) && (...)}`, each span on
`x != null`, separators `{totalTime != null && servings != null && <span>·</span>}` and
`{(totalTime != null || servings != null) && calories != null && <span>·</span>}`. Category badges
unchanged code; `getRecipeCategoryIds` now dedupes, so no repeated badge or React key.

**`src/components/recipe/recipe-detail.tsx`** — `RecipeDetail`: `seasonsToShow = getRecipeSeasons(recipe)`
(:76); meta row :122-145 gates on `positiveOrNull(recipe.servings | prepTime | cookTime | totalTime) != null`.
The calories ternary below is untouched.

**`src/components/recipe/extracted-recipe-preview.tsx`** (on 01/04's code) — the prep and cook lines gate on
`positiveOrNull(recipe.prepTime) != null` / `positiveOrNull(recipe.cookTime) != null`.

**`src/components/meal-planner/NewRecipeReviewCard.tsx`** — props unchanged.
```tsx
const suggestedNames = slot.suggestedCategoryName ? [slot.suggestedCategoryName] : [];
const [selectedCategories, setSelectedCategories] = useState<string[]>(
  () => suggestedNames.map(normalizeCategoryName).filter(Boolean)
);
// after the early return:
const choices = buildCategoryChoices(categories, selectedCategories, suggestedNames);
```
Chips iterate `choices` (`key={choice.key}`, `aria-pressed={choice.selected}`, `onClick={() =>
setSelectedCategories(prev => toggleCategoryName(prev, choice.name))}`); a new name shows, after the name,
`<span className="text-[0.65rem] font-medium uppercase tracking-wide opacity-80">nuova</span>`.
`handleSave` → `onSave(slot, selectedChoiceNames(choices), selectedSeasons)`. :121 →
`{positiveOrNull(recipe.prepTime) != null && <span>{recipe.prepTime} min prep</span>}`. :105
`hover:text-primary-700` → `hover:text-primary/80`. (`bg-accent/8` :77 stays: 33.)

**`src/components/meal-planner/RecipePickerPanel.tsx`** — `SEASONS_WITH_ALL: SeasonFilter[] = ['all',
'primavera', 'estate', 'autunno', 'inverno', 'tutte_stagioni']`; `useState<SeasonFilter>('all')`; the pill
label for `'all'` stays «Tutte» (:109 compares with `'all'`); :61-66 → `if (!recipeMatchesSeasonFilter(recipe,
seasonFilter)) return false;`. Under «Estate» the picker now lists «Tutte le stagioni» recipes and keeps the
untagged ones. The docblock :26-37 gains «Season filter: `recipeMatchesSeasonFilter`, same rule as the cookbook
list and the shuffle». The `'tutti'` category sentinel is untouched.

### 4.6 Hook, utilities and pages of the planner and the assistant

- **`src/lib/utils/meal-plan-shuffle.ts`** — `matchesSeason(recipe: Recipe, season: Season): boolean`,
  signature unchanged (callers :108, :148; 26 keeps calling it), body replaced by the shared predicate:
  ```ts
  import { recipeMatchesSeasonFilter } from './recipe-seasons';

  /**
   * True when a recipe fits the season: same rule as the cookbook list and the planner's
   * picker (recipeMatchesSeasonFilter) — its season, «Tutte le stagioni», or no season.
   */
  export function matchesSeason(recipe: Recipe, season: Season): boolean {
    return recipeMatchesSeasonFilter(recipe, season);
  }
  ```
- **`src/lib/hooks/useMealPlanner.ts`** —
  - `reshuffleSlot: (dayIndex: number, mealType: MealType, recipes: Recipe[], knownCategoryIds: ReadonlySet<string> | null) => Promise<void>`
    (interface :81 and implementation :426): `categoryIds: currentRecipe ? getRecipeCategoryIds(currentRecipe, knownCategoryIds) : []`.
  - `saveNewRecipeToCookbook`: right after `resolveCategoryIds`, `invalidateCategories(queryClient, user.uid)`
    (next to the existing `recipesQueryKey` invalidation).
- **`src/app/(dashboard)/pianificatore/page.tsx`** — `const { knownCategoryIds } = useCategories();` at the
  top of the page; `handleReshuffleSlot` (:181) passes it to `reshuffleSlot`. The mount-time
  `getUserCategories` read (:134-137, `setCategories` only there) stays for display (31). Why not a `Set`
  built from that state: `handleSaveNewRecipe` (:292) never reloads it, so a category created by «Salva nel
  ricettario» would be missing and ↺ on that slot would prune a live category.
- **`src/lib/hooks/useAiAssistant.ts`** (04) — `saveEntry`: after the `recipesQueryKey(uid)` invalidation,
  `invalidateCategories(ctx.queryClient, uid)`.
- **`src/lib/utils/ai-assistant-state.ts`** (04) — `normalizeCategoryNames`: `const key = categoryNameKey(raw)`
  and `name = normalizeCategoryName(raw)`; same output on 04's tests.
- **`src/lib/utils/cookbook-context.ts`** (04) — `summarizeCookbook` reads seasons with `getRecipeSeasons`.

### 4.7 Other surfaces

- **`e2e/support/backend.ts`** — 15's `seedCategory(user: TestUser, name: string): Promise<string>` gains a
  third, optional parameter: `seedCategory(user: TestUser, name: string, options?: { order?: number; color?:
  string; icon?: string }): Promise<string>`. Defaults stay 15's (`order: 0`, `isDefault: false`,
  `createdAt`); the default `color` is `'#C25A3C'` (the first preset); `icon` is written only when given.
  15's call sites compile unchanged. `seedRecipe` is not changed: seasons, `categoryIds`, `prepTime`,
  `cookTime` and `totalTime` of a fixture go through 15's `extra` (a `null` value removes the key).
- No route, rule, index or environment change.

### 4.8 Indirect readers (re-measured)

| Reader | Effect | Action |
|---|---|---|
| `meal-plan-shuffle.ts:146, :153` (excluded/preferred) | ids compared with existing categories; dedupe harmless | none |
| `meal-plan-shuffle.ts:108, :148` (`matchesSeason` callers: re-roll tier 1, seasonal pool) | same answers through the delegate on every reachable recipe | none |
| `RecipePickerPanel.tsx:69, :149` | dedupe; category filter offers only existing ids | none beyond § 4.5 |
| `buildPlannerRecipeData` (09), `buildRecipeDataFromPreview` (04) | already dedupe on write | none |
| `ExtractedRecipePreview` category chips (04) | case-insensitive via `normalizeCategoryNames`, now on `categoryNameKey` | none |
| `chat-recipe/route.ts:223`, `recipe-chat-input.tsx:211` | consume the summary seasons | none (04 owns) |
| Statistics, shopping list, pantry | read neither categories nor seasons | none |
| `MealPlanSetupForm.tsx:86-96` (rules by id, never persisted) | a deleted id cannot be offered | none |
| `e2e/auth-recipes.spec.ts`, `plan-shopping.spec.ts` | use `seedRecipe` defaults | unchanged |

---

## 5. Constraints and traps

- **Never persist `undefined`** (CLAUDE.md Firebase) — here this means the category update writes
  `icon ?? ''` and `color || DEFAULT_CATEGORY_COLOR`, and the form's pruned `categoryIds` goes through 15's
  patch: an emptied array is written as `categoryIds: []` (never `undefined`), and the legacy `categoryId` is
  deleted with `deleteField()`.
- **Read categories only through `getRecipeCategoryIds()`** (CLAUDE.md, AGENTS.md:74) — here this means the
  new parameter is optional and every current call site compiles unchanged; no reader touches
  `recipe.categoryId`.
- **`[] + legacy` falls back to legacy** (AGENTS.md:290; G2-5 notes) — here this means the test pins it as
  wanted behaviour, and `getRecipeSeasons` follows the same rule.
- **One season rule** (D65) — here this means no season check is written inline anywhere: the list, the
  picker and the shuffle call `recipeMatchesSeasonFilter`, and `matchesSeason` stays a delegate with its
  own name only because 26 builds on it. An untagged recipe is never «out of season», so `buildCandidatePool`
  keeps it in the seasonal pool exactly as today.
- **Prune only after a successful load** (G2-2 trap) — here this means `knownCategoryIds` is `null` unless
  `isSuccess`, an empty `Set` is never built from a failed query, and the form (`freshRead`) also ignores a
  cached read older than its mount.
- **React Query stale cache after write** (AGENTS.md:69) — here this means `invalidateCategories` after every
  category write, in three files.
- **`enabled: !!user`** (CLAUDE.md React Query) — here this means `useCategories` is disabled without a user.
- **No `onSnapshot`** — the shared query is a plain `getDocs`.
- **Destructive confirmations use `ConfirmDialog`; validation uses `react-hot-toast`** (CLAUDE.md) — here this
  means the delete dialog and every error/validation message on the Categorie page.
- **Category swatches from `CATEGORY_COLOR_PRESETS`; existing colours not migrated** (AGENTS.md:323) — here
  this means three creation paths use the presets and no saved category is rewritten.
- **Nonexistent OKLCH scale** (AGENTS.md:62) — here this means `hover:text-primary-700` → `hover:text-primary/80`.
- **Filter counts on the upstream subset** (AGENTS.md:73) — here this means category counts stay on
  `recipesForCategoryFilter`, now built with the season predicate.
- **Touch: don't hide controls behind hover** — the «nuova» marker is always visible.
- **Series labels never in code** — comments say «owner's choice», no D-number or defect id.
- **Legacy planner AI slots stay visible and savable** (AGENTS.md:399) — the card keeps its flow; only the
  chips change.

---

## 6. Tests

Each test names the mutation that turns it red.

### Jest, pure
`src/lib/utils/recipe-categories.test.ts` (new)
- "should prefer categoryIds over the legacy categoryId" — mutation: legacy first → red.
- "should fall back to the legacy categoryId when categoryIds is empty or missing" — mutation: `length ?`
  → `??` → `{ categoryIds: [], categoryId: 'x' }` gives `[]`, red.
- "should return no ids when neither field is set" — mutation: return `[undefined]`-style fallback → red.
- "should never repeat an id" — mutation: drop `new Set` → red.
- "should drop ids of deleted categories only when the categories are known" — `{['a','dead']}` with
  `Set(['a'])` → `['a']`, with `null` → both — mutation: prune with `knownCategoryIds ?? new Set()` → the
  null case red; no prune → known case red.

`src/lib/utils/recipe-seasons.test.ts` (new)
- "should list «Tutte le stagioni» recipes under every season" — mutation: drop `|| includes('tutte_stagioni')` → red.
- "should list an untagged recipe under every season pill" — `{}` matches `primavera`, `estate`, `autunno`,
  `inverno` and `tutte_stagioni` — mutation: drop `if (seasons.length === 0) return true;` → red.
- "should never list a single-season recipe under «Tutte le stagioni»" — `{ seasons: ['estate'] }` does not
  match `'tutte_stagioni'` — mutation: treat the `'tutte_stagioni'` pill like `'all'` → red.
- "should read the legacy season, also behind an empty array" — mutation: `seasons ?? legacy` → red.
- "should count exactly what each pill lists" — fixture written in the test: «Panzanella» `{ seasons:
  ['estate'] }`, «Minestra» `{ seasons: ['tutte_stagioni'] }`, «Torta» `{}`, «Legacy estate» `{ season:
  'estate' }`, «Legacy tutte» `{ season: 'tutte_stagioni' }`, «Vuoto + legacy» `{ seasons: [], season:
  'inverno' }`, «Doppia» `{ seasons: ['estate', 'estate'] }` → `{ primavera: 3, estate: 6, autunno: 3,
  inverno: 4, tutte_stagioni: 3 }` (values run in the planning session) — mutation: count with `includes` only → red.

`src/lib/utils/category-names.test.ts` (new)
- "should treat names that differ in case or outer spaces as the same" — mutation: no `trim` in key → red.
- "should refuse an empty and a duplicate name and accept a category's own rename" — mutation: drop
  `existing.id !== editingId` → own rename refused, red.
- "should append after the highest order, not after the count" — `[{1},{7},{3}]` → 8 — mutation: `length + 1` → red.
- "should show a chip for a suggested name that matches no category and keep it after deselection" —
  mutation: build chips from `selectedNames` only → chip gone, red.
- "should map a suggestion onto the existing category whatever its case" — `'zuppe'` + «Zuppe» → one chip
  «Zuppe» selected, `selectedChoiceNames` = `['Zuppe']` — mutation: exact comparison → extra chip, red.
- "should toggle by name key" — mutation: exact `includes` in toggle → `['zuppe','Zuppe']`, red.

`src/lib/constants/category-colors.test.ts` (new)
- "should pick a preset colour, the same for the same name in any case" — mutation: restore the neon array
  → not in presets, red; drop `toLocaleLowerCase` → «Zuppe» ≠ «zuppe», red.
- "should preselect a preset in the new-category form" — `DEFAULT_CATEGORY_COLOR` ∈ presets — mutation:
  `'#FF6B6B'` → red.

`src/lib/utils/display-number.test.ts` (new)
- "should hide zero, negative and non-finite figures" — mutation: `>= 0` → red.

`src/lib/utils/meal-plan-shuffle.test.ts` (existing, +1)
- "should read the legacy season, also behind an empty array" — `{ season: 'estate' }` matches `'estate'`,
  not `'inverno'`; `{ seasons: [], season: 'inverno' }` does not match `'estate'`; `{}` matches `'estate'` —
  mutation: today's own body (`recipe.seasons ?? legacy`) instead of the delegate → the empty array hides
  the legacy season, true for `'estate'`, red; a body without the legacy fallback → untagged → true for
  `'inverno'`, red.

### Jest, Firebase module (mocks `@/lib/firebase/config`, `firebase/firestore`)
`src/lib/firebase/categories.test.ts` (04's file, extended)
- "should seed default categories with preset colours" — every `DEFAULT_CATEGORIES[i].color` ∈ presets —
  mutation: today's colours → red.
- "should reuse a category whose stored name has outer spaces" — `getDocs` → `[{ name: ' Dolci ' }]`,
  `createCategoryIfNotExists('u', 'dolci')` → its id, `addDoc` not called — mutation: today's comparison → red.
- "should create a trimmed category after the highest order with a preset colour" — `'  Zuppe '`, existing
  orders 1, 7 → `addDoc` data `{ name: 'Zuppe', order: 8, color ∈ presets }` — mutation: `categories.length + 1`
  → 3, red; no trim → red.
- "should refuse an empty name" — `'   '` rejects, `addDoc` not called — mutation: drop the guard → red.

### Jest, hooks and components
`src/lib/hooks/useMealPlanner.test.tsx` (08's file, +2; `@/lib/utils/meal-plan-shuffle` mocked with
`requireActual` and `pickReshuffledRecipe` wrapped in `jest.fn`)
- "should ignore deleted categories when re-rolling" — slot recipe `{ categoryIds: ['dead'] }`,
  `reshuffleSlot(0, 'pranzo', recipes, new Set(['a']))` → `pickReshuffledRecipe` called with
  `categoryIds: []` — mutation: call `getRecipeCategoryIds(currentRecipe)` → `['dead']`, red.
- "should invalidate the categories after saving a legacy recipe" — `invalidateQueries` called with
  `{ queryKey: ['categories', 'u1'] }` — mutation: remove the call → red.

`src/lib/hooks/useAiAssistant.test.ts` (04's file, +1)
- "should invalidate the categories after a save" — mutation: remove the call → red.

`src/lib/hooks/useCategories.test.tsx` (new; `QueryClientProvider` with `retry: false`; mocks
`@/lib/hooks/useAuth` → `{ user: { uid: 'u1' } }`, `@/lib/firebase/categories`)
- "should know the loaded ids" — `getUserCategories` resolves `[{ id: 'a' }, { id: 'b' }]` →
  `knownCategoryIds` has `a` and `b` — mutation: always `null` → red.
- "should give no known ids when the categories fail to load" — `getUserCategories` rejects →
  `isError` true, `knownCategoryIds === null` — mutation: `new Set(categories.map(...))` without the
  `isSuccess` gate → empty `Set`, red.
- "should not trust a cached read older than a fresh-read caller" — `queryClient.setQueryData(['categories',
  'u1'], [{ id: 'a' }], { updatedAt: Date.now() - 60_000 })`, `getUserCategories` returns a never-resolving
  promise; `useCategories({ freshRead: true })` → `knownCategoryIds === null` while `useCategories()` → `{a}` —
  mutation: drop the `dataUpdatedAt >= mountedAt` gate → `{a}` for the fresh-read caller, red.

`src/components/recipe/recipe-form.test.tsx` (15's file; mocks extended with `@/lib/hooks/useCategories` →
`{ categories: [], knownCategoryIds: <per test>, isLoading: false, isError: false, refetch: jest.fn() }`;
the assertion reads `updateRecipe` of 15's `@/lib/firebase/firestore` mock)
- "should drop a deleted category at save only when the categories are known" — recipe `categoryIds: ['a',
  'dead']`, change the title, «Salva Modifiche» with `knownCategoryIds = new Set(['a'])` → `updateRecipe`
  patch `categoryIds: ['a']`; with `null` → the patch has no `categoryIds` — mutation: submit `form`
  instead of `current` → `categoryIds` absent in the first case, red; prune with `knownCategoryIds ?? new
  Set()` → `[]` in the second, red.

`src/app/(dashboard)/categorie/page.test.tsx` (new; `QueryClientProvider` with `retry: false`; mocks
`@/lib/hooks/useAuth` → `{ user: { uid: 'u1' } }`, `@/lib/firebase/categories`, `react-hot-toast`)
- "should show an error with Riprova when categories cannot be loaded" — `getUserCategories` rejects →
  «Impossibile caricare le categorie» and «Riprova»; no «Nessuna categoria trovata» — mutation: ignore
  `isError` → red.
- "should tell the user when creating a category fails" — `createCategory` rejects → `toast.error('Impossibile
  creare la categoria. Riprova.')` — mutation: console-only catch → red.
- "should not create twice on a double tap" — `createCategory` returns a pending promise; two clicks →
  called once, button disabled — mutation: no `pending` guard → called twice, red.

`src/components/recipe/recipe-card.test.tsx` (new)
- "should show no stray zero when a recipe has no times" — `{ totalTime: 0, servings: 4 }` → «4 porz.»
  present, no text node equal to `0`, no `·` — mutation: restore `recipe.totalTime &&` → red.
- "should show one badge for a repeated category and none for a deleted one" — `categoryIds: ['a','a','dead']`,
  categories `[a]` → one «A» badge — mutation: no dedupe → two, red.

`src/components/recipe/recipe-detail.test.tsx` (07's file, as 15 leaves it: its `QueryClientProvider`, its
mocks and its cases stay; +2)
- "should show no stray zero in the meta row" — prep/cook/total 0, servings 4 → only «4» and «porzioni» —
  mutation: restore `recipe.prepTime &&` → red.
- "should show the legacy season behind an empty array" — `{ seasons: [], season: 'estate' }` → «Estate»
  badge — mutation: today's `recipe.seasons || (recipe.season ? [recipe.season] : [])` (:76) → `[]` wins,
  no badge, red.

`src/components/recipe/extracted-recipe-preview.test.tsx` (04's file, +1)
- "should show no stray zero for a raw dish" — `cookTime: 0`, `prepTime: 10` → «Prep: 10 min», no `0` node —
  mutation: `x && x > 0 &&` → red.

`src/components/meal-planner/NewRecipeReviewCard.test.tsx` (new)
- "should select the existing category whatever the case of the suggestion" — suggestion `'zuppe'`,
  category «Zuppe» → «Zuppe» `aria-pressed="true"`; save → `onSave(slot, ['Zuppe'], [])` — mutation: exact
  match → red.
- "should show a new suggested category as a removable chip" — `'Minestre axolotl'` → button «Minestre axolotl
  nuova» pressed; tap → unpressed and still present; save → `onSave(slot, [], [])` — mutation: chips from
  `categories` only → not found, red.
- "should show no stray zero" — `prepTime: 0` → no `0` node — mutation: restore `recipe.prepTime &&` → red.

`src/components/meal-planner/RecipePickerPanel.test.tsx` (new)
- "should list «Tutte le stagioni» and untagged recipes under a season pill" — recipes `['estate']`,
  `['tutte_stagioni']`, `{}`, `['inverno']`; tap «Estate» → the first three listed, the fourth not —
  mutation: today's `hasSeasons` logic → the «Tutte le stagioni» recipe hidden, red; the predicate without
  its untagged line → the untagged recipe hidden, red.

### E2E — `e2e/categories-seasons.spec.ts` (new; one user `createTestUser('categorie')`; no AI)
Seeds: `seedCategory(user, name, options)` (§ 4.7) and 15's `seedRecipe(user, { …, extra })` — `extra: {
seasons: null }` removes the field, `extra: { seasons: ['estate'] }`, `extra: { categoryIds: [A, B, A] }`
override the defaults.
- "should list «Tutte le stagioni» and untagged recipes under every season and count them" — seeds
  «Panzanella fenicottero» `['estate']`, «Minestra ornitorinco» `['tutte_stagioni']`, «Torta axolotl»
  `seasons: null`, «Zuppa ornitorinco» `['inverno']` (first test of the file: no other recipe of the user
  exists yet, so the counts are exact); first asserts the four documents in Firestore have
  exactly those `seasons` (Torta without the field: fixture check); then «Filtra» → button «Estate (3)» →
  Panzanella, Minestra and Torta visible, Zuppa count 0; «Tutte le stagioni (2)» → Minestra and Torta only.
  Mutations: today's list filter → «Estate (1)» instead of «Estate (3)», red; the predicate without its
  untagged line → «Estate (2)», red.
- "should create a trimmed category once and show it in the cookbook filter at once" — seed «Primi
  fenicottero» `order: 7`; sign in (lands on /ricette: the categories query is cached); sidebar «Categorie»;
  name «  Legumi fenicottero  », «Crea Categoria» → `expect.poll` Firestore: one doc with name «Legumi
  fenicottero», `order 8`, `color '#C25A3C'`; type «legumi FENICOTTERO», create → toast «Esiste già la
  categoria «Legumi fenicottero»», Firestore count still 1; sidebar «Le mie ricette» (client navigation,
  within `staleTime`) → «Filtra» → the select has an option containing «Legumi fenicottero». Mutations: no
  trim (name with spaces), no duplicate check (count 2), `length + 1` (order 2), `'#FF6B6B'` default,
  no `invalidateCategories` (option missing) → each red.
- "should delete a category through the confirmation and drop it from the recipe at the next save" — seed
  «Vegano ornitorinco» (A, order 3), «Primi axolotl» (B, order 4), recipe «Risotto ornitorinco»
  `categoryIds: [A, B, A]`; /categorie → «Elimina» on A → dialog «Elimina categoria» → «Elimina» →
  Firestore: `categories/A` absent, recipe still `[A, B, A]` (tolerated); `page.goto('/ricette/{id}/edit')`
  (full load: empty cache, so the first categories read lands after the form's mount) → wait for the chip
  «Primi axolotl» (same query and render as the form's `knownCategoryIds`) → «Salva Modifiche» →
  `expect.poll` Firestore `categoryIds` equals `[B]` and `categoryId` absent. Mutation: submit without
  `pruneCategoryIds` → `[A, B, A]`, red.

Every new Jest file runs with `npx jest <file>` during the session; the whole suite and `npm run test:e2e`
run last (WORKFLOW § 2 obligation 4).

---

## 7. Guided verification

Pre-existing data is read in a new way (orphans, repeated ids, legacy `categoryId`/`season`, neon colours), so
phase A starts from the **mirror of the personal account** (WORKFLOW § 3, `e2e/mirror-dump.mjs` then
`e2e/mirror-load.mjs`), plus invented fixtures on a separate throwaway user.

Fixtures — `e2e/scratch/categorie-seed.mjs` (Admin SDK on the emulators): user «cuoco-axolotl» (local password
chosen by the script); categories «Primi fenicottero» (`#FF6B6B`, order 1), «Dolci ornitorinco» (order 7),
«Vegano axolotl» (order 3); recipes «Panzanella fenicottero» (`['estate']`, prep/cook/total 0, servings 4),
«Minestra ornitorinco» (`['tutte_stagioni']`), «Torta axolotl» (no seasons), «Zuppa fenicottero» (legacy
`season: 'inverno'`, legacy `categoryId` = Primi), «Risotto ornitorinco» (`['autunno']`, `categoryIds:
[Vegano, Dolci, Dolci]`); a
current-week plan with two legacy slots: «Crema fenicottero» `newRecipe` with `suggestedCategoryName:
'dolci ornitorinco'`, «Polenta axolotl» with `'Minestre axolotl'`.

- **A — Invarianza (mirror; expected first: zero recipes lose a live category; list season counts only
  grow, by the «Tutte le stagioni» and untagged recipes; the shuffle's season answer changes for zero
  recipes).** Script `e2e/scratch/categorie-invarianza.mjs` reads the mirrored `recipes` and `categories`,
  computes old vs new readings with the real modules and prints only numbers: recipes, recipes whose
  live-category set changed (expected 0), orphan ids dropped, repeated ids collapsed on read, documents whose
  only anomaly is a repeat (they keep it in the data, counted apart), untagged recipes, per-season old/new
  list counts (new − old = recipes with `tutte_stagioni` or no season, not already of that season), recipes
  whose `matchesSeason` answer differs for some season between today's body and the delegate (expected 0:
  only `seasons: []` with a legacy `season` can differ).
- **B — Cambio di contesto (fixture user and a new account; expected first).** Script
  `e2e/scratch/categorie-b.mjs`: (1) new account against existing account — an account registered through
  the form on the emulators (13's `newAccountCredentials('categorie-nuovo')` and `registerThroughForm`) has
  five default categories whose `color` values are decision 10's (Firestore read); the fixture user's
  «Primi fenicottero» still has `#FF6B6B` after its icon is changed from the page (a saved colour is never
  rewritten) and its edit form shows no swatch selected. (2) one rule, three readers — over the fixture
  recipes the script runs `recipeMatchesSeasonFilter` and `matchesSeason` in node for the four seasons and
  compares each answer with what the browser lists on /ricette and in the planner's picker under the same
  pill: identical sets.
- **C — Comportamento nuovo (fixture user; expected first).** Script with a real browser
  (`e2e/scratch/categorie-c.mjs`): C1 «Estate (3)» lists Panzanella, Minestra and Torta (untagged); C2
  «Inverno (3)» lists Minestra, Torta and Zuppa (legacy season), not Risotto; «Tutte le stagioni (2)» lists
  Minestra and Torta; C3 create «  Legumi axolotl », then «legumi AXOLOTL» → one doc, order 8,
  preset colour, toast; C4 delete «Vegano axolotl» via the dialog; edit-save «Risotto ornitorinco» →
  `categoryIds == [Dolci]`; C5 planner: «Salva nel ricettario» on «Crema fenicottero» → recipe `categoryIds ==
  [Dolci ornitorinco id]`, categories count unchanged; on «Polenta axolotl» → one new category «Minestre
  axolotl», colour ∈ presets, order 9 (max after C3 = 8; C4 removed order 3). The re-roll's knowledge of
  that new category is not observable here (no other recipe holds it, so ↺ draws from the whole cookbook
  either way); it is closed by the page reading `useCategories()` plus the Jest test «should invalidate the
  categories after saving a legacy recipe».
- **D — Sotto la UI (expected: Firestore matches C).** Each C step asserts on Firestore through
  `expect.poll` (counts, names, `order`, `color`, `categoryIds`, `categoryId` absent), never on the page alone.
- **E — Casi negativi (expected first).** (1) /categorie, name «   », «Crea Categoria» → toast «Scrivi un
  nome per la categoria», the user's `categories` count in Firestore unchanged. (2) Rename «Dolci
  ornitorinco» to «primi FENICOTTERO» → toast «Esiste già la categoria «Primi fenicottero»», the
  document's `updateTime` unchanged. (3) Through the rules, with 13's helpers and a second throwaway user:
  `deleteStatusAs(intruder, 'categories/<Dolci id>')` → 403 and `writeStatusAs(intruder, 'categories/<Dolci
  id>', { name: 'Intruso' }, { mask: ['name'] })` → 403, the owner's same PATCH → 200 as control (the name
  is written back after); the category still exists with the owner's `userId` (Admin read). No rule changes
  in this spec: the pair pins that the shared cache and the new page did not open a second door.
- **F — Giro guidato** (at the owner's go; windows opened with `scripts/collaudo-finestre.mjs`, already
  signed in as «cuoco-axolotl», one item per message; no click or credential dictated):
  1. `/ricette`, filters open on «Estate»: Minestra and Torta are there, Risotto is not, and the number on
     the pill equals the cards shown. Bug: Minestra or Torta missing, or a count different from the cards.
  2. «Panzanella fenicottero» card and its page: times absent, «4 porz.» / «4 porzioni» only. Bug: a lone «0».
  3. `/categorie`: the terracotta swatch is preselected; «Elimina» opens the standard dialog with the new
     wording; a duplicate name shows the toast. Bug: no swatch, old dialog, silent refusal.
  4. `/pianificatore`, legacy cards (one 390×844 window): «Dolci ornitorinco» selected on «Crema»;
     «Minestre axolotl» with «nuova» on «Polenta». Bug: no chip active, invisible new name.
  5. Slot editor → «Scegli la ricetta base» → «Estate»: Minestra and Torta listed, Zuppa and Risotto not.
     Bug: Minestra or Torta missing, or an «Inverno»/«Autunno» recipe listed.
  Not covered by the tour: dark mode of the «nuova» marker, offline category writes (§ 10), a real AI save
  (Jest covers the invalidation).
- **G — Ripristino** — delete the fixtures user and its documents, `e2e/scratch/categorie-*.mjs` and
  `e2e/scratch/mirror/`; close the windows by their tree (`--chiudi`); `node ~/.claude/processi-collaudo.mjs`
  → zero.

---

## 8. Rollout

- Firestore rules and indexes: none to deploy (no new query; `getUserCategories` keeps `(userId, order)`).
- Environment variables: none.
- Order: code only, one deploy.
- Owner-only steps: none.
- Closing measure: after deploy, on the owner's account, «Estate» on /ricette lists the «Tutte le stagioni»
  recipes and the recipes with no season, and its count equals the cards shown (phase A's numbers predict it).

---

## 9. Documentation

Net delta per document; the session measures each file before and after. No spec of the series before
this one (01-16 read) rewrites the CLAUDE.md «Recipe categories» section, the AGENTS.md lines :73, :74,
:209, :323, :387 or README :162, :1447, :1674: they start from the de6e64a text. AGENTS.md :290 starts from
the text spec 15 leaves (15 § 9 rewrites its «On save (edit)…» sentence around `buildRecipePatch()`).

- **CLAUDE.md, outside the two capped blocks** — net +409 (measured on the two texts, ≤ 450). «Recipe
  categories» (:109-112) gains two bullets after :111 (new: no existing bullet covers orphans or seasons):
  «- A deleted category's id stays on its recipes: pass `knownCategoryIds` (`useCategories()`, null until
  loaded) to `getRecipeCategoryIds()`; the form prunes at submit. Detail: AGENTS.md "Recipe Categories
  (multi)"» and «- Seasons: read via `getRecipeSeasons()`; list, planner picker and shuffle share
  `recipeMatchesSeasonFilter()` (`lib/utils/recipe-seasons.ts`): no season = «Tutte le stagioni», under every
  season». The cache key, the name rule and the colours live in AGENTS.md (below), not here.
- **CLAUDE.md «Recent Changes»** — this spec's dated entry (about 600 characters: one season rule with untagged
  = «Tutte le stagioni» under every season, shared category cache, Categorie page errors/duplicates/confirm,
  preset colours, orphans pruned, no stray «0») REPLACES the entry standing; the block keeps one entry. Net =
  new entry − replaced entry, measured by the session.
- **CLAUDE.md «Guided tests closed»** — one line for this guided test added (≈ 150 characters: A on the mirror,
  C-D green, tour F outcome); the oldest line the block holds at that point removed, so it keeps the latest 8
  (the full record stays in `doc/guide/guided-testing.md`). Net ≈ 0.
- **AGENTS.md** — net ≈ +650, each change in place:
  - Quick Reference «Filter counts computed on the full set» (:73), fix cell: «season counts stay on the full
    `recipes`» → «season counts come from `countRecipesBySeason(recipes)`, the filter's own predicate, so they
    overlap; `recipesForCategoryFilter` is built with `recipeMatchesSeasonFilter`» (+120).
  - Quick Reference «Multi-category recipe: reading `categoryId` directly» (:74), fix cell gains «The result
    never repeats an id; pass `knownCategoryIds` (from `useCategories()`, `null` until a successful read) where
    a deleted category's id would change behaviour (re-roll, counts)» (+200).
  - Query-key table row `['categories', uid]` (:209) → «`categoriesQueryKey(uid)` = `['categories', uid]` |
    Categories — read through `useCategories()`; `invalidateCategories()` after every category write (page
    CRUD, assistant save, planner save)» (+150).
  - «Recipe Categories (multi)» paragraph (:290), starting from the text spec 15 leaves (its rewritten
    `buildRecipePatch()` sentence stays as 15 wrote it): its subcategories sentence, already in CLAUDE.md «Recipe
    categories», leaves (−330); it gains the orphan policy («a deleted category's id stays on recipes; read
    pruning where it drives behaviour, save pruning in the form only against a read newer than its opening
    (`useCategories({ freshRead: true })`)») and the name rule («same name = `categoryNameKey`: trimmed,
    Italian lower case») (+330). Net 0.
  - «Category Colors» paragraph (:323): «(`color-palette-picker.tsx`)» → «(`lib/constants/category-colors.ts`,
    re-exported by the picker); the new-category default is `DEFAULT_CATEGORY_COLOR`, categories created
    without a choice get `pickCategoryColor(name)`» (+160 −60).
  - `buildShuffledSlots` season bullet (:387): «(`matchesSeason`: includes the season, `tutte_stagioni`, or a recipe without a
    season)» → «(`matchesSeason`, a delegate of `recipeMatchesSeasonFilter`: the season, `tutte_stagioni`, or no
    season — the same rule as the cookbook list and the picker)» (+80).
- **README.md** — net ≈ +150: :162 «Tutte le stagioni» bullet gains «; a recipe with no season counts as «Tutte
  le stagioni» and is listed under every season in the recipe filters and the planner» (+110); :1447
  `"#FF6B6B"` → `"#C25A3C"` (0); :1674 «by exact name» → «by name, trimmed and case-insensitive, resolved one
  at a time» (+40).
- **Draft Release Temp.md** — net ≈ +950. Fixed: «Tutte le stagioni» recipes and recipes with no season are
  listed under every season in the recipe filters and in the planner picker, counts included; new or edited
  categories appear at once in the filters; the Categories page refuses blank or duplicate names with a
  message, reports errors and uses the standard delete confirmation; new categories (defaults of a new
  account, AI-created) use the earthy palette; no stray «0» next to times; deleted categories no longer steer
  ↺ and are cleared when the recipe is saved; legacy planner AI recipes show their suggested category chip,
  new ones marked.
- **doc/guide/guided-testing.md** — net ≈ +700: the full record of this guided test (phases A-G, the mirror's
  numbers of phase A, the tour outcome).
- **DESIGN.md, WORKFLOW.md § 3** — unchanged (0).
- **Code comments** — `categories.ts` docblock and `deleteCategory`; `categorie/page.tsx` docblock;
  `ricette/page.tsx` docblock; `RecipePickerPanel` docblock (season rule); `meal-plan-shuffle.ts`
  `matchesSeason` docblock (§ 4.6); `types/index.ts:184-199` (categoryIds: deduped and pruned on read) and
  :200-214 (seasons: «Empty array or null = no seasonal restriction» → «no season = «Tutte le stagioni»;
  an empty array falls back to the legacy `season`; filter through `recipeMatchesSeasonFilter`»);
  `types/index.ts:366-367` and `suggest-category/route.ts:75-76`, starting from the text spec 04 leaves
  (04 § 4.3 rewrites them around `resolveCategoryIds`): «matched by name, trimmed and case-insensitive»;
  `extracted-recipe-preview.tsx:26`.

---

## 10. Out of scope

- Cooking-page halves of G1-tests-tooling-6 (silent errors on servings/ingredient/step toggles,
  `cotture-in-corso/page.tsx:82-84`) and of G1-tests-tooling-7 (`['cookingHistory', uid]` after «Termina
  cottura») → **25** (cooking-sessions-stats), which owns the same lines.
- A category write that waits forever offline (button stuck on «Salvataggio…»), double-tap lock with timeout
  → next planning session, area **assistente-ai-ricetta**, together with the recipe writes (28 § 10 leaves
  both there; 28's `runGuardedWrite` is the tool, and 28 already lets the delete `ConfirmDialog` close
  after 12 s).
- `getUserCategories` through server-certified reads, offline vs error vs empty for categories → **27**.
- Direct `getUserCategories` effects on the planner and assistant pages moved onto `useCategories` → **31**.
- `bg-accent/8` in `NewRecipeReviewCard.tsx:77`, `text-primary-600` in `ingredient-list.tsx:12`, chip touch
  sizes, `SeasonSelector` blue badge and `aria-pressed` → **33**.
- Idempotent first-access seeding of the default categories → **13** (values set here).
- Batch removal of a deleted category's id from recipes: not done (decision 1); revisitable in the next
  planning session (redesign).
- Visible category ordering (drag-and-drop) → next planning session (redesign).

---

## 11. Contracts and files

Created:
- `CATEGORY_COLOR_PRESETS`, `DEFAULT_CATEGORY_COLOR: string`, `pickCategoryColor(name: string): string` —
  `src/lib/constants/category-colors.ts`.
- `normalizeCategoryName(raw: string): string`, `categoryNameKey(name: string): string`,
  `findCategoryByName<T extends Pick<Category,'name'>>(categories: readonly T[], name: string): T | undefined`,
  `nextCategoryOrder(categories: readonly Pick<Category,'order'>[]): number`,
  `validateCategoryName(raw: string, categories: readonly Pick<Category,'id'|'name'>[], editingId?: string | null): CategoryNameCheck`,
  `CategoryChoice`, `buildCategoryChoices(categories, selectedNames, suggestedNames?): CategoryChoice[]`,
  `toggleCategoryName(selectedNames: readonly string[], name: string): string[]`,
  `selectedChoiceNames(choices: readonly CategoryChoice[]): string[]` — `src/lib/utils/category-names.ts`.
- `pruneCategoryIds(ids: readonly string[], knownCategoryIds?: ReadonlySet<string> | null): string[]` —
  `src/lib/utils/recipe-categories.ts`.
- `getRecipeSeasons(recipe: Pick<Recipe,'seasons'|'season'>): Season[]`, `SeasonFilter = Season | 'all'`,
  `recipeMatchesSeasonFilter(recipe: Pick<Recipe,'seasons'|'season'>, filter: SeasonFilter): boolean` (the one
  season rule: untagged = «Tutte le stagioni», D65),
  `countRecipesBySeason(recipes: readonly Pick<Recipe,'seasons'|'season'>[]): Record<Season, number>` —
  `src/lib/utils/recipe-seasons.ts`.
- `positiveOrNull(value: number | null | undefined): number | null` — `src/lib/utils/display-number.ts`.
- `categoriesQueryKey(uid)`, `invalidateCategories(queryClient, uid): Promise<void>`,
  `UseCategoriesOptions { enabled?: boolean; freshRead?: boolean }`,
  `useCategories(options?: UseCategoriesOptions): UseCategoriesResult` — `src/lib/hooks/useCategories.ts`.
- `seedCategory(user: TestUser, name: string, options?: { order?: number; color?: string; icon?: string }):
  Promise<string>` (15's helper, third parameter added) — `e2e/support/backend.ts`.

Changed explicitly:
- `getRecipeCategoryIds(recipe, knownCategoryIds?: ReadonlySet<string> | null): string[]` — optional second
  parameter; the result is now deduplicated. Every existing call compiles unchanged.
- `reshuffleSlot(dayIndex, mealType, recipes, knownCategoryIds: ReadonlySet<string> | null)` —
  `useMealPlanner.ts` (one caller, the planner page).
- `normalizeCategoryNames` (04) — body re-based on `categoryNameKey`; signature and output on 04's tests
  unchanged.
- `matchesSeason(recipe: Recipe, season: Season): boolean` — `src/lib/utils/meal-plan-shuffle.ts`, signature
  unchanged; body delegates to `recipeMatchesSeasonFilter(recipe, season)`; answers unchanged on every
  reachable recipe (only `seasons: []` with a legacy `season` now reads the legacy value).

Used: `normalizeCategoryNames`, `resolveCategoryIds`, `useAiAssistant` `saveEntry`, `summarizeCookbook`,
`ExtractedRecipePreview` and its test (04); `loadStatus`, `useMealPlanner.test.tsx` (08);
`buildPlannerRecipeData`, `runPlanOp` (09); `DEFAULT_CATEGORIES` read by the seeding (13);
`recipeToFormState`, `buildNewRecipeData`, `buildRecipePatch`, `recipe-form.test.tsx`, `seedCategory` and
`seedRecipe`'s `extra` (15); `recipe-detail.test.tsx` (07); `newAccountCredentials`, `registerThroughForm`,
`writeStatusAs`, `deleteStatusAs` (13, guided verification only).

Files touched:
- New: `src/lib/constants/category-colors.ts`, `src/lib/constants/category-colors.test.ts`,
  `src/lib/utils/category-names.ts`, `src/lib/utils/category-names.test.ts`, `src/lib/utils/recipe-seasons.ts`,
  `src/lib/utils/recipe-seasons.test.ts`, `src/lib/utils/recipe-categories.test.ts`,
  `src/lib/utils/display-number.ts`, `src/lib/utils/display-number.test.ts`, `src/lib/hooks/useCategories.ts`,
  `src/lib/hooks/useCategories.test.tsx`,
  `src/app/(dashboard)/categorie/page.test.tsx`, `src/components/recipe/recipe-card.test.tsx`,
  `src/components/meal-planner/NewRecipeReviewCard.test.tsx`,
  `src/components/meal-planner/RecipePickerPanel.test.tsx`, `e2e/categories-seasons.spec.ts`.
- Changed: `src/lib/utils/recipe-categories.ts`, `src/lib/firebase/categories.ts`,
  `src/lib/firebase/categories.test.ts`, `src/components/ui/color-palette-picker.tsx`,
  `src/app/(dashboard)/categorie/page.tsx`, `src/app/(dashboard)/ricette/page.tsx`,
  `src/components/recipe/category-selector.tsx`, `src/components/recipe/recipe-form.tsx`,
  `src/components/recipe/recipe-form.test.tsx`,
  `src/lib/utils/recipe-form-state.ts`, `src/components/recipe/recipe-card.tsx`,
  `src/components/recipe/recipe-detail.tsx`, `src/components/recipe/recipe-detail.test.tsx`,
  `src/components/recipe/extracted-recipe-preview.tsx`,
  `src/components/recipe/extracted-recipe-preview.test.tsx`, `src/components/meal-planner/NewRecipeReviewCard.tsx`,
  `src/components/meal-planner/RecipePickerPanel.tsx`, `src/lib/utils/meal-plan-shuffle.ts`,
  `src/lib/utils/meal-plan-shuffle.test.ts`, `src/lib/hooks/useMealPlanner.ts`,
  `src/lib/hooks/useMealPlanner.test.tsx`, `src/app/(dashboard)/pianificatore/page.tsx`,
  `src/lib/hooks/useAiAssistant.ts`, `src/lib/hooks/useAiAssistant.test.ts`,
  `src/lib/utils/ai-assistant-state.ts`, `src/lib/utils/cookbook-context.ts`, `src/types/index.ts`
  (comments), `src/app/api/suggest-category/route.ts` (comment), `e2e/support/backend.ts`, `CLAUDE.md`,
  `AGENTS.md`, `README.md`, `Draft Release Temp.md`, `doc/guide/guided-testing.md`.

---

## 12. Size and model

**L** — one area (categories and seasons) but many small surfaces: five new pure modules and a hook, two
pages, six components, the planner hook and page, three files of earlier specs (04's store and state, 15's
form state), fourteen test files and one E2E file. **Opus 5.5 · medium**: it reuses and changes contracts of
04, 08, 09 and 15 (`getRecipeCategoryIds` signature, `reshuffleSlot` signature, `normalizeCategoryNames`
body) and creates `useCategories`, which 27 and 31 extend. Nothing needs high: no migration, no security
boundary, the pure parts were run and type-checked in the planning session.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **L**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/17-categories-seasons-filters.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/17-categories-seasons-filters.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 17 nella tabella dell'indice passano a «implemented <data>»
```
