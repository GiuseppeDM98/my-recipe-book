# 07 — Shopping list companions: department override write, invalidation after recipe edits, re-adding a recipe

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 06 · **Size**: M · **Model**: Opus 5.5 · medium

Line numbers: commit de6e64a, 2026-12-10. This spec starts from the code left by spec 06
(shopping-persistence-circuit). Where 06 changes a file this spec also touches, the spec names the
06 contract it relies on (section 11) and never the 06 line numbers, which do not exist yet.

Perimeter: the companions of spec 06 — three defects, plus the owner's decision D50.

## 1. The problem today

### 1.1 G1-shopping-15 — the department override rewrites the whole map from a read (severity: low)

- File: `src/lib/firebase/department-overrides.ts`, function `setDepartmentOverride`, lines 32-40.
- What the code does:
  ```ts
  const current = await getDepartmentOverrides(userId);           // :37, getDoc via getUserProfile
  const next = { ...current, [canonicalKey]: departmentId };       // :38
  await updateDoc(doc(db, 'users', userId), { ingredientDepartmentOverrides: next }); // :39
  ```
- The caller `useDepartmentOverrides` (`src/lib/hooks/useDepartmentOverrides.ts:39-52`) is a
  `useMutation` with no serialization and no `isPending` guard. `lista-spesa/page.tsx:85-101` calls
  `setOverride.mutate` from two places: `handleAddCustom` (custom item with a department) and
  `handleSetDepartmentOverride` («Sposta in reparto»).
- Breaking case: slow network, the user moves «zenzero» and then «tofu» at once. Both mutations read
  `{}` before the first `updateDoc` is queued. They write `{zenzero}` and then `{tofu}`. The second
  write wins and «zenzero» goes back to its old department, though the toast «Spostato in…»
  (`useDepartmentOverrides.ts:49`) appeared. The same holds for «add custom item with a department»
  followed by a quick «Sposta».
- The documented reason is wrong. The comment at `department-overrides.ts:20-24` and the guide
  (`doc/guide/pantry-matching.md:179-182`) say that canonical keys contain spaces, so `FieldPath`
  would need fragile escaping. Measured in the planning session of 2026-12-10 (firebase
  10.14.1, no network): `new FieldPath('ingredientDepartmentOverrides', key)` takes the segments literally for
  `pomodor pelat`, `farin 00`, `zucchero a velo.fine`, `olio d'oliv`, `peperoncin/fresc`, `x[1]`
  and a backtick key. Only an empty segment throws (`Field names must not be empty`).
- The loss happens at least when both reads resolve before the first write is queued, which a slow
  network makes easy. Whether a write already queued is visible to the second `getDoc` was not
  measured; the fix removes the read, so the answer does not change the design.

### 1.2 G1-rq-perf-7 — recipe writes do not invalidate the derived shopping list (severity: medium)

- The list caches ingredients already aggregated from the plan's recipes under
  `['shoppingList', uid, weekStartDate]` (`src/lib/hooks/useShoppingList.ts:166-192`, `buildContributions`
  + `aggregateIngredients` at :181-182). Global `staleTime` is 2 min
  (`src/components/providers.tsx:25`), and a remount inside that window reuses the cache
  (comment at `useShoppingList.ts:408-416`).
- Recipe writers invalidate only the recipe keys:
  - `src/components/recipe/recipe-form.tsx`, `handleSubmit`, lines 517-522: `recipesQueryKey(user.uid)`
    and `['recipe', recipeId, user.uid]`.
  - `src/app/(dashboard)/ricette/[id]/page.tsx`, `handleConfirmDelete`, lines 39-50: only
    `recipesQueryKey(user.uid)` (:44).
  - `src/lib/hooks/useReorganizeRecipe.ts`, `apply.onSuccess`, lines 81-91: the two recipe keys
    (:86-87). Its doc comment states the gap as an accepted limit (:32-33).
- The only `['shoppingList', uid]` invalidations today: `useMealPlanner.ts:155`,
  `pianificatore/page.tsx:354`, `useAddToAdHocShoppingList.ts:29`.
- Breaking case: open the list («Ragù: 500 g macinato»), edit the Ragù to 800 g and save, come back
  through the sidebar within 2 minutes: the list still says 500 g. After deleting a planned recipe
  the list still lists its ingredients, and the user buys them.
- Not affected: `useEstimateNutrition` (writes nutrition only, which the list never shows —
  CLAUDE.md «Nutrition»); `assistente-ai/page.tsx:402` (creates new recipes, which no plan references
  yet).

### 1.3 G5-g5-adhoc-snapshot-vs-recipe-lifecycle-3 — pressing «Voglio preparare questo» again silently resets the group (severity: medium)

- `src/lib/firebase/shopping-adhoc.ts`, `addRecipeToAdHocShoppingList`, lines 39-70: when a group
  with the same `recipeId` exists it keeps only the group id (:47). It rebuilds every item with
  `crypto.randomUUID()`, `checked: false` and no `pantryIncluded` (:54-61), sets
  `addedAt: Date.now()` (:50) and replaces the group (:64-66).
- `src/components/recipe/recipe-detail.tsx:82-95`: the button is disabled only for
  `!hasIngredients || !user || isPending`. It never reads the ad-hoc list, so it cannot say the
  recipe is already there. `useAddToAdHocShoppingList.ts:30-34`: the toast says only «Lista della
  spesa aggiornata».
- Breaking case: the Carbonara group has 5 of 7 items checked, «sale» removed by hand, «pecorino»
  re-included with «Mi serve comunque». Halfway through the shop the user opens the recipe to
  re-read the doses and taps the button. The list shows 0/7, «sale» is back and «pecorino» is
  parked again in «Hai già in casa» (`useShoppingList.ts:572` reads `pantryIncluded !== true`).
- The replacement itself is a documented choice (AGENTS.md:408, README.md:201, comment
  `shopping-adhoc.ts:35-37`). The defect is the silent loss of progress, with no warning before or
  after. D50 settles it.
- Same root as spec 06's defects: the read-modify-write of the whole array (:43 then :68). Spec 06
  moves it into a transaction; this spec puts the state-keeping refresh inside that transaction.

---

## 2. Goal and acceptance criteria

Goal: a department move writes one key and loses nothing. A recipe write is visible on the next
visit to the list. Re-adding a recipe asks first and keeps the progress of unchanged items.

- **AC1** — `setDepartmentOverride` issues exactly one `updateDoc(ref, new FieldPath('ingredientDepartmentOverrides', key), departmentId)` and reads nothing.
  Proof: Jest `department-overrides.test.ts` › «writes one nested key without reading the profile».
- **AC2** — An override written by another device between page load and the move survives the
  move. A user without the field gets the map created.
  Proof: E2E `shopping-companions.spec.ts` › «should add a department override without touching the
  other keys» (Firestore: the map holds the old key, the admin-added key and the new key).
- **AC3** — An empty canonical key is rejected before any write.
  Proof: Jest › «rejects an empty key without writing».
- **AC4** — After «Salva Modifiche» on a planned recipe, the list reached by client-side navigation
  within 2 minutes shows the new quantity.
  Proof: E2E › «should show the edited quantity on the list right after saving the recipe».
