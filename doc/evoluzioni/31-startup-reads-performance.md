# 31 — Startup and repeated reads

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 04, 06, 07, 08, 09, 13, 15, 17, 22, 25, 27, 28, 29, 30 · **Size**: M · **Model**: Opus 5.5 · medium

Line numbers: commit de6e64a, 2026-12-10. This spec runs after 01-30 and
starts from the code they leave; where an earlier spec rewrote a line, the line is named here by its
de6e64a number AND by the function, so the implementer finds it by name.

Starting point inherited from earlier specs (from their specs, not yet in the repo):
- **13** first access = `seedFirstAccess(profile)` (one transaction, `src/lib/firebase/user-profile.ts`),
  `resolveFirstAccessProfile(identity, pending)` and `PendingSignUp` / `FirstAccessProfile`
  (`src/lib/utils/first-access.ts`), `pendingSignUpRef` in the auth context, `e2e/first-access.spec.ts`,
  `createAuthOnlyUser` in `e2e/support/backend.ts`.
- **27** the listener body is `syncUserDocument`; `readDoc`/`readQuery` (`src/lib/firebase/server-read.ts`);
  `AuthContextType` gains `authError` / `retryAuthSync`; `ProtectedRoute` shows a full-page
  `QueryStateBanner` on `authError`; `getUserProfile` reads through `readDoc`.
- **08** planner init no longer awaits `refreshSavedPlans` (called after `loadPlan`, non-fatal); chips
  open by id; `runWeekCreation` is the only creation door in `useMealPlanner`.
- **09** the saved-plans effect depends on `currentPlanId`, not `currentPlan` (its decision 12).
- **06/07** ad-hoc cache machinery on `['adHocShopping', uid]`; `adHocShoppingQueryKey(uid)` exported from
  `src/lib/hooks/useAddToAdHocShoppingList.ts`; `useAdHocGroupStatus(recipeId)`; `seedAdHocGroup` helper.
- **25** `cookingHistoryQueryKey` in `src/lib/utils/cooking-stats.ts`; **21/25** «Termina cottura»
  invalidates it. **30** `useFamilyProfile` exposes `status` from `queryView`.

## 1. The problem today

### G1-rq-perf-10 — cold start: every page waits for `getDoc(users/{uid})`, and the screen is blank meanwhile (medium)
- `src/lib/context/auth-context.tsx`, `AuthProvider`, listener `:74-111`. `:77` `await getDoc(userRef)`,
  then `:80` `setUser(userSnap.data() as User)` and only at `:110` `setLoading(false)`.
- `src/components/auth/protected-route.tsx:21-23` returns `null` while `loading`; `src/app/(dashboard)/layout.tsx:99-144`
  wraps Header, Sidebar, BottomNavigation, MoreSheet and Footer inside `ProtectedRoute`.
- Pages mount only after that read, and their queries need only `user.uid` (`enabled: !!user`,
  e.g. `src/lib/hooks/useRecipes.ts:44`). No persistent Firestore cache (`src/lib/firebase/config.ts:18`,
  plain `getFirestore`): the profile read always goes to the network.
- Concrete case: restored session, open `/ricette` → blank screen for the profile round-trip, then the
  page mounts and `getUserRecipes` starts: two serial round-trips before the first recipe, no shell, no
  loader. With 27 the same holds (`syncUserDocument` awaits `readDoc` before `setUser`, then
  `setLoading(false)` in `finally`).
- The context's `user` is used for `uid` everywhere and, beyond it, only for `email` and `displayName`
  (`src/components/layout/header.tsx:50`, `src/components/pantry/PantryHero.tsx:55`,
  `src/app/(dashboard)/assistente-ai/page.tsx:81,235,294`): all three exist on the Firebase Auth user.

### G1-rq-perf-11 — the same `users/{uid}` document is read under 3-4 keys (low)
- `src/lib/firebase/shopping-adhoc.ts:18-21` `getAdHocShoppingList` and
  `src/lib/firebase/department-overrides.ts:12-15` `getDepartmentOverrides` both call `getUserProfile`
  (`src/lib/firebase/user-profile.ts:6-15`, one `getDoc`); `src/lib/hooks/useFamilyProfile.ts:38-41` too.
- Keys: `['adHocShopping', uid]` (`useShoppingList.ts:205-212`), `['departmentOverrides', uid]`
  (`useDepartmentOverrides.ts:33-37`), `['familyProfile', uid]` (`useFamilyProfile.ts:28-42`). The auth
  context has just read the whole document (`auth-context.tsx:77-80`) and none of them reuses it.
- Concrete case: cold `/lista-spesa` → auth read, then the page mounts `useShoppingList` +
  `useDepartmentOverrides` → the same document again. Cold `/pianificatore` → auth read +
  `['familyProfile']`. Two reads of one document per cold visit.
- Firestore SDK fact (node_modules/@firebase/firestore/dist/index.esm2017.js:15516-15540,
  `__PRIVATE_eventManagerListen`): identical reads IN FLIGHT at the same moment share one watch target
  (`n.queries.get(i)` reuses the listener info). So the two page queries mounted in the same render cost
  one round-trip together; the auth read, which has already finished, does not share with them.

### G1-rq-perf-4 — planner start: cascade and double read of every saved plan (medium)
- `src/app/(dashboard)/pianificatore/page.tsx`, init `:125-152`: `Promise.all` (`:133-136`) already has the
  week's plan, then `:139` `await refreshSavedPlans` (`:119-122` → `getUserMealPlans`,
  `src/lib/firebase/meal-plans.ts:79-89`, every plan of the user, no limit), only then `loadPlan` (`:141-143`)
  and `setCategoriesLoading(false)` (`:147`); the render gate `:418-420` hides the whole page meanwhile.
  Then `loadPlan` changes `currentPlan` and the effect `:160-166` reads every plan again.
- After 08 the await is gone (cascade closed) but the double read stays: the init call plus the effect fired
  by the new plan id (09 keyed it on `currentPlanId`). With N saved plans: ≈ 2N document reads per planner
  open (N if the two calls happen to overlap and share the SDK target).

### G1-rq-perf-3 — every move in the planner re-reads every saved plan (low)
- Same effect `:160-166`, deps `[user, currentPlan]`; `applyPlan` (`src/lib/hooks/useMealPlanner.ts:134-137`)
  makes a new `currentPlan` on every slot write. `savedPlans` is read only by the setup step
  (`page.tsx:115-116`, chips `:469-500`).
- After 09 (deps on `currentPlanId`) slot edits no longer re-read; still re-reading: every week arrow,
  «Oggi», chip and copy (each changes the plan id, `handlePrevWeek`/`handleNextWeek`/`handleGoToToday`
  `:314-330`), and every return to the page (the list lives in component state, not in the query cache).
  The explicit refreshes after delete and copy (`:361`, `:395`) are the only ones the data needs.

### G1-rq-perf-12 — statistics read the whole cooking history on every visit past staleTime (low)
- `src/lib/firebase/cooking-history.ts:76-90` `getUserCookingHistory`: `where userId` + `orderBy completedAt`,
  no `limit`. Only caller `src/app/(dashboard)/statistiche/page.tsx:22-26` (global staleTime 2 min). The page
  shows the total (`:51`), the top 10 of `aggregateCookingHistoryByRecipe` and the last 8; the ranking needs
  every entry. Cost: one document read per completed cooking, per visit. Closed by the adopted decision
  «statistiche: lettura completa accettata» (§ 3), no code change.

### Handed by 04 and 17 — planner and assistant read categories with raw effects on every mount (low)
- `src/app/(dashboard)/pianificatore/page.tsx:133-137` (`getUserCategories` in the init's `Promise.all`, state
  `:86`) and `src/app/(dashboard)/assistente-ai/page.tsx:98-111` (mount effect, state `:64`, re-read after a
  save `:407-412`). 17 moves `/categorie`, the recipe list, form and selector onto `useCategories()`
  (`['categories', uid]`) and leaves these two here (17's spec :1125, 04's :978). Cost: one categories query per
  mount of either page, never shared with the cache the other pages fill.

---

## 2. Goal and acceptance criteria

Goal: the shell appears as soon as Firebase Auth knows the account; pages start their reads alongside the
profile read; `users/{uid}` is read once per start; the saved-plans list is read once and kept.

- **AC1** — Cold `/lista-spesa` with a restored session reads `users/{uid}` exactly once (one Listen target on
  that document). Proof: E2E `e2e/startup-reads.spec.ts` «should read the profile document once when the
  shopping list opens cold».
- **AC2** — After a sign-in typed in the login form, moving to the shopping list by the navigation reads
  `users/{uid}` no more than the one read of the sign-in. Proof: E2E «should not read the profile again after
  a typed sign-in».
- **AC3** — The planner reads the all-plans query once across: open, two «Settimana successiva», one
  «Settimana precedente», leaving for «Le mie ricette» and coming back by the navigation. Proof: E2E «should read the
  saved plans once while moving between weeks»; Jest page test «should read the saved plans once across week
  changes».
- **AC4** — A plan created (Genera / Crea manuale) or copied shows at once among the saved plans: after
  «Nuovo piano» the week reads «Questa settimana ha già un piano». Proof: E2E «should list a plan just created
  among the saved plans» (Firestore: one `meal_plans` document for the week; banner visible); Jest hook tests
  on the invalidation.
- **AC5** — With a restored session, the dashboard page mounts while the profile read is still in flight, and
  the header is rendered. Proof: Jest `auth-context.test.tsx` «should open the page while the profile of a
  restored session is being read».
- **AC6** — After a sign-in typed in this tab, the shell shows with a loader in the content area and the page
  mounts only once the profile is known. Proof: Jest «should hold the page after a typed sign-in until the
  profile is known».
- **AC7** — A restored session whose profile is missing: the page closes, the first access is seeded, the
  query cache is emptied, the page reopens. Proof: Jest «should close the page, seed and reopen it on empty
  caches when the profile is missing»; E2E «should seed a restored session whose profile was removed»
  (Firestore: profile recreated, 5 default categories).
- **AC8** — `user` is set once per auth event: an effect depending on `user` runs once per sign-in, also when
  the profile arrives. Proof: Jest «should not replace the user when the profile arrives».
- **AC9** — The three queries cut from `users/{uid}` do not read before the profile check settles and are
  served from the sign-in read. Proof: Jest `user-profile-queries.test.ts` (primer), hook tests in
  `useShoppingList.test.tsx`, `useFamilyProfile.test.tsx`, `useDepartmentOverrides.test.tsx`,
  `useAddToAdHocShoppingList.test.tsx` (each: reader not called while `profileStatus` is `'checking'`).
