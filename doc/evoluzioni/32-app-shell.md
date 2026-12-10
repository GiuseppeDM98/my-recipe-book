# 32 — App shell: fixed bottom bars, navigation groups, login and 404

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 04, 05, 12, 13, 17, 24, 27, 28, 29, 31 · **Size**: M · **Model**: Opus 5.5 · medium

Line numbers are «commit de6e64a, 2026-12-10» unless a later spec is named as
the author of the code. This spec is implemented after 01-31: where 04, 05, 12, 13, 15, 17, 24, 27, 28,
29 and 31 change the same files, the spec names the state they leave and changes only its own lines.

## 1. The problem today

| id | Where (path:lines) | What happens today (proof) | Sev. |
|---|---|---|---|
| G1-ui-a11y-design-1 | `globals.css:220` (`.shell-stage { overflow: hidden }`, all widths); `(dashboard)/layout.tsx:119` (`<main> overflow-hidden lg:overflow-y-auto`) | Below 1440 px the window scrolls, but both ancestors are `overflow: hidden`: each becomes the scroll container of every sticky inside and never scrolls, so sticky acts as static. Hit: «Termina cottura» `cooking/page.tsx:594`, «Salva» `recipe-form.tsx:970`, planner CTA `MealPlanSetupForm.tsx:410-416`. Chromium probe run in the planning session of 2026-12-10 (390×844, window scrolled 1000 px): bar top **2040** (off screen); with `overflow: clip` bar bottom **764** = 844 − 80. AGENTS.md:139 and the comment `MealPlanSetupForm.tsx:406-409` describe the sticky as working. | high |
| G1-family-auth-shell-21, header half (dead class today) | `header.tsx:18` | `sticky top-0` is dead today; with `clip` it would start sticking (probe: top 0 instead of −1000). D21 wants it to scroll away. | — |
| G1-family-auth-shell-11 | `protected-route.tsx:15-19`; `login/page.tsx:18-22`; `register/page.tsx:15-19`; `ricette/[id]/page.tsx:45` | `push('/login')` with no destination, then `push('/ricette')`: a bookmark to `/lista-spesa` ends on `/ricette` with history `[/lista-spesa, /login, /ricette]`; Back → `/login` → pushed forward again. After a delete, Back returns to the deleted recipe. | medium |
| G1-family-auth-shell-12 | `protected-route.tsx:21-28`; `login/page.tsx:15`; `auth-context.tsx:35-38, :64-65, :72` | Auth start renders `null` (blank screen). Today it lasts the Auth restore + `getDoc` (:77); after 31 (`user` set before the profile read, `loading` = Auth state unknown only) it lasts the Firebase Auth restore alone: SDK start, IndexedDB and the network reload of the stored user (`accounts:lookup`, 31's decision 7), longest on a cold start of the installed app. AGENTS.md:313 asks `EditorialLoader` for the auth bootstrap. Login reads `user` not `loading`: the form flashes for a signed-in visitor. Comments claim a loading overlay, children withheld (false: :174-178), «token refresh». | low |
| G1-family-auth-shell-13 | `(dashboard)/layout.tsx:57-96` | The `[]` effect runs while `ProtectedRoute` renders `null`: `mainRef.current` null (:83), no listener (:86), never re-run. After any full load on desktop the glow ignores `<main>`'s scroll. When it does run, :72 writes `--shell-wash` inline over the dark `0.5` (`globals.css:153`). | low |
| G1-family-auth-shell-14 | `auth-form.tsx:53-55, :66-68, :105-113` | `setError(err.message)` shows «Firebase: Error (auth/invalid-credential).»; closing the Google window is a red banner; title «Accesso non riuscito» also in register. Codes checked in `@firebase/auth` 1.7.9 (`INVALID_LOGIN_CREDENTIALS → auth/invalid-credential`; `auth/invalid-login-credentials` does not exist). | low |
| G1-family-auth-shell-19 | `sidebar.tsx:129`; `bottom-navigation.tsx:38, :71-78` | `pathname === href`: nothing lit on `/ricette/abc[/cooking\|/edit]`; «Altro» has no href and never lights. | low |
| G1-family-auth-shell-20 | `sidebar.tsx:36-43` | «Strumenti AI» holds Pianificatore and Lista della spesa, which call no AI route: the label tells a privacy-minded user the plan goes to a model. | low |
| G1-ui-a11y-design-13 (resized) | `spinner.tsx:21-22`; `categorie/page.tsx:171-175`; `category-selector.tsx:56` | `Spinner` is an unnamed `role="status"` placed after `{...props}` (not overridable): four full-page loaders are silent. Hand-made categories empty `Card`; bare `<div>Caricamento categorie...</div>`. The recipe `text-red-500`/bare `<p>` states are already replaced by 12 and 27; `family-profile-card.tsx:158-160` already uses tokens. | low |
| G2-g2-error-boundaries-3 | `src/app/layout.tsx:24-35` | No `not-found.tsx` in `src/app`: unknown URLs get Next's English «404 This page could not be found.», no way back. | low |

Heirs handed here: 05 (D40 regroup keeping the footer «Impostazioni»; fixed bars and safe area in the
installed app; Google popup in the installed iPhone app), 13 (raw Firebase errors; loader at auth start),
24 (timer chips against header and bars), 26 (list week if pages render before auth), 28 (placement of
`NetworkIndicator`), 31 (what `ProtectedRoute` draws while the Auth state is unknown, its decision 7).
Each is closed in § 3.

---

## 2. Goal and acceptance criteria

Goal: on a phone the page's action bars stay on screen above the bottom navigation while the header
scrolls away; signing in returns to the page asked for with no login page left in the history; the
shell shows a loader instead of a blank screen; navigation marks the current area and groups pages by
what they do; sign-in errors and unknown addresses speak Italian.

- **AC1** — Phone portrait 390×844: on the recipe edit form and in cooking mode, after the window
  scrolls 600 px, the action button is on screen, its bottom edge at or above 764 px (top of the bottom
  nav, which is exactly 80 px tall) and within the last 140 px above it. Proof: E2E `e2e/app-shell.spec.ts`
  «should keep the save bar above the bottom navigation on a phone», «should keep the finish-cooking bar
  above the bottom navigation on a phone» (also asserts the session document on Firestore), «should size
  the bottom navigation to the bars' offset».
- **AC2** — Phone portrait: the header scrolls away with the page (D21). Proof: same E2E tests, header
  `boundingBox().y < -500` after the scroll.
- **AC3** — Desktop 1600×1000 after a full page load: scrolling `<main>` to its end moves `--shell-focus`
  on `.shell-stage` to ≥ 0.99. Proof: E2E «should follow the desktop scroll with the shell glow after a
  full load».
- **AC4** — A signed-out visit to a protected page goes to `/login?next=<page>`; after signing in the
  browser is on that page and the history holds no login entry. Proof: E2E «should come back to the page
  asked for after signing in» (`history.length` unchanged from the first load); Jest `protected-route.test.tsx`,
  `login/page.test.tsx`, `register/page.test.tsx`.
- **AC5** — A `next` that is not an internal path (protocol-relative, normalised to `//host`, absolute,
  `javascript:`, a sign-in page, > 512 chars) lands on `/ricette`. Proof: Jest `auth-redirect.test.ts`;
  E2E «should ignore a next that leaves the app» (positive control `next=/dispensa` in the same test).
- **AC6** — While auth starts, every dashboard page and the sign-in pages show the «Apro il tuo
  ricettario» loader; a signed-in visitor of `/login` never sees the form; a user who signs out on a
  page lands on the bare `/login` (no `next`). Proof: Jest `protected-route.test.tsx`,
  `login/page.test.tsx` and `register/page.test.tsx`.
- **AC7** — Sign-in errors are Italian and keyed on `code`; closing the Google window shows nothing; in
  register mode the title is «Registrazione non riuscita». Proof: Jest `auth-errors.test.ts`,
  `auth-form.test.tsx`.
- **AC8** — The current entry stays lit on sub-pages (`/ricette/abc/cooking` → «Le mie ricette»;
  `/ricette/new` → «Nuova ricetta» only); «Altro» is lit (`aria-current="true"`) on a page of its sheet.
  Proof: Jest `active-nav.test.ts`, `sidebar.test.tsx`, `bottom-navigation.test.tsx`, `more-sheet.test.tsx`.
- **AC9** — Sidebar groups (D40): «Organizza» = Pianificatore, Lista della spesa, Dispensa; «Strumenti
  AI» = Assistente AI only; the footer keeps 05's «Impostazioni» link (outside every group, lit on
  `/impostazioni`) and «Altro» keeps it last; neither mounts a theme picker (D62). Proof: Jest
  `sidebar.test.tsx` «should group the planning tools under Organizza and leave only the assistant under
  Strumenti AI», with 05's tests 14 and 15 still green.