- **AC5** — After deleting a planned recipe, the list reached by client-side navigation no longer
  shows its ingredients.
  Proof: E2E › «should drop a deleted recipe's ingredients from the list right away».
- **AC6** — Applying a section proposal invalidates `['shoppingList', uid]`.
  Proof: renderHook `useReorganizeRecipe.test.tsx` › «invalidates the shopping list after applying
  sections».
- **AC7** — The detail button reads «Voglio preparare questo» when the recipe has no ad-hoc group and
  «Già in lista · Aggiorna» when it has one; it is disabled while the ad-hoc list is loading.
  Proof: component test `recipe-detail.test.tsx` (three cases).
- **AC8** — With a group present, the tap opens a `ConfirmDialog`. The write starts only on
  «Aggiorna». «Annulla» writes nothing.
  Proof: component test › «asks before refreshing a recipe already in the list»; E2E › «should
  refresh a recipe already in the list after confirmation and keep the unchanged checks».
- **AC9** — Without a group, the tap writes at once, with no dialog.
  Proof: component test › «adds a recipe not in the list without asking»; E2E › «should add a recipe
  to the list without asking».
- **AC10** — On refresh, an item with the same canonical key and the same quantity as a previous item
  keeps that item's id, `checked`, `pantryIncluded` and every other per-item field. Name and
  quantity come from the recipe as it is now.
  Proof: Jest `shopping-state.test.ts` › «keeps the state of unchanged items»; E2E (Firestore: same
  item id, `checked: true`).
- **AC11** — Items whose quantity changed, items new to the recipe and items removed by hand come
  back unchecked and without `pantryIncluded`.
  Proof: Jest › «resets changed, new and removed items»; E2E (Firestore).
- **AC12** — Other groups are untouched. Trivial ingredients are never copied. No field is
  `undefined`. Each previous item is inherited at most once. A `null` quantity never throws. The
  refreshed group is built from named fields only: `addedAt` is renewed and a group-level field the
  rebuild does not name is dropped.
  Proof: Jest › five named cases (section 6.1, tests 1, 5, 6, 7, 9).
- **AC13** — The refresh is computed on the server's array inside the transaction: a group written by
  another device after the detail page loaded survives the refresh.
  Proof: E2E › «should keep a group added elsewhere when refreshing».

---

## 3. Decisions

Owner decisions that apply:
- **D50 (2026-12-10)** — «Voglio preparare questo» pressed again: «Chiedi e conserva» (tasto «Già in
  lista · Aggiorna», conferma, le voci uguali tengono la spunta). It is the option
  «Entrambe» of the question put to the owner: confirmation, then the check marks of equal items are kept. The option text the owner
  chose from also says that items removed by hand come back («Le voci tolte a mano però
  ricompaiono»).
- **A1 (2026-12-10, adopted by the planner, reversible)** — the app needs the network. A refresh
  that fails offline is reported by the existing error toast, not queued.
- Owner decisions bounding this spec, applied by other specs: D28 (deleted recipe in a meal → line
  in the list, spec 12), D56 (already-added memory, spec 23), D57 (cooked ad-hoc group, spec 22).

Choices adopted here, each reversible:
- **«Equal item» = same `canonicalIngredientKey` and same quantity.** Quantities compare parsed
  (dimension + base value: «500 g» = «0,5 kg»; a count also needs the same unit token), and fall back
  to trimmed, case-insensitive text when the parser cannot read them. Why: a check kept on a changed
  amount («3 uova» → «4 uova») would hide a purchase the user still has to make. When in doubt, the
  item comes back unchecked (same safe-failure doctrine as pantry matching).
- **A matched item keeps its previous id.** Why: `dismissedSuggestionIds` and `pantryInfoById` are
  keyed by item id (`useShoppingList.ts:533-556`), and any later per-item field (D56) rides along
  with no change to this code.
- **One-to-one matching in document order.** Two «Sale q.b.» before, three after: the first two
  inherit, the third is new.
- **Group-level fields are rebuilt explicitly, never spread.** `id` and `recipeId` from the previous
  group, `recipeTitle` from the recipe now, `addedAt` = now, always on a refresh. A group-level
  field the rebuild does not name is dropped: spec 22's cooked mark `AdHocShoppingRecipe.cookedAt`
  (D57 «Cucinata il…») does not survive a re-add, and the renewed `addedAt` no longer equals the
  `groupAddedAt` that spec 22's ad-hoc `CookingTarget` records when a cooking starts, so a cooking
  started before the re-add cannot mark the re-added group either. The cooked mark lapses when the group is added again: the behaviour wanted. Why: a
  group-level state added later must decide inside `upsertAdHocRecipeGroup` whether a refresh resets
  it, instead of surviving by accident.
- **Dialog wording** (Italian UI): title «Aggiornare gli ingredienti in lista?»; description «Le voci
  uguali a prima restano spuntate. Tornano in lista quelle che avevi tolto, e quelle cambiate nella
  ricetta ripartono da non spuntate.»; confirm «Aggiorna»; cancel «Annulla»; `variant="default"`
  (not destructive). Why: D50 asks for confirmation; the description states the one loss the
  document cannot avoid (no trace of hand-removed items).
- **Button while the ad-hoc list loads: disabled.** On a read error it behaves as «not in list» (no
  dialog). Why: the refresh keeps checks anyway, so the error path loses at most the warning about
  hand-removed items. The distinct error state belongs to spec 27. A refetch error with data already
  cached answers from the cached data (spec 06 doctrine: a failed read is not an empty list).
- **Stale cache saying «absent» while another device already added the group: accepted.** The tap
  writes with no dialog; the transaction finds the group on the server and refreshes it
  (`'updated'`), keeping the checks of unchanged items; the toast «Lista della spesa aggiornata» says
  what happened. Only the warning about hand-removed items is skipped. Why: `refetchOnMount: 'always'`
  would add a `users/{uid}` read to every detail visit, against spec 31's direction.
- **Recipe with a group but no ingredients left: the label follows the group, the button stays
  disabled** (`!hasIngredients`, `recipe-detail.tsx:34`, :85). It reads «Già in lista · Aggiorna»,
  disabled; the group leaves the list through «Togli». Why: an empty recipe has nothing to refresh,
  and a label that changed with the ingredient count would hide that the group is still there.
- **Override write: the variadic `updateDoc(ref, fieldPath, value)` form**, not the object form with a
  dotted key, which is not equivalent (a dotted string splits on the dot).
- **Invalidate in create mode too.** Why: `invalidateQueries` on an inactive query only marks it
  stale and costs no read; one unconditional line is simpler than a mode branch.

Earlier choices overturned:
- The comment «WHY not a per-key dot-path update… FieldPath… fragile escaping»
  (`department-overrides.ts:20-24`) and the guide paragraph (`pantry-matching.md:179-182`) are
  overturned by measurement (2026-12-10). No owner decision is overturned.
- The «ACCEPTED LIMITS» bullet on the list not being invalidated (`useReorganizeRecipe.ts:32-33`) is
  withdrawn.
- AGENTS.md:408 «re-adding the same recipe replaces the existing group (ingredient refresh) … not a
  bug» is narrowed by D50: still one group per recipe, but the refresh is confirmed and keeps the
  state of unchanged items.

---

## 4. The solution

