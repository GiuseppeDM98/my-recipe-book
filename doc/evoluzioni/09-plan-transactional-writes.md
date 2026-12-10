# 09 — Meal plan: one transactional write door, per-slot merge across devices, rollback

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 08 · **Size**: M · **Model**: Opus 5.5 · medium

Line numbers are dated **commit de6e64a, 2026-12-10**. The series labels (spec numbers, D-numbers,
defect ids) appear only in this spec, never in code, comments or test names.

Starting point: this spec runs after 08 (plan-week-uniqueness-loading), which delivers
`getMealPlansByWeek` / `pickCanonicalWeekPlan` behind an unchanged `getMealPlanByWeek`, the
"week taken" guards, `runWeekCreation` (the one path that creates or replaces a week's plan, with
`replaceMealPlanContent`, a transaction on the same document), `recipesReady` gating, the init
error state, saved-plan chips opened by id (`loadPlanById`), the page's slot-key Sets keyed by
plan and slot (`planSlotKey`), and the file `src/lib/utils/planner-errors.ts` (`PlannerError` with `planId`,
`WEEK_TAKEN_MESSAGE`, `PLAN_GONE_MESSAGE`, `CREATE_PLAN_FAILED_MESSAGE`, `isPlanGoneError`,
`plannerErrorMessage`), plus the test files `planner-errors.test.ts`, `meal-plans.test.ts`,
`useMealPlanner.test.tsx`, `page.test.tsx` and the E2E helpers `mondayOfWeekFromNow`,
`seedWeekPlan`, `weekPlans`. This spec extends those files and keeps every 08 export; where both
specs touch the same function the split is stated.

## 1. The problem today

### G2-g2-two-devices-whole-array-writes-1 — critical
- `src/lib/hooks/useMealPlanner.ts` — `commitSlots` :338-342, `removeDay` :480-502, `addDay`
  :511-521, `addMealType` :537-570, `removeMealType` :584-606, `saveNewRecipeToCookbook` :678-680;
  `src/lib/firebase/meal-plans.ts` `updateMealPlanSlots` :146-152, `updateMealPlan` :159-168;
  `src/app/(dashboard)/pianificatore/page.tsx` init :125-152.
- The plan is read once (page mount :133-136, or week change via `loadPlanForWeek` :175-187). No
  refetch on focus, no listener. Every mutation rewrites the whole `slots` array (and
  `activeDays`/`activeMealTypes`) from the local copy:
  ```ts
  const commitSlots = useCallback(async (plan: MealPlan, slots: MealSlot[]) => {
    applyPlan({ ...plan, slots });
    await updateMealPlanSlots(plan.id, slots);   // updateDoc({ slots, updatedAt })
  ```
- Breaking case: the PC opens /pianificatore at 9:00. At 10:00 the phone plans Tuesday dinner for 4
  people. At 11:00 the PC clears Monday lunch: `withClearedSlot` on the 9:00 copy, `updateDoc`
  writes an array without Tuesday dinner. The phone's work is gone, no warning, and the shopping
  list is recomputed from the impoverished plan. The comment at :126-131 covers only two
  mutations in the same tick on one device.

### G1-planner-3 — medium
- `useMealPlanner.ts` `saveNewRecipeToCookbook` :620-684.
- Reads the `currentPlan` closure (:625), awaits two network calls (categories :630-632,
  `createRecipe` :661), then rebuilds `slots` from that stale closure (:667-676) and writes the
  whole array (:679-680). It bypasses `latestPlanRef` (:133-137), against the hook's CHECKLIST.
- Breaking case (legacy AI plans only — the shuffle never creates `newRecipe`,
  `meal-plan-shuffle.ts:68`): two AI slots A and B; save A, then save B before A finishes
  (`savingSlotKeys` locks one slot only, `page.tsx:604`). B writes P0 with B converted and A back
  to `newRecipe`. After a reload the card for A offers "Salva" again: a second save duplicates the
  recipe. A ↺ or an editor change made during the save is undone the same way.

### G2-g2-optimistic-no-rollback-1 — medium
- `useMealPlanner.ts` `commitSlots` :338-342, `removeDay` :491-500, `addDay` :518-520,
  `addMealType` :559-568, `removeMealType` :595-604, `saveNewRecipeToCookbook` :678-681,
  `copyPlanToWeek` :263-277; comment OPTIMISTIC UI :54-56.
- State is applied before the write and never restored: no `catch` anywhere calls `applyPlan`.
  Comment :55-56 says "If the write fails, the error is surfaced and the user can retry" — false:
  the screen already shows the failed change.
- Breaking case: the plan is deleted in another tab; here a recipe is picked → `updateDoc` rejects
  (permanent error) → toast, but the cell stays filled and the nutrition totals count it. "Copia
  piano" then persists the never-saved state on another week: `buildPlanCopy(currentPlan, …)` :273.
  A transient error or no network does not produce this today (the SDK retries or keeps the write
  pending; no persistent cache: `config.ts:18` is a plain `getFirestore`).

### G2-g2-optimistic-no-rollback-3 — low
- `src/app/(dashboard)/pianificatore/page.tsx` handlers :181-189, :212-234, :239-285; same class at
  :297-302 (save AI recipe), :397-400 (copy), `useMealPlanner.ts` :245-246 and :323-324
  (`setError(err.message)`, shown by the toast effect at `page.tsx:169-173`; these two creation
  paths are already fixed by 08's `runWeekCreation`).
- `toast.error(err instanceof Error ? err.message : '…')` shows the hook's Italian guard messages
  (:393, :413, :458, :487, :590) but also every raw `FirebaseError` in English: after a deletion
  elsewhere, "Rimuovi giorno" shows the SDK's text. The update rule
  `allow update, delete: if isOwner(resource.data.userId)` (`firebase/firestore.rules:68`) reads a
  field of a document that no longer exists, so the write is refused with `permission-denied` and
  the toast reads «Missing or insufficient permissions.»; guided phase C5 records the
  `FirebaseError.code` the new transaction receives in that case. `handleSlotSelect` / `handleSlotClear` (:199-200, :207-208) use fixed Italian
  text instead, so the same cause gives different messages.

### G1-ai-save-path-12 — low (only the planner line of this defect is here; the rest is spec 04's)
- `useMealPlanner.ts:640` `servings: recipe.servings ?? 0`.
- A legacy AI slot whose inline recipe has no servings is saved with `servings: 0`: the detail page
  prints a stray "0" (`recipe-detail.tsx:122` truthy gate) and the nutrition estimate is refused
  (`recipe-parser.ts:631`) until the recipe is re-saved from the form (which defaults to 4,
  `recipe-form.tsx:64`). The case cannot be created any more (no new `newRecipe` slots), but
  existing legacy plans can still hold one.

Read on the code today, besides the claims: `getMealPlan` (meal-plans.ts:61-70) is currently
called by no one; `updateMealPlanSlots` and `updateMealPlan` have no caller outside
`useMealPlanner.ts`; there is no `runTransaction` anywhere in `src` (only `writeBatch` in
`pantry.ts:30`); the `meal_plans` read rule is `isOwner(resource.data.userId)`
(`firebase/firestore.rules:65`), so a read of a deleted document is denied, not answered
"missing".

---

## 2. Goal and acceptance criteria

Every structural plan change is a pure `PlanOp` applied inside one Firestore transaction on the
fresh document. Edits to different meals from two devices all survive; on the same meal the last
write wins (D44). The screen always shows "confirmed server state + queued ops"; a failed op
leaves the queue and the screen recomputes. Toasts never show a raw Firebase message.

- **AC1** — Two devices, different meals: both edits are in Firestore afterwards.
  Proof: E2E `e2e/plan-writes.spec.ts` "should keep both edits when two devices change different
  meals" (asserts `meal_plans/{id}.slots` via `db`); Jest `meal-plans.test.ts` "should apply the
  op to the fresh document, not to the caller's copy".
- **AC2** — Same meal on two devices: the later write wins on that meal; the other meals are
  untouched. Proof: Jest `meal-plans.test.ts` "should let the last write win on the same meal
  only".
- **AC3** — A structural write touches only `slots`, `activeDays`, `activeMealTypes`, `updatedAt`;
  shopping fields and every other field are unchanged. Proof: Jest `meal-plans.test.ts` "should
  write only the structural keys"; E2E AC1 test also asserts `shoppingCheckedIds` unchanged.
- **AC4** — A legacy slot (`servingsPlanned` missing/null) not targeted by an op is stored
  deep-equal to before. Proof: Jest `meal-plan-slots.test.ts` "should leave a legacy slot
  untouched when another meal changes"; guided phase A.
- **AC5** — A failed op disappears from the screen while ops queued after it stay; no snapshot is
  restored. Proof: Jest `plan-op-queue.test.ts` "should roll back only the failed op".
- **AC6** — Two ops in the same tick (stepper flush + variant) are both persisted, in order.
  Proof: Jest `plan-op-queue.test.ts` "should run two ops of the same tick in order".
- **AC7** — Plan deleted elsewhere, then an edit: no document is re-created, the page goes back to
  the week (setup) with the empty state «Nessun piano per questa settimana» (the saved-plan chips
  are re-read, so no stale «Questa settimana ha già un piano» banner), and the toast reads
  `PLAN_GONE_MESSAGE` «Questo piano non esiste più: forse è stato eliminato da un altro
  dispositivo» exactly once, even with two edits queued. Proof: E2E `plan-writes.spec.ts` "should
  reload the week when the plan was deleted elsewhere" (`weekPlans` count 0 + empty-state heading
  + no week-taken banner + toast text, no `projects/` in any toast); hook test "should reload the
  week once when the plan was deleted elsewhere"; page test "should refresh the saved plans after
  a plan deleted elsewhere".
- **AC8** — Offline, an edit rolls back with «Non sono riuscito a salvare: controlla la connessione
  e riprova» and Firestore is unchanged once back online. Proof: E2E `plan-writes.spec.ts` "should
  put the cell back when the write fails offline"; guided phase C measures the delay.
- **AC9** — No toast shows a raw Firebase message: only a `PlannerError` message or a fixed Italian
  text. "Copia piano" onto a taken week still reads «Esiste già un piano per quella settimana».
  Proof: Jest `planner-errors.test.ts` "should hide a FirebaseError behind the fixed text"; hook
  test "should refuse to copy onto a taken week with a PlannerError"; AC7's E2E.
- **AC10** — Saving a legacy AI recipe converts its slot on the fresh document; if the slot changed
  meanwhile, the recipe exists, the slot is not overwritten and the toast reads «Ricetta salvata,
  ma il pasto era cambiato»; if the plan itself is gone, the info toast reads «Ricetta salvata nel
  ricettario; il piano di quella settimana non c'è più». Proof: Jest `meal-plan-slots.test.ts`
  "withSavedNewRecipe should return null when the meal changed"; hook test "should report a recipe
  saved on a plan gone meanwhile as saved"; E2E `plan-writes.spec.ts` "should save a legacy AI
  recipe and point the meal at it".
- **AC11** — A legacy AI recipe without servings is saved with `servings: 4`; duplicate category
  ids are saved once. Proof: Jest `meal-plan-slots.test.ts` "buildPlannerRecipeData should default
  servings to 4"; E2E AC10 test reads `recipes/{id}.servings === 4`.
- **AC12** — "Copia piano" copies the confirmed server state, after the queue drains. Proof: Jest `useMealPlanner`
  "should copy the confirmed plan once the queue drains" + `plan-op-queue.test.ts` "whenIdle should
  wait for an op queued while waiting" + guided phase C.
