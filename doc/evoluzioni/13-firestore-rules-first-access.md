# 13 — Firestore rules (userId immutable), first-access seeding, Storage layer removed

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 01, 04, 09 · **Size**: M · **Model**: Opus 5.5 · medium

Line numbers are «commit de6e64a, 2026-12-10». Specs 01-12 run before this one and move some
lines (they are named where it matters: `buildRecipeDataFromPreview` from 04,
`buildPlannerRecipeData` from 09). The implementer locates the same code by name.

## 1. The problem today

| Id | Where (de6e64a) | What the code does today, with the proof | Severity |
|---|---|---|---|
| G1-firebase-1 | `firebase/firestore.rules:27, :36, :44, :52, :60, :68, :76` (`match` of recipes, categories, techniques, cooking_sessions, cooking_history, meal_plans, pantry_items) | Every `update` checks only `isOwner(resource.data.userId)`, the owner BEFORE the write; nothing reads `request.resource.data.userId`. Owner A sends `PATCH recipes/X?updateMask.fieldPaths=userId {userId: B}`: `:27` evaluates `resource.data.userId == A` → allowed. The document now belongs to B: `getUserRecipes(B)` (`firestore.ts:96-110`) lists it; a planted `meal_plans` doc for B's current week can be returned by the week read (`meal-plans.ts:119-136`) and hijack B's planner and shopping list; a planted `pantry_items` doc alters B's stock and deduction. Precondition: knowing B's uid (the app never exposes it). Integrity attack, not a read. No test covers it: `e2e/auth-recipes.spec.ts:34-39` checks only the intruder READ. | critical |
| G1-family-auth-shell-2 | `src/lib/context/auth-context.tsx` `AuthProvider` listener `:79-106`; `src/lib/firebase/categories.ts` `initializeDefaultCategories` `:56-69` | First access is not atomic. `:90` writes `users/{uid}` (`ensureUserProfileDocument`, `user-profile.ts:31-42`), then `:98` runs five independent `addDoc` (`categories.ts:59-68`). Tab closed or a write refused between the two: on the next load `userSnap.exists()` (`:79`) is true and the categories branch never runs again — 0-4 of 5 defaults, forever. Re-running is not safe either: random ids → duplicates. (A network drop with the tab open is NOT a trigger: memory cache queues the writes.) | low |
| G1-family-auth-shell-3 | `e2e/support/backend.ts` `createTestUser` `:47-60` | Every E2E user gets `users/{uid}` from the Admin SDK before sign-in (`:51-58`), so the first-access branch (`auth-context.tsx:81-105`) never runs in any test; `grep -rn "auth-context\|AuthProvider\|ensureUserProfileDocument\|initializeDefaultCategories" src e2e --include=*.test.* --include=*.spec.ts` → 0. A regression in registration (email or Google) passes unnoticed. | medium |
| G1-family-auth-shell-16 | `auth-context.tsx` listener `:74-111` | After `await getDoc` (`:77`, and `:90`, `:98`, `:102` on first access) it calls `setUser` (`:80`, `:104`) and `setLoading(false)` (`:110`) without checking that the auth user is still the same. A logout from another tab (Firebase propagates it) while `:77` is in flight: callback B sets `null`, then callback A resumes and sets user X back — header «Ciao, X» while `auth.currentUser` is null and every query fails on permissions. Same-tab Logout cannot trigger it (`header.tsx:47-54` shows Logout only once `user` is set). Related, same block: no `try/catch`, so a rejected first-access write leaves `loading` true for the whole session. | low |
| G1-family-auth-shell-17 (also G1-firebase-9) | `auth-context.tsx` `signUp` `:131-138` + listener `:84-90` | `createUserWithEmailAndPassword` (`:132`) wakes the listener; `updateProfile({displayName})` (`:133`) writes the name onto the same user object only after its own HTTP round-trip. The listener reads `firebaseUser.displayName` at `:87` after `getDoc` (`:77`): if `getDoc` answers first the profile is written with `displayName: null` and nothing rewrites it (the listener does not fire again). Effect: header «Ciao, <email>» (`header.tsx:50`), `PantryHero` `firstName` null. Intermittent, network-dependent. | low |
| G1-security-api-6 (also G1-firebase-7) | `firebase/storage.rules:4-5`; `src/lib/firebase/storage.ts:49-64` | `allow read, write: if request.auth != null && request.auth.uid == userId` on `recipes/{userId}/{recipeId}/{fileName}`: any signed-in account may upload any size and type and get a public download URL. No code uploads: `uploadRecipeImage` has no importer (`grep -rn "firebase/storage\|uploadRecipeImage" src e2e scripts` → only `storage.ts:1,49`). Whether it is open in production depends on whether a bucket exists and these rules were ever deployed (the documented deploy is `--only firestore`, CLAUDE.md:219, AGENTS.md:30). | medium |
| G3-g3-account-deletion-lifecycle-1 | `auth-context.tsx` `AuthContextType` `:41-48`; `README.md:676` | No path deletes an account or its data (no UI, route, script, function). README:676 promises «GDPR-friendly: Clear data ownership and easy user deletion». D16: no deletion is built; the README is corrected. | medium → doc fix |
| G3-g3-account-deletion-lifecycle-2 | `firebase/firestore.rules:9-11, :14-77` | An account deleted from the Auth console leaves every owned document (and the inert `subcategories`) readable and deletable only from the console / Admin SDK; re-registering gives a new uid and an empty cookbook. D16: declared limit in the README. | medium → doc fix |
| G3-g3-account-deletion-lifecycle-4 | `auth-context.tsx` `signOut` `:161-163` | Logout removes nothing from localStorage: `shopping_list:{uid}:{week}` (`useShoppingList.ts:28-30`) and the view key (`lista-spesa/page.tsx:65,76`) stay. Per uid: another account never sees them in the app, only through devtools. | low → decision + doc |
| G1-firebase-12 (Storage + techniques parts only) | `src/lib/firebase/storage.ts:1-64`; `firestore.rules:39-45`; `src/types/index.ts:281-292` | `storage.ts` is imported by nobody; `match /techniques` lets an owner create/update/delete documents in a collection nothing reads; `interface Technique` is never imported. (Three dead functions of the same defect — `getLatestMealPlan` `meal-plans.ts:97`, `toggleIngredientChecked` `cooking-sessions.ts:187`, `toggleStepChecked` `cooking-sessions.ts:214` — go to the elision; `getMealPlan` `meal-plans.ts:61` is not dead once specs 08, 09, 22 and 29 call it.) | low |
| G1-dead-code-6 | `storage.ts`; `firebase/storage.rules:1-8`; `firebase.json:22-24, :32-34`; `package.json:10` | The whole Storage layer serves dead code: `npm run emulators` starts a Storage emulator (`--only auth,firestore,storage`), `firebase.json` registers the rules, `.env.example:39` documents `FIREBASE_STORAGE_EMULATOR_HOST`. Docs describe it as live: CLAUDE.md:52, :220; WORKFLOW.md:247-250; `doc/guide/guided-testing.md:10-14`, `:119-120` («Uploads made during the guided test land in the Storage emulator» — there is no upload); README.md:940. `e2e/run.mjs:39` already starts only `auth,firestore`. | low |
| G1-dead-code-7 | `firestore.rules:39-45`; `types/index.ts:281-292`; `e2e/mirror-dump.mjs:51`; `guided-testing.md:106` | «techniques»: rule, type, mirror entry, guide line — no `collection(db, 'techniques')` anywhere. `techniqueIds` stays in documents (adopted earlier; its writes are spec 15's). The mirror entry stays as it is (D64, § 3). | low |
| G1-dead-code-8 (`images` only, D14) | writers: `recipe-form.tsx:490`, `assistente-ai/page.tsx:390`, `useMealPlanner.ts:647`; type `types/index.ts:236` | `Recipe.images: string[]` is mandatory and written `[]` (or copied) by every creation flow; nothing reads it (`grep -rn "\.images" src` → only the copy at `recipe-form.tsx:490`). After 04 and 09 the two AI writers live in `buildRecipeDataFromPreview` (`src/lib/utils/ai-assistant-state.ts`) and `buildPlannerRecipeData` (`src/lib/utils/meal-plan-slots.ts`), both still with `images: []` and both handed to this spec. `e2e/support/backend.ts:131` seeds it too. | low |

---

## 2. Goal and acceptance criteria

- **AC1** — On recipes, categories, cooking_sessions, cooking_history, meal_plans and pantry_items the
  owner can update any field except `userId`; a write that changes `userId` is refused and the
  document is unchanged. Proof: E2E `e2e/firestore-rules.spec.ts` «should refuse an owner moving a
  <collection> document to another account» (×6): owner PATCH title-like field → 200, owner PATCH
  `userId` → 403, intruder PATCH → 403, Admin read: `userId` still the owner's.
- **AC2** — A whole-document write that keeps the owner (the `cooking_history` retry by id,
  `cooking-history.ts:68`) is still allowed; one without `userId` is refused. Proof: E2E «should
  let the owner rewrite a whole document only with the same owner» → 200 / 403.
- **AC3** — Delete is unchanged: owner 200, intruder 403. Proof: E2E «should keep delete owner-only».
- **AC4** — `techniques` accepts no read or write from any client. Proof: E2E «should refuse every
  read and write to techniques» (owner create `techniques/x` → 403; owner read of a `techniques`
  document seeded by Admin with the owner's `userId` → 403; controls: owner create `categories/y`
  with own `userId` → 200, owner read of that category → 200).
- **AC5** — A new account signing up from the form gets `users/{uid}` with `uid`, the typed name,
  `familyProfile: null`, and exactly 5 categories with `isDefault: true`. Proof: E2E
  `e2e/first-access.spec.ts` «should create the profile with the typed name and five default
  categories at sign-up».
- **AC6** — An account that signs in with no profile (the Google path, or a profile never
  written) is seeded the same way. Proof: E2E «should seed an account that signs in without a
  profile».
- **AC7** — Seeding is all-or-nothing and idempotent: an existing profile → nothing written; a new
  one → profile and categories in one transaction. Proof: Jest `user-profile.test.ts`
  «seedFirstAccess writes the profile and five categories in one transaction» and «seedFirstAccess
  writes nothing when the profile exists».
- **AC8** — A failed seeding never leaves the app on a blank page: the person sees
  `FIRST_ACCESS_ERROR` and is signed out; the next sign-in seeds again. Proof: Jest
  `auth-context.test.tsx` «should sign out with a message when the first access cannot be
  completed»; guided phase C2 (commit aborted, then a clean retry).
- **AC9** — The typed name reaches the profile even when the listener runs before `updateProfile`.
  Proof: Jest `auth-context.test.tsx` «should seed the name typed at sign-up even before the auth
  profile carries it»; Jest pure «resolveFirstAccessProfile …» (4 cases).
- **AC10** — A callback overtaken by a newer auth state never writes state. Proof: Jest
  `auth-context.test.tsx` «should ignore a profile read that finishes after a sign-out».
- **AC11** — An existing profile is never rewritten at sign-in. Proof: Jest `auth-context.test.tsx`
  «should load an existing profile without seeding».
- **AC12** — No Storage layer is left: `src/lib/firebase/storage.ts` and `firebase/storage.rules`
  deleted; `firebase.json` has no `storage` key; `npm run emulators` starts `auth,firestore`;
  `.env.example` has no Storage emulator host. Proof: phase B (the `git grep` of phase B returns
  only the `guided-testing.md` record line of this test, `npx tsc --noEmit` and `npx next build
  --webpack` green); owner step R3 closes production.
- **AC13** — No creation flow writes `images`. Proof: E2E `auth-recipes.spec.ts` «should save a
  recipe created from the form…» gains `expect(saved).not.toHaveProperty('images')`; the Jest
  tests of `buildRecipeDataFromPreview` (04) and `buildPlannerRecipeData` (09) gain the same
  assertion.
- **AC14** — README no longer promises account deletion and states the two limits (console
  deletion leaves the documents; logout leaves this device's per-account list data). Proof: phase
  B grep on «easy user deletion» → 0.

---

## 3. Decisions

Owner (from the series index § 4):
- **D14 (2026-12-10)** — recipe photos: «Abbandonata, si toglie» (storage module, Storage rules,
  Storage emulator, `images` field no longer written).
- **D16 (2026-12-10)** — account deletion: «Solo correggere il README» (no deletion; the orphans of
  an account removed from the console stay a declared limit).
- **D9 (2026-12-10)** — public repo: «Spec complete, ordine normale»: this security spec is
  tracked with its details.
- **D7 (2026-12-10)** — every package is fixed, this one included.
- **D64 (2026-12-10)** — Firebase service key: the one on Vercel is revoked; the owner keeps a
  separate key only on their own computer, for the mirror (refines D49). Here: `e2e/mirror-dump.mjs`
  and `e2e/mirror-load.mjs` are not touched. `techniques` stays in `USER_OWNED_COLLECTIONS`
  (`mirror-dump.mjs:51`): the dump reads with the Admin SDK, which the rules do not bind, and finds
  the collection empty or inert.

Adopted earlier in the series (reversible): **A4** — from the dead-code package this spec takes only the Storage
wiring and the techniques rule and type; «collezione techniques: regola e tipo tolti (elisione),
techniqueIds resta nei documenti».

Adopted here, reversible:
1. **One rule helper, `ownerUnchanged()`, on the six update rules; update and delete on separate
   lines.** Reason: `request.resource` is the full post-write document, so partial `updateDoc`
   keeps working; a combined `update, delete` line would refuse every delete (no
   `request.resource` on delete). `users/{uid}` is untouched (the owner is the path).
2. **No field-level schema validation in the rules.** Reason: the defect is ownership transfer;
   validating shapes would couple every future field to a rules deploy.
3. **`techniques` block removed, not set to `false`.** Firestore denies by default; any existing
   document becomes an inert leftover, as `subcategories` (CLAUDE.md:112).
4. **First access = one client transaction guarded by the profile's existence, random category
   ids.** Reason: all-or-nothing and safe to repeat (reload, second tab, React strict-mode double
   effect, retry). Deterministic ids (`${uid}_default_${order}`) are rejected: `categories` is a
   top-level collection whose create rule accepts any id, so an account that knows a uid could
   pre-create those ids with its own `userId`; the victim's write becomes an update on a document
   it does not own → refused → first access fails forever.
5. **No repair of existing accounts with fewer than 5 defaults.** Reason: a missing default cannot
   be told apart from one deleted on purpose; the person can add it from «Categorie».
6. **Seeding failure → `toast.error(FIRST_ACCESS_ERROR, { duration: 8000 })` and sign-out.**
   Reason: the only state with no half-written data and a clear next step. Interim: spec 27
   replaces the sign-out with its `authError` banner and `retryAuthSync`.
7. **The typed name travels in a ref set by `signUp` before the account is created, matched on the
   email.** Reason: deterministic, no second write, no reorder of `updateProfile`.
8. **Overtaken callbacks are dropped with a generation counter plus an `active` flag cleared on
   unmount.**
9. **`NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` stays** (`config.ts:9`, `.env.example:8`, `Dockerfile:12,19`,
   `e2e/run.mjs:27`). Reason: a standard field of the Firebase web config; removing it touches
   Vercel, Docker and docs for no gain.
10. **Production Storage is closed by the owner in the console (deny-all), the bucket is not
    deleted.** Reason: with `storage` gone from `firebase.json` the repo can no longer deploy
    Storage rules; deleting a default bucket is not reversible.
11. **`Recipe.images` becomes `images?: string[]`, `@deprecated`, never written, no migration.**
    Same lazy treatment as `subcategories` and the legacy `categoryId`.
12. **Logout keeps the per-account local keys.** Reason: after spec 06 the localStorage state is
    the ONLY copy of a week without a plan, and spec 29 adds an offline check log; clearing at
    logout would lose data. Keys are per uid and invisible to other accounts in the app; the
    README states it.
13. **No narrowing of the update helpers' TypeScript types** (`updateRecipe(…, Partial<Recipe>)`
    `firestore.ts:125`, `updateCategory` `categories.ts:105-111`, `updateCookingSession`
    `cooking-sessions.ts:121-124`). Reason: structural typing would not stop a widened object;
    the rule is the guard. No caller writes `userId` today.

Earlier choice overturned here: the planning session's earlier adopted point «Categorie predefinite dei
NUOVI utenti con id `${uid}_default_${order}`, scritte prima del profilo» (2026-12-10) — replaced
by decision 4 (see § 11).

---

## 4. The solution

### 4.1 Schema and data

- No new collection, no new field, no index.
- `users/{uid}` at first access: `{ uid, email, displayName, photoURL, familyProfile: null,
  createdAt, updatedAt }` — the same keys `ensureUserProfileDocument` writes today
  (`user-profile.ts:36-41`), written with `set` on a document known not to exist (no merge).
- Default categories: same fields as today (`categories.ts:60-65`): `name, icon, color, order,
  userId, isDefault: true, createdAt`. Random ids. Colors unchanged here (spec 17 owns them).
- `Recipe.images`: optional and deprecated in the type; old documents keep their `[]` (or URLs);
  new and edited recipes never write it (`updateDoc` leaves an existing value alone).
- `techniques`: no rule; existing documents (expected none) inert.
- Never `undefined`: every first-access field is a value or `null` (pure test asserts it).

### 4.2 Pure module — `src/lib/utils/first-access.ts` (new)

Executed in the planning session of 2026-12-10 (the runner is not in the repo; the module and
`seedFirstAccess` are below in full): the runner transpiled both with the repo's `typescript`,
type-checked the pure module strict against `src/types` (0 diagnostics), and ran 8 checks: the 4
`resolveFirstAccessProfile` cases, the document shape with a stamp sentinel and no `undefined`,
`seedFirstAccess` on a fake transaction (new account → 6 `set` in the transaction, 5 distinct
`categories/` ids; existing profile → 0 writes, resolves `false`), the exported message. Result:
8/8 green.

```ts
import type { User } from '@/types';

/**
 * First access: what a brand-new account gets the first time it signs in — its
 * `users/{uid}` profile and the default categories.
 *
 * Pure on purpose: the Firestore side (`seedFirstAccess` in lib/firebase/user-profile.ts)
 * writes exactly what these functions build, inside ONE transaction that first checks the
 * profile does not exist. That check is what makes the seeding safe to repeat (a reload,
 * a second tab, a retry after a failed attempt): the profile and the categories are
 * written together or not at all, so "profile present, categories missing" cannot happen.
 */

/** One default category as declared in DEFAULT_CATEGORIES (lib/firebase/categories.ts). */
export interface DefaultCategorySeed {
  name: string;
  icon: string;
  color: string;
  order: number;
}

/**
 * What the email/password sign-up typed, kept until the first-access seeding reads it.
 *
 * Needed because `createUserWithEmailAndPassword` wakes the auth listener before
 * `updateProfile({ displayName })` has finished: read from the Firebase user, the name
 * can still be null at that moment.
 */
export interface PendingSignUp {
  email: string;
  displayName: string;
}

/** The fields of the Firebase Auth user that the profile is built from. */
export interface FirstAccessIdentity {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

export type FirstAccessProfile = Pick<User, 'uid' | 'displayName' | 'photoURL'> & {
  email: string | null;
};

function sameEmail(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * The profile to write for a first access. The name typed at sign-up wins over the
 * Firebase user's (which may not carry it yet), but only for the same email: a pending
 * sign-up left over from a failed attempt never names another account.
 * Never undefined: absent values are null.
 */
export function resolveFirstAccessProfile(
  identity: FirstAccessIdentity,
  pending: PendingSignUp | null
): FirstAccessProfile {
  const typedName =
    pending && sameEmail(pending.email, identity.email) ? pending.displayName.trim() : '';
  return {
    uid: identity.uid,
    email: identity.email ?? null,
    displayName: typedName || identity.displayName || null,
    photoURL: identity.photoURL ?? null,
  };
}

/**
 * The documents of a first access: the profile and one category per default.
 *
 * `stamp` is the timestamp value to store (the caller passes `serverTimestamp()`); it is a
 * parameter so this stays pure and testable without Firestore.
 */
export function buildFirstAccessDocuments<S>(
  profile: FirstAccessProfile,
  defaults: readonly DefaultCategorySeed[],
  stamp: S
): {
  user: FirstAccessProfile & { familyProfile: null; createdAt: S; updatedAt: S };
  categories: Array<DefaultCategorySeed & { userId: string; isDefault: true; createdAt: S }>;
} {
  return {
    user: {
      uid: profile.uid,
      email: profile.email,
      displayName: profile.displayName,
      photoURL: profile.photoURL,
      familyProfile: null,
      createdAt: stamp,
      updatedAt: stamp,
    },
    categories: defaults.map((category) => ({
      name: category.name,
      icon: category.icon,
      color: category.color,
      order: category.order,
      userId: profile.uid,
      isDefault: true as const,
      createdAt: stamp,
    })),
  };
}

/**
 * Shown when the first-access seeding fails (the session is then signed out, so the next
 * sign-in seeds again from scratch — nothing half-written is left behind).
 */
export const FIRST_ACCESS_ERROR =
  'Account creato, ma non siamo riusciti a preparare il tuo ricettario. Accedi di nuovo per completarlo.';
```

`FirstAccessIdentity` matches Firebase's `User` structurally (`uid`, `email`, `displayName`,
`photoURL`), so the listener passes `firebaseUser` directly.