No schema change. No new field, no migration, no rule, no index. `AdHocShoppingItem` and
`AdHocShoppingRecipe` (`src/types/index.ts:595-625`) stay as they are; `ingredientDepartmentOverrides`
(`types/index.ts:47`) keeps its shape `Record<string, string> | null`. No writer ever stores `null`
in it (grep: the only writer is `department-overrides.ts:39`), so the nested write never meets a
non-map parent.

### 4.1 Pure module — additions to `src/lib/utils/shopping-state.ts` (file created by spec 06)

Code already written and run (section 4.7). It imports only `ingredient-matching` (the pantry
module's re-exports of `canonicalIngredientKey`, `isTrivialIngredient`, `parseQuantity`) and types;
no `firebase/*`.

```ts
import {
  canonicalIngredientKey,
  isTrivialIngredient,
  parseQuantity,
} from '@/lib/utils/ingredient-matching';
import type { AdHocShoppingItem, AdHocShoppingRecipe, Recipe } from '@/types';

/** Clock and id source, injected so the refresh is deterministic under test. */
export interface AdHocUpsertDeps {
  now: number;
  newId: () => string;
}

export interface AdHocUpsertResult {
  list: AdHocShoppingRecipe[];
  result: 'added' | 'updated';
}

function normalizeQuantityText(quantity: string): string {
  return quantity.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * True when two ad-hoc quantities ask for the same amount. Parsed amounts compare by
 * dimension and base value ("500 g" = "0,5 kg"); a count also needs the same unit
 * token. Anything the parser can't read falls back to whitespace/case-insensitive text.
 * A false "same" would keep a check mark on an amount the user never bought, so when
 * in doubt the answer is "different".
 */
export function isSameAdHocQuantity(a: string, b: string): boolean {
  const parsedA = parseQuantity(a);
  const parsedB = parseQuantity(b);
  if (parsedA && parsedB) {
    if (parsedA.dimension !== parsedB.dimension) return false;
    if (parsedA.dimension === 'count' && parsedA.unit !== parsedB.unit) return false;
    return Math.abs(parsedA.baseValue - parsedB.baseValue) < 1e-9;
  }
  if (parsedA || parsedB) return false;
  return normalizeQuantityText(a) === normalizeQuantityText(b);
}

/**
 * Carries the state of the previous items onto the refreshed ones. A fresh item
 * inherits a previous item — id, check mark, "Mi serve comunque" and any other
 * per-item field — when both have the same canonical key and the same quantity;
 * each previous item is inherited at most once, in order. Name and quantity always
 * come from the recipe as it is now.
 */
export function carryOverAdHocItems(
  previous: AdHocShoppingItem[],
  fresh: AdHocShoppingItem[]
): AdHocShoppingItem[] {
  const previousKeys = previous.map(item => canonicalIngredientKey(item.name));
  const inherited = new Set<number>();

  return fresh.map(item => {
    const key = canonicalIngredientKey(item.name);
    const index = previous.findIndex(
      (candidate, i) =>
        !inherited.has(i) &&
        previousKeys[i] === key &&
        // Firestore can hold a legacy null quantity; compare it as empty text.
        isSameAdHocQuantity(String(candidate.quantity ?? ''), String(item.quantity ?? ''))
    );
    if (index < 0) return item;
    inherited.add(index);
    return { ...previous[index], name: item.name, quantity: item.quantity };
  });
}

/**
 * Adds a recipe's ingredients as a "Voglio preparare questo" group, or refreshes the
 * group already there for the same recipeId: same group id, ingredients as the recipe
 * has them now, state kept on every unchanged item (carryOverAdHocItems). Items the
 * user removed by hand come back: the document keeps no trace of them.
 * Trivial ingredients (water, ice) are never copied.
 */
export function upsertAdHocRecipeGroup(
  list: AdHocShoppingRecipe[],
  recipe: Pick<Recipe, 'id' | 'title' | 'ingredients'>,
  deps: AdHocUpsertDeps
): AdHocUpsertResult {
  const fresh = recipe.ingredients
    .filter(ingredient => !isTrivialIngredient(ingredient.name))
    .map((ingredient): AdHocShoppingItem => ({
      id: deps.newId(),
      name: ingredient.name,
      quantity: ingredient.quantity,
      checked: false,
    }));

  const index = recipe.id ? list.findIndex(group => group.recipeId === recipe.id) : -1;
  if (index < 0) {
    const group: AdHocShoppingRecipe = {
      id: deps.newId(),
      recipeId: recipe.id ?? null,
      recipeTitle: recipe.title,
      addedAt: deps.now,
      items: fresh,
    };
    return { list: [...list, group], result: 'added' };
  }

  const previous = list[index];
  const refreshed: AdHocShoppingRecipe = {
    id: previous.id,
    recipeId: previous.recipeId,
    recipeTitle: recipe.title,
    addedAt: deps.now,
    items: carryOverAdHocItems(previous.items, fresh),
  };
  return {
    list: list.map((group, i) => (i === index ? refreshed : group)),
    result: 'updated',
  };
}
```

`null`, never `undefined`: the spread of a previous item copies only keys Firestore returned (it never
returns `undefined`); a fresh item has four defined keys; `pantryIncluded` is absent unless inherited.
A `null` quantity (legacy item or ingredient) compares as empty text, so it never throws inside the
transaction; the fresh item keeps the recipe's value as written, as today (`shopping-adhoc.ts:59`).

The refreshed group names its five fields and spreads nothing from `previous`. Items carry state
(spread inside `carryOverAdHocItems`); the group does not. So the cooked mark spec 22 adds to the
group, `AdHocShoppingRecipe.cookedAt`, does not survive a refresh, and the new `addedAt` stops a
cooking started before the refresh (spec 22 matches its `groupAddedAt` against the group's
`addedAt`) from marking the refreshed group. The mark lapses when the group is added again, which is
the behaviour wanted. Spec 22 adds its own branch here for a group already cooked (restart, result
`'added'`); the open-group path above stays as written.

### 4.2 `src/lib/firebase/department-overrides.ts`

Final code of the changed function (imports become `doc, FieldPath, updateDoc`; the import of
`getUserProfile` stays for `getDepartmentOverrides`):

```ts
/**
 * Writes one override as a single nested field: no read, no rewrite of the map, so two
 * moves in flight together both land and a key written by another device survives.
 * FieldPath takes the segment literally: canonical keys with spaces, dots or slashes
 * need no escaping. The variadic (field, value) form is required — the object form with
 * a dotted key is not equivalent. A missing map is created by the nested write.
 *
 * Direct write, no debounce: a move is a rare, deliberate action from a sheet.
 */
export async function setDepartmentOverride(
  userId: string,
  canonicalKey: string,
  departmentId: string
): Promise<void> {
  if (!canonicalKey) throw new Error('Empty canonical key');
  await updateDoc(
    doc(db, 'users', userId),
    new FieldPath('ingredientDepartmentOverrides', canonicalKey),
    departmentId
  );
}
```
The file header (:5-10) stays. The second WHY paragraph about `flushAll()` (:26-30) goes: spec 06
removes the flush machinery it refers to.
`useDepartmentOverrides.ts` does not change: `onError` already shows «Impossibile salvare il reparto.
Riprova.» (:51), which covers the empty-key rejection.

### 4.3 `src/lib/firebase/shopping-adhoc.ts`

`addRecipeToAdHocShoppingList(userId: string, recipe: Recipe): Promise<AddAdHocResult>` — signature and
return values unchanged (spec 06 contract). Spec 06 runs it through `mutateAdHocShoppingList`. This
spec replaces its body so that every piece of group building lives in `upsertAdHocRecipeGroup`:

```ts
export async function addRecipeToAdHocShoppingList(
  userId: string,
  recipe: Recipe
): Promise<AddAdHocResult> {
  let result: AddAdHocResult = 'added';
  await mutateAdHocShoppingList(userId, list => {
    // Runs again on a transaction retry: `result` always reflects the attempt that committed.
    const next = upsertAdHocRecipeGroup(list, recipe, {
      now: Date.now(),
      newId: () => crypto.randomUUID(),
    });
    result = next.result;
    return next.list;
  });
  return result;
}
```
Any inline group building that spec 06 left in this function (the `isTrivialIngredient` filter,
`crypto.randomUUID()` items) is deleted. The import of `isTrivialIngredient` moves to
`shopping-state.ts`. The doc comment (:31-38) becomes: «Adds a recipe's group or refreshes it in
place (same group id), keeping the state of unchanged items — see upsertAdHocRecipeGroup. The UI
asks before a refresh (recipe-detail).»

### 4.4 `src/lib/hooks/useAddToAdHocShoppingList.ts`

New exports, same file:

```ts
export const adHocShoppingQueryKey = (uid: string) => ['adHocShopping', uid] as const;

export type AdHocGroupStatus = 'loading' | 'absent' | 'present' | 'error';

/**
 * Whether this recipe already has a "Voglio preparare questo" group. Shares the
 * ['adHocShopping', uid] cache with useShoppingList: same key, same queryFn, same data
 * shape, so a change made on the list shows here without another read.
 */
export function useAdHocGroupStatus(recipeId: string): AdHocGroupStatus {
  const { user } = useAuth();
  const { data, isError } = useQuery({
    enabled: !!user,
    queryKey: adHocShoppingQueryKey(user?.uid ?? ''),
    queryFn: () => getAdHocShoppingList(user!.uid),
  });
  // Cached data wins over a failed refetch: a failed read is not an empty list.
  if (data) return data.some(group => group.recipeId === recipeId) ? 'present' : 'absent';
  if (isError) return 'error';
  return 'loading';
}
```
Without a user the query is disabled and pending, so the hook answers `'loading'`; the button is
already disabled by `!user`.
Imports gain `useQuery` (`@tanstack/react-query`) and `getAdHocShoppingList`
(`@/lib/firebase/shopping-adhoc`, the same reader `useShoppingList` uses).
`useAddToAdHocShoppingList()` keeps its shape. Its two invalidations become
`adHocShoppingQueryKey(user.uid)` and `['shoppingList', user.uid]`. Toasts unchanged.
`useShoppingList.ts` replaces its literal `['adHocShopping', user?.uid ?? '']` (today :210) with
`adHocShoppingQueryKey(user?.uid ?? '')`, and so does every other place where spec 06 wrote that
literal (its optimistic `setQueryData`/`cancelQueries`). One key, one producer.

### 4.5 `src/components/recipe/recipe-detail.tsx` (component)

Replaces the button block (:81-96):
- `const adHocStatus = useAdHocGroupStatus(recipe.id);` and
  `const [refreshDialogOpen, setRefreshDialogOpen] = useState(false);`.
- `disabled={!hasIngredients || !user || addToAdHocShoppingList.isPending || adHocStatus === 'loading'}`.
- Label and icon: `present` → `ListChecks` + «Già in lista · Aggiorna»; otherwise `ShoppingBasket` +
  «Voglio preparare questo». The spinner while `isPending` stays.
- `onClick`: `present` → `setRefreshDialogOpen(true)`; otherwise
  `addToAdHocShoppingList.mutate(recipe)`.
- A `ConfirmDialog` with the wording in section 3, `variant="default"`,
  `isConfirming={addToAdHocShoppingList.isPending}`, and
  `onConfirm={() => addToAdHocShoppingList.mutate(recipe, { onSettled: () => setRefreshDialogOpen(false) })}`.
- Classes unchanged (`w-full sm:w-auto`, `variant="secondary"`): the label stays visible on touch
  (CLAUDE.md «Confirmations and touch»).

### 4.6 Recipe writers (pages and hooks)

- `src/components/recipe/recipe-form.tsx`, `handleSubmit`: after :519-522 add
  `queryClient.invalidateQueries({ queryKey: ['shoppingList', user.uid] });` (both modes). The comment
  at :517-518 gains «…and the shopping list, a view derived from the plan's recipes».
- `src/app/(dashboard)/ricette/[id]/page.tsx`, `handleConfirmDelete`: inside `if (user)` at :44 add the
  same invalidation.
- `src/lib/hooks/useReorganizeRecipe.ts`, `apply.onSuccess`: after :87 add the same invalidation;
  delete the «ACCEPTED LIMITS» bullet at :32-33 and say instead «The shopping list is invalidated:
  its "Per ricetta" view regroups this recipe under the new section names».
- Partial key, on purpose: the writer does not know which week shows the recipe (same reasoning as
  `invalidateShoppingList`, `useMealPlanner.ts:149-151`).

### 4.7 Prototype run (planning session of 2026-12-10; its scripts are not in the repo)

- The code of 4.1 was run by a throwaway runner: the TypeScript is
  transpiled with the repo's `typescript`, and `ingredient-aggregator.ts` is loaded from the repo
  for the real `canonicalIngredientKey`, `isTrivialIngredient` and `parseQuantity`. Result: «all prototype assertions passed» and «case 7 passed». The run covers first add,
  water dropped, refresh with «500 g» → «0,5 kg» kept, «3» → «4» reset, «30 g» → «30  G» kept, a
  hand-removed «1 pizzico» back unchecked, the title renamed, other groups untouched, no
  `undefined`, duplicates inherited once, «Pomodori» → «pomodoro» inherited, «Burro 100 g» →
  «Zucchero 100 g» not inherited, a missing id always added, a previous item with `quantity: null`
  and a recipe ingredient with `quantity: null` («case 8 (null quantity) passed»), and
  «200 g\nfresco» ≠ «200 g fresco» («asymmetry case passed»), and a previous group carrying an extra
  group-level key (`cookedAt: 8`) refreshed without it and with `addedAt` renewed («case 10 (no group
  spread) passed»). With the `String(… ?? '')` guard removed, case 8 throws `TypeError: Cannot read
  properties of null (reading 'trim')`.
- Mutation run on the prototype: 8 mutations, all killed: inheritance off; quantity check forced
  true; one-to-one set off; key check forced true (it survived the first run and was killed once
  case 7 was added); state taken from the fresh item; group id regenerated; trivial filter removed;
  `...previous` spread into the refreshed group («group-level extra
  key dropped» fails).
- A second throwaway script built `FieldPath`s with odd keys on firebase 10.14.1. All are accepted
  except the empty key. No network.

### 4.8 Indirect readers

- `useShoppingList` (after spec 06): `progress`, `pantryOwnedIds`, `pantryInfoById` and
  `dismissedSuggestionIds` are keyed by ad-hoc item id. Kept ids keep a dismissed suggestion
  dismissed. Its optimistic copy of `['adHocShopping', uid]` must have the same data shape as
  `useAdHocGroupStatus` reads (`AdHocShoppingRecipe[]`).
- `AddCheckedToPantrySheet`: a check kept on refresh keeps the item among «checked» rows to add to
  the pantry. That is consistent: the item was bought. D56 (spec 23) adds the «already added» memory
  per item, and `carryOverAdHocItems` carries it along by spread.
- `classifyIngredientDepartment` / `useDepartmentOverrides`: same map shape and query
  (`['departmentOverrides', uid]`). Nothing changes downstream.
- `lista-spesa/page.tsx`: the derived list is refetched on its next mount after any recipe write. The
  cost is one plan read plus one recipes batch per visit after an edit. Before, those reads came
  only after 2 minutes.
- Plan item ids do not depend on quantities (AGENTS.md:376), so plan check marks survive the refetch
  after an edit.
- Recipe detail page: one more read of `users/{uid}` (the ad-hoc query) per visit when the cache is
  older than 2 min. Spec 31 owns repeated `users/{uid}` reads.

---

## 5. Constraints and traps

- **Never persist `undefined`** (CLAUDE.md «Firebase»; AGENTS.md:114). Here this means: the
  refreshed array is written whole inside the transaction, so one `undefined` key would reject the
  whole write. `carryOverAdHocItems` spreads server objects only. The Jest test walks every value.
- **Match ingredients only through `lib/utils/ingredient-matching.ts`** (CLAUDE.md «Pantry
  matching»). Here this means: equality uses `canonicalIngredientKey`, never raw names. The key is
  computed at refresh time on both sides and never persisted, so canonical key v2 (spec 19) cannot
  orphan anything here.
- **A non-match is the safe failure** (`ingredient-matching.ts:22-28`). Here this means: when in
  doubt, the item comes back unchecked and the user sees it again. It never stays checked by mistake.
- **Destructive confirmations use `ConfirmDialog`, never `confirm()`** (CLAUDE.md). Here this means:
  the refresh dialog is the shared component, `variant="default"` because nothing is deleted for
  good.
- **Every auth-bound query has `enabled: !!user`** (CLAUDE.md «React Query»). Here this means:
  `useAdHocGroupStatus` uses it, with the same key and queryFn as `useShoppingList`.
- **React Query stale cache after write** (AGENTS.md:69-70). Here this means: the three recipe writers
  join the plan mutators in invalidating the derived list, with the partial key.
- **Playwright + async Firestore write** (AGENTS.md:112) and **«A fixed sleep becomes a
  condition»** (WORKFLOW § 2, obligation 4). Here this means: every E2E assertion on Firestore uses
  `expect.poll`. The invalidation tests navigate with clicks, never `page.goto`, because a full load
  empties the React Query cache and would pass even without the fix.
- **No series labels in code** (series rule). Here this means: test names describe behaviour; no
  «D50», no defect id, no spec number in code, comments or test titles.
- **The transaction retries `mutate`** (spec 06 contract). Here this means: the mutate body is pure
  except for `Date.now()`/`randomUUID()`, and `result` is reassigned on each attempt.
- **Items carry state, the group does not** (section 3). Here this means: `upsertAdHocRecipeGroup`
  never writes `...previous` into the refreshed group, so a group-level field added later (spec 22's
  `cookedAt`) is reset by a re-add unless its own spec decides otherwise in that function.
- **Touch-primary context** (CLAUDE.md). Here this means: the «Già in lista» state is in the label
  itself, not in a hover tooltip.
- **AGENTS.md has no ceiling, but every addition says what it removes**: see section 9.

---

## 6. Tests

Every test lists the code mutation that turns it red.

### 6.1 Jest, pure — `src/lib/utils/shopping-state.test.ts` (file from spec 06; new `describe('upsertAdHocRecipeGroup')`)

Fixtures are invented: «Torta fenicottero», «ornitorinco».
1. «adds a new group with fresh unchecked items and no trivial ingredients» — red if the
   `isTrivialIngredient` filter goes.
2. «keeps the state of unchanged items» — «Farina 00 500 g» checked → «farina 00 0,5 kg» keeps id
   and `checked: true`; «Ornitorinco 30 g» with `pantryIncluded` keeps it. Red if
   `if (index < 0) return item` becomes `return item`, or if the kept object is built from the
   fresh item.
3. «resets changed, new and removed items» — «Uova 3» → «4», a new «Zucchero» and a hand-removed
   «Sale 1 pizzico» are all `checked: false`, with no `pantryIncluded` key. Red if the quantity
   check is forced to true.
4. «does not let a different ingredient inherit by quantity» — «Burro 100 g» → «Zucchero 100 g» not
   inherited; «Pomodori 2» → «pomodoro 2» inherited. Red if the key comparison is dropped.
5. «inherits each previous item at most once» — two «Sale q.b.» (one checked) → three: `[s1 ✓, s2,
   new]`. Red without the `inherited` set.
6. «keeps the group id and leaves other groups untouched» — red if the group id is regenerated or
   another group is mapped. Same test: a previous group with an extra group-level key (fixture cast
   `{ ...group, cookedAt: 8 } as AdHocShoppingRecipe`) comes back without it and with `addedAt` equal
   to `deps.now`. Red if the rebuild spreads `...previous`.
7. «never writes undefined» — walks every value of every item. Red if `pantryIncluded: undefined`
   is ever set.
8. `describe('isSameAdHocQuantity')`: «500 g» = «0,5 kg»; «2 spicchi» ≠ «2 spicchio»; «q.b.» = «Q.B. »;
   «q.b.» ≠ «10 g»; «200 g\nfresco» ≠ «200 g fresco» (one side parses, the other does not —
   `parseQuantity`'s `(.*)$` has no `s` flag, `ingredient-aggregator.ts:458` — and the normalised
   texts are equal). Red if the count-unit check is removed (case 2) or the parsed/unparsed
   asymmetry check is removed (case 5).
9. «compares a null quantity as empty text» — previous `{ name: 'Sale', quantity: null, checked: true }`
   against «Sale 1 pizzico»: no throw, a new unchecked item; previous «Pepe» `''` checked against an
   ingredient «Pepe» `null`: inherited, still checked. Red if the `String(… ?? '')` guard is removed
   (`TypeError` on `trim`).

### 6.2 Jest, module with mocks — `src/lib/firebase/department-overrides.test.ts` (new)

`jest.mock('firebase/firestore')` (`doc` → sentinel, `updateDoc` → `jest.fn()`, `FieldPath` → a class
recording its segments), `jest.mock('./config')`, `jest.mock('./user-profile')`.
1. «writes one nested key without reading the profile» — asserts
   `updateDoc` called once with `(ref, FieldPath{['ingredientDepartmentOverrides','pomodor pelat']}, 'verdura')`
   and `getUserProfile` not called. Red if the read-modify-write returns, or if the write uses the
   object form `{ ingredientDepartmentOverrides: {...} }`.
2. «rejects an empty key without writing» — `rejects.toThrow`, `updateDoc` not called. Red if the
   guard goes: the mock records a write.

### 6.3 renderHook — `src/lib/hooks/useReorganizeRecipe.test.tsx` (new)

Mocks: `@/lib/hooks/useAuth` (a user), `@/lib/firebase/firestore` (`updateRecipe` resolves),
`@/lib/utils/recipe-parser`. A real `QueryClient` seeded with `['shoppingList', 'u1', '2026-12-07']`.
1. «invalidates the shopping list after applying sections» — `apply.mutateAsync({ recipe, proposal })`,
   then `queryClient.getQueryState(key)?.isInvalidated === true`. Red if the new line goes.

### 6.3b renderHook — `src/lib/hooks/useAddToAdHocShoppingList.test.tsx` (new)

Mocks: `@/lib/hooks/useAuth` (user `u1`), `@/lib/firebase/shopping-adhoc` (`getAdHocShoppingList`
per test). A real `QueryClient` with `retry: false`.
1. «reports loading, then absent or present» — pending promise → `'loading'`; resolved `[]` →
   `'absent'`; resolved with a group `recipeId: 'r1'` → `'present'`. Red if the `recipeId`
   comparison is dropped.
2. «reports error when the first read fails» — rejected → `'error'`. Red if the `isError` line goes
   (it stays `'loading'`).
3. «keeps answering from cached data when a refetch fails» — seed the cache with a group for `r1`,
   then `invalidateQueries` with a rejecting reader → still `'present'`. Red if `isError` is checked
   before `data`.

### 6.4 Component — `src/components/recipe/recipe-detail.test.tsx` (new)

Mocks: `useAuth`, `useEstimateNutrition`, `useReorganizeRecipe`, and
`@/lib/hooks/useAddToAdHocShoppingList` (both `useAddToAdHocShoppingList` → `{ mutate: jest.fn(), isPending: false }`
and `useAdHocGroupStatus` → per test). The component renders inside a `QueryClientProvider` with a
test `QueryClient`, so a hook that reads the client directly (spec 15 brings `useIsMutating` into
this component) finds one.
1. «disables the shopping button while the list is loading» (`'loading'`). Red if the
   `adHocStatus === 'loading'` term goes.
2. «adds a recipe not in the list without asking» (`'absent'`): click → `mutate` called once, no
   dialog in the DOM. Red if every tap opens the dialog.
3. «asks before refreshing a recipe already in the list» (`'present'`): label «Già in lista ·
   Aggiorna»; click → dialog visible and `mutate` not called; «Annulla» → still not called; reopen
   and «Aggiorna» → `mutate` called once; `mutate.mock.calls[0][0]` is the recipe and the second
   argument has an `onSettled` function. Red if the click calls `mutate` directly or the
   label is not switched.

### 6.5 E2E — `e2e/shopping-companions.spec.ts` (new file, its own throwaway user)

New helper in `e2e/support/backend.ts`: `seedAdHocGroup(user: TestUser, group: SeedAdHocGroup): Promise<void>`.
It appends ONE group to `users/{uid}.adHocShoppingRecipes` (`FieldValue.arrayUnion`, `addedAt: 0`),
reusing spec 06's `SeedAdHocGroup` type. It sits next to spec 06's `seedAdHocGroups`, which replaces
the whole array. Reads go through the exported `db` (`backend.ts:26`). Navigation uses the sidebar
links «Lista della spesa» / «Le mie ricette» (viewport 1600, `playwright.config` :36). Every
Firestore assertion uses `expect.poll`.

State between tests: one user for the file (`beforeAll`). `beforeEach` runs `deleteMealPlansOf(user)`
and `seedAdHocGroups(user, [])` (spec 06 helpers) and clears `ingredientDepartmentOverrides` on the
user document. Each test then seeds its own plan and groups. Why: `seedPlanWithMondayLunch` adds a
new `meal_plans` document on every call (`backend.ts:168-175`) and `getMealPlanByWeek` reads with
`limit(1)` and no `orderBy` (`meal-plans.ts:124-129`), so two plans for the same week would make
the list show either one. The serial pair of test 2 seeds once, in its first test.

1. «should add a department override without touching the other keys» — the user has no field.
   Open the list (seeded plan with «ornitorinco pelato 30 g»), «Per reparto», «Sposta ornitorinco
   pelato in un altro reparto» → «Spezie»: poll, the map has one key with value `spezie`. Admin adds
   `{ 'fenicotter': 'verdura' }` with a nested update. Move a second row («pangolino») → «Legumi»:
   poll, three keys, `fenicotter` still `verdura`. Red with the object-form write (the map is
   replaced), or with a write built from the cached `['departmentOverrides']` map (the admin key is
   lost).
2. `test.describe.serial` (declared: the second test deletes the recipe the first one edits):
   - «should show the edited quantity on the list right after saving the recipe» — recipe «Crostata
     pangolino», servings 2, «pangolino 200 g», planned for 4: the list shows «400 g». Sidebar → «Le
     mie ricette» → card → «Modifica» → the «Quantità» field of the row → «300 g» → «Salva
     Modifiche» → sidebar «Lista della spesa» → «600 g» visible within 2 min of the first visit.
     Red if the line in `recipe-form.tsx` is removed (the cached «400 g» stays).
   - «should drop a deleted recipe's ingredients from the list right away» — open the list (cache
     warm), go to the recipe, «Elimina» → «Elimina ricetta», sidebar «Lista della spesa»: no row
     «pangolino». Red if the line in `ricette/[id]/page.tsx` is removed.