- **AC13** — Back to the foreground with the queue empty, on the calendar, with the editor and the
  copy / delete dialogs closed, the plan is re-read once; a structural difference is shown with «Ho
  aggiornato il piano con modifiche fatte su un altro dispositivo»; nothing is written. Proof:
  Jest `plan-op-queue.test.ts` "adoptServerPlan…"; hook test "should show changes made elsewhere on
  refresh without writing"; E2E `plan-writes.spec.ts` "should show changes made elsewhere on
  return to the foreground" (`updatedAt` unchanged in Firestore + decoy title visible).
- **AC14** — Guards are re-evaluated on the fresh plan (last day, last meal type, people on an empty
  cell). Proof: Jest `meal-plan-slots.test.ts` "withoutDay should refuse to remove the last day"
  and siblings; `meal-plans.test.ts` "should throw slot-changed and write nothing when the op
  returns null".
- **AC15** — A plan just created or replaced (08's `runWeekCreation`) is editable at once: the
  queue knows it, and an edit with no plan installed rejects instead of resolving silently behind
  a success toast. Proof: hook test "should make a newly created plan editable"; Jest
  `plan-op-queue.test.ts` "should reject a run with no plan installed".

---

## 3. Decisions

Owner:
- **D44 (2026-12-10)** — two phones on the plan: «Unire da sole» (per-meal merge, on the same meal
  the last wins). This is the merge model of the whole spec.
- **D8 (2026-12-10)** — order: «Prima l'assistente AI», then the data that gets lost (list, plan,
  pantry, step quantities). This spec is in the second group.
- **A1 (2026-12-10, adopted by the planner, reversible)** — the installed app needs the network:
  no offline use. A transaction offline fails and the screen rolls back; no queue survives a
  reload.
- Judges' choice adopted by the planner (the series index § 4, reversible): «salvataggio piano fallito →
  la cella torna a ciò che è salvato + messaggio».

Adopted here (reversible, with reason):
1. **No snapshot rollback**: display = `applyPendingOps(confirmed, pending)`. Reason: a snapshot
   would erase ops queued after the failed one (verification note of no-rollback-1).
2. **One transaction at a time per client** (promise chain inside `createPlanOpQueue`). Reason:
   the same-tick case (AGENTS.md:120) needs order, and serial transactions never contend with
   each other.
3. **Ops are pure; randomness is computed outside** (↺ pick, autofill shuffle). Reason:
   `runTransaction` re-runs the update function on contention.
4. **The queue lives in a plain module** `src/lib/utils/plan-op-queue.ts` (new), not inside the
   hook. Reason: rollback, ordering and remote-change detection are tested in Jest without
   mounting React or mocking Firestore; `runPlanOp` keeps its contract name and signature.
5. **`permission-denied` and `not-found` both mean "gone"**, through 08's `isPlanGoneError` (one
   definition, reused by `toPlannerError`). Reason: the read rule denies a read of a deleted
   document (`firestore.rules:65`); in both cases the right answer is reloading the week. Other
   codes → `'write'`.
6. **Remote changes detected by structure, never by `updatedAt`** (`samePlanStructure`). Reason:
   after our own `serverTimestamp()` write the client does not know the new value. A discreet
   info toast «Ho aggiornato il piano con modifiche fatte su un altro dispositivo».
7. **Refresh on `visibilitychange → visible`** only with the queue empty, the calendar shown and
   the editor, the copy dialog and the delete dialog closed: one `getDoc`, no `onSnapshot`.
   Reason: CLAUDE.md "No onSnapshot listeners"; a refresh under an open dialog could turn the plan
   it is about into the setup screen while the dialog still offers to act on it. 08's replace
   dialog lives in the setup step, already excluded.
8. **Guard messages stay where they are today** (each hook mutation pre-checks on the plan on
   screen and throws `PlannerError('guard', <today's Italian text>)`); `runPlanOp` keeps a generic
   guard. Reason: the contract signature `runPlanOp(op)` has no message parameter.
9. **`updateMealPlanSlots` and `updateMealPlan` are deleted**. Reason: no caller remains; keeping
   them invites a direct whole-array write again.
10. **Saving an AI recipe while the user has switched week**: the conversion is written with
    `mutateMealPlan` on the original plan id (transactional, no display). Reason: otherwise the
    recipe exists while its slot still offers "Salva" → duplicate on the next save.
11. **The planner keeps its own ParsedRecipe → Recipe mapping** (`buildPlannerRecipeData`, pure,
    tested), field for field as today except servings and category dedup. Reason: the AI
    assistant's mapping has a different source name and lives in another spec.
12. **Saved-plan chips refresh on plan identity only**: the effect at `page.tsx:160-166` depends on
    `currentPlan?.id`, not `currentPlan`. Reason: with optimistic + confirmed renders each
    mutation would cost two `getUserMealPlans` queries instead of today's one.
13. **E2E in a new file `e2e/plan-writes.spec.ts`** with its own throwaway user, seeded with 08's
    `seedWeekPlan` and counted with `weekPlans`. Reason: one user per spec file; 08's week tests
    create current-week plans that would collide; a second seed helper would duplicate 08's.
14. **The "gone" toast is shown once, by the hook**: `runPlanOp` toasts `PLAN_GONE_MESSAGE` only for
    the first 'gone' of the plan still on screen (a ref remembers the plan id already handled),
    then reloads the week; it always rethrows, so no success toast follows. The page shows nothing
    more for a 'gone' and re-reads the saved-plan chips. Reason: two queued ops on a deleted plan
    would otherwise toast twice, and an op on a plan the user already left (another week, or the
    plan they deleted themselves with «Elimina piano») would announce a reload that does not
    happen.
15. **`PlannerError` keeps 08's shape**; the message becomes optional (default per kind) and the
    'gone' / 'week-taken' defaults ARE 08's `PLAN_GONE_MESSAGE` / `WEEK_TAKEN_MESSAGE`. Reason: one
    text per case across the planner; 08's callers keep compiling.
16. **'slot-changed' default text is neutral** («Il piano è cambiato su un altro dispositivo:
    modifica non applicata»). Reason: the same kind is thrown when a day or meal-type guard fails on
    the fresh plan, not only a meal.
17. **The copy guards keep 08's typed throws** — `PlannerError('guard', 'Nessun piano da copiare')`
    and `PlannerError('week-taken', 'Esiste già un piano per quella settimana', existing.id)` —
    and only their source changes (the confirmed plan after the queue drains). Reason:
    `WEEK_TAKEN_MESSAGE` says «Questa settimana», which is wrong for a target week chosen in a
    dialog; this spec pins the text with a hook test.

Overturned: none for this area (D22 → D46 concerns the recipe form). Within the series, 08's
`PlannerError` constructor `(kind, message: string, planId = null)` gains a default message
(§ 11, explicit contract change).

---

## 4. The solution

### 4.1 Schema and data
No new field, no rule, no index, no migration. Writes stay `null`, never `undefined`
(`pickPlanPatch` drops `undefined` keys). Legacy slots are never rewritten unless the op targets
them (ops keep untouched slots as the same object). Cost: each mutation is now 1 read + 1 write
(was 1 write); each return to the foreground on the calendar is 1 read.

### 4.2 Pure modules (complete code, run with node)

**Prototype run** (planning session of 2026-12-10; the runner is not in the repo): it
transpiled the four files below with the repo's TypeScript (today's `meal-plan-slots.ts` + the
additions; the real `meal-types.ts` and `planner-members.ts`) against a fake Firestore
transaction: **22 checks passed** (per-meal merge, last-wins on one meal, structural-only write,
legacy slot intact, slot-changed/gone/empty patch, error mapping, fresh guards, autofill on empty
cells only, AI save conversion, rollback in the middle of the queue, structure comparison, same-tick
ordering, guard without write, remote-change detection, display untouched for a plan off screen,
`adoptServerPlan`, recipe builder, 08's error contract kept — `planId`, shared gone/week-taken
texts, `isPlanGoneError` —, `planId` on `mutateMealPlan` errors, a run with no plan installed
rejecting). Five mutations were run and each turned the run red: `servings || 4` → `?? 0`; no
`remove(entry)` in the queue's `catch`; `permission-denied` dropped from the gone codes; the
no-base `run` back to `Promise.resolve()`; `'week-taken'` default not equal to
`WEEK_TAKEN_MESSAGE`. A strict `tsc --noEmit` of the four files against the repo's `src/types`
and `firebase` typings passed (scaffold deleted afterwards); the final `planner-errors.ts` was
re-checked alone with `tsc --noEmit --strict --target ES2017` (exit 0).

#### `src/lib/utils/meal-plan-slots.ts` — appended (imports become `MealPlan, MealSlot, MealSlotVariant, MealType, ParsedRecipe, Recipe, Season` from `@/types`; `findSlot` is the existing one at :21-27)