### 4.3 Firestore modules

**`src/lib/firebase/user-profile.ts`** — remove `ensureUserProfileDocument` (`:31-42`, only caller
`auth-context.tsx:90`); add (executed in the prototype above):

```ts
import { collection, doc, getDoc, runTransaction, serverTimestamp, updateDoc } from 'firebase/firestore';
import { DEFAULT_CATEGORIES } from './categories';
import { buildFirstAccessDocuments, type FirstAccessProfile } from '@/lib/utils/first-access';

/**
 * Creates the profile and the default categories of a new account, in one transaction.
 *
 * Idempotent: if `users/{uid}` already exists nothing is written and it resolves false.
 * All-or-nothing: the profile and the five categories commit together, so a tab closed or
 * a write refused half-way leaves nothing behind and the next sign-in seeds again.
 * Category ids stay random (`doc(collection(...))`): the profile check, not the ids, is
 * what prevents duplicates — deterministic ids in a top-level collection could be
 * pre-created by another account and would block this write for good.
 *
 * CHECKLIST: if the defaults change, also update README.md "Database Schema" → categories
 * → "Default Categories".
 *
 * @returns true when it created the account's documents, false when the profile existed
 */
export async function seedFirstAccess(profile: FirstAccessProfile): Promise<boolean> {
  const userRef = doc(db, 'users', profile.uid);
  const documents = buildFirstAccessDocuments(profile, DEFAULT_CATEGORIES, serverTimestamp());

  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(userRef);
    if (snapshot.exists()) {
      return false;
    }
    transaction.set(userRef, documents.user);
    for (const category of documents.categories) {
      transaction.set(doc(collection(db, 'categories')), category);
    }
    return true;
  });
}
```

