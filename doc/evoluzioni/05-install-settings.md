# 05 — Installable app (web manifest, icons) and the new Impostazioni page

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: none · **Size**: M · **Model**: Sonnet 5.5 · medium

Line numbers: commit de6e64a, 2026-12-10. Series labels (spec numbers, D/A numbers, gap ids) live in
this spec and in the series index only: never in code, comments or test names.

## 1. The problem today

No audit defect is assigned: this is a new feature asked by the owner on 2026-12-10, in the owner's words:
«sarebbe comodo dalle impostazioni un tasto per scaricare l'app sul telefono (sia android che Ios se
possibile) e quando l'app è scaricata evitare di vedere il banner sopra che mostra l'url». The photo the owner
sent (Android, not stored anywhere tracked) shows a home-screen shortcut opened with the browser bar
(page title, the `…vercel.app` URL, the ⋮ menu): that is what Chrome does for a shortcut to a site
with no web manifest. The gaps below are the code facts behind it (ids exist only in this spec).
The spec also closes the audit finding G1-dead-code-4: `APP_NAME` in `src/lib/utils/constants.ts:1`
is exported and read by nothing (`grep -rn "APP_NAME" src` → that line only); the constant moves to
`src/lib/utils/app-identity.ts`, where the manifest and the layout read it.

