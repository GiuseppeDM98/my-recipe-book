# 30 — Family profile fixes

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 13, 14, 22, 27, 28 · **Size**: M · **Model**: Opus 5.5 · medium

Line numbers: commit de6e64a, 2026-12-10. Series labels (spec numbers,
D-numbers, defect ids) appear only in this spec, never in code, comments or test names.

Starting point: specs 01-29 are in. What this spec relies on from them:
- **27 offline-certified-reads**: `getUserProfile` reads through `readDoc` (`src/lib/firebase/server-read.ts`);
  `queryView` (`src/lib/utils/query-view.ts`) and `QueryStateBanner` (`src/components/ui/query-state-banner.tsx`) exist;
  query `networkMode: 'online'`, mutation `networkMode: 'always'`. 27 does not touch `useFamilyProfile`:
  its § 10 hands the family profile page's offline and error states to this spec.
- **28 offline-guarded-writes**: `trackWrite` (`src/lib/firebase/pending-writes.ts`) and the `NetworkIndicator`.
- **14 ai-route-access**: `FAMILY_MEMBERS_MAX = 30`, `FAMILY_LABEL_MAX_CHARS = 100`, `FAMILY_NOTES_MAX_CHARS = 10_000`
  in `src/lib/api/ai-input-schemas.ts`; it hands this spec "client-side limits in the family profile form
  (notes, labels) matching the schema bounds". `createTestUser(label, options?)` in `e2e/support/backend.ts`.
- **13 firestore-rules-first-access**: the `users/{userId}` rule stays owner-only, no field validation.
  First access goes through `seedFirstAccess` (`src/lib/firebase/user-profile.ts`, one transaction), which
  writes `familyProfile: null` through `buildFirstAccessDocuments` (`src/lib/utils/first-access.ts`);
  `ensureUserProfileDocument` no longer exists, and `user-profile.ts` imports `collection, doc, getDoc,
  runTransaction, serverTimestamp, updateDoc` (no `setDoc`).
- **15 recipe-form-state**: `parseGrams` lives in `src/lib/utils/recipe-form-state.ts` (module function).

## 1. The problem today

| id | Where (de6e64a) | What the code does today | Severity |
|---|---|---|---|
| G1-family-auth-shell-4 | `src/components/family/family-profile-card.tsx` `handleSave` :74-93 (`age: Number(member.age)` at :82); `src/lib/utils/family-context.ts` `normalizeFamilyProfile` :12-39 (`age: Number(member.age)` :22, filter :27) | `Number('') === 0`, and 0 passes `age >= 0 && age <= 120`. A row with only «Nonna» is saved as `{ label: 'Nonna', age: 0 }` and «Profilo famiglia salvato» shows (:89). `buildFamilyContextPrompt` (:65-68) sends «- Nonna: 0 anni». A row left fully blank becomes «Componente N», 0 years: `hasValidProfile` turns true (`useFamilyProfile.ts:77`) and `resolveDefaultServingsPlanned` (`planner-members.ts:41-48`) counts one extra person. `Number(null)` is 0 too. `family-context.test.ts` has no blank-age case. | media |
| G1-family-auth-shell-5 | `family-profile-card.tsx` `handleSave` :74-93; inputs :119-127; no `<form>` (:96-165), button `type="button"` :162 | `min={0} max={120}` (:121-122) block nothing. Age 130 on member 3 of 3: the filter at `family-context.ts:27` drops it, `useFamilyProfile.ts:48-53` saves 2 members, «Profilo famiglia salvato» shows, the effect :54-58 rebuilds the draft without the row. The member's id is gone; its plan variants turn «Componente rimosso». | media |
| G1-family-auth-shell-6 | `src/lib/hooks/useFamilyProfile.ts` :30-42; card effect :54-58, loading line :160, save button :162 | The hook reads only `data`/`isLoading`; `data = null` means both "no profile" and "read failed" (`retry: false`, `src/components/providers.tsx:28`). The card then shows one blank row (`buildDraft(null)`, :26-30) with «Salva» enabled (disabled only by `isSaving`). Typing «Io, 40» and saving runs `updateDoc({ familyProfile })` (`user-profile.ts:25-28`), replacing the real profile. Also, the effect :54-58 rebuilds the draft on every new `familyProfile` object (first arrival, refetch on window focus once stale after 5 min), discarding what was typed. | media |
| G1-family-auth-shell-7 | `family-profile-card.tsx` `addMember` :66-68, `removeMember` :70-72 | Remove «Sofia», save, re-add the same person: `crypto.randomUUID()` (:67) gives a new id; that member's variants stay «Componente rimosso» (`planner-members.ts:57`, :102-107). No warning, no relink. Recovery exists: opening the slot drops orphan ids from the draft (`MealSlotEditorSheet.tsx:224-225`) and the new member can be ticked. | bassa |
| G1-family-auth-shell-8 | `family-context.ts` `resolveFamilyMemberLabel` :48-50 | `label ?? \`Componente ${index + 1}\`` on the normalized position, never saved. Profile [unnamed 40, unnamed 8] with a variant on the child; remove the adult: the child turns from «Componente 2» into «Componente 1» in the planner (past weeks too) and in the AI prompt. Pinned by `planner-members.test.ts:25-36`. Data stays right: variants point at ids. | bassa |
| G1-family-auth-shell-9 | `family-profile-card.tsx` :128-135 (`disabled={members.length <= 1}` :132) | Once saved, the profile never returns to `null`: the last row cannot be removed, there is no delete action, zero members throws (`useFamilyProfile.ts:49-51`, `user-profile.ts:20-22`). The only `familyProfile: null` writer is first access: today `ensureUserProfileDocument` (`user-profile.ts:31-42`, `familyProfile: null` at :38), after 13 the first-access document (`buildFirstAccessDocuments`). `resolveDefaultServingsPlanned` keeps the member count instead of 2; `hasValidProfile` stays true. | bassa |
| Raw error text on the card (no audit id) | `family-profile-card.tsx` `handleSave` catch :90-92 | `setError(err instanceof Error ? err.message : …)` (:91) shows the raw Firebase or SDK text on the card. Spec 32 (app shell), which removes raw error texts elsewhere, leaves this card to this spec: `handleSave` is rewritten here anyway. | bassa |
| G1-family-auth-shell-10 | `src/app/(dashboard)/profilo-famiglia/page.tsx` :21-23; card :103-105 | «…usate dai flussi AI quando abiliti il contesto famiglia» and «I flussi AI useranno questo contesto solo quando attivi il toggle dedicato». The planner reads the profile with no toggle: variant members and labels, per-person kcal (`pianificatore/page.tsx:83-84`), default people for new plans (`useMealPlanner.ts:114-121`). Slots already planned keep their people (`MealPlan.defaultServingsPlanned` wins, :121). | bassa |

Line corrections against the audit: the blank age is read at card :82 (the audit said 78-85); the
planner-members pin is `planner-members.test.ts:25-36` (the audit said 25-35).

---

## 2. Goal and acceptance criteria

Goal: the profile form writes exactly what the user sees, never writes over a profile it did not read, keeps
unnamed members' names stable, and can delete the profile. No saved data is migrated.

- **AC1** — A row with a name and an empty age cannot be saved. The row shows «Indica l'età (0 se ha meno di
  un anno).»; nothing is written. Proof: Jest `family-profile-draft.test.ts` «should refuse a named member
  without an age»; card test «should not save a member without an age»; E2E «should refuse a member without an
  age and write nothing» (Firestore `familyProfile.members` unchanged).
- **AC2** — A row left fully blank is ignored on save. A form whose only rows are blank is refused with
  «Aggiungi almeno un componente con l'età.». Proof: Jest «should ignore blank rows and refuse a form with
  only blank rows».
- **AC3** — An age that is not a number from 0 to 120 is an error on its row. Nothing is written, and no row
  disappears. Proof: Jest «should flag an out-of-range age on its row»; E2E «should keep every member when an
  age is out of range» (3 members, same ids, in Firestore).