`setDoc` leaves the import list (no other user). `categories.ts` does not import `user-profile.ts`:
no cycle.

**`src/lib/firebase/categories.ts`** — remove `initializeDefaultCategories` (`:55-69`, only caller
`auth-context.tsx:98`); the header line `:22` becomes «Default categories: created at first access
by `seedFirstAccess` (user-profile.ts)». `DEFAULT_CATEGORIES` (`:47-53`) unchanged, still exported.

**Deleted:** `src/lib/firebase/storage.ts`.

### 4.4 Auth context — `src/lib/context/auth-context.tsx`

Public type `AuthContextType` (`:41-48`) unchanged. Imports: drop `initializeDefaultCategories`,
`ensureUserProfileDocument`; add `useRef`, type `UserCredential` from `firebase/auth`, `toast` from `react-hot-toast`, `seedFirstAccess` from
`@/lib/firebase/user-profile`, `resolveFirstAccessProfile`, `FIRST_ACCESS_ERROR`, `PendingSignUp`
from `@/lib/utils/first-access`. Docblock `:20-39` rewritten (first access = one transaction;
overtaken callbacks dropped; failure → message + sign-out). The stale «lines 48-69» comment
(`:135-137`) goes.

```tsx
const pendingSignUpRef = useRef<PendingSignUp | null>(null);

useEffect(() => {
  // Each auth event bumps the generation; a callback that resumes after a newer event
  // (a sign-out from another tab while its read was in flight) writes nothing.
  let generation = 0;
  let active = true;

  const unsubscribe = onAuthStateChanged(auth, async (firebaseUser: FirebaseUser | null) => {
    const current = ++generation;
    const isCurrent = () => active && current === generation;

    if (!firebaseUser) {
      setUser(null);
      setLoading(false);
      return;
    }

    const userRef = doc(db, 'users', firebaseUser.uid);
    const userSnap = await getDoc(userRef);
    if (!isCurrent()) return;

    if (userSnap.exists()) {
      setUser(userSnap.data() as User);
      setLoading(false);
      return;
    }

    // First access (email sign-up or Google): profile + default categories in one transaction.
    try {
      await seedFirstAccess(resolveFirstAccessProfile(firebaseUser, pendingSignUpRef.current));
      const seededSnap = await getDoc(userRef);
      if (!isCurrent()) return;
      pendingSignUpRef.current = null;
      if (seededSnap.exists()) {
        setUser(seededSnap.data() as User);
      }
      setLoading(false);
    } catch (error) {
      if (!isCurrent()) return;
      console.error('First access failed:', error);
      toast.error(FIRST_ACCESS_ERROR, { duration: 8000 });
      // Nothing was written (one transaction): signing out lets the next sign-in seed again.
      // The listener then receives null and clears the loading state.
      await firebaseSignOut(auth);
    }
  });

  return () => {
    active = false;
    unsubscribe();
  };
}, []);

const signUp = async (email: string, password: string, displayName: string) => {
  // Set BEFORE the account exists: creating it wakes the listener, which may seed the
  // profile before updateProfile below has finished.
  pendingSignUpRef.current = { email, displayName };
  let credential: UserCredential;
  try {
    credential = await createUserWithEmailAndPassword(auth, email, password);
  } catch (error) {
    pendingSignUpRef.current = null;
    throw error;
  }
  await updateProfile(credential.user, { displayName });
};
```