```ts
/**
 * The structural fields a plan mutation may change. Shopping state (checked ids, custom
 * items, pantry re-inclusions), defaultServingsPlanned, season and every other field stay
 * out: they have their own writers and must never ride a structural write.
 */
export type PlanPatch = Partial<Pick<MealPlan, 'slots' | 'activeDays' | 'activeMealTypes'>>;

/**
 * One planner mutation, expressed as a pure function of the plan it applies to.
 *
 * RULES (the transaction depends on them):
 * - Pure and deterministic: runTransaction may call it up to 5 times on fresher copies of
 *   the document. Anything random (the ↺ pick, the autofill shuffle) is computed BEFORE,
 *   outside the op, and captured by value.
 * - Returns null when the mutation no longer makes sense on that plan (the slot it edits
 *   is gone, a guard fails): nothing is written.
 * - Returns `{}` when there is nothing to change (the day is already there): no write.
 * - Leaves every slot it does not touch as the SAME object, so a legacy slot
 *   (`servingsPlanned == null`) stays byte for byte as stored.
 */
export type PlanOp = (plan: MealPlan) => PlanPatch | null;

const PLAN_PATCH_KEYS = ['slots', 'activeDays', 'activeMealTypes'] as const;

/**
 * Keeps only the structural keys whose value is defined. Firestore rejects `undefined`, and
 * an op that smuggles another key through a cast must not reach the document.
 */
export function pickPlanPatch(patch: PlanPatch): PlanPatch {
  const picked: PlanPatch = {};
  for (const key of PLAN_PATCH_KEYS) {
    if (patch[key] !== undefined) {
      (picked as Record<string, unknown>)[key] = patch[key];
    }
  }
  return picked;
}

/** The plan with the patch applied (structural keys only). */
export function applyPlanPatch(plan: MealPlan, patch: PlanPatch): MealPlan {
  return { ...plan, ...pickPlanPatch(patch) };
}

/**
 * What the screen shows: the last confirmed server state with the queued ops replayed on
 * top, in order. An op that returns null on this base is skipped.
 *
 * WHY THIS IS THE ROLLBACK: a failed op is removed from the queue and the display is
 * recomputed — no snapshot is restored, so ops queued after it survive.
 */
export function applyPendingOps(plan: MealPlan, ops: PlanOp[]): MealPlan {
  return ops.reduce<MealPlan>((current, op) => {
    const patch = op(current);
    return patch === null ? current : applyPlanPatch(current, patch);
  }, plan);
}

/** Lifts a slots transform (withBaseRecipe, withSlotServings…) into a PlanOp. */
export function slotsOp(transform: (slots: MealSlot[], plan: MealPlan) => MealSlot[] | null): PlanOp {
  return (plan) => {
    const slots = transform(plan.slots, plan);
    return slots === null ? null : { slots };
  };
}

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

function activeDaysOf(plan: MealPlan): number[] {
  return plan.activeDays ?? ALL_DAYS;
}

/**
 * Removes a day and its slots. Null when it would leave the plan without days; `{}` when
 * the day is already gone (another device removed it).
 */
export function withoutDay(plan: MealPlan, dayIndex: number): PlanPatch | null {
  const days = activeDaysOf(plan);
  if (!days.includes(dayIndex)) return {};
  const nextDays = days.filter(day => day !== dayIndex);
  if (nextDays.length === 0) return null;
  return {
    activeDays: nextDays,
    slots: plan.slots.filter(slot => slot.dayIndex !== dayIndex),
  };
}

/** Re-adds a day, empty, in calendar order. `{}` when it is already active. */
export function withDay(plan: MealPlan, dayIndex: number): PlanPatch | null {
  const days = activeDaysOf(plan);
  if (days.includes(dayIndex)) return {};
  return { activeDays: [...days, dayIndex].sort((a, b) => a - b) };
}

/**
 * Adds a meal type, in canonical order. `prefilledSlots` (the autofill shuffle, computed
 * outside the op) land only on cells of that meal type that are still empty on THIS plan
 * and on days still active on it. `{}` when the meal type is already there.
 */
export function withMealType(
  plan: MealPlan,
  mealType: MealType,
  prefilledSlots: MealSlot[]
): PlanPatch | null {
  if (plan.activeMealTypes.includes(mealType)) return {};
  const days = activeDaysOf(plan);
  const additions = prefilledSlots.filter(
    slot =>
      slot.mealType === mealType &&
      days.includes(slot.dayIndex) &&
      !findSlot(plan.slots, slot.dayIndex, slot.mealType)
  );
  return {
    activeMealTypes: sortMealTypes([...plan.activeMealTypes, mealType]),
    ...(additions.length > 0 ? { slots: [...plan.slots, ...additions] } : {}),
  };
}

/**
 * Removes a meal type AND its slots (orphan slots would keep feeding the shopping list).
 * Null when it would leave the plan without meal types; `{}` when it is already gone.
 */
export function withoutMealType(plan: MealPlan, mealType: MealType): PlanPatch | null {
  if (!plan.activeMealTypes.includes(mealType)) return {};
  const nextTypes = plan.activeMealTypes.filter(type => type !== mealType);
  if (nextTypes.length === 0) return null;
  return {
    activeMealTypes: nextTypes,
    slots: plan.slots.filter(slot => slot.mealType !== mealType),
  };
}

/**
 * Points a legacy AI slot at the recipe just saved to the cookbook.
 *
 * @returns null when the slot no longer holds that inline recipe (cleared, changed, or
 *          already saved elsewhere): the caller says the recipe was saved but the meal
 *          had changed, instead of overwriting what is there now.
 */
export function withSavedNewRecipe(
  slots: MealSlot[],
  dayIndex: number,
  mealType: MealType,
  newRecipeTitle: string,
  recipeId: string
): MealSlot[] | null {
  const slot = findSlot(slots, dayIndex, mealType);
  if (!slot || !slot.newRecipe || slot.newRecipe.title !== newRecipeTitle) return null;
  return slots.map(current =>
    current === slot ? { ...current, existingRecipeId: recipeId, newRecipe: null } : current
  );
}

function normalizeForCompare(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeForCompare);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const inner = (value as Record<string, unknown>)[key];
      // null and a missing key mean the same thing on a slot (legacy documents omit them).
      if (inner === undefined || inner === null) continue;
      out[key] = normalizeForCompare(inner);
    }
    return out;
  }
  return value;
}

function slotOrder(a: MealSlot, b: MealSlot): number {
  return a.dayIndex - b.dayIndex || a.mealType.localeCompare(b.mealType);
}

/**
 * True when two plans have the same structure: slots (order-insensitive, key-order
 * insensitive, null ≡ missing), active days (null ≡ all seven) and active meal types.
 * Used to tell "another device changed the plan" apart from our own write — never
 * compare updatedAt: after our own serverTimestamp() write the client does not know it.
 */
export function samePlanStructure(a: MealPlan, b: MealPlan): boolean {
  const shape = (plan: MealPlan) =>
    JSON.stringify(
      normalizeForCompare({
        slots: [...plan.slots].sort(slotOrder),
        activeDays: activeDaysOf(plan),
        activeMealTypes: sortMealTypes(plan.activeMealTypes),
      })
    );
  return shape(a) === shape(b);
}

/** Fallback people for a recipe saved without a servings count (same as the AI assistant). */
const DEFAULT_RECIPE_SERVINGS = 4;

/**
 * The cookbook document for a legacy AI recipe saved from the planner ("Salva nel
 * ricettario"). Servings default to 4, never 0: a 0 printed a stray «0» on the detail
 * page and made the nutrition estimate refuse the recipe. Category ids are deduplicated
 * (two names can resolve to the same category). Missing estimates are omitted, never
 * undefined.
 */
export function buildPlannerRecipeData(
  recipe: ParsedRecipe,
  categoryIds: string[],
  seasons: Season[]
): Omit<Recipe, 'id' | 'userId' | 'createdAt' | 'updatedAt'> {
  const uniqueCategoryIds = [...new Set(categoryIds.filter(Boolean))];
  return {
    title: recipe.title,
    description: '',
    ingredients: recipe.ingredients,
    steps: recipe.steps,
    servings: recipe.servings || DEFAULT_RECIPE_SERVINGS,
    prepTime: recipe.prepTime ?? 0,
    cookTime: recipe.cookTime ?? 0,
    totalTime: (recipe.prepTime ?? 0) + (recipe.cookTime ?? 0),
    notes: recipe.notes ?? '',
    tags: [],
    techniqueIds: [],
    images: [],
    source: {
      type: 'manual',
      name: 'Generata con Pianificatore AI',
    },
    aiSuggested: true,
    ...(uniqueCategoryIds.length ? { categoryIds: uniqueCategoryIds } : {}),
    ...(seasons.length > 0 ? { seasons } : {}),
    ...(recipe.caloriesPerServing ? { caloriesPerServing: recipe.caloriesPerServing } : {}),
    ...(recipe.servingWeightGrams != null ? { servingWeightGrams: recipe.servingWeightGrams } : {}),
    ...(recipe.macrosPerServing != null ? { macrosPerServing: recipe.macrosPerServing } : {}),
  };
}
```

Also in this file: the header comment's FIRESTORE SAFETY line (:15-17) names `mutateMealPlan()`
instead of `updateMealPlanSlots()`.

#### `src/lib/utils/planner-errors.ts` — EXTENDED (created by 08)

Everything 08 exports stays, unchanged: `PlannerErrorKind`, `PlannerError` with `planId`,
`WEEK_TAKEN_MESSAGE`, `PLAN_GONE_MESSAGE`, `CREATE_PLAN_FAILED_MESSAGE`, `isPlanGoneError`,
`plannerErrorMessage`. Added: `PLANNER_ERROR_MESSAGES` (whose `gone` and `'week-taken'` entries ARE
08's constants) and `toPlannerError`, built on `isPlanGoneError`. Changed (explicit change to 08's
contract): the constructor's `message` gets the default `PLANNER_ERROR_MESSAGES[kind]`. The file
after this spec:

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

export const WEEK_TAKEN_MESSAGE = 'Questa settimana ha già un piano';
export const PLAN_GONE_MESSAGE =
  'Questo piano non esiste più: forse è stato eliminato da un altro dispositivo';
/** Any other failure while creating or replacing a week's plan (the SDK text never reaches the user). */
export const CREATE_PLAN_FAILED_MESSAGE =
  'Non sono riuscito a creare il piano: controlla la connessione e riprova';

/** The default text of each kind, used when the thrower has nothing more specific to say. */
export const PLANNER_ERROR_MESSAGES: Record<PlannerErrorKind, string> = {
  guard: 'Questa modifica non si può applicare al piano',
  'week-taken': WEEK_TAKEN_MESSAGE,
  gone: PLAN_GONE_MESSAGE,
  // Neutral on purpose: the same kind covers a meal, a day or a meal type changed elsewhere.
  'slot-changed': 'Il piano è cambiato su un altro dispositivo: modifica non applicata',
  write: 'Non sono riuscito a salvare: controlla la connessione e riprova',
};

export class PlannerError extends Error {
  readonly kind: PlannerErrorKind;
  /** The plan the error is about, when there is one ('week-taken': the week's plan). */
  readonly planId: string | null;

  constructor(
    kind: PlannerErrorKind,
    message: string = PLANNER_ERROR_MESSAGES[kind],
    planId: string | null = null
  ) {
    super(message);
    this.name = 'PlannerError';
    this.kind = kind;
    this.planId = planId;
  }
}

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

/**
 * Normalizes anything a plan write can throw: a PlannerError passes through, a "plan
 * gone" Firestore error becomes 'gone', anything else 'write' — always with the kind's
 * fixed Italian text, never the SDK's.
 */
export function toPlannerError(err: unknown, planId: string | null = null): PlannerError {
  if (err instanceof PlannerError) return err;
  return new PlannerError(isPlanGoneError(err) ? 'gone' : 'write', undefined, planId);
}

/** The text a toast may show: a PlannerError's own message, otherwise the fixed fallback. */
export function plannerErrorMessage(err: unknown, fallback: string): string {
  return err instanceof PlannerError ? err.message : fallback;
}
```

#### `src/lib/utils/plan-op-queue.ts` — new

```ts
import { MealPlan } from '@/types';
import { PlanOp, applyPendingOps, samePlanStructure } from '@/lib/utils/meal-plan-slots';
import { PlannerError, toPlannerError } from '@/lib/utils/planner-errors';

/**
 * The planner's write coordinator, kept out of React so it is tested without mounting
 * the hook or mocking Firestore.
 *
 * MODEL: what the screen shows is ALWAYS `applyPendingOps(confirmed, pending)`.
 * - `confirmed` is the last state the server gave us (a load, a refresh, the result of a
 *   transaction).
 * - `pending` holds the ops not yet confirmed, in order, each tagged with its plan id.
 * One transaction at a time per client (a promise chain): two taps in the same tick are
 * replayed in order, each on the document the previous one wrote. A failed op leaves the
 * queue and the display is recomputed — that is the rollback, with no snapshot.
 */

export interface PlanOpQueueDeps {
  /** The transactional write: mutateMealPlan(planId, uid, op) bound to the user. */
  commit: (planId: string, op: PlanOp) => Promise<MealPlan>;
  /** Puts a plan on screen (the hook's applyPlan). */
  onDisplay: (plan: MealPlan | null) => void;
  /** After every settled op, success or failure (the hook's invalidateShoppingList). */
  onSettled: () => void;
  /** A transaction found changes made elsewhere since our last confirmed state. */
  onRemoteChange: () => void;
}

export interface PlanOpQueue {
  /** Installs a server state (load, refresh, creation); null leaves the calendar. */
  install: (plan: MealPlan | null) => void;
  /**
   * Offers a copy just read from the server (return to the foreground). Adopted only when
   * nothing is queued and it is still the plan on screen; 'updated' when its structure
   * differs from the confirmed one (changes made on another device).
   */
  adoptServerPlan: (fetched: MealPlan) => 'skipped' | 'unchanged' | 'updated';
  /** Queues an op on the plan on screen. Rejects with a PlannerError. */
  run: (op: PlanOp) => Promise<void>;
  confirmed: () => MealPlan | null;
  display: () => MealPlan | null;
  isIdle: () => boolean;
  /** Resolves once every queued op has settled. */
  whenIdle: () => Promise<void>;
}