3. «should add a recipe to the list without asking» — recipe «Torta fenicottero», not in the list.
   `/ricette/{id}`, the button reads «Voglio preparare questo», click: no dialog; poll,
   `adHocShoppingRecipes` has exactly one group, with `recipeId` = that id. The label turns into «Già in
   lista · Aggiorna». Red if the first add opens the dialog (no write without confirmation).
4. «should refresh a recipe already in the list after confirmation and keep the unchanged checks» —
   recipe «Sformato ornitorinco»: «farina 500 g», «uova 4», «ornitorinco 30 g». Seeded group,
   same `recipeId`: `f1` farina 500 g checked; `u1` uova 3 checked; `o1` ornitorinco 30 g with
   `pantryIncluded: true`. No «sale» item: it was removed by hand, and the recipe has «sale q.b.».
   Click → dialog «Aggiornare gli ingredienti in lista?» → «Aggiorna». Poll: same group id; `f1`
   kept and checked; uova has a new id and is unchecked; `o1` kept with `pantryIncluded: true`;
   «sale» back and unchecked. Red if the carry-over is removed (`f1` lost) or the quantity
   comparison is dropped (uova stays checked).
5. «should keep a group added elsewhere when refreshing» — the detail page is open with the recipe in
   the list. Admin `seedAdHocGroup` a second group (another recipe) → «Già in lista · Aggiorna» →
   «Aggiorna» → poll: both groups present. Red if the refresh is computed from the client's cached
   list instead of the transaction's server read.