`signIn`, `signInWithGoogle`, `signOut` unchanged. A rejection of the FIRST `getDoc` (existing
profile, offline) behaves as today (the callback rejects, `loading` stays true): that is spec 27's
`syncUserDocument` / `authError`.

Cases the listener handles this way, on purpose:
- **The transaction commits, the re-read `getDoc(userRef)` rejects** (network gone a moment
  later). The re-read sits in the same `try`: the person sees `FIRST_ACCESS_ERROR` and is signed
  out although profile and categories exist. Kept: the next sign-in finds the profile and loads
  it without seeding, nothing is duplicated. Spec 27 replaces the sign-out.
- **The network drops between the first `getDoc` and the transaction** (email sign-up). Today the
  writes are queued by the cache; with `runTransaction` the transaction fails after the SDK's
  retries and the just-registered person is signed out with `FIRST_ACCESS_ERROR`. Accepted
  consequence of all-or-nothing seeding: the account exists, the next sign-in online seeds it.
  Spec 27 replaces the sign-out with its retry banner.
- **Seeding fails after an email sign-up**: `pendingSignUpRef` is cleared only on success, so the
  pending name is kept on purpose — the sign-in that follows in the same tab seeds with the typed
  name (`resolveFirstAccessProfile` still matches it on the email).

### 4.5 Rules — `firebase/firestore.rules` (final text)

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    function isAuthenticated() {
      return request.auth != null;
    }

    function isOwner(userId) {
      return isAuthenticated() && request.auth.uid == userId;
    }

    // An update may change anything except who owns the document: request.resource is the
    // whole document after the write, so a partial update that leaves userId alone keeps it.
    function ownerUnchanged() {
      return request.resource.data.userId == resource.data.userId;
    }

    // Users
    match /users/{userId} {
      // Owner only: the document holds the family profile, the ad-hoc shopping
      // list and the department overrides, and no flow reads another user's.
      allow read: if isOwner(userId);
      allow create: if isOwner(userId);
      allow update, delete: if isOwner(userId);
    }

    // Recipes
    match /recipes/{recipeId} {
      allow read: if isOwner(resource.data.userId);
      allow create: if isAuthenticated()
                    && request.resource.data.userId == request.auth.uid;
      allow update: if isOwner(resource.data.userId) && ownerUnchanged();
      allow delete: if isOwner(resource.data.userId);
    }

    // categories, cooking_sessions, cooking_history, meal_plans, pantry_items:
    // the same four lines as recipes (read / create / update with ownerUnchanged / delete).
  }
}
```

The five other blocks are written out in full in the file (no wildcard match). The `techniques`
block (`:39-45`) is removed. Comment above `users/{userId}` unchanged.

### 4.6 Recipe writers (`images`)

- `src/types/index.ts:236` → `/** @deprecated Never written since 2026-12 (recipe photos dropped); old documents may still carry it. */ images?: string[];`
  `:267` section title «Organization & Techniques» → «Organization»; `interface Technique`
  (`:281-292`) removed; `:384` comment «(categoryId, techniqueIds, images)» → «(categoryIds,
  techniqueIds)».
- `src/components/recipe/recipe-form.tsx:490` — line `images: recipe?.images || [],` removed.
- `buildRecipeDataFromPreview` (`src/lib/utils/ai-assistant-state.ts`, spec 04; de6e64a:
  `assistente-ai/page.tsx:390`) — `images: [],` removed.
- `buildPlannerRecipeData` (`src/lib/utils/meal-plan-slots.ts`, spec 09; de6e64a:
  `useMealPlanner.ts:647`) — `images: [],` removed.
- `e2e/support/backend.ts:131` `seedRecipe` — `images: [],` removed (the seed mirrors the form).
- Test fixtures that build a full `Recipe` with `images: []` (`ingredient-aggregator.test.ts`,
  `meal-plan-calories.test.ts`, `meal-plan-shuffle.test.ts`) keep compiling (optional field);
  they are not edited.

### 4.7 Storage and techniques wiring

- Deleted: `firebase/storage.rules`, `src/lib/firebase/storage.ts`.
- `firebase.json`: remove `"storage": { "rules": … }` (`:22-24`) and `emulators.storage` (`:32-34`).
- `package.json:10`: `"emulators": "firebase emulators:start --only auth,firestore"`.
- `.env.example:39`: remove `# FIREBASE_STORAGE_EMULATOR_HOST=127.0.0.1:9199`.
- `e2e/mirror-dump.mjs` and `e2e/mirror-load.mjs`: not touched (D64). `USER_OWNED_COLLECTIONS`
  keeps `'techniques'` (`:51`); the guide line that describes the dump names that list instead of
  the rules file (§ 9).
- The `firebase` package stays (its `firebase/storage` entry point is simply not imported).

### 4.8 E2E backend door — `e2e/support/backend.ts`

New exports (signatures final):

```ts
export type RestValue = string | number | boolean | null;

/** Email and password for an account that does not exist yet (sign-up through the form). */
export function newAccountCredentials(label: string): { email: string; password: string };

/** An Auth account with NO users/{uid} document: its first sign-in runs the first access. */
export async function createAuthOnlyUser(label: string, displayName: string): Promise<TestUser>;

/** The uid the Auth emulator gave an email (for an account created through the form). */
export async function uidOfEmail(email: string): Promise<string>;

/** Signs up through the real /register form (same hydration retry as signIn) and waits for /ricette. */
export async function registerThroughForm(
  page: Page,
  account: { email: string; password: string; displayName: string }
): Promise<void>;

/** Writes a document owned by the user (Admin SDK) with the given fields. @returns its id */
export async function seedOwnedDocument(
  user: TestUser,
  collectionName: string,
  fields: Record<string, unknown>
): Promise<string>;

/**
 * Writes AS the user through the Firestore REST API (so through the rules): PATCH, with an
 * update mask when `mask` is given (a partial update), without it a whole-document write
 * (or a create when the document does not exist). @returns the HTTP status (200 / 403)
 */
export async function writeStatusAs(
  user: TestUser,
  path: string,
  fields: Record<string, RestValue>,
  options?: { mask?: string[] }
): Promise<number>;

/** Deletes AS the user through the rules. @returns the HTTP status */
export async function deleteStatusAs(user: TestUser, path: string): Promise<number>;
```

`writeStatusAs` encodes `null` → `nullValue`, boolean → `booleanValue`, integer → `integerValue`
(string), other number → `doubleValue`, string → `stringValue`; the mask becomes
`updateMask.fieldPaths=<f>` query parameters. Same URL base as `readStatusAs` (`:154-161`).
`createTestUser` is unchanged (every other spec depends on it). `newAccountCredentials` reuses the
email pattern of `:48` and `FIXTURE_PASSWORD`.