interface PendingEntry {
  planId: string;
  op: PlanOp;
}

export function createPlanOpQueue(deps: PlanOpQueueDeps): PlanOpQueue {
  let confirmedPlan: MealPlan | null = null;
  let pending: PendingEntry[] = [];
  let chain: Promise<void> = Promise.resolve();

  function display(): MealPlan | null {
    if (!confirmedPlan) return null;
    const planId = confirmedPlan.id;
    return applyPendingOps(
      confirmedPlan,
      pending.filter(entry => entry.planId === planId).map(entry => entry.op)
    );
  }

  function remove(entry: PendingEntry) {
    pending = pending.filter(candidate => candidate !== entry);
  }

  function install(plan: MealPlan | null) {
    confirmedPlan = plan;
    deps.onDisplay(display());
  }

  function adoptServerPlan(fetched: MealPlan): 'skipped' | 'unchanged' | 'updated' {
    if (pending.length > 0 || !confirmedPlan || confirmedPlan.id !== fetched.id) return 'skipped';
    if (samePlanStructure(confirmedPlan, fetched)) return 'unchanged';
    install(fetched);
    return 'updated';
  }

  function run(op: PlanOp): Promise<void> {
    const base = display();
    // No plan installed: refusing loudly beats a silent no-op behind a success toast.
    if (!base) return Promise.reject(new PlannerError('guard'));
    if (op(base) === null) return Promise.reject(new PlannerError('guard'));

    const entry: PendingEntry = { planId: base.id, op };
    pending = [...pending, entry];
    deps.onDisplay(display());

    const settled = chain.then(async () => {
      const before = confirmedPlan?.id === entry.planId ? confirmedPlan : null;
      try {
        const result = await deps.commit(entry.planId, op);
        remove(entry);
        if (confirmedPlan?.id === entry.planId) {
          const expected = before ? applyPendingOps(before, [op]) : null;
          confirmedPlan = result;
          if (expected && !samePlanStructure(expected, result)) deps.onRemoteChange();
          deps.onDisplay(display());
        }
      } catch (err) {
        remove(entry);
        if (confirmedPlan?.id === entry.planId) deps.onDisplay(display());
        throw toPlannerError(err, entry.planId);
      } finally {
        deps.onSettled();
      }
    });

    // The chain must survive a failed op, or every later op would reject unrun.
    chain = settled.catch(() => undefined);
    return settled;
  }

  return {
    install,
    adoptServerPlan,
    run,
    confirmed: () => confirmedPlan,
    display,
    isIdle: () => pending.length === 0,
    whenIdle: async () => {
      // An op queued while we wait extends the chain: wait until it stops moving.
      let observed: Promise<void>;
      do {
        observed = chain;
        await observed;
      } while (observed !== chain);
    },
  };
}
```

#### `src/lib/firebase/meal-plans.ts` — `mutateMealPlan` added next to 08's `replaceMealPlanContent`; imports (08 already brought `runTransaction`, `PlannerError`, `PLAN_GONE_MESSAGE`, `isPlanGoneError`) gain `toPlannerError` and `PlanOp`, `applyPlanPatch`, `pickPlanPatch`; `updateMealPlanSlots` (:138-152) and `updateMealPlan` (:154-168) deleted; `getMealPlan`'s comment (:55-60) keeps 08's measured wording and adds "callers map the error with `isPlanGoneError` / `toPlannerError`"

```ts
/**
 * The one structural write door of a plan: reads the document inside a transaction,
 * applies the op to that FRESH copy and writes back only what the op changed.
 *
 * WHY A TRANSACTION: every mutation used to rewrite the whole `slots` array from the
 * copy loaded at page mount, so a page left open on a second device erased, at its first
 * edit, everything saved elsewhere since. Re-applying a pure op on the fresh document
 * merges per meal: edits to different meals all survive, on the same meal the last wins.
 *
 * Writes only `slots` / `activeDays` / `activeMealTypes` (+ updatedAt): the shopping
 * state and every other field on the document are never touched here.
 *
 * NOTE: the returned plan carries the PREVIOUS updatedAt (serverTimestamp is resolved
 * by the server): never use it to detect changes, compare structure instead.
 *
 * Offline it fails (a client transaction needs the server): the caller rolls back.
 *
 * WHY ERRORS THROWN INSIDE DO NOT RETRY: the SDK retries only FirebaseErrors with a
 * retryable code; a PlannerError thrown by the update function rejects at once.
 *
 * @throws PlannerError (planId set) 'gone' (missing, not the user's, or read denied),
 *         'slot-changed' (the op returned null on the fresh plan), 'write' (anything else)
 */
export async function mutateMealPlan(planId: string, userId: string, op: PlanOp): Promise<MealPlan> {
  const planRef = doc(db, COLLECTION, planId);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(planRef);
      if (!snap.exists() || snap.data().userId !== userId) {
        throw new PlannerError('gone', PLAN_GONE_MESSAGE, planId);
      }

      const fresh = { id: snap.id, ...snap.data() } as MealPlan;
      const patch = op(fresh);
      if (patch === null) {
        throw new PlannerError('slot-changed', undefined, planId);
      }

      const update = pickPlanPatch(patch);
      if (Object.keys(update).length === 0) {
        return fresh;
      }

      tx.update(planRef, { ...update, updatedAt: serverTimestamp() });
      return applyPlanPatch(fresh, update);
    });
  } catch (err) {
    throw toPlannerError(err, planId);
  }
}
```

The SDK facts behind the two comments, read in `node_modules/@firebase/firestore/dist/index.esm2017.js`
(4.7.3, inside firebase 10.14.1): `__PRIVATE_TransactionRunner` (:17531) retries an error only when
its `name` is `"FirebaseError"` and its code is `aborted`, `failed-precondition`, `already-exists`
or non-permanent (:17567-17576), so a `PlannerError` rejects at once; the default is
`maxAttempts: 5` (:21602) with an exponential backoff starting at 1 s, factor 1.5
(`__PRIVATE_ExponentialBackoff`, :14139), so an offline transaction (`unavailable`, non-permanent)
gives up after four waits of about 1 + 1.5 + 2.25 + 3.4 ≈ 8 s plus jitter and the failed requests.

### 4.3 Hook — `src/lib/hooks/useMealPlanner.ts`

Final signatures (`UseMealPlannerReturn`, :68-101): every existing member (and every member 08
adds) keeps its signature; one member and one exported type are added:
```ts
/** What a foreground refresh did: 'gone' tells the page to re-read the saved-plan chips. */
export type PlanRefreshOutcome = 'skipped' | 'unchanged' | 'updated' | 'gone';

/** Re-reads the plan on screen when nothing is queued; shows changes made elsewhere. */
refreshPlan: () => Promise<PlanRefreshOutcome>;
```

Changes:
- Imports: drop `updateMealPlanSlots`, `updateMealPlan`; add `getMealPlan`, `mutateMealPlan`;
  from `meal-plan-slots` add `PlanOp`, `slotsOp`, `withoutDay`, `withDay`, `withMealType`,
  `withoutMealType`, `withSavedNewRecipe`, `buildPlannerRecipeData`; from `planner-errors` add
  `toPlannerError` next to 08's `PlannerError`, `PLAN_GONE_MESSAGE`, `isPlanGoneError`; add
  `createPlanOpQueue`; `import toast from 'react-hot-toast'` (hooks already do it:
  `useDepartmentOverrides.ts`).
- `latestPlanRef` + `applyPlan` (:133-137) stay: `applyPlan` is the queue's `onDisplay`, so
  `latestPlanRef.current` is always the display.
- Queue, created once:
  ```ts
  const REMOTE_CHANGE_MESSAGE = 'Ho aggiornato il piano con modifiche fatte su un altro dispositivo';
  const commitRef = useRef<(planId: string, op: PlanOp) => Promise<MealPlan>>(() =>
    Promise.reject(new PlannerError('gone')));
  commitRef.current = (planId, op) =>
    user ? mutateMealPlan(planId, user.uid, op) : Promise.reject(new PlannerError('gone'));
  const settledRef = useRef<() => void>(() => {});
  settledRef.current = invalidateShoppingList;
  const [queue] = useState(() => createPlanOpQueue({
    commit: (planId, op) => commitRef.current(planId, op),
    onDisplay: applyPlan,
    onSettled: () => settledRef.current(),
    onRemoteChange: () => toast(REMOTE_CHANGE_MESSAGE, { icon: 'ℹ️' }),
  }));
  ```
- Install points. Every place that puts a server or freshly created plan on screen calls
  `queue.install(plan)` instead of `applyPlan(plan)`: `loadPlan` (:163; it also serves 08's
  `loadPlanById`), `loadPlanForWeek` (:184, with `null`), 08's `runWeekCreation` (its single
  `applyPlan(plan)` after create or replace) and `resetToSetup` (:688). After this spec no
  `applyPlan` call with a plan remains outside the queue: `applyPlan` is only the queue's
  `onDisplay`. A plan left out of the queue would make every later edit reject with `'guard'`
  (the queue has no base), which the hook test "should make a newly created plan editable" pins.
- `runPlanOp` replaces `commitSlots` (:338-342) and the writes at :497, :520, :565, :601, :680:
  ```ts
  // The plan whose deletion was already announced: later ops failing on it stay silent.
  const goneHandledRef = useRef<string | null>(null);

  const runPlanOp = useCallback(async (op: PlanOp): Promise<void> => {
    const shown = latestPlanRef.current;
    try {
      await queue.run(op);
    } catch (err) {
      const plannerError = toPlannerError(err, shown?.id ?? null);
      if (
        plannerError.kind === 'gone' &&
        shown &&
        latestPlanRef.current?.id === shown.id &&
        goneHandledRef.current !== shown.id
      ) {
        goneHandledRef.current = shown.id;
        toast.error(PLAN_GONE_MESSAGE);
        try {
          await loadPlanForWeek(shown.weekStartDate);
        } catch {
          resetToSetup();
        }
      }
      throw plannerError;
    }
  }, [queue, loadPlanForWeek, resetToSetup]);
  ```
  (`resetToSetup` moves above `runPlanOp`.) Cases: two ops queued on a deleted plan → the first
  toasts and reloads, the second finds `goneHandledRef` set (or the plan no longer on screen) and
  only rethrows; an op on a plan the user already left (another week, or their own «Elimina
  piano») → no toast, no reload, rethrow. Every 'gone' still rejects, so no success toast follows.
- The ten mutations (signatures unchanged):
  - `updateSlot` → `runPlanOp(slotsOp((slots, plan) => withBaseRecipe(slots, dayIndex, mealType, { id: recipeId, title }, resolvePlanServings(plan))))`.
  - `clearSlot` → `runPlanOp(slotsOp(slots => withClearedSlot(slots, dayIndex, mealType)))`.
  - `setSlotServings` / `setSlotVariants` → pre-check `findSlot(latestPlanRef.current.slots, …)`;
    missing → `throw new PlannerError('guard', 'Scegli prima la ricetta base di questo pasto')`;
    then `slotsOp` over `withSlotServings` / `withSlotVariants(…, resolvePlanServings(plan))`.
  - `reshuffleSlot` → the pick (:438-455) stays on `latestPlanRef.current`; no replacement →
    `PlannerError('guard', 'Non ho altre ricette adatte per rimescolare questo slot')`; then
    `runPlanOp(slotsOp((slots, plan) => withBaseRecipe(slots, dayIndex, mealType, replacement, resolvePlanServings(plan))))`;
    `regeneratingSlots` handling unchanged.
  - `removeDay` → pre-check `withoutDay(plan, dayIndex) === null` → `PlannerError('guard', 'Il piano
    deve mantenere almeno un giorno attivo')`; `runPlanOp(plan => withoutDay(plan, dayIndex))`.
  - `addDay` → `runPlanOp(plan => withDay(plan, dayIndex))`.
  - `addMealType` → `plan = latestPlanRef.current`; return if missing or already active;
    `prefilled = options?.autofill ? buildShuffledSlots(recipes, { season: plan.season,
    activeMealTypes: [mealType], activeDays: plan.activeDays ?? null, mealTypeConfigs: null,
    defaultServingsPlanned: resolvePlanServings(plan) }).slots : []`;
    `runPlanOp(fresh => withMealType(fresh, mealType, prefilled))`. The hook-level
    `defaultServingsPlanned` dependency (:570) goes.
  - `removeMealType` → as `removeDay`, message 'Il piano deve mantenere almeno una portata'.
  - `saveNewRecipeToCookbook`:
    ```ts
    const plan = latestPlanRef.current;
    if (!user || !plan || !slot.newRecipe) throw new PlannerError('guard', 'Dati mancanti per il salvataggio');
    const categoryIds = await resolveCategoryIds(user.uid, categoryNames);
    const newRecipeId = await createRecipe(user.uid, buildPlannerRecipeData(slot.newRecipe, categoryIds, seasons));
    queryClient.invalidateQueries({ queryKey: recipesQueryKey(user.uid) });
    const title = slot.newRecipe.title;
    const op = slotsOp(slots => withSavedNewRecipe(slots, slot.dayIndex, slot.mealType, title, newRecipeId));
    try {
      if (latestPlanRef.current?.id === plan.id) {
        await runPlanOp(op);
      } else {
        // The user moved to another week while the recipe was created: convert the slot
        // on its own plan, transactionally, without touching what is on screen.
        await mutateMealPlan(plan.id, user.uid, op);
        invalidateShoppingList();
      }
    } catch (err) {
      const plannerError = toPlannerError(err, plan.id);
      if (plannerError.kind === 'guard' || plannerError.kind === 'slot-changed') {
        throw new PlannerError('slot-changed', 'Ricetta salvata, ma il pasto era cambiato', plan.id);
      }
      if (plannerError.kind === 'gone') {
        // The recipe exists in the cookbook; only its plan is gone. Said as information,
        // in both branches (on screen, runPlanOp has already announced the reload).
        throw new PlannerError(
          'slot-changed',
          "Ricetta salvata nel ricettario; il piano di quella settimana non c'è più",
          plan.id
        );
      }
      throw plannerError;
    }
    return newRecipeId;
    ```
- `copyPlanToWeek` (:263-277, as 08 leaves it): first `await queue.whenIdle()`, then `const source =
  queue.confirmed()` instead of `currentPlan`; missing → 08's `PlannerError('guard', 'Nessun piano
  da copiare')`; the target-week guard (:268-271, canonical through 08's `getMealPlanByWeek`) keeps
  08's `new PlannerError('week-taken', 'Esiste già un piano per quella settimana', existing.id)`
  (decision 17); `buildPlanCopy(source, targetWeekStartDate)`; the `currentPlan` dependency goes.