The E2E suite ignores network-timing races. The two-moves-in-flight race is shown in the guided
verification (7, phase C), under a throttled network. A timing-based tracked test would be flaky.

---

## 7. Guided verification

Fixtures: a throwaway script in `e2e/scratch/` (gitignored) on the emulators creates a user with
invented data. Recipes «Sformato ornitorinco» (farina 500 g, uova 4, ornitorinco 30 g, sale q.b.)
and «Crostata pangolino» (pangolino 200 g, servings 2); a current-week plan with the Crostata at
Monday lunch for 4; an ad-hoc group for the Sformato in the «before» state of 6.5 test 4.
Windows: `scripts/collaudo-finestre.mjs` opens them already signed in. The owner is never given
clicks or credentials.

- **A — Invarianza.** Expected: `npm run test` and the area run
  `npm run test:e2e -- --dev e2e/plan-shopping.spec.ts` green. On a recipe not in the list, the
  first «Voglio preparare questo» writes a group, with the toast «Ingredienti aggiunti alla lista
  della spesa». A plan check mark still persists (spec 06 behaviour).
- **B — Cambio di contesto.** Expected: on the Sformato's detail page the button reads «Già in lista
  · Aggiorna» with the `ListChecks` icon. After «Togli» of the group from the list, it reads
  «Voglio preparare questo» on the next visit, with no reload needed.