- **AC4** — `normalizeFamilyProfile` reads ages only through `parseFamilyAge`. `''`, `'  '`, `null`, booleans
  and arrays are no age, never 0. Valid and out-of-range profiles normalize as before. Proof: Jest
  `family-context.test.ts` «should not read a blank or null age as zero»; `planner-members.test.ts` and
  `meal-plan-calories.test.ts` unchanged and green.
- **AC5** — `saveFamilyProfile` refuses a profile that normalization would shrink, and `updateDoc` is not
  called. Proof: Jest `user-profile.test.ts` «should refuse a profile that would lose a member».
- **AC6** — Until the profile has been read from the server once, the page shows the loader (loading) or
  `QueryStateBanner` with «Riprova» (offline/error). No form and no «Salva profilo famiglia» are shown. A
  background refetch that fails after a successful read keeps the form. Proof: page test «should show no form
  until the profile is read»; hook test «should stay ready when a refetch fails after a read»; guided phase B.
- **AC7** — Unsaved edits survive a new copy of the profile arriving in the cache. An untouched form follows
  the new copy. A confirmed delete discards unsaved edits. Proof: Jest «should keep unsaved edits when the
  saved profile changes»; card tests «should keep typed values when the profile is refetched», «should follow
  the new profile when the form is untouched», «should discard unsaved edits when the profile is deleted».
- **AC8** — A member saved without a name gets a frozen «Componente N» label. Removing an earlier member leaves
  the later member's saved name as it was. Proof: Jest «should keep the current name of an unnamed member when
  an earlier one is removed»; E2E «should keep the name of an unnamed member when an earlier one is removed»
  (Firestore labels `Componente 2`, `Componente 3`).
- **AC9** — «Elimina profilo famiglia» appears only when a profile is saved. After `ConfirmDialog` it writes
  `familyProfile: null` and the cache becomes `null`. The meal plan is not touched. Proof: E2E «should delete
  the profile after confirmation» (`familyProfile === null`, plan `updatedAt` unchanged); hook test «should
  empty the cache after clearing».
- **AC10** — Removing a member reads and writes no meal plan. Proof: the AC8 E2E asserts the plan's
  `updatedAt` and `slots` are unchanged.
- **AC11** — The page and the card say that the planner always uses the profile and the AI only with the
  toggle. Proof: card test «should say the planner always uses the members»; phase F item 1.
- **AC12** — The form's bounds equal the AI schema's: 30 members, 100-character names, 10,000-character notes.
  Proof: Jest «should mirror the AI input bounds».
- **AC13** — «Salva profilo famiglia» is disabled while the form matches the saved profile. «Annulla modifiche»
  appears when it does not, and restores the saved profile. Proof: card test «should restore the saved profile
  on Annulla modifiche».
- **AC14** — A failed save or delete shows a fixed Italian message, never the error's own text: «Salvataggio
  del profilo famiglia non riuscito. Riprova.» / «Eliminazione del profilo famiglia non riuscita. Riprova.».
  Proof: card test «should show a fixed message when saving or deleting fails».

---

## 3. Decisions

Owner decisions that apply:
- **D7 (2026-12-10)** — «si correggono TUTTI i 27 pacchetti», the family-profile package included.
- **D8 (2026-12-10)** — order «Prima l'assistente AI», then lost data, security, the rest: this package comes late.
- **D61 (2026-12-10)** — real Anthropic calls for guided tests go to specs 01, 02 and 03 only: this spec makes
  none (no AI route changes).
- **D68 (2026-12-10)** — signing out with unsaved work in the Assistente AI asks for confirmation (04's
  dialog). It does not name the profile form, so unsaved profile edits get no exit confirmation here (§ 10);
  «Annulla modifiche» and the reseed rule (AC7, AC13) are this form's whole protection. D62-D67 do not touch
  this area.

Adopted in the series index § 4 (reversible):
- **«membro rimosso dal profilo: nessun avviso sui piani (vale «mai pulizia automatica»)»** (2026-12-10). It
  closes G1-family-auth-shell-7: no plan read, no per-plan warning, no relink of a re-added member. What is
  left of the defect is the missing information. The new card text (AC11) states the consequence, and
  «Annulla modifiche» (AC13) undoes an unintended removal before it is saved.

Adopted here (reversible, with the reason):
- **Choice 1 — Freeze the fallback name at save**, rather than making the name required. The draft writes a saved
  unnamed member's current «Componente N» into the field; a new unnamed row gets «Componente N» (its position
  if free, else the smallest free number). Reason: no friction, and nothing changes on screen. A required name
  would block re-saving every old profile with unnamed members. `resolveFamilyMemberLabel` stays as the lazy
  read path for profiles saved earlier.
- **Choice 2 — Ages accept decimals**, with a dot or a comma, from 0 to 120 («2,5»). Reason: the type has always
  allowed them (`FamilyMember.age: number`). Integer-only would make a saved «2.5» block a re-save. The input
  becomes `type="text" inputMode="decimal"`, so the raw string reaches the validator: `type="number"` turns
  invalid text into `''`.
- **Choice 3 — Blank rows are ignored**, not errors. Reason: «Aggiungi componente» followed by nothing is a
  non-action. A name without an age is an error (AC1). Accepted effect of numbering every row: row 1 left
  blank and row 2 with an age only saves one member named «Componente 2», the name its placeholder showed.
- **Choice 9 — An age string is plain digits with an optional decimal part** (`/^\d+([.,]\d+)?$/` after trim)
  before `Number()`. Reason: `Number()` also reads «1e2» (100), «0x10» (16) and «-0»; the row gets the range
  message instead.
- **Choice 4 — Gate on "read once"**: the page shows the form only when 27's `queryView` answers `'ready'`.
  Once a read has succeeded the query always holds data (`null` or a profile: the queryFn never returns
  `undefined`, `useFamilyProfile.ts:40`), so `queryView` answers `'ready'` even when a later refetch fails
  (its row «error with data»). Reason: a failed refetch on window focus must not unmount a form with edits.
  Saving over a copy read earlier is last-write-wins, as today. Accepted consequence: device A has the form
  open and untouched, device B deletes or changes the profile; within the 5-minute staleTime A still shows
  the old copy with «Elimina» available, and a save from A writes A's form back (the profile returns).
- **Choice 5 — Delete = `familyProfile: null`** (field kept, as in the first-access document, `buildFirstAccessDocuments`), not
  `deleteField()`. Reason: one shape for "no profile" in every document.
- **Choice 6 — Profile writes are tracked in their door.** `saveFamilyProfile`, `clearFamilyProfile` and 13's
  `seedFirstAccess` wrap their SDK call in 28's `trackWrite` (labels `'profilo famiglia'` for the two
  profile writes, `'profilo'` for the first-access seed), and `user-profile.ts` joins the files 28's
  `write-doors.test.ts` scans. Reason: an offline save stays pending under mutation `networkMode: 'always'`,
  and tracking it lets 28's indicator and `beforeunload` see it; 28's rule puts the tracking at the SDK call,
  never at the call site, and a file is scanned whole. This takes over from 28 § 10 the tracking (not the
  guard) of family-profile writes, which 28 sent to the next planning session.
- **Choice 7 — The last row's «Rimuovi» stays disabled.** Removing everything is «Elimina profilo famiglia»: an
  explicit, confirmed action.
- **Choice 8 — Form bounds are local constants**, mirrored by a test, not imported from
  `src/lib/api/ai-input-schemas.ts`. Reason: that module builds zod schemas at load time, and importing it into
  a client component would pull zod into the bundle for three numbers.

Earlier decisions overturned: none. (D22, overturned by D46, concerns the recipe form, not this form.)

---

## 4. The solution

### 4.1 Schema and data

- No new field. `users/{uid}.familyProfile: FamilyProfile | null` stays. Delete writes `null`, never
  `undefined`.
- `FamilyMember.label` stays `string | null | undefined` on read. Every save through the form now writes a
  non-empty string. Lazy dual read: a profile saved earlier keeps its `null` labels and the positional
  fallback until its owner saves again. No batch migration.
- Ages already saved as 0 stay valid. 0 is a legitimate age, and a past blank cannot be told apart. The owner
  checks their own profile (§ 8).