- `refreshPlan` (new):
  ```ts
  const refreshPlan = useCallback(async (): Promise<PlanRefreshOutcome> => {
    const shown = queue.confirmed();
    if (!user || !shown || !queue.isIdle()) return 'skipped';
    let fresh: MealPlan | null;
    try {
      fresh = await getMealPlan(shown.id, user.uid);
    } catch (err) {
      if (!isPlanGoneError(err)) return 'skipped'; // transient: try again next time
      fresh = null;
    }
    if (queue.confirmed()?.id !== shown.id || !queue.isIdle()) return 'skipped';
    if (!fresh) {
      goneHandledRef.current = shown.id;
      toast(PLAN_GONE_MESSAGE, { icon: 'ℹ️' });
      try { await loadPlanForWeek(shown.weekStartDate); } catch { resetToSetup(); }
      return 'gone';
    }
    const outcome = queue.adoptServerPlan(fresh);
    if (outcome === 'updated') {
      toast(REMOTE_CHANGE_MESSAGE, { icon: 'ℹ️' });
      invalidateShoppingList();
    }
    return outcome;
  }, [user, queue, loadPlanForWeek, resetToSetup, invalidateShoppingList]);
  ```
- Creation error handling stays as 08 left it (`runWeekCreation`, `CREATE_PLAN_FAILED_MESSAGE`).
- The misplaced JSDoc at :328-331 ("Applies new slots optimistically…") goes with `commitSlots`.
- Header comment (:49-63) rewritten: SLOT PERSISTENCE → "structural edits of an existing plan go
  only through `runPlanOp()` → `mutateMealPlan()`: a pure `PlanOp` applied in a transaction on the
  fresh document (per-meal merge across devices). Replacing a whole week is the other door,
  `replaceMealPlanContent()` through `runWeekCreation()`, also transactional, whose result is
  installed in the queue"; OPTIMISTIC UI → "the screen is confirmed state + queued ops; a failed op
  leaves the queue and the screen recomputes, no snapshot"; CHECKLIST → "(1) a new mutation is a
  pure PlanOp in meal-plan-slots.ts, randomness computed outside; (2) it goes through runPlanOp(),
  never updateDoc/setCurrentPlan directly; (3) explicit nulls, never undefined; (4) a new plan is
  created only through runWeekCreation" (08's item 4 kept). The `latestPlanRef` comment (:123-132)
  becomes: "the display, readable synchronously: guards and ↺ picks read it; writes never start
  from it".

### 4.4 Page — `src/app/(dashboard)/pianificatore/page.tsx`
- Import `PlannerError`, `plannerErrorMessage` from `@/lib/utils/planner-errors` (08 already imports
  both); take `refreshPlan` from the hook.
- New page function, used by every structural handler:
  ```ts
  // The hook has already announced a deleted plan once and reloaded the week; here the
  // saved-plan chips must forget it, or the setup would offer to reopen a plan that is gone.
  function reportPlanWriteError(err: unknown, fallback: string) {
    if (err instanceof PlannerError && err.kind === 'gone') {
      if (user) {
        refreshSavedPlans(user.uid).catch(error => {
          console.error('Errore nell\'aggiornamento dei piani salvati:', error);
        });
      }
      return;
    }
    toast.error(plannerErrorMessage(err, fallback));
  }
  ```