- **AC10** — An unknown address answers HTTP **404** with the Italian page «Pagina non trovata» and a link
  to `/ricette`. Proof: E2E «should answer an unknown address with the Italian 404» (status + body).
- **AC11** — `Spinner` is announced «Caricamento» unless a caller names it or hides it; the categories
  empty state is `EditorialEmptyState`; the selector's loading is a `role="status"` line. Proof: Jest
  `spinner.test.tsx`, 17's `categorie/page.test.tsx` (+1), `category-selector.test.tsx` (new).
- **AC12** — Deleting a recipe replaces its page in the history. Proof: Jest `ricette/[id]/page.test.tsx`
  «should leave no deleted recipe under Back».
- **AC13** — AGENTS.md, CLAUDE.md, DESIGN.md and the code comments no longer say that the window scroll
  keeps `overflow: hidden` ancestors or that the header is sticky. Proof: gate grep (§ 6.4).

---

## 3. Decisions

Owner (the series index § 4, 2026-12-10): **D21** mobile header «Scorre via»; bottom bars fixed for real; code
and DESIGN/AGENTS rewritten to match. **D40** «Organizza» = Pianificatore, Lista della spesa, Dispensa;
«Strumenti AI» = Assistente AI only. **D5** Impostazioni from «Altro» and sidebar (built by 05, kept).
**D62** (2026-12-10) the theme picker lives only on Impostazioni: 05 removed the «Tema» block from the
sidebar footer and the «Tema» row from `MoreSheet`; nothing in this spec mounts `<ThemePicker />`.
**D68** (2026-12-10) signing out with unsaved assistant work asks first: 04's `ConfirmDialog` on the
header «Logout» and 31's on the startup banner «Esci» (`protected-route.tsx`, its `authError` branch)
stay as they leave them; this spec changes only the header's class (:18), and Choice 15's redirect runs after
the confirmed sign-out. **D11** registrations closed: the login hides the Google button
(`login/page.tsx:49`), so 05's iPhone-popup heir needs no code. The adopted choice «la shell si disegna prima
della lettura di users/{uid}» (series index § 4) belongs to 31; this spec changes what `ProtectedRoute` renders while
`loading` and where it redirects; 31's `ProfileGate` (loader inside the shell while the profile decides)
is kept as 31 left it.

Starting state of the navigation (05 leaves it, D5 + D62): `sidebar.tsx` `navGroups` (:25-51) as today
(Dispensa in the core group; «Strumenti AI» = Assistente AI, Pianificatore, Lista della spesa); the
footer slot below the scrolling list (:112) holds one `Link` «Impostazioni» (`Settings` icon) with the
group items' classes and active logic, no «Tema» block; `more-sheet.tsx` `menuItems` = today's seven
entries plus `{ label: 'Impostazioni', icon: Settings, href: '/impostazioni' }` last, no «Tema» row;
`bottom-navigation.tsx` untouched by 05. The regroup (D40) starts from that state: Dispensa leaves the
core group, Pianificatore and Lista della spesa leave «Strumenti AI», the three form «Organizza»; the
Impostazioni link keeps its footer place (05's A-05-1) as `SETTINGS_NAV_ITEM`, last entry of «Altro».

Adopted, reversible:
- **Choice 1 `overflow: clip` on `.shell-stage` and `<main>`**, not a new fixed-bar component: the bars are right,
  the ancestors are wrong. `overflow: hidden` stays declared first as fallback (Safari < 16 = today).
  Desktop unchanged: `clip` + `lg:overflow-y-auto` computes `overflow-x: hidden` (measured).
- **Choice 2 Bottom nav exactly `max-lg:portrait:h-20`**: today 77 px under bars at 80 px leaves a 3 px strip.
- **Choice 3 No `viewport-fit=cover`** (05 T5: the header would sit under the status bar); `pb-safe` stays dead → the dead-code elision after 34.
- **Choice 4 Header `relative z-30`** (drops `sticky top-0`), else `clip` would make it stick against D21.
- **Choice 5 `next` read from `window.location.search` inside the effect**, not `useSearchParams`: no Suspense
  boundary needed on the static sign-in pages (`next/dist/docs/.../use-search-params.md:183`).
- **Choice 6 `router.replace`** for every auth redirect and after a recipe delete.
- **Choice 7 Root `src/app/not-found.tsx` only** (Server Component, no shell): a typed URL or old bookmark needs a
  way back, not a catch-all behind sign-in.
- **Choice 8 Longest-prefix active entry**; «Altro» gets `aria-current="true"` (a button for a set), the sheet
  entry `aria-current="page"`.
- **Choice 9 Group order**: core (Le mie ricette, Categorie, Cotture in corso, Nuova ricetta), «Organizza»,
  «Strumenti AI», (Profilo famiglia, Statistiche), footer Impostazioni. Labelled groups are `role="group"`.
- **Choice 10 Glow opacity in CSS**: `opacity: calc(var(--shell-wash) + var(--shell-focus) * 0.18)`; JS writes
  only `--shell-focus`. Dark keeps its own 0.5 base. The `ambientDrift` animation (`globals.css:39-48`,
  :244) owns `opacity` unless reduced motion (:400-402); with motion the visible effect is the gradient
  alpha (:239-240).
- **Choice 11 Error texts** keyed on `code` (§ 4.2); unknown → «Qualcosa è andato storto. Riprova tra qualche
  istante.», never the English message.
- **Choice 12 `NetworkIndicator` (28, fixed top-centre, ends at 40 px) and timer chips (24, `fixed top-16
  right-4`) stay**: bars are at the bottom and the header no longer sticks, so nothing overlaps.
- **Choice 13 `useShoppingCheckLogReplay()` (29) moves into `DashboardShell`** with the rest of the shell body.
- **Choice 14 The auth-wait loader is this spec's, one text «Apro il tuo ricettario»**: `AuthLoadingScreen`
  (full screen, Auth state unknown) replaces both `null` returns of `ProtectedRoute` and the blank of the
  sign-in pages, with the text of 31's `ProfileGate` (inside the shell, profile deciding): the user sees
  one wait that changes place, not two different sentences. It reverses 31's `null`, declared below.
- **Choice 15 `next` only for a visitor who arrives signed out.** `ProtectedRoute` remembers (a ref, set in an
  effect) that this mount has seen a user; when the user becomes null after that (04's header «Logout»,
  27's banner «Esci» — both behind D68's dialog after 04 and 31), it replaces to the bare `/login`. Reason: the next account to sign in on the same
  phone must not land on the previous account's page (it would show «Ricetta non trovata»).
- **Choice 16 The hash is not carried.** `loginPathFor(pathname, location.search)` gets no `location.hash`: no
  page of the app keeps state in the hash. `safeNextPath` keeps a hash only when `next` itself has one.
- **Choice 17 «Registrati» / «Torna al login» links do not carry `next`**: registrations are closed (D11) and
  the register page only shows the closed message; a new account lands on `/ricette`.

Earlier choice reversed, declared: **31's decision 7 (2026-12-10)** leaves `ProtectedRoute` returning
`null` while `loading` — the blank of the Firebase Auth restore, which reloads the stored user over the
network before the first auth event — and names this spec as the owner of what is drawn then. This
spec reverses that `null` with its own loader (Choice 14): both `null` returns of `ProtectedRoute` (27's
`if (loading)` and `if (!user)`, kept by 31), the `/login` page and the `/register` page render
`AuthLoadingScreen` («Apro il tuo ricettario») instead of nothing. Reason: AGENTS.md:313 requires
`EditorialLoader` for the auth bootstrap, 13 handed the loader to this spec, and the loader fades in
(`animate-fade-up`, 400 ms, `globals.css:184-185`), so a wait of tens of milliseconds shows nothing while
a cold start of the installed app shows the loader instead of a blank page. Reversible: put the `null`
back in `ProtectedRoute` (the login form flash then returns too). AGENTS.md:86 and :139 are rewritten
(they described a model the code lacked).

---

## 4. The solution

### 4.1 Schema and data
Nothing persisted. No Firestore field, rule, index or migration. The only "data" is the `next` query
parameter, untrusted (§ 4.2).

### 4.2 Pure modules (code written and run)

Run in the planning session of 2026-12-10 (runner not in the repo): the three modules transpiled with the
repo's TypeScript and type-checked (strict, `noUnusedLocals`): **0 diagnostics, 55 assertions passed**; 13
mutations applied (each guard removed or weakened): **13/13 red**. The URL parser normalises `/.//evil.example/x` to the path `//evil.example/x`
(also `/a/..//x`, `/%2e//x`), measured; the output check below refuses it.

**`src/lib/utils/auth-redirect.ts` (new)**
```ts
/**
 * Where a sign-in sends the user, and how a protected page asks for it.
 *
 * `next` comes from the address bar: only an internal path is followed. Both moves use
 * `router.replace`, so Back after signing in never lands on /login.
 */

/** Where a sign-in lands when no valid `next` is given. */
export const DEFAULT_AFTER_SIGN_IN = '/ricette';

// The sign-in pages themselves: following `next` to them would loop.
const AUTH_PATHS = ['/login', '/register'];
const MAX_NEXT_LENGTH = 512;
// Placeholder origin used only to let the URL parser normalise the path; never navigated.
const PROBE_ORIGIN = 'http://ricettario.invalid';

/**
 * The internal path a sign-in may go to, or {@link DEFAULT_AFTER_SIGN_IN}.
 *
 * The value is resolved by the URL parser against a placeholder origin and accepted only if
 * it stays on that origin AND its normalised form does not start with `//`: the parser
 * itself turns `/.//host` (or `/a/..//host`) into the path `//host`, which a router would
 * follow as a protocol-relative address. Backslashes, tabs and newlines need no rule of
 * their own: the parser reads them as `//host`, i.e. another origin.
 * Also refused: empty, longer than 512 characters, not starting with `/`, the sign-in pages.
 *
 * @param raw - The decoded `next` query value
 * @returns A path with its query and hash, as normalised by the URL parser
 */
export function safeNextPath(raw: string | null | undefined): string {
  if (!raw || raw.length > MAX_NEXT_LENGTH || !raw.startsWith('/')) return DEFAULT_AFTER_SIGN_IN;

  let url: URL;
  try {
    url = new URL(raw, PROBE_ORIGIN);
  } catch {
    return DEFAULT_AFTER_SIGN_IN;
  }
  if (url.origin !== PROBE_ORIGIN) return DEFAULT_AFTER_SIGN_IN;

  const path = `${url.pathname}${url.search}${url.hash}`;
  if (path.startsWith('//')) return DEFAULT_AFTER_SIGN_IN;
  if (AUTH_PATHS.some(authPath => url.pathname === authPath || url.pathname.startsWith(`${authPath}/`))) {
    return DEFAULT_AFTER_SIGN_IN;
  }
  return path;
}

/**
 * The sign-in target carried by a query string (`location.search`).
 *
 * @param search - `?next=…` or empty
 */
export function nextPathFromSearch(search: string): string {
  return safeNextPath(new URLSearchParams(search).get('next'));
}

/**
 * The login address for a protected page the user could not open.
 *
 * @param pathname - The page asked for (`usePathname()`)
 * @param search - Its query string (`location.search`), `''` when none
 * @returns `/login` alone when the page is the default one, else `/login?next=<encoded path>`
 */
export function loginPathFor(pathname: string, search: string): string {
  const target = safeNextPath(`${pathname}${search}`);
  return target === DEFAULT_AFTER_SIGN_IN ? '/login' : `/login?next=${encodeURIComponent(target)}`;
}
```

**`src/lib/utils/active-nav.ts` (new)**
```ts
/**
 * Which navigation entry is the current page.
 *
 * An entry is current on its own page and on every page below it (`/ricette` on a recipe,
 * its cooking mode and its edit form). When two entries match, the longer href wins, so
 * `/ricette/new` marks «Nuova ricetta», not «Le mie ricette».
 *
 * @param pathname - `usePathname()`
 * @param hrefs - Every href of the navigation being drawn
 * @returns The current href, or null when no entry covers the page
 */
export function activeNavHref(pathname: string, hrefs: readonly string[]): string | null {
  let best: string | null = null;
  for (const href of hrefs) {
    const covers = pathname === href || pathname.startsWith(`${href}/`);
    if (covers && (best === null || href.length > best.length)) best = href;
  }
  return best;
}
```

**`src/lib/utils/auth-errors.ts` (new)**
```ts
/**
 * Firebase Auth errors as the sign-in form shows them: Italian, short, actionable.
 *
 * The form reads the error `code` (`auth/...`), never the English `message`, which is
 * always set on a FirebaseError and would otherwise reach the screen as is.
 */

export type AuthFormMode = 'login' | 'register';

// The user closed or replaced the Google window on purpose: not an error, nothing to show.
const SILENT_CODES = new Set(['auth/popup-closed-by-user', 'auth/cancelled-popup-request']);

const WRONG_CREDENTIALS = 'Email o password non corretti.';

// A Map, not an object literal: a code such as "toString" must not hit Object.prototype.
const MESSAGES = new Map<string, string>([
  ['auth/invalid-credential', WRONG_CREDENTIALS],
  ['auth/wrong-password', WRONG_CREDENTIALS],
  ['auth/user-not-found', WRONG_CREDENTIALS],
  ['auth/invalid-email', "L'indirizzo email non è valido."],
  ['auth/missing-password', 'Scrivi la password.'],
  ['auth/email-already-in-use', 'Esiste già un account con questa email: prova ad accedere.'],
  ['auth/weak-password', 'La password è troppo debole: usa almeno 6 caratteri.'],
  ['auth/too-many-requests', 'Troppi tentativi. Aspetta qualche minuto e riprova.'],
  ['auth/network-request-failed', 'Connessione assente o instabile. Controlla la rete e riprova.'],
  ['auth/popup-blocked', 'Il browser ha bloccato la finestra di Google. Consenti i popup per questo sito e riprova.'],
  ['auth/user-disabled', 'Questo account è stato disattivato.'],
  ['auth/operation-not-allowed', 'Questo metodo di accesso non è attivo.'],
  ['auth/admin-restricted-operation', 'Le registrazioni sono chiuse.'],
]);

const FALLBACK = 'Qualcosa è andato storto. Riprova tra qualche istante.';

/** The `code` of a Firebase error, or null for anything else. */
export function authErrorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) return null;
  const { code } = error as { code: unknown };
  return typeof code === 'string' ? code : null;
}