- **AC10** — The read counter of the suite parses Listen bodies (gets, queries, batched messages). Proof:
  `e2e/listen-targets.spec.ts` (browserless).
- **AC11** — Time to shell drops by at least one emulated round-trip; time to the first recipe does not grow.
  Proof: guided phase C2 (measured before and after, § 7).
- **AC12** — The planner and the assistant read categories through the shared `['categories', uid]` cache: open
  the planner, go to the assistant, come back → one categories query. Proof: E2E «should read the categories
  once across the planner and the assistant»; Jest page test «should read the categories through the shared
  cache».
- **AC13** — Signing out empties the query cache. Proof: Jest «should drop the cached data when the user signs
  out».
- **AC14** — On the startup error banner, «Esci» with unsaved Assistente AI work asks «Uscire dall'account?»
  first (D68); «Annulla» keeps the session; with nothing unsaved it signs out at once. Proof: Jest
  `protected-route.test.tsx` «should ask before signing out from the startup banner with unsaved assistant
  work» and 27's existing «Esci» case (flag `false`).

---

## 3. Decisions

Owner decisions that apply:
- **D8 (2026-12-10)** — order: «Prima l'assistente AI», poi i dati, poi sicurezza, poi il resto: this spec is
  «il resto», after every data and security spec, so it builds on their contracts.
- **D16 (2026-12-10)** — «Solo correggere il README»: no account deletion; a profile missing for an existing
  account happens only through the console (handled by AC7, never cleaned automatically).
- **D68 (2026-12-10)** — signing out with unsaved work in the Assistente AI asks for confirmation. 04 built it
  on the header's «Logout»; this spec opens pages before the profile check settles, so 27's startup banner
  «Esci» can now meet unsaved work and asks too (decision 13).

Adopted by the planner, reversible (the series index § 4, «Adopted by the planner (reversible)»,
2026-12-10):
- «la shell si disegna prima della lettura di users/{uid}» → § 4.3-4.5.
- «statistiche: lettura completa accettata» → G1-rq-perf-12 closed without code; AGENTS.md records it.
- A1 (2026-12-10): the app needs the network → no IndexedDB persistent cache as a speed-up
  (A3: no service worker either).

Adopted here, reversible:
1. **`user` is the Firebase Auth identity**, set once per auth event BEFORE the profile read
   (`resolveFirstAccessProfile(firebaseUser, pendingSignUpRef.current)`). Reason: pages need only the uid; the
   few display fields exist on the Auth user; one `setUser` per event keeps every `[user]` effect single.
2. **A restored session opens the page at once; a sign-in typed in this tab (or «Riprova») waits for the
   profile.** Reason: only a typed sign-in can be a first access (sign-up, first Google sign-in); waiting there
   keeps the guarantee that nothing reads categories before the defaults exist. A ref set by
   `signIn`/`signUp`/`signInWithGoogle` marks it; a reload clears it.
3. **A missing profile found with the page open closes it ('seeding'), seeds, empties the query cache
   (`queryClient.removeQueries()`) and reopens it.** Reason: pages that already read an account without
   default categories, including imperative readers (planner init, category selector), restart clean. Only
   accounts whose profile was removed in the console reach this path.
4. **No re-read of the profile after seeding.** Reason: `user` no longer comes from the document, and
   `seedFirstAccess` resolving means the profile exists. One read less at every first access.
5. **The three profile caches are primed from the sign-in read, not merged into one query.** Reason: 06/07
   built optimistic writes, write chains and rollback on `['adHocShopping', uid]`; a derived `select` cannot
   take `setQueryData`. Priming keeps each key, its queryFn and its invalidations as they are. Each query also
   waits for `profileStatus === 'ready'`, so it never races the sign-in read.
6. **Saved plans live in React Query (`['mealPlans', uid]`, global staleTime).** Reason: the list changes only
   on create, copy, replace and delete; the cache removes the id-change effect, the init call and the re-read on
   every return. `runWeekCreation`, `copyPlanToWeek`, the page's delete and the page's two «plan gone» paths
   (09) invalidate it. A plan created or deleted on another device shows in the chips and in the «Questa
   settimana ha già un piano» banner after staleTime (2 min) at most; correctness does not depend on the list:
   08's `runWeekCreation` re-reads the week on Firestore before creating.
7. **While the auth state is unknown (`loading`) `ProtectedRoute` keeps returning `null` in this spec; spec 32
   replaces that `null` with `AuthLoadingScreen`, loader «Apro il tuo ricettario»** (32 § 3, the same text as
   `ProfileGate`). Restoring a session is not local: before the first auth event Firebase Auth reloads the
   stored user over the network (`reloadAndSetCurrentUserOrClear` → `_reloadWithoutSaving`:
   `user.getIdToken()`, which refreshes a token older than an hour, then `getAccountInfo`, i.e.
   `accounts:lookup`; `node_modules/firebase/node_modules/@firebase/auth/dist/esm2017/index-68602d24.js:2712`,
   `:2758-2760`, `:1450-1454`). That blank exists today and lasts until 32 lands. Reason: this spec removes the
   profile round-trip that follows it; drawing the auth-wait state is 32's shell work (with the login and 404
   pages), not a read.
8. **The authError banner stays where 27 put it** (full page in `ProtectedRoute`). Reason: no change to 27's
   placement or to its «Riprova»; `ContentGate` has no error value. Its «Esci» gains D68's question
   (decision 13).
9. **The greeting uses the Auth display name.** Reason: it is the name typed at sign-up (`updateProfile`);
   13's `resolveFirstAccessProfile` covers the moment before `updateProfile` lands.
10. **Reads are measured as Listen targets on the wire** (§ 4.8). Reason: every client read opens one
    (`getDoc`/`getDocs` → `firestoreClientGet…ViaSnapshotListener`, index.esm2017.js:21148-21152,
    :21203-21206; channel `Listen`, :14462); a target is what the server bills per round.
11. **Signing out empties the query cache** (`queryClient.removeQueries()` in the `null` branch of the
    listener). Reason: the primer never overwrites, so a later sign-in of the same account in the same tab would
    otherwise keep the old session's entries, show them for a moment and read them again; emptying makes the
    sign-in read the one that fills them. At the first auth event without a user the cache is empty anyway.
12. **Planner and assistant read categories through 17's `useCategories()`** (`['categories', uid]`), no raw
    `getUserCategories` effect (handed by 04 and 17). Reason: one cached list shared with `/categorie`, the
    recipe list, form and selector; a return to either page within staleTime reads nothing; 17's
    `invalidateCategories` after every category write keeps it fresh, which also lets the assistant drop its
    own reload after a save.