- Every structural handler's `catch` becomes `reportPlanWriteError(err, '<today's fallback>')`:
  `handleReshuffleSlot` :185-187 ('Errore nel rimescolare lo slot'; after 08's recipes gate),
  `handleSlotSelect` :199-200 ('Errore nel salvataggio dello slot'), `handleSlotClear` :207-208
  ('Errore nella rimozione della ricetta'), `handleSlotServings` :220 ('Errore nel salvataggio delle
  persone'), `handleSlotVariants` :232 ('Errore nel salvataggio delle varianti'), `handleRemoveDay`
  :244-246, `handleAddDay` :255-257, `handleAddMealType` :270-272, `handleRemoveMealType`
  :281-283 (their fallbacks unchanged). The `useCallback` handlers' deps gain `user`. The comment at
  :237-238 names `PlannerError` messages. `handleConfirmCopy` :398-400 keeps 08's
  `toast.error(plannerErrorMessage(err, 'Errore nella copia del piano'))` (the copy never throws
  'gone'); with decision 17 the taken-week case shows «Esiste già un piano per quella settimana».
- `handleSaveNewRecipe` :300-303: a `PlannerError` of kind `'slot-changed'` → `toast(err.message,
  { icon: 'ℹ️' })` (the recipe WAS saved; this covers both the changed meal and the gone plan);
  anything else → `reportPlanWriteError(err, 'Errore nel salvataggio della ricetta')`.
- Saved-plans effect :160-166: `const currentPlanId = currentPlan?.id ?? null;` deps
  `[user, currentPlanId]`. It still returns early when there is no plan, which is why the 'gone'
  paths re-read the chips themselves.
- New effect (return to the foreground):
  ```ts
  useEffect(() => {
    // Suspended while anything on screen is about the plan: a refresh could turn it into
    // the setup step under an open editor or dialog.
    if (step !== 'calendar' || editorOpen || copyDialogOpen || deletePlanDialogOpen) return;
    function handleVisibility() {
      if (document.visibilityState !== 'visible') return;
      void refreshPlan().then(outcome => {
        if (outcome === 'gone' && user) {
          refreshSavedPlans(user.uid).catch(error => {
            console.error('Errore nell\'aggiornamento dei piani salvati:', error);
          });
        }
      });
    }
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [step, editorOpen, copyDialogOpen, deletePlanDialogOpen, refreshPlan, user]);
  ```

### 4.5 Components, routes, other surfaces
- No component changes: `MealSlotEditorSheet` keeps calling `onSetServings` then `onSetVariants`
  in the same tick (flush, :137-142); the queue orders them. `PlanStructureCard.runAndClose`
  still closes after an error (unchanged; the toast explains).
- No route, no rule, no index.
- `e2e/support/backend.ts`: no change. The E2E seeds with 08's `seedWeekPlan` (its slots are
  free-form records, so a `newRecipe` slot and a legacy slot without `servingsPlanned` fit as they
  are; its fixed `activeMealTypes` pranzo + cena cover every test here) and counts with `weekPlans`;
  `seedPlanWithMondayLunch` stays as it is (it writes `defaultServingsPlanned`, which
  `plan-shopping.spec.ts:79` relies on).

### 4.6 Indirect readers (same data, other places)
| Reader | Reads | What changes for it |
|---|---|---|
| `WeeklyCalendarGrid` + `computeWeekNutrition` / `computeDayNutrition` | `currentPlan` | Now the display (confirmed + pending): shows the optimistic state, then the merged server state. Re-measure: nutrition totals after a rollback (guided C). |
| `MealSlotEditorSheet` `currentSlot` (page :410-414) | display | Unchanged contract; refresh is suspended while it is open. |
| `NewRecipeReviewCard` list (page :407) | display | A slot converted elsewhere disappears from the list at the next refresh/transaction. |
| `useShoppingList` (`useShoppingList.ts:176`) | Firestore via `getMealPlanByWeek` | Invalidated after every settled op (success AND failure) and after a refresh that adopted changes. |
| `copyPlanToWeek` / `buildPlanCopy` | confirmed state after drain | No longer copies an unsaved display. |
| `defaultServingsPlanned` (hook :121) | display | Unchanged (`defaultServingsPlanned` is never in a patch). |
| Saved-plan chips (page :160-166) | `getUserMealPlans` | Re-read on plan identity change only (decision 12). |
| `meal-plan-slots.test.ts` existing 18 tests | pure slots functions | Untouched functions; still green (run 2026-12-10: 18/18). |
| `e2e/plan-shopping.spec.ts` "plan a new meal…" (:63-87) | `slots` after a pick | Must stay green (phase A); its seed `seedPlanWithMondayLunch` is not touched. |
| 08's `useMealPlanner.test.tsx` / `page.test.tsx` | mocks of `@/lib/firebase/meal-plans` | Mocks gain `mutateMealPlan` and `getMealPlan`; 08's test 29 asserts `mutateMealPlan` not called (`updateMealPlanSlots` no longer exists); 08's test 22 (`currentPlan` after a replace) now passes through `queue.install` in `runWeekCreation`. Specs 17 and 26 extend these files after this one. |
| 08's `planner-errors.test.ts` (14-15) / `meal-plans.test.ts` (16-19) | 08's exports | Unchanged and still green: no 08 export changes behavior; the constructor default only adds a call form. |
| 08's `replaceMealPlanContent` | the same document | Still the whole-week door (setup step only, after a confirmation); its result is installed in the queue. |

---

## 5. Constraints and traps

- **Never persist `undefined`** (CLAUDE.md Firebase; AGENTS.md:28, :114) — here this means
  `pickPlanPatch` drops `undefined` keys and every slot built by an op keeps explicit `null`s;
  `withMealType` adds `slots` only when there are additions.
- **Legacy invariant (CLAUDE.md Family plan; AGENTS.md:121)** — here this means an op never maps
  over all slots with a rebuild: untouched slots stay the same object, and no op gives a legacy
  slot a `servingsPlanned` unless it targets it with an explicit user action.
- **No `onSnapshot`** (CLAUDE.md React Query; AGENTS.md:200) — here this means the refresh is one
  `getDoc` on `visibilitychange`, gated.
- **Every plan mutation calls `invalidateShoppingList()`** (AGENTS.md:70) — here this means the
  queue's `onSettled` runs it after success and after failure (the list may have been fetched
  while the optimistic state was on screen).
- **Two plan mutations in the same tick** (AGENTS.md:120) — here this means the guard pre-checks
  and ↺ pick read `latestPlanRef.current` (the display), and the queue serializes the writes.
- **Transaction update functions are re-run on contention** — here this means ops are pure and
  deterministic, and `PlannerError` thrown inside aborts without retry (SDK :17567-17576, § 4.2).
- **Client transactions need the server** — here this means offline the op fails after the SDK's
  five attempts (about 8 s of backoff, § 4.2); the cell goes back with a toast (A1). E2E 3 waits up
  to 30 s; guided phase C4 records the measured delay. The write-timeout and network indicator are
  not added here (heir: 28).
- **Two write doors on one document** — here this means structural edits of an existing plan go
  only through `runPlanOp` → `mutateMealPlan`; replacing a whole week stays 08's
  `replaceMealPlanContent` through `runWeekCreation`, whose result goes through `queue.install`.
  No third door: `updateMealPlanSlots` / `updateMealPlan` are deleted.
- **`removeMealType` must drop the slots too** (AGENTS.md:104) — here this means
  `withoutMealType` filters slots in the same patch; same for `withoutDay`.
- **`sortMealTypes` on write** (AGENTS.md:105) — here this means `withMealType` sorts.
- **Firestore read rule on a deleted document** — here this means `permission-denied` is mapped to
  `'gone'` through 08's `isPlanGoneError` (decision 5); `getMealPlan`'s comment names the mapping.
- **Destructive confirmations / toasts** (CLAUDE.md Confirmations) — here this means no new dialog;
  errors via `react-hot-toast`, info toasts with the existing `ℹ️` pattern (page :507).
- **Playwright traps** (guided-testing.md :137-144) — here this means: the planner renders both
  layouts (chain `.locator('visible=true')`), never `networkidle`, wait for a marker of the NEXT
  state, poll Firestore with `expect.poll`.
- **Series rule** — no spec number, D-number or defect id in code, comments or test names.

---

## 6. Tests

Each test lists the mutation that turns it red.

### Jest, pure — `src/lib/utils/meal-plan-slots.test.ts` (extended)
- `withoutDay` "should remove the day and its slots" / "should refuse to remove the last day"
  (→ null) / "should return an empty patch when the day is already gone". Red if: the
  `nextDays.length === 0` guard is dropped; the slot filter is removed.
- `withDay` "should insert the day in calendar order" / "should return an empty patch when the day
  is active". Red if: the `.sort` is removed; the includes-check is removed (duplicate day).
- `withMealType` "should add prefilled slots only on empty cells of active days, in canonical
  order" / "should return an empty patch when the meal type is already there". Red if: the
  `findSlot` filter or the `days.includes` filter is removed; `sortMealTypes` is removed.
- `withoutMealType` "should drop the meal type and its slots" / "should refuse to remove the last
  meal type". Red if: slots are not filtered; the guard is dropped.
- `withSavedNewRecipe` "should point the AI slot at the saved recipe and keep the other slots" /
  "should return null when the meal changed". Red if: the title check is removed; the other slots
  are rebuilt (identity check `toBe`).
- `applyPendingOps` "should replay the ops in order and skip one that returns null" / "should keep
  later ops when a failed op is removed" (base + `[o1, opNullOnThatBase, o2]` → o1 and o2 shown).
  Red if: a null op resets the accumulator (`return plan` instead of `return current`), or the
  ops are replayed with `reduceRight`.
- `pickPlanPatch` "should keep only structural defined keys". Red if: the whitelist loop is
  replaced by a spread.
- `samePlanStructure` "should ignore slot order, key order, null versus missing and a null
  activeDays" / "should see a meal added elsewhere". Red if: slots are not sorted; null is not
  dropped.
- "should leave a legacy slot untouched when another meal changes" (legacy slot without
  `servingsPlanned`, op on another slot via each slot op; `toBe` identity + `toEqual` to the
  seed). Red if: `withSlotServings` maps with a spread on every slot.
- `buildPlannerRecipeData` "should default servings to 4 when missing or 0" / "should save each
  category id once" / "should omit missing estimates and keep a zero macro". Red if: `|| 4` →
  `?? 0`; the `Set` is removed; the `!= null` gate becomes truthy.

### Jest, pure — `src/lib/utils/planner-errors.test.ts` (08's file, EXTENDED; 08's tests 14-15 stay)
- "should map permission-denied and not-found to gone, anything else to write, keeping the plan
  id" (`toPlannerError({ code: 'permission-denied' }, 'p7')` → kind `gone`, `planId` 'p7', message
  `PLAN_GONE_MESSAGE`; `{ code: 'unavailable' }` → `write`). Red if: `toPlannerError` stops using
  `isPlanGoneError` and checks `not-found` only.
- "should pass a PlannerError through". Red if: `toPlannerError` always wraps.
- "should hide a FirebaseError behind the fixed text" (`{ code: 'permission-denied', message:
  'Missing or insufficient permissions.' }` → fallback). Red if: `plannerErrorMessage` returns
  `err.message` for any `Error`-like.
- "should default each kind to its message, sharing the gone and week-taken texts" (`new
  PlannerError('gone').message === PLAN_GONE_MESSAGE`, `PLANNER_ERROR_MESSAGES['week-taken'] ===
  WEEK_TAKEN_MESSAGE`, `planId` null by default). Red if: either entry becomes a second literal.

### Jest, plain module — `src/lib/utils/plan-op-queue.test.ts` (new)
`commit` is a `jest.fn` returning a deferred promise per call (manual resolve/reject), so each test
controls the order and the failure; the merge on the fresh document is tested in
`meal-plans.test.ts`.
- "should run two ops of the same tick in order" (people then variant; the second commit starts
  only after the first resolves, and `display()` shows both meanwhile). Red if: `chain.then` is
  replaced by a direct call (both commits start at once).
- "should roll back only the failed op" (A rejects, B queued after survives in `display()` and in
  `confirmed()` after it settles). Red if: `remove(entry)` is dropped from `catch`, or the catch
  restores a snapshot taken before A.
- "should reject a guard on the shown plan without queueing or writing". Red if: the pre-check
  `op(base) === null` is removed.
- "should reject a run with no plan installed" (rejects `PlannerError` `guard`, `commit` not
  called). Red if: the no-base branch returns `Promise.resolve()`.
- "should signal a remote change only when the structure differs" (the deferred resolves with the
  expected plan, then with one carrying an extra meal). Red if: the comparison uses `updatedAt`;
  `onRemoteChange` is called unconditionally.
- "should not touch the display for a plan no longer on screen". Red if: the
  `confirmedPlan?.id === entry.planId` check is removed.
- "should call onSettled after success and after failure". Red if: `onSettled` moves into `try`.
- "whenIdle should wait for an op queued while waiting". Red if: `whenIdle` returns `chain`
  directly.
- "adoptServerPlan should adopt only when idle and on the same plan". Red if: the
  `pending.length > 0` check is removed.

### Jest, Firestore boundary — `src/lib/firebase/meal-plans.test.ts` (08's file, EXTENDED; 08's tests 16-19 stay)
08's `jest.mock('firebase/firestore', …)` already fakes `runTransaction`, `doc` and
`serverTimestamp`; the fake `tx.get` here returns a snapshot of an in-memory document and
`tx.update` merges into it.
- "should apply the op to the fresh document, not to the caller's copy" (document has a meal the
  caller never saw; clearing another meal keeps it). Red if: the op is applied to the plan
  returned by the previous call (cached in the module) instead of `snap.data()`.
- "should let the last write win on the same meal only". Red if: the op result is ignored for
  the targeted slot.
- "should write only the structural keys" (op returns `slots` plus a smuggled
  `shoppingCheckedIds`; `update` receives `['slots','updatedAt']`). Red if: `pickPlanPatch` is
  bypassed.
- "should throw slot-changed and write nothing when the op returns null" (`planId` set). Red if:
  the null check is removed (the op result `null` would reach `tx.update`).
- "should throw gone for a missing or foreign document" (message `PLAN_GONE_MESSAGE`, `planId`
  set). Red if: the `userId` comparison is removed.
- "should not write an empty patch". Red if: the `Object.keys(update).length === 0` early return
  is removed.

### renderHook — `src/lib/hooks/useMealPlanner.test.tsx` (08's file, EXTENDED)
08's mocks of `@/lib/firebase/meal-plans` gain `mutateMealPlan` and `getMealPlan`;
`react-hot-toast` is mocked with a spy. 08's test 29 (page file) now asserts `mutateMealPlan` not
called.
- "should make a newly created plan editable" (`createMealPlan` resolves 'p9'; `createManualPlan`,
  then `updateSlot` → `mutateMealPlan` called with 'p9'). Red if: `runWeekCreation` keeps
  `applyPlan(plan)` instead of `queue.install(plan)` (`updateSlot` rejects `guard`, no call).
- "should reload the week once when the plan was deleted elsewhere" (`mutateMealPlan` rejects
  `PlannerError('gone')` for two `clearSlot` calls on two different meals in one `act`; `getMealPlanByWeek` resolves null
  on the reload → both reject kind `gone`, `toast.error` called once with `PLAN_GONE_MESSAGE`,
  `step === 'setup'`). Red if: the `goneHandledRef` check is removed (toast twice); `runPlanOp`
  does not call `loadPlanForWeek` (step stays `calendar`).
- "should show changes made elsewhere on refresh without writing" (`getMealPlan` resolves the plan
  plus a meal → `refreshPlan` resolves `'updated'`, `currentPlan` has the meal, toast called,
  `mutateMealPlan` not called; same plan again → `'unchanged'`, no toast). Red if: `refreshPlan`
  ignores `adoptServerPlan`'s result and toasts on every read.
- "should refuse to copy onto a taken week with a PlannerError" (`getMealPlanByWeek` resolves
  `{ id: 'p2' }` → rejects `PlannerError` kind `week-taken`, message «Esiste già un piano per
  quella settimana», `planId` 'p2'; `createMealPlan` not called). Red if: the guard drops
  `existing.id` (`planId` not 'p2').
- "should copy the confirmed plan once the queue drains" (one op in flight, deferred; the display
  already shows its meal; `copyPlanToWeek('2026-12-14')` → `buildPlanCopy` / `createMealPlan` is
  called only after the op settles, with the plan `mutateMealPlan` confirmed, not the optimistic
  display). Red if: `copyPlanToWeek` reads `currentPlan` / `latestPlanRef.current`, or does not
  `await queue.whenIdle()`.
- "should report a recipe saved on a plan gone meanwhile as saved" (`createRecipe` resolves 'r1',
  `mutateMealPlan` rejects `PlannerError('gone')` → rejects kind `slot-changed` with «Ricetta
  salvata nel ricettario; il piano di quella settimana non c'è più»; `createRecipe` called once).
  Red if: the 'gone' branch is removed (the error surfaces as `gone`).

### Component — `src/app/(dashboard)/pianificatore/page.test.tsx` (08's file, EXTENDED)
- "should refresh the saved plans after a plan deleted elsewhere" (plan loaded on the current week,
  `getUserMealPlans` first resolves it, `mutateMealPlan` rejects `PlannerError('gone')`,
  `getMealPlanByWeek` then resolves null and `getUserMealPlans` resolves `[]`; click «Svuota slot» in
  the editor → «Nessun piano per questa settimana» visible, «Questa settimana ha già un piano» absent,
  `getUserMealPlans` called a second time). Red if: `reportPlanWriteError` does not re-read the
  chips (the week-taken banner shows).

### E2E — `e2e/plan-writes.spec.ts` (new; one throwaway user `pianificatore-scritture`; seeds via
`seedRecipe` and 08's `seedWeekPlan` on `mondayOfWeekFromNow(0)`; counts via `weekPlans`;
assertions on `db`)
1. "should keep both edits when two devices change different meals": seed plan with Monday lunch
   ('Sformato fenicottero') and `shoppingCheckedIds: ['farina']`; two browser contexts, both signed
   in and on /pianificatore. A: "Aggiungi ricetta" → pick 'Vellutata ornitorinco' → poll
   `slots.length === 2`. B (still on the old copy; no `bringToFront`): open Monday lunch →
   "Svuota slot" → poll until Monday lunch is gone. Assert: the slot added by A is still there,
   `slots.length === 1`, `shoppingCheckedIds` still `['farina']`. Red if: the hook writes through a
   whole-array `updateDoc` from `latestPlanRef` (today's code: `slots.length === 0`).
2. "should reload the week when the plan was deleted elsewhere": seed, open the calendar, delete
   the document through `db`, then "Svuota slot" on Monday lunch. Assert: `weekPlans` for the week
   stays empty for 2 s (`expect.poll`), the heading «Nessun piano per questa settimana» is visible,
   the banner «Questa settimana ha già un piano» is not, the toast «Questo piano non esiste più:
   forse è stato eliminato da un altro dispositivo» is visible once, and no visible text contains
   `projects/` or `permissions`. Red if: `permission-denied` is mapped to `'write'` (page stays on
   the calendar); `runPlanOp` does not call `loadPlanForWeek` on `'gone'`; the page does not
   re-read the saved plans (the week-taken banner shows instead of the empty state).
3. "should put the cell back when the write fails offline": seed (Monday lunch for 2 people), open,
   `context.setOffline(true)`, people stepper +1 on Monday lunch and close the editor. Assert
   (timeout 30 s): toast «Non sono riuscito a salvare: controlla la connessione e riprova»; reopen
   the editor on Monday lunch: the input «Numero di persone» has the value 2 again; back online
   (`setOffline(false)`), `servingsPlanned` in Firestore is still 2. Red if: the queue's `catch`
   does not recompute the display (the input shows 3).
4. "should save a legacy AI recipe and point the meal at it": seed a plan with Wednesday dinner as
   a `newRecipe` slot ('Zuppa di ornitorinco', no `servings`) and Monday lunch as a legacy slot
   without `servingsPlanned`. Click «Salva nel ricettario» twice (open, then save). Assert: one
   `recipes` doc titled 'Zuppa di ornitorinco' with `servings === 4`; the slot has
   `existingRecipeId` = that id and `newRecipe === null`; Monday lunch deep-equals the seed. Red if:
   `?? 0` comes back; the conversion is not written (slot still `newRecipe`). The stale-copy race
   itself is closed by the Jest queue and `mutateMealPlan` tests.
5. "should show changes made elsewhere on return to the foreground": seed, open, then through `db`
   add Friday dinner 'Torta capibara' to the plan and record `updatedAt`; dispatch
   `visibilitychange` with `visibilityState` forced to `'visible'` (`page.evaluate`). Assert: the
   text 'Torta capibara' becomes visible (`locator('visible=true')`), the info toast is visible,
   `updatedAt` in Firestore is unchanged. Red if: the page effect is removed or `refreshPlan`
   writes.

---

## 7. Guided verification

Fixtures (throwaway script in `e2e/scratch/`, decoy words): user `doppio-ornitorinco`; recipes
'Sformato fenicottero' (servings 2), 'Vellutata ornitorinco', 'Torta capibara', 'Polpette
lemure'; a current-week plan with Monday lunch (4 people), Tuesday dinner LEGACY (no
`servingsPlanned`, `400 g` / `1/2 tazza` ingredients), Wednesday dinner as an AI `newRecipe` slot
'Zuppa di ornitorinco' without servings, `shoppingCheckedIds: ['farina']`. Emulators + `next dev`
per WORKFLOW § 3. Every outcome below is asserted by the script on the emulated Firestore.

- **A — Invariance.** Expected: the tracked suite's `plan-shopping.spec.ts` is green; changing
  people on Monday lunch leaves Tuesday dinner deep-equal to the seed (no `servingsPlanned` key)
  and the shopping list still shows `400 g` and `1/2 tazza` unscaled; `shoppingCheckedIds` is
  still `['farina']` after five structural edits.
- **B — Context.** Expected: two browser contexts on the same plan both load it (same `slots`
  read back); no write happens on load or on opening the editor (`updatedAt` unchanged).
- **C — New behavior.** Expected, one by one: (1) different meals from two contexts → both in
  Firestore; (2) same meal, people 3 from A then 5 from B → 5 in Firestore, other meals intact;
  (3) stepper +1 and a variant in the same editor session → both persisted; (4) offline edit →
  the editor reopened shows the seeded people + error toast, Firestore unchanged; the script
  records the delay to the toast (the SDK's retry budget is about 8 s, so the expected value is
  under 15 s; the number goes into the guided-testing record and confirms E2E 3's 30 s timeout);
  (5) plan deleted through Admin → two quick edits → one toast `PLAN_GONE_MESSAGE`, empty state,
  no stale chip, 0 documents; the script logs the `FirebaseError.code` the transaction received
  (`permission-denied` per the rule shape, recorded); (6) AI save: recipe with `servings: 4`, slot
  converted; with the slot cleared through Admin after load, «Ricetta salvata, ma il pasto era
  cambiato», recipe present, slot not rewritten; with the plan deleted through Admin after load,
  «Ricetta salvata nel ricettario; il piano di quella settimana non c'è più», recipe present; (7)
  copy after an offline failure → the target week holds the server state, not the failed edit;
  copy onto a taken week → «Esiste già un piano per quella settimana»; (8) foreground refresh
  shows a meal added through Admin with the info toast, no write; with the copy dialog open, a
  return to the foreground shows neither the toast nor the meal added through Admin; after the
  dialog is closed, the next return shows both.
- **D — Below the UI.** Expected: a client-SDK `runTransaction` replaying an op on a document
  changed meanwhile keeps both changes (script, no page); `tx.update` keys are only `slots`,
  `activeDays`, `activeMealTypes`, `updatedAt` (read back: shopping fields byte-equal).
- **E — Negative (owner/intruder pair, same document).** Expected: `mutateMealPlan` as the owner on
  the seeded plan succeeds; the same call as a second throwaway user rejects with `PlannerError`
  `'gone'` (underlying `permission-denied`) and the document is unchanged. No rule changes, so
  this pairs the mapping, not a new guard.
- **F — Tour** (at the owner's go, before the commit; `MSYS_NO_PATHCONV=1 node
  scripts/collaudo-finestre.mjs --email=<fixture> --password=<fixture> --url=/pianificatore
  --url=/pianificatore --title="Telefono" --title="PC" --base=http://localhost:3000`, opened by
  the assistant; the script drives the actions, the owner only looks; at most five items):
  1. «PC» clears a meal, then «Telefono» is brought back to the foreground: the meal disappears
     and the toast «Ho aggiornato il piano con modifiche fatte su un altro dispositivo» appears.
     Bug: no toast, or a toast after our own edit.
  2. The plan is deleted through Admin, then a meal is cleared in «PC»: one toast «Questo piano non
     esiste più: forse è stato eliminato da un altro dispositivo», setup screen with «Nessun piano
     per questa settimana». Bug: English text, two toasts, the calendar stays, or the banner
     «Questa settimana ha già un piano».
  3. Offline at 390 px (`--width=390`), people +1: the number goes back and the error toast says to
     check the connection. Bug: the number stays, or the toast is raw.
  4. AI save on a changed meal: «Ricetta salvata, ma il pasto era cambiato» as an info toast, not
     an error. Bug: red error styling or «Salvata» on the card.
  5. Dark mode, the same three toasts: readable on the warm dark palette.
  Not covered by the tour: two real phones, and `visibilitychange` on the installed app (Android
  and iOS) — owner rollout step.