/**
 * The text to show for a failed sign-in or sign-up.
 *
 * @returns null when nothing must be shown (Google window closed by the user)
 */
export function authErrorMessage(error: unknown): string | null {
  const code = authErrorCode(error);
  if (code && SILENT_CODES.has(code)) return null;
  return (code && MESSAGES.get(code)) || FALLBACK;
}

/** The banner title above the message. */
export function authErrorTitle(mode: AuthFormMode): string {
  return mode === 'register' ? 'Registrazione non riuscita' : 'Accesso non riuscito';
}
```

### 4.3 Navigation data — `src/components/layout/nav-items.ts` (new)
One module replaces the literal lists as 05 leaves them (§ 3 starting state): `navGroups`
(`sidebar.tsx:25-51`, unchanged by 05), 05's footer `Link` literal «Impostazioni», `bottom-navigation.tsx:15-20`
and 05's `menuItems` (`more-sheet.tsx`, today's :15-23 plus «Impostazioni» last); the full file is below
(type-checked in the planning session). No entry and no group carries the theme (D62). Exports `NavItem { href;
label; icon: LucideIcon }`, `NavGroup { label: string | null; items }`, `SIDEBAR_NAV_GROUPS` (order Choice 9;
«Organizza» = `/pianificatore` CalendarDays, `/lista-spesa` ShoppingCart, `/dispensa` Archive; «Strumenti
AI» = `/assistente-ai` Sparkles), `SETTINGS_NAV_ITEM` (`/impostazioni`, Settings — 05's link),
`BOTTOM_NAV_ITEMS` (Ricette, Dispensa, Nuova), `MORE_NAV_ITEMS` (05's list: today's seven in today's
order + `SETTINGS_NAV_ITEM` last), `SIDEBAR_HREFS` (every group href + `SETTINGS_NAV_ITEM.href`, so 05's
footer link is lit on `/impostazioni`), `PHONE_NAV_HREFS`. Docblock: «Organizza holds the local planning tools (none calls an AI
route); the current entry is `activeNavHref()` over the hrefs drawn».

```ts
import type { LucideIcon } from 'lucide-react';
import {
  Archive,
  BarChart3,
  Book,
  CalendarDays,
  Flame,
  Grid3x3,
  PlusCircle,
  Settings,
  ShoppingCart,
  Sparkles,
  Users,
} from 'lucide-react';

/**
 * The app's navigation entries, in one place for the sidebar, the bottom bar and «Altro».
 *
 * The sidebar groups follow what each page does: «Organizza» holds the local planning
 * tools (planner, shopping list, pantry: none of them calls an AI route), «Strumenti AI»
 * only the assistant. The active entry is computed by `activeNavHref()`
 * (`lib/utils/active-nav.ts`) over the hrefs of the navigation being drawn.
 */
export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

export interface NavGroup {
  /** Visible group heading; null = unlabelled group separated by a rule. */
  label: string | null;
  items: NavItem[];
}