- No rule or index change.

### 4.2 Pure modules (code written and run)

**Run in the planning session of 2026-12-10** (runner not in the repo). It transpiled the two modules below and the repo's own `src/lib/utils/planner-members.ts` (loaded once on the
old `family-context.ts`, once on the new one) with the repo's `typescript`. Result (re-run 2026-12-10 after
the digits-only string rule): **16 checks green**: `parseFamilyAge` table (including «1e2», «0x10», «-0»,
«2.», «.5» → null and « 2,5 » → 2.5); blank/null age (old 0, new dropped); old and new `normalizeFamilyProfile` deep-equal on
valid, out-of-range, age-0, empty and null profiles; the real planner-members pinned cases; freeze scenario
(old renumbers, new keeps «Componente 2»); label assignment; every validator message; bounds 30/100/10,000;
validator output survives `normalizeFamilyProfile` with the same count; dirty/reseed; round trip with an
identical AI prompt line. `tsc --strict` on both modules (stub `@/types`): clean.
`npx jest src/lib/utils/planner-members.test.ts` on de6e64a: 16/16 green (what it pins today).

**`src/lib/utils/family-context.ts`** (changed). New exports `FAMILY_AGE_MIN`, `FAMILY_AGE_MAX` and
`parseFamilyAge`; `normalizeFamilyProfile` uses `parseFamilyAge`; the `resolveFamilyMemberLabel` comment is
rewritten. `buildFamilyContextPrompt` and `validateFamilyContextUsage` are unchanged.

```ts
/** Bounds of FamilyMember.age, in years. 0 is a legitimate age (a baby under one). */
export const FAMILY_AGE_MIN = 0;
export const FAMILY_AGE_MAX = 120;

/**
 * Reads a family member's age, or null when there is none.
 *
 * WHY NOT Number(value): Number('') and Number(null) are both 0, so an age the
 * user never typed used to become a newborn — in the AI prompt and in the
 * planner's head count. Only a real number, or a string of plain digits with
 * an optional decimal part (dot or comma: «2,5»), counts as an age. Strings
 * Number() would also accept, like «1e2», «0x10» or «-0», are not ages.
 */
const AGE_TEXT = /^\d+([.,]\d+)?$/;

export function parseFamilyAge(value: unknown): number | null {
  let age: number;
  if (typeof value === 'number') {
    age = value;
  } else if (typeof value === 'string' && AGE_TEXT.test(value.trim())) {
    age = Number(value.trim().replace(',', '.'));
  } else {
    return null;
  }
  return Number.isFinite(age) && age >= FAMILY_AGE_MIN && age <= FAMILY_AGE_MAX ? age : null;
}

export function normalizeFamilyProfile(
  familyProfile: FamilyProfile | null | undefined
): ValidatedFamilyProfile | null {
  if (!familyProfile || !Array.isArray(familyProfile.members)) {
    return null;
  }

  const members = familyProfile.members
    .map((member) => ({
      id: String(member.id ?? '').trim(),
      age: parseFamilyAge(member.age),
      label: typeof member.label === 'string' && member.label.trim().length > 0
        ? member.label.trim()
        : null,
    }))
    .filter((member): member is { id: string; age: number; label: string | null } =>
      member.id.length > 0 && member.age !== null);

  if (members.length === 0) {
    return null;
  }

  return {
    members,
    notes: typeof familyProfile.notes === 'string' && familyProfile.notes.trim().length > 0
      ? familyProfile.notes.trim()
      : null,
  };
}

/**
 * Display label of a family member: the saved label, or "Componente N" (1-based
 * position in the NORMALIZED members array) when the label is blank.
 *
 * Since the profile form names every member at save time, a blank label only
 * survives on profiles saved before that — the positional fallback is their
 * lazy read path. Shared by the AI family context and the meal planner so the
 * same person is never called "Componente 2" in one place and "Componente 3"
 * in another.
 */
export function resolveFamilyMemberLabel(label: string | null, index: number): string {
  return label ?? `Componente ${index + 1}`;
}
```

**`src/lib/utils/family-profile-draft.ts`** (new):

```ts
import { FamilyProfile } from '@/types';
import {
  FAMILY_AGE_MAX,
  FAMILY_AGE_MIN,
  normalizeFamilyProfile,
  parseFamilyAge,
  resolveFamilyMemberLabel,
} from '@/lib/utils/family-context';

/**
 * Editable state of the family profile form, and the rules that turn it into
 * a FamilyProfile to save.
 *
 * WHY A PURE MODULE: the form used to send Number(age) straight to the save,
 * so a blank age became 0 and an out-of-range one was dropped by the
 * normalizer without a word. Every rule that decides what gets written lives
 * here, where a test can pin it; the card only renders and calls.
 */

/** One row of the form. Strings, exactly as typed. */
export interface FamilyMemberDraft {
  id: string;
  label: string;
  age: string;
}

export interface FamilyProfileDraft {
  members: FamilyMemberDraft[];
  notes: string;
}

/**
 * Form-side bounds. They mirror the AI routes' input schema: a profile the
 * form accepts must never earn a 400 when the family context is sent.
 */
export const FAMILY_PROFILE_MAX_MEMBERS = 30;
export const FAMILY_PROFILE_LABEL_MAX_CHARS = 100;
export const FAMILY_PROFILE_NOTES_MAX_CHARS = 10_000;

export type FamilyProfileDraftResult =
  | { ok: true; profile: FamilyProfile }
  | { ok: false; memberErrors: Record<string, string>; formError: string | null };

function isBlankRow(member: FamilyMemberDraft): boolean {
  return member.label.trim().length === 0 && member.age.trim().length === 0;
}

/**
 * Builds the form state from the saved profile.
 *
 * A saved member without a label gets its CURRENT "Componente N" written into
 * the field, so the name the planner shows today is the one the next save
 * persists — removing an earlier member can no longer renumber it.
 */
export function buildFamilyProfileDraft(
  profile: FamilyProfile | null | undefined,
  newId: () => string
): FamilyProfileDraft {
  const normalized = normalizeFamilyProfile(profile);
  if (!normalized) {
    return { members: [{ id: newId(), label: '', age: '' }], notes: '' };
  }

  return {
    members: normalized.members.map((member, index) => ({
      id: member.id,
      label: resolveFamilyMemberLabel(member.label, index),
      age: String(member.age),
    })),
    notes: normalized.notes ?? '',
  };
}

/**
 * The label each row will be saved with: the typed one, or a "Componente N"
 * assigned now. N is the row's position when that name is free, otherwise the
 * smallest free number — two members never receive the same assigned name.
 * Positions count every row, blank ones included, so the placeholder a row
 * shows is exactly the name it gets.
 */
export function resolveDraftLabels(members: FamilyMemberDraft[]): string[] {
  const taken = new Set(
    members
      .map((member) => member.label.trim().toLocaleLowerCase('it-IT'))
      .filter((label) => label.length > 0)
  );

  return members.map((member, index) => {
    const typed = member.label.trim();
    if (typed.length > 0) return typed;

    const candidate = (n: number) => `Componente ${n}`;
    const isFree = (n: number) => !taken.has(candidate(n).toLocaleLowerCase('it-IT'));
    let n = index + 1;
    if (!isFree(n)) {
      n = 1;
      while (!isFree(n)) n += 1;
    }
    taken.add(candidate(n).toLocaleLowerCase('it-IT'));
    return candidate(n);
  });
}

/**
 * Validates the form and builds the profile to save.
 *
 * - A row left completely blank (no name, no age) is ignored.
 * - A row with a name but no age is an error: an age left empty is never 0.
 * - An age outside 0-120 is an error on its row, never a silent drop.
 */
export function validateFamilyProfileDraft(draft: FamilyProfileDraft): FamilyProfileDraftResult {
  const memberErrors: Record<string, string> = {};
  const labels = resolveDraftLabels(draft.members);
  const members: FamilyProfile['members'] = [];

  draft.members.forEach((member, index) => {
    if (isBlankRow(member)) return;

    if (member.label.trim().length > FAMILY_PROFILE_LABEL_MAX_CHARS) {
      memberErrors[member.id] = `Il nome può avere al massimo ${FAMILY_PROFILE_LABEL_MAX_CHARS} caratteri.`;
      return;
    }
    if (member.age.trim().length === 0) {
      memberErrors[member.id] = "Indica l'età (0 se ha meno di un anno).";
      return;
    }
    const age = parseFamilyAge(member.age);
    if (age === null) {
      memberErrors[member.id] = `L'età deve essere un numero da ${FAMILY_AGE_MIN} a ${FAMILY_AGE_MAX}.`;
      return;
    }
    members.push({ id: member.id, label: labels[index], age });
  });

  let formError: string | null = null;
  if (draft.notes.trim().length > FAMILY_PROFILE_NOTES_MAX_CHARS) {
    formError = `Le note possono avere al massimo ${FAMILY_PROFILE_NOTES_MAX_CHARS.toLocaleString('it-IT')} caratteri.`;
  } else if (Object.keys(memberErrors).length === 0 && members.length === 0) {
    formError = "Aggiungi almeno un componente con l'età.";
  } else if (members.length > FAMILY_PROFILE_MAX_MEMBERS) {
    formError = `Il profilo può avere al massimo ${FAMILY_PROFILE_MAX_MEMBERS} componenti.`;
  }

  if (formError !== null || Object.keys(memberErrors).length > 0) {
    return { ok: false, memberErrors, formError };
  }

  return {
    ok: true,
    profile: { members, notes: draft.notes.trim() || null },
  };
}