- **G — Restore.** Expected: windows closed with `--chiudi`, `node ~/.claude/processi-collaudo.mjs`
  at zero, scratch script deleted, emulators stopped, outcome recorded (CLAUDE.md «Guided tests
  closed»: one line in, the oldest out; guided-testing.md full record).

---

## 8. Rollout

- Firestore rules and indexes: **nothing to deploy**. The transaction reads with the existing
  owner read rule and updates with the existing owner update rule; a later rule making `userId`
  immutable (13) stays compatible (the structural write never touches `userId`).
- Environment variables: none.
- Order: deploy the code; no data step.
- Owner-only steps, one per line, with the expected outcome:
  1. After the deploy, reload the app on every device that had the planner open → old tabs stop
     doing whole-array writes (an old bundle keeps the old behavior until reloaded).
  2. On the phone (installed app) open the planner; on the PC change a meal; go back to the app on
     the phone → the PC's change is shown with the info toast.
  3. On the phone, put the device in airplane mode and change the people on a meal → the number
     goes back and the toast asks to check the connection.
- Closing measure: the five E2E tests in `e2e/plan-writes.spec.ts` and 08's `plan-week.spec.ts`
  green in the whole suite run; the extended Jest files green; owner step 2 confirmed.

---

## 9. Documentation

Deltas are net per document for this spec alone (measured with a throwaway script on the exact
old and new strings); the session measures each file before and after.