export const SIDEBAR_NAV_GROUPS: NavGroup[] = [
  {
    label: null,
    items: [
      { href: '/ricette', label: 'Le mie ricette', icon: Book },
      { href: '/categorie', label: 'Categorie', icon: Grid3x3 },
      { href: '/cotture-in-corso', label: 'Cotture in corso', icon: Flame },
      { href: '/ricette/new', label: 'Nuova ricetta', icon: PlusCircle },
    ],
  },
  {
    label: 'Organizza',
    items: [
      { href: '/pianificatore', label: 'Pianificatore', icon: CalendarDays },
      { href: '/lista-spesa', label: 'Lista della spesa', icon: ShoppingCart },
      { href: '/dispensa', label: 'Dispensa', icon: Archive },
    ],
  },
  {
    label: 'Strumenti AI',
    items: [{ href: '/assistente-ai', label: 'Assistente AI', icon: Sparkles }],
  },
  {
    label: null,
    items: [
      { href: '/profilo-famiglia', label: 'Profilo famiglia', icon: Users },
      { href: '/statistiche', label: 'Statistiche', icon: BarChart3 },
    ],
  },
];

/** Anchored in the sidebar footer, last entry of «Altro». */
export const SETTINGS_NAV_ITEM: NavItem = { href: '/impostazioni', label: 'Impostazioni', icon: Settings };

/** Bottom bar links (phone portrait); the fourth tab, «Altro», opens the sheet below. */
export const BOTTOM_NAV_ITEMS: NavItem[] = [
  { href: '/ricette', label: 'Ricette', icon: Book },
  { href: '/dispensa', label: 'Dispensa', icon: Archive },
  { href: '/ricette/new', label: 'Nuova', icon: PlusCircle },
];

/** «Altro» sheet entries: every page the bottom bar does not link. */
export const MORE_NAV_ITEMS: NavItem[] = [
  { href: '/cotture-in-corso', label: 'Cotture in corso', icon: Flame },
  { href: '/categorie', label: 'Categorie', icon: Grid3x3 },
  { href: '/assistente-ai', label: 'Assistente AI', icon: Sparkles },
  { href: '/pianificatore', label: 'Pianificatore', icon: CalendarDays },
  { href: '/lista-spesa', label: 'Lista della spesa', icon: ShoppingCart },
  { href: '/profilo-famiglia', label: 'Profilo famiglia', icon: Users },
  { href: '/statistiche', label: 'Statistiche', icon: BarChart3 },
  SETTINGS_NAV_ITEM,
];

/** Every sidebar href, footer included: the set `activeNavHref` chooses from. */
export const SIDEBAR_HREFS: string[] = [
  ...SIDEBAR_NAV_GROUPS.flatMap(group => group.items.map(item => item.href)),
  SETTINGS_NAV_ITEM.href,
];

/** Every href reachable from the phone's bottom bar, directly or through «Altro». */
export const PHONE_NAV_HREFS: string[] = [...BOTTOM_NAV_ITEMS, ...MORE_NAV_ITEMS].map(item => item.href);
```

### 4.4 Components
- **`sidebar.tsx`** (signature unchanged): lists from `nav-items`; `activeHref = activeNavHref(pathname,
  SIDEBAR_HREFS)` replaces :129; the link body (:132-156) becomes a local `SidebarLink` with today's
  classes; 05's footer link becomes `<SidebarLink item={SETTINGS_NAV_ITEM} isActive={activeHref ===
  SETTINGS_NAV_ITEM.href} onClose={onClose} />` in the same footer wrapper, outside the scrolling list and
  every group, no «Tema» block (D62); labelled groups `role="group" aria-labelledby="nav-group-<i>"`.
- **`bottom-navigation.tsx`**: `BOTTOM_NAV_ITEMS` + an explicit `<button type="button">` «Altro»;
  `activeHref` over `PHONE_NAV_HREFS`; `moreIsActive = activeHref !== null && !BOTTOM_NAV_ITEMS.some(i =>
  i.href === activeHref)` → active classes + `aria-current="true"`; nav adds `max-lg:portrait:h-20`.
- **`more-sheet.tsx`** (05's sheet, no «Tema» row): `MORE_NAV_ITEMS` replaces `menuItems`; `usePathname()`;
  current entry `aria-current="page"` + `text-primary font-semibold`; label span `relative z-10`
  (AGENTS.md:89, inside a `shell-panel`).
- **`header.tsx:18`** (04's file, Logout behind `ConfirmDialog`, D68): `sticky top-0 z-30` → `relative
  z-30`; nothing else in the header changes.
- **`src/components/auth/auth-loading-screen.tsx` (new)** — the name comes from `aria-label`: a `status`
  takes no name from content. The whole file:
  ```tsx
  import { EditorialLoader } from '@/components/ui/editorial-loader';

  /**
   * Full-screen wait while Firebase Auth restores the session (and, on the sign-in pages,
   * while a signed-in user is being sent on). Replaces the blank screen ProtectedRoute used
   * to return and the login form that flashed before the redirect. The loader fades in
   * (`animate-fade-up`, 400 ms), so a wait of a few tens of milliseconds shows nothing.
   */
  export function AuthLoadingScreen() {
    return (
      <div
        role="status"
        aria-label="Apro il tuo ricettario"
        className="flex min-h-[100dvh] items-center justify-center px-4"
      >
        <EditorialLoader label="Apro il tuo ricettario" compact />
      </div>
    );
  }
  ```
- **`protected-route.tsx`** (on 27/31's file, its `authError` branch untouched): `const hadUserRef =
  useRef(false)`; a first effect `if (user) hadUserRef.current = true` (deps `[user]`); the redirect effect,
  declared after it, `if (!loading && !user && !authError) router.replace(hadUserRef.current ? '/login' :
  loginPathFor(pathname, window.location.search))` (deps + `pathname`); both `return null` →
  `return <AuthLoadingScreen />` (Choice 14).
- **`auth-form.tsx`**: both catches `setError(authErrorMessage(err) ?? '')`; banner `title={authErrorTitle(mode)}`.
- **`spinner.tsx`**: `<div ref={ref} role="status" aria-label="Caricamento" className={…} {...props} />`
  (props last, so callers can rename or hide). In-button spinners get `aria-hidden="true"`:
  `recipe-detail.tsx:90, :167, :202, :231`, `section-proposal-dialog.tsx:87`.
- **`category-selector.tsx`** (17's `isLoading` branch): `<p role="status" className="text-sm
  text-muted-foreground">Caricamento categorie…</p>`.

### 4.5 Pages, layout, CSS
- **`(dashboard)/layout.tsx`**: `DashboardLayout` returns `<ProtectedRoute><DashboardShell>{children}
  </DashboardShell></ProtectedRoute>`; new local `DashboardShell` holds all state, effects and markup, plus
  what 24 (`CookingTimersProvider` + overlay outside the shell div), 28 (`NetworkIndicator` after `Footer`),
  29 (replay hook) and 31 (`<ProfileGate>{children}</ProfileGate>` inside the `animate-fade-in` div) added;
  `ProfileGate` stays exactly there. Effects now mount with `<main>`. `updateShell` drops the `--shell-wash` write
  (:72). `<main>`: `overflow-hidden` → `overflow-clip`.
- **`globals.css`**: `.shell-stage` `overflow: hidden; overflow: clip;` with comment «clip, not hidden:
  hidden makes the stage the scroll container of every sticky bar below 1440px»; `::before` (:242)
  `opacity: calc(var(--shell-wash) + var(--shell-focus) * 0.18)`.
