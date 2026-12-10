# 33 — Colors, dark theme, touch targets, accessibility, real italics, sheet animations

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 01, 02, 04, 05, 10, 12, 15, 16, 17, 24, 27, 32 · **Size**: M · **Model**: Sonnet 5.5 · medium

Line numbers: «commit de6e64a, 2026-12-10». Specs 02, 04, 05, 10, 15, 24, 26, 27 and 32 edit some of
these files first: find code by name and visible text, not by line.

Contrast figures in this spec are WCAG 2 ratios with alpha tints composited the way browsers do it
(gamma-encoded sRGB channels), measured in the planning session of 2026-12-10 (runner not in the repo).

## 1. The problem today

| Id | Where (de6e64a) | Today, with proof | Sev. |
|---|---|---|---|
| G1-rq-perf-13 | `src/app/layout.tsx:5-10` `displayFont` | `Bodoni_Moda({ …, weight: ['400','500','600','700'] })`, no `style`: Google is asked for `wght@400;500;600;700`, normal only (checked in the planning session with the repo's next font loader). 37 `font-display … italic` strings (e.g. `ricette/page.tsx:190`) get a synthesized oblique, against DESIGN.md:144. | low |
| G1-dead-code-11 | `ui/sheet.tsx:27,37-46`; `ui/dialog.tsx:25,42` | `animate-in`, `fade-*`, `zoom-*`, `slide-*` come from `tailwindcss-animate`, absent from `package.json` and from `tailwind.config.js:87-95`: no CSS, every Sheet/Dialog pops in one frame. | low |
| G1-ui-a11y-design-3 | `tailwind.config.js` (no `opacity` extension); 26 uses in 16 files (`status-banner.tsx:24-27`, `editorial-loader.tsx:37-41`, `ingredient-list-collapsible.tsx:170`, `steps-list-collapsible.tsx:200`, `DepartmentSection.tsx:45`, `PantryNotificationsSheet.tsx:77`, `more-sheet.tsx:56`…) | Tailwind 3.4.19 emits `/NN` only for scale steps: `bg-accent/8`, `/12`, `hover:…/18`, `bg-primary/14`, `bg-background/78`, `border-primary/18` compile to nothing (compiled in the planning session with the repo's Tailwind); `/NN` on `bg-[oklch(…)]` (`status-banner.tsx:19,26`, 4 uses) never emits. Completed sections lose their sage tint, icon bubbles their fill. | low |
| G1-ui-a11y-design-4 | `ui/status-banner.tsx:16-21,43-48`; `globals.css:254-263,349-356` | Root = `shell-panel` + tone gradient/border/shadow. `.shell-panel` (custom `@layer utilities`, emitted later) uses `background`/`border`/`box-shadow` shorthands: the four tones look the same. | low |
| G1-ui-a11y-design-5 | `recipe/extracted-recipe-preview.tsx:318-325` | Notes box `bg-yellow-50 border-yellow-200` + `text-foreground`: in dark, cream text on pale yellow ≈1.2:1. | medium |
| G1-ui-a11y-design-6 | `pantry/ExpiryBadge.tsx:11,30`; `PantryItemRow.tsx:90`; `PantryNotificationsSheet.tsx:96-98,107,116-120`; `PantryDesktopSidebar.tsx:41-43`; `StockBar.tsx` parziale fill (left here by 10) | Ochre `oklch(45% 0.14 75)` through `style={{…}}`: no `.dark` reaches it; on the dark card 2.34:1 (measured in the planning session). | medium |
| G1-ui-a11y-design-7 | `shopping-list/ShoppingItemRow.tsx:35-36,58-76,78-95,109-129` | Docblock promises 44 px; checkbox is `w-5 h-5`, name block has no handler, «Sposta»/«Rimuovi» are `p-1` (24 px) side by side, «Rimuovi» acts at once. | medium |
| G1-ui-a11y-design-8 | `pantry/PantryItemRow.tsx:36-43,95-109,112-114` | Row is `<div onClick>`, no role/tabIndex/key: «Consumato»/«Elimina prodotto» are mouse-only. «Modifica» is `opacity-0 group-hover:opacity-100` with no focus variant (AGENTS.md:84). | medium |
| G1-ui-a11y-design-9 | `ricette/[id]/cooking/page.tsx:511-518`; `steps-list-collapsible.tsx:257-275,383-399` | «Ferma timer» `rounded-full p-1` (24 px; rebuilt at 44 px by 24). «Avvia timer» is a bare underlined link (≈20 px) in a `stopPropagation` div: a near miss checks the step. | low |
| G1-ui-a11y-design-10 | `ui/dialog.tsx:48-51`; `ui/sheet.tsx:69-73` | Shared X: 16×16 px target, sr-only «Close» in English; every Dialog (ConfirmDialog…) and three Sheets. | low |
| G1-ui-a11y-design-12, G1-recipes-categories-15, G1-family-auth-shell-25 | `season-selector.tsx:59-63`; `recipe-extractor-upload.tsx:158-160`; `family-context-toggle.tsx:38-42`; `AddCustomItemSheet.tsx:54`; `ricette/[id]/page.tsx:57`, `ricette/[id]/edit/page.tsx:33` (removed by 27) | Static palette, no dark: AI badge `bg-blue-100 text-blue-700` (the only blue, DESIGN.md:127), PDF icon `bg-red-50`/`text-red-600`, `text-red-500` asterisk and recipe-page errors, family hint `text-amber-700` (3.86:1 on dark background). | low |
| G1-shopping-16 | `AddCustomItemSheet.tsx:56-93` | Three native `<input>` without `bg-background text-foreground` (AGENTS.md:65): white, or cold grey in dark; the `<select>` (`:100-105`) has them. | low |
| G1-family-auth-shell-24 | `ui/theme-picker.tsx:20-50,61,69,74` | `radiogroup` with three `radio` buttons all in the Tab order, no `onKeyDown`; `applyThemeWithTransition` centres the reveal on `clientX/Y`, 0,0 for a key click. | low |
| G1-ui-a11y-design-15 | `recipe-form.tsx:691-699,720-728,802-836,922-955`; `recipe-extractor-upload.tsx:168-176` | «✕» is the accessible name of «Elimina sezione…», «Rimuovi ingrediente», «Elimina step» (`title` becomes description); PDF remove X has no name; step controls `h-8 w-8` on touch. | low |
| G1-ui-a11y-design-16 | `globals.css:109-110,146-147` | Cream on `--destructive`: 4.39:1 light, 3.26:1 dark; ConfirmDialog buttons are `text-sm`. `text-destructive` on cream also 4.39. | low |
| G1-ui-a11y-design-21 | `season-selector.tsx:71-83`; `dispensa/page.tsx` `CategorySection:35-74`; 0fr panels in `ricette/page.tsx:279-283`, `ingredient-list-collapsible.tsx:243-248`, `steps-list-collapsible.tsx:322-327`, `DepartmentSection.tsx:68-75`, `PantryOwnedSection.tsx:56-63`, `ShoppingSection.tsx:76-80` | No `aria-pressed` on seasons; dispensa header without `type`/`aria-expanded`/`aria-controls`; a 0fr panel only clips, its buttons stay in the Tab order (`disclosure-panel.tsx:90-96` already solves it). | low |
| G1-ui-a11y-design-23 | `PantryItemRow.tsx:76`; `recipe-form.tsx:958` | Jost body in `italic` (DESIGN.md:144); the scan finds exactly these two. | low |
| G1-ui-a11y-design-24 | `(auth)/login/page.tsx:25`; `register/page.tsx:24,46`; `src/app/page.tsx:6` | `min-h-screen` (static 100vh, AGENTS.md:23): with the address bar shown the card drops and the page scrolls. | low |
| G1-ui-a11y-design-17 | `lib/utils/pantry-utils.ts:12,17,18` | Blue department hues. Out of scope (D37, § 10). | low |

Handed here by other specs, and found while measuring:

| From | Where (de6e64a) | Today, with proof | Sev. |
|---|---|---|---|
| 05 § 10, 32 § 10 | `ui/theme-picker.tsx:80` | Options are `h-9 w-9` (36 px), also on the phone Impostazioni page. | low |
| 05 § 10, 32 § 10 | 05's `viewport.themeColor` (two `media` metas) | With «Scuro» chosen on a phone in light mode, the light-media meta wins: cream status bar over a dark page. | low |
| 26 § 10 | `ui/button.tsx:23` `icon: 'h-10 w-10'` | 40 px: «Settimana precedente/successiva» (`lista-spesa/page.tsx:140,147`), the hamburger (`header.tsx:24`), the session delete (`cotture-in-corso/page.tsx:221`). | low |
| 24 § 10 | whole app | Global review of touch targets, contrast and reduced motion: this table plus the guard of § 6.1. 24's chip pulse is already `motion-safe:`. | — |
| 02 § 10 | `scripts/collaudo-finestre.mjs` (no theme option) | The phased chat indicator was never looked at in dark. | low |
| measured | `globals.css:143` dark `--accent: 58% 0.09 148` | `text-accent` is 4.31:1 on the dark card and 3.88:1 on its own `/10` tint over the card (3.28:1 over `muted`): badge «In dispensa…» `ShoppingItemRow.tsx:89`, current department `MoveToDepartmentSheet.tsx:55`, completed headers and their counters `DepartmentSection.tsx:45,63`, `ShoppingSection.tsx:54,69`, `AdHocRecipeGroup.tsx:51,58` (on `/8`, which starts painting with A-opacity), completed section titles `ingredient-list-collapsible.tsx:235`, `steps-list-collapsible.tsx:314` (on `/12`), StatusBanner success icon `status-banner.tsx:25` (on `/14`), the AI suggestions heading `extracted-recipe-preview.tsx:159` and the «Salvata» label `NewRecipeReviewCard.tsx:97` (both on a `bg-accent/8` set on a parent element, `:158` and `:77`). Even at 64% sage text on its tint stays at 4.06:1 over dark `muted`. | medium |
| measured | `CookableSuggestions.tsx:68,69,90` (`:36` is `STATUS_COLORS`, never read, deleted by 10); `PantryItemQuickSheet.tsx:141` | `text-accent-foreground` off its fill: «Con quello che hai», «Hai tutto», the «Consumato» icon are cream on cream in light (1.14:1 on `bg-accent/10`, 1.20:1 on `bg-muted`) and dark on dark in dark (1.22:1). | medium |

---

## 2. Goal and acceptance criteria

Test names are in § 6; «guard» = `src/lib/utils/design-audit.test.ts`.

| AC | Criterion | Proof |
|---|---|---|
| AC1 | Every opacity modifier in `src/**/*.tsx` is an emitted step; no `/NN` on an arbitrary colour. | guard: opacity steps, arbitrary modifier, emission |
| AC2 | No Tailwind palette class outside two allow-listed files; no string that starts with an `oklch(<digit>` literal (inline `style`), which no `.dark` override can reach. Literals inside arbitrary classes paired with a `dark:` variant (auth pages, MoreSheet, Sidebar) stay. | guard: palette, literals |
| AC3 | 4.5:1 in both themes for destructive (button, text on background/card), warning (on background/card, on its 10% tint over card and over muted), accent text on card, primary and accent buttons; tints blended in gamma-encoded sRGB. | guard: «tokens in %s», gamma blend |
| AC4 | StatusBanner tones differ in fill and border, both themes. | `status-banner.test.tsx`; guided F5 |
| AC5 | Bodoni loaded with its real italic; Jost never italic. | `layout.test.tsx`; guard: italics; guided A, F3 |
| AC6 | Sheets/dialogs animate; under reduced motion they appear and vanish at once. | guard: emission; `overlay-primitives.test.tsx`; guided C3, F2 |
| AC7 | Shared close X is 44×44 px, named «Chiudi». | `overlay-primitives.test.tsx` |
| AC8 | Tapping a shopping item's name checks it; checkbox, «Sposta», «Rimuovi» are 44 px. | `ShoppingItemRow.test.tsx`; E2E `plan-shopping.spec.ts` (Firestore) |
| AC9 | A pantry row opens from the keyboard; «Modifica» shows on focus. | `PantryItemRow.test.tsx`; E2E `pantry-cooking.spec.ts` (Firestore `qty` 3 → 2) |
| AC10 | ThemePicker: one Tab stop, arrows move focus and selection, wrapping. | `roving-focus.test.ts`, `theme-picker.test.tsx` |
| AC11 | Collapsed content leaves the Tab order and the a11y tree; dispensa header announces its state. | `dispensa/page.test.tsx`, `DepartmentSection.test.tsx` |
| AC12 | Symbol-only form buttons named by action; PDF remove X named; step controls 44 px below `lg`. | `recipe-form.test.tsx`, `recipe-extractor-upload.test.tsx` |
| AC13 | Season toggles expose `aria-pressed`; AI badge on-palette. | `season-selector.test.tsx`; guard: palette |
| AC14 | Every ochre warning uses the `warning` token. | guard: literals, tokens; `StockBar.test.tsx`; guided F1 |
| AC15 | No `min-h-screen` in `src`. | guard: dynamic viewport |
| AC16 | «Avvia timer» is 44 px; a tap or Enter/Space on it starts the timer and never checks the step. | `steps-list-collapsible.test.tsx` |
| AC17 | ThemePicker options are 44 px below `lg`; every `size="icon"` Button is 44 px. | `theme-picker.test.tsx`; `button.test.tsx` |
| AC18 | Once the theme is resolved, every `theme-color` meta carries the colour of the theme on screen. | `theme-color-sync.test.tsx`; guided C6 |
| AC19 | `text-{primary,accent,destructive}-foreground` appears only in a class string that also sets its own plain fill. | guard: foreground on its fill |
| AC20 | The chat phase indicator is readable in dark theme. | guard: palette, literals, foreground on its fill (it uses tokens only), tokens in `.dark`; guided C5 |
| AC21 | Text on a sage tint is `text-foreground` in both themes: no class string pairs plain `text-accent` with `bg-accent/NN`; completed department/section/ad-hoc titles and counters, the «Con quello che hai» heading, the AI suggestions heading of the preview and the planner's «Salvata» too. Sage stays in tints, borders and separately classed icons. | guard: sage text on sage tint; `DepartmentSection.test.tsx`, `ShoppingSection.test.tsx`, `AdHocRecipeGroup.test.tsx`, `steps-list-collapsible.test.tsx`, `ingredient-list-collapsible.test.tsx`, `CookableSuggestions.test.tsx`, `extracted-recipe-preview.test.tsx`, `NewRecipeReviewCard.test.tsx`; guided C7, F1, F4 |

---

## 3. Decisions

Owner (from the series index § 4):
- **D36 (2026-12-10)** — corsivo dei titoli: «Corsivo vero» (Bodoni Moda italic caricato).
- **D39 (2026-12-10)** — fogli e finestre: «Animali» (tailwindcss-animate installato e configurato; rispetta prefers-reduced-motion).
- **D37 (2026-12-10)** — tinte blu dei reparti: «Decidi nel redesign» → G1-ui-a11y-design-17 out of scope.
- **D62 (2026-12-10)** — selettore del tema solo in Impostazioni: the `ThemePicker` changes of § 4.9 reach
  one page, 05's Impostazioni, on the phone and on the desktop.
- No earlier decision is reversed by this spec.

Adopted, reversible (with reason):
- **A-opacity**: extend `theme.extend.opacity` with 8, 12, 14, 18, 78 instead of rewriting 26 classes to the nearest step. Keeps the tints as drawn; the guard stops new off-scale steps.
- **A-gamma**: contrast of text on an alpha tint is measured with the tint composited in gamma-encoded sRGB, as browsers paint it (CSS blends encoded channels). Linear-light compositing overstates light tints and understates dark ones.
- **A-warning-token**: one new token `--warning` (ochre) — light `46% 0.11 75`, dark `80% 0.10 78`; text sits on `/10` tints or lighter, chips up to `/15`. Replaces four hand-made ochres (pantry, StatusBanner, StockBar, family hint). AGENTS.md:72 («warnings: `text-primary`») becomes `text-warning`: the pantry already tells «presto» (ochre) from «scaduto» (rust). Light 46% (not 48%) because the «presto» badge also sits on the `bg-muted` row of the «Avvisi» sheet (`PantryNotificationsSheet.tsx:77`): 48% gives 4.46 there. Figures, light/dark: on background 6.64/10.30, on card 6.64/9.41, on its `/10` tint over card 5.73/7.77, over muted 4.83/6.49.
- **A-accent-dark**: dark `--accent` 58% → **64% 0.09 148**. `text-accent` is used as text on card or background in seven places (the two sidebar labels, the statistics rank, the family-profile success line, the «Hai già in casa» stock line, the shopping progress percentage, the recipe-text counter); fixing the token fixes them all. Dark: on card 4.31 → 5.48, accent button 4.73 → 6.01. Light accent unchanged (5.30 on card).
- **A-sage-on-tint (adopted 2026-12-10)**: sage text on a sage tint becomes `text-foreground` on that tint, as the AI badge (A-ai-badge). Today it is 3.88:1 on the dark card's `/10` tint; the lighter dark sage alone leaves it at 4.06:1 over dark `muted`, while the body colour on the same tints is 9.75:1 or more. Places: the «In dispensa…» badge, the current department in «Sposta in reparto», the completed department/section/ad-hoc headers and their counters, the completed section titles of ingredients and steps, the StatusBanner success icon, the «Con quello che hai» heading, the AI suggestions heading of the extracted-recipe preview, the «Salvata» label of the planner's review card. The sage stays in the tint, the border and the icons classed apart (chevrons, ✓, ChefHat, Sparkles, Check: a graphic needs 3:1). The guard flags plain `text-accent` with `bg-accent/NN` in one class string; where the text and the tint sit on different elements a component test holds the body colour (§ 6.3).
- **A-foreground-on-fill**: `text-accent-foreground` off its fill becomes `text-accent` where it sits on a neutral surface («Hai tutto» outline chip, the ChefHat and «Consumato» icons) and `text-foreground` where it is text on the sage tint («Con quello che hai», A-sage-on-tint); the guard forbids a plain `text-*-foreground` without its plain fill in the same class string.
- **A-theme-color**: a client `ThemeColorSync` rewrites the `content` of 05's two `theme-color` metas to the resolved theme's colour; before the theme is resolved the `media` pair decides, as in 05. No change to 05's `viewport` export.
- **A-icon-size**: the shared Button `icon` size becomes `h-11 w-11` (root of the 40 px arrows), not a per-call override.
- **A-destructive**: light `--destructive` 58% → **54%** `0.22 25` (5.18:1 both as button and as text); dark `--destructive-foreground` 97% → **16% 0.02 60** (dark text, like primary/accent in dark: 5.47:1). Hover `/90` on a cream card stays ≈3.7:1 for the hover instant, as `hover:bg-primary/90` today: accepted.
- **A-banner**: StatusBanner stops using `shell-panel` and paints its own surface; EditorialLoader drops its dead `shadow-[…]`.
- **A-font**: Bodoni as the variable font (`weight` omitted, `style: ['normal','italic']`): 2 files instead of 8 static ones.
- **A-motion**: shadcn's tailwindcss-animate classes kept; sheet 300 ms in / 200 ms out; dialog 200 ms; reduced motion through `data-[state=…]:motion-reduce:animate-none` (a bare `motion-reduce:animate-none` loses on specificity, measured in the planning session on the emitted CSS). Radix then unmounts at once.
- **A-centered-sheet**: the four bottom sheets that become centred modals on `lg` share `sheetCenteredOnDesktop`, with slide offsets so the modal settles in place.
- **A-pantry-row**: one real `<button>` stretched over the row (`absolute inset-0`), «Modifica» above it (`relative z-10`): valid HTML, Tab and Enter/Space for free.
- **A-shopping-row**: tapping the name block toggles too (pointer only; keyboard keeps the checkbox). «Rimuovi» stays one tap without confirmation: the 44 px target removes the mis-tap. «Sposta»/«Rimuovi» share one wrapper with negative margins, so the name loses 4 px, not 40.
- **A-theme**: keep the radio-group semantics and add the roving tabindex (APG): the choice is exclusive.
- **A-collapse**: one helper `collapsedContentClass(isOpen)` used by the seven 200 ms collapsibles (DisclosurePanel keeps its own 300 ms copy).
- **A-close**: X box `h-11 w-11` at `right-1 top-1`; `DialogTitle` gets `px-8 sm:pl-0` so a title never runs under it.
- **A-ai-badge**: `border-accent/30 bg-accent/10 text-foreground`: body text on the sage tint (A-sage-on-tint), the quietest replacement of the only blue in the app.
- **A-tour-tooling**: `scripts/collaudo-finestre.mjs` gains `--scheme=dark|light` and `--motion=reduce`: dark theme in the tour without dictating a click (also the flag 02 § 10 asked for).

---

## 4. The solution

### 4.1 Data

No Firestore field, rule, index or migration: styling and markup only. Department colours untouched (D37).

### 4.2 Dependency — `package.json`

The implementer runs `npm install -D tailwindcss-animate@1.0.7` (build-time plugin, peer `tailwindcss
>=3.0.0`; `-D` like `tailwindcss`: Vercel and the `Dockerfile` `npm ci` at `:6` install dev deps before
the build), records it in `doc/guide/dipendenze.md`, runs `npm audit`.

### 4.3 `tailwind.config.js`

Three changes (compiled in the planning session with the repo's Tailwind, without the plugin line):
```js
// inside theme.extend.colors, after `card`
        warning: 'oklch(var(--warning) / <alpha-value>)',
      },
      // Off-scale steps used by the editorial tints (`bg-accent/8`, `bg-primary/14`,
      // `bg-background/78`…). Tailwind 3 emits an opacity modifier only for a step of
      // this scale: anything else produces no CSS at all, with no warning.
      opacity: {
        8: '0.08',
        12: '0.12',
        14: '0.14',
        18: '0.18',
        78: '0.78',
      },
// plugins
  plugins: [
    // Enter/exit animations of the Radix sheets and dialogs (`data-[state=open]:animate-in`…).
    require('tailwindcss-animate'),
    function({ addUtilities }) { /* .pb-safe, unchanged */ },
  ],
```

### 4.4 `src/app/globals.css`

- `:root` (after `--ring`, `:114`): `--warning: 46% 0.11 75; /* ochre, warnings only */`;
  `--destructive: 54% 0.22 25;` (`:109`).
- `.dark` (after `--ring`, `:151`): `--warning: 80% 0.10 78;`; `--destructive-foreground: 16% 0.02 60;`
  (`:147`); `--accent: 64% 0.09 148;` (`:143`). OKLCH components only (AGENTS.md:87).

### 4.5 `src/app/layout.tsx`

```ts
// Variable font (wght 400-900) in both styles: the editorial titles are Bodoni in a real
// italic, not a slanted roman. One file per style instead of one per weight.
const displayFont = Bodoni_Moda({
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
  style: ['normal', 'italic'],
});
```
Request becomes `ital,wght@0,400..900;1,400..900` (checked in the planning session with the repo's next 16.4.6 loader).
Jost and 05's `metadata`/`viewport` unchanged.

### 4.6 New `src/components/ui/motion-classes.ts`

```ts
/** Shared class strings. Under src/components because Tailwind never scans src/lib. */

/**
 * No enter/exit animation under prefers-reduced-motion. Same `data-[state=…]` variant as
 * `animate-in`/`animate-out`, or it loses on specificity; Radix then unmounts at once.
 */
export const reducedMotionStill =
  'data-[state=open]:motion-reduce:animate-none data-[state=closed]:motion-reduce:animate-none';

/**
 * Inner wrapper of a 200 ms 0fr ↔ 1fr grid collapsible. A 0fr row only clips: without
 * `invisible` its buttons stay focusable. Hiding waits for the collapse to finish.
 */
export function collapsedContentClass(isOpen: boolean): string {
  return isOpen
    ? 'visible'
    : 'invisible [transition:visibility_0s_linear_200ms] motion-reduce:[transition:none]';
}
```

### 4.7 `src/components/ui/dialog.tsx` and `sheet.tsx`

`dialog.tsx`:
- `DialogOverlay` class: shadcn string unchanged + `reducedMotionStill`.
- `DialogContent` class: shadcn string unchanged (`duration-200 … slide-in-from-top-[48%]`) +
  `reducedMotionStill`.
- New export, used by both primitives:
  ```ts
  /** Shared close X: a 44px target, named in Italian like the rest of the UI. */
  export const overlayCloseButtonClass =
    'absolute right-1 top-1 flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground opacity-80 ring-offset-background transition-opacity hover:bg-secondary hover:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none';
  ```
  Close: `<DialogPrimitive.Close className={overlayCloseButtonClass}><X className="h-4 w-4" aria-hidden="true" /><span className="sr-only">Chiudi</span></DialogPrimitive.Close>`.
- `DialogTitle`: `'px-8 text-lg font-semibold leading-none tracking-tight sm:pl-0'`.

`sheet.tsx`:
- `SheetOverlay`: shadcn string + `reducedMotionStill`.
- `sheetVariants` base:
  `` `fixed z-50 gap-4 bg-background p-6 shadow-lg ease-out data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:duration-300 data-[state=closed]:duration-200 ${reducedMotionStill}` ``
  (drops `transition ease-in-out`: nothing transitions on a sheet). `side` variants unchanged.
- Close (when `showClose`): same markup as the Dialog, `className={overlayCloseButtonClass}`
  (drops the dead `data-[state=open]:bg-secondary`).
- New export:
  ```ts
  /** Bottom sheet → centred modal from `lg`; slide offsets match the centring. Width stays with the caller. */
  export const sheetCenteredOnDesktop =
    'lg:inset-x-auto lg:left-1/2 lg:-translate-x-1/2 lg:bottom-auto lg:top-1/2 lg:-translate-y-1/2 lg:rounded-2xl lg:data-[state=open]:slide-in-from-left-1/2 lg:data-[state=open]:slide-in-from-top-[48%] lg:data-[state=closed]:slide-out-to-left-1/2 lg:data-[state=closed]:slide-out-to-top-[48%]';
  ```
  Callers replace the seven positioning classes (`lg:inset-x-auto lg:left-1/2 lg:-translate-x-1/2
  lg:rounded-2xl lg:bottom-auto lg:top-1/2 lg:-translate-y-1/2`) with `cn(sheetCenteredOnDesktop, …)`,
  keeping their width and height: `PantryAddSheet.tsx:108` (`lg:w-[540px]`), `PantryItemQuickSheet.tsx:112`
  (`lg:w-[480px]`), `AddCheckedToPantrySheet.tsx:110` (`lg:w-[540px]`), `MealSlotEditorSheet.tsx:268-274`
  (`lg:w-[560px] lg:border lg:h-[min(85vh,760px)]`). `PantryNotificationsSheet` (bottom-right panel)
  and `more-sheet` (`lg:hidden`) keep theirs.

### 4.8 `src/lib/utils/roving-focus.ts` (new, pure; run in the planning session, `tsc --strict` clean)

```ts
/** WAI-ARIA radio group: arrows move focus and selection together, wrapping; Home/End jump. */
export function nextRovingIndex(current: number, key: string, count: number): number | null {
  if (count <= 0) return null;
  const from = current >= 0 && current < count ? current : 0;
  switch (key) {
    case 'ArrowRight': case 'ArrowDown': return (from + 1) % count;
    case 'ArrowLeft': case 'ArrowUp': return (from - 1 + count) % count;
    case 'Home': return 0;
    case 'End': return count - 1;
    default: return null;
  }
}
/** The one option in the Tab order: the checked one, else the first. */
export function rovingTabStop(checkedIndex: number): number { return checkedIndex >= 0 ? checkedIndex : 0; }
```

### 4.9 `src/components/ui/theme-picker.tsx`

Signature unchanged: `ThemePicker({ className }: { className?: string })`. New private helpers:
```ts
interface RevealOrigin { x: number; y: number }
/** Pointer for a mouse/touch click; the option's centre otherwise (Enter/Space report 0,0). */
function revealOrigin(target: HTMLElement, pointer?: { clientX: number; clientY: number; detail: number }): RevealOrigin {
  if (pointer && pointer.detail > 0) return { x: pointer.clientX, y: pointer.clientY };
  const rect = target.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}
function applyThemeWithTransition(value: ThemeValue, origin: RevealOrigin, setTheme: (t: string) => void): void
// body unchanged, `const { x: cx, y: cy } = origin;`
```
In the component: `optionRefs = useRef<Array<HTMLButtonElement | null>>([])`; `checkedIndex = mounted ?
OPTIONS.findIndex((o) => o.value === theme) : -1`; `tabStop = rovingTabStop(checkedIndex)`. Each option:
`ref`, `aria-checked={index === checkedIndex}`, `tabIndex={index === tabStop ? 0 : -1}`, `onClick={(e) =>
applyThemeWithTransition(value, revealOrigin(e.currentTarget, e), setTheme)}`, and
```ts
onKeyDown={(e) => {
  const next = nextRovingIndex(index, e.key, OPTIONS.length);
  if (next === null) return;
  e.preventDefault();
  const nextEl = optionRefs.current[next];
  nextEl?.focus();
  if (nextEl) applyThemeWithTransition(OPTIONS[next].value, revealOrigin(nextEl), setTheme);
}}
```
(APG radio group: arrows move focus and selection; the reveal starts from the option just chosen).
Option size: `'inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors lg:h-9 lg:w-9'`
(44 px below `lg`, today's 36 px on the desktop Impostazioni page).

### 4.9b `src/components/ui/theme-color-sync.tsx` (new) and `src/components/providers.tsx`

```tsx
'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useTheme } from 'next-themes';
import { THEME_COLOR_DARK, THEME_COLOR_LIGHT } from '@/lib/utils/app-identity';

/**
 * The theme-color metas follow the system scheme through `media`: a theme chosen in the
 * app against the system would leave the status bar in the other colour. Once the theme
 * is resolved, every theme-color meta gets the colour on screen. Re-run on navigation in
 * case the metadata is rendered again.
 */
export function ThemeColorSync(): null {
  const { resolvedTheme } = useTheme();
  const pathname = usePathname();
  useEffect(() => {
    if (resolvedTheme !== 'light' && resolvedTheme !== 'dark') return;
    const color = resolvedTheme === 'dark' ? THEME_COLOR_DARK : THEME_COLOR_LIGHT;
    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
      meta.content = color;
    });
  }, [resolvedTheme, pathname]);
  return null;
}
```
Cases: `resolvedTheme` undefined (before mount) → metas untouched, 05's `media` pair decides; «Sistema» →
the resolved theme equals the system scheme, so the colour is the one the `media` pair would pick;
«Scuro» on a light phone → both metas `THEME_COLOR_DARK`. `Providers` renders `<ThemeColorSync />` as
the first child of `NextThemesProvider` (`providers.tsx:35`).

### 4.9c `src/components/ui/button.tsx`

`size.icon: 'h-11 w-11'` (`:23`). Readers: the list week arrows, the header hamburger (mobile landscape
only, the header grows 4 px there), the session delete in `cotture-in-corso/page.tsx:221`, whose wrapper
`<div className="flex gap-2">` (`:215`) becomes `flex items-center gap-2` so the 40 px «Continua» sits
centred beside it.

### 4.10 `src/components/ui/status-banner.tsx`

Props unchanged (`icon, title, description, action?, tone?, className?`; tones
`'info' | 'success' | 'warning' | 'danger'`).
```ts
const toneClasses: Record<StatusBannerTone, string> = {
  info: 'border-primary/20 bg-[linear-gradient(135deg,_oklch(var(--primary)/0.07),_oklch(var(--background)/0.98))]',
  success: 'border-accent/25 bg-[linear-gradient(135deg,_oklch(var(--accent)/0.12),_oklch(var(--background)/0.98))]',
  warning: 'border-warning/35 bg-[linear-gradient(135deg,_oklch(var(--warning)/0.12),_oklch(var(--background)/0.98))]',
  danger: 'border-destructive/20 bg-[linear-gradient(135deg,_oklch(var(--destructive)/0.08),_oklch(var(--background)/0.98))]',
};
const iconClasses: Record<StatusBannerTone, string> = {
  info: 'bg-primary/12 text-primary',
  success: 'bg-accent/14 text-foreground', // body colour on the sage bubble: sage on sage is too faint
  warning: 'bg-warning/15 text-warning',
  danger: 'bg-destructive/12 text-destructive',
};
// root, with a comment: not a `shell-panel` — its background/border/box-shadow shorthands
// are emitted after the utilities and would wipe the tone.
'relative overflow-hidden rounded-[1.35rem] border px-4 py-4 text-foreground shadow-[0_18px_35px_-28px_oklch(var(--foreground)/0.2)]'
```
The `dark:` literals of the warning tone go. Readers (every StatusBanner, 27's `QueryStateBanner`): API
unchanged, only the fill now shows.

`src/components/ui/editorial-loader.tsx`: remove `shadow-[0_24px_55px_-34px_oklch(var(--foreground)/0.32)]`
from the root (`:29`); the `/78 /18 /12 /14` classes now emit through the config.

### 4.11 Pantry (on spec 10's code)

- `ExpiryBadge.tsx`: delete `WARNING_COLOR` and the `style`; add `isWarning && 'bg-warning/10 text-warning'`.
- `PantryItemRow.tsx` (signature unchanged `({ item, onClick, onEdit })`): the root `<div>` loses
  `onClick`/`cursor-pointer`, gains `relative focus-within:border-primary/20`. First child, with a comment
  (one real button over the row; «Modifica» stays a sibling above it, a button in a button is invalid):
  `<button type="button" aria-label={\`Apri ${item.name}\`} onClick={() => onClick(item)} className="absolute inset-0 z-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background" />`.
  Both layout wrappers get `pointer-events-none`; the actions block becomes `pointer-events-auto relative
  z-10 … group-hover:opacity-100 group-focus-within:opacity-100` («Modifica» drops its `stopPropagation`,
  icon `aria-hidden`); the badge overlay adds `group-focus-within:opacity-0`; notes lose `italic`;
  «Scorta parziale» is `text-[10px] font-medium text-warning`, no `style`.
- `PantryNotificationsSheet.tsx`: «Scorte basse» header `text-warning` (no style);
  low-stock row `className="flex items-center gap-3 rounded-xl border border-warning/20 bg-warning/8 p-3"`;
  chip `cn('rounded-full px-2 py-0.5 text-[10px] font-semibold text-warning', level === 'basso' ? 'bg-warning/15' : 'bg-warning/8')`
  — today's two fills, now on the token: the «Basso» chip (`/15` on the `/8` row over background) is
  4.76:1 light, 6.67:1 dark.
- `PantryDesktopSidebar.tsx`: the low-stock card `lowStockCount > 0 ? 'bg-warning/8' : 'bg-muted'`, style gone.
- `CookableSuggestions.tsx` (on 10's code, which already deletes `STATUS_COLORS` and keeps the badge
  classes): the `ChefHat` icon → `text-accent` (icon on the `bg-accent/10` card); the «Con quello che hai»
  heading → `text-foreground` (text on the sage card, A-sage-on-tint); the «Hai tutto» chip
  (`status === 'completa'`) → `'border border-accent/30 text-accent'` (outline: the chip sits on
  `bg-background/70` over the `bg-accent/10` card, 5.10:1 light, 5.70:1 dark).
- `PantryItemQuickSheet.tsx`: the «Consumato» `CheckSquare` → `text-accent` (icon on `bg-muted`: 4.42:1
  light, 4.67:1 dark, above the 3:1 of a graphic).
- `StockBar.tsx`: `level === 'parziale' && 'bg-warning'`, the inline `background` gone (spec 10's
  comment on tokens stays true).
- `src/app/(dashboard)/dispensa/page.tsx` · `CategorySection`: `const contentId = useId();` header
  `<button type="button" aria-expanded={isOpen} aria-controls={contentId} … className="flex min-h-11 w-full items-center justify-between py-2 text-left group">`,
  `<ChevronDown aria-hidden="true" …/>`; panel `<div id={contentId} className={cn('grid …', …)}>`, inner
  `<div className={cn('overflow-hidden', collapsedContentClass(isOpen))}>`.

### 4.12 Shopping list

- `ShoppingItemRow.tsx` (props unchanged; docblock now true). The checkbox button (same role, label,
  handler) becomes the 44 px hit area `-my-2.5 -ml-3 -mr-3 flex h-11 w-11 flex-shrink-0 items-center
  justify-center rounded-md focus-visible:…` and the drawn 20 px box moves into an inner `<span
  aria-hidden="true" className="flex h-5 w-5 … rounded border-2 …">` (negative margins keep row height
  and text position). The name block gets `onClick={onToggle}` and `cursor-pointer`, no role (pointer
  only, keyboard uses the checkbox). «Sposta»/«Rimuovi» move into one wrapper, rendered when either
  exists: `<div className="-my-2.5 -ml-3 -mr-3 flex flex-shrink-0">`, each button `flex h-11 w-11
  items-center justify-center rounded-md` + existing hover, icons `aria-hidden`. Width: today the two
  icons take 72 px after the name (gap 12 + 24 + 12 + 24); the wrapper takes 76 (gap 12 − 12 + 88 − 12,
  eating 12 px of the 16 px right padding), so the name block loses 4 px. A long name wraps onto a
  second line, as today (no `truncate`). The pantry badge becomes `rounded-full bg-accent/10 px-2 py-0.5
  font-medium text-foreground` (A-sage-on-tint). Readers: `ShoppingSection`, `DepartmentSection`,
  `AdHocRecipeGroup`; props added by 07/23/26/29 stay.
- Completed headers, A-sage-on-tint: in `ShoppingSection.tsx`, `DepartmentSection.tsx` and
  `AdHocRecipeGroup.tsx` the `allChecked` header string becomes `'text-foreground bg-accent/8 border
  border-accent/30'` and the counter's `allChecked ? 'text-accent' : 'text-muted-foreground'` becomes
  `allChecked ? 'text-foreground' : 'text-muted-foreground'`; the «✓ » prefix stays.
- `MoveToDepartmentSheet.tsx`: the current department `isCurrent ? 'bg-accent/10 text-foreground' :
  'text-foreground hover:bg-muted'`.
- `AddCustomItemSheet.tsx`: the three native inputs become `<Input id=… value=… onChange=… placeholder=… />`
  (`@/components/ui/input`, which carries `bg-background`, `placeholder:text-muted-foreground`, the
  ring); `autoFocus` and `required` kept on the name. Asterisk `<span className="text-destructive" aria-hidden="true">*</span>`.
- Collapsibles: `ShoppingSection.tsx:76-80`, `DepartmentSection.tsx:68-75`, `PantryOwnedSection.tsx:56-63`:
  inner `overflow-hidden` wrapper → `cn('overflow-hidden', collapsedContentClass(expanded))`.

### 4.13 Recipes, cooking, assistant, planner

- `season-selector.tsx`: badge `className="flex items-center gap-1 rounded border border-accent/30 bg-accent/10 px-2 py-0.5 text-xs font-medium text-foreground"`;
  each season button `aria-pressed={isSelected}`.
- `extracted-recipe-preview.tsx` (on 01/04's code): notes box `className="rounded-lg border bg-secondary p-4"` (bare
  `border` = `--border`). The heading line of the categories/seasons block (`:159` today, inside the
  `bg-accent/8 border border-accent/30` box of `:158`; 04 keeps the line and makes its label «Suggerimenti AI»
  or «Categorie e stagioni») → `className="flex items-center gap-2 text-sm font-medium text-foreground"`,
  the `Sparkles` icon → `className="w-4 h-4 text-accent"` (A-sage-on-tint).
- `src/components/meal-planner/NewRecipeReviewCard.tsx` (on 17's code, props unchanged): the «Salvata»
  wrapper (`:97`, on the card's `bg-accent/8` of `:77`) → `className="flex items-center gap-1 text-foreground
  text-xs font-medium shrink-0"`, its `Check` → `className="h-3.5 w-3.5 text-accent"` (A-sage-on-tint); the
  `Sparkles` of `:84-87` keeps `isSaved ? 'text-accent' : 'text-primary'`.
- `recipe-extractor-upload.tsx`: icon box `bg-primary/10`, icon `text-primary`; remove button
  `aria-label="Rimuovi PDF"`, `className="h-11 w-11 p-0"`, `<X aria-hidden="true" …/>`.
- `family-context-toggle.tsx`: hint `text-xs text-warning`.
- `recipe-form.tsx` (on 15's code; find by `title`):
  - «Elimina sezione e tutti i suoi ingredienti»: `aria-label` = same text; `title="Elimina sezione e tutti i suoi ingredienti"` kept unchanged; `className="h-11 w-11 p-0 lg:h-9 lg:w-9"`; content `<span aria-hidden="true">✕</span>`.
  - «Rimuovi ingrediente»: `aria-label={ing.name.trim() ? \`Rimuovi ingrediente ${ing.name.trim()}\` : 'Rimuovi ingrediente'}`; `title="Rimuovi ingrediente"` kept unchanged (spec 11's E2E locates the button with `getByTitle('Rimuovi ingrediente')`); same size classes, `✕` in an `aria-hidden` span.
  - Both step toolbars (desktop `hidden sm:flex`, mobile `sm:hidden`): the three buttons `h-11 w-11 lg:h-8 lg:w-8`; `aria-label` `Sposta step ${idx + 1} in alto`, `Sposta step ${idx + 1} in basso`, `Elimina step ${idx + 1}`; titles kept; `✕` in an `aria-hidden` span; arrow icons `aria-hidden`.
  - «Questo step sarà raggruppato…»: drop `italic`.
- `steps-list-collapsible.tsx` · 24's `StepTimerControl`: idle «Avvia timer» gets `-my-2.5 inline-flex
  min-h-11 items-center gap-1.5 pr-2`. It stays inside 24's wrapper, which stops both `click` and
  `keydown` (24 § 4: `onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}`), so
  the row's `role="button"` handler (`steps-list-collapsible.tsx:216-221`, Enter/Space →
  `preventDefault()` + `onToggleStep`) never sees a tap or a key on «Avvia timer».
- Collapsibles: `ingredient-list-collapsible.tsx:243-248`, `steps-list-collapsible.tsx:322-327`,
  `ricette/page.tsx:279-283` → `collapsedContentClass(isExpanded | filtersOpen)` on the inner wrapper.
- Completed section titles, A-sage-on-tint: the `<h3>` of `ingredient-list-collapsible.tsx:235` and
  `steps-list-collapsible.tsx:314` becomes `className="font-semibold text-lg text-foreground"` in both
  states (the header sits on `bg-accent/12`, `hover:bg-accent/18`); the chevrons and the `&#10003;` glyph
  keep `text-accent`.
- Spec 27 already removes both `text-red-500` paragraphs (`ricette/[id]/page.tsx:57`,
  `ricette/[id]/edit/page.tsx:33`; 27 § 4 «They lose the red `text-red-500` paragraph»); this spec does not
  touch `ricette/[id]/page.tsx` or `edit/page.tsx`, and the palette guard confirms they are gone.

### 4.14 Auth and landing

`login/page.tsx:25`, `register/page.tsx:24, 46`, `src/app/page.tsx:6`: `min-h-screen` → `min-h-[100dvh]`
(same as the dashboard layout).

### 4.15 Tooling — `scripts/collaudo-finestre.mjs`

`openTourWindows(options)`, starting from the signature spec 27 leaves (`{ email; password; windows; base?;
minutes?; width?; height?; prepareContext?; afterSignIn?; localStorage?; afterOpen? }`), gains `colorScheme?:
'light' | 'dark'` and `reducedMotion?: 'reduce' | 'no-preference'`, passed to `browser.newContext` (`:107` at
de6e64a); CLI `--scheme=`, `--motion=`; defaults unchanged, every earlier option untouched. `--scheme=dark`
sets the system scheme of the window: the app's default theme «Sistema» then resolves to dark, with no click
on Impostazioni.

### 4.16 Indirect readers (same data or same class elsewhere)

- Every `bg-destructive text-destructive-foreground` (Button `destructive`, dispensa «Avvisi» counter)
  turns dark-on-red in dark theme; `text-destructive` moves 4 L points darker in light theme.
- Every off-scale tint of § 1 starts painting (completed sections, MoreSheet, Sidebar…): intended, seen in F2/F4.
- Sheets/Dialogs unmount after the 200 ms exit: Playwright auto-waits; E2E asserts on Firestore.
- `duration-*`/`ease-*` now also set animation timing; no element mixes them with a core
  `animate-pulse`/`animate-spin` (grep), custom `animate-*` in `globals.css` keep theirs.
- Dark `--accent` at 64%: every sage in dark gets lighter — `text-accent` labels, `bg-accent` buttons and
  ghost/outline hovers (dark `accent-foreground` text, 6.01:1), the toast success icon
  (`providers.tsx:54`), StockBar's full fill, the shell gradients (`globals.css:169,240,272,286,330,361`,
  at 5-22% alpha). Seen in F1 and F5.
- Button `icon` at 44 px: readers in § 4.9c.
- Text on a sage tint in the body colour: completion still reads from the tint, the sage border, the «✓ »
  prefix and the sage icons; nothing else depends on those classes (no test or E2E locator reads
  `text-accent`, grep). Seen in F1 and F4.
- `ThemePicker` reader: the Impostazioni page only (05 removes it from Sidebar and MoreSheet, D62).
  `StatusBanner` readers: § 4.10.

---

## 5. Constraints and traps

- **AGENTS.md:63, a class Tailwind cannot build is silently absent.** Here this means the guard checks emission, not JSX.
- **Tailwind scans only `src/pages`, `src/components`, `src/app`** (`tailwind.config.js:4-8`). Here this means shared class strings live in `src/components/ui/motion-classes.ts`, and the guard sits in `src/lib/utils/` so its sample strings never reach the production CSS.
- **AGENTS.md:87, `.dark` holds OKLCH components only.** Here this means `--warning: 80% 0.10 78;`, no wrapper.
- **AGENTS.md:72/84, tokens for warnings; no hover-only controls; `aria-label`, not `title`.** Here this means `text-warning`, `group-focus-within:opacity-100` on «Modifica», an `aria-label` on every symbol button.
- **AGENTS.md:89, `relative z-10` above `.shell-panel::before`.** Here this means StatusBanner keeps its harmless inner wrapper; the row stops citing StatusBanner.
- **AGENTS.md:90, one Tab stop per row.** Here this means the shopping name block is pointer-only (no role, not focusable).
- **AGENTS.md:118, test sheets at phone and ≥1440 px.** Here this means the centred-sheet offsets are seen at 1600 px (F2).
- **AGENTS.md:79, `motion-reduce:transition-none` on 0fr→1fr.** Here this means the helper drops the visibility delay too.
- **CLAUDE.md, Confirmations and touch.** Here this means «Rimuovi» stays without ConfirmDialog and every changed control is visible below `lg`.
- **CLAUDE.md, Theming.** Here this means the `dark:` literals of the StatusBanner warning go; the token adapts.
- **AGENTS.md:72, completion states in `text-accent` on `bg-accent/10`.** Here this means the row is rewritten (§ 9): text on a sage tint is `text-foreground`. The guard reads one class string at a time, so every text whose colour sits on a different element from the tint is held by a component test, not by the guard: the completed department, section and ad-hoc titles and counters by `DepartmentSection.test.tsx`, `ShoppingSection.test.tsx` and `AdHocRecipeGroup.test.tsx`; the completed section titles by `steps-list-collapsible.test.tsx` and `ingredient-list-collapsible.test.tsx`; the «Con quello che hai» heading by `CookableSuggestions.test.tsx`; the AI suggestions heading by `extracted-recipe-preview.test.tsx`; «Salvata» by `NewRecipeReviewCard.test.tsx`.
- **AGENTS.md:88, next-themes `mounted`.** Here this means `checkedIndex` is `-1` before mount and `rovingTabStop` keeps the first option reachable.
- **Series labels never enter code, comments or test names.**

---

## 6. Tests

### 6.1 Jest, pure — `src/lib/utils/design-audit.ts` (new) + `design-audit.test.ts` (new)

Both files are given in full below. In the planning session of 2026-12-10 (runner not in the repo)
`design-audit.ts` was transpiled with the repo's TypeScript and run on today's repo (9 checks green;
`tsc --strict --noEmit` 0 errors): it lists exactly the § 1 hits (26 off-scale, 4 arbitrary, the palette
classes plus the two allowed files, the ochre literals, 2 italics, 4 `min-h-screen`, the 5
foreground-without-fill uses); 0 off-scale with the new scale; every proposed token pair ≥ 4.5 with gamma
compositing, while today's dark destructive (3.26), dark accent on card (4.31) and light warning at 48%
over muted (4.46) fail. A second run covered `findAccentTextOnAccentTint` (5 checks green, `tsc
--strict` 0 errors): the six same-string hits of today (`AdHocRecipeGroup.tsx:51`, `DepartmentSection.tsx:45`,
`MoveToDepartmentSheet.tsx:55`, `ShoppingItemRow.tsx:89`, `ShoppingSection.tsx:54`, `status-banner.tsx:25`),
none on `text-accent-foreground`, a variant-prefixed `hover:text-accent` or a solid `bg-accent`. The `.test.ts` itself runs only inside the repo (Jest, Tailwind
and PostCSS from `node_modules`).

`src/lib/utils/design-audit.ts`:
```ts
/**
 * Helpers of the design-system guard test: class scans over the sources and the WCAG
 * contrast of the theme tokens. Pure: the test reads the files and passes the text.
 */

export interface ClassFinding {
  file: string;
  line: number;
  match: string;
}

const COLOR_UTILITY = '(?:bg|text|border(?:-[trblxy])?|ring(?:-offset)?|from|via|to|fill|stroke|outline|divide|decoration|placeholder|shadow|caret)';
const THEME_COLOR = '(?:background|foreground|primary|secondary|muted|accent|destructive|card|popover|border|input|ring|warning|white|black)';
const RAW_SCALE = '(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)';
// A class starts the string or follows a space, a quote, a backtick or a variant colon:
// `slide-in-from-left-1/2` or `w-1/2` never match.
const START = '(?<=^|[\\s"\'`:])';

/** `bg-accent/12`, `hover:text-primary-foreground/70`, `bg-primary-600/10` → the modifier. */
const OPACITY_MODIFIER = new RegExp(`${START}${COLOR_UTILITY}-${THEME_COLOR}(?:-[a-z]+)?(?:-\\d{2,3})?\\/(\\d+)(?![\\w.%\\]])`, 'g');
/** `/NN` on an arbitrary colour: Tailwind 3 cannot apply it to an `oklch(...)` literal. */
const ARBITRARY_COLOR_MODIFIER = new RegExp(`${START}${COLOR_UTILITY}-\\[[^\\]\\s]+\\]\\/\\d+`, 'g');
/** Tailwind's static palette (`text-red-500`, `bg-blue-100`, `text-white`). */
const RAW_PALETTE = new RegExp(`${START}${COLOR_UTILITY}-(?:${RAW_SCALE}-\\d{2,3}|white|black)(?![\\w-])`, 'g');
/** A colour literal in a string (`style={{ color: 'oklch(45% …)' }}`): no `.dark` can reach it. */
const INLINE_COLOR_LITERAL = /['"`]oklch\(\d/g;

function scan(file: string, text: string, pattern: RegExp): ClassFinding[] {
  const findings: ClassFinding[] = [];
  text.split('\n').forEach((lineText, index) => {
    for (const found of lineText.matchAll(pattern)) {
      findings.push({ file, line: index + 1, match: found[0] });
    }
  });
  return findings;
}

/** Opacity modifiers whose step is not in `scale` (Tailwind emits nothing for them). */
export function findOffScaleOpacity(file: string, text: string, scale: ReadonlySet<string>): ClassFinding[] {
  return scan(file, text, OPACITY_MODIFIER).filter((finding) => {
    const step = finding.match.slice(finding.match.lastIndexOf('/') + 1);
    return !scale.has(step);
  });
}

export function findArbitraryColorModifiers(file: string, text: string): ClassFinding[] {
  return scan(file, text, ARBITRARY_COLOR_MODIFIER);
}

export function findRawPaletteClasses(file: string, text: string): ClassFinding[] {
  return scan(file, text, RAW_PALETTE);
}

export function findInlineColorLiterals(file: string, text: string): ClassFinding[] {
  return scan(file, text, INLINE_COLOR_LITERAL);
}

/** Every use of one exact class (`min-h-screen`), variants included. */
export function findClass(file: string, text: string, className: string): ClassFinding[] {
  const escaped = className.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  return scan(file, text, new RegExp(`${START}${escaped}(?![\\w-])`, 'g'));
}

/** A quoted class string with `italic` but no `font-display`: Jost in italics. */
const QUOTED_WITH_ITALIC = /(["'`])([^"'`\n]*\bitalic\b[^"'`\n]*)\1/g;

export function findBodyItalic(file: string, text: string): ClassFinding[] {
  return scan(file, text, QUOTED_WITH_ITALIC).filter(
    (finding) => !/\bfont-display\b/.test(finding.match) && !/(^|[\s"'`])not-italic\b/.test(finding.match)
  );
}

/**
 * A quoted class string that sets `text-{primary|accent|destructive}-foreground` with no
 * plain `bg-` of the same colour: a "foreground" token is only readable on its own fill
 * (cream on cream otherwise). Variant-prefixed pairs (`hover:bg-accent
 * hover:text-accent-foreground`) are not plain uses and are skipped.
 */
const QUOTED_CLASSES = /(["'`])([^"'`\n]*)\1/g;
const PLAIN_FOREGROUND = /(?<=^|\s)text-(primary|accent|destructive)-foreground(?![\w/-])/g;
const PLAIN_FILL: Record<string, RegExp> = {
  primary: /(?<=^|\s)bg-primary(?![\w/-])/,
  accent: /(?<=^|\s)bg-accent(?![\w/-])/,
  destructive: /(?<=^|\s)bg-destructive(?![\w/-])/,
};

export function findForegroundWithoutFill(file: string, text: string): ClassFinding[] {
  return scan(file, text, QUOTED_CLASSES).flatMap((finding) => {
    const classes = finding.match.slice(1, -1);
    return [...classes.matchAll(PLAIN_FOREGROUND)]
      .filter((used) => !PLAIN_FILL[used[1]].test(classes))
      .map((used) => ({ ...finding, match: used[0] }));
  });
}

/**
 * A quoted class string that puts plain `text-accent` on a `bg-accent/NN` tint. Sage text
 * on its own tint is the weakest pair of the palette (under 4.5:1 over the dark `muted`
 * even with the lighter dark sage): what the same string colours is `text-foreground`; the
 * sage stays in the tint, the border and in icons classed apart (a graphic needs 3:1).
 */
const PLAIN_ACCENT_TEXT = /(?<=^|\s)text-accent(?![\w/-])/;
const PLAIN_ACCENT_TINT = /(?<=^|\s)bg-accent\/\d+(?![\w.%\]])/;

export function findAccentTextOnAccentTint(file: string, text: string): ClassFinding[] {
  return scan(file, text, QUOTED_CLASSES)
    .filter((finding) => {
      const classes = finding.match.slice(1, -1);
      return PLAIN_ACCENT_TEXT.test(classes) && PLAIN_ACCENT_TINT.test(classes);
    })
    .map((finding) => ({ ...finding, match: 'text-accent' }));
}

/** `"58% 0.22 25"` (the shape of every token in globals.css) → [L, C, h]. */
export function parseOklchComponents(value: string): [number, number, number] {
  const [l, c, h] = value.trim().split(/\s+/);
  return [parseFloat(l), parseFloat(c), parseFloat(h)];
}

/** Linear sRGB of an OKLCH colour, each channel clamped to the gamut. */
export function oklchToLinearSrgb([l, c, h]: [number, number, number]): [number, number, number] {
  const L = l / 100;
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return [
    clamp(4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_),
    clamp(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_),
    clamp(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_),
  ];
}

/** sRGB transfer curve: linear light ↔ the encoded channel the browser blends. */
const encode = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const decode = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/**
 * `top` at `alpha` over `bottom`, both linear sRGB. Browsers blend the gamma-encoded
 * channels (CSS default), not linear light: the result is decoded back to linear.
 */
export function over(top: [number, number, number], alpha: number, bottom: [number, number, number]): [number, number, number] {
  return [0, 1, 2].map((i) => decode(encode(top[i]) * alpha + encode(bottom[i]) * (1 - alpha))) as [number, number, number];
}

/** WCAG 2 contrast ratio of two linear sRGB colours. */
export function contrastRatio(x: [number, number, number], y: [number, number, number]): number {
  const luminance = (rgb: [number, number, number]) => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The `--name: components;` declarations of one block of globals.css: `':root'` or
 * `'.dark'` (the first block with that selector).
 */
export function readTokenBlock(css: string, selector: ':root' | '.dark'): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) return {};
  const body = css.slice(start, css.indexOf('}', start));
  const tokens: Record<string, string> = {};
  for (const found of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) tokens[found[1]] = found[2].trim();
  return tokens;
}
```

`src/lib/utils/design-audit.test.ts` (`RAW_PALETTE_ALLOWED` = `color-palette-picker.tsx`, check glyph over
a user swatch, and `toast.tsx`, dead toast stack left to the elision, § 10; `tailwindcss`, `postcss`, `tailwindcss/resolveConfig`
and `tailwind.config.js` are `require`d because they are CommonJS build tools):
```ts
/**
 * @jest-environment node
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import path from 'path';
import {
  contrastRatio, findAccentTextOnAccentTint, findArbitraryColorModifiers, findBodyItalic, findClass, findForegroundWithoutFill,
  findInlineColorLiterals, findOffScaleOpacity, findRawPaletteClasses, oklchToLinearSrgb, over, parseOklchComponents,
  readTokenBlock, type ClassFinding,
} from './design-audit';

/* Tailwind and PostCSS are CommonJS build tools: required, not imported. */
const postcss: typeof import('postcss').default = require('postcss');
const tailwindcss: (config: object) => import('postcss').AcceptedPlugin = require('tailwindcss');
const resolveConfig: (config: object) => { theme: { opacity: Record<string, string> } } =
  require('tailwindcss/resolveConfig');
const tailwindConfig: object = require('../../../tailwind.config.js');

const ROOT = path.resolve(__dirname, '../../..');

function componentSources(): Array<{ file: string; text: string }> {
  const out: Array<{ file: string; text: string }> = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith('.tsx') && !name.endsWith('.test.tsx')) {
        out.push({ file: path.relative(ROOT, full).split(path.sep).join('/'), text: readFileSync(full, 'utf8') });
      }
    }
  };
  walk(path.join(ROOT, 'src'));
  return out;
}
const sources = componentSources();
const collect = (find: (file: string, text: string) => ClassFinding[]) =>
  sources.flatMap(({ file, text }) => find(file, text)).map((f) => `${f.file}:${f.line} ${f.match}`);

/** Palette classes that stay, with why. */
const RAW_PALETTE_ALLOWED: Record<string, string> = {
  'src/components/ui/color-palette-picker.tsx': 'check glyph drawn over a user-chosen category swatch',
  'src/components/ui/toast.tsx': 'Radix toast primitive that nothing opens: its toast() has no caller',
};

describe('design system guard', () => {
  test('should use only opacity steps that Tailwind emits', () => {
    const scale = new Set(Object.keys(resolveConfig(tailwindConfig).theme.opacity));
    expect(collect((file, text) => findOffScaleOpacity(file, text, scale))).toEqual([]);
  });
  test('should never put an opacity modifier on an arbitrary colour', () => {
    expect(collect(findArbitraryColorModifiers)).toEqual([]);
  });
  test('should not use Tailwind palette colours outside the allowed files', () => {
    expect(collect(findRawPaletteClasses).filter((hit) => !(hit.split(':')[0] in RAW_PALETTE_ALLOWED))).toEqual([]);
  });
  test('should not hard-code colour literals in component strings', () => {
    expect(collect(findInlineColorLiterals)).toEqual([]);
  });
  test('should put a foreground token only on its own fill', () => {
    expect(collect(findForegroundWithoutFill)).toEqual([]);
  });
  test('should write text on a sage tint in the foreground colour', () => {
    expect(collect(findAccentTextOnAccentTint)).toEqual([]);
  });
  test('should keep italics for Bodoni only', () => {
    expect(collect(findBodyItalic)).toEqual([]);
  });
  test('should size top-level screens with the dynamic viewport', () => {
    expect(collect((file, text) => findClass(file, text, 'min-h-screen'))).toEqual([]);
  });

  const css = readFileSync(path.join(ROOT, 'src/app/globals.css'), 'utf8');
  describe.each([':root', '.dark'] as const)('tokens in %s', (block) => {
    const tokens = { ...readTokenBlock(css, ':root'), ...(block === '.dark' ? readTokenBlock(css, '.dark') : {}) };
    const color = (name: string) => oklchToLinearSrgb(parseOklchComponents(tokens[name]));
    test.each([
      ['destructive-foreground', 'destructive'],
      ['destructive', 'background'],
      ['destructive', 'card'],
      ['warning', 'background'],
      ['warning', 'card'],
      ['primary-foreground', 'primary'],
      ['accent-foreground', 'accent'],
      ['accent', 'card'],
    ])('should give %s on %s at least 4.5:1', (fg, bg) => {
      expect(contrastRatio(color(fg), color(bg))).toBeGreaterThanOrEqual(4.5);
    });
    test.each([
      ['warning', 'card'],
      ['warning', 'muted'],
    ])('should keep %s text readable on its own 10%% tint over %s', (fg, base) => {
      expect(contrastRatio(color(fg), over(color(fg), 0.1, color(base)))).toBeGreaterThanOrEqual(4.5);
    });
  });

  test('should blend a tint in gamma-encoded sRGB, as browsers paint it', () => {
    expect(over([1, 1, 1], 0.5, [0, 0, 0])[0]).toBeCloseTo(0.214, 3);
  });

  test('should emit the opacity steps, the warning token and the sheet animations', async () => {
    const probe = ['bg-accent/12', 'bg-background/78', 'text-warning', 'bg-warning/10',
      'data-[state=open]:animate-in', 'data-[state=open]:slide-in-from-bottom',
      'data-[state=open]:motion-reduce:animate-none'];
    const { css: built } = await postcss([
      tailwindcss({ ...tailwindConfig, content: [{ raw: probe.join(' '), extension: 'html' }] }),
    ]).process('@tailwind utilities;', { from: undefined });
    expect(built).toContain('@keyframes enter');
    for (const cls of probe) expect(built).toContain(`.${cls.replace(/[^a-zA-Z0-9_-]/g, (c) => `\\${c}`)}`);
    expect(built).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*motion-reduce\\:animate-none/);
  }, 30000);
});
```

| Test | Mutation that turns it red |
|---|---|
| opacity steps | drop `12` from `extend.opacity` (StatusBanner `bg-primary/12`) |
| arbitrary modifier | put back `bg-[oklch(82%_0.07_78)]/30` |
| palette colours | put back `bg-blue-100` in SeasonSelector |
| colour literals | put back `style={{ color: 'oklch(45% 0.14 75)' }}` in ExpiryBadge |
| foreground on its fill | put back `text-accent-foreground` on the «Con quello che hai» heading |
| italics | put back `italic` on the PantryItemRow notes |
| dynamic viewport | put back `min-h-screen` on the login page |
| tokens `.dark` destructive | dark `--destructive-foreground` back to `97% 0.01 75` (3.26) |
| tokens `:root` destructive | light `--destructive` back to 58% (4.39) |
| tokens warning | delete `--warning` from `.dark` (falls back to the light 46%: 2.45 on the dark card) |
| tint, warning over muted | light `--warning` back to 48% (4.46) |
| tokens, accent | dark `--accent` back to 58% (4.31 on card) |
| sage text on sage tint | put back `text-accent` on the «In dispensa» badge of `ShoppingItemRow` |
| gamma blend | `over()` back to linear-light blending: 50% white over black reads 0.5, not 0.214 |
| emission | remove `require('tailwindcss-animate')` (no `@keyframes enter`), or the opacity key, or the `warning` colour |

### 6.2 Jest, pure — `src/lib/utils/roving-focus.test.ts` (new)
The cases run in the planning session (wrap both ways, Home/End, other keys → `null`, empty group → `null`,
`-1` → first; `rovingTabStop(-1) === 0`). Red if: the modulo is dropped (`2 → 3` instead of `0`), or
`rovingTabStop` returns `checkedIndex`.

### 6.3 Jest, components (jsdom, `fireEvent`; no user-event in the repo)

| File | Tests | Mutation → red |
|---|---|---|
| `ui/theme-picker.test.tsx` (new; `next-themes` mocked, theme `light`) | «should leave one option in the Tab order»; «should move focus and theme with the arrows» (ArrowRight on «Chiaro» → `setTheme('dark')`, focus on «Scuro»); «should wrap at the ends»; «should give each option a 44px target below lg» (`h-11 w-11` and `lg:h-9`) | `onKeyDown` removed; `tabIndex` removed; `h-9 w-9` back as the base size |
| `ui/overlay-primitives.test.tsx` (new; open Dialog «Elimina fenicottero», open bottom Sheet) | «should name the close button Chiudi» (`h-11 w-11`); «should switch the animation off under reduced motion» (class on `role=dialog`) | «Close» back; `reducedMotionStill` dropped |
| `ui/status-banner.test.tsx` (new) | `test.each` four tones: no `shell-panel`, tone border class | `shell-panel` back on the root |
| `shopping-list/ShoppingItemRow.test.tsx` (new) | «should check the item when its name is tapped» («pellicano» → `onToggle` once); «should give checkbox, move and remove a 44px target» | name `onClick` removed; `w-5 h-5` back on the button |
| `DepartmentSection.test.tsx` (+2) | «should hide a collapsed department from the keyboard» (header click → row checkbox under an `invisible` ancestor); «should write a completed department in the body colour» (`makeRow({ checked: true })` → the header button and its «1/1» counter carry `text-foreground`, neither carries `text-accent`) | helper removed there; the counter's `allChecked ? 'text-accent'` back |
| `shopping-list/ShoppingSection.test.tsx` (new) | «should write a completed section in the body colour» (title «Torta fenicottero», one item «ornitorinco» whose id is in `checkedIds` → the header button and its «1/1» counter carry `text-foreground`, neither carries `text-accent`) | `text-accent` back on the header string or on the counter's `allChecked` branch |
| `shopping-list/AdHocRecipeGroup.test.tsx` (12's, +1) | «should write a completed group in the body colour» (every item of «Sformato fenicottero» `checked: true` → the header and its counter carry `text-foreground`, neither carries `text-accent`) | `text-accent` back on the header string or on the counter's `allChecked` branch |
| `pantry/CookableSuggestions.test.tsx` (10's, +1) | «should title the card in the body colour» (the «Con quello che hai» heading has `text-foreground`, not `text-accent`, and not `text-accent-foreground`) | `text-accent` or `text-accent-foreground` back on the heading |
| `recipe/extracted-recipe-preview.test.tsx` (01's, +1) | «should write the AI suggestions heading in the body colour» (an entry whose recipe has `aiSuggestion` → the parent of «Suggerimenti AI» has `text-foreground`, not `text-accent`) | `text-accent` back on the heading line |
| `meal-planner/NewRecipeReviewCard.test.tsx` (17's, +1) | «should write Salvata in the body colour» (`isSaved` → the parent of «Salvata» has `text-foreground`, not `text-accent`) | `text-accent` back on the «Salvata» wrapper |
| `pantry/PantryItemRow.test.tsx` (new) | «should open the entry from a real button» («Apri Burro» is a `BUTTON`, → `onClick`); «should open the editor without opening the entry»; «should show the partial stock with the warning token» (qty 3, min 4) | row back to `<div onClick>`; `style` back |
| `StockBar.test.tsx` (10's, updated) | parziale → class `bg-warning`, no inline `background` | literal back |
| `dispensa/page.test.tsx` (10's, +1) | «should collapse a category for keyboard and screen reader» (`aria-expanded` true → false; `aria-controls` target holds `invisible`) | `aria-expanded` or helper removed |
| `recipe/season-selector.test.tsx` (new) | «Estate» `aria-pressed="true"`, others `"false"`; AI badge shown | `aria-pressed` removed |
| `recipe-form.test.tsx` (15's, +1) | «should name the symbol buttons by their action»: «Rimuovi ingrediente Farina», two «Elimina step 1», «Elimina sezione e tutti i suoi ingredienti» | any `aria-label` removed (name falls back to «✕») |
| `recipe/recipe-extractor-upload.test.tsx` (new; 04's controlled props, file «pellicano.pdf») | «should name the PDF remove button» | label removed |
| `steps-list-collapsible.test.tsx` (+2) | «should give the timer button a 44px target inside the step» (`min-h-11`; click → `onStartTimer` once, `onToggleStep` never; `fireEvent.keyDown(avviaTimer, { key: 'Enter' })` → `onToggleStep` never); «should title a completed section in the body colour» (every step of the section in the checked set → its `<h3>` has `text-foreground`, not `text-accent`) | `min-h-11` dropped; the wrapper's `onKeyDown` `stopPropagation` dropped; `text-accent` back on the completed `<h3>` |
| `recipe/ingredient-list-collapsible.test.tsx` (16's, +1) | «should title a completed section in the body colour» (`interactive`, every ingredient of section «Per il ripieno» in `checkedIngredients` → its `<h3>` has `text-foreground`, not `text-accent`) | `text-accent` back on the completed `<h3>` |
| `ui/theme-color-sync.test.tsx` (new; `next-themes` and `next/navigation` mocked; two `<meta name="theme-color">` appended to `document.head` with 05's `media` values) | «should paint every theme-color meta with the resolved theme» (`resolvedTheme: 'dark'` → both `content` === `THEME_COLOR_DARK`); «should leave the metas alone before the theme is resolved» (`undefined` → contents unchanged) | the effect removed; the `resolvedTheme` guard removed (undefined paints `THEME_COLOR_LIGHT`) |
| `ui/button.test.tsx` (new) | «should give an icon button a 44px target» (`size="icon"` → `h-11 w-11`) | `icon` back to `h-10 w-10` |
| `src/app/layout.test.tsx` (new; `next/font/google` and `@/components/providers` mocked) | «should load the Bodoni italic»: called with `style: ['normal','italic']`, no `weight` | `style` removed |

### 6.4 E2E (`e2e/support/backend.ts`, one throwaway user per file, Firestore assertions)

- `e2e/pantry-cooking.spec.ts` (+1) «should open a pantry entry from the keyboard and mark it consumed»:
  `seedPantryItem(user, { name: 'pellicano', qty: 3, unit: 'pz', categoryId: 'altro' })`; focus «Apri
  pellicano», Enter; focus «Consumato», Enter; `expect.poll` `pantry_items/<id>.qty` → `2`. Red if: the row
  is a `div` again.
- `e2e/plan-shopping.spec.ts` (+1, right after «should persist a check mark…») «should check an item by
  tapping its name»: n = `shoppingCheckedIds.length`; click the text «ornitorinco»; `expect.poll` length →
  `n + 1`. Red if: the name block's `onClick` goes. Suite +2; WORKFLOW § 3 `Browser tests:` re-measured.

---

## 7. Guided verification

Prerequisites: collaudo count zero; **before editing `layout.tsx`** the agent takes headless BEFORE
screenshots of the `/ricette` heading (1600×1000). Then `npm run emulators` and
`NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true npm run dev`. Seed `e2e/scratch/colori-seed.ts` via
`e2e/support/backend.ts`: user «pittrice-fenicottero» (throwaway local password); pantry, category
`altro`: «uova pellicano» 3 pz expiring in 2 days, «sale ornitorinco» qty 1 min 4, «farina fenicottero»
qty 3 min 4 with notes «sacchetto aperto»; recipe «Torta fenicottero» (ingredients «uova pellicano»,
«ornitorinco», «farina di grano tenero tipo 00 setacciata fenicottero») with a 1-minute step; two plans for
this week (08's duplicate-plan banner), one with «Torta fenicottero» on today's dinner.

- **A — Invarianza.** Expected: `npx tsc --noEmit` 0 errors; `npm run test` green; `npx next build
  --webpack` green, its CSS holds a Bodoni face with `font-style:italic`, `@keyframes enter` and
  `motion-reduce\:animate-none`; `npm run test:e2e` last, green (+2).
- **C — Comportamento nuovo** (agent, scratch Playwright). Expected: C1 `/dispensa` 390 px dark: the
  «presto» badge colour vs its card ≥ 4.5:1 from `getComputedStyle`; C2 Tab to «Apri uova pellicano»,
  Enter, «Consumato» + Enter → Firestore `qty` 2; C3 recipe-delete ConfirmDialog: `animationName` `'enter'`,
  `'none'` with `reducedMotion: 'reduce'`, and Esc hides it within 50 ms; C4 «Altro» collapsed: Tab from its
  header lands on the next header; C5 `/assistente-ai` at 390 px, `colorScheme: 'dark'`, with
  `page.route('**/api/chat-recipe', …)` holding the response 8 s then aborting it (no server, no AI call):
  the phase indicator's label colour vs its background ≥ 4.5:1 from `getComputedStyle`; C6 context
  `colorScheme: 'light'`, `localStorage.theme = 'dark'`, reload → both `meta[name="theme-color"]`
  `content` equal 05's `THEME_COLOR_DARK`; back to «Sistema» → `THEME_COLOR_LIGHT`; C7 `/lista-spesa` 390 px
  dark, view «Per reparto»: the script checks every row of the department holding «ornitorinco» through
  its checkboxes, then the header text and its counter vs the header's `bg-accent/8` composited over the
  page ≥ 4.5:1 from `getComputedStyle`, and the plan's `shoppingCheckedIds` grew by that many rows.
- **B — Cambio di contesto** (agent, scratch Playwright). The same screens in the contexts this change tells
  apart. Expected: B1 theme — C1, C5 and C7 repeated with `colorScheme: 'light'`: each ratio ≥ 4.5:1 there
  too; the planner's duplicate-plan banner (tone «warning») and 27's banner shown after `cutFirestore` have,
  in both themes, a computed `background-image` that is not `none` and a `border-color` different from the
  card's `--border` (the four tones together are held by `status-banner.test.tsx`). B2 input — the pantry
  entry opened with a pointer click gives the same sheet as the keyboard path of C2; on `/lista-spesa` the
  checkbox of «ornitorinco» takes Space from the keyboard (`shoppingCheckedIds` +1 on Firestore) and Tab
  never stops on the name block. B3 viewport — `boundingBox()` of a ThemePicker option on Impostazioni:
  44×44 at 390 px, 36×36 at 1600 px; the list's week arrows 44×44 at both widths.
- **D — Sotto la UI** (agent). Expected: D1 the CSS of `npx next build --webpack` holds `.bg-accent\/8`,
  `.bg-warning\/10`, `--warning` once in `:root` and once in `.dark`, and two Bodoni `@font-face` styles
  (`normal`, `italic`); D2 on `/dispensa`, `/lista-spesa` and the «Avvisi» sheet
  `page.locator('[style*="oklch("]').count()` is 0; D3 the accessibility tree of a collapsed department
  holds none of its checkboxes (`getByRole('checkbox')` inside the section → 0) and an open sheet holds one
  button named «Chiudi»; D4 after C2 the pantry document differs from its seed only in `qty` and
  `updatedAt`, and after C7 the plan differs only in its checked-item fields: restyling writes nothing.
- **E — Casi negativi** (agent). Expected: E1 tapping the name of a checked row unchecks it
  (`shoppingCheckedIds` back to n): the name is a toggle, not a one-way check; E2 opening «Sposta in
  reparto…» and closing it with «Chiudi», then «Rimuovi» on a custom item, never changes
  `shoppingCheckedIds`: the two 44 px targets do not leak a tap to the row; E3 in cooking mode, Enter and a
  click on «Avvia timer» leave the session's `checkedSteps` unchanged on Firestore while the timer chip
  appears; E4 with `reducedMotion: 'reduce'` the «Aggiungi» sheet is in its final place on the first frame
  (`animationName` `'none'`) and gone on the frame after Esc; E5 pair — the rules are untouched:
  `readStatusAs(second fixture user, 'pantry_items/<id of uova pellicano>')` is 403, the owner's 200.
- **F — Giro guidato** (owner, at their go; windows by `scripts/collaudo-finestre.mjs`, closed by the
  agent after each answer; one item per message):
  1. `--url=/dispensa --width=390 --scheme=dark`: expected the ochre «presto», «Scorta parziale» and the
     «Avvisi» sheet readable on the dark card; the «Con quello che hai» card with its heading in the body
     colour on the sage wash, a sage chef icon and a readable «Hai tutto»/«Quasi completa» chip. Bug: ochre
     lost in the brown, text on the sage wash hard to read.
  2. `--url=/dispensa` (1600 px), then 390: expected «Aggiungi» to slide/fade in briefly, the desktop modal
     settling in the centre. Bug: a diagonal jump, a slow sheet, the X over the title.
  3. Comparison 1 of 1, BEFORE/AFTER crop: expected the `/ricette` title in true Bodoni italic. Bug: no change.
  4. `--url=/lista-spesa --width=390`, view «Per reparto»: a judgement by eye only (checking an item by
     its name is already proven by the E2E on Firestore, not repeated here). Expected «Sposta», «Rimuovi»
     and the sheets' «Chiudi» easy to hit, no near miss; the long «farina di grano tenero…» name wraps
     cleanly beside the two icons; the week arrows comfortable. Then the same page with `--scheme=dark`:
     the department C7 completed shows its header and counter in the body colour on the sage wash.
     Bug: a mis-tap on the wrong control, a name squeezed into a narrow column, a completed header that
     reads sage on sage.
  5. `--url=/pianificatore --scheme=dark`, then light: expected the duplicate-plan banner with its ochre
     wash and border. Bug: identical to an info banner.
  Not toured (said to the owner): the AI preview notes (they appear only after a real AI call, and this
  spec spends none: palette guard), the family hint, the reduced-motion look (C3), the status-bar colour
  (C6: desktop windows show no status bar).
- **G — Ripristino.** Windows closed with `--chiudi`; the fixture users and their documents deleted; the
  scratch files deleted; emulators and dev server stopped; collaudo count zero; the outcome recorded (§ 9).

---

## 8. Rollout

- No rules, indexes, environment variables. One commit: the dependency lands with the config that
  requires it (a missing plugin breaks every build). Vercel installs devDependencies; nothing to set.
- Closing measure: after deploy the agent fetches the production CSS (`curl`, URL given by the owner):
  `@keyframes enter` and a Bodoni italic face present.

---

## 9. Documentation

Deltas are net per document, measured with node on the exact strings in the planning session; the
session measures each file before and after.

| Document | Change | Net Δ chars |
|---|---|---|
| `CLAUDE.md` — outside the two capped blocks | (1) Theming bullet `:172` (no earlier spec of the series rewrites it; 32 rewrites `:174`, 05 adds its own bullet to the block), inserted after «for an opacity modifier (`bg-primary/10`…)»: « — and only for a step of the opacity scale: off-scale steps (`/8`, `/12`…) are declared in `theme.extend.opacity`» (+114). (2) New bullet after `:173` (new bullet: no existing bullet covers warnings, text on tints or overlay motion): «- Warnings use `text-warning` (ochre token); text on a sage tint is `text-foreground`; `text-*-foreground` only on its own fill. Sheets and dialogs animate through `tailwindcss-animate`, still under reduced motion (`reducedMotionStill`). Guard: `lib/utils/design-audit.test.ts` — see AGENTS.md» (+294). (3) Tech Stack, Frontend row `:49` (no earlier spec rewrites it; 13 edits the Backend row `:52`): «, tailwindcss-animate» appended after «Tailwind CSS 3.4» (+21). | **+429** (≤ 450) |
| `CLAUDE.md` — «Recent Changes» | This spec's dated entry REPLACES the block's single entry (the previous spec's, which goes to `git log`); nothing is summed. Entry: «### <session date> — Colours, touch targets, accessibility» · «**Dark theme**: ochre `--warning` token for every warning; lighter dark sage; dark text on red; text on a sage tint in the foreground colour; the status bar follows the chosen theme (`ThemeColorSync`)» · «**Touch and keyboard**: 44 px icon buttons, close X, shopping row controls and «Avvia timer»; pantry rows open from the keyboard; theme picker with arrow keys; collapsed sections leave the Tab order» · «**Type and motion**: real Bodoni italic; sheets and dialogs animate (`tailwindcss-animate`), still under reduced motion» · «**Guard**: `lib/utils/design-audit.test.ts` (opacity steps, palette, literals, contrast in both themes)» (690 characters). | new entry (690) − replaced entry |
| `CLAUDE.md` — «Guided tests closed» | New first line «- **<session date> — Colours, touch, a11y**: C1-C7 green on the emulators; tour F1-F5 <outcome>; reduced motion and the status bar by script only»; the oldest of the eight lines the block holds at that moment is removed (its full record is already in `doc/guide/guided-testing.md`), so the block keeps 8. | ≈ 0 |
| `AGENTS.md` | (1) Quick Reference row `:63` «Theme color without `<alpha-value>`…» (no earlier spec rewrites it), fix cell, sentence appended before «Watch text alpha»: «Tailwind also emits a modifier only for a step of the opacity scale (`bg-accent/12` was absent): the editorial steps 8, 12, 14, 18, 78 live in `theme.extend.opacity`; `/NN` on an arbitrary colour (`bg-[oklch(…)]/30`) never emits. `lib/utils/design-audit.test.ts` fails on both» (+277). (2) Row `:72` «Raw Tailwind colors outside the design system» (no earlier spec rewrites it), fix cell rewritten: «For completion states: `bg-accent/10`, `border-accent/40`, text on that tint `text-foreground` (sage text on its own tint is under 4.5:1 in dark), `text-accent` on card or background; for warnings: `text-warning`; `text-*-foreground` only on its own fill; never `purple-*`. Guard: `lib/utils/design-audit.test.ts` (contrast with gamma-blended tints)» (+229). (3) Row `:79` «Collapsible `max-h` animation» (no earlier spec rewrites it), fix cell: «add `motion-reduce:transition-none`» → «add `motion-reduce:transition-none`; the inner wrapper takes `collapsedContentClass(isOpen)` (`components/ui/motion-classes.ts`): a 0fr row only clips, its buttons stay in the Tab order» (+150). (4) Row `:87` «Dark mode — `.dark` block» (no earlier spec rewrites it): «`status-banner` warning, » removed from the list of surfaces (−25). (5) Row `:89` «Content inside `shell-panel` under the overlay» (no earlier spec rewrites it): «(same pattern as `recipe-card`, `EditorialEmptyState`, `StatusBanner`)» → «(same pattern as `recipe-card`, `EditorialEmptyState`). Never pair `shell-panel` with `bg-*`/`border-*`/`shadow-*`: its shorthands are emitted after the utilities and wipe them» (+106). (6) New row after `:118` (new row: no existing row covers it; `:118` is the overlay hidden at a breakpoint): «\| Sheet/Dialog that pops in one frame \| `animate-in`, `fade-*`, `slide-*` come from the `tailwindcss-animate` plugin: without it they emit nothing. Under reduced motion a bare `motion-reduce:animate-none` loses to `data-[state=open]:animate-in` on specificity \| Keep the plugin in `tailwind.config.js`; add `reducedMotionStill` (`components/ui/motion-classes.ts`) to overlay and content; a bottom sheet that becomes a centred modal on `lg` uses `sheetCenteredOnDesktop` (`components/ui/sheet.tsx`) \|» (+500). (7) § 6 «Dark mode» paragraph `:310`, starting from the text spec 05 leaves (05 rewrites its `ThemePicker` sentence to «… is mounted only on `/impostazioni` (owner decision: no second home)»; that sentence stays as 05 writes it), sentence appended: «`ThemePicker` is a radio group with a roving tabindex (`lib/utils/roving-focus.ts`); `ThemeColorSync` (in `Providers`) repaints every `theme-color` meta with the resolved theme.» (+178). | **+1,415** (+1,440 / −25) |
| `DESIGN.md` | §2 Colors, in place (no earlier spec of the series edits §2-§3): `rust-alert` 58% → 54% and its dark text; Tertiary gains `ochre-warning` (46% light, 80% dark: warnings only, text on `/10` tints or lighter); dark sage 64%; Named Rules, one sentence: text on a sage tint is the body colour. §3 Typography: Bodoni italic is the real italic face. §5 Buttons (no earlier spec edits it; 34 edits it after): icon buttons 44 px. §5 Components, one line «Sheets and dialogs»: 300 ms in / 200 ms out, still under reduced motion. | +900 |
| `.impeccable/design.json` | `rust-alert.canonical` and its ramp step 58% → 54% (same length). | 0 |
| `doc/guide/dipendenze.md` | `tailwindcss-animate` 1.0.7 added (dev, build-time), audit delta. | +200 |
| `doc/guide/guided-testing.md` | Tooling bullet `:31-32` (no earlier spec rewrites it; 34 edits it after): «(usage in its header)» → «(usage in its header; `--scheme=dark` and `--motion=reduce` for theme and motion)» (+60). Full record of this guided test (phases A, C1-C7, F1-F5, outcomes) (+1,000). | +1,060 |
| `WORKFLOW.md` § 3 | Tour command `:306-307` (no earlier spec rewrites it): «[--width=390] [--minutes=N]» → «[--width=390] [--scheme=dark] [--motion=reduce] [--minutes=N]» (+36). `Browser tests:` line, starting from the text spec 32 leaves: test count (+2) and whole-run wall time re-measured in place (±10). | +40 (≤ 12,000) |
| `README.md` | Styling Guidelines token list (`:1043-1046`, no earlier spec edits it): new line «  - `text-warning`, `bg-warning/10` (warnings)». | +45 |
| `Draft Release Temp.md` | 🔧 Improvements, new entries (no existing entry covers them): animated sheets and dialogs (still under reduced motion), real Bodoni italic titles, dark-theme contrast (ochre warnings, readable sage and red), larger touch targets, pantry rows and theme picker from the keyboard. 🐛 Bug Fixes, new entries: banners of the four tones finally differ, buttons inside a collapsed section no longer take the keyboard focus. | +520 |
| Comments | `ShoppingItemRow` docblock now true; `PantryItemRow` docblock rewritten (stretched button); `motion-classes.ts`, `sheetCenteredOnDesktop`, StatusBanner root comment, the success-icon comment. | — |

---

## 10. Out of scope

| Item | Heir |
|---|---|
| G1-ui-a11y-design-17 — blue department hues (pesce, bevande, surgelati) in `PANTRY_CATEGORIES` (D37) | Next planning session, **redesign** area |
| G1-ui-a11y-design-11, G1-tests-tooling-11 — the dead Radix toast stack: `src/components/ui/toast.tsx`, `src/components/ui/toaster.tsx` (mounted as `RadixToaster`, `providers.tsx:39`), `src/lib/hooks/use-toast.ts`, `src/lib/hooks/useToast.ts`. Nothing calls their `toast()` (grep: `use-toast` is imported only by `toaster.tsx`, `useToast.ts` by nothing), so no Radix toast ever opens; their animation classes become live with the plugin and stay unseen; their raw reds are allow-listed in the guard. This spec edits `providers.tsx` only to add `<ThemeColorSync />` and leaves the `RadixToaster` mount and the four files as they are | **Dead-code elision after 34** (series index § 10), which deletes the four files, the `RadixToaster` mount and the `toast.tsx` entry of `RAW_PALETTE_ALLOWED` |
| Hover `bg-destructive/90` / `bg-primary/90` on a cream card under 4.5:1 for the hover instant; outline/ghost hover tint | 34 docs-tests-alignment (G1-ui-a11y-design-19 owns the button hover) |
| «Ferma timer» and «Fatto» 44 px | Already in 24 (CookingTimersOverlay) |
| Error lines of the recipe detail/edit pages | 27 offline-certified-reads (they become the shared `recipeView` state) |
| Handed by 17: `text-primary-600` in `src/components/recipe/ingredient-list.tsx:12`. The class is a step of the `primary` ramp (it emits, on-palette); the file is imported by nothing | Dead-code elision after 34 (series index § 10), which deletes the file |
| Handed by 17: touch size of the filter chips of the recipe list (`ricette/page.tsx:292, :306`, `px-3 py-1.5`, ≈ 32 px) and of the season buttons (`season-selector.tsx:71-83`). 44 px chips change the density and the wrapping of the filter panel: a layout choice, not a token or a target fix | Next planning session, **redesign** area |

---

## 11. Contracts and files

Contracts created (none of the series index § 6 is removed or renamed):
- token `--warning` / Tailwind colour `warning` — `src/app/globals.css`, `tailwind.config.js`
- `reducedMotionStill: string`, `collapsedContentClass(isOpen: boolean): string` — `src/components/ui/motion-classes.ts`
- `overlayCloseButtonClass: string` — `src/components/ui/dialog.tsx`
- `sheetCenteredOnDesktop: string` — `src/components/ui/sheet.tsx`
- `nextRovingIndex(current: number, key: string, count: number): number | null`, `rovingTabStop(checkedIndex: number): number` — `src/lib/utils/roving-focus.ts`
- `ThemeColorSync(): null` — `src/components/ui/theme-color-sync.tsx`
- Button `size: 'icon'` = `h-11 w-11` — `src/components/ui/button.tsx`
- `findOffScaleOpacity`, `findArbitraryColorModifiers`, `findRawPaletteClasses`, `findInlineColorLiterals`, `findForegroundWithoutFill`, `findAccentTextOnAccentTint(file: string, text: string): ClassFinding[]`, `findClass`, `findBodyItalic`, `parseOklchComponents`, `oklchToLinearSrgb`, `over`, `contrastRatio`, `readTokenBlock`, `ClassFinding` — `src/lib/utils/design-audit.ts` (test support)

Changed explicitly (shared contract, additive): `openTourWindows(options)` (24, 27) gains `colorScheme?: 'light'
| 'dark'` and `reducedMotion?: 'reduce' | 'no-preference'` — `scripts/collaudo-finestre.mjs`; CLI flags
`--scheme=dark|light`, `--motion=reduce`. Every earlier option keeps its name and meaning.

Contracts used: `StatusBanner` props (27's `QueryStateBanner`); 24's `StepTimerControl` and its
click/keydown wrapper; 05's Impostazioni page and `THEME_COLOR_LIGHT`/`THEME_COLOR_DARK`
(`src/lib/utils/app-identity.ts`, read, not changed); 02's `AiPhaseIndicator` (C5 only); 10's
`CookableSuggestions`; 10's `StockBar`, `PantryNotificationsSheet`, `PantryDesktopSidebar` and tests; 15's
`recipe-form.test.tsx`; 04's `RecipeExtractorUpload` props and `ExtractedRecipePreview` (`entry` prop);
01's `extracted-recipe-preview.test.tsx`; 12's `AdHocRecipeGroup.test.tsx`; 16's
`ingredient-list-collapsible.test.tsx`; 17's `NewRecipeReviewCard` and `NewRecipeReviewCard.test.tsx`; `e2e/support/backend.ts` (`createTestUser`,
`seedPantryItem`, `signIn`, `db`, `readStatusAs`); 27's `cutFirestore` (guided B1 only).

Files touched: `package.json`, `package-lock.json`, `tailwind.config.js`, `src/app/globals.css`,
`src/app/layout.tsx`, `src/app/page.tsx`, `src/app/(auth)/login/page.tsx`, `src/app/(auth)/register/page.tsx`,
`src/app/(dashboard)/dispensa/page.tsx`, `src/app/(dashboard)/ricette/page.tsx`,
`src/app/(dashboard)/cotture-in-corso/page.tsx`, `src/components/providers.tsx`,
`src/components/ui/{motion-classes.ts (new), theme-color-sync.tsx (new), button.tsx, dialog.tsx, sheet.tsx, theme-picker.tsx, status-banner.tsx, editorial-loader.tsx}`,
`src/components/pantry/{ExpiryBadge, PantryItemRow, PantryNotificationsSheet, PantryDesktopSidebar, StockBar, PantryAddSheet, PantryItemQuickSheet, CookableSuggestions}.tsx`,
`src/components/shopping-list/{ShoppingItemRow, AddCustomItemSheet, AddCheckedToPantrySheet, ShoppingSection, DepartmentSection, PantryOwnedSection, AdHocRecipeGroup, MoveToDepartmentSheet}.tsx`,
`src/components/meal-planner/{MealSlotEditorSheet, NewRecipeReviewCard}.tsx`,
`src/components/recipe/{season-selector, extracted-recipe-preview, recipe-extractor-upload, recipe-form, steps-list-collapsible, ingredient-list-collapsible}.tsx`,
`src/components/family/family-context-toggle.tsx`, `src/lib/utils/{roving-focus.ts, design-audit.ts}` (new),
`scripts/collaudo-finestre.mjs`.
Tests: new `src/lib/utils/{design-audit, roving-focus}.test.ts`, `src/components/ui/{theme-picker, overlay-primitives,
status-banner, theme-color-sync, button}.test.tsx`, `src/components/shopping-list/{ShoppingItemRow, ShoppingSection}.test.tsx`,
`src/components/pantry/PantryItemRow.test.tsx`, `src/components/recipe/{season-selector, recipe-extractor-upload}.test.tsx`,
`src/app/layout.test.tsx`; extended `src/components/shopping-list/DepartmentSection.test.tsx`,
`src/components/recipe/steps-list-collapsible.test.tsx`, 10's `src/components/pantry/{StockBar, CookableSuggestions}.test.tsx` and
`src/app/(dashboard)/dispensa/page.test.tsx`, 15's `src/components/recipe/recipe-form.test.tsx`, 12's
`src/components/shopping-list/AdHocRecipeGroup.test.tsx`, 16's `src/components/recipe/ingredient-list-collapsible.test.tsx`,
01's `src/components/recipe/extracted-recipe-preview.test.tsx`, 17's `src/components/meal-planner/NewRecipeReviewCard.test.tsx`,
`e2e/pantry-cooking.spec.ts`, `e2e/plan-shopping.spec.ts`.
Docs: `CLAUDE.md`, `AGENTS.md`, `DESIGN.md`, `.impeccable/design.json`, `doc/guide/dipendenze.md`,
`doc/guide/guided-testing.md`, `WORKFLOW.md`, `README.md`, `Draft Release Temp.md`.

---

## 12. Size and model

**M — Sonnet 5.5 · medium.** One area (design system and UI primitives), no migration, no shared
contract of the series index § 6 renamed or removed and none reused by later specs of the series (it reads
05's two colour constants, builds on 24's wrapper and adds two optional fields to the tour helper), no security or performance stake; every criterion has a test
that goes red, and every class string, token value and contrast figure is fixed
here and measured. The work is wide (≈45 small edits) but mechanical.

## 13. Prompt

Recommended: **Sonnet 5.5 · medium** · size **M**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/33-colors-touch-a11y.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/33-colors-touch-a11y.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 33 nella tabella dell'indice passano a «implemented <data>»
```