13. **The startup banner's «Esci» reads `useAiAssistantHasUnsavedWork()` (04) and asks with 04's dialog**
    («Uscire dall'account?», same texts, confirm «Esci»). Reason: D68; 04 let that «Esci» call `signOut()`
    directly because the banner showed before any page had mounted. A restored session now mounts the page
    while the profile is read, so text typed in the assistant during a slow read that then fails is unsaved
    work when the banner appears (04 § 5: any sign-out control that can meet assistant work reads the flag).

Overturned: none. D22 → D46 concerns the recipe form, not this spec.

---

## 4. The solution

### 4.1 Data
No schema change, no new field, no migration. `users/{uid}`, `meal_plans`, `cooking_history` unchanged. No
rule, no index (`['mealPlans', uid]` uses `getUserMealPlans`, index `meal_plans (userId, weekStartDate DESC)`
already deployed).

### 4.2 Pure modules (code written and run)

Run in the planning session of 2026-12-10 (runner not in the repo; TypeScript transpiled with the repo's
`typescript`, `QueryClient` and `QueryObserver` from the repo's `@tanstack/query-core`): **10/10 checks
green**. Mutation run: primer that overwrites → «never overwrites» red; gate that opens on `checking` regardless →
table red.

**`src/lib/utils/auth-session.ts` (new)**
```ts
import type { FirstAccessProfile } from '@/lib/utils/first-access';

/**
 * Who is signed in, as Firebase Auth knows it. Set once per auth event, before the
 * profile document is read: pages need only the uid to start their own reads.
 */
export type AuthUser = FirstAccessProfile;

/**
 * Where the check of `users/{uid}` stands for the signed-in account.
 * - checking: the profile read is in flight
 * - seeding: the profile was missing; the first-access documents are being written
 * - ready: the profile exists (read, or just seeded)
 * - error: the read or the seeding failed (authError says why)
 */
export type ProfileStatus = 'checking' | 'seeding' | 'ready' | 'error';

/**
 * What the dashboard content area shows: the page, or a loader inside the shell.
 * An unreadable profile never reaches it: ProtectedRoute shows the authError banner first.
 */
export type ContentGate = 'open' | 'wait';

/**
 * Whether the page may render while the profile is still being checked.
 *
 * A session restored at start-up belongs to an account that already went through its
 * first access, so the page renders at once and its reads run alongside the profile
 * read. After a sign-in typed in this tab (or a retry) the account may be brand new:
 * the page waits, so nothing reads the categories before the defaults exist. A
 * missing profile found while the page is open (`seeding`) closes it again.
 */
export function resolveContentGate(status: ProfileStatus, waitForProfile: boolean): ContentGate {
  switch (status) {
    case 'ready':
      return 'open';
    case 'error':
    case 'seeding':
      return 'wait';
    case 'checking':
      return waitForProfile ? 'wait' : 'open';
  }
}
```

**`src/lib/utils/user-profile-queries.ts` (new)** — imports types only (no hook, no Firebase): no import
cycle with the auth context.
```ts
import type { QueryClient } from '@tanstack/react-query';
import type { AdHocShoppingRecipe, FamilyProfile, User } from '@/types';

/**
 * The React Query caches cut out of `users/{uid}`, and how each one is cut.
 *
 * The profile document carries three independent pieces of data, each with its own
 * query, staleTime and write path. They are filled from the read the auth context
 * already makes at sign-in (primeUserProfileQueries) instead of three more reads of
 * the same document. A later refetch (invalidation, staleTime) still reads Firestore
 * through each query's own queryFn, which cuts its piece with the SAME function below.
 *
 * CHECKLIST: a new query whose queryFn reads users/{uid} gets its key and its selector
 * here, is primed below, and is enabled only once profileStatus is 'ready'.
 */

export const adHocShoppingQueryKey = (uid: string) => ['adHocShopping', uid] as const;
export const departmentOverridesQueryKey = (uid: string) => ['departmentOverrides', uid] as const;
export const familyProfileQueryKey = (uid: string) => ['familyProfile', uid] as const;

/** "Voglio preparare questo" groups; never undefined. */
export function adHocListFromProfile(profile: User | null): AdHocShoppingRecipe[] {
  return profile?.adHocShoppingRecipes ?? [];
}

/** "Sposta in reparto…" overrides; never undefined. */
export function departmentOverridesFromProfile(profile: User | null): Record<string, string> {
  return profile?.ingredientDepartmentOverrides ?? {};
}

/** The saved family profile, or null. */
export function familyProfileFromProfile(profile: User | null): FamilyProfile | null {
  return profile?.familyProfile ?? null;
}

type PrimingClient = Pick<QueryClient, 'getQueryData' | 'setQueryData'>;

/**
 * Seeds the three caches from a profile just read, only where a cache is still empty:
 * data already there (a previous sign-in in this tab, an optimistic write in flight)
 * is never overwritten. The seeded entry counts as fetched now, so each query's own
 * staleTime decides when it reads again.
 *
 * @returns the keys it filled (for tests and logs)
 */
export function primeUserProfileQueries(
  client: PrimingClient,
  uid: string,
  profile: User
): Array<readonly [string, string]> {
  const entries: Array<[readonly [string, string], unknown]> = [
    [adHocShoppingQueryKey(uid), adHocListFromProfile(profile)],
    [departmentOverridesQueryKey(uid), departmentOverridesFromProfile(profile)],
    [familyProfileQueryKey(uid), familyProfileFromProfile(profile)],
  ];
  const primed: Array<readonly [string, string]> = [];
  for (const [key, value] of entries) {
    if (client.getQueryData(key) !== undefined) continue;
    client.setQueryData(key, value);
    primed.push(key);
  }
  return primed;
}
```
No earlier spec changes what these getters return (06 keeps `getAdHocShoppingList` reading through
`getUserProfile`, 06's spec § 4 :630; 30 keeps `useFamilyProfile`'s key, `enabled`, staleTime and
queryFn, 30's spec § 4 :468): the
getters and the primer cut each piece with the same selector (guarded by the getter tests in § 6.1).

Facts checked in that run: a `QueryObserver` created `enabled: false`, then enabled after priming, does NOT call
its queryFn (fresh data within staleTime) and reports `success`; `invalidateQueries` afterwards still calls
it once. Without priming the same mount reads once.

### 4.3 Auth context — `src/lib/context/auth-context.tsx` (on 13 + 27)

`AuthContextType` final:
```ts
interface AuthContextType {
  /** Firebase Auth identity; set before the profile is read. */
  user: AuthUser | null;
  /** True only until Firebase Auth reports the first state. */
  loading: boolean;
  profileStatus: ProfileStatus;
  contentGate: ContentGate;
  authError: Error | null;                 // 27
  retryAuthSync: () => Promise<void>;      // 27
  signUp: (email: string, password: string, displayName: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
}
```
Body (replaces 27's `syncUserDocument` and listener; 27's `online` auto-retry effect stays as is):
```tsx
const queryClient = useQueryClient();
const [user, setUser] = useState<AuthUser | null>(null);
const [loading, setLoading] = useState(true);
const [profileStatus, setProfileStatus] = useState<ProfileStatus>('checking');
const [waitForProfile, setWaitForProfile] = useState(false);
const [authError, setAuthError] = useState<Error | null>(null);
const pendingSignUpRef = useRef<PendingSignUp | null>(null);   // 13
const typedSignInRef = useRef(false);
const generationRef = useRef(0);
const activeRef = useRef(true);

// Reads users/{uid} (first access included) for an account whose `user` is already set.
const syncUserDocument = useCallback(async (firebaseUser: FirebaseUser, waitForPage: boolean): Promise<void> => {
  const current = ++generationRef.current;
  const isCurrent = () => activeRef.current && current === generationRef.current;
  setWaitForProfile(waitForPage);
  setProfileStatus('checking');
  setAuthError(null);
  try {
    const snapshot = await readDoc(doc(db, 'users', firebaseUser.uid));
    if (!isCurrent()) return;
    if (snapshot.exists()) {
      primeUserProfileQueries(queryClient, firebaseUser.uid, snapshot.data() as User);
      setProfileStatus('ready');
      return;
    }
    // First access. A page already open has read an account without its default
    // categories: 'seeding' closes it, the cache is emptied, 'ready' reopens it.
    setProfileStatus('seeding');
    await seedFirstAccess(resolveFirstAccessProfile(firebaseUser, pendingSignUpRef.current));
    if (!isCurrent()) return;
    pendingSignUpRef.current = null;
    queryClient.removeQueries();
    setProfileStatus('ready');
  } catch (error) {
    if (!isCurrent()) return;
    console.error('Profile sync failed:', error);
    setProfileStatus('error');
    setAuthError(error instanceof Error ? error : new Error(String(error)));
  }
}, [queryClient]);

useEffect(() => {
  activeRef.current = true;
  const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
    if (!firebaseUser) {
      ++generationRef.current;            // a sync still in flight for the old account writes nothing
      typedSignInRef.current = false;
      setUser(null);
      setAuthError(null);
      setProfileStatus('checking');
      setWaitForProfile(false);
      queryClient.removeQueries();        // the next sign-in fills the caches from its own read
      setLoading(false);
      return;
    }
    const typed = typedSignInRef.current;
    typedSignInRef.current = false;
    setUser(resolveFirstAccessProfile(firebaseUser, pendingSignUpRef.current));
    setLoading(false);
    void syncUserDocument(firebaseUser, typed);
  });
  return () => { activeRef.current = false; unsubscribe(); };
}, [syncUserDocument, queryClient]);

const retryAuthSync = useCallback(async () => {
  const current = auth.currentUser;
  if (current) await syncUserDocument(current, true);
}, [syncUserDocument]);

const contentGate = resolveContentGate(profileStatus, waitForProfile);
```
- `signIn`, `signInWithGoogle`: `typedSignInRef.current = true;` before the Firebase call; in a `catch`
  `typedSignInRef.current = false; throw error;`. `signUp` (13's body) sets it next to `pendingSignUpRef`
  and clears both in its existing `catch`.
- `signOut`: not touched; it keeps the body specs 15 and 29 leave (`clearRecipeDrafts(window.sessionStorage)`
  in its `try/catch`, then `clearShoppingCheckLogs()`, then `await firebaseSignOut(auth)`). The query cache
  is emptied by the listener's `null` branch above, which also covers a sign-out made in another tab.
- The state setters inside `syncUserDocument` before the first `await` are batched with `setUser` (React 18
  automatic batching): one render with `user` set and the right gate.
- Imports: `useQueryClient` from `@tanstack/react-query` (the provider wraps `AuthProvider`,
  `src/components/providers.tsx:36-37`); `resolveContentGate`, `AuthUser`, `ProfileStatus`, `ContentGate`;
  `primeUserProfileQueries`. `User` stays as the snapshot's type. Gone: 27's second `readDoc` after seeding,
  `setUser(snapshot.data())`, `setUser(null)` on error.
- Docblock (`:20-39`): «`user` = Firebase Auth identity, set at once; the profile is checked alongside (first
  access included); a restored session opens the page during the check, a typed sign-in waits; failure:
  authError + retryAuthSync».
- Case, sign-up in another tab: tab B gets the auth event as a restored session and opens its page during
  `checking`. B's profile read before tab A's seed commits → missing → `seeding`; 13's `seedFirstAccess` finds
  A's document and returns `false` without writing; B empties its cache and reopens on fresh reads. B's profile
  read after the commit but its categories read before it → B shows no categories until `['categories', uid]`
  is read again (next mount past staleTime, an invalidation, or a reload). Accepted: it needs a second tab of
  the app open during a sign-up, and it heals by itself.
- Case, seeding with the page open: `removeQueries()` drops the three profile caches too, so the reopened page
  reads `users/{uid}` again for them (one round-trip, the mounted queries share one target). Accepted: only a
  profile removed in the console reaches this path (D16).
- Case, same account signed out and in again in this tab: the `null` event emptied the cache (decision 11), so
  the sign-in read primes all three caches.

### 4.4 Components

**`src/components/auth/profile-gate.tsx` (new)**
```tsx
'use client';

import { ReactNode } from 'react';
import { useAuth } from '@/lib/hooks/useAuth';
import { EditorialLoader } from '@/components/ui/editorial-loader';

/** The dashboard content: the page, or a loader inside the shell while the profile decides. */
export function ProfileGate({ children }: { children: ReactNode }) {
  const { contentGate } = useAuth();
  if (contentGate === 'open') return <>{children}</>;
  return (
    <div className="flex justify-center py-16" role="status" aria-live="polite">
      <EditorialLoader label="Apro il tuo ricettario" compact />
    </div>
  );
}
```
**`src/components/auth/protected-route.tsx`** (on 27's file): the order stays 27's (`loading` → `null`;
`authError` → banner; `!user` → `null`; else children). With `user` set before the profile, the shell renders
at once. One change, in the banner's «Esci» (decision 13, D68); the two hooks sit at the top with 27's, before
any `return`:
```tsx
import { useAiAssistantHasUnsavedWork } from '@/lib/hooks/useAiAssistant';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

const hasUnsavedAssistantWork = useAiAssistantHasUnsavedWork();
const [confirmSignOut, setConfirmSignOut] = useState(false);
// …27's branches…
// A restored session mounts the page while the profile is read, so assistant work can exist here: «Esci» asks like the header's «Logout».
secondaryAction={
  <Button variant="ghost" className="h-11 lg:h-9"
    onClick={() => (hasUnsavedAssistantWork ? setConfirmSignOut(true) : void signOut())}>Esci</Button>
}
// …after the QueryStateBanner, inside the same wrapper div:
<ConfirmDialog
  open={confirmSignOut}
  onOpenChange={setConfirmSignOut}
  title="Uscire dall'account?"
  description="Le ricette generate e la conversazione non salvate dell'Assistente AI verranno eliminate."
  confirmLabel="Esci"
  onConfirm={async () => { setConfirmSignOut(false); await signOut(); }}
/>
```
Texts, labels and the default «Annulla» / `destructive` are 04's header dialog, copied word for word.

### 4.5 Layout — `src/app/(dashboard)/layout.tsx`
`:126-128`: `{children}` → `<ProfileGate>{children}</ProfileGate>` inside the `animate-fade-in` div. Shell
pieces (Header, Sidebar, BottomNavigation, MoreSheet, Footer, 24's timer provider, 28's NetworkIndicator) stay
outside the gate: none reads profile data (checked: `src/components/layout/*.tsx` use only `usePathname` and
`useAuth`).

### 4.6 Hooks

- **`src/lib/hooks/useShoppingList.ts`** (ad-hoc query, de6e64a `:205-212`): `const { user, profileStatus } =
  useAuth();` and `enabled: !!user && profileStatus === 'ready'`; key `adHocShoppingQueryKey(...)` (07's).
- **`src/lib/hooks/useAddToAdHocShoppingList.ts`**: `adHocShoppingQueryKey` is defined in
  `user-profile-queries.ts`; this file keeps `export { adHocShoppingQueryKey } from
  '@/lib/utils/user-profile-queries';` so 07/22/29 imports stay valid. `useAdHocGroupStatus`:
  `enabled: !!user && profileStatus === 'ready'`.
- **`src/lib/hooks/useDepartmentOverrides.ts`**: `departmentOverridesQueryKey` (`:9`) moves to
  `user-profile-queries.ts` and is re-exported here; `enabled: !!user && profileStatus === 'ready'` (`:36`).
- **`src/lib/hooks/useFamilyProfile.ts`**: key `familyProfileQueryKey(user?.uid ?? '')` (`:28`); queryFn
  `familyProfileFromProfile(await getUserProfile(user!.uid))` (`:38-41`); `enabled: !!user && profileStatus
  === 'ready'` (`:35`); 30's `status` expression passes the same `enabled` to `queryView`. staleTime 5 min kept.
- **`src/lib/firebase/shopping-adhoc.ts`** `getAdHocShoppingList` → `return adHocListFromProfile(await
  getUserProfile(userId));`. **`src/lib/firebase/department-overrides.ts`** `getDepartmentOverrides` →
  `return departmentOverridesFromProfile(await getUserProfile(userId));`. Signatures unchanged.
- **`src/lib/hooks/useSavedMealPlans.ts` (new)**
```ts
'use client';

import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/hooks/useAuth';
import { getUserMealPlans } from '@/lib/firebase/meal-plans';
import type { MealPlan } from '@/types';

/** Every plan of the user, newest week first: the planner's «Piani già salvati». */
export const savedMealPlansQueryKey = (uid: string) => ['mealPlans', uid] as const;

const NO_PLANS: MealPlan[] = [];

/**
 * The saved plans, read once and kept in the cache. Editing a slot or moving between
 * weeks does not change this list, so nothing reads it again then. Creating, copying,
 * replacing or deleting a plan invalidates savedMealPlansQueryKey (useMealPlanner and
 * the planner page do it).
 */
export function useSavedMealPlans(): { savedPlans: MealPlan[]; refreshSavedPlans: () => Promise<void> } {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { data } = useQuery({
    enabled: !!user,
    queryKey: savedMealPlansQueryKey(user?.uid ?? ''),
    queryFn: () => getUserMealPlans(user!.uid),
  });
  const refreshSavedPlans = useCallback(async () => {
    if (!user) return;
    await queryClient.invalidateQueries({ queryKey: savedMealPlansQueryKey(user.uid) });
  }, [user, queryClient]);
  return { savedPlans: data ?? NO_PLANS, refreshSavedPlans };
}
```
  `NO_PLANS` is a module constant so 08's `useMemo(..., [savedPlans])` does not recompute every render.
- **`src/lib/hooks/useMealPlanner.ts`**: new `const invalidateSavedPlans = useCallback(() => { if (!user)
  return; queryClient.invalidateQueries({ queryKey: savedMealPlansQueryKey(user.uid) }); }, [user,
  queryClient]);` next to `invalidateShoppingList` (`:153-156`). In `runWeekCreation` (08, wrapped by 28 in
  `runGuardedWrite(..., () => createOrReplace(), { onLateSettle })`) the call sits INSIDE `createOrReplace`,
  next to its `invalidateShoppingList()`, so a creation that settles late (`waiting-network`, then the
  network returns) invalidates too; 28's `onLateSettle` also calls it next to its own
  `invalidateShoppingList()`. In `copyPlanToWeek` (de6e64a `:263-277`) it follows `createMealPlan`.
  CHECKLIST comment gains «(5) a write that adds, moves or removes a plan document, or a path that finds a plan
  gone, also invalidates the saved plans». Return type unchanged.

### 4.7 Pages
- **`src/app/(dashboard)/pianificatore/page.tsx`**: delete `useState<MealPlan[]>` `savedPlans` (`:89`),
  `refreshSavedPlans` (`:119-122`), the init's `refreshSavedPlans(currentUserId).catch(...)` (08), the effect
  `:160-166` (09's `currentPlanId` version). Add `const { savedPlans, refreshSavedPlans } =
  useSavedMealPlans();`. Delete (`handleConfirmDeletePlan`, `:361`), copy (`handleConfirmCopy`, `:395`) and 08's
  `handleOpenSavedPlan` error path call `await refreshSavedPlans()` (no argument); 09's `reportPlanWriteError`
  ('gone' branch) and visibility effect (outcome 'gone') call `refreshSavedPlans().catch(...)` (no argument:
  the `user.uid` argument goes, with the new `() => Promise<void>` signature it is a tsc error). A plan found
  gone thus invalidates `['mealPlans', uid]` like a delete. Everything reading `savedPlans` (`:115-116`, chips
  `:469-500`, 08's `weekPlanCount` / `planRanks`) unchanged.
- **`src/app/(dashboard)/pianificatore/page.tsx`, categories** (handed by 04 and 17; decision 12): delete
  `useState<Category[]>` `categories` (`:86`) and `getUserCategories` from 08's init `Promise.all`
  (de6e64a `:133-137`; the init reads only the week's plan); extend 17's `const { knownCategoryIds } =
  useCategories();` to `const { categories, knownCategoryIds, isLoading: categoriesLoading, isError:
  categoriesFailed, refetch: refetchCategories } = useCategories();` (08 replaced the old `categoriesLoading`
  state with `loadStatus`, so the name is free). 08's render gate becomes: `loadStatus === 'loading' ||
  categoriesLoading` → loader; `loadStatus === 'error' || categoriesFailed` → 08's error banner; its «Riprova»
  does `setInitAttempt(n => n + 1)` and `refetchCategories()`. Every `categories={categories}` prop (`:503`,
  `:571`, `:602`, `:624`) unchanged. 17's `invalidateCategories` in `saveNewRecipeToCookbook` now also refreshes
  the categories the page shows (today they stay as read at mount).
- **`src/app/(dashboard)/assistente-ai/page.tsx`, categories** (on 04's page; decision 12): delete
  `useState<Category[]>` `userCategories` (`:64`) and the mount effect (`:98-111`); `const { categories:
  userCategories } = useCategories();` (17's hook). 04's `ctx` is built from it as today. 04's
  `AiAssistantContext.onCategoriesChanged` and its call in `useAiAssistant`'s `saveEntry` are removed: 17 added
  `invalidateCategories(ctx.queryClient, uid)` to the same `saveEntry`, which refreshes the cached list the page
  now reads; keeping both would start two reads per save (de6e64a `:407-412` is today's form of that reload).
- **`src/app/(dashboard)/statistiche/page.tsx`**: no change (decision).

### 4.8 Test support (measurement)
- **`e2e/support/listen-targets.ts` (new)**: `ListenTarget` and `parseListenTargets(postData: string | null):
  ListenTarget[]` (run green in the planning session: get, two batched queries with their filters told
  apart, removeTarget/garbage/empty ignored). The whole file:
  ```ts
  /**
   * Reads counted on the wire: every Firestore read of the client SDK (getDoc, getDocs and
   * their FromServer variants) opens a target on the Listen WebChannel, whose POST body is
   * form-encoded `count=N&ofs=M&req0___data__=<json>&req1___data__=<json>…`. One
   * `addTarget` = one document fetch or one query sent to the server. Identical reads in
   * flight at the same time share one target in the SDK, so this counts what is billed
   * per round, not how many times the code asked.
   */
  export interface ListenTarget {
    targetId: number | null;
    /** Document paths of a get, relative to the database (`users/abc`); null for a query. */
    documents: string[] | null;
    /** Collection of a query; null for a get. */
    collectionId: string | null;
    /** Field paths filtered by a query (`userId`, `weekStartDate`), in order. */
    filterFields: string[];
  }

  interface FieldFilter { field?: { fieldPath?: string } }
  interface Filter { fieldFilter?: FieldFilter; compositeFilter?: { filters?: Filter[] } }

  function filterFieldsOf(where: Filter | undefined): string[] {
    if (!where) return [];
    if (where.fieldFilter?.field?.fieldPath) return [where.fieldFilter.field.fieldPath];
    return (where.compositeFilter?.filters ?? []).flatMap(filterFieldsOf);
  }

  function relativePath(name: string): string {
    const marker = '/documents/';
    const at = name.indexOf(marker);
    return at >= 0 ? name.slice(at + marker.length) : name;
  }

  /** The targets a Listen POST body adds; [] for anything else (removeTarget, empty bodies). */
  export function parseListenTargets(postData: string | null): ListenTarget[] {
    if (!postData) return [];
    const params = new URLSearchParams(postData);
    const targets: ListenTarget[] = [];
    for (const [key, value] of params) {
      if (!/^req\d+___data__$/.test(key)) continue;
      let message: { addTarget?: Record<string, any> };
      try {
        message = JSON.parse(value);
      } catch {
        continue;
      }
      const add = message.addTarget;
      if (!add) continue;
      if (add.documents) {
        targets.push({
          targetId: add.targetId ?? null,
          documents: (add.documents.documents ?? []).map(relativePath),
          collectionId: null,
          filterFields: [],
        });
      } else if (add.query) {
        const structured = add.query.structuredQuery ?? {};
        targets.push({
          targetId: add.targetId ?? null,
          documents: null,
          collectionId: structured.from?.[0]?.collectionId ?? null,
          filterFields: filterFieldsOf(structured.where),
        });
      }
    }
    return targets;
  }
  ```
  Body format checked in the SDK's WebChannel blob
  (`webchannel_blob_es2018.js`: `["count="+c]`, `"ofs="+f`, prefix `"req"+l+"_"` + key `__data__`).
- **`e2e/support/backend.ts`**: 
  ```ts
  export interface FirestoreReadLog {
    targets(): ListenTarget[];
    /** Listen targets that fetched this document (path relative to the database, e.g. `users/abc`). */
    documentGets(path: string): number;
    /** Query targets on a collection whose filters are exactly these field paths, in order. */
    queries(collectionId: string, filterFields: string[]): number;
  }
  export function recordFirestoreReads(page: Page): FirestoreReadLog
  ```
  `page.on('request')`, keeping POSTs whose URL starts with `http://${FIRESTORE_EMULATOR_HOST}/` and contains
  `/google.firestore.v1.Firestore/Listen/channel`, parsed with `parseListenTargets(request.postData())`.
  `createTestUser` passes `displayName: label` to `createUser` too (the greeting now reads the Auth name);
  the comment `:38-44` becomes «The profile carries `uid` like the one first access writes; the app's `user`
  is the Auth identity, the profile feeds the family, ad-hoc and department data».

### 4.9 Indirect readers (same data elsewhere)
| Reader | Reads | After this spec |
|---|---|---|
| Header greeting (`header.tsx:50`), `PantryHero` (`:55`) | `user.displayName`, `user.email` | Auth identity; same values (decision 9). Re-measured: guided F. |
| Assistant test-account check (`assistente-ai/page.tsx:81,235,294`) | `user.email` | Auth email: identical. |
| 26's list initial week (`lista-spesa/page.tsx` `useState` initializer) | `user.uid` at first render | Still true: pages mount only with `user` set (`ProtectedRoute`). |
| 22's cooking setup `loadTargetChoices` | `getUserProfile(uid)` and the week's plan, once per setup | Unchanged (handed by 22, § 10): both feed the target picker whose choice leads to a cooked mark, so they stay fresh reads; the week's plan has no query cache to serve it (it lives in `useMealPlanner` state). |
| 13's `e2e/first-access.spec.ts` | typed sign-up / sign-in without profile | Gated path (decision 2): must stay green (phase A). |
| 27's banner tests (`auth-context.test.tsx`, AC5 of 27) | `authError` | Unchanged placement; `user` now stays set on error (identity known): 27's test 1 is updated (§ 6.2). |
| 13's auth-context tests | probe `user`, late read | Updated (§ 6.2): the probe shows the Auth name; the late-read test asserts on `profileStatus` and the primed cache. |
| 30's `useFamilyProfile` `status` | `queryView` on the family query | Primed data is defined → `'ready'` at once; 30's hook reads no `dataUpdatedAt`. While `profileStatus` is not `'ready'` the query is disabled → `'loading'` (the same `enabled` goes to `queryView`, § 4.6). |
| 08's duplicates banner / chips | `savedPlans` | From the cache; fresh after create/copy/replace/delete and after a plan found gone. A plan created or deleted on another device shows after staleTime (2 min) at most: accepted, 08's `runWeekCreation` re-reads the week before creating. |
| Planner and assistant category lists | `['categories', uid]` | 17's `useCategories()` (decision 12); invalidated by 17's `invalidateCategories` after every category write. |
| Writers on `users/{uid}` (06's ad-hoc transaction, 07's department override, 29's replay of checks) | server read inside the write | Not gated by `profileStatus`: they read the server, never the primed cache. On a restored session whose profile was removed in the console (D16), a write landing inside the one profile round-trip creates a partial `users/{uid}`; `seedFirstAccess` then finds the document and writes neither the profile fields nor the default categories. Accepted: console-only path, one round-trip window; the user creates categories by hand. |
| 27's startup banner «Esci» (04 let it call `signOut()` directly) | `useAiAssistantHasUnsavedWork()` (04) | 04 counted on the banner showing before any page mounted; a restored session now mounts the page during the check, so the banner's «Esci» asks like the header's «Logout» (decision 13, AC14). |
| Statistics | `getUserCookingHistory` | Unchanged (decision). |

---

## 5. Constraints and traps

- **Every auth-bound query uses `enabled: !!user`** (CLAUDE.md React Query; AGENTS.md:56). Here this means
  `user` must be non-null before the profile: decision 1. The three profile queries add `profileStatus ===
  'ready'`.
- **Effects keyed on `user`** (effects with `user` in deps, e.g. `pianificatore/page.tsx:152`,
  `useMealPlanner.ts:156,187,251,277,326,684`, `categorie/page.tsx:67`, `category-selector.tsx:45`, …). Here
  this means `setUser` exactly once per auth event; never again when the profile arrives (AC8).
- **First access: nothing reads categories before the defaults exist** (verification note of G1-rq-perf-10;
  13's transaction). Here this means the typed-sign-in wait and the seeding fallback with `removeQueries()`.
- **`users/{uid}` owner-only** (CLAUDE.md Firebase). Here this means no change: the same owner reads it, once.
- **Read-modify-write stays a server read** (verification note G1-rq-perf-11): 06's `mutateAdHocShoppingList`
  and 07's `FieldPath` write never read from the primed cache. Here this means the primer only fills caches;
  no writer takes data from it.
- **06's optimistic ad-hoc cache** (`setQueryData` + pending counter). Here this means the primer never
  overwrites a non-empty cache (tested).
- **No `onSnapshot`; no IndexedDB** (CLAUDE.md React Query; A1, A3). Here this means the
  savings come from priming and caching, not from a persistent local cache.
- **27's server-certified reads**: `readDoc` stays the only door for the profile read. Here this means the
  auth context calls `readDoc`, and 27's scan test stays green.
- **AGENTS.md:69 «React Query stale cache after write»**. Here this means `['mealPlans', uid]` is invalidated by
  every path that adds or removes a plan document (create, copy, replace, delete).
- **Every sign-out control that can meet assistant work reads `useAiAssistantHasUnsavedWork()`** (D68; 04 § 5).
  Here this means 27's banner «Esci» asks, because a restored session's page is mounted during the check; the
  hooks go above `ProtectedRoute`'s early returns (rules of hooks).
- **`staleTime` 2 min global, 5 min familyProfile** (CLAUDE.md). Here this means primed entries respect them;
  `['mealPlans', uid]` takes the global value.
- **Desktop app-shell, page padding owned by the layout** (CLAUDE.md Navigation). Here this means the loader
  sits inside `<main>`, no extra outer padding.
- **Reuse `EditorialLoader`** (AGENTS.md:68 «Delight state drift»). Here this means no new loader component.
- **Series labels never in code, comments or test names**; line numbers dated in docs.
- **E2E: assert on Firestore or on HTTP, never on looks alone; no fixed sleeps** (WORKFLOW § 2). Here this
  means read counts are wire-level targets; «settled» is a condition (navigate away and wait for a seeded
  title), not a timeout.
- **Planner renders both layouts** (guided-testing trap): `.locator('visible=true')` before `.first()`.

---

## 6. Tests

### 6.1 Jest, pure and modules
`src/lib/utils/auth-session.test.ts` (new)
- «should open the page only when the profile check allows it» — the 8-row table of `resolveContentGate`.
  Mutation: `checking` → `'open'` regardless (red on `checking/true`); `seeding` → `'open'` (red).

`src/lib/utils/user-profile-queries.test.ts` (new; real `QueryClient`)
- «should cut each piece of the profile and never return undefined» — selectors on full, null and empty-field
  documents. Mutation: `?? []` removed → red.
- «should keep the literal query keys» — `['adHocShopping', uid]`, `['departmentOverrides', uid]`,
  `['familyProfile', uid]`. Mutation: rename a key → red (07/22/29 and AGENTS.md rely on them).
- «should prime the three empty caches from the profile». Mutation: drop one entry → red.
- «should never overwrite a cache that already holds data». Mutation: no `getQueryData` guard → red.
- «should serve a query enabled after priming without reading, and read again on invalidation» (`QueryObserver`,
  as in the planning-session run). Mutation: primer sets data with `updatedAt: 0` → reads 1 → red.

Getter tests (one selector per piece):
- `src/lib/firebase/shopping-adhoc.test.ts` (new; `@/lib/firebase/user-profile` mocked as in 07's
  `department-overrides.test.ts`): «should cut the ad-hoc list with the same selector the primer uses» —
  `getUserProfile` mocked with three fixtures → `getAdHocShoppingList` equals `adHocListFromProfile(fixture)`.
  Mutation: getter returns `profile?.adHocShoppingRecipes ?? null` → red.
- `src/lib/firebase/department-overrides.test.ts` (07's): «should cut the department overrides with the same
  selector the primer uses» — same for `getDepartmentOverrides`. Mutation: own inline expression returning
  `undefined` for a missing field → red.

### 6.2 Jest, hooks and components
`src/lib/context/auth-context.test.tsx` (13/27's file; `readDoc`, `seedFirstAccess`, `onAuthStateChanged`
mocked; tree: `QueryClientProvider` → `AuthProvider` → `ProtectedRoute` → `ProfileGate` → marker child; a
`Header`-like probe reading `useAuth().user`). `AuthProvider` now calls `useQueryClient`, so EVERY render in the
file, 13's and 27's included, is wrapped in a `QueryClientProvider` (a fresh `QueryClient`, `retry: false`, per
test).
1. «should open the page while the profile of a restored session is being read» — listener fires with a fake
   user, `readDoc` never resolves → marker child and the probe's name visible. Mutation: `waitForPage` always
   true, or `setUser` moved after `readDoc` → red.
2. «should hold the page after a typed sign-in until the profile is known» — `signIn` resolves after firing
   the listener; `readDoc` deferred → loader «Apro il tuo ricettario» visible, marker absent; resolve → marker
   visible. Mutation: `typedSignInRef` never set → marker visible early → red.
3. «should close the page, seed and reopen it on empty caches when the profile is missing» — restored session,
   cache pre-filled with `['categories', uid] = []`, `readDoc` → not exists, `seedFirstAccess` deferred →
   marker present, then absent (loader), then present after resolve; `getQueryData(['categories', uid])` is
   undefined. Mutation: drop `removeQueries()` → red; drop `setProfileStatus('seeding')` → marker never
   unmounts → red.
4. «should seed the profile caches from the sign-in read» — `readDoc` returns a profile with an ad-hoc group
   → `getQueryData(['adHocShopping', uid])` equals it; `readDoc` called once. Mutation: no
   `primeUserProfileQueries` call → red.
5. «should not replace the user when the profile arrives» — a child effect on `[user]` counts runs → 1 after
   the profile resolves. Mutation: `setUser(snapshot.data())` back → 2 → red.
6. «should keep the user and show the banner when the profile cannot be read» — `readDoc` rejects →
   `authError` set, `profileStatus === 'error'`, `user` non-null, marker absent. Mutation: `setUser(null)` in the
   catch → `user` null → red. (The gate's `error` row is pinned by the pure table in `auth-session.test.ts`:
   in this tree 27's `ProtectedRoute` shows the banner before `ProfileGate` mounts.)
7. «should wait for the profile on Riprova» — after 6, `retryAuthSync` with `readDoc` deferred → loader, not
   marker. Mutation: `syncUserDocument(current, false)` → red.
8. «should drop the cached data when the user signs out» — signed in, `setQueryData(['recipes', 'u1'], [])`;
   listener(null) → `getQueryData(['recipes', 'u1'])` undefined. Mutation: drop the `removeQueries()` of the
   `null` branch → red.

Existing tests of the same file that change (13's and 27's):
- 27's test 1 «should report an unreadable profile instead of redirecting» asserts `user` non-null (the Auth
  identity) and `profileStatus === 'error'` instead of `user` null; `loading` false and `authError` set stay.
- 27's test 2 «should run the whole sync again on retry, first access included» asserts `profileStatus ===
  'ready'` after the seed and `readDoc` called twice in all (the failed read, the retry's read; no read after
  seeding, decision 4).
- 13's «should load an existing profile without seeding»: the fake Auth user carries `displayName:
  'Ornitorinco'`, because the probe now shows the Auth name, not the document's.
- 13's «should ignore a profile read that finishes after a sign-out»: asserts `profileStatus` stays
  `'checking'` and `getQueryData(['adHocShopping', 'u1'])` stays undefined after the late read resolves (the
  primer was not applied). Mutation: drop `isCurrent()` after the read → primed and `'ready'` → red. Its old
  assertion (`user` null) no longer depends on the read.

`src/components/auth/protected-route.test.tsx` (27's; `useAuth` and `next/navigation` mocked) gains
`jest.mock('@/lib/hooks/useAiAssistant', () => ({ useAiAssistantHasUnsavedWork: jest.fn(() => false) }))`;
27's cases keep their assertions (flag `false`: «Esci» → `signOut` at once). New case:
- «should ask before signing out from the startup banner with unsaved assistant work» — flag `true`,
  `authError: new Error('x')`; click the banner's «Esci» → dialog «Uscire dall'account?» visible, `signOut` not
  called; «Annulla» → dialog closed, `signOut` not called; «Esci» again, then `within(getByRole('dialog'))`
  «Esci» → `signOut` called once. Mutation: 27's `onClick={() => void signOut()}` kept → called on the first
  click → red.

Existing `useAuth` mocks in other specs' hook tests gain `profileStatus: 'ready'`, no assertion changes:
`src/lib/hooks/useShoppingList.test.tsx` (06's, `{ user: { uid: 'u-fenicottero' } }`),
`src/lib/hooks/useAddToAdHocShoppingList.test.tsx` (07's, user `u1`), `src/lib/hooks/useFamilyProfile.test.tsx`
(30's, `{ user: { uid: 'u1' } }`). Without it the gated queries stay disabled and those tests go red.

Hook gating (each: `useAuth` mocked with `profileStatus: 'checking'`, then `'ready'` with a primed cache):
- `src/lib/hooks/useShoppingList.test.tsx` — «should not read the ad-hoc list before the profile check
  settles»: `getAdHocShoppingList` not called on `checking`, not called on `ready` with the cache primed.
  Mutation: `enabled: !!user` → called → red.
- `src/lib/hooks/useFamilyProfile.test.tsx` (30's) — same with `getUserProfile`; plus `status === 'ready'`
  with a primed cache. Mutation as above.
- `src/lib/hooks/useDepartmentOverrides.test.tsx` (new) — same with `getDepartmentOverrides`.
- `src/lib/hooks/useAddToAdHocShoppingList.test.tsx` (07's; the real hook, `getAdHocShoppingList` mocked) —
  «should not read the ad-hoc groups before the profile check settles»: `useAdHocGroupStatus` does not call
  `getAdHocShoppingList` while `profileStatus` is `'checking'` and reports `'loading'`. Mutation as above.

Planner:
- `src/lib/hooks/useMealPlanner.test.tsx` (08's) — «should drop the saved plans after creating a plan»
  (`createManualPlan` and `generateShuffledPlan` → `invalidateQueries` called with `{ queryKey: ['mealPlans',
  'u1'] }`), «… after copying a plan». Mutation: remove `invalidateSavedPlans()` from either path → red.
- `src/app/(dashboard)/pianificatore/page.test.tsx` (08's, extended by 09). Harness change: 08's module mock
  of `@tanstack/react-query` (only `useQueryClient` → `{ invalidateQueries: jest.fn() }`) is replaced by a real
  `QueryClient` (`retry: false`, `staleTime: 2 * 60 * 1000`) in a `QueryClientProvider` wrapper; the
  shopping-list invalidation 08 asserts is asserted with `jest.spyOn(queryClient, 'invalidateQueries')`. 09's
  «should refresh the saved plans after a plan deleted elsewhere» then passes on the real refetch (its
  `getUserMealPlans` second call). New cases:
  - «should read the saved plans once across week changes»: mount, click «Settimana successiva» twice →
    `getUserMealPlans` called once. Mutation: restore the `[user, currentPlanId]` effect → 3 → red.
  - «should refresh the saved plans after deleting a plan» → called twice after the confirm. Mutation: drop
    the call in `handleConfirmDeletePlan` → red.
  - «should read the categories through the shared cache»: mount, unmount, mount again with the same
    `QueryClient` → `getUserCategories` called once. Mutation: `getUserCategories` back in the init's
    `Promise.all` → 2 → red.
- `src/lib/hooks/useAiAssistant.test.ts` (04's, extended by 17): the `ctx` fixtures drop `onCategoriesChanged`
  (the field is gone; an excess property is a tsc error). 17's «should invalidate the categories after a save»
  stays the proof that the list refreshes after a save.

### 6.3 E2E — `e2e/startup-reads.spec.ts` (new; one throwaway user per file via `e2e/support/backend.ts`)
Fixtures: `createTestUser('ornitorinco-avvio')`; `seedRecipe` «Torta ornitorinco» (`farina 500 g`); 08's
`seedWeekPlan(user, { weekStartDate: mondayOfWeekFromNow(n), slots })` for n = 0 (Monday lunch «Torta
ornitorinco»), 1 and 2 (each its own recipe «Zuppa fenicottero», «Crostata fenicottero»); 07's `seedAdHocGroup` «Crostata ornitorinco»
(`zucchero 200 g`). Viewport 1440×900 (sidebar links). Each test: `signIn`, then
`const reads = recordFirestoreReads(page)` unless said otherwise.
1. «should read the profile document once when the shopping list opens cold» — `page.goto('/lista-spesa')`;
   wait `zucchero` and `farina` visible; click the sidebar link «Le mie ricette», wait «Torta ornitorinco» (settle condition);
   `expect(reads.documentGets(`users/${uid}`)).toBe(1)`. Mutation: no priming (getters read on enable) → 2 →
   red. Baseline expected on the code before the change: 2.
2. «should not read the profile again after a typed sign-in» — recorder attached BEFORE `signIn`; after
   `/ricette`, click the sidebar link «Lista della spesa», wait `zucchero`, back by «Le mie ricette»; `documentGets` → 1.
   Mutation: no priming → 2 → red.
3. «should read the saved plans once while moving between weeks» — `page.goto('/pianificatore')`, wait the
   calendar (`Torta ornitorinco`, visible copy); «Settimana successiva» → wait «Zuppa fenicottero»; again →
   wait «Crostata fenicottero»; «Settimana precedente» → wait «Zuppa fenicottero»; sidebar link «Le mie
   ricette», then sidebar link «Pianificatore», wait the calendar; `expect(reads.queries('meal_plans', ['userId'])).toBe(1)`.
   Mutation: the id effect restored → ≥ 3 → red; `staleTime: 0` on the hook → 2 → red. Baseline expected: ≥ 4.
4. «should list a plan just created among the saved plans» — goto `/pianificatore`, «Settimana successiva»
   three times (an empty week), «Crea piano manuale» with defaults; poll Firestore: one `meal_plans` document
   with that `weekStartDate`; «Nuovo piano» → «Questa settimana ha già un piano» visible. Mutation: no
   invalidation in `runWeekCreation` → empty state «Nessun piano per questa settimana» → red.
5. «should seed a restored session whose profile was removed» — `signIn`; Admin deletes `users/{uid}` and the
   user's categories; `page.reload()`; poll: `users/{uid}` exists with `uid`, categories `where userId == uid`
   count 5; «Torta ornitorinco» visible. Mutation: seeding only when `waitForPage` → profile never recreated →
   red.
6. «should read the categories once across the planner and the assistant» — `page.goto('/pianificatore')`,
   wait the calendar; sidebar link «Assistente AI», wait the heading «Assistente AI»; sidebar link
   «Pianificatore», wait the calendar; `expect(reads.queries('categories', ['userId'])).toBe(1)`. Mutation: the
   raw `getUserCategories` effect back on either page → ≥ 2 → red. Baseline expected: 3.

`e2e/listen-targets.spec.ts` (new, browserless) — the three cases run in the planning session (get; two batched queries with
filters `['userId']` and `['userId','weekStartDate']`; removeTarget/garbage/empty → []). Mutation: parse only
`req0` → batched case red.

---

## 7. Guided verification

Throwaway files in `e2e/scratch/` (`collaudo-31-seed.ts`, `collaudo-31-contesti.spec.ts`,
`collaudo-31-tempi.spec.ts`), fixtures through
`e2e/support/backend.ts`, decoy words *ornitorinco*, *fenicottero*. User «fenicottero-31»: the E2E fixtures of
§ 6.3 plus a family profile (members «Fenicottero», «Ornitorinco»), one department override
(`farina` → `dispensa`), and 40 `cooking_history` entries (25's `seedCookingHistoryEntry` helper, 40 calls) for C3.

- **A — Invarianza.** Expected: `npx tsc --noEmit` clean; `npm run test` green (27's `protected-route.test.tsx`
  with AC14's case included); the whole browser suite green
  last, including 13's `first-access.spec.ts`, 27's offline/banner specs, 06/07's shopping specs, 09's
  `plan-writes.spec.ts`. On the fixture user, scripted: the four pages (`/ricette`, `/lista-spesa`,
  `/pianificatore`, `/dispensa`) show the same fixtures as before the change, and the header greets with
  the same name.
- **B — Cambio di contesto** (scripted, `collaudo-31-contesti.spec.ts`). The same account in the two ways
  the app can meet it. Expected:
  - B1, restored session: sign in, install 28's `holdFirestoreTraffic(page)` (everything parked),
    `page.reload()` → the header «Il Mio Ricettario» and the navigation are visible while nothing has
    answered, the recipes list shows its loader; release → «Torta ornitorinco».
  - B2, typed sign-in: signed out, `holdFirestoreTraffic` installed, the login form submitted → the shell
    is visible with «Apro il tuo ricettario» in the content area, the page's own heading absent; release →
    the page.
  - B3, another account in the same tab: a second fixture user with its own ad-hoc group «Budino
    fenicottero»; «Logout», sign in as the second user, open the list by the navigation → «Budino
    fenicottero» visible, «Crostata ornitorinco» (the first user's group) never rendered.
- **C — Comportamento nuovo** (C1-C3 below; Firestore and the wire are the evidence).
  **C1 — Reads, before and after.** Before touching code, the implementer adds `listen-targets.ts`,
  `recordFirestoreReads` and `startup-reads.spec.ts`, runs it on the unchanged tree and records the counts.
  Expected before: test 1 → 2 profile gets, test 2 → 2, test 3 → ≥ 4 all-plans queries, test 6 → 3 categories
  queries; tests 4-5 green. Expected after: 1, 1, 1, 1; 4-5 green. Both rows go in the commit message.
  **C2 — Time, before and after.** `collaudo-31-tempi.spec.ts`: Chromium CDP
  `Network.emulateNetworkConditions({ offline: false, latency: 300, downloadThroughput: -1,
  uploadThroughput: -1 })`; restored session; 7 runs of `page.goto('/ricette')`, measuring from navigation start
  to (a) the header «Il Mio Ricettario» visible, (b) «Torta ornitorinco» visible; medians. Both builds use the
  fake environment of `e2e/run.mjs:22-29` (`NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true`,
  `NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-ricettario` and the other demo values listed there), emulators started
  with `npx firebase emulators:start --only auth,firestore --project demo-ricettario`, then `npx next build
  --webpack && npx next start -p 3200`, and the script run with `PLAYWRIGHT_BASE_URL=http://localhost:3200`.
  «Before» is measured right after C1, on the tree as this spec finds it (no git write); «after» the same way
  on the change. Expected: (a) drops by at
  least 300 ms (before it needs the profile's round-trips, after none); (b) is not higher than before (the
  recipes query now starts alongside the profile read instead of after it). The release notes claim only
  what C1, C2 (a) and AC5 (the page mounts while the profile is read) prove.
  **C3 — Statistics, recorded only.** `/statistiche` with 40 entries: expected one `cooking_history` query
  target per visit past staleTime, 40 documents; numbers go in the guided-testing record (decision: accepted).
- **D — Sotto la UI** (scripted). Expected:
  - D1: reading writes nothing — the `updateTime` of `users/{uid}` and of the three plans, read with the
    Admin SDK before A and after C1, is unchanged (priming fills caches, no document).
  - D2: the targets of a cold `/lista-spesa`, printed by `recordFirestoreReads`: exactly one document
    target, on `users/<uid>`; every query target carries `userId` among its filter fields; no target names
    another user's document.
  - D3: a first access through the form (13's `newAccountCredentials` and `registerThroughForm`) with the
    recorder attached: afterwards `users/{uid}` exists and the user has exactly five categories; the
    `categories` query target appears only after the seed (its position in `reads.targets()` follows the
    document target on `users/<uid>`).
- **E — Casi negativi** (scripted). Expected:
  - E1: pair — `readStatusAs(second user, 'users/<first uid>')` is 403 and the first user's own read is 200:
    the single startup read is still the owner's.
  - E2: the profile cannot be read at startup — 27's `cutFirestore(page)`, `page.reload()` → 27's full-page
    banner with «Riprova» and «Esci», no page content; restore, «Riprova» → «Apro il tuo ricettario», then
    the recipes. `users/{uid}` unchanged.
  - E3: an Auth account without profile (13's `createAuthOnlyUser`) signed in through the form → loader,
    then the page; `users/{uid}` created, five categories, not ten.
- **F — Giro guidato** (after the owner's go; windows by `MSYS_NO_PATHCONV=1 node
  scripts/collaudo-finestre.mjs --email=<fixture> --password=<fixture> --url=/ricette --width=390
  --base=http://localhost:3000`, one item per message, the assistant closes each window):
  1. `/ricette` at 390 px: after the short blank while Firebase Auth restores the session (expected until
     spec 32), the top bar and the bottom bar appear complete without waiting for the profile, then the
     recipes. Bug: the bars appearing only together with the recipes.
  2. `/dispensa` at 390 px: `PantryHero` greets with the first word of the Auth name («…, fenicottero-31.»,
     `src/components/pantry/PantryHero.tsx:55,61`; the header greeting is hidden below 640 px,
     `header.tsx:49`). Bug: no name after the greeting.
  3. `/pianificatore`: «Piani già salvati» lists the three weeks; «Copia piano» to a free week,
     then «Nuovo piano»: the copied week is among the chips. Bug: chip missing until reload.
  4. `/lista-spesa` «Per reparto»: «farina» sits under «Dispensa» (the override, served from the sign-in
     read). Bug: «farina» under its dictionary department.
  Not covered by the tour: first access and the missing-profile path (Jest + E2E 5), the error banner (27)
  and its «Esci» question (Jest, AC14), timing (C2).
- **G — Ripristino.** Windows closed with `--chiudi`, fixture users and documents deleted, scratch files
  deleted, emulators and servers stopped, `node ~/.claude/processi-collaudo.mjs`
  → zero; one line in CLAUDE.md «Guided tests closed» (the oldest of the eight removed), record in
  `doc/guide/guided-testing.md`.

---

## 8. Rollout

- Firestore rules and indexes: none to deploy.
- Environment variables: none.
- Owner-only steps: none. The change ships with the normal Vercel deploy.
- Closing measure: C1 counts (1 / 1 / 1) and C2 medians, recorded in the commit message and in the
  guided-testing guide.

---

## 9. Documentation

| Document | Change | Estimate |
|---|---|---|
| CLAUDE.md — outside the two capped blocks | «React Query» section, one new bullet after «Every auth-bound query must use `enabled: !!user`» (new bullet: no existing bullet covers the auth identity, the primed profile caches or the saved plans; 27 and 07 add their own bullets to this section, untouched): «- `useAuth().user` is the Firebase Auth identity, set before `users/{uid}` is read; queries cut from that document are primed by the sign-in read and wait for `profileStatus === 'ready'` (`lib/utils/user-profile-queries.ts`); saved plans are `['mealPlans', uid]` (`useSavedMealPlans`); sign-out empties the query cache — AGENTS.md § 3». Measured with node on the exact string. | **+335** (≤ 450) |
| CLAUDE.md — «Recent Changes» | This spec's dated entry REPLACES the block's single entry (the previous spec's, which goes to `git log`); nothing is summed. Entry: «### <session date> — Faster start, fewer repeated reads» · «**Startup**: the shell draws as soon as Firebase Auth knows the account; a restored session opens its page while `users/{uid}` is read, a typed sign-in waits (`ProfileGate`); the ad-hoc, department and family caches are primed by that one read» · «**Planner**: saved plans read once (`['mealPlans', uid]`); planner and assistant read categories through `useCategories()`» · «Measured: <C1 counts>, <C2 medians>». | the session measures new entry − replaced entry |
| CLAUDE.md — «Guided tests closed» | New first line: «- **<session date> — Startup reads**: reads 2/2/≥4/3 → 1/1/1/1, shell <C2 (a) before → after>; tour <outcome>; first access and the error banner covered by Jest/E2E only»; the oldest of the eight lines the block holds at that moment is removed (its full record is already in `doc/guide/guided-testing.md`), so the block keeps 8. | ≈ 0 |
| AGENTS.md | (1) Quick Reference row «React Query + user null» (`:56`), starting from the text spec 27 leaves: «\| React Query + user null \| Query runs before auth is ready; a disabled query shown as "no data" \| Always add `enabled: !!user` (and `!!recipeId` where needed), and pass the same `enabled` to `queryView()`: a disabled query is `'loading'`, never an empty state \|». 27's text stays whole; the fix cell gains, before its closing `\|`: «; a query cut from `users/{uid}` also waits for `profileStatus === 'ready'` and takes its key and selector from `lib/utils/user-profile-queries.ts` (primed by the sign-in read)» (+176). (2) § 3 query-key table, starting from the text specs 17 and 25 leave (17 rewrites the `['categories', uid]` row, 25 names `cookingSessionsQueryKey`/`cookingHistoryQueryKey`; this spec edits other rows): rows `['familyProfile', uid]` and `['adHocShopping', uid]` each gain «; primed at sign-in» at the end of their usage cell (+19, +19); new row «\| `['departmentOverrides', uid]` \| "Sposta in reparto…" overrides (on `users/{uid}`; primed at sign-in) \|» (new row: no existing row covers this key) (+106); new row «\| `['mealPlans', uid]` \| Saved plans (`useSavedMealPlans`); invalidated on create, copy, replace, delete and when a plan is found gone \|» (new row: no existing row covers it) (+137). (3) `:217` «Stale time: 2min global, 5min for familyProfile.» (no earlier spec rewrites it) → «Stale time: 2min global (`['mealPlans', uid]` included), 5min for familyProfile. Sign-out empties the cache (`removeQueries()` in the auth listener).» (+101). (4) «Cooking History» paragraph (`:191`), starting from the text spec 25 leaves («…append-only event created by `Termina cottura`, or by «Ricomincia» on a legacy `pantryDeducted` session (`finalizeCookingTx`, no stock change). Statistics read only from `cooking_history`.»): appended «Statistics read the whole history in one query (accepted 2026-12-10: one read per completed cooking per visit past staleTime; revisit with a per-recipe counter beyond ~1,000 entries).» (+184). Every change is a rewrite in place or a declared new row. | net **+742** |
| doc/guide/guided-testing.md | (1) Trap `:141` (no earlier spec rewrites it) «A seed that writes `users/{uid}` by hand must include the `uid` field: `auth-context` builds the app's `user` from that DOCUMENT…» → «A seed that writes `users/{uid}` by hand includes the `uid` field, like first access writes it. The app's `user` is the Firebase Auth identity (its `displayName` feeds the greetings), so a test user gets its name on the Auth account; the profile feeds the family, ad-hoc and department data (2026-09-17, rewritten with the startup-reads change).» (+50). (2) Pieces list, new entry (new entry: no existing entry covers read counting): «`recordFirestoreReads(page)` (`e2e/support/backend.ts`) counts reads on the wire: one Listen target per `getDoc`/`getDocs`, parsed from the WebChannel POST bodies (`e2e/support/listen-targets.ts`). Identical reads in flight at the same moment share one target, so two queries mounted in one render count once; a read that already finished is not shared.» (+356). (3) Closed-test record of this guided test (C1 counts, C2 medians, C3 statistics numbers, tour outcome) (+~700). | net **≈ +1,100** |
| WORKFLOW.md § 3 | «Test identities» paragraph (`:257`), one sentence appended: «`recordFirestoreReads(page)` counts the reads a page makes on the wire.» (+72). `Browser tests:` line, starting from the text spec 30 leaves: the whole-run figures replaced by the measured ones (±0). § 3 stays under its 12,000-character ceiling. | **+72** |
| Draft Release Temp.md | 🔧 Improvements, two new entries (new entries: no existing entry covers startup or the saved plans): «- Faster start: the app's frame appears as soon as you are signed in, pages start loading at once, and your profile is read once instead of up to three times.» (+159) · «- The Meal Planner no longer reloads all saved plans at every week change or return to the page, and the Planner and the AI Assistant share the categories already loaded.» (+171). | **+330** |
| Code comments | `auth-context.tsx` docblock; `ProfileGate`; `user-profile-queries.ts` CHECKLIST; `useSavedMealPlans`; `useMealPlanner` CHECKLIST (5); `useFamilyProfile` header (key from the module); `protected-route.tsx` comment on the banner's «Esci» (unsaved assistant work asks first); `e2e/support/backend.ts:38-44`. | — |
| README, SETUP, DESIGN.md | No change (no new token or component kind; `EditorialLoader` reused). | 0 |

---

## 10. Out of scope

- A per-recipe counter for the statistics ranking (only if the history grows past ~1,000 entries) → **next
  planning session**, Batch Cooking area (it will write `cooking_history` in batches and must keep the count
  idempotent).
- The `null` that `ProtectedRoute` returns while the auth state is unknown (`loading`) stays in this spec
  (decision 7) → **32** app-shell replaces it with `AuthLoadingScreen`, loader «Apro il tuo ricettario» (32 § 3,
  the same text as `ProfileGate`); 32 also takes the login page and the 404.
- Handed by 22: the two cooking-setup reads in `loadTargetChoices` (`users/{uid}` for the ad-hoc groups, the
  week's plan) stay as they are. The profile read stays a fresh read because the target picker's choice leads to
  a cooked mark and to the list's pending needs, and a cached ad-hoc list can miss a group added on another
  device; the week's plan has no query cache to serve it (it lives in `useMealPlanner` state). Serving either
  from a cache → **next planning session**, shopping list area (it decides how fresh the target picker must
  be).
- Handed by 04 and 17: the raw `getUserCategories` effects on the planner and the assistant are taken here
  (§ 4.7, decision 12), not deferred.
- Dead code left by this spec: none (the removed page state and effect are deleted here). Any `User`-typed
  leftover consumer found later → the dead-code **elision** after spec 34 (series index § 10).
- Docs the code contradicts beyond § 9 → **34** docs-tests-alignment.
- IndexedDB persistent cache: not deferred, decided against (A1, A3).

---

## 11. Contracts and files

Created:
- `resolveContentGate(status: ProfileStatus, waitForProfile: boolean): ContentGate`; types `ProfileStatus =
  'checking' | 'seeding' | 'ready' | 'error'`, `ContentGate = 'open' | 'wait'`, `AuthUser = FirstAccessProfile`
  — `src/lib/utils/auth-session.ts`.
- `primeUserProfileQueries(client: Pick<QueryClient,'getQueryData'|'setQueryData'>, uid: string, profile:
  User): Array<readonly [string, string]>`; `adHocListFromProfile(profile: User | null):
  AdHocShoppingRecipe[]`; `departmentOverridesFromProfile(profile: User | null): Record<string, string>`;
  `familyProfileFromProfile(profile: User | null): FamilyProfile | null`; `familyProfileQueryKey(uid: string):
  readonly ['familyProfile', string]` — `src/lib/utils/user-profile-queries.ts`.
- `AuthContextType.profileStatus: ProfileStatus`, `AuthContextType.contentGate: ContentGate` —
  `src/lib/context/auth-context.tsx`.
- `ProfileGate({ children }: { children: ReactNode })` — `src/components/auth/profile-gate.tsx`.
- `savedMealPlansQueryKey(uid: string): readonly ['mealPlans', string]`; `useSavedMealPlans(): { savedPlans:
  MealPlan[]; refreshSavedPlans: () => Promise<void> }` — `src/lib/hooks/useSavedMealPlans.ts`.
- `ListenTarget`, `parseListenTargets(postData: string | null): ListenTarget[]` — `e2e/support/listen-targets.ts`;
  `recordFirestoreReads(page: Page): FirestoreReadLog` — `e2e/support/backend.ts`.

Changed explicitly (shared contracts):
- **AuthContext (as 27 leaves it)**: `{ user; loading; authError; retryAuthSync }` keeps its
  names and signatures; `user` becomes `AuthUser | null` (Auth identity, set before the profile read, kept on
  `authError`); `loading` means «auth state unknown» only; adds `profileStatus`, `contentGate`.
  `retryAuthSync(): Promise<void>` unchanged.
- **`adHocShoppingQueryKey(uid: string): readonly ['adHocShopping', string]` (07)**: same name, signature and
  value; DEFINED in `src/lib/utils/user-profile-queries.ts`, RE-EXPORTED from
  `src/lib/hooks/useAddToAdHocShoppingList.ts` (07's import path keeps working for 22, 29).
- `departmentOverridesQueryKey` (de6e64a, `useDepartmentOverrides.ts:9`): same move and re-export.
- **`AiAssistantContext` (04, `src/lib/hooks/useAiAssistant.ts`)**: the field `onCategoriesChanged: () => void`
  and its call in `saveEntry` are removed (decision 12; 17's `invalidateCategories` in the same `saveEntry`
  refreshes the list the page reads). Every other field unchanged.
- **`useSavedMealPlans().refreshSavedPlans`** replaces the page-local `refreshSavedPlans(userId: string)` that
  08 and 09 call: the new form is `() => Promise<void>`; 08's and 09's call sites drop the argument (§ 4.7).

Used: 27 `readDoc`, `authError`/`retryAuthSync`, `QueryStateBanner` in `ProtectedRoute`, `queryView` (via 30);
13 `seedFirstAccess`, `resolveFirstAccessProfile`, `PendingSignUp`, `FirstAccessProfile`, `createAuthOnlyUser`,
`newAccountCredentials`, `registerThroughForm` (guided D, E); 27 `cutFirestore` and 28 `holdFirestoreTraffic`
(guided B, E);
07 `adHocShoppingQueryKey`, `useAdHocGroupStatus`, `seedAdHocGroup`, `useAddToAdHocShoppingList.test.tsx`; 08
`runWeekCreation`, chips by id, `loadStatus`/`initAttempt`, `page.test.tsx` and `useMealPlanner.test.tsx`
harnesses, `seedWeekPlan`, `mondayOfWeekFromNow`; 09 `reportPlanWriteError` and the visibility effect ('gone');
17 `useCategories`, `categoriesQueryKey`, `invalidateCategories`; 28 `runGuardedWrite` and `createOrReplace` /
`onLateSettle` in `runWeekCreation`; 25 `seedCookingHistoryEntry` (guided only); 30 `useFamilyProfile` `status`;
04 `AiAssistantContext`, `useAiAssistant.test.ts`, `useAiAssistantHasUnsavedWork()` and the header's sign-out
dialog texts (D68); 06 `useShoppingList.test.tsx`; 30 `useFamilyProfile.test.tsx`; 27 `protected-route.test.tsx`;
`ConfirmDialog` (de6e64a, `src/components/ui/confirm-dialog.tsx`); 15 and 29 `signOut` body (`clearRecipeDrafts`,
`clearShoppingCheckLogs`), kept as they leave it.

Files touched: `src/lib/utils/auth-session.ts` (+test, new), `src/lib/utils/user-profile-queries.ts` (+test,
new), `src/lib/context/auth-context.tsx` (+test), `src/components/auth/profile-gate.tsx` (new),
`src/components/auth/protected-route.tsx` (+test),
`src/app/(dashboard)/layout.tsx`, `src/lib/hooks/useShoppingList.ts` (+test),
`src/lib/hooks/useAddToAdHocShoppingList.ts`, `src/lib/hooks/useDepartmentOverrides.ts` (+test, new),
`src/lib/hooks/useFamilyProfile.ts` (+test), `src/lib/firebase/shopping-adhoc.ts`,
`src/lib/firebase/department-overrides.ts` (+test), `src/lib/firebase/shopping-adhoc.test.ts`, `src/lib/hooks/useSavedMealPlans.ts` (new),
`src/lib/hooks/useMealPlanner.ts` (+test), `src/app/(dashboard)/pianificatore/page.tsx` (+test),
`src/app/(dashboard)/assistente-ai/page.tsx`, `src/lib/hooks/useAiAssistant.ts` (+test),
`src/lib/hooks/useAddToAdHocShoppingList.test.tsx`, `e2e/support/listen-targets.ts` (new),
`e2e/support/backend.ts`, `e2e/startup-reads.spec.ts` (new), `e2e/listen-targets.spec.ts` (new), and the
documents of § 9.

---

## 12. Size and model

Size **M** (one coherent area, ~30 files, no migration). Model **Opus 5.5 · medium**: performance spec that
changes shared contracts (27's auth context, 04's `AiAssistantContext`) and moves 07's query
key; medium is enough
because every piece is specified with code and each criterion has a red-capable test.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **M**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/31-startup-reads-performance.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/31-startup-reads-performance.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 31 nella tabella dell'indice passano a «implemented <data>»
```