- **`login/page.tsx`** (on 27's effect): `{ user, loading, authError }`; effect `if (user || authError)
  router.replace(nextPathFromSearch(window.location.search))`; `if (loading || user || authError) return
  <AuthLoadingScreen />`. **`register/page.tsx`**: same, gate before the `registrationsEnabled` branch (:22).
- **`src/app/not-found.tsx` (new)** — the whole file:
  ```tsx
  import Link from 'next/link';
  import { Compass } from 'lucide-react';
  import { EditorialEmptyState } from '@/components/ui/editorial-empty-state';

  /**
   * Italian 404 for any address the app does not have (a typed URL, an old bookmark).
   * Next serves it with status 404 for unmatched routes. Rendered inside the root layout,
   * outside the dashboard shell: the link back to the cookbook is the way out. A Server
   * Component on purpose: Next ships this file with every route.
   */
  export default function NotFound() {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center px-4 py-12">
        <EditorialEmptyState
          className="w-full max-w-md"
          icon={<Compass className="h-5 w-5" />}
          eyebrow="Ricettario"
          title="Pagina non trovata"
          description="L'indirizzo non porta a nessuna pagina del ricettario. Forse il link è vecchio o c'è un errore di battitura."
          action={
            <Link
              href="/ricette"
              className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              Torna alle ricette
            </Link>
          }
        />
      </div>
    );
  }
  ```
- **`ricette/[id]/page.tsx`**: 12/24/28's `handleConfirmDelete` (12's three-argument `deleteRecipe`, 24's
  `pruneRecipe`): the `router.push('/ricette')` (today :45)
  inside 28's `mountedRef` guard becomes `router.replace('/ricette')`, guard kept.
- **`categorie/page.tsx`** (17's page) empty branch → `<EditorialEmptyState icon={<Grid3x3 className="h-5
  w-5" />} title="Nessuna categoria" description="Creane una qui sopra: serve a filtrare le ricette e a
  scegliere le portate nel pianificatore." />`.
- Comments: `MealPlanSetupForm.tsx:406-409` → «Sticky below 1440px, where the window scrolls (the shell
  clips, it does not scroll); static from lg»; `recipe-form.tsx:968-969` → «… BottomNavigation, exactly
  h-20»; `auth-context.tsx` `AuthProvider` docblock (today :64-65; 13/27/31 rewrite only the module
  docblock :20-39 and the listener body) → «Children always render; ProtectedRoute shows the loader»; the
  comment above the listener (today :72) → «on mount, then on every sign-in and sign-out».

### 4.6 Routes, rules, E2E support
No route, rule, index or env var. `e2e/support/backend.ts`: new `submitLoginForm(page, user)` (the retrying
fill + «Accedi», today :85-93); `signIn` = goto `/login` + `submitLoginForm` + wait `/ricette$` (unchanged).

### 4.7 Indirect readers

| Reader | Effect |
|---|---|
| `backend.ts:94`, `collaudo-finestre.mjs:65` (wait `/ricette$` after a bare `/login`) | No `next` → still `/ricette`; `fill` auto-waits past the loader. |
| 27's `protected-route.test.tsx`, `login/page.test.tsx` (`push`) | Rewritten to `replace` (§ 6.2). |
| 04's `header.tsx` «Logout» (`ConfirmDialog` when `useAiAssistantHasUnsavedWork()`, D68) and its `header.test.tsx` | Unchanged: only the class at :18 moves. «Annulla» keeps `user`, so no redirect; a confirmed sign-out sets `user` null and Choice 15 replaces to the bare `/login`. |
| 05's `sidebar.test.tsx` (test 15: Impostazioni last link, current on `/impostazioni`, outside `.overflow-y-auto`, no «Tema» radiogroup), `more-sheet.test.tsx` (test 14: Impostazioni last, no «Tema»), E2E «should reach Impostazioni from Altro on a phone», «should persist the theme chosen on Impostazioni» | Same link, same names, same footer place, still no `ThemePicker` (D62). `MoreSheet` now calls `usePathname()`, which returns `null` outside the App Router (`next/dist/client/components/navigation.js:129`) and `activeNavHref` would throw on `null.startsWith`; `jest.setup.ts` mocks no `next/navigation`. So 05's `more-sheet.test.tsx` gains `jest.mock('next/navigation', () => ({ usePathname: jest.fn(() => '/ricette') }))`, and `sidebar.test.tsx`'s fixed mock becomes a settable `jest.fn`. |
| Existing E2E specs at 1280×720 (landscape, below lg: `auth-recipes`, `plan-shopping`, `pantry-cooking`) | The edit-form and cooking bars now stick at `bottom-0` and cover the last 80-120 px of the viewport. Each spec must stay green in phase A; a click the bar intercepts is fixed in the spec by scrolling the target above the bar (`scrollIntoViewIfNeeded` then `page.mouse.wheel(0, 200)`) or by clicking the bar's own button, never by changing the bar. |
| «Registrati» (`login/page.tsx:43`), «Torna al login» (`register/page.tsx:34, :61`) | Carry no `next` (Choice 17): a visitor moving between the two pages lands on `/ricette` after signing in. |
| `PantryDesktopSidebar.tsx:24` `sticky top-0` (lg) | Unchanged: `<main>` still scrolls on lg. |
| `MealPlanSetupForm.tsx:410-416` CTA | Starts sticking below lg (intended). |
| 26's list initial week | Pages still render only with a user: nothing to re-resolve. |
| `globals.css:73-83` `@property` | `calc()` of two registered numbers is valid. |

---

## 5. Constraints and traps

- **AGENTS.md:86 sticky inside `overflow:hidden`** — here this means no ancestor of a page bar may be
  `hidden` below `lg`; inside the pages none is today (grep `overflow-hidden`: cards, collapsibles, sheets).
- **`clip` + `overflow-y: auto` computes `overflow-x: hidden`** — here this means desktop is today's
  behaviour, measured.
- **D21** — here this means the header loses `sticky`; never "fix" it as `fixed`.
- **`max-lg:portrait:` (CLAUDE.md Navigation)** — here this means `h-20`/`bottom-20` stay portrait-only;
  in landscape the bars sit at `bottom-0`.
- **AGENTS.md:19 opaque nav** — here this means the bars keep `bg-background`.
- **AGENTS.md:118 Playwright 1280 px is mobile** — here this means the phone E2E sets 390×844 explicitly.
- **No outer padding in dashboard pages** — here this means the 404 (outside the dashboard) owns its padding.
- **AGENTS.md:68, :312-317 shared states** — here this means `EditorialLoader`/`EditorialEmptyState`, no
  hand-made boxes, no `text-red-*`; tokens only.
- **«This is NOT the Next.js you know»** — here this means `not-found.tsx` per
  `next/dist/docs/01-app/03-api-reference/03-file-conventions/not-found.md`; no `useSearchParams` without Suspense.
- **Open redirect** — here this means `next` only through `safeNextPath`/`nextPathFromSearch`/`loginPathFor`.
- **AGENTS.md:88 hydration** — `loading` starts `true`, so server and client both render the loader.
- **Dark `--shell-wash`** — here this means JS never writes `--shell-wash`.
- **Series rule** — no spec number, D-number or defect id in code, comments or test names.

---

## 6. Tests

### 6.1 Jest, pure
`src/lib/utils/auth-redirect.test.ts` (new) — the cases run in the planning session, grouped:
1. «should keep an internal path with its query and hash» (`/lista-spesa`, `/ricette/abc/cooking?x=1#y`).
   Red if the return drops `search`/`hash`.
2. «should refuse what does not start with one slash» (`null`, `''`, `lista-spesa`, `javascript:alert(1)`,
   `https://evil.example/`). Red without `!raw.startsWith('/')` (`lista-spesa` → `/lista-spesa`).
3. «should refuse an address that leaves the app» (`//evil.example/x`, backslash, tab, newline variants).
   Red without the origin check (`//evil.example/x` → `/x`).
4. «should refuse a path the parser normalises to two slashes» (`/.//evil.example/x`, `/a/..//evil.example`,
   `/%2e//evil.example`). Red without the `path.startsWith('//')` check (returns `//evil.example/x`).
5. «should not send a sign-in back to a sign-in page» (`/login`, `/login?next=/x`, `/login/`, `/register`,
   `/a/../login`; `/loginx` kept). Red with an empty `AUTH_PATHS` or without the `/` sub-path rule.
6. «should refuse an overlong next». Red without the length check.
7. «should read next from the query string» (`?next=%2Flista-spesa`, `?next=%2F.%2F%2Fevil.example`, `''`).
8. «should build the login address with next only when it is not the cookbook» (`/lista-spesa` →
   `/login?next=%2Flista-spesa`; `/ricette` → `/login`; round trip with `?a=1&b=2`). Red if the default
   branch is removed.

`src/lib/utils/active-nav.test.ts` (new):
1. «should keep an entry current on the pages below it» (`/ricette/abc`, `/abc/cooking`, `/abc/edit`, `/ricette/`).
   Red with `pathname === href`.
2. «should prefer the longer href» (`/ricette/new`). Red with first-match.
3. «should not match a longer word» (`/ricettex` → null). Red with `startsWith(href)`.
4. «should cover nothing outside the navigation» (`/sconosciuta` → null).

`src/lib/utils/auth-errors.test.ts` (new):
1. «should speak Italian for wrong credentials whatever the SDK code» (`invalid-credential`,
   `wrong-password`, `user-not-found`). Red if a code is removed from the map.
2. «should stay silent when the user closes the Google window» (two codes → null). Red without `SILENT_CODES`.
3. «should never show the English message» (unknown code, `new Error('Firebase: x')`, string, null,
   `{ code: 42 }`, `{ code: 'toString' }` → fallback). Red with an object-literal map or with `err.message`.
4. «should title the banner by mode». Red with a fixed title.

### 6.2 Jest, components and pages (RTL; `next/navigation` and `useAuth` mocked)
Each line: file — test — the mutation that turns it red.
- `protected-route.test.tsx` (27's): the file's `next/navigation` mock exposes `useRouter: () => ({ push,
  replace })` and a settable `usePathname` (`jest.fn(() => '/lista-spesa')`); tests set
  `window.history.pushState({}, '', '/lista-spesa?x=1')` for `location.search`. 27's test 1 now asserts
  `replace` and `push` not called — red if `!authError` leaves the effect. Test 2 → «should replace the
  address with the login and the page asked for» (`/lista-spesa?x=1` →
  `replace('/login?next=%2Flista-spesa%3Fx%3D1')`, no `push`) — `push` or no `loginPathFor`. New «should show
  the loader while the session is restored» (`getByRole('status', { name: 'Apro il tuo ricettario' })`) —
  `return null`. New «should send a user who signs out to the bare login» (rerender `user` set → `null`:
  `replace('/login')`) — the ref removed (`/login?next=%2Flista-spesa%3Fx%3D1`).
- `login/page.test.tsx` (27's): 27's test → `replace('/ricette')`. New «should send a signed-in user to the
  page asked for» (`?next=%2Fdispensa` → `replace('/dispensa')`) — `next` ignored. New «should not show the
  form while the session is restored» (no `Email` field) — no `loading` gate.
- `register/page.test.tsx` (new): «should send a signed-in user to the page asked for» — `push('/ricette')` kept.
  «should show the loader, not the page, while the session is restored» (`loading: true` →
  `getByRole('status', { name: 'Apro il tuo ricettario' })`, no «Registrazioni disabilitate») — no `loading` gate.
- `auth-form.test.tsx` (new): «should show an Italian message for wrong credentials» (rejects `{ code:
  'auth/invalid-credential', message: 'Firebase: …' }` → «Email o password non corretti.», no /Firebase/) —
  `err.message`. «should say nothing when the Google window is closed» — no silent codes. «should title a
  failed sign-up as a registration» — fixed title.
- `sidebar.test.tsx` (05's, settable `usePathname`): «should keep Le mie ricette current in cooking mode» —
  exact match. «should mark only Nuova ricetta on the new-recipe form» — shortest match. «should group the
  planning tools under Organizza and leave only the assistant under Strumenti AI» (`getByRole('group', {
  name: 'Organizza' })` links: Pianificatore, Lista della spesa, Dispensa; group «Strumenti AI»: Assistente
  AI alone; core group without Dispensa) — an item moved back to 05's grouping. 05's test 15 runs with the
  settable mock set to `/impostazioni` and stays green — red if `SETTINGS_NAV_ITEM.href` leaves
  `SIDEBAR_HREFS` (no `aria-current`) or the footer link moves into `SIDEBAR_NAV_GROUPS` (inside the
  scrolling list).
- `bottom-navigation.test.tsx` (new): «should light Altro on a page of its sheet» (`/pianificatore` →
  `aria-current="true"`) — no `moreIsActive`. «should keep Ricette current on a recipe page» — exact match.
- `more-sheet.test.tsx` (05's, `next/navigation` mock added, § 4.7): «should mark the current page in the
  sheet» (`/statistiche`) — no `activeHref`. 05's test 14 stays green — red if `SETTINGS_NAV_ITEM` is not
  the last entry of `MORE_NAV_ITEMS`.
- `spinner.test.tsx` (new): «should be announced as loading» — no default label. «should let a caller
  rename it» — props spread before the defaults.
- `categorie/page.test.tsx` (17's): «should show the shared empty state when there is no category» — the `Card`.
- `category-selector.test.tsx` (new): «should announce the loading categories» — the bare `div`.
- `ricette/[id]/page.test.tsx` (27's): «should leave no deleted recipe under Back» (`replace`, no `push`) — `push`.

### 6.3 E2E — `e2e/app-shell.spec.ts` (new)
`beforeAll`: `createTestUser('guscio')`; `seedRecipe` «Lasagna fenicottero» (24 ingredients `i1…i24`
«ingrediente fenicottero N» / «100 g», 12 steps «Passo ornitorinco N.»), servings 4. No plan (so the cooking
start asks no meal question). Assertions are on Firestore, on HTTP status, on the browser history and on
measured geometry — never on a screenshot.

```ts
test.describe('phone portrait', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  const NAV_TOP = 844 - 80;

  async function scrollAndMeasure(page: Page, button: Locator) {
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(2000);
    await page.evaluate(() => window.scrollTo(0, 600));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600);
    const bar = await button.boundingBox();
    const header = await page.locator('header').boundingBox();
    return { bar: bar!, header: header! };
  }

  test('should keep the save bar above the bottom navigation on a phone', async ({ page }) => {
    await signIn(page, user);
    await page.goto(`/ricette/${recipeId}/edit`, { waitUntil: 'domcontentloaded' });
    const save = page.getByRole('button', { name: 'Salva Modifiche' });
    await expect(save).toBeAttached();
    const { bar, header } = await scrollAndMeasure(page, save);
    expect(bar.y + bar.height).toBeLessThanOrEqual(NAV_TOP);
    expect(bar.y).toBeGreaterThan(NAV_TOP - 100);
    expect(header.y).toBeLessThan(-500);
  });

  test('should keep the finish-cooking bar above the bottom navigation on a phone', async ({ page }) => {
    await signIn(page, user);
    await page.goto(`/ricette/${recipeId}/cooking`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Avvia modalità cottura' }).click();
    const sessions = () => db.collection('cooking_sessions').where('userId', '==', user.uid).get();
    await expect.poll(async () => (await sessions()).size).toBe(1);
    const finish = page.getByRole('button', { name: 'Termina cottura' });
    await expect(finish).toBeAttached();
    const { bar, header } = await scrollAndMeasure(page, finish);
    expect(bar.y + bar.height).toBeLessThanOrEqual(NAV_TOP);
    expect(bar.y).toBeGreaterThan(NAV_TOP - 140);
    expect(header.y).toBeLessThan(-500);
  });
});
```
Tests 1-2 above. Mutations, each red: `.shell-stage` back to `overflow: hidden` (bar y ≈ 2000+); `<main>`
back to `overflow-hidden`; header back to `sticky top-0` (header y = 0). A bottom nav without `h-20` stays
green here (77 px < 80 px): test 3 holds that rule.
3. «should size the bottom navigation to the bars' offset» (390×844, any dashboard page) — `page.getByRole
   ('navigation', { name: 'Navigazione principale' }).last().boundingBox()` → `height === 80` and `y === 764`.
   Red without `max-lg:portrait:h-20` (77).
4. «should follow the desktop scroll with the shell glow after a full load» (1600×1000) — `signIn`, then
   `page.goto('/ricette/' + recipeId)` (full load: the buggy path), wait for the title heading; `page.locator
   ('main').evaluate(el => { el.scrollTop = el.scrollHeight; })`; `expect.poll(() => page.evaluate(() =>
   parseFloat(getComputedStyle(document.querySelector('.shell-stage')!).getPropertyValue('--shell-focus'))))
   .toBeGreaterThan(0.99)`. Red if the effect lives again in a component mounted with the loader (stays 0).
5. «should come back to the page asked for after signing in» — fresh context (no session):
   `await page.goto('/lista-spesa', { waitUntil: 'commit' })`; `const entries = await page.evaluate(() =>
   history.length)` (taken before hydration, so before any redirect); `waitForURL(/\/login\?next=%2Flista-
   spesa$/)`; `submitLoginForm(page, user)`; `waitForURL(/\/lista-spesa$/)`; `expect(await page.evaluate(()
   => history.length)).toBe(entries)`. Red with `push` in `ProtectedRoute` or in the login page (one or two
   entries more), or without `next` (URL `/ricette`).
6. «should ignore a next that leaves the app» — fresh context: `goto('/login?next=%2F.%2F%2Fevil.example%2Fx')`,
   `submitLoginForm` → `waitForURL(/\/ricette$/)` and `new URL(page.url()).host` equals the app's host.
   Positive control in the same test, now signed in: `goto('/login?next=%2Fdispensa')` → the page's effect
   replaces to `/dispensa` (`waitForURL(/\/dispensa$/)`). Red without the `//` output check (the browser
   leaves for `evil.example`), or if `next` is ignored (control stays on `/ricette`).
7. «should answer an unknown address with the Italian 404» — `const response = await
   page.goto('/ricetta-inesistente/fenicottero')`; `expect(response?.status()).toBe(404)`; heading «Pagina
   non trovata» visible; link «Torna alle ricette» `href="/ricette"`. Red without `not-found.tsx` (English
   default body).

### 6.4 Gates
`node ~/.claude/processi-collaudo.mjs` → 0 (first, WORKFLOW.md:224-226); `npx tsc --noEmit`; `npm run test`;
`npx next build --webpack` (proves the login/register pages still prerender without Suspense); grep gate:
`grep -n "Below 1440px window scroll remains" AGENTS.md` → 0, ``grep -n "breaks inside \`.shell-stage\`" CLAUDE.md``
→ 0, `grep -rn "cancels position:sticky" src` → 0, `grep -rn "router.push('/login')" src` → 0,
`grep -rn "text-red-" src/app` → 0; `npm run test:e2e` last.

---

## 7. Guided verification

Fixtures (throwaway `e2e/scratch/guscio-seed.ts` through `e2e/support/backend.ts`): user `collaudo-guscio`;
recipes «Lasagna fenicottero» (24 ingredients, 12 steps) and «Polpette ornitorinco» (3 ingredients); a
cooking session opened on the lasagna by the script.

- **A — Invarianza.** Expected: `npx tsc --noEmit` clean; the whole suite and Jest green; `signIn` and `collaudo-finestre` still land
  on `/ricette` from a direct `/login`.
- **B — Cambio di contesto.** Expected: a context with no session asking `/lista-spesa` is at
  `/login?next=%2Flista-spesa`; after the fixture signs in, at `/lista-spesa`, `history.length` equal to the value read right after the
  first `goto` (1 in a fresh context). Then «Logout» on `/lista-spesa` → the address is the bare `/login`, no
  `next`; a second fixture user signs in from there → `/ricette`, never the first user's page.
- **C — Comportamento nuovo.** Scratch Playwright script, expected before running: measuring the sticky container of the button
  (`button.locator('xpath=ancestor::div[contains(@class,"sticky")][1]')`; the button itself ends 16 px
  higher, `py-4` / `pb-4`): (1) 390×844, edit form and cooking: container bottom 764 ± 1, header y < −500;
  (2) 844×390 landscape: container bottom 390 ± 1; (3) 1600: `--shell-focus` 1 at the end of `<main>`; in dark mode, under
  `page.emulateMedia({ reducedMotion: 'reduce' })` (the drift animation owns `opacity` otherwise), the
  `opacity` of `.shell-stage::before` (`getComputedStyle(el, '::before')`) is 0.5 at the top and 0.68 at
  the end; (4) wrong password on the emulator → banner «Email o password non corretti.», no «Firebase»
  text; (5) `/ricette/abc/cooking` sidebar current «Le mie ricette».
- **D — Sotto la UI.** `request.get('/qualunque/indirizzo')` → 404, body contains «Pagina non trovata».
  `request.get('/login?next=%2F%2Fevil.example', { maxRedirects: 0 })` → 200 and no `Location` header (the
  server never follows `next`: the move is the client's, through `safeNextPath`). The fixture user's
  documents (recipes, the cooking session) have the same `updateTime` before B and after E: nothing in this
  spec writes.
- **E — Casi negativi (pair).** Own: `next=/dispensa` → `/dispensa`. Foreign: `next=//evil.example`,
  `next=/.//evil.example`, `next=https://evil.example` → `/ricette`, same host.
- **F — Giro guidato** (`node scripts/collaudo-finestre.mjs --email=<fixture> --password=<fixture> …` for
  F1, F4, F5; F2-F3 through the throwaway `e2e/scratch/guscio-tour.mjs`, which imports `openTourWindows` and
  passes 24's `localStorage` option (the CLI has no theme or timer flag): F3 `localStorage: { theme: 'dark' }`,
  F2 `localStorage: { ['cooking_timers:' + uid]: JSON.stringify({ v: 1, timers: [<one running timer on the
  lasagna>] }) }` (24's key and payload). One item per message, windows closed by the agent after each OK):
  1. `--width=390 --height=844 --url=/ricette/<lasagna>/edit`: scroll; «Salva Modifiche» stays right on top
     of the bottom bar with no strip of page between them; the header leaves. Bug: bar behind the nav, a
     gap, or a header that stays.
  2. 390×844, `/ricette/<lasagna>/cooking` (session open, one timer seeded by the scratch script): «Termina cottura» pinned; the timer chip top-right does not cover the bar or the network pill.
  3. 1600, theme «Scuro» seeded by the scratch script, `/ricette/<lasagna>` opened as a fresh window (a full
     load, the path that was broken): scrolling the recipe to the end brightens the warm glow in the two
     corners a little (the gradient alpha follows `--shell-focus`; with motion on, the drift animation owns
     `opacity`). Bug: no change while scrolling, or a sudden jump.
  4. 1600 `--url=/ricette/<lasagna>/cooking`: sidebar groups (core, «Organizza», «Strumenti AI» with the
     assistant alone), «Le mie ricette» lit; at the bottom, outside the groups, the «Impostazioni» link and
     no theme picker. Bug: Dispensa still in the core group, a planning page under «Strumenti AI», or the
     «Impostazioni» link gone or scrolling with the list.
  5. `--width=390 --url=/pianificatore` then `/pagina-inesistente`: «Altro» lit; the 404 page in Italian with
     «Torna alle ricette». Not covered by the tour: the sign-in error banner's look (Jest covers the text; the
     helper always signs in) and the installed iPhone app (owner step R2).
- **G — Ripristino.** Windows closed with `--chiudi`; fixture users and documents deleted; scratch scripts
  deleted; emulators and servers stopped, `node ~/.claude/processi-collaudo.mjs` → 0; the outcome recorded in
  `doc/guide/guided-testing.md` and in one line of CLAUDE.md «Guided tests closed».

---

## 8. Rollout

- Firestore rules/indexes: none. Environment variables: none. No order constraint.
- Owner-only steps, after the deploy:
  - R1 — On the Android phone, open a recipe → «Modifica» → scroll down. Expected: «Salva Modifiche» stays
    on top of the bottom bar; the title bar «Il Mio Ricettario» scrolls away.
  - R2 — On the phone with the app installed (05), on «Lista della spesa» tap «Logout» (nothing unsaved in the Assistente AI, so no question, D68). Expected: the login
    page, its address without `next`. Close the app, open a bookmark to the shopping list, sign in.
    Expected: back on the shopping list; the Android Back gesture does not show the login page.
  - R3 — Type `<app address>/prova-fenicottero`. Expected: «Pagina non trovata» in Italian.
- Closing measure: `e2e/app-shell.spec.ts` green in the whole run, R1-R3 as expected.

---

## 9. Documentation

Net deltas per document, measured in the planning session on the drafted sentences; the session measures
each file before and after.

| Document | Change | Net delta |
|---|---|---|
| `CLAUDE.md` — outside the two blocks | Critical Patterns › Navigation: new bullet «Nav entries live in `components/layout/nav-items.ts` (groups: core, «Organizza», «Strumenti AI» = pages calling an AI route); current entry = `activeNavHref()`. Auth redirects use `router.replace` and pass `next` only through `lib/utils/auth-redirect.ts` — AGENTS.md «Post-sign-in `next`»» (+291). Theming and desktop scroll, bullet :174 «`position: sticky` breaks inside `.shell-stage` …» (no earlier spec of the series rewrites it; 05 adds a separate bullet in the same block) rewritten to «Below 1440px the window scrolls: `.shell-stage` and `<main>` use `overflow: clip`, never `hidden`, so page bars stick above the `h-20` bottom nav; the header scrolls away. Desktop (≥1440px) uses an app-shell: fixed-height shell, internal `<main>` scroll — header/sidebar/footer stay put without sticky» (+103). The detail (open-redirect trap, `clip` + `auto`, nav height) lives in AGENTS.md. | +394 (≤ 450) |
| `CLAUDE.md` — «Recent Changes» | This spec's dated entry REPLACES the one present (one entry only): page bars pinned above the bottom nav on phones, header scrolls away; sign-in returns to the page asked for with `replace`; Italian sign-in errors and 404; auth-wait loader; sidebar «Organizza» (D40). | the session measures new entry − replaced entry |
| `CLAUDE.md` — «Guided tests closed» | One line for this guided test added; the oldest line of the block removed (the block keeps the latest 8; the full record stays in `doc/guide/guided-testing.md`). | ≈ 0 |
| `AGENTS.md` | Quick Reference row «`position: sticky` inside `overflow:hidden`» (:86; no earlier spec rewrites it) rewritten: symptom «below 1440px that ancestor never scrolls (the window does), so a page bar acts as static»; fix «shell ancestors use `overflow: clip` (`hidden` declared first as fallback), never `hidden`; on desktop `clip` + `lg:overflow-y-auto` computes `overflow-x: hidden` and `<main>` is the scroller» — removes «Don't rely on `sticky` inside `.shell-stage`» and the «Alternative: `overflow: clip`» clause (−143). §1 Scroll model paragraph (:139), starting from the text spec 05 leaves (05's «Impostazioni» link sentence kept as 05 writes it): «(no `sticky` — it wouldn't work inside `overflow:hidden`, see Quick Reference)» → «(no `sticky` needed: `<main>` is the scroller)»; «Below 1440px window scroll remains.» → «Below 1440px the window scrolls and the stage and `<main>` clip: page bars stick, the header scrolls away.» (+39). §1 heading «**Sticky button above the bottom nav:**» (:141) rewritten to «… (the portrait bottom nav is exactly `h-20`, so `bottom-20` meets its top edge):» (+78). §6 Delight shared states, bullet `EditorialLoader` (:313) rewritten «(auth bootstrap via `AuthLoadingScreen`, …)» (+24). New Quick Reference row «Post-sign-in `next`» — new row: no existing row covers it («`/.//host` normalises to `//host`, an open redirect through `/login?next=`; read `next` only through `safeNextPath()` / `nextPathFromSearch()` / `loginPathFor()`; every auth redirect is `router.replace`; a user who signs out goes to the bare `/login`») (+391). | +389 |
| `DESIGN.md` | §5 Navigation (:190), starting from the text spec 05 leaves (05 appends its Settings sentence): one sentence appended after 05's «Pages are grouped by what they do: in the sidebar «Organizza» holds planner, shopping list and pantry, «Strumenti AI» only the pages that call the AI. An entry stays lit on its sub-pages; «Altro» lights for the pages of its sheet. On phones the header scrolls away and a page's action bar stays pinned above the bottom bar.» | +324 |
| `Draft Release Temp.md` | Improvements :153 («Improved the navigation sidebar with semantic grouping — AI tools (…) grouped under a clear "AI Tools" section label …»; no earlier spec rewrites it) rewritten to the final grouping («Organize» with Meal Planner, Shopping List and Pantry; AI Assistant alone under «AI Tools»; highlight on sub-pages; «Altro» lit on phones) (+53). Bug Fixes, four new bullets: bars pinned above the bottom navigation on phones; sign-in returns to the page asked for and Back no longer bounces through login (also after deleting a recipe); Italian sign-in errors, closing the Google window not an error; Italian «Pagina non trovata». Improvements, one new bullet: loading screen «Apro il tuo ricettario» instead of a blank page (+625). | +678 |
| `WORKFLOW.md` § 3 | Starting from the text spec 31 leaves, the `Browser tests:` line keeps its shape: test count (+7, `e2e/app-shell.spec.ts`), whole-run time and date remeasured in place. | ±10 |
| `doc/guide/guided-testing.md` | Full record of this guided test (phases A-G, outcomes, owner steps R1-R3). | +700 |
| Code comments | listed in § 4.4-4.5. | n/a |
README, SETUP, pantry-matching: no change.

---

## 10. Out of scope

| Deferred item | Heir |
|---|---|
| `pb-safe` without `viewport-fit=cover` (dead utility: the half of G1-family-auth-shell-21 left after the header) | dead-code elision after 34 (series index § 10) |
| Two parallel `useAuth`; unused `router` in `AuthForm` | dead-code elision after 34 (series index § 10) |
| `min-h-screen` on login/register (`login/page.tsx:25`, `register/page.tsx:24, :46`, `src/app/page.tsx:6`) | 33 colors-touch-a11y |
| Sheet/dialog animations, `ThemePicker` touch size, theme-color with a forced theme | 33 colors-touch-a11y |
| `header.test.tsx:39` negative assertion that cannot fail | 34 docs-tests-alignment |
| `error.tsx` / `global-error.tsx` (no custom error boundary) | next planning session, area «redesign» |
| `router.push('/cotture-in-corso')` after «Termina cottura» (Back returns to the closed cooking page) | next planning session, area «redesign» |
| Raw `err.message` in `family-profile-card.tsx:91`, in the planner page's toasts and on the assistant page | 30 family-profile (profile card); 08 and 09 (planner: only a `PlannerError`'s own Italian text reaches a toast); next planning session, area assistente-ai-ricetta (assistant page) |
| Landing page `src/app/page.tsx` unreachable behind the permanent redirect | dead-code elision after 34 (series index § 10) |
| A dashboard-shell 404 (catch-all under `(dashboard)`) | next planning session, area «redesign» |

---

## 11. Contracts and files

Created (new): `safeNextPath(raw: string | null | undefined): string`, `nextPathFromSearch(search: string):
string`, `loginPathFor(pathname: string, search: string): string`, `DEFAULT_AFTER_SIGN_IN` —
`src/lib/utils/auth-redirect.ts`; `activeNavHref(pathname: string, hrefs: readonly string[]): string | null`
— `src/lib/utils/active-nav.ts`; `authErrorCode`, `authErrorMessage(error: unknown): string | null`,
`authErrorTitle(mode: AuthFormMode): string`, `AuthFormMode` — `src/lib/utils/auth-errors.ts`; `NavItem`,
`NavGroup`, `SIDEBAR_NAV_GROUPS`, `SETTINGS_NAV_ITEM`, `BOTTOM_NAV_ITEMS`, `MORE_NAV_ITEMS`, `SIDEBAR_HREFS`,
`PHONE_NAV_HREFS` — `src/components/layout/nav-items.ts`; `AuthLoadingScreen()` —
`src/components/auth/auth-loading-screen.tsx`; `submitLoginForm(page: Page, user: TestUser): Promise<void>`
— `e2e/support/backend.ts`.

Used (unchanged): AuthContext `{ user; loading; authError; retryAuthSync }` and `QueryStateBanner` (27);
`ProfileGate({ children })`, `contentGate`, `loading` = Auth state unknown only (31); the startup banner
«Esci» behind D68's dialog (31); the header «Logout» behind `ConfirmDialog` and
`useAiAssistantHasUnsavedWork()` (04); `NetworkIndicator` (28); `useShoppingCheckLogReplay(): void` (29);
`CookingTimersProvider`, `CookingTimersOverlay(): JSX.Element | null`, `pruneRecipe(recipeId: string,
keepSessionId: string | null): void` from
`useCookingTimers()` (24); `deleteRecipe(recipeId: string, userId: string, sessionIds: string[]):
Promise<'deleted' | 'already-gone'>` and `RecipeNotFound` (12); route `/impostazioni` and its footer and «Altro»
links (05); `ThemePicker` mounted only on Impostazioni (05, D62).

Files — new: `src/lib/utils/auth-redirect.ts`, `src/lib/utils/auth-redirect.test.ts`,
`src/lib/utils/active-nav.ts`, `src/lib/utils/active-nav.test.ts`, `src/lib/utils/auth-errors.ts`,
`src/lib/utils/auth-errors.test.ts`, `src/components/layout/nav-items.ts`,
`src/components/auth/auth-loading-screen.tsx`, `src/app/not-found.tsx`,
`src/components/auth/auth-form.test.tsx`, `src/components/layout/bottom-navigation.test.tsx`,
`src/components/ui/spinner.test.tsx`, `src/components/recipe/category-selector.test.tsx`,
`src/app/(auth)/register/page.test.tsx`, `e2e/app-shell.spec.ts`. Changed: `src/app/globals.css`,
`src/app/(dashboard)/layout.tsx`, `src/components/layout/header.tsx`, `src/components/layout/sidebar.tsx`,
`src/components/layout/bottom-navigation.tsx`, `src/components/layout/more-sheet.tsx`,
`src/components/auth/protected-route.tsx`, `src/components/auth/auth-form.tsx`,
`src/app/(auth)/login/page.tsx`, `src/app/(auth)/register/page.tsx`, `src/components/ui/spinner.tsx`,
`src/components/recipe/recipe-detail.tsx`, `src/components/recipe/section-proposal-dialog.tsx`,
`src/components/recipe/category-selector.tsx`, `src/app/(dashboard)/categorie/page.tsx`,
`src/app/(dashboard)/ricette/[id]/page.tsx`, `src/components/meal-planner/MealPlanSetupForm.tsx`,
`src/components/recipe/recipe-form.tsx`, `src/lib/context/auth-context.tsx` (comments),
`e2e/support/backend.ts`; existing tests of § 6.2: `src/components/auth/protected-route.test.tsx` (27),
`src/app/(auth)/login/page.test.tsx` (27), `src/components/layout/sidebar.test.tsx` (05),
`src/components/layout/more-sheet.test.tsx` (05), `src/app/(dashboard)/categorie/page.test.tsx` (17),
`src/app/(dashboard)/ricette/[id]/page.test.tsx` (27); documents: `CLAUDE.md`, `AGENTS.md`,
`DESIGN.md`, `Draft Release Temp.md`, `WORKFLOW.md`, `doc/guide/guided-testing.md`.

---

## 12. Size and model

**M — Opus 5.5 · medium.** Many small files in one area, but the `next` parameter is a security surface
(the URL parser turns `/.//host` into `//host`, § 4.2) and the spec reads a shared contract (27's
`authError`) and edits files that eleven earlier specs reshape (header, navigation, layout, protected
route, login, recipe pages). Medium suffices: every criterion is closed by a test written in § 6.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **M**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/32-app-shell.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/32-app-shell.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 32 nella tabella dell'indice passano a «implemented <data>»
```