| Id | Where | What the code does today | Severity |
|---|---|---|---|
| GAP-1 | repo tree | No web manifest and no static assets: `git ls-files` lists nothing under `public/`, no `src/app/manifest.*`, no service worker (checked with `git ls-files \| grep -iE "^public/\|manifest\|sw\.\|service-?worker"` → empty). `grep -rn "serviceWorker\|beforeinstallprompt\|display-mode" src` → empty. A home-screen entry is therefore a plain shortcut: it opens with the browser bar. | Medium (the owner's visible complaint) |
| GAP-2 | `src/app/layout.tsx:19-22` (`metadata`) | Exports only `title: 'Il Mio Ricettario - Gestisci le tue ricette'` and `description`. No `manifest` link (Next adds it by itself once `src/app/manifest.ts` exists), no `viewport` export, no theme color, no home-screen title. On iOS the label proposed by «Aggiungi alla schermata Home» comes from this long title. | Medium |
| GAP-3 | `src/app/layout.tsx:27-29` | A hand-written `<meta name="viewport" content="width=device-width, initial-scale=1" />` inside `<head>`. Next 16 already emits the same tag by default (`node_modules/next/dist/lib/metadata/default-metadata.js:23-31`, `createDefaultViewport()` returns `width: 'device-width', initialScale: 1`), so every page carries the viewport meta twice. Harmless today; it becomes a trap the moment a `viewport` export is added (two sources of truth). | Low |
| GAP-4 | `src/components/layout/more-sheet.tsx:15-23, 65-71` (`MoreSheet`) | Seven links and a «Tema» row with `<ThemePicker />`; no settings entry. | Low |
| GAP-5 | `src/components/layout/sidebar.tsx:25-51` (`navGroups`), `:163-173` | Nav groups plus a footer «Tema» block with `<ThemePicker />`; no settings entry. | Low |
| GAP-6 | `src/app/(dashboard)/` | No `impostazioni/` route: there is no settings page at all. The theme picker is the only setting and lives in two places (GAP-4, GAP-5). | Low |

Facts that shape the design (read now):
- `/` never renders: `next.config.js:10-19` redirects `/` → `/ricette` permanently. `start_url` must be
  `/ricette`; `ProtectedRoute` (`src/components/auth/protected-route.tsx:15-19`) sends a signed-out user
  to `/login`, and the login form goes back to `/ricette` (`src/app/(auth)/login/page.tsx:20`).
- `Providers` (`src/components/providers.tsx:16-73`) wraps every page, login included: the only place
  that sees the first page the user opens.
- The app icon exists as `src/app/icon.svg` (100×100 viewBox, circle `fill="#A05C38"`) and
  `src/app/apple-icon.png` (180×180, Next emits `apple-touch-icon` for it). No PNG at 192/512.
- Theme tokens: `src/app/globals.css:88` `--background: 97% 0.01 75` (`:root`), `:125`
  `--background: 16% 0.012 65` (`.dark`). OKLCH components only (AGENTS.md §6).
- `ThemePicker` (`src/components/ui/theme-picker.tsx:52-93`) is self-contained (`useTheme`, mounted
  guard, View Transition); it moves without change.
- Next 16.4.6 docs in `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/01-metadata/manifest.md`:
  `app/manifest.ts` returning `MetadataRoute.Manifest`, served at `/manifest.webmanifest` (also
  `node_modules/next/dist/lib/metadata/is-metadata-route.js:205`). `viewport` export:
  `.../04-functions/generate-viewport.md` (`themeColor` with `media` pairs). `appleWebApp.title` alone
  emits only `<meta name="apple-mobile-web-app-title">`
  (`node_modules/next/dist/lib/metadata/metadata-elements.js:446-458`; `mobile-web-app-capable` only
  when `capable` is set).
- `MetadataRoute.Manifest` (`node_modules/next/dist/lib/metadata/types/manifest-types.d.ts`) has `id`,
  `lang`, `scope`, icon `purpose: 'any' | 'maskable' | 'monochrome'`.

---

## 2. Goal and acceptance criteria

Goal: the app is installable on Android and iPhone and, once installed, opens full-screen without
the browser bar; a new «Impostazioni» page, reached from «Altro» (last entry) and from the sidebar
footer (outside every nav group), gathers the theme and «Installa l'app». The theme picker exists
on that page only (D62). No service worker, no offline mode.

| AC | Criterion | Closing proof |
|---|---|---|
| AC1 | `GET /manifest.webmanifest` → 200, `content-type` contains `application/manifest+json`; body has `id '/'`, `name 'Il Mio Ricettario'`, `short_name 'Ricettario'`, `lang 'it'`, `start_url '/ricette'`, `scope '/'`, `display 'standalone'`, `background_color` and `theme_color` = `THEME_COLOR_LIGHT`, three icons. | Jest `app-identity.test.ts` «builds the manifest…»; E2E `install-settings.spec.ts` «should serve the web manifest…» (HTTP status + JSON) |
| AC2 | Every page links the manifest and Chromium parses it without errors as a standalone app with three icons. | E2E «should link a manifest Chromium parses as a standalone app» — CDP `Page.getAppManifest` on `/login`: `url` ends with `/manifest.webmanifest`, `errors` `[]`, `manifest.display === 'kStandalone'`, `manifest.icons.length === 3` |
| AC3 | `/icons/icon-192.png`, `/icons/icon-512.png`, `/icons/icon-maskable-512.png` → 200 `image/png`, each PNG's IHDR width/height equal to the declared `sizes`. | Jest «every declared icon is a PNG of its declared size» (reads `public/icons/`); E2E «should serve every manifest icon…» (HTTP + IHDR) |
| AC4 | `THEME_COLOR_LIGHT` / `THEME_COLOR_DARK` are the hex of the `--background` tokens of `:root` / `.dark`; the page head carries exactly two `theme-color` metas (light and dark media). | Jest «theme colors mirror the background tokens» (parses `globals.css`, converts OKLCH → hex); E2E «should emit one viewport meta and a light/dark theme-color pair» |
| AC5 | One `<meta name="viewport">` per page (GAP-3 closed). | E2E same test: `meta[name="viewport"]` count 1 |
| AC6 | No service worker is registered by the app. | E2E «should register no service worker» → `navigator.serviceWorker.getRegistrations()` length 0 after visiting `/ricette` and `/impostazioni` |
| AC7 | `/impostazioni` exists behind sign-in, is reached from «Altro» (phone portrait, last entry) and from the sidebar footer (desktop, phone landscape drawer), where the link sits below the scrolling item list and outside every nav group. | Jest `more-sheet.test.tsx` (link `href="/impostazioni"`, last link), `sidebar.test.tsx` (link `href="/impostazioni"`, last link of the nav, not inside the scrolling list); E2E «should reach Impostazioni from Altro on a phone» (URL `/impostazioni` after the taps) |
| AC8 | The theme picker lives only on Impostazioni (D62): no «Tema» row in «Altro», no «Tema» block in the sidebar footer; choosing «Scuro» on Impostazioni is persisted by `next-themes`. | Jest: `MoreSheet` and `Sidebar` render no `radiogroup` «Tema»; E2E «should persist the theme chosen on Impostazioni» → no `radiogroup` «Tema» on `/ricette`, then on `/impostazioni` `localStorage.theme === 'dark'` and `<html>` has class `dark` |
| AC9 | The install panel shows exactly one guide per environment: installed app → «Stai già usando l'app installata.»; installed from this tab → «App installata…»; iPhone/iPad → three steps; browser dialog available → button «Installa l'app», which stays on screen, disabled, while the browser dialog is open; Android without dialog → menu steps; otherwise → the computer hint. Under the iPhone and Android steps one line says «Se l'hai già installata, aprila dall'icona «Ricettario» sulla schermata Home.» | Jest `install-guide.test.ts` (decision table) and `install-app-panel.test.tsx` (one render per guide) |
| AC10 | The browser dialog is captured on whichever page fires it, survives client navigation, opens once on the button, and an accepted install switches the panel to «App installata». | Jest `useInstallPrompt.test.ts`; E2E «should open the browser install dialog captured on another page» (synthetic `beforeinstallprompt` on `/ricette`, client navigation, click, `prompt()` called once, text «App installata») |
| AC11 | On the owner's real phones, after deploy: installed from Android Chrome and from iPhone Safari, the icon is labelled «Ricettario» and the app opens without the browser bar. | Owner steps R3-R6 in § 8 (not automatable: real devices, real install UI) |

---

## 3. Decisions

Owner decisions that apply (D5, D6 in the series index § 4, «Richieste aggiunte dal proprietario»; D62 from
the owner's 2026-12-10 answers):
- **D5 (2026-12-10)** — «Installa l'app» sits on a NEW «Impostazioni» page, reachable from «Altro» and
  from the sidebar, which gathers theme and installation.
- **D6 (2026-12-10)** — label under the icon «Ricettario» (`short_name`); full name «Il Mio
  Ricettario» stays `name`.
- **D62 (2026-12-10)** — the theme picker sits ONLY on Impostazioni: the «Tema» row leaves
  `MoreSheet` and the «Tema» block leaves the sidebar footer; nothing else mounts `<ThemePicker />`.
  On desktop a theme change goes from one click to two (link + radio): accepted by the owner.

Adopted by the planner, reversible (series index § 4):
- **A1 (2026-12-10)** — the installed app needs the network: no offline use.
- **A2 (2026-12-10)** — on iPhone the panel shows three steps (Apple exposes no install API).
- **A3 (2026-12-10)** — no service worker. Two Android paths, both specified: dialog if
  `beforeinstallprompt` arrived, manual menu steps otherwise. The sources disagree on whether Chrome's
  dialog still needs a fetch handler; A3 makes the spec independent of that.

Adopted in this spec, reversible:
- **A-05-1 Where the «Impostazioni» entry sits.** Sidebar: one link in the footer slot the «Tema»
  block leaves (D62), below the scrolling item list (`min-h-0 flex-1 overflow-y-auto` wrapper,
  `sidebar.tsx:112`) and outside `navGroups` and every labelled group, so it stays visible without
  scrolling and is the last link of the nav. «Altro»: the last entry of `menuItems`. Spec 32, which
  regroups the sidebar («Organizza», D40) and moves the lists to `nav-items.ts`, keeps it there as its
  own `SETTINGS_NAV_ITEM` drawn in the footer, never inside a group (spec 32 § 4.3, A9). Reversible:
  move the link into a group.
- **A-05-2 `start_url: '/ricette'`, `scope: '/'`, `id: '/'`.** `/` is a permanent redirect
  (`next.config.js:10-19`); an explicit `id` keeps the installed identity stable if `start_url` ever
  changes. No `orientation` (the app has a designed landscape mode).
- **A-05-3 `theme_color` and `background_color` = cream (`THEME_COLOR_LIGHT`).** The header is cream;
  terracotta as a status bar would break the Stamp Rule (DESIGN.md §2, ≤10% terracotta). The page
  overrides with a light/dark `theme-color` pair on `prefers-color-scheme`.
- **A-05-4 Hex mirrors of the tokens, guarded by a test**, not `oklch()` strings: the manifest colour
  is read by the OS launcher and splash screen, where OKLCH support is not established; hex is.
- **A-05-5 `preventDefault()` on `beforeinstallprompt`.** Chrome's own mini-infobar does not appear;
  the Impostazioni button is the in-app way in, and the browser menu keeps its «Installa app» entry.
  Reason: the standard pattern that keeps `prompt()` usable later.
- **A-05-6 `appleWebApp: { title: 'Ricettario' }`.** Emits only `apple-mobile-web-app-title`, so the
  iOS «Aggiungi» sheet proposes «Ricettario» (D6) instead of the 50-character page title. No
  `capable`, no `statusBarStyle`, no startup images: the sources discourage the `apple-mobile-web-app-*`
  set and iOS honours the manifest's `display: standalone`.
- **A-05-7 Icons as committed PNGs in `public/icons/`**, rendered from `src/app/icon.svg` by a tracked
  script run by hand. Not the `icon1.png` metadata convention: that would add extra `<link rel="icon">`
  tags to every page.
- **A-05-8 Capture mounted in `Providers`** with `useEffect`. An event fired before hydration is lost;
  the manual steps (A3) cover that case, so no inline head script.
- **A-05-9 Manual steps shown directly.** The series index § 4 words A2/A3 around a button («il tasto apre
  le istruzioni», «il tasto mostra i passi manuali»); here the iPhone and Android steps render at once,
  with no intermediate button: a button that only reveals text is a useless tap. Reversible: wrap the
  `<ol>` in a disclosure.
- **A-05-10 The button holds while the browser dialog is open.** `requestInstall()` drops the stored
  event before awaiting (an event prompts once), which would make the panel switch to the manual steps
  under the native dialog. The panel keeps a local `pending` flag, counted as `promptAvailable`, and
  disables the button until `requestInstall` settles. Reversible: drop the flag.
- **A-05-11 Known limit: an earlier install is invisible from a browser tab.** Chrome fires no
  `beforeinstallprompt` for an installed app and the tab is not standalone, so an ordinary tab shows
  the manual steps. `getInstalledRelatedApps` needs `related_applications`, not declared. The panel
  answers with one line under the steps: «Se l'hai già installata, aprila dall'icona «Ricettario»
  sulla schermata Home.»
- **A-05-12 Steps written for Chrome on Android and Safari on iPhone.** Firefox, Samsung Internet and
  Edge on Android, and Chrome/Edge/Firefox on iOS (where Share sits in the address bar), are covered
  only by the generic wording («Apri il menu del browser», «Tocca Condividi»). Reason: the owner's
  phones; one text per platform. Reversible: per-browser branches in `resolveInstallGuide`.

Earlier decisions overturned: none touch this spec (D22 → D46 concerns the recipe form).

---

## 4. The solution

### 4.1 Schema and data
No Firestore field, rule, index or migration. Nothing persisted except `next-themes`' existing
`localStorage.theme` (unchanged key, unchanged values `system|light|dark`). The install state lives in
memory for the tab.

### 4.2 Pure modules (code written and executed)

Executed in the planning session (2026-12-10; the run scripts are not in the repo, the code they ran is below in full):
- `run.mjs`: transpiles the three `.ts` files with the repo's `typescript`, type-checks them with
  `strict` against the repo's `next` and `@types/react` (diagnostics: none), then asserts:
  manifest fields; OKLCH → hex of the real `globals.css` tokens equals the constants
  (`97% 0.01 75` → `#F9F4EE`, `16% 0.012 65` → `#110C08`); 12 `resolveInstallGuide` cases, then the
  same 12 rows against a copy with `maxTouchPoints > 1` → `> 0` (exactly one row, Mac + 1 touch
  point, goes red); the store
  (`preventDefault` called, one `prompt()` per event, `'unavailable'` after use, `'accepted'` path,
  listeners removed by the cleanup). Outcome: all green.
- `installability.mjs`: Playwright 1.62.1 / Chromium 151.0.7922.34, no server (requests fulfilled by
  `page.route`), page + manifest + the PNGs. Outcome: `Page.getAppManifest` parses the manifest
  (`display kStandalone`, `startUrl …/ricette`, 3 icons, `errors []`); **`Page.getInstallabilityErrors`
  returns `[]` in every variant — with `display: 'browser'`, with no icons, even with the manifest
  404**. It cannot go red, so no test uses it (trap T7).
- `genera-icone-proto.mjs` (the tracked script below with the import resolved from the repo): writes
  192×192, 512×512, maskable 512×512. The maskable render was
  inspected: book centred on full-bleed `#A05C38`, farthest corner of the artwork at ~158 px from the
  centre, inside the 205 px safe circle.

**`src/lib/utils/app-identity.ts` (new)** — owns `APP_NAME`: the unused `export const APP_NAME` at
`src/lib/utils/constants.ts:1` is deleted in the same change (one home for the name).

```ts
import type { MetadataRoute } from 'next';

/** Full name: manifest `name`, installed-app window title. */
export const APP_NAME = 'Il Mio Ricettario';
/** Label under the home-screen icon. */
export const APP_SHORT_NAME = 'Ricettario';

/**
 * Hex mirrors of the `--background` token (`globals.css`, `:root` and `.dark`). The web
 * manifest and the theme-color meta need a plain CSS color the OS understands; a test
 * converts the tokens and fails when they drift apart.
 */
export const THEME_COLOR_LIGHT = '#F9F4EE';
export const THEME_COLOR_DARK = '#110C08';

/** PNG renders of `src/app/icon.svg`, served from `public/icons/`. */
export const MANIFEST_ICONS: NonNullable<MetadataRoute.Manifest['icons']> = [
  { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
];

/**
 * The web manifest: what makes the app installable and opens it without the browser bar.
 * No service worker and no offline mode: the installed app needs the network like the site.
 */
export function buildWebManifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: APP_NAME,
    short_name: APP_SHORT_NAME,
    description: 'Il tuo ricettario privato: ricette, piano dei pasti, lista della spesa e dispensa.',
    lang: 'it',
    start_url: '/ricette',
    scope: '/',
    display: 'standalone',
    background_color: THEME_COLOR_LIGHT,
    theme_color: THEME_COLOR_LIGHT,
    icons: MANIFEST_ICONS,
  };
}
```

**`src/lib/utils/install-guide.ts` (new)**

```ts
/** What the "Installa l'app" panel shows. */
export type InstallGuide =
  | 'installed'      // this page runs inside the installed app
  | 'just-installed' // installed from this tab a moment ago: open it from the home screen
  | 'ios-steps'      // iPhone/iPad: Share, "Aggiungi alla schermata Home", "Aggiungi"
  | 'prompt'         // the browser handed over its install dialog
  | 'android-steps'  // Android without the dialog: the browser menu
  | 'other';         // computer or unknown browser without the dialog

export interface InstallEnvironment {
  /** `matchMedia('(display-mode: standalone)').matches` */
  standaloneDisplay: boolean;
  /** iOS `navigator.standalone`; `null` where the property does not exist. */
  navigatorStandalone: boolean | null;
  userAgent: string;
  /** `navigator.maxTouchPoints`: tells an iPad (desktop user agent) from a Mac. */
  maxTouchPoints: number;
  /** A `beforeinstallprompt` event is stored and not used yet. */
  promptAvailable: boolean;
  /** `appinstalled` fired, or the browser dialog was accepted, in this tab. */
  installedHere: boolean;
}

const IOS_DEVICE = /iPhone|iPad|iPod/i;
const ANDROID = /Android/i;

export function isIosDevice(userAgent: string, maxTouchPoints: number): boolean {
  if (IOS_DEVICE.test(userAgent)) return true;
  // iPadOS 13+ Safari reports a Mac user agent; a Mac has no multi-touch screen.
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1;
}

/** Order matters: being inside the app beats everything, and iOS never fires the dialog. */
export function resolveInstallGuide(env: InstallEnvironment): InstallGuide {
  if (env.standaloneDisplay || env.navigatorStandalone === true) return 'installed';
  if (env.installedHere) return 'just-installed';
  if (isIosDevice(env.userAgent, env.maxTouchPoints)) return 'ios-steps';
  if (env.promptAvailable) return 'prompt';
  if (ANDROID.test(env.userAgent)) return 'android-steps';
  return 'other';
}
```

**`src/lib/hooks/useInstallPrompt.ts` (new)** — module store, not a React context (the event can
arrive before any settings component exists).

```ts
import { useSyncExternalStore } from 'react';

/** Chromium's `beforeinstallprompt` event (not in the DOM typings). */
export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface InstallPromptState {
  deferred: BeforeInstallPromptEvent | null;
  installedHere: boolean;
}

const SERVER_STATE: InstallPromptState = { deferred: null, installedHere: false };
let state: InstallPromptState = SERVER_STATE;
const listeners = new Set<() => void>();

function setState(next: InstallPromptState): void {
  state = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Stores the browser's install dialog for the "Installa l'app" button. Mounted once at app
 * start (`Providers`), because the event fires on whichever page the user opens first.
 * `preventDefault()` keeps Chrome's own mini-infobar away: the button is the one way in.
 */
export function startInstallPromptCapture(target: Window): () => void {
  const onBeforeInstallPrompt = (event: Event) => {
    event.preventDefault();
    setState({ ...state, deferred: event as BeforeInstallPromptEvent });
  };
  const onAppInstalled = () => setState({ deferred: null, installedHere: true });
  target.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
  target.addEventListener('appinstalled', onAppInstalled);
  return () => {
    target.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    target.removeEventListener('appinstalled', onAppInstalled);
  };
}

/** Opens the stored dialog. An event can prompt once: it is dropped before awaiting. */
export async function requestInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const deferred = state.deferred;
  if (!deferred) return 'unavailable';
  setState({ ...state, deferred: null });
  await deferred.prompt();
  const { outcome } = await deferred.userChoice;
  if (outcome === 'accepted') setState({ deferred: null, installedHere: true });
  return outcome;
}

export function useInstallPrompt(): InstallPromptState {
  return useSyncExternalStore(subscribe, () => state, () => SERVER_STATE);
}

/** Test seam: forget any stored event between tests. */
export function resetInstallPromptForTests(): void {
  setState(SERVER_STATE);
}
```

### 4.3 Metadata routes and root layout

**`src/app/manifest.ts` (new)**

```ts
import type { MetadataRoute } from 'next';
import { buildWebManifest } from '@/lib/utils/app-identity';

export default function manifest(): MetadataRoute.Manifest {
  return buildWebManifest();
}
```
Static (no request-time API): Next caches it as a static route. Next adds
`<link rel="manifest" href="/manifest.webmanifest">` to every page by itself.

**`src/app/layout.tsx` (changed)**
- `metadata` (lines 19-22) gains `applicationName: APP_NAME` and `appleWebApp: { title: APP_SHORT_NAME }`;
  `title`/`description` unchanged.
- New export:
  ```ts
  export const viewport: Viewport = {
    themeColor: [
      { media: '(prefers-color-scheme: light)', color: THEME_COLOR_LIGHT },
      { media: '(prefers-color-scheme: dark)', color: THEME_COLOR_DARK },
    ],
  };
  ```
  (`import type { Viewport } from 'next'`). Width and initial scale stay Next's defaults.
- Delete the `<head>` block at lines 27-29 (the hand-written viewport meta, GAP-3). No `viewport-fit=cover`:
  without it iOS keeps the standalone page inside the safe area and `pb-safe`
  (`tailwind.config.js:90-91`) stays 0 as today (trap T5).

### 4.4 Static assets and script
- **`public/icons/icon-192.png`, `public/icons/icon-512.png`, `public/icons/icon-maskable-512.png` (new,
  committed binaries)**, generated by the script below. `public/` does not exist today; the Dockerfile
  already copies it (`Dockerfile:26` `RUN mkdir -p public`, `:36` `COPY --from=builder /app/public ./public`).
- **`scripts/genera-icone.mjs` (new, tracked)** — final text (executed as a prototype, see 4.2):

```js
/**
 * Renders the app icon (`src/app/icon.svg`) into the PNGs the web manifest declares
 * (`public/icons/`). Run by hand when the SVG changes, then commit the PNGs:
 *   node scripts/genera-icone.mjs
 * "any": the round icon on a transparent square. "maskable": a full-bleed square in the
 * icon's own terracotta with the artwork at 80%, so the book stays inside the safe zone
 * (a centred circle of radius 40%) whatever shape the launcher cuts.
 * Uses the Chromium that Playwright already installs for the browser suite.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const repoRoot = process.argv[2] ?? process.cwd();
const outDir = process.argv[3] ?? path.join(repoRoot, 'public', 'icons');
const svg = readFileSync(path.join(repoRoot, 'src', 'app', 'icon.svg'), 'utf8');
const fill = svg.match(/<circle[^>]*fill="(#[0-9A-Fa-f]{6})"/)?.[1];
if (!fill) throw new Error('icon.svg: no <circle fill="#rrggbb"> to take the maskable background from');

const targets = [
  { file: 'icon-192.png', size: 192, maskable: false },
  { file: 'icon-512.png', size: 512, maskable: false },
  { file: 'icon-maskable-512.png', size: 512, maskable: true },
];

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
try {
  for (const t of targets) {
    const page = await browser.newPage({ viewport: { width: t.size, height: t.size }, deviceScaleFactor: 1 });
    const inner = t.maskable ? Math.round(t.size * 0.8) : t.size;
    await page.setContent(
      `<body style="margin:0;width:${t.size}px;height:${t.size}px;display:flex;align-items:center;justify-content:center;background:${t.maskable ? fill : 'transparent'}">` +
        `<div style="width:${inner}px;height:${inner}px">${svg.replace('<svg ', '<svg width="100%" height="100%" ')}</div></body>`
    );
    await page.screenshot({ path: path.join(outDir, t.file), omitBackground: !t.maskable });
    await page.close();
    console.log('written', path.join(outDir, t.file));
  }
} finally {
  await browser.close();
}
```
The maskable background is read from the SVG's circle (`#A05C38`), not a second literal.
`src/app/apple-icon.png` (180×180) and `src/app/icon.svg` are unchanged.

### 4.5 Components
- **`src/components/providers.tsx` (changed)** — inside `Providers`, before `return` (line 34):
  `useEffect(() => startInstallPromptCapture(window), []);` (`useEffect` added to the React import).
  Signature unchanged: `Providers({ children }: { children: React.ReactNode })`.
- **`src/components/settings/install-app-panel.tsx` (new)** — `export function InstallAppPanel(): JSX.Element | null`.
  Reads `useInstallPrompt()`; in a `useEffect` on `[deferred, installedHere]` builds the
  `InstallEnvironment` (`matchMedia('(display-mode: standalone)')`, `navigator.standalone` when boolean
  else `null`, `navigator.userAgent`, `navigator.maxTouchPoints ?? 0`) and stores
  `resolveInstallGuide(...)`; renders `null` before mount (no hydration mismatch). Per guide (UI text,
  Italian, final):
  - `installed`: «Stai già usando l'app installata.»
  - `just-installed`: «App installata. La trovi sulla schermata Home con il nome «Ricettario».» (name from `APP_SHORT_NAME`)
  - `prompt`: shared `Button` with `Download` icon, label «Installa l'app», `onClick={() => void requestInstall()}`
  - `ios-steps`: `<ol>` «Tocca Condividi [Share icon, aria-label «(il quadrato con la freccia verso l'alto)»].» · «Scorri e tocca «Aggiungi alla schermata Home».» · «Tocca «Aggiungi».»
  - `android-steps`: `<ol>` «Apri il menu del browser (⋮ in alto a destra).» · «Tocca «Installa app» oppure «Aggiungi a schermata Home».» · «Conferma con «Installa».»
  - `other`: «Sul computer: in Chrome o Edge usa il simbolo di installazione nella barra dell'indirizzo; in Safari su Mac, menu File → «Aggiungi al Dock». Per il telefono, apri questa pagina dal telefono.»
  The `prompt` button: `onClick` sets a local `pending` flag, calls `requestInstall()` and clears the
  flag in `.finally`; `pending` counts as `promptAvailable` and disables the button, so the button
  stays on screen, disabled, while the browser dialog is open (A-05-10). Accepted → `installedHere`
  → `just-installed`. Dismissed → the event is gone, `pending` clears, the effect re-runs and the
  panel falls back to the manual guide of that platform (Android steps, or the computer hint on a
  desktop). `ios-steps` and `android-steps` add, after the `<ol>`, the line «Se l'hai già installata,
  aprila dall'icona «Ricettario» sulla schermata Home.» (name from `APP_SHORT_NAME`, A-05-11). Full code (syntax-checked
  with the repo's TypeScript, 0 diagnostics):

```tsx
'use client';

import { useEffect, useState } from 'react';
import { Download, Share } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { APP_SHORT_NAME } from '@/lib/utils/app-identity';
import { resolveInstallGuide, type InstallGuide } from '@/lib/utils/install-guide';
import { requestInstall, useInstallPrompt } from '@/lib/hooks/useInstallPrompt';

function readStandalone(): { standaloneDisplay: boolean; navigatorStandalone: boolean | null } {
  const nav = navigator as Navigator & { standalone?: boolean };
  return {
    standaloneDisplay: window.matchMedia('(display-mode: standalone)').matches,
    navigatorStandalone: typeof nav.standalone === 'boolean' ? nav.standalone : null,
  };
}

/** "Installa l'app": the browser dialog when the browser offers one, the manual steps otherwise. */
export function InstallAppPanel() {
  const { deferred, installedHere } = useInstallPrompt();
  const [guide, setGuide] = useState<InstallGuide | null>(null);
  // True while the browser dialog is on screen: requestInstall() drops the stored event before
  // awaiting, so without this the panel would switch to the manual steps under the dialog.
  const [pending, setPending] = useState(false);

  // window/navigator exist only after mount: the first render shows no guide (no hydration mismatch).
  useEffect(() => {
    setGuide(
      resolveInstallGuide({
        ...readStandalone(),
        userAgent: navigator.userAgent,
        maxTouchPoints: navigator.maxTouchPoints ?? 0,
        promptAvailable: deferred !== null || pending,
        installedHere,
      })
    );
  }, [deferred, installedHere, pending]);

  if (guide === null) return null;

  // An install made earlier is invisible to an ordinary browser tab (no event, no standalone).
  const alreadyInstalledHint = (
    <p className="text-sm text-muted-foreground">
      Se l&apos;hai già installata, aprila dall&apos;icona «{APP_SHORT_NAME}» sulla schermata Home.
    </p>
  );

  if (guide === 'installed') {
    return <p className="text-sm text-muted-foreground">Stai già usando l&apos;app installata.</p>;
  }
  if (guide === 'just-installed') {
    return (
      <p className="text-sm text-foreground">
        App installata. La trovi sulla schermata Home con il nome «{APP_SHORT_NAME}».
      </p>
    );
  }
  if (guide === 'prompt') {
    return (
      <Button
        type="button"
        disabled={pending}
        onClick={() => {
          setPending(true);
          void requestInstall().finally(() => setPending(false));
        }}
      >
        <Download className="mr-2 h-4 w-4" aria-hidden="true" />
        Installa l&apos;app
      </Button>
    );
  }
  if (guide === 'ios-steps') {
    return (
      <>
      <ol className="list-decimal space-y-2 pl-5 text-sm">
        <li>
          Tocca Condividi <Share className="inline h-4 w-4 align-text-bottom" aria-label="(il quadrato con la freccia verso l'alto)" />.
        </li>
        <li>Scorri e tocca «Aggiungi alla schermata Home».</li>
        <li>Tocca «Aggiungi».</li>
      </ol>
      {alreadyInstalledHint}
      </>
    );
  }
  if (guide === 'android-steps') {
    return (
      <>
      <ol className="list-decimal space-y-2 pl-5 text-sm">
        <li>Apri il menu del browser (⋮ in alto a destra).</li>
        <li>Tocca «Installa app» oppure «Aggiungi a schermata Home».</li>
        <li>Conferma con «Installa».</li>
      </ol>
      {alreadyInstalledHint}
      </>
    );
  }
  return (
    <p className="text-sm text-muted-foreground">
      Sul computer: in Chrome o Edge usa il simbolo di installazione nella barra dell&apos;indirizzo; in Safari su Mac,
      menu File → «Aggiungi al Dock». Per il telefono, apri questa pagina dal telefono.
    </p>
  );
}
```

- **`src/components/layout/more-sheet.tsx` (changed)** — `menuItems` (lines 15-23) gains, last,
  `{ label: 'Impostazioni', icon: Settings, href: '/impostazioni' }` (`Settings` from `lucide-react`
  0.545.0, present); the «Tema» block (lines 65-71) and the `ThemePicker` import (line 7) are removed
  (D62). Signature unchanged: `MoreSheet({ open, onOpenChange }: MoreSheetProps)`.
- **`src/components/layout/sidebar.tsx` (changed)** — the footer block (lines 163-173) becomes one
  `Link` to `/impostazioni`, label «Impostazioni», `Settings` icon, same item classes and the same
  `aria-current` / active logic as the group items (lines 132-156), `onClick={onClose}` (closes the
  landscape drawer), inside the same `pt-4` / `mx-3 border-t border-border/60 pt-4` footer wrapper, so
  it stays outside the scrolling list of line 112 (A-05-1). `ThemePicker` import (line 7) removed
  (D62). `navGroups` unchanged (spec 32 regroups it). The comments at lines 80-82 and 110-111 that
  name the theme picker are rewritten to name the settings link.
  Signature unchanged: `Sidebar({ isOpen, onClose }: SidebarProps)`.

### 4.6 Pages
- **`src/app/(dashboard)/impostazioni/page.tsx` (new)** — `'use client'`, `export default function ImpostazioniPage()`.
  Under the dashboard layout, so `ProtectedRoute` applies and the layout owns the padding. Body:
  `max-w-2xl mx-auto space-y-10` (narrow text page, AGENTS.md §6); `h1` «Impostazioni»
  (`font-display text-4xl font-semibold italic`, as `statistiche/page.tsx:35`), subtitle «Aspetto e
  installazione sul telefono»; section «Tema» (`h2`, hint «Sistema segue il tuo dispositivo.»,
  `<ThemePicker />`); section «Installa l'app» (`h2`, text «Aggiunge il Ricettario alla schermata Home
  e lo apre senza la barra del browser. Serve comunque la connessione a internet, come sul sito.»,
  `<InstallAppPanel />`). Sections separated by a `border-b border-border/60`, no nested cards.
  Full code:

```tsx
'use client';

import { ThemePicker } from '@/components/ui/theme-picker';
import { InstallAppPanel } from '@/components/settings/install-app-panel';

export default function ImpostazioniPage() {
  return (
    <div className="max-w-2xl mx-auto space-y-10">
      <div>
        <h1 className="font-display text-4xl font-semibold italic">Impostazioni</h1>
        <p className="text-muted-foreground mt-1">Aspetto e installazione sul telefono</p>
      </div>

      <section aria-labelledby="impostazioni-tema" className="space-y-3 border-b border-border/60 pb-8">
        <h2 id="impostazioni-tema" className="font-display text-2xl font-semibold">Tema</h2>
        <p className="text-sm text-muted-foreground">Sistema segue il tuo dispositivo.</p>
        <ThemePicker />
      </section>

      <section aria-labelledby="impostazioni-installa" className="space-y-3">
        <h2 id="impostazioni-installa" className="font-display text-2xl font-semibold">Installa l&apos;app</h2>
        <p className="text-sm text-muted-foreground">
          Aggiunge il Ricettario alla schermata Home e lo apre senza la barra del browser. Serve comunque la
          connessione a internet, come sul sito.
        </p>
        <InstallAppPanel />
      </section>
    </div>
  );
}
```


### 4.7 Routes, rules, other surfaces
No API route, no Firestore rule or index. `bottom-navigation.tsx` unchanged (four tabs; «Altro» opens
the sheet). `header.tsx` unchanged.

### 4.8 Indirect readers
- `src/app/(dashboard)/lista-spesa/page.tsx:59` — a comment cites «ThemePicker's» mounted pattern as
  an example; still valid (the component exists), no change.
- `src/components/layout/header.test.tsx` — renders `Header` only; unaffected.
- `e2e/*.spec.ts` — no spec touches the theme picker, «Altro» or the head metas (grep: no match).
- `scripts/collaudo-finestre.mjs` / `e2e/support/backend.ts` `signIn` wait for `/ricette` after login:
  unchanged, and `start_url` is that same page.
- AGENTS.md §1 (:139) and §6 (:310) name the picker's two homes; README.md :230 and :233 describe
  the switcher in the sidebar and «More» sheet and the Apple icon (see § 9).
- `src/components/ui/theme-picker.tsx` and its `mounted` pattern cited by AGENTS.md :88: unchanged;
  after this spec its only reader is the Impostazioni page (D62).

---

## 5. Constraints and traps

- **T1 — «This is NOT the Next.js you know» (AGENTS.md, final section).** Here this means: the
  manifest is `src/app/manifest.ts` returning `MetadataRoute.Manifest`, and theme color goes in the
  `viewport` export, never in `metadata` (read in `node_modules/next/dist/docs/`, see § 1). `viewport`
  may only be exported from a Server Component: `src/app/layout.tsx` has no `'use client'` — keep it so.
- **T2 — Dashboard pages add no outer padding (CLAUDE.md Navigation; AGENTS.md §1).** Here this means:
  the settings page uses `max-w-2xl mx-auto` only.
- **T3 — Tokens, never hardcoded colours (AGENTS.md §6; DESIGN.md Never-White-Never-Black).** Here
  this means: the page uses `text-muted-foreground`, `border-border`; the only hex values are the two
  manifest/theme-color mirrors, pinned to the tokens by a test. The icon's `#A05C38` stays inside
  `icon.svg` and is read from there by the script.
- **T4 — Touch-primary (CLAUDE.md Confirmations and touch).** Here this means: no control on the
  settings page is revealed on hover only; the install button is a standard 40 px `Button`.
- **T5 — Safe area.** `pb-safe` reads `env(safe-area-inset-bottom)`, which is 0 without
  `viewport-fit=cover`. Here this means: do not add `viewportFit: 'cover'` in this spec — it would put
  the header under the iPhone status bar. Bottom-bar work belongs to spec 32.
- **T6 — Hydration.** `window`, `navigator`, `matchMedia` exist only after mount. Here this means:
  `InstallAppPanel` renders `null` until its effect has run (same reason as `ThemePicker`'s `mounted`,
  `theme-picker.tsx:56-57`); `useInstallPrompt` passes a constant server snapshot.
- **T7 — `Page.getInstallabilityErrors` proves nothing on Chromium 151.** Measured (§ 4.2): `[]` even
  with the manifest returning 404 — Chrome now lets any site be "installed" as a shortcut. Here this
  means: the E2E asserts on `Page.getAppManifest` (parse errors, display, icons) and on HTTP, never on
  installability errors.
- **T8 — A shortcut stays a shortcut.** The owner's current home-screen entry was created without a
  manifest; Chrome does not upgrade it. Here this means: rollout step R2 (remove the old entry) comes
  before installing.
- **T9 — Links outside `scope` open in an in-app browser with a bar.** `scope: '/'` covers the whole
  app; external links (e.g. web-search sources in chat) open in the in-app browser, which is expected.
- **T10 — Separate storage on iPhone.** An app added to the iPhone home screen does not share the
  Safari session: the owner signs in again once inside it. Sign-in code is untouched here; § 8 R5
  records which method works (email/password or Google popup).
- **T11 — Series labels never in code or test names** (series rule). Here this means: comments say
  "no service worker and no offline mode", not "A3".
- **T12 — Browser suite rules (WORKFLOW § 2 ob. 4, § 3).** Here this means: the new spec file gets its
  own throwaway user from `createTestUser`, asserts on HTTP/CDP/`localStorage`, never on looks alone;
  the whole suite runs last; § 3's `Browser tests:` line is updated with the new count and time.
- **T13 — `beforeinstallprompt` is Chromium-only and may fire before hydration.** Here this means:
  every non-prompt platform has a manual guide; nothing waits for the event.
- **T14 — One home for the theme picker (D62).** Here this means: `<ThemePicker />` is mounted only by
  `src/app/(dashboard)/impostazioni/page.tsx`; neither `MoreSheet`, nor the sidebar, nor the header
  gets a shortcut to it, and a later spec that redraws the navigation (32) or the picker (33) keeps
  that single mount.

---

## 6. Tests

Each test names the mutation that turns it red. A test that cannot go red is not written.

### Jest, pure

`src/lib/utils/app-identity.test.ts` (new, `/** @jest-environment node */`):
1. «builds the manifest that opens the app standalone on the cookbook» — exact `toEqual` on the
   scalar fields of `buildWebManifest()` (`id`, `name`, `short_name`, `lang`, `start_url`, `scope`,
   `display`, colours). Red if: `display` → `'minimal-ui'`; `start_url` → `'/'`; `short_name` → APP_NAME.
2. «declares a 192 and a 512 icon and a maskable 512» — Red if: the maskable entry is removed or its
   `purpose` becomes `'any'`.
3. «every declared icon is a PNG of its declared size» — reads `public/<src>` with `fs`, checks the PNG
   signature and IHDR (`readUInt32BE(16)`/`(20)`) against `sizes`. Red if: `icon-192.png` is replaced by
   the 512 render, or a declared file is missing.
4. «theme colors mirror the background tokens» — parses `src/app/globals.css` (`:root` and `.dark`
   `--background`), converts OKLCH → sRGB hex with the helper below, written inside the test file,
   and compares with `THEME_COLOR_LIGHT`/`THEME_COLOR_DARK`. Red if:
   `--background` in `:root` changes to `96% 0.01 75`, or a constant is edited by hand.

```js
// OKLCH components "L% C H" -> #rrggbb (CSS Color 4 reference math, sRGB gamma, clamped)
function oklchComponentsToHex(components) {
  const m = components.trim().match(/^([\d.]+)%\s+([\d.]+)\s+([\d.]+)$/);
  if (!m) throw new Error(`not OKLCH components: ${components}`);
  const L = Number(m[1]) / 100, C = Number(m[2]), h = (Number(m[3]) * Math.PI) / 180;
  const a = C * Math.cos(h), b = C * Math.sin(h);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3, mm = m_ ** 3, s = s_ ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s,
  ];
  const enc = (x) => { const c = Math.min(1, Math.max(0, x)); const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055; return Math.round(v * 255).toString(16).padStart(2, '0'); };
  return `#${lin.map(enc).join('')}`.toUpperCase();
}
```


`src/lib/utils/install-guide.test.ts` (new) — `it.each` over the 12 cases run in the prototype:
standalone Android with prompt → `installed`; standalone Android with `installedHere` → `installed`;
`navigator.standalone true` iPhone → `installed`; iPhone `false` → `ios-steps`; Mac UA + 5 touch
points → `ios-steps`; Mac UA + 0 → `other`; Mac UA + 1 → `other`; Android installedHere + prompt →
`just-installed`; Android prompt → `prompt`; Android → `android-steps`; Windows prompt → `prompt`;
Windows → `other`. Red if: the `installedHere` check moves above the standalone check (standalone +
`installedHere` row red); the `promptAvailable` check moves above `installedHere` (Android
installedHere + prompt row red); `maxTouchPoints > 1` → `> 0` (Mac + 1 row red — run in the
prototype: exactly that row); the `navigatorStandalone === true` branch is removed (iPhone installed
row red); the `ANDROID` test is dropped (Android row red).

### Jest, hook / component (jsdom)

`src/lib/hooks/useInstallPrompt.test.ts` (new) — `resetInstallPromptForTests()` in `beforeEach`;
every test keeps the function returned by `startInstallPromptCapture(window)` and calls it in
`afterEach`, so no listener from one test survives into the next (jsdom gives the file one `window`,
`jest.config.js:11`);
events built as `new Event('beforeinstallprompt', { cancelable: true })` with `prompt: jest.fn()` and a
resolved `userChoice`:
5. «keeps the browser install dialog for later and silences the mini-infobar» — `defaultPrevented`
   true, `renderHook(useInstallPrompt)` sees `deferred`. Red if: `event.preventDefault()` removed.
6. «opens the dialog once» — two `requestInstall()`: first `'dismissed'`, second `'unavailable'`,
   `prompt` called once. Red if: the `setState({ ...state, deferred: null })` before awaiting is removed.
7. «an accepted install marks the tab as installed» — `'accepted'` → `installedHere` true. Red if: the
   `outcome === 'accepted'` branch is removed.
8. «appinstalled marks the tab as installed» — Red if: the `appinstalled` listener is not added.
9. «the cleanup stops listening» — after the returned function, a new event is not prevented. Red if:
   the cleanup body is emptied.

`src/components/settings/install-app-panel.test.tsx` (new) — `window.matchMedia` stubbed per test
(jsdom has none), `navigator.userAgent` via `jest.spyOn(navigator, 'userAgent', 'get')`:
10. «tells an installed app it is already installed» (matchMedia standalone true) → text
    «Stai già usando l'app installata.». Red if: the `installed` branch renders the steps.
11. «gives the three iPhone steps» (iPhone UA) → three `listitem`, the second contains «Aggiungi alla
    schermata Home». Red if: a step is dropped or `isIosDevice` stops matching iPhone.
12. «offers the browser dialog when it arrived» (Android UA, a stored event whose `userChoice` is a
    promise the test resolves by hand) → button «Installa l'app»; click → `prompt` called once; before
    resolving, the button is still there and disabled; after resolving `accepted` → «App installata».
    Red if: the button calls nothing; the `pending` flag is removed (the button disappears under the
    open dialog and «Apri il menu del browser» shows); or the `just-installed` text changes.
13. «falls back to the menu steps on Android without the dialog» → «Apri il menu del browser» and the
    line «Se l'hai già installata». Red if: the `android-steps` branch is removed (would show the
    computer text), or the already-installed line is dropped.

`src/components/layout/more-sheet.test.tsx` (new) — render `<MoreSheet open onOpenChange={jest.fn()} />`:
14. «links to Impostazioni last and no longer carries the theme picker» — `getByRole('link', { name:
    'Impostazioni' })` has `href="/impostazioni"` and is the last of `getAllByRole('link')`;
    `queryByRole('radiogroup', { name: 'Tema' })` null. Red if: the menu item is removed or moved up
    the list, or `<ThemePicker />` is put back (D62).

`src/components/layout/sidebar.test.tsx` (new) — `jest.mock('next/navigation', () => ({ usePathname: () => '/impostazioni' }))`:
15. «anchors the Impostazioni link in the footer and marks it current» — link `href="/impostazioni"`
    with `aria-current="page"`, the last of `getAllByRole('link')` inside the `navigation`
    «Navigazione principale», and `link.closest('.overflow-y-auto')` null (outside the scrolling item
    list); no `radiogroup` «Tema». Red if: the link is missing, the active logic is not applied to it,
    it is moved into `navGroups` (it lands inside the scrolling list), or the picker stays (D62).

### E2E — `e2e/install-settings.spec.ts` (new)

`beforeAll`: `createTestUser('impostazioni')`. No Firestore seed is needed (the feature writes
nothing); assertions are on HTTP, CDP and `localStorage`.
16. «should serve the web manifest with the app identity» — `request.get('/manifest.webmanifest')`:
    200, `content-type` contains `application/manifest+json`, JSON fields as AC1. Red if:
    `src/app/manifest.ts` deleted (404) or `display` changed.
17. «should serve every manifest icon as a PNG of its declared size» — for each `icons[].src`:
    200, `image/png`, IHDR = `sizes`. Red if: `public/icons/` not committed (404) or a size swapped.
18. «should link a manifest Chromium parses as a standalone app» — `page.goto('/login')`,
    `newCDPSession(page).send('Page.getAppManifest')`: `url` ends with `/manifest.webmanifest`,
    `errors` `[]`, `manifest.display === 'kStandalone'`, `manifest.icons.length === 3`. Red if: the
    manifest route is removed (`url` empty, display `kUndefined` — measured), or `display` changes.
19. «should emit one viewport meta and a light/dark theme-color pair» — on `/login`:
    `meta[name="viewport"]` count 1; `meta[name="theme-color"]` count 2 with `content` equal to
    `THEME_COLOR_LIGHT`/`THEME_COLOR_DARK` (imported from `src/lib/utils/app-identity`, relative
    import from `e2e/`). Red if: lines 27-29 of `layout.tsx` stay (count 2), or the `viewport` export
    is dropped.
20. «should register no service worker» — signed in, visit `/ricette` then `/impostazioni`;
    `navigator.serviceWorker.getRegistrations()` length 0. Red if: anything calls
    `navigator.serviceWorker.register` (e.g. a PWA plugin added later).
21. «should reach Impostazioni from Altro on a phone» — `test.use({ viewport: { width: 390, height: 844 } })`
    in a `describe`; sign in, tap «Altro», tap «Impostazioni» → `expect(page).toHaveURL(/\/impostazioni$/)`.
    Red if: the `MoreSheet` item is removed.
22. «should persist the theme chosen on Impostazioni» — desktop; sign in (lands on `/ricette`):
    `getByRole('radiogroup', { name: 'Tema' })` count 0; click the sidebar link «Impostazioni», click
    radio «Scuro» → `localStorage.getItem('theme') === 'dark'` and
    `document.documentElement.classList.contains('dark')`. Red if: the page does not mount
    `ThemePicker`, the sidebar link is missing, or the sidebar footer mounts the picker again (D62).
23. «should open the browser install dialog captured on another page» — desktop; sign in (lands on
    `/ricette`); `page.evaluate` dispatches a cancelable `beforeinstallprompt` whose `prompt()`
    increments `window.__installPrompts` and whose `userChoice` resolves `accepted`; assert the event
    `defaultPrevented`; click the sidebar «Impostazioni» (client navigation, the store survives);
    click «Installa l'app» → `window.__installPrompts === 1` and text «App installata». Red if: the
    capture is mounted in the settings page instead of `Providers` (event lost), or `requestInstall`
    does not call `prompt()`.

Not tested by script (and why): the real Chrome install dialog and iOS share sheet (browser UI outside
the page, real devices) → § 8 R3-R6.

---

## 7. Guided verification

WORKFLOW § 2 phases, one per message, expected outcome stated before each run.

Environment, from phase B on: the emulators with `npx firebase emulators:start --only auth,firestore
--project demo-ricettario`, the dev server with `NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-ricettario
NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true npm run dev` (the process environment wins over `.env.local`),
so the app and the fixture live on the same emulator project: `e2e/support/backend.ts` starts its
Admin SDK on `E2E_PROJECT_ID` = `demo-ricettario` (`backend.ts:17,24`, `demo-project.mjs:13`).
Fixture: a throwaway script in `e2e/scratch/` calls `createTestUser('fenicottero-impostazioni')`
(`backend.ts:47`; it builds the email `fenicottero-impostazioni-<timestamp>-<n>@e2e.test` and uses the
fixture password `test1234`, `backend.ts:30`), prints the email it gets back, and writes one recipe
«Torta ornitorinco» for that `uid` through `db` so the cookbook is not empty. No mirror of the real
account: the feature reads and writes no user data.

- **A — Invarianza.** Runs before the session's emulators and dev server are started, on free ports
  (`e2e/run.mjs:39` starts its own emulators on 8080/9099; WORKFLOW § 2 ob. 4): the existing Jest
  suite, then `npm run test:e2e -- --dev e2e/auth-recipes.spec.ts`. Expected: all green, sign-in still
  lands on `/ricette`. The emulators and the dev server above start after this phase.
- **B — Cambio di contesto.** Fetch `/manifest.webmanifest` and the three icons from the dev server;
  CDP `Page.getAppManifest` on `/ricette`. Expected: 200s, `display kStandalone`, `errors []`, three
  icons, one viewport meta, two theme-color metas.
- **C — Comportamento nuovo.** Scratch script on the signed-in fixture: (1) phone viewport 390×844,
  «Altro» → «Impostazioni» → URL `/impostazioni`; (2) «Scuro» → `localStorage.theme === 'dark'`;
  (3) synthetic `beforeinstallprompt` on `/ricette`, navigate by the sidebar, «Installa l'app» →
  one `prompt()`; (4) a second page with an iPhone user agent (`browser.newContext({ userAgent })`) →
  three steps; (5) a `page.addInitScript` that wraps `window.matchMedia` so `(display-mode:
  standalone)` answers `matches: true` (Playwright's `emulateMedia` has no display-mode option) →
  «Stai già usando l'app installata.». The script runs with `PLAYWRIGHT_BASE_URL=http://localhost:3000`.
  Expected: the sign-in lands on `/ricette` with «Torta ornitorinco» listed, then each as written; `MoreSheet` and sidebar carry no «Tema» radiogroup.
- **D — Sotto la UI.** Not applicable: no route, no rule, no write.
- **E — Casi negativi.** Signed out, `GET /impostazioni` → redirected to `/login`; `GET
  /manifest.webmanifest` signed out → 200 (the manifest is public by design: the browser fetches it
  without credentials). Expected: as written.
- **F — Giro guidato** (at the owner's go, before the commit; windows opened with
  `MSYS_NO_PATHCONV=1 node scripts/collaudo-finestre.mjs --email=<fixture email> --password=test1234 --url=/impostazioni --base=http://localhost:3000 [--width=390]`
  from Git Bash, without the prefix from PowerShell; never dictated). At most five items, one per message:
  1. `/impostazioni` at 390 px: title, the two sections, wording of the install text. Bug: text
     clipped, sections looking like nested cards, terracotta beyond the button.
  2. Same page at 1600 px: the sidebar footer shows «Impostazioni» where «Tema» was, marked current,
     below the item list and visible without scrolling it. Bug: footer empty, link not highlighted,
     link inside a group, picker still there.
  3. «Altro» sheet at 390 px: «Impostazioni» last, no «Tema» row. Bug: row still present or item missing.
  4. The install block in the tour window at 1600 px, after the session has dispatched a synthetic
     `beforeinstallprompt` in that window (as E2E 23): expected the «Installa l'app» button alone.
     Bug: no button, or the button together with the computer hint.
  5. Dark mode on `/impostazioni` (choose «Scuro» there): readable text, no white surface. Bug: any
     white or black surface.
  Not covered by the tour: the real install on Android and iPhone (needs the deployed HTTPS site,
  § 8), the icon on a launcher, the splash screen.
- **G — Ripristino.** Close windows with `--chiudi`, collaudo count at zero, delete the scratch script,
  stop emulators and dev server, record the outcome (one «Guided tests closed» line in CLAUDE.md, the
  oldest line of that block removed; full record in `doc/guide/guided-testing.md`).

---

## 8. Rollout

Order: code only. No Firestore rules or indexes to deploy, no environment variable, no Vercel setting.
The manifest and icons ship with the normal Vercel deploy of `main`.

Owner steps, after the release reaches production (one per line, with the expected outcome):
- **R1** — Open the production site in desktop Chrome, DevTools → Application → Manifest. Expected: «Il Mio Ricettario», short name «Ricettario», three icons
  displayed, no errors.
- **R2** — On the Android phone, long-press the existing home-screen entry and remove it (it is a
  shortcut without manifest and stays one). Expected: entry gone.
- **R3** — Android Chrome: open the site, sign in, «Altro» → «Impostazioni» → «Installa l'app»
  (button or menu steps, as the page says) → confirm. Expected: an icon labelled «Ricettario» on the
  home screen / app drawer.
- **R4** — Open «Ricettario» from the icon. Expected: full screen, no URL bar, no ⋮ menu (the bar in
  the owner's photo is gone), still signed in, lands on «Le mie ricette»; Impostazioni says «Stai già
  usando l'app installata.».
- **R5** — iPhone Safari: open the site, «Impostazioni» shows three steps; follow them. Expected: the
  «Aggiungi» sheet proposes «Ricettario»; the icon is the round terracotta book (not a screenshot);
  opening it shows no Safari bar; the login appears once (separate storage, T10) — note whether
  email/password or Google was used and whether it succeeded.
- **R6** — In the installed app on either phone, put the phone offline and open it. Expected: the
  app's own network failure, not an offline copy (A1: no offline mode).

Closing measure: R3-R5 outcomes recorded in the guided-testing record; AC11 closed when both phones
open «Ricettario» without the browser bar.

---

## 9. Documentation

Deltas are net per document; the session measures each file before and after.

| Document | Change | Net delta |
|---|---|---|
| `CLAUDE.md` — outside the two blocks | Project Overview :39 «light / dark / system theme (token-driven, system-aware)» rewritten to «light / dark / system theme and installable app (web manifest, no service worker); theme picker and install button only on the Impostazioni page» (+88). Project Structure: `│   ├── settings/` under `components/` (+18). Theming and desktop scroll (:171-174): one new bullet «Installable app: identity and hex mirrors of `--background` in `lib/utils/app-identity.ts` (a test pins them to the tokens); no service worker; the theme picker lives only on Impostazioni — details in AGENTS.md» (+213). Development Commands: one row `node scripts/genera-icone.mjs` «Regenerate the manifest PNGs from `src/app/icon.svg`, then commit them» (+109). The detail (prompt capture in `Providers`, manual steps, installability check) goes to AGENTS.md, not here. | +428 (≤ 450) |
| `CLAUDE.md` — «Recent Changes» | This spec's dated entry REPLACES the one present (one entry only): installable app (manifest, icons, no service worker, iPhone steps), new Impostazioni page, theme picker moved there (D62). | the session measures new entry − replaced entry |
| `CLAUDE.md` — «Guided tests closed» | One line for this guided test added; the oldest line of the block removed (the block keeps the latest 8; the full record stays in `doc/guide/guided-testing.md`). | ≈ 0 |
| `AGENTS.md` | §1 :139, scroll-model sentence «The theme picker lives in the sidebar footer (item list in a `min-h-0 flex-1 overflow-y-auto` wrapper, picker anchored below).» rewritten to «The «Impostazioni» link lives in the sidebar footer (item list in a `min-h-0 flex-1 overflow-y-auto` wrapper, link anchored below, outside every nav group).» (+30). §6 :310, sentence «`ThemePicker` (`components/ui/theme-picker.tsx`) is mounted in `Sidebar` and `MoreSheet`» rewritten to «… is mounted only on `/impostazioni` (owner decision: no second home)» (+28). New Quick Reference row «Installability check» — new row: no existing row covers it (`Page.getInstallabilityErrors` returns `[]` even with the manifest 404 on Chromium 151; assert with `Page.getAppManifest` + HTTP) (+230). New Quick Reference row «Install prompt» — new row: no existing row covers it (`beforeinstallprompt` captured once in `Providers` by `startInstallPromptCapture`, `preventDefault()`, one `prompt()` per event; iOS and Android-without-event get manual steps; no service worker) (+260). | +548 |
| `WORKFLOW.md` § 3 | The `Browser tests:` line: new test count and whole-run time measured at the end. | ±20 |
| `doc/guide/guided-testing.md` | Full record of this guided test (phases, outcomes, owner steps R3-R5). | +900 |
| `README.md` | «Mobile-First Responsive Design» :230, «Theme switcher in the sidebar (desktop) and "More" sheet (mobile)» rewritten to «Theme switcher on the Settings (Impostazioni) page» (−15). :233 bullet «**Apple Home Screen Icon**: Custom icon when adding the app to iOS/iPad home screen» rewritten to «**Installable App**: add it to the Android or iPhone home screen from Impostazioni; it opens full screen without the browser bar (needs the network)» (+65). | +50 |
| `DESIGN.md` | §5 Navigation (:190): one sentence appended «Settings (theme, installation) live only on the Impostazioni page, reached from the last «Altro» entry and the sidebar footer; no second theme switcher.» | +150 |
| `Draft Release Temp.md` | New Features: «Added an Impostazioni (Settings) page, reachable from «Altro» on phones and from the bottom of the sidebar, with the theme switcher and an «Installa l'app» button»; «The app can now be installed on Android and iPhone: it gets its own «Ricettario» icon and opens full screen without the browser address bar (an internet connection is still needed)». Improvements: «The theme switcher moved from the sidebar and the «Altro» menu to the new Impostazioni page». | +550 |
| Code comments | `sidebar.tsx` lines 80-82 and 110-111 rewritten (picker → settings link); headers of the new files as in § 4. | ±0 |

---

## 10. Out of scope

| Deferred item | Heir |
|---|---|
| `theme-color` following a theme forced against the system (e.g. «Scuro» on a light-mode phone leaves a cream status bar) | 33 colors-touch-a11y (dark theme) |
| `ThemePicker` radio buttons at 36 px (`h-9 w-9`, `theme-picker.tsx:80`) below the touch target | 33 colors-touch-a11y |
| Sidebar regrouping «Organizza» (D40) — must keep the footer «Impostazioni» link | 32 app-shell |
| Fixed bottom bars and safe-area (`viewport-fit=cover`, `pb-safe`) in the installed app | 32 app-shell |
| Any sign-in failure inside the installed iPhone app (Google popup in standalone) found at R5 | 32 app-shell (login) |
| Network-absent states (honest empty/offline/error) inside the installed app | 27 offline-certified-reads, 28 offline-guarded-writes |
| Shopping checks surviving offline | 29 shopping-offline-check-log |
| A service-worker offline app (refused by A1/A3, reversible) | next planning session, area «lista della spesa» |
| Manifest `screenshots`, `shortcuts`, splash/startup images, richer install UI | next planning session, area «redesign» |
| `src/app/page.tsx` landing page, unreachable behind the permanent redirect `next.config.js:10-19` | dead-code elision (pass after 34) |
| README «Project Structure» tree out of date (no planner, pantry, shopping list, settings) | 34 docs-tests-alignment |

---

## 11. Contracts and files

Contracts created (new, owned by this spec; later specs use them identically):
- `buildWebManifest(): MetadataRoute.Manifest` — `src/lib/utils/app-identity.ts`
- `APP_NAME`, `APP_SHORT_NAME`, `THEME_COLOR_LIGHT`, `THEME_COLOR_DARK`, `MANIFEST_ICONS` — `src/lib/utils/app-identity.ts`
- `type InstallGuide`, `interface InstallEnvironment`, `isIosDevice(userAgent: string, maxTouchPoints: number): boolean`, `resolveInstallGuide(env: InstallEnvironment): InstallGuide` — `src/lib/utils/install-guide.ts`
- `startInstallPromptCapture(target: Window): () => void`, `requestInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'>`, `useInstallPrompt(): InstallPromptState`, `resetInstallPromptForTests(): void` — `src/lib/hooks/useInstallPrompt.ts`
- `InstallAppPanel(): JSX.Element | null` — `src/components/settings/install-app-panel.tsx`
- Route `/impostazioni` — `src/app/(dashboard)/impostazioni/page.tsx` (`ImpostazioniPage()`, default
  export), the only mount of `<ThemePicker />` (D62); its navigation entry is the sidebar footer link
  outside every group plus the last «Altro» entry (A-05-1), which spec 32 keeps as `SETTINGS_NAV_ITEM`
  and spec 33 restyles without adding a second picker

Contracts used: none at this point of the series. Spec 27 introduces `AuthContext authError /
retryAuthSync` (`src/lib/context/auth-context.tsx`); this page neither reads nor anticipates it. Existing code
used unchanged: `ThemePicker` (`src/components/ui/theme-picker.tsx`), `Button`
(`src/components/ui/button.tsx`), `e2e/support/backend.ts` (`createTestUser`, `signIn`).

Shared-contract change: none.

Files touched:
- new: `src/app/manifest.ts`, `src/lib/utils/app-identity.ts`, `src/lib/utils/app-identity.test.ts`,
  `src/lib/utils/install-guide.ts`, `src/lib/utils/install-guide.test.ts`,
  `src/lib/hooks/useInstallPrompt.ts`, `src/lib/hooks/useInstallPrompt.test.ts`,
  `src/components/settings/install-app-panel.tsx`, `src/components/settings/install-app-panel.test.tsx`,
  `src/components/layout/more-sheet.test.tsx`, `src/components/layout/sidebar.test.tsx`,
  `src/app/(dashboard)/impostazioni/page.tsx`, `public/icons/icon-192.png`,
  `public/icons/icon-512.png`, `public/icons/icon-maskable-512.png`, `scripts/genera-icone.mjs`,
  `e2e/install-settings.spec.ts`
- changed: `src/app/layout.tsx`, `src/components/providers.tsx`, `src/lib/utils/constants.ts`
  (`APP_NAME` removed),
  `src/components/layout/more-sheet.tsx`, `src/components/layout/sidebar.tsx`
- docs: `CLAUDE.md`, `AGENTS.md`, `WORKFLOW.md` (§ 3 line), `doc/guide/guided-testing.md`,
  `README.md`, `DESIGN.md`, `Draft Release Temp.md`

---

## 12. Size and model

Size **M**: one area (shell and settings), no data, no migration, no security surface, no shared
contract reused from another spec, every criterion but AC11 closed by a Jest or E2E test (AC11 is a
real-device owner step). Model: **Sonnet 5.5 · medium**. Nothing requires high: the pure code is
already written and executed; where the picker lives is the owner's D62.

## 13. Prompt

Recommended: **Sonnet 5.5 · medium** · size **M**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/05-install-settings.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/05-install-settings.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 05 nella tabella dell'indice passano a «implemented <data>»
```