| Document | Change | Net chars |
|---|---|---|
| `AGENTS.md` | (1) Quick Reference row :120 «Two plan mutations in the same tick», fix cell rewritten: «Slot mutations read `latestPlanRef.current`, updated synchronously inside `applyPlan()` — never `setCurrentPlan` directly (2026-09-17, …)» → «Every mutation is a pure `PlanOp` queued by `runPlanOp()` (`plan-op-queue.ts`): one transaction at a time, each applied by `mutateMealPlan()` to the document the previous one wrote; guards and ↺ picks read `latestPlanRef.current` (the display) — never `setCurrentPlan` directly (2026-09-17, CHECKLIST comment on `useMealPlanner`)» (+156). (2) Quick Reference row :104 «Orphan slots after removing a meal type», fix cell: «in a single `updateMealPlan`» → «in a single `PlanOp` (`withoutMealType` / `withoutDay`)» (+27). (3) § 9 paragraph :382 «Decisions behind the family model», its sentence «Every slot mutation rewrites the whole `slots` array, so between two devices the last write wins on the whole plan — accepted.» rewritten to «Every mutation is a pure `PlanOp` applied by `mutateMealPlan()` in a transaction on the fresh document: edits to different meals from two devices merge, on the same meal the last wins; replacing a whole week is the other, also transactional, door (`replaceMealPlanContent()` via `runWeekCreation()`).» (+174). (4) § 9 paragraph :397 «Copy plan», starting from the text spec 08 leaves («… verbatim except unsaved AI recipes (`newRecipe`), left empty in the copy with a notice …»): one sentence appended, «It copies the confirmed server state once the write queue has drained, never a change still unsaved on screen.» (+111). (5) New Quick Reference row (new row: no existing row covers it): «| Random choice inside a plan op | `runTransaction` re-runs the update function on contention: a `PlanOp` that picks at random (↺, autofill shuffle) may write a different pick than the one shown | Compute randomness BEFORE the op and capture it by value; a `PlannerError` thrown inside the op aborts without retry (CHECKLIST comment on `useMealPlanner`) |» (+356). | +824 |
| `CLAUDE.md` | Outside the two blocks (+84): Family plan bullet :128, its sentence «Every plan mutation goes through `applyPlan()` and calls `invalidateShoppingList()`; slot mutations read `latestPlanRef`, not the `currentPlan` closure (CHECKLIST comment on `useMealPlanner`)» → «Every plan mutation is a pure `PlanOp` run by `runPlanOp()` → `mutateMealPlan()` (one transaction on the fresh document: per-meal merge across devices, a failed op rolls back alone) and calls `invalidateShoppingList()` (CHECKLIST comment on `useMealPlanner`)» (+67); bullet :131 «(the whole `slots` array is rewritten on every mutation)» → «(each op writes the whole `slots` array, rebuilt from the fresh document)» (+17). «Recent Changes»: this spec's entry REPLACES the previous one (it is the block's only entry). «Guided tests closed»: one line added, the oldest line of the block removed (the block keeps 8 lines; the full record stays in `doc/guide/guided-testing.md`). | +84 outside the two blocks |
| `doc/guide/guided-testing.md` | Closed-test record (fixtures, phases, offline delay measured, `FirebaseError.code` observed in C5, findings) + any harness trap found. | ≈ +1,200 |
| `Draft Release Temp.md` | Bug Fixes: new entry «Fixed changes to the meal plan made on one device disappearing when another device that had the plan open edited it; changes to different meals are now merged, and the planner shows edits made elsewhere when you come back to it» (+230). Line :83 rewritten: «… to the cookbook by normalizing optional recipe fields before persistence» → «Fixed saving AI-generated planner recipes to the cookbook: optional fields are normalized and a recipe without a serving count gets 4» (+19). New entry «Fixed the meal planner showing a change as saved when saving failed, and technical English error messages» (+108). | +357 |
| `WORKFLOW.md` § 3 | The `Browser tests:` line rewritten with the measured whole-run time and test count. | ±0 |
| Code comments | `useMealPlanner.ts` header (two doors, CHECKLIST with 08's item 4 kept) and `latestPlanRef` comment; `meal-plan-slots.ts` header :15-17; `meal-plans.ts` `getMealPlan` comment :55-60 (08's wording + the mapping); `planner-errors.ts` header unchanged from 08. | — |
| README, SETUP, DESIGN | No change (no visible component, no setup step). | 0 |

---

## 10. Out of scope

- Week uniqueness (`getMealPlansByWeek`, `pickCanonicalWeekPlan`), generate/manual guards and the
  whole-week replacement (`runWeekCreation`, `replaceMealPlanContent`), `recipesReady` gating, init
  error state, chips by id, page Sets per plan → **08** (done before).
- Write timeout, pending-writes indicator, double-tap lock on creations → **28**
  offline-guarded-writes (wraps `mutateMealPlan` with its write tracking).
- `getMealPlan` as a server-certified read and the page's offline state → **27**
  offline-certified-reads.
- Shopping state on the plan document (per-item writes) → **06** (done before; its fields are
  outside `PlanPatch` by construction).
- "Cucinato" marks on slots (`cookedSlotKeys`, arrayUnion) → **22** cooking-target-cooked-marks.
- A slot pointing to a deleted recipe ("Ricetta eliminata" action) → **12**
  deleted-recipe-references; its action goes through `runPlanOp`.
- ↺ and shuffle logic (`pickReshuffledRecipe`, autofill pool) → **26** planner-shuffle-week-handoff.
- The `servings || 0` class in `recipe-form.tsx:478`, `:786` and the truthy gate at
  `recipe-detail.tsx:122` → **15** recipe-form-state.
- `images: []` still written by `buildPlannerRecipeData` (D14) → **13**
  firestore-rules-first-access (Storage layer removed); `techniqueIds: []` stays (decided).
- Category creation not atomic / case variants (G1-ai-save-path-14) and the shared
  ParsedRecipe → Recipe builder (G1-ai-save-path-23) → the AI save-path spec that owns them
  (**04** ai-assistant-page-state).
- A deterministic plan id per week, and `applyPlanOpForWeek(uid, week, op)` for writers outside the
  planner → **next planning session** (AI assistant on the recipe, Batch Cooking).
- Comment and doc drift the code contradicts beyond what this spec rewrites → **34**
  docs-tests-alignment.

---

## 11. Contracts and files

Created:
- `PlanPatch` / `PlanOp` — `type PlanPatch = Partial<Pick<MealPlan,'slots'|'activeDays'|'activeMealTypes'>>; type PlanOp = (plan: MealPlan) => PlanPatch | null` — `src/lib/utils/meal-plan-slots.ts`. Semantics made explicit: `{}` = nothing to change, no write.
- `applyPendingOps(plan: MealPlan, ops: PlanOp[]): MealPlan` — `meal-plan-slots.ts`.
- `mutateMealPlan(planId: string, userId: string, op: PlanOp): Promise<MealPlan>` —
  `src/lib/firebase/meal-plans.ts`. It throws
  `PlannerError` `'gone' | 'slot-changed' | 'write'` (every error is normalized by
  `toPlannerError`).
- `runPlanOp(op: PlanOp): Promise<void>` — `src/lib/hooks/useMealPlanner.ts` (internal to the
  hook, not returned). Backed by the new `createPlanOpQueue`.
- `PlannerError` (created by 08) — `class PlannerError extends Error { readonly kind: PlannerErrorKind; readonly planId: string | null; constructor(kind: PlannerErrorKind, message: string = PLANNER_ERROR_MESSAGES[kind], planId: string | null = null) }` — `src/lib/utils/planner-errors.ts`. **Explicit change to 08's contract**: the constructor's `message` gets a default; every 08 call form (`(kind, message)`, `(kind, message, planId)`) keeps working, and `planId`, `WEEK_TAKEN_MESSAGE`, `PLAN_GONE_MESSAGE`, `CREATE_PLAN_FAILED_MESSAGE`, `isPlanGoneError`, `plannerErrorMessage` stay as 08 wrote them.
- New, local to this area (full signatures in § 4.2-4.3): `PLANNER_ERROR_MESSAGES: Record<PlannerErrorKind, string>` (its `gone` / `'week-taken'` entries are 08's constants), `toPlannerError(err: unknown, planId: string | null = null): PlannerError` (`planner-errors.ts`);
  `pickPlanPatch`, `applyPlanPatch`, `slotsOp`, `withoutDay`, `withDay`, `withMealType`,
  `withoutMealType`, `withSavedNewRecipe`, `samePlanStructure`, `buildPlannerRecipeData`
  (`meal-plan-slots.ts`); `createPlanOpQueue(deps: PlanOpQueueDeps): PlanOpQueue`
  (`plan-op-queue.ts`); `type PlanRefreshOutcome = 'skipped' | 'unchanged' | 'updated' | 'gone'` and
  `refreshPlan: () => Promise<PlanRefreshOutcome>` on `UseMealPlannerReturn` (`useMealPlanner.ts`);
  `reportPlanWriteError(err: unknown, fallback: string): void` (page-local function in
  `pianificatore/page.tsx`).

Removed: `updateMealPlanSlots`, `updateMealPlan` (`meal-plans.ts`).

Used:
- From 08: `getMealPlanByWeek` (backed by `pickCanonicalWeekPlan`) inside `loadPlanForWeek` and the
  copy guard; `runWeekCreation` (its `applyPlan` becomes `queue.install`); `replaceMealPlanContent`
  (untouched); `loadPlanById` (through `loadPlan`); `PlannerError` with `planId`,
  `WEEK_TAKEN_MESSAGE`, `PLAN_GONE_MESSAGE`, `isPlanGoneError`, `plannerErrorMessage` (used as is,
  plus the default message above); `recipesReady` on the page (untouched here); E2E helpers
  `mondayOfWeekFromNow`, `seedWeekPlan`, `weekPlans` (`e2e/support/backend.ts`, used as is).
- Existing (`useMealPlanner.ts:153`): `invalidateShoppingList(): void` — stays the planner's entry to
  the derived-list invalidation and runs on every settled op (the queue's `onSettled`).
- Existing (`meal-plans.ts:61`): `getMealPlan(planId: string, userId: string): Promise<MealPlan | null>`
  — called by no one today; 08's `loadPlanById` and this spec's `refreshPlan` make it live, so it is
  not dead code for any later elision.

Files touched:
- `src/lib/utils/meal-plan-slots.ts`, `src/lib/utils/meal-plan-slots.test.ts`
- `src/lib/utils/planner-errors.ts` (08's, extended), `src/lib/utils/planner-errors.test.ts` (08's, extended)
- `src/lib/utils/plan-op-queue.ts` (new), `src/lib/utils/plan-op-queue.test.ts` (new)
- `src/lib/firebase/meal-plans.ts`, `src/lib/firebase/meal-plans.test.ts` (08's, extended)
- `src/lib/hooks/useMealPlanner.ts`, `src/lib/hooks/useMealPlanner.test.tsx` (08's, extended)
- `src/app/(dashboard)/pianificatore/page.tsx`, `src/app/(dashboard)/pianificatore/page.test.tsx` (08's, extended)
- `e2e/plan-writes.spec.ts` (new); `e2e/support/backend.ts` not touched
- `AGENTS.md`, `CLAUDE.md`, `doc/guide/guided-testing.md`, `Draft Release Temp.md`, `WORKFLOW.md` (§ 3 line)

---

## 12. Size and model

**M** — one area (planner writes), five defects, no migration, no rules; it extends four of 08's
  files rather than creating parallel ones. **Opus 5.5 · medium**: it
creates shared contracts (`PlanOp`, `mutateMealPlan`, `runPlanOp`, `PlannerError`,
`applyPendingOps`) that 12, 22, 26, 28 and the next planning session build on, and it changes the
concurrency model of persisted data. Medium is enough: the design, the pure code and the queue are
already written and run.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **M**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/09-plan-transactional-writes.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/09-plan-transactional-writes.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 09 nella tabella dell'indice passano a «implemented <data>»
```