- **C — Comportamento nuovo.** Expected, each checked on Firestore by the script:
  1. «Annulla» in the dialog: `users/{uid}` `updateTime` unchanged.
  2. «Aggiorna»: farina keeps id and check, uova reset, ornitorinco keeps «Mi serve comunque»,
     sale back unchecked.
  3. Override race: the script throttles the page through CDP (`Network.emulateNetworkConditions`,
     latency 2000 ms) and moves two rows within 300 ms. Both keys must be on the map, each with its
     own department. The old code is not re-run: the unit test of 6.2 is what proves the read is
     gone.
  4. Edit «pangolino» to 300 g, list via sidebar: «600 g». Delete the Crostata, list via sidebar:
     no «pangolino» row.
- **D — Sotto la UI.** Expected: after C3 the script reads `users/{uid}` with the Admin SDK:
  `ingredientDepartmentOverrides` is a map holding exactly the two keys moved, each a department
  slug, and every other field of the document deep-equals the snapshot taken before the moves (the
  nested write touched one key, not the document).
- **E — Casi negativi.** Expected: owner/intruder pair on the nested write, through the rules (no
  route and no rule changes here; `firebase/firestore.rules:14-20` stays owner-only). A Firestore
  REST `PATCH` of `users/{ownerUid}` with
  `updateMask.fieldPaths=ingredientDepartmentOverrides.fenicotter` and the intruder's ID token → 403,
  and the owner's map unchanged on an Admin read; the same request with the owner's token → 200.