### 4.9 Tour helper — `scripts/collaudo-finestre.mjs`

`openTourWindows` gains `afterSignIn?: (page: Page) => Promise<void>`: awaited after the click on
«Accedi» in place of the default `page.waitForURL(/\/ricette$/, { timeout: 60_000 })` (`:65`).
`signIn` takes it as a fifth parameter. Phase F2 passes
`page => page.getByText(FIRST_ACCESS_ERROR).waitFor({ timeout: 60_000 })`: a URL wait cannot
serve there, because `signIn` already sits on `/login` (`:55`) so a `/\/login$/` wait returns at
once, and the unconditional `page.goto(window.url)` (`:114`) would then cut the in-flight sign-in
(the login page leaves `/login` only once `user` is set, `login/page.tsx:18-22`). Second change:
for the first window, `openTourWindows` skips `page.goto(new URL(window.url, base))` when
`window.url` equals the page's current pathname. JSDoc of `openTourWindows` (`:83-94`) gains the
`afterSignIn` line. Spec 01's `prepareContext` option is used as is.

`e2e/run.mjs` env block (`:19-33`) gains `NEXT_PUBLIC_REGISTRATIONS_ENABLED: 'true'`: the /register
form exists only when that variable is not `'false'` (`config.ts:11`, `register/page.tsx:22`), and
`next build` reads `.env.local` for any key the process leaves unset, so the sign-up spec must not
depend on the owner's `.env.local`. Phases C2 and F start `next dev` with the same variable set to
`'true'` in its environment.

### 4.10 Indirect readers (same data read elsewhere)