/** What a draft would save, blank rows and surrounding spaces aside. */
function draftFingerprint(draft: FamilyProfileDraft): string {
  return JSON.stringify({
    members: draft.members
      .filter((member) => !isBlankRow(member))
      .map((member) => [member.id, member.label.trim(), member.age.trim()]),
    notes: draft.notes.trim(),
  });
}

/** True when the form holds changes the saved profile does not have. */
export function isFamilyProfileDraftDirty(
  draft: FamilyProfileDraft,
  baseline: FamilyProfileDraft
): boolean {
  return draftFingerprint(draft) !== draftFingerprint(baseline);
}

/**
 * The form state after the saved profile changed under it (a refetch on
 * window focus, a save from another device): unsaved edits are kept, an
 * untouched form follows the new data.
 */
export function reseedFamilyProfileDraft(
  current: FamilyProfileDraft,
  baseline: FamilyProfileDraft,
  incoming: FamilyProfileDraft
): FamilyProfileDraft {
  return isFamilyProfileDraftDirty(current, baseline) ? current : incoming;
}
```

### 4.3 Firebase module — `src/lib/firebase/user-profile.ts`

- `saveFamilyProfile(userId: string, familyProfile: FamilyProfile): Promise<ValidatedFamilyProfile>`
  (return type was `Promise<void>`). It takes over the hook's normalization (`useFamilyProfile.ts:48-51`).
  Null → `throw new Error('Aggiungi almeno un componente valido al profilo famiglia')` (the hook's current text
  replaces «Profilo famiglia non valido»). New guard before `updateDoc`, comment included:
  ```ts
  // Never write fewer members than the caller sent: a member the normalizer
  // drops would vanish from the planner's variants without a word.
  if (normalizedProfile.members.length !== familyProfile.members.length) {
    throw new Error('Un componente non è valido: controlla le età.');
  }
  ```
  It returns `normalizedProfile` after the write. The write becomes
  `await trackWrite(updateDoc(userRef, { … }), 'profilo famiglia')` (28's `trackWrite`, § 3 choice 6).
- New `clearFamilyProfile(userId: string): Promise<void>` →
  `trackWrite(updateDoc(doc(db, 'users', userId), { familyProfile: null, updatedAt: serverTimestamp() }), 'profilo famiglia')`.
  JSDoc: the planner's orphan variants stay, by design.
- `getUserProfile` is unchanged (27's `readDoc` stays). 13's `seedFirstAccess` keeps its signature and body;
  its `runTransaction(db, …)` call becomes the argument of `trackWrite(…, 'profilo')`.
- `src/lib/firebase/write-doors.test.ts` (28): `'user-profile.ts'` joins its list of scanned files (seven).

### 4.4 Hook — `src/lib/hooks/useFamilyProfile.ts`

Final shape (callers that destructure the old fields keep working):

```ts
export function useFamilyProfile(): {
  familyProfile: FamilyProfile | null;
  isLoading: boolean;
  status: QueryView;
  isSaving: boolean;
  isClearing: boolean;
  hasValidProfile: boolean;
  save: (profile: FamilyProfile) => Promise<void>;
  clear: () => Promise<void>;
  reload: () => Promise<void>;
}
```
- `const query = useQuery({...})`, same key, `enabled`, staleTime and queryFn.
  `familyProfile = query.data ?? null`.
- `status`, with a comment:
  `queryView({ status: query.status, fetchStatus: query.fetchStatus, data: query.data, error: query.error, enabled: !!user })`.
  Once data has been read (even `null`), `queryView` answers `'ready'` even if a refetch fails (its row
  «error with data»). The comment says: once read from the server, a failed background refetch keeps the
  last copy editable (last-write-wins, as before); before the first read, nothing may be saved. No
  `dataUpdatedAt` branch: it could never change the result.
- Save mutation: `mutationFn: (next) => saveFamilyProfile(user.uid, next)` (tracked inside the door, § 4.3)
  (keeps the `Autenticazione richiesta` guard); `onSuccess: (saved) => queryClient.setQueryData(queryKey, saved)`.
  The local normalization (:48-51) goes, now that `saveFamilyProfile` owns it.
- Clear mutation: `mutationFn: () => clearFamilyProfile(user.uid)`;
  `onSuccess: () => queryClient.setQueryData(queryKey, null)`.
- The header comment (:9-20) lists the new fields.

### 4.5 Component — `src/components/family/family-profile-card.tsx`

Props (final):
```ts
interface FamilyProfileCardProps {
  familyProfile: FamilyProfile | null;
  isSaving: boolean;
  isClearing: boolean;
  onSave: (profile: FamilyProfile) => Promise<void>;
  onClear: () => Promise<void>;
}
```
`isLoading` goes: the page renders the card only when the status is `'ready'`. `MemberDraft` and
`buildDraft` go, replaced by the draft module.

- State: `baselineRef` plus `baseline` state, `draft`, `memberErrors: Record<string, string>`, `error`,
  `success`, `confirmOpen`. Initial `baseline = draft = buildFamilyProfileDraft(familyProfile, newId)`, with
  `newId = () => crypto.randomUUID()`.
- Effect on `[familyProfile]`:
  ```ts
  const incoming = buildFamilyProfileDraft(familyProfile, newId);
  const previous = baselineRef.current;
  baselineRef.current = incoming;
  setBaseline(incoming);
  setDraft((cur) => reseedFamilyProfileDraft(cur, previous, incoming));
  ```
  The updater never reads the ref. `setBaseline` has already queued an update on the same component, so
  React skips the eager path and runs the `setDraft` updater at the next render, when the ref already holds
  `incoming`.
- `labels = resolveDraftLabels(draft.members)`; `dirty = isFamilyProfileDraftDirty(draft, baseline)`.
- Row: name input `aria-label={\`Nome, riga ${index + 1}\`}`, `maxLength={FAMILY_PROFILE_LABEL_MAX_CHARS}`,
  `placeholder={\`${labels[index]} (nome facoltativo)\`}`. Age input `type="text" inputMode="decimal"`,
  `aria-label={\`Età, riga ${index + 1}\`}`, `placeholder="Età (anni)"`, `aria-invalid` and
  `aria-describedby` set when the row has an error. Error `<p id=… className="text-sm text-destructive
  sm:col-span-3">` under the row. Editing a row clears its error. «Rimuovi» keeps `disabled={members.length <= 1}`.
- «Aggiungi componente» is disabled at `FAMILY_PROFILE_MAX_MEMBERS` rows. The notes textarea has
  `maxLength={FAMILY_PROFILE_NOTES_MAX_CHARS}`.
- `handleSave`: `validateFamilyProfileDraft(draft)`. If not ok: set `memberErrors`, and set `error` to
  `formError ?? 'Controlla i campi segnati.'`; return without calling `onSave`. If ok:
  `await onSave(result.profile)`, then `next = buildFamilyProfileDraft(result.profile, newId)` → baseline and
  draft := next, success «Profilo famiglia salvato». The catch shows a fixed Italian message, never `err.message`:
  «Salvataggio del profilo famiglia non riuscito. Riprova.»
- Buttons: «Salva profilo famiglia» with `disabled={isSaving || isClearing || !dirty}`. «Annulla modifiche»
  (`variant="ghost"`) only when `dirty`: draft := baseline, errors cleared.
- When `familyProfile !== null`, a separate row has «Elimina profilo famiglia» (`variant="outline"`), which
  opens `ConfirmDialog`:
  - title «Eliminare il profilo famiglia?»
  - description «Il pianificatore non avrà più componenti per le varianti e proporrà 2 persone nei piani nuovi; l'assistente AI non potrà usare il contesto famiglia. Le varianti già pianificate restano e compaiono come «Componente rimosso».»
  - `confirmLabel` «Elimina profilo», `variant="destructive"`, `isConfirming={isClearing}`
  - `onConfirm`: `await onClear()`; then `blank = buildFamilyProfileDraft(null, newId)`, and baselineRef,
    baseline and draft := `blank`, `memberErrors` cleared; close; success «Profilo famiglia eliminato». On
    error, `error` is «Eliminazione del profilo famiglia non riuscita. Riprova.» and the draft is kept.
  - Unsaved edits are discarded by the delete. The confirmed action is "delete the profile", so the form
    must not keep a dirty draft whose «Salva» would rewrite the profile just deleted. With an untouched form
    the effect on `null` reaches the same blank row on its own.
- Header text (:103-105) becomes: «Il pianificatore usa sempre questi componenti: per le varianti di un pasto
  e le kcal di ciascuno, e per proporre quante persone servire quando crei un piano (i pasti già pianificati
  non cambiano). L'assistente AI usa età e note solo quando attivi il contesto famiglia. Se rimuovi un
  componente, le sue varianti già pianificate restano e compaiono come «Componente rimosso».»
- The «Caricamento profilo famiglia...» line (:160) goes to the page.

### 4.6 Page — `src/app/(dashboard)/profilo-famiglia/page.tsx`

- `const { familyProfile, status, isSaving, isClearing, save, clear, reload } = useFamilyProfile();`
- `status === 'loading'`: `<EditorialLoader label="Caricamento profilo famiglia…" compact />`.
- `'offline' | 'error'`: `<QueryStateBanner state={status} onRetry={() => void reload()} what="il profilo famiglia" />`.
- `'ready'`: `<FamilyProfileCard familyProfile={familyProfile} isSaving={isSaving} isClearing={isClearing} onSave={save} onClear={clear} />`.
- Subtitle (:21-23) becomes: «Chi siede a tavola. Il pianificatore lo usa sempre; l'assistente AI solo quando
  attivi il contesto famiglia.»

### 4.7 Types — `src/types/index.ts:52-56`

There is no shape change. JSDoc on `FamilyMember`:
- `age`: «years, 0-120; read with `parseFamilyAge`, never `Number()`»
- `label`: «written by the profile form on every save ("Componente N" when left blank); `null` only on
  profiles saved before, read with `resolveFamilyMemberLabel`»

### 4.8 Indirect readers (re-measured, not changed)

- `resolvePlannerMembers` / `resolveDefaultServingsPlanned` (`planner-members.ts:28-48`), and through them
  `pianificatore/page.tsx:83-84` and `useMealPlanner.ts:114-121`. They behave the same on every stored
  profile; only a `''`/`null` age (unreachable from the old UI, which stored numbers) is no longer counted. A
  frozen label reads like the fallback it replaces. A failed profile read still yields `[]`/2 there. The value
  is a visible, editable default in `MealPlanSetupForm` (`:76-80`) → out of scope (§ 10).
- `buildVariantChips` / `findMemberLabel` (`planner-members.ts:72-115`) and `computeDayNutrition`
  `memberDeltas`. These are id-based; orphans are unchanged. The pins `planner-members.test.ts:17-36` and
  `meal-plan-calories.test.ts:303-322` («Componente 2») stay green: the fallback is untouched.
- `buildFamilyContextPrompt` / `validateFamilyContextUsage`, through `resolveFamilyContextInput`
  (`src/lib/api/family-context.ts:4-20`) on chat and format. Same lines for every stored profile (the
  round-trip check of § 4.2). A client-sent `''` age is now refused instead of becoming 0. 14's `FamilyProfileInput`
  still accepts the string.
- `assistente-ai/page.tsx:84-87, 529-539` and `recipe-chat-input.tsx:263`: they read `familyProfile` and
  `hasValidProfile`, unchanged. After a delete `hasValidProfile` becomes false: the toggle disables if it is
  off; if it was on it stays on and can be turned off (`disabled={isTestAccount || (!hasValidProfile &&
  !useFamilyContext)}`, `assistente-ai/page.tsx:529`), and a send gets the existing validation message from
  `validateFamilyContextUsage` (`recipe-chat-input.tsx:263`), with no request to the AI.
- `MealSlotEditorSheet.tsx:488-494`: links to the profile when there are no members. Coherent with the new
  text, unchanged.
- Spec 31 primes the `['familyProfile', uid]` cache from the startup read (31 § 4.9 lists this hook's `status`
  among its indirect readers): the hook reads no `dataUpdatedAt`; primed data is defined, so `queryView`
  answers `'ready'` at once and 31's expected result holds with no change here.

---

## 5. Constraints and traps

- **Never persist `undefined`** (CLAUDE.md Firebase). Here this means: delete writes `familyProfile: null`;
  `notes` is `null` when blank; `label` is always a string from the form.
- **`users/{uid}` owner-only, no new collection** (CLAUDE.md; AGENTS.md:45, :189). Here this means: the delete
  is an `updateDoc` on the user's own document; no rule or index is deployed.
- **Orphan variant, never auto-cleaned** (CLAUDE.md Family plan; `types/index.ts:445-450`; AGENTS.md:374).
  Here this means: neither save nor delete reads or writes `meal_plans`; the ConfirmDialog says the variants
  stay.
- **"Componente N" is the same person in the planner and in the AI** (AGENTS.md:374). Here this means: the
  freeze writes exactly the name both surfaces show at that moment (`buildFamilyProfileDraft` uses
  `resolveFamilyMemberLabel`).
- **Family context scope** (AGENTS.md:46, :350). Here this means: the new text says AI = toggle only; no flow
  gains or loses the context.
- **ConfirmDialog for destructive actions, never `confirm()`** (CLAUDE.md, AGENTS.md:85, :316). Here this
  means: delete uses `ConfirmDialog` with `isConfirming`; row removal stays a draft edit (saved explicitly).
- **Reuse `EditorialLoader` / `StatusBanner`** (AGENTS.md:68). Here this means: loader, plus `QueryStateBanner`
  (which is built on `StatusBanner`); no ad-hoc boxes.
- **"Not read ≠ empty"** (27's gotcha). Here this means: no form before a server read; `null` from a failed read
  is never shown as an editable empty profile.
- **React Query: auth-bound `enabled: !!user`, familyProfile staleTime 5 min** (CLAUDE.md). Here this means:
  unchanged; `queryView` maps the disabled query to `'loading'`.
- **Touch-primary: no hover-only controls** (CLAUDE.md). Here this means: «Annulla modifiche» and «Elimina» are
  always-visible buttons.
- **Semantic tokens** (CLAUDE.md Theming). Here this means: errors use `text-destructive`; no `bg-white`/`dark:`
  pairs.
- **Series labels never in code.** Here this means: no comment cites the audit; test names describe behaviour.
- **`Number('')` is 0** (the class): `parseGrams` in `lib/utils/recipe-form-state.ts` (moved there by 15;
  today `recipe-form.tsx:449-451`) already guards it; this spec
  adds `parseFamilyAge` as the profile's single reader.

---

## 6. Tests

Every test is listed with the mutation that turns it red.

**Jest, pure** — `src/lib/utils/family-profile-draft.test.ts` (new):
1. «should refuse a named member without an age» → `{ ok: false }`, `memberErrors.n === "Indica l'età (0 se ha meno di un anno)."`. Mutation: drop the empty-age branch → red (the row then gets the range message, not the asserted text).
2. «should flag an out-of-range age on its row» → only row `c` in `memberErrors`, message «L'età deve essere un numero da 0 a 120.». Mutation: skip rows with `age === null` instead of erroring → red.
3. «should ignore blank rows and refuse a form with only blank rows». Mutation: treat a blank row as an empty-age error → red; drop the zero-members check → red.
4. «should accept age 0 and decimals with a comma» (`'0'` → 0, `'2,5'` → 2.5). Mutation: `parseFamilyAge` without `.replace(',', '.')` → red.
5. «should keep the current name of an unnamed member when an earlier one is removed» (saved [a null 40, b null 8] → draft labels; remove `a`; profile `[{ id: 'b', label: 'Componente 2', age: 8 }]`). Mutation: `label: member.label ?? ''` in `buildFamilyProfileDraft` → red («Componente 1»).
6. «should assign the first free name when the position is taken» (`['', 'Componente 1']` → `['Componente 2', 'Componente 1']`; case-insensitive). Mutation: always `index + 1` → red (duplicate).
7. «should mirror the AI input bounds»: imports `FAMILY_MEMBERS_MAX`, `FAMILY_LABEL_MAX_CHARS`, `FAMILY_NOTES_MAX_CHARS` from `@/lib/api/ai-input-schemas` and expects equality, plus 31 rows → form error, 30 → ok, 10,001-char notes → error. Mutation: change any local bound → red.
8. «should keep unsaved edits when the saved profile changes» / «should follow the new profile when the form is untouched» (`reseedFamilyProfileDraft`, `isFamilyProfileDraftDirty` incl. blank row not dirty, trimmed notes not dirty, re-added member with new id dirty). Mutation: `reseed` returns `incoming` always → red; fingerprint without ids → red on the re-added case.
9. «should produce a profile the normalizer keeps whole» (validator output → `normalizeFamilyProfile` same length, on a draft with a row at 130 refused and a draft of valid rows kept whole). Mutation: the validator reads the age with `Number(member.age.replace(',', '.'))` without the 0-120 range → red (130 passes the validator and the normalizer drops it).

`src/lib/utils/family-context.test.ts` (extended):
10. «should not read a blank or null age as zero» (`parseFamilyAge` table, including «1e2», «0x10», «-0» → null; `normalizeFamilyProfile({ members: [{ id: 'n', age: '' }] })` → null; `age: null` → null). Mutation: `parseFamilyAge` back to `Number(value)` → red.
11. «should still drop out-of-range ages and keep age 0». Mutation: `>=` → `>` on the minimum → red.

**Jest, firebase module** — `src/lib/firebase/user-profile.test.ts` (13's file, extended: its `firebase/firestore` mock gains `updateDoc`, its two `seedFirstAccess` cases stay as 13 writes them; `jest.mock('./config', () => ({ db: {} }))` is 13's; `jest.mock('./server-read')` added; the real `pending-writes.ts`):
12. «should refuse a profile that would lose a member» ([a 40, b 400] rejects «Un componente non è valido: controlla le età.», `updateDoc` not called). Mutation: remove the count guard → red.
13. «should write null when clearing the profile» (`updateDoc` called with `{ familyProfile: null, updatedAt: <ts> }`). Mutation: `deleteField()` or `undefined` → red.
13b. «should count a profile write as pending until it settles» (`updateDoc` returns a deferred promise: during `saveFamilyProfile` `getPendingWrites()` is `{ count: 1, labels: ['profilo famiglia'], … }`, after the resolve `count` 0; the same for `clearFamilyProfile`). Mutation: `updateDoc` called without `trackWrite` → red. 28's `write-doors.test.ts`, with `user-profile.ts` in its list, turns red with file and line on the same mutation and on an unwrapped `runTransaction` in `seedFirstAccess`.

**renderHook** — `src/lib/hooks/useFamilyProfile.test.tsx` (new; mocks `@/lib/hooks/useAuth` → `{ user: { uid: 'u1' } }`, `@/lib/firebase/user-profile`; real `queryView`; fresh `QueryClient` with `retry: false`):
14. «should report offline when the first read fails offline» (`getUserProfile` rejects with `OfflineReadError`) → `status === 'offline'`, `familyProfile === null`. Mutation: `status` hard-wired to `'ready'` → red.
15. «should stay ready when a refetch fails after a read» (first read ok, then `reload()` with a rejecting mock) → `status === 'ready'`, profile retained. Mutation: `status` computed from `query.status` (`'error'` → `'error'`) instead of `queryView` → red.
16. «should empty the cache after clearing» → `familyProfile === null`, `hasValidProfile === false`. Mutation: drop `onSuccess` of the clear mutation → red.

**Component** — `src/components/family/family-profile-card.test.tsx` (new, Testing Library, jsdom has `crypto.randomUUID`):
17. «should not save a member without an age» (add row, type «Nonna», click Salva → `onSave` not called, error text visible). Mutation: `handleSave` builds `Number(age)` and calls `onSave` → red.
18. «should keep typed values when the profile is refetched» (type 41 in row 1, `rerender` with a new profile object) → field still 41. Mutation: effect does `setDraft(incoming)` → red.
18b. «should follow the new profile when the form is untouched» (`rerender` with a profile whose row 1 is «Ornitorinco», 50 → the fields show those values). Mutation: the updater reads `baselineRef.current`, with the ref assigned before `setDraft` → red: `setBaseline` queued first, so the updater runs at render with the ref already at the new profile, the untouched form looks dirty against it and keeps the old values.
18c. «should discard unsaved edits when the profile is deleted» (type 41 in row 1, delete through the dialog, `rerender` with `familyProfile={null}`) → one blank row, «Salva profilo famiglia» disabled. Mutation: drop the reset in `onConfirm` → red (the dirty draft stays with «Salva» enabled).
19. «should restore the saved profile on Annulla modifiche»; «Salva» disabled when untouched. Mutation: drop `!dirty` from `disabled` → red.
20. «should delete only after confirmation» (button absent with `familyProfile={null}`; present otherwise; dialog → «Elimina profilo» → `onClear` once). Mutation: render the delete button unconditionally → red.
21. «should say the planner always uses the members» (text contains «Il pianificatore usa sempre questi componenti»). Mutation: restore the old sentence → red.
21b. «should show a fixed message when saving or deleting fails» (`onSave` and `onClear` reject with `new Error('FirebaseError: permission-denied')` → the card shows the two fixed messages, never the text «permission-denied»). Mutation: the catch puts back `err.message` → red.

**Component** — `src/app/(dashboard)/profilo-famiglia/page.test.tsx` (new; mocks `useFamilyProfile`):
22. «should show no form until the profile is read» (`status` `'loading'`, `'offline'`, `'error'` → no button «Salva profilo famiglia»; `'offline'` → «Riprova» calls `reload`). Mutation: render the card for every status → red.

**E2E** — `e2e/family-profile.spec.ts` (new; one user `createTestUser('famiglia')`; seeds through the exported `db` of `e2e/support/backend.ts`; the plan with `seedPlanWithMondayLunch`, then the Monday-lunch slot rewritten with `variants: [{ id: 'v1', memberIds: ['m-c'], existingRecipeId, recipeTitle: 'Minestrone ornitorinco' }]`; each test re-seeds `familyProfile` in `beforeEach`):
23. «should refuse a member without an age and write nothing» (profile [«Fenicottero Rosa», 41]; add row, «Nonna Fenicottero», Salva → error visible; then `familyProfile.members` has 1 member). Mutation: card back to `Number(age)` → Firestore gets age 0 → red.
24. «should keep every member when an age is out of range» (3 members; «Età, riga 3» = 130 → error; Firestore keeps 3 ids). Mutation: drop the count guard in `saveFamilyProfile` **and** the validator's range branch → red. With only one of the two removed the test stays green, so units 2 and 12 carry each guard alone.
25. «should keep the name of an unnamed member when an earlier one is removed» (seed `m-a` null 41, `m-b` null 9, `m-c` null 6; «Nome, riga 3» has value «Componente 3»; «Rimuovi» on row 1; Salva → poll `members` = `[{ id: 'm-b', label: 'Componente 2', age: 9 }, { id: 'm-c', label: 'Componente 3', age: 6 }]`; the plan's `updatedAt` and `slots` are deep-equal to the seed). Mutation: no freeze in `buildFamilyProfileDraft` → red.
26. «should delete the profile after confirmation» (Elimina profilo famiglia → dialog → Elimina profilo → poll `familyProfile === null`; plan unchanged; page shows one empty row «Componente 1 (nome facoltativo)»). Mutation: `clearFamilyProfile` writes `{ members: [] }` → red.

The read-failure gate is closed by units 14, 15 and 22 and by guided phase B. It gets no E2E, because a
cut on the Firestore host needs a client-side navigation and up to 27's 15 s `READ_TIMEOUT_MS` per run.
Phase B runs it once, scripted, with 27's `cutFirestore`.

---

## 7. Guided verification

Fixtures: a throwaway Playwright file `e2e/scratch/famiglia-collaudo.spec.ts` (run with `E2E_SCRATCH=1`
against `npm run emulators` + `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true npm run dev`). It creates
`createTestUser('collaudo-famiglia')` and seeds:
- profile [`m-a` «Ornitorinco Grande» 41, `m-b` null 9, `m-c` null 6], notes «porzioni fenicottero»;
- recipes «Pasta fenicottero» and «Minestrone ornitorinco»;
- this week's plan: Monday lunch = pasta for 3, variant on `m-c` = minestrone.

It prints only the fixture's email. The agent passes the credentials to `scripts/collaudo-finestre.mjs` itself.

- **A — Invarianza.** Expected before running: on the planner, the Monday lunch chip's `title` reads «Componente 3: Minestrone ornitorinco», as on de6e64a. Opening `/profilo-famiglia` shows 3 rows, fields «Ornitorinco Grande», «Componente 2», «Componente 3», and «Salva» disabled. The `users/{uid}` `updatedAt` is unchanged after the page is ready (nothing is written on load). The script checks all of it against the DOM `title` and Firestore.
- **B — Cambio di contesto (read failed).** Expected: signed in on `/ricette`, the script cuts Firestore with 27's `cutFirestore(page)`. It then navigates client-side to `/profilo-famiglia`. Within 20 s: «Riprova» is visible and «Salva profilo famiglia» is absent; `users/{uid}` is unchanged. With the cut lifted, «Riprova» shows the 3 rows.
- **C — Comportamento nuovo.** Expected:
  - C1: a new row «Nonna Fenicottero» with no age gives the row error; Firestore still has 3 members.
  - C2: age 130 on row 3 gives the row error, 3 members.
  - C3: removing row 1 and saving gives `[m-b «Componente 2», m-c «Componente 3»]`. The planner chip still reads «Componente 3: Minestrone ornitorinco»; the plan's `updatedAt` is unchanged.
  - C4: «Elimina profilo famiglia» → confirm writes `familyProfile: null`. The planner setup for next week proposes 2 people. The Monday chip reads «Componente rimosso: Minestrone ornitorinco» and the plan is unchanged.
- **D — Sotto la UI** (scripted, Admin SDK reads). Expected:
  - D1: after C3 the stored `familyProfile` is `{ members: [{ id, label, age }, …], notes }` with exactly those keys: every `age` a number, every `label` a non-empty string, `notes` a string or `null`; after C4 the field is `null`, present, not deleted.
  - D2: the plan document's `updateTime` is the same before C1 and after C4: no profile action wrote a plan.
  - D3: a save with the write stream held (28's `holdFirestoreTraffic(page, { match: FIRESTORE_WRITE_STREAM })`) shows the pill «Salvataggio in attesa…» within 5 s; after the release the profile is saved once and the pill goes. It proves the door is tracked.
  - D4: opening the page and leaving it without a gesture writes nothing: `users/{uid}` `updateTime` unchanged (checked in A, repeated after B's «Riprova»).
- **E — Casi negativi** (scripted). Expected:
  - E1: pair — a second user `createTestUser('collaudo-intruso')`: `readStatusAs(intruder, 'users/<owner uid>')` is 403 and 13's `writeStatusAs(intruder, 'users/<owner uid>', { familyProfile: null })` is 403; the owner's profile is unchanged, the owner's own read is 200.
  - E2: a profile seeded by hand with a member `{ id: 'm-x', label: 'Gru', age: '' }` next to a valid one: the form shows one row (the valid member), never a row with age «0»; the planner setup proposes 1 person.
  - E3: with 30 rows «Aggiungi componente» is disabled; a name of 101 characters cannot be typed (`maxLength`).
  - E4: «Annulla modifiche» after removing row 1 restores the three rows and writes nothing (`updateTime` unchanged).
- **F — Giro guidato** (after the owner's go; fixtures alive; one item per message; windows opened with
  `node scripts/collaudo-finestre.mjs --email=… --password=… --url=/profilo-famiglia --base=http://localhost:3000`, closed by the agent after each OK):
  1. Desktop: subtitle and card text. They must say that the planner always uses the members and the AI only with the toggle. Bug: any wording that still says "only AI".
  2. `--width=390`: save with row 3 at 130. The error must sit under row 3, readable, not cut. Bug: the message is far from its row or hidden behind the bottom bar.
  3. The delete dialog: the words must mention that the variants stay. Bug: the dialog implies the plan is cleaned.
  4. Dark theme (the owner picks «Scuro» in «Impostazioni», where spec 05 put the theme picker), same error
     state: the error text must be legible. Bug: low contrast.
  5. The fields «Componente 2/3» filled in as text. They must read as names the user can change. Bug: confusable with the placeholder.

  The tour does not cover: the owner's real profile (§ 8 step), a live AI call with frozen labels (the prompt
  line is proven identical by unit 9 and by the run of § 4.2), or a real phone without signal (phase D3 holds
  the write on the emulator).
- **G — Ripristino.** Close the windows with `--chiudi`; delete the fixture users and their documents; delete
  `e2e/scratch/famiglia-collaudo.spec.ts`; stop the emulators and the dev server;
  `node ~/.claude/processi-collaudo.mjs` must report zero. Record the outcome in `doc/guide/guided-testing.md`
  and as one line in CLAUDE.md «Guided tests closed», removing that block's oldest line (it stays in the
  guide's full record).

---

## 8. Rollout

- Firestore rules and indexes: none. Environment variables: none. Deploy = code only.
- Owner steps (one per line, with the expected outcome):
  1. After the deploy, open «Profilo famiglia» on the real account → the same members as before; unnamed ones now show «Componente N» in the name field; «Salva» is disabled.
  2. If a row shows age 0 for someone who is not a baby (a blank row saved by the old form), remove it and save → «Profilo famiglia salvato»; the next new plan proposes one person fewer.
- Closing measure: the whole suite (`npm run test:e2e`, launched last) green with the 4 new E2E tests, plus
  owner step 1 confirmed.

---

## 9. Documentation

Net deltas per document (the session measures each file before and after).

| Document | Change | Net Δ chars |
|---|---|---|
| CLAUDE.md (ceiling 40,000) | (1) Family plan bullet «Members/default people» (:130), appended: «. The profile form (`lib/utils/family-profile-draft.ts`) freezes an unnamed member's «Componente N» at save, refuses a blank or out-of-range age on its row (ages read only with `parseFamilyAge`, never `Number()`) and can delete the profile (`familyProfile: null`)» (+263; the detail lives in AGENTS.md). (2) «Recent Changes»: this spec's entry REPLACES the one the previous spec left, written at the same length (net 0). (3) «Guided tests closed»: one line added for this test (≈ +170), the block's oldest line removed (≈ −170), net 0. | **+263** |
| AGENTS.md | (1) § 9 «Family model» (:374), starting from the text spec 22 leaves (22's base-meal sentence with `personsForPart(slot, 'base')` stays): the parenthetical «`resolvePlannerMembers` reuses `normalizeFamilyProfile` + the shared `resolveFamilyMemberLabel`, so "Componente N" means the same person in the planner and in the AI context» → «`resolvePlannerMembers` reuses `normalizeFamilyProfile` + the shared `resolveFamilyMemberLabel` (the lazy read for profiles saved before the form froze the names; the form, `lib/utils/family-profile-draft.ts`, writes an unnamed member's current «Componente N» at save and refuses a blank or out-of-range age on its row), so "Componente N" means the same person in the planner and in the AI context» (+224). (2) Same paragraph, last sentence «…never auto-cleaned (an implicit write would change the shopping list).» gains before the full stop «; deleting the profile (`clearFamilyProfile`, `familyProfile: null`) makes every variant an orphan» (+98). (3) Quick Reference, new row: no existing row covers it (the nearest, «Truthy gate on a legitimately-zero value» :100, is the opposite failure, 0 read as absent): «Empty numeric field read as 0 \| `Number('')`/`Number(null)` are 0 and pass a 0-N range check \| Check `trim() === ''` first (`parseFamilyAge`, `parseGrams` in `lib/utils/recipe-form-state.ts`)» (+196). | **+518** |
| README.md | :133-136 «Family Profile» → «Family Profile»: the planner uses the members for variants, per-person kcal and the people proposed for a new plan; the AI only with the toggle; the profile can be deleted (−260 / +420). :1359 comment «Household members, used for AI quantity guidance» → «Household members: planner variants and default people; AI quantity guidance when enabled» (+50). | +210 |
| Draft Release Temp.md (ceiling 60,000) | Bug fixes: «a family member left without an age is no longer saved as a newborn», «an age out of range is now flagged on its row instead of silently removing the member», «the family profile page no longer offers an empty profile to save when it could not be loaded», «unnamed family members keep their name when someone else is removed»; New: «you can now delete the family profile», «Annulla modifiche». | +720 |
| WORKFLOW.md § 3 (ceiling 12,000) | The `Browser tests:` line remeasured after the closing run (test count +4, whole-run wall time); same line, new figures. | ≈ 0 |
| doc/guide/guided-testing.md | Closed-test record (phases A-G, fixtures, outcome). | +900 |
| Code comments | `types/index.ts` `FamilyMember` JSDoc (+220); `useFamilyProfile` header (+150); `resolveFamilyMemberLabel` comment rewritten (+120). | +490 |

DESIGN.md, doc/guide/pantry-matching.md: no change.

---

## 10. Out of scope

| Item | Heir |
|---|---|
| Per-plan warning when a member used in variants is removed; relinking a re-added member to the old id | Not deferred: closed by the adopted «nessun avviso sui piani (vale «mai pulizia automatica»)» |
| Planner and assistant still read a failed profile load as "no profile" (fallback members `[]`, default 2, shown in the editable setup stepper) | Next planning session — redesign (27 § 10 hands the remaining pages' read states there) |
| Exit confirmation / draft for unsaved profile edits | Next planning session — redesign |
| Touch-target sizes and focus order of the card's buttons beyond the aria attributes added here | Next planning session — redesign (33 does not cover this card) |
| Repeated reads of `users/{uid}` (profile, ad-hoc list, overrides) at startup | 31 startup-reads-performance |
| Other numeric inputs with `min`/`max` and no `<form>` (`MealPlanSetupForm.tsx:238`, `MealSlotEditorSheet.tsx:355`, `PantryDeductionDialog.tsx:219`, `recipe-form.tsx:862`, `servings-stepper.tsx:104`); class not confirmed by the audit | Next planning session — redesign (form inputs) |
| A profile save left pending offline («Salvataggio...» until the network returns) | Covered here (§ 3 choice 6) with 28's `trackWrite` / `NetworkIndicator` |

---

## 11. Contracts and files

Contracts created:
- `FAMILY_AGE_MIN = 0`, `FAMILY_AGE_MAX = 120`, `parseFamilyAge(value: unknown): number | null` — `src/lib/utils/family-context.ts`
- `FamilyMemberDraft`, `FamilyProfileDraft`, `FamilyProfileDraftResult`, `FAMILY_PROFILE_MAX_MEMBERS`, `FAMILY_PROFILE_LABEL_MAX_CHARS`, `FAMILY_PROFILE_NOTES_MAX_CHARS`, `buildFamilyProfileDraft(profile, newId): FamilyProfileDraft`, `resolveDraftLabels(members): string[]`, `validateFamilyProfileDraft(draft): FamilyProfileDraftResult`, `isFamilyProfileDraftDirty(draft, baseline): boolean`, `reseedFamilyProfileDraft(current, baseline, incoming): FamilyProfileDraft` — `src/lib/utils/family-profile-draft.ts` (new)
- `saveFamilyProfile(userId, familyProfile): Promise<ValidatedFamilyProfile>` (return type changed from `Promise<void>`), `clearFamilyProfile(userId): Promise<void>` (new) — `src/lib/firebase/user-profile.ts`
- `useFamilyProfile()` adds `status: ReturnType<typeof queryView>`, `isClearing`, `clear()` — `src/lib/hooks/useFamilyProfile.ts`

Contracts used:
- `queryView`, `type QueryView`, `QueryStateBanner`, `readDoc` (via `getUserProfile`), `OfflineReadError` (in the hook test), `cutFirestore` (guided phase B) — 27
- `trackWrite`, `getPendingWrites` (`src/lib/firebase/pending-writes.ts`), `write-doors.test.ts` and its list of scanned files, `holdFirestoreTraffic` and `FIRESTORE_WRITE_STREAM` (guided phase D) — 28. The profile writes are added to 28's tracked set (pantry, plan, session, history, list): an explicit widening, with no change of signature. It takes over from 28 § 10 the tracking (not the guard) of family-profile writes: `user-profile.ts` becomes a scanned door; recipe, category and department-override writes stay with the next planning session.
- `seedFirstAccess` / `buildFirstAccessDocuments` — 13 (the first-access writer of `familyProfile: null`; its transaction call is wrapped in `trackWrite`, nothing else changes); 13's `src/lib/firebase/user-profile.test.ts` (extended) and `writeStatusAs` (guided phase E).
- `FAMILY_MEMBERS_MAX`, `FAMILY_LABEL_MAX_CHARS`, `FAMILY_NOTES_MAX_CHARS` (test only), `createTestUser(label, options?)` — 14
- `ConfirmDialog` (existing; 28's waiting-state change applies as is)

No shared contract of the series index § 6 changes.

Files touched:
- `src/lib/utils/family-context.ts`, `src/lib/utils/family-context.test.ts`
- `src/lib/utils/family-profile-draft.ts` (new), `src/lib/utils/family-profile-draft.test.ts` (new)
- `src/lib/firebase/user-profile.ts`, `src/lib/firebase/user-profile.test.ts` (13's, extended), `src/lib/firebase/write-doors.test.ts` (28's: one file added to its list)
- `src/lib/hooks/useFamilyProfile.ts`, `src/lib/hooks/useFamilyProfile.test.tsx` (new)
- `src/components/family/family-profile-card.tsx`, `src/components/family/family-profile-card.test.tsx` (new)
- `src/app/(dashboard)/profilo-famiglia/page.tsx`, `src/app/(dashboard)/profilo-famiglia/page.test.tsx` (new)
- `src/types/index.ts` (JSDoc only)
- `e2e/family-profile.spec.ts` (new)
- CLAUDE.md, AGENTS.md, README.md, Draft Release Temp.md, doc/guide/guided-testing.md

---

## 12. Size and model

**M**, **Opus 5.5 · medium**. One area, but it reuses shared contracts from 27/28 (`queryView`,
`QueryStateBanner`, `trackWrite`) and 14's bounds. The rubric sends any spec with a reused contract to Opus.
Nothing requires high: no migration, no rule, and the pure core is already written and run.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **M**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/30-family-profile.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/30-family-profile.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 30 nella tabella dell'indice passano a «implemented <data>»
```