- **F — Giro guidato** (at the owner's go, before the commit; at most these four items, one per
  message):
  1. Detail page of the Sformato on a phone window (390×844), light theme, then dark: the button
     says «Già in lista · Aggiorna» on one line, full width. The bug would be a truncated or wrapped
     label.
  2. Tap it: the dialog's words are clear and the confirm button is not red. The bug would be a
     destructive-looking dialog or wording that hides that removed items come back.
  3. After «Aggiorna», the list «Per ricetta»: farina still crossed out, uova to buy. The bug would
     be all rows unchecked.
  4. «Sposta in reparto» twice in a row on two rows: both toasts, both rows in their new
     departments.
  Not covered by the tour: the throttled race (phase C, by script) and the 2-minute window (E2E).
- **G — Ripristino.** Expected: emulator data dropped, the scratch script deleted, windows closed by
  their tree, `node ~/.claude/processi-collaudo.mjs` at zero.

---

## 8. Rollout

- Firestore rules and indexes: none to deploy.
- Environment variables: none.
- Order: code only. An old tab still open writes overrides with the old whole-map rewrite until it
  reloads. Both shapes coexist on the same field, so no data is incompatible.
- Owner steps: none beyond the tour (phase F) and the commit OK.
- Closing measure: `npm run test` green, with the new tests counted in the commit message;
  `npx tsc --noEmit` clean; `npx next build --webpack` clean; the full `npm run test:e2e` green last,
  with the § 3 `Browser tests:` line updated (test count +6, wall time measured).

---

## 9. Documentation

Net delta per document; the session measures each file before and after.

- **AGENTS.md** — net **+340**:
  - Rewrites the fix cell of the Quick Reference row «Stale shopping list after a plan change» (:70
    today; no earlier spec of the series touches it): it gains «…and every recipe write a plan can
    reference (form save, delete, «Organizza in sezioni») invalidates `['shoppingList', uid]` too».
    +160.
  - Rewrites the «Dedup on `recipeId`» bullet of «Ad-hoc Shopping List» (:408 today; spec 06 rewrites
    :403 and :410 and removes :404, not this bullet) into: «Dedup on `recipeId`: re-adding refreshes
    the group in place after a confirmation («Già in lista · Aggiorna»). Items with the same canonical
    key and quantity keep id and state (`upsertAdHocRecipeGroup`, `shopping-state.ts`); changed, new
    and hand-removed items come back unchecked; group fields are rebuilt, never spread». The sentence
    «intentional behavior, not a bug» goes. +180.
- **doc/guide/pantry-matching.md** — net **+100**:
  - «Override writes» (:179-182 today), starting from the text spec 06 leaves (06 drops
    «500ms-debounced» and «`flushAll()` registration list»): the paragraph becomes «**Override
    writes**: moving a department is a rare, deliberate action — `setDepartmentOverride()` writes
    directly, no debounce, one nested field through `new FieldPath('ingredientDepartmentOverrides',
    key)` and no read, so two moves in flight never overwrite each other and a key written by another
    device survives. `FieldPath` takes the segment literally (spaces, dots, slashes); an empty key is
    rejected.» The space-escaping reason is dropped.
  - «Out of scope» (:186-188): spec 06 already rewrites it; no change here.
- **README.md** — net **+110**: the «"Voglio preparare questo"» bullet (:201 today; spec 06 edits
  :191 only) ends «…tapping it again shows "Già in lista · Aggiorna": after a confirmation it
  refreshes the section and keeps the items you already checked».
- **Draft Release Temp.md** — net **+720**:
  - Bug Fixes, three entries: department moves made in quick succession no longer undo each other;
    the shopping list shows edited or deleted recipes right away; re-adding a recipe no longer wipes
    your progress. +520.
  - Improvements, one entry: the «Già in lista · Aggiorna» button with confirmation. +200.
- **CLAUDE.md** — net **+110** outside the two capped blocks:
  - «React Query» bullets, new bullet (no existing bullet covers recipe writes): «Recipe writes (form
    save, delete, reorganize) invalidate `['shoppingList', uid]` like plan mutations». +110.
  - «Recent Changes (Latest)»: this spec's entry replaces the one in place; the block keeps one entry.
  - «Guided tests closed»: this spec's one-liner is added and the oldest of the eight lines is removed
    (its full record already lives in `doc/guide/guided-testing.md`); the block keeps eight lines.
- **doc/guide/guided-testing.md** — net **+450**: the record of this closed guided test (phases A-G,
  outcome, what the tour did not see).
- **WORKFLOW.md § 3** — net **±0**: starting from the text spec 06 leaves, the `Browser tests:` line
  gets the new count (+6 tests) and the measured wall time.