| Reader | Reads | Effect |
|---|---|---|
| Every client update (`updateRecipe` `firestore.ts:125-132`, `updateCategory` `categories.ts:105-111`, `updateCookingSession` `cooking-sessions.ts:121-131`, `updatePantryItem`, `applyPantryBatch`, `addPantryItemAlias`, the plan updates of 06/08/09) | — | None writes `userId` (`grep -rn "userId" src/lib/firebase` → only creates and `where`). Re-measured by the whole E2E suite on the emulators (phase A). |
| `createCookingHistoryEntry` retry (`cooking-history.ts:68`, `setDoc` by session id) | whole-document write | `entryData` (`:59-65`) carries the same `userId` → allowed (AC2). |
| `header.tsx:50`, `PantryHero.tsx:55` | `user.displayName` | Now the typed name at sign-up (AC9). |
| `categorie/page.tsx`, `category-selector`, `suggest-category` (names of the user's categories), shuffle rules | categories with `isDefault` | New accounts: exactly 5, never 0-4, never 10. Accepted limit (same doctrine as decision 5): an existing account whose `users/{uid}` was removed from the console while its categories remain is seeded again at its next sign-in and ends with 10 defaults; the person deletes the extra ones from «Categorie». |
| `ProtectedRoute` (`protected-route.tsx:15-23`) | `loading`, `user` | Seed failure → `user` null, `loading` false → redirect to `/login` (AC8). |
| `e2e/mirror-dump.mjs` / `mirror-load.mjs` | collections list | Unchanged (D64): `techniques` is still dumped through the Admin SDK and loaded into the emulators, where no rule serves it — an inert leftover, like `subcategories`. |
| `README.md:1452` «Default Categories» | defaults | Unchanged list. |

---

## 5. Constraints and traps

- **Firestore deploy drift** (AGENTS.md:30): here this means the rules change is real only after
  `firebase deploy --only firestore:rules` (R1); the emulators read the repo file, production does not.
- **Never persist `undefined`** (CLAUDE.md Firebase; AGENTS.md:28, §2 :174-177): here this means
  `resolveFirstAccessProfile` maps every absent value to `null`; the pure test asserts it.
- **`users/{uid}` owner-only** (CLAUDE.md:95): here this means the transaction's `get` on the
  profile is allowed even when the document does not exist (the rule reads the path, not
  `resource`); nothing else reads another account's profile.
- **Reads of a missing owned document are refused, not empty** (rules read
  `resource.data.userId`; specs 08/09 rely on `permission-denied` = gone): here this means the
  seeding never `get`s a category document — only the profile.
- **A negative test alone never proves a guard** (WORKFLOW.md § 2 :183-186): here this means every
  403 in `firestore-rules.spec.ts` sits next to a 200 on the SAME document (owner partial update,
  owner delete, owner create in `categories`).
- **Assert on Firestore or HTTP, never on looks** (WORKFLOW.md § 2 :104-108; CLAUDE.md «Guided
  testing tooling»): here this means first-access specs assert `users/{uid}` and the category count
  through `db`, not the categories page.
- **`backend.ts` is the only door** (CLAUDE.md, WORKFLOW § 3): here this means REST writes, the
  Auth-only user and the uid lookup are helpers there; no spec builds an emulator URL.
- **`createTestUser` seeds `uid` on the profile or every page looks empty** (`backend.ts:38-44`):
  here this means `createAuthOnlyUser` writes NO profile on purpose and the test proves the app
  writes `uid` itself.
- **`cooking_history` is append-only analytics** (CLAUDE.md «Cooking data»): here this means
  update stays allowed (the idempotent retry is a `setDoc` on an existing id), only with the same
  owner. Specs 21-23 that rewrite `finalizeCooking`: any `set` on an existing owned document must
  carry the same `userId`.
- **Subcategories precedent** (CLAUDE.md:112): here this means `techniques` and `images` are
  removed from code and rules, never migrated; leftovers are inert.
- **Destructive confirmations use `ConfirmDialog`; feedback uses `react-hot-toast`** (CLAUDE.md
  «Confirmations and touch»): here this means the seeding failure is a `toast.error`, no dialog.
- **Labels of the series never enter code, comments or test names** (series rule): here this means
  no D-number or defect id in `firestore.rules` comments or test titles.
- **WORKFLOW § 3 ≤ 12,000 characters**: here this means the Storage lines are shortened, not
  expanded.
- **The mirror scripts are the owner's, outside this spec** (D64): here this means the comment
  «keep aligned with the collections in firebase/firestore.rules» (`mirror-dump.mjs:47`) stays
  literally behind by one entry (`techniques`); nobody «realigns» it in this session, and the guide
  describes the dump by its own list.

---

## 6. Tests

Every test below has the mutation that turns it red. All test titles are English, no series labels.

### 6.1 Jest, pure — `src/lib/utils/first-access.test.ts` (new)

| Test | Assertion | Mutation → red |
|---|---|---|
| `resolveFirstAccessProfile prefers the name typed at sign-up` | identity `displayName: null`, pending same email (different case, spaces) → `displayName: 'Giulia Fenicottero'` | return `identity.displayName` |
| `resolveFirstAccessProfile ignores a pending sign-up of another email` | → identity's name | drop `sameEmail` |
| `resolveFirstAccessProfile never returns undefined` | `photoURL: undefined`, `email: null` → all four values `!== undefined` | drop `?? null` on `photoURL` |
| `resolveFirstAccessProfile falls back when the typed name is blank` | pending `'   '` → identity's name | drop `.trim()` (→ `'   '`) |
| `buildFirstAccessDocuments builds the profile and one owned default per category` | user keys exactly `uid,email,displayName,photoURL,familyProfile,createdAt,updatedAt`, `familyProfile: null`; 5 categories with `userId`, `isDefault: true`, stamp | `familyProfile` omitted; `isDefault` dropped; `userId` from a wrong field |

### 6.2 Jest, Firestore module — `src/lib/firebase/user-profile.test.ts` (new)

`jest.mock('firebase/firestore')` (fake `runTransaction` calling the callback with `{ get, set }`,
`doc`, `collection`, `serverTimestamp`), `jest.mock('./config', () => ({ db: {} }))`.

| Test | Assertion | Mutation → red |
|---|---|---|
| `seedFirstAccess writes the profile and five categories in one transaction` | profile missing → resolves `true`; `transaction.set` ×6 (first `users/u1`, then 5 distinct `categories/*`); `setDoc`/`addDoc` never called | categories with `addDoc` after the transaction; profile with `setDoc` outside it |
| `seedFirstAccess writes nothing when the profile exists` | `get` → exists → resolves `false`, 0 `set` | drop the `exists()` check |

### 6.3 Jest, component — `src/lib/context/auth-context.test.tsx` (new)

Mocks: `firebase/auth` (`onAuthStateChanged` captures the listener and returns an unsubscribe;
`createUserWithEmailAndPassword`, `updateProfile`, `signOut`, `signInWithEmailAndPassword`,
`signInWithPopup`, `GoogleAuthProvider`), `firebase/firestore` (`doc`, `getDoc`),
`@/lib/firebase/config` (`{ auth: {}, db: {} }`), `@/lib/firebase/user-profile`
(`seedFirstAccess`), `react-hot-toast` (`toast.error`). A probe child renders `useAuth()`.

| Test | Scenario → assertion | Mutation → red |
|---|---|---|
| `should load an existing profile without seeding` | `getDoc` → exists `{uid:'u1', displayName:'Ornitorinco'}` → probe shows it, `loading` false, `seedFirstAccess` not called | always seed |
| `should ignore a profile read that finishes after a sign-out` | listener(X) with `getDoc` deferred; listener(null); resolve `getDoc` → probe user null, `loading` false | remove the `isCurrent()` check after the read |
| `should sign out with a message when the first access cannot be completed` | `getDoc` → missing, `seedFirstAccess` rejects → `toast.error(FIRST_ACCESS_ERROR, …)` and `signOut` called once | remove the `catch` (no sign-out, rejection) or skip `signOut` |
| `should seed the name typed at sign-up even before the auth profile carries it` | `createUserWithEmailAndPassword` mock fires the listener with `{uid:'u2', email, displayName: null}` then resolves; `updateProfile` never resolves; `getDoc` → missing → `seedFirstAccess` called with `displayName: 'Giulia Fenicottero'` | pass `null` as pending (or set the ref after `createUserWithEmailAndPassword`) |

### 6.4 Jest, tests owned by earlier specs (one assertion added each)

- 04's `buildRecipeDataFromPreview writes presumed servings, unique ids, no empty seasons, no undefined`
  (`src/lib/utils/ai-assistant-state.test.ts`) + `expect(data).not.toHaveProperty('images')` —
  mutation: re-add `images: []` → red.
- 09's `buildPlannerRecipeData` test «should default servings to 4 when missing or 0»
  (`meal-plan-slots.test.ts`) + the same assertion — same mutation.

### 6.5 E2E — `e2e/firestore-rules.spec.ts` (new)

`owner = createTestUser('proprietario')`, `intruder = createTestUser('intruso')`. In `beforeAll`
one owned document per collection: `seedRecipe`, `seedPlanWithMondayLunch`, `seedPantryItem`, and
`seedOwnedDocument` for `categories` (`{ name: 'Fenicotteri', order: 9, isDefault: false }`),
`cooking_sessions` (`{ recipeId, recipeTitle: 'Risotto fenicottero', servings: 2,
checkedIngredients: [], checkedSteps: [] }`), `cooking_history` (`{ recipeId, recipeTitle:
'Risotto fenicottero', servings: 2, completedAt: Timestamp.now() }`). Table
`[collection, docId, editableField]`: recipes/`title`, categories/`name`,
cooking_sessions/`recipeTitle`, cooking_history/`recipeTitle`, meal_plans/`season`,
pantry_items/`notes`.

| Test | Assertion | Mutation → red |
|---|---|---|
| `should refuse an owner moving a ${collection} document to another account` (×6, one per row) | owner PATCH `{[field]: 'ornitorinco'}` mask `[field]` → 200; owner PATCH `{userId: intruder.uid}` mask `['userId']` → 403; intruder PATCH `{[field]: 'x'}` → 403; Admin read: `userId === owner.uid`, field `'ornitorinco'` | remove `&& ownerUnchanged()` from that collection's update line |
| `should let the owner rewrite a whole document only with the same owner` | cooking_history doc: owner PATCH no mask `{userId: owner.uid, recipeId, recipeTitle: 'Fenicottero bis', servings: 2}` → 200; owner PATCH no mask without `userId` → 403 | `allow update: if false` on cooking_history (append-only misread) → first 200 fails |
| `should keep delete owner-only` | on a fresh `seedOwnedDocument` category: intruder DELETE → 403, owner DELETE → 200, Admin: gone | `allow update, delete: if isOwner(...) && ownerUnchanged()` (combined line) → owner 403 |
| `should refuse every read and write to techniques` | owner PATCH `techniques/<new>` `{userId: owner.uid, title: 'x'}` → 403; `seedOwnedDocument(owner, 'techniques', { title: 'Fenicottero' })` then `readStatusAs(owner, 'techniques/<that id>')` → 403; controls: owner PATCH `categories/<new>` `{userId: owner.uid, name: 'Ornitorinco', order: 10, isDefault: false}` → 200 and `readStatusAs(owner, 'categories/<that id>')` → 200 | keep the techniques block |

### 6.6 E2E — `e2e/first-access.spec.ts` (new)

| Test | Assertion | Mutation → red |
|---|---|---|
| `should create the profile with the typed name and five default categories at sign-up` | `newAccountCredentials('registrazione')`; `registerThroughForm(page, { …, displayName: 'Giulia Fenicottero' })`; `uid = uidOfEmail(email)`; `expect.poll` profile exists; `users/{uid}`: `uid === uid`, `displayName === 'Giulia Fenicottero'`, `familyProfile === null`; categories `where userId == uid` → exactly 5, all `isDefault === true`, names (sorted) = the five literals `Antipasti, Contorni, Dolci, Primi piatti, Secondi piatti`, written in the spec with a comment pointing to `categories.ts:47-53` (importing `DEFAULT_CATEGORIES` would pull `./config` and the client SDK into the Playwright process) | seeding removed (0); seeding run twice outside the guard (10); `uid` dropped from the profile |
| `should seed an account that signs in without a profile` | `createAuthOnlyUser('senza-profilo', 'Ornitorinco Rossi')`; `signIn`; poll: profile with `displayName === 'Ornitorinco Rossi'`, 5 default categories | seeding only inside `signUp` (not in the listener) |

The intermittent name race itself cannot be forced on the emulators (local `getDoc` vs
`updateProfile` ordering is not controllable): it is proven by the component test in 6.3.

### 6.7 E2E — `e2e/auth-recipes.spec.ts` (changed)

`should save a recipe created from the form and show it on its page` (`:41-68`) + `expect(saved).not.toHaveProperty('images')`
— mutation: restore `images: recipe?.images || []` in the form → red.

### 6.8 Not tested by design

Storage removal (deleted files, `firebase.json`, script) has no runtime behavior to assert: closed
by phase B commands and owner step R3.

---

## 7. Guided verification

Emulators via `npx firebase emulators:exec --only auth,firestore --project demo-<name>` for
scripted phases; `npm run emulators` + `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true npm run dev` for
C2 and F. Fixtures invented (decoy words *fenicottero*, *ornitorinco*), created by a throwaway
script in `e2e/scratch/` through `backend.ts`. No mirror of the real account: the change touches
ownership on write and first access, which synthetic accounts exercise completely; real documents
all carry `userId` by construction (the create rule requires it).

- **A — Invarianza.** Expected: `npm run test` green; `npm run test:e2e` whole run green: the whole
  suite as specs 01-12 left it (recipe edit, plan check, pantry deduction with the
  `cooking_history` write, AI guards) now running on the new rules.
- **B — Cambio di contesto.** Expected: `git grep -n "firebase/storage\|uploadRecipeImage\|storage\.rules\|match /techniques\|interface Technique\|easy user deletion" -- . ':!package-lock.json' ':!doc/evoluzioni'` →
  only the `guided-testing.md` record line of this test (`package-lock.json` keeps
  `@firebase/storage`, pulled in by the `firebase` package that stays; `doc/evoluzioni` holds the
  series' specs, this one included); `npm run emulators` starts Auth and
  Firestore only (no `:9199`); `npx tsc --noEmit` and `npx next build --webpack` green; the
  emulator serves the new rules (owner PATCH `userId` → 403 in D).
- **C — Comportamento nuovo.** C1 Expected: `e2e/first-access.spec.ts` green (typed name, 5
  defaults, Auth-only account seeded). C2 (scratch, dev server): Auth-only user «Fenicottero
  Interrotto»; Playwright context with `page.route('**/documents:commit', r => r.abort())`; sign
  in. Expected: toast text = `FIRST_ACCESS_ERROR`; URL `/login`; Admin: no `users/{uid}`, 0
  categories for the uid. Unroute, sign in again. Expected: profile + exactly 5 categories. The
  route is a fact of the installed SDK (`firebase` 10.14.1 → `@firebase/firestore` 4.7.3,
  `dist/index.esm2017.js`: `Commit: "commit"` / `BatchGetDocuments: "batchGet"` mapped to REST,
  URL `${base}/v1/${databasePath}:${rpc}` → `…/documents:commit`): a transaction reads through
  `…/documents:batchGet` and commits through `…/documents:commit`, while ordinary writes travel on
  the Write channel and are not affected. The script's first assertion — at least one aborted
  request — guards the route against a future SDK upgrade.
- **D — Sotto la UI.** Expected: `e2e/firestore-rules.spec.ts` green: 6 × (200 / 403 / 403,
  unchanged owner), whole-document 200/403, delete 403/200, techniques 403 with the categories
  200 control.
- **E — Casi negativi.** Scratch script, every refusal next to its control on the same collection.
  Expected: a PATCH without a token on the owner's recipe → 403; the intruder's whole-document
  rewrite of the owner's recipe with `userId: intruder.uid` → 403; the intruder's create of
  `recipes/<new>` with `userId: owner.uid` (a document planted in another account) → 403, and the
  same create with the intruder's own `userId` → 200 (control); the owner's PATCH of `userId` to a
  uid that does not exist → 403. Admin read after all of it: the owner's recipe is deep-equal to
  the one read before the phase.
- **F — Giro guidato** (windows opened by the assistant with `scripts/collaudo-finestre.mjs`,
  never clicks or credentials dictated; one item per message):
  1. Auth-only fixture «Ornitorinco Fenicottero», window on `/categorie` at 1600×1000. Must
     show: header «Ciao, Ornitorinco Fenicottero», five categories Primi piatti, Secondi piatti,
     Contorni, Dolci, Antipasti. Bug: email in the header, fewer or duplicated categories.
  2. Second Auth-only fixture, `openTourWindows({ …, windows: [{ url: '/login' }], prepareContext:
     abort commit, afterSignIn: page => page.getByText(FIRST_ACCESS_ERROR).waitFor({ timeout: 60_000 }) })`
     (the window URL equals the sign-in page, so no navigation follows the sign-in).
     Must show: the toast «Account creato, ma non siamo riusciti a preparare il tuo ricettario.
     Accedi di nuovo per completarlo.» for ~8 s, then the login form. Bug: blank page, endless
     loader, English text. If missed, the assistant reopens it with the same call: the aborted
     commit fails the seeding again and the toast shows again.
  Not covered by the tour: the Google sign-in popup (no scriptable OAuth; same listener branch as
  item 1), production Storage (owner step R3).
- **G — Ripristino.** Expected: `--chiudi`, scratch script and fixtures deleted, emulators and dev
  server stopped, `node ~/.claude/processi-collaudo.mjs` → 0; one line in CLAUDE.md «Guided tests
  closed» (the block's oldest line removed, § 9), full record in `doc/guide/guided-testing.md`.

---

## 8. Rollout

Order: the code and the rules are compatible in both directions (no client writes `userId` on
update; the seeding transaction works with old and new rules). Deploy the rules right after the
merge to `main` (R1), then the console checks.

Owner steps (one per line, in this order, expected outcome):
- **R1** — `firebase deploy --only firestore:rules`, right after the merge. Expected: «released
  rules firebase/firestore.rules».
- **R2** — Firestore → Rules tab. Expected: `function ownerUnchanged()` present, no `match
  /techniques`.
- **R3** — Firebase console → Storage. Expected: «Get started» (no bucket) → nothing to do. If a
  bucket exists: Files → no `recipes/` folder (no upload was ever possible from the app); Rules →
  replace with `rules_version = '2'; service firebase.storage { match /b/{bucket}/o { match /{allPaths=**} { allow read, write: if false; } } }`
  → Publish. Expected: the Rules tab shows `if false`.
- **R4** — Firebase console → Firestore → Data: look for a `techniques` collection. Expected:
  absent. If present: leave it (inert, like `subcategories`) and note the count in the record.

No index change, no environment variable added or removed (`NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
stays), no Vercel setting.

Closing measure: E2E rules pair green on the emulators (same file as deployed) + R2 seen by the
owner.

---

## 9. Documentation

| Document | Change | Estimate |
|---|---|---|
| CLAUDE.md — outside the two capped blocks | Tech stack `:52` «Firebase Auth, Firestore, Firebase Storage;» → «Firebase Auth, Firestore;» (−18); commands `:220` «Auth/Firestore/Storage» → «Auth/Firestore» (−8); «Firebase» section (`:91-96`, after the bullets specs 06 and 12 add there), two new bullets (no existing bullet covers rules on update or first access): «Updates never change `userId` (`ownerUnchanged()` in `firebase/firestore.rules`): a whole-document `set` on an existing owned doc carries the same `userId`» (+158) and «First access: `seedFirstAccess()` (`lib/firebase/user-profile.ts`) writes `users/{uid}` and the default categories in ONE transaction guarded by the profile's existence; never seed outside it» (+194). Database Collections: unchanged (techniques never listed). | net +326 (≤ 450) |
| CLAUDE.md — «Recent Changes» | This spec's dated entry (about 600 characters: owner can no longer move a document to another account, first access in one transaction with the typed name, Storage layer and techniques rule removed, README limits) REPLACES the entry the previous spec left, which goes to `git log`; nothing is summed. | the session measures new entry − replaced entry |
| CLAUDE.md — «Guided tests closed» | One line for this guided test added (about 170 characters); the oldest line of the block removed, so it keeps the latest 8 (the full record stays in `doc/guide/guided-testing.md`). | ≈ 0 |
| AGENTS.md | Quick Reference row `:30` «Firestore deploy drift» rewritten (fix cell gains «Storage is no longer deployed from the repo: no `storage` key in `firebase.json`», +90). Quick Reference, new row «Rules: `userId` is immutable on update» — new row: no existing row covers it; symptom: a `set()`/`tx.set` without merge on an existing owned doc, or one that changes `userId`, returns `permission-denied`; fix: carry the same `userId` or use `update` (+300). §2 paragraph `:189` «User Profile Extensions» rewritten: it gains first access (`seedFirstAccess`, one transaction guarded by the profile, random category ids, why not deterministic ids) (+330). | net +720 |
| WORKFLOW.md § 3 (ceiling 12,000) | `:247-248` → «starts Auth (`:9099`), Firestore (`:8080`), UI on `:4000`»; `:250` → «(`src/lib/firebase/config.ts`)»; the `Browser tests:` line `:240`, starting from the text spec 11 leaves, rewritten with the measured whole-run time and the count +11 (9 in `firestore-rules.spec.ts`, 2 in `first-access.spec.ts`). | net −60 |
| doc/guide/guided-testing.md | `:10-11` drop Storage `:9199`; `:13-14` «`config.ts` connects to the emulators»; `:87` «no writes to Auth or Storage» → «no writes to Auth»; `:105-108` «the collections of `firebase/firestore.rules` (currently … — realign if new ones appear)» → «the collections of `USER_OWNED_COLLECTIONS` in `e2e/mirror-dump.mjs` (currently `recipes`, `categories`, `techniques`, `cooking_sessions`, `cooking_history`, `meal_plans`, `pantry_items`; `techniques` has had no rule since 2026-12: any document it dumps is an inert leftover, like `subcategories`)»; `:118-120` Images paragraph → «`recipe.images` is a dropped field: old documents may carry production URLs, nothing reads them»; pieces list: the new helpers (`writeStatusAs`, `deleteStatusAs`, `createAuthOnlyUser`, `registerThroughForm`) and `openTourWindows`'s `afterSignIn`; trap «a transaction's commit can be failed on purpose with `page.route('**/documents:commit')` (REST commit of `@firebase/firestore` 4.7.3; ordinary writes use the Write channel)»; full record of this guided test. | net +1,100 |
| README.md | `:676` → «Clear data ownership: every document carries its owner and the rules never let it change»; `:683-684` and `:1503-1512` rule snippets with `ownerUnchanged()` and update/delete split; new «Limits» bullets after `:676`: no in-app account deletion (an account removed from the Firebase console leaves its documents, removable only from the console or the Admin SDK); logging out leaves this device's per-account shopping list for weeks without a plan and the view mode in browser storage; `:940` «Auth/Firestore emulators». | net +550 |
| Draft Release Temp.md | Rewrite `:236` (Storage rules entry) to its final state: «Removed the unused recipe photo storage and its access rules: the app no longer accepts file uploads». Security: «Tightened database rules so a recipe, category, plan, pantry item or cooking record can never be moved to another account». Bug Fixes: «Fixed new accounts that could end up without their default categories, or without the name typed at sign-up, when the first sign-in was interrupted». | net +290 |
| DESIGN.md, SETUP.md, doc/guide/pantry-matching.md | Unchanged (SETUP's Firebase Hosting option → spec 34). | 0 |
| Code comments | `auth-context.tsx` docblock `:20-39` and `signUp` doc `:116-130`; `categories.ts:22`; `types/index.ts:236`, `:267`, `:384`; `firestore.rules` `ownerUnchanged` comment; `seedFirstAccess` JSDoc with the CHECKLIST moved from `auth-context.tsx:95-97`. | n/a |

---

## 10. Out of scope

| Item | Heir |
|---|---|
| First `getDoc(users/{uid})` failing offline leaves `loading` true; `authError` / `retryAuthSync`; server-certified reads in `auth-context` | **27** offline-certified-reads (it replaces this spec's seed-failure sign-out with its retry banner) |
| Startup waiting on `users/{uid}`, repeated reads of the profile | **31** startup-reads-performance |
| Default category colors off-palette | **17** categories-seasons-filters |
| `tags`, `techniqueIds`, `difficulty` written and never read; difficulty default alignment (D15) | **15** recipe-form-state |
| Raw English Firebase errors on the auth form; loader during auth start | **32** app-shell |
| The three dead functions of G1-firebase-12 (`getLatestMealPlan`, `toggleIngredientChecked`, `toggleStepChecked`) and the rest of the dead-code package; `getMealPlan` is live (08, 09, 22, 29 call it) and the elision skips it | elision (after 34) |
| `firebase.json` `hosting` block and SETUP.md's Firebase Hosting option; the other stale README sections | **34** docs-tests-alignment (README `:676` closed here: 34 drops G3-g3-account-deletion-lifecycle-3) |
| `finalizeCooking` rewritten with transactions: any `set` on an existing owned doc keeps `userId` | **21** pantry-stock-transactions (constraint, § 5) |
| Who may sign up (Auth console sign-up open) and AI access | **14** ai-route-access |
| Clearing the offline check log at logout, if ever wanted | **29** shopping-offline-check-log |
| Recipe photos as a feature | next planning session, area «redesign» (D14 closes it for now) |

---

## 11. Contracts and files

**Created**:
- `resolveFirstAccessProfile(identity: FirstAccessIdentity, pending: PendingSignUp | null): FirstAccessProfile`,
  `buildFirstAccessDocuments<S>(profile, defaults: readonly DefaultCategorySeed[], stamp: S)`,
  types `FirstAccessIdentity`, `PendingSignUp`, `FirstAccessProfile`, `DefaultCategorySeed`,
  constant `FIRST_ACCESS_ERROR` — `src/lib/utils/first-access.ts`.
- `seedFirstAccess(profile: FirstAccessProfile): Promise<boolean>` — `src/lib/firebase/user-profile.ts`
  (the only door for first-access writes; 27's `syncUserDocument` calls it).
- Rules function `ownerUnchanged()` — `firebase/firestore.rules` (every future owned collection
  uses it on update).
- `e2e/support/backend.ts`: `RestValue`, `newAccountCredentials`, `createAuthOnlyUser`,
  `uidOfEmail`, `registerThroughForm`, `seedOwnedDocument`, `writeStatusAs`, `deleteStatusAs`.
- `openTourWindows({ …, afterSignIn?: (page: Page) => Promise<void> })` — `scripts/collaudo-finestre.mjs`
  (awaited after the sign-in click instead of the `/ricette` URL wait; the first window is not
  navigated again when its `url` equals the current path).

**Removed** (no longer exist after this spec):
- `ensureUserProfileDocument` — `src/lib/firebase/user-profile.ts`. Spec 30 must read «the only
  writer of `familyProfile: null` at creation is `buildFirstAccessDocuments` via `seedFirstAccess`»
  (its spec still calls `ensureUserProfileDocument` existing and unchanged).
- `initializeDefaultCategories` — `src/lib/firebase/categories.ts` (27 calls `seedFirstAccess`).
- `uploadRecipeImage` and the whole `src/lib/firebase/storage.ts`.
- `interface Technique` — `src/types/index.ts`.
- Rules: the `match /techniques/{techniqueId}` block of `firebase/firestore.rules`; the file
  `firebase/storage.rules`.

**Used:** `buildRecipeDataFromPreview` (04, `src/lib/utils/ai-assistant-state.ts`) and
`buildPlannerRecipeData` (09, `src/lib/utils/meal-plan-slots.ts`) — `images` line removed, signatures
unchanged; `openTourWindows({ prepareContext })` (01, `scripts/collaudo-finestre.mjs`). This spec keeps its own failure path (message + sign-out, § 3
decision 6); spec 27, later in the series, builds its listener on this one and replaces that
sign-out (§ 10).

**Explicit change to an earlier adopted point of the planning session:** «Primo accesso:
initializeDefaultCategories scrive PRIMA del profilo, con setDoc su id `${uid}_default_${order}`»
is replaced. `initializeDefaultCategories` no longer exists; 27 calls `seedFirstAccess` instead.
Reason in § 3 decision 4 (pre-creatable ids would block a victim's first access; categories before
the profile is still not atomic). It was not a shared contract, so no signature 27 relies
on changes.

**Constraint handed to later specs:** with `ownerUnchanged()`, a `set` without merge (`setDoc`,
`tx.set`, `batch.set`) on an EXISTING owned document must include the unchanged `userId`; a create
is unaffected. Specs 21, 22, 23 (cooking/pantry/plan transactions) and the next session (Batch
Cooking, flour blends) inherit it.

**Files touched:**
- Rules/config: `firebase/firestore.rules`, `firebase/storage.rules` (deleted), `firebase.json`,
  `package.json`, `.env.example`.
- Source: `src/lib/utils/first-access.ts` (new), `src/lib/firebase/user-profile.ts`,
  `src/lib/firebase/categories.ts`, `src/lib/firebase/storage.ts` (deleted),
  `src/lib/context/auth-context.tsx`, `src/types/index.ts`, `src/components/recipe/recipe-form.tsx`,
  `src/lib/utils/ai-assistant-state.ts` (04's), `src/lib/utils/meal-plan-slots.ts` (09's).
- Tests: `src/lib/utils/first-access.test.ts` (new), `src/lib/firebase/user-profile.test.ts` (new),
  `src/lib/context/auth-context.test.tsx` (new), `src/lib/utils/ai-assistant-state.test.ts`,
  `src/lib/utils/meal-plan-slots.test.ts`, `e2e/firestore-rules.spec.ts` (new),
  `e2e/first-access.spec.ts` (new), `e2e/auth-recipes.spec.ts`, `e2e/support/backend.ts`.
- Tooling: `e2e/run.mjs` (`NEXT_PUBLIC_REGISTRATIONS_ENABLED: 'true'`),
  `scripts/collaudo-finestre.mjs`. Not touched: `e2e/mirror-dump.mjs`, `e2e/mirror-load.mjs` (D64).
- Docs: `CLAUDE.md`, `AGENTS.md`, `WORKFLOW.md` (§ 3), `doc/guide/guided-testing.md`, `README.md`,
  `Draft Release Temp.md`.

---

## 12. Size and model

**M** — one area (Firebase ownership and first access), 13 defects, mostly small edits plus two new
E2E files, three new Jest files and a rules deploy; no data migration.
**Opus 5.5 · medium**: security (the critical ownership-transfer rule), a contract other specs
inherit (`ownerUnchanged()` constraint, `seedFirstAccess` used by 27) and an explicit override of an
earlier adopted choice. Medium is enough: every criterion is closed by a test whose mutation is
named; no step needs open-ended judgement.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **M**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/13-firestore-rules-first-access.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/13-firestore-rules-first-access.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 13 nella tabella dell'indice passano a «implemented <data>»
```