- **Code comments**: `department-overrides.ts:17-31` replaced (4.2); `shopping-adhoc.ts:31-38`;
  `useReorganizeRecipe.ts:32-33`; `recipe-form.tsx:517-518`; `types/index.ts:612-613` («DEDUP …
  replaces the group in place» → «refreshes the group in place, keeping the state of unchanged
  items»).
- DESIGN.md, SETUP.md: no change.

---

## 10. Out of scope

- The transaction itself, `mutateAdHocShoppingList`, per-item plan writes, the read-error guard →
  spec 06.
- A distinct loading-error state for the ad-hoc read on the detail page → spec 27
  (offline-certified-reads).
- A deleted recipe still referenced by a plan slot («Ricetta eliminata» in the cell, the line in the
  list) and the cooking session of a deleted recipe → spec 12 (deleted-recipe-references). That spec
  keeps the invalidation added here in `handleConfirmDelete`.
- The cooked mark `AdHocShoppingRecipe.cookedAt` («Cucinata il…», D57) and the restart of a cooked
  group → spec 22. It adds its branch inside `upsertAdHocRecipeGroup`; the open-group refresh here
  already drops `cookedAt` because the group fields are named, never spread.
- The «already added to the pantry» memory per item (D56) → spec 23. Its field rides along in
  `carryOverAdHocItems` with no change.
- The single quantity parser → spec 16. It replaces `parseQuantity` inside `isSameAdHocQuantity`
  and keeps tests 6.1-8 green.
- Canonical key v2 → spec 19. Nothing here is persisted, so there is no dual read.
- Recipe form state and the draft (D46) → spec 15. It keeps the invalidation in the save path and
  the E2E of 6.5-2 green.
- Repeated `users/{uid}` reads (the detail page now reads the ad-hoc list) → spec 31.
- Remembering hand-removed ad-hoc items, so that a refresh does not bring them back; a page to manage
  department overrides; «Aggiungi a lista» from the pantry → next planning session, shopping list
  area.
- The visual design of the button and dialog beyond the existing primitives → next planning
  session, redesign.

---

## 11. Contracts and files

Contracts created:
- `upsertAdHocRecipeGroup(list: AdHocShoppingRecipe[], recipe: Pick<Recipe, 'id' | 'title' | 'ingredients'>, deps: AdHocUpsertDeps): AdHocUpsertResult` — `src/lib/utils/shopping-state.ts`.
- `carryOverAdHocItems(previous: AdHocShoppingItem[], fresh: AdHocShoppingItem[]): AdHocShoppingItem[]` — same file.
- `isSameAdHocQuantity(a: string, b: string): boolean` — same file.
- `interface AdHocUpsertDeps { now: number; newId: () => string }`, `interface AdHocUpsertResult { list: AdHocShoppingRecipe[]; result: 'added' | 'updated' }` — same file.
- `adHocShoppingQueryKey(uid: string): readonly ['adHocShopping', string]` — `src/lib/hooks/useAddToAdHocShoppingList.ts`.
- `useAdHocGroupStatus(recipeId: string): AdHocGroupStatus` and `type AdHocGroupStatus = 'loading' | 'absent' | 'present' | 'error'` — same file.
- `seedAdHocGroup(user: TestUser, group: SeedAdHocGroup): Promise<void>` — `e2e/support/backend.ts`
  (appends one group; specs 12 and 22 use it under this name).

Contracts used:
- From spec 06:
  `mutateAdHocShoppingList(userId: string, mutate: (list: AdHocShoppingRecipe[]) => AdHocShoppingRecipe[]): Promise<AdHocShoppingRecipe[]>`
  (as changed by spec 06; the return value is ignored here), the E2E helpers
  `seedAdHocGroups(user, groups: SeedAdHocGroup[])`, `type SeedAdHocGroup` and
  `deleteMealPlansOf(user)` in `e2e/support/backend.ts`, and `addRecipeToAdHocShoppingList(userId: string, recipe: Recipe): Promise<'added' | 'updated'>` in
  `src/lib/firebase/shopping-adhoc.ts`; the module `src/lib/utils/shopping-state.ts`.
- Existing (commit de6e64a): the derived-list invalidation
  `queryClient.invalidateQueries({ queryKey: ['shoppingList', uid] })` and its entry point
  `invalidateShoppingList()` in `src/lib/hooks/useMealPlanner.ts:153`; `parseQuantity`,
  `canonicalIngredientKey` and `isTrivialIngredient` re-exported by
  `src/lib/utils/ingredient-matching.ts`; `ConfirmDialog` in `src/components/ui/confirm-dialog.tsx`;
  `getAdHocShoppingList` in
  `src/lib/firebase/shopping-adhoc.ts`.
- Explicit change to a shared contract: `addRecipeToAdHocShoppingList` keeps its signature and return
  values. Its behaviour on `'updated'` changes: it no longer resets the group, it keeps the state of
  unchanged items. The
  key `['adHocShopping', uid]` gets a single producer, `adHocShoppingQueryKey`.
- `setDepartmentOverride(userId, canonicalKey, departmentId): Promise<void>` — signature unchanged,
  write shape changed.

Files touched:
- `src/lib/utils/shopping-state.ts`, `src/lib/utils/shopping-state.test.ts`
- `src/lib/firebase/department-overrides.ts`, `src/lib/firebase/department-overrides.test.ts` (new)
- `src/lib/firebase/shopping-adhoc.ts`
- `src/lib/hooks/useAddToAdHocShoppingList.ts`, `src/lib/hooks/useAddToAdHocShoppingList.test.tsx` (new),
  `src/lib/hooks/useShoppingList.ts` (key helper only)
- `src/lib/hooks/useReorganizeRecipe.ts`, `src/lib/hooks/useReorganizeRecipe.test.tsx` (new)
- `src/components/recipe/recipe-detail.tsx`, `src/components/recipe/recipe-detail.test.tsx` (new)
- `src/components/recipe/recipe-form.tsx`, `src/app/(dashboard)/ricette/[id]/page.tsx`
- `src/types/index.ts` (comment only)
- `e2e/shopping-companions.spec.ts` (new), `e2e/support/backend.ts`
- Docs: `AGENTS.md`, `CLAUDE.md`, `README.md`, `Draft Release Temp.md`,
  `doc/guide/pantry-matching.md`, `doc/guide/guided-testing.md`, `WORKFLOW.md` (§ 3 line)

---

## 12. Size and model

- Size: **M**. Each fix is small. Together they span three areas (Firestore write, React Query
  invalidation, detail UI + transaction body), with four new Jest test files, new cases in spec 06's `shopping-state.test.ts`, and a new E2E file of 6
  tests.
- Model: **Opus 5.5 · medium**. The rubric sends any spec that uses or changes a shared contract to
  Opus, even a small one. This spec builds on spec 06's `mutateAdHocShoppingList`, changes the
  behaviour of the shared `addRecipeToAdHocShoppingList`, and creates `upsertAdHocRecipeGroup`,
  which specs 22 and 23 will extend. Medium is enough: the pure code is already written and
  mutation-tested, and nothing calls for high.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **M**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/07-shopping-persistence-companions.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/07-shopping-persistence-companions.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 07 nella tabella dell'indice passano a «implemented <data>»
```
