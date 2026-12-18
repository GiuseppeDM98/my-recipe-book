# Il Mio Ricettario - AI Developer Reference

> **Status**: Phase 1 MVP - Production Ready | **Updated**: 2026-12-10

> Read [WORKFLOW.md](WORKFLOW.md) before starting: session rules (branch,
> commit, language) and the verification every change goes through.

> **Language**: documentation (this file, AGENTS.md, WORKFLOW.md, `doc/guide/`)
> stays in English, like code, identifiers and comments. Italian is for the
> conversation with the user and for the app's UI text.

## Quick Reference

| Resource | Purpose |
|----------|---------|
| [AGENTS.md](AGENTS.md) | Debug-heavy gotchas and implementation patterns |
| [doc/guide/pantry-matching.md](doc/guide/pantry-matching.md) | Domain guide: ingredient ↔ pantry engine, shopping list / pantry / cooking integration |
| [doc/guide/dipendenze.md](doc/guide/dipendenze.md) | Audit record: open advisories with the owner's decision, how an upgrade is done |
| [doc/guide/guided-testing.md](doc/guide/guided-testing.md) | Browser suite, verification tooling and traps, full record of every closed verification («guided test» is its older name) |
| [doc/evoluzioni/00-INDICE.md](doc/evoluzioni/00-INDICE.md) | Live spec series from the 2026-12-10 audit: decisions, shared contracts, order and state; one spec per session, `/implementa <spec>` |
| [DESIGN.md](DESIGN.md) | Visual design system spec (tokens, components, do's/don'ts); sidecar `.impeccable/design.json` |
| [README.md](README.md) | User-facing setup and product overview |
| [Draft Release Temp.md](Draft Release Temp.md) | User-facing release notes draft |

---

## Project Overview

Digital recipe book for home cooks with:
- recipe CRUD with multi-category tagging (a recipe can belong to several categories at once)
- AI-assisted PDF extraction, free-text formatting, and chat recipe generation (chat supports opt-in web search and photo attachments)
- multi-part recipes split into named sections ("Per il ragù", "La pasta"), with an AI action that proposes sections for a flat recipe already saved
- cooking mode with active session tracking and per-step countdown timers
- weekly meal planning (colazione/spuntino/pranzo/merenda/cena, always in canonical day order) with local "shuffle" generation (no AI) and manual editing; **family plan**: every meal knows how many people it is cooked for and can carry per-member variants ("pasta for everyone, minestrone for Sofia")
- weekly shopping list aggregated from the meal plan (quantities scaled to the people planned on each meal, compatible-unit + singular/plural merging), plus ad-hoc "Voglio preparare questo" additions from any recipe, independent of the weekly plan; a "Per reparto / Per ricetta" toggle groups the list by supermarket department (13-department taxonomy shared with the pantry, precedence chain pantry → user override → curated dictionary → "Altro", user-correctable via "Sposta in reparto…")
- family-aware AI quantity guidance via saved household profile (free-text/chat only)
- estimated nutrition per serving (kcal, serving weight, macronutrients), AI-estimated or entered by hand, with kcal/100g derived on screen and daily **per-person** kcal + macro totals in the planner
- historical cooking statistics
- pantry/dispensa tracking with expiry management and stock levels, wired to the shopping list (water/ice never listed, "Hai già in casa" for what the stock covers, batch "Aggiungi alla dispensa" of checked items) and to cooking (stock deduction proposed at "Termina cottura")
- light / dark / system theme (token-driven, system-aware)

Privacy-first architecture: every user-owned document is isolated through Firebase ownership rules.

---

## Tech Stack

| Layer | Technology |
|-------|------------|
| Frontend | Next.js 16.4.6, React 18.2, TypeScript 5.3, Tailwind CSS 3.4 |
| Typography | Bodoni Moda + Jost via `next/font/google` |
| Theming | `next-themes` (light / dark / system, `darkMode: 'class'`) |
| Backend | Firebase Auth, Firestore, Firebase Storage; Node >= 22 (firebase-admin 14) |
| AI | Claude Sonnet 5.5 (`AI_MODEL` constant) |
| State | `@tanstack/react-query` |

---

## Project Structure

```text
src/
├── app/
│   ├── (auth)/
│   ├── (dashboard)/
│   └── api/
├── components/
│   ├── layout/
│   ├── meal-planner/
│   ├── pantry/
│   ├── recipe/
│   ├── shopping-list/
│   └── ui/
├── lib/
│   ├── firebase/
│   ├── hooks/
│   └── utils/
└── types/
```

---

## Critical Patterns

### Navigation
- Desktop: `>= 1440px`
- Mobile portrait: bottom navigation
- Mobile landscape: hamburger + drawer sidebar
- Always use `max-lg:portrait:` instead of bare `portrait:`
- Dashboard pages must not add their own outer padding; `layout.tsx` owns page padding

### Firebase
- Never persist `undefined`
- Use `null` where the model expects empties, or omit the key entirely
- All user-owned queries must filter by `userId`
- `users/{uid}` is owner-only for reads too (since 2026-10-04): nothing may read another user's profile document
- `where + orderBy` requires composite indexes in `firebase/firestore.indexes.json`

### React Query
- Global `staleTime: 2min`, `retry: false`
- `familyProfile` uses `5min`
- Every auth-bound query must use `enabled: !!user`
- No `onSnapshot` listeners; avoid realtime Firestore cost

### Cooking data
- `cooking_sessions` is active ephemeral state
- `cooking_history` is append-only analytics/history
- Statistics read only from `cooking_history`

### Recipe categories
- Recipes support multiple categories via `categoryIds?: string[]`; the legacy single `categoryId` is `@deprecated` (read-only fallback)
- Always read a recipe's categories through `getRecipeCategoryIds()` (`lib/utils/recipe-categories.ts`), never `recipe.categoryId` directly
- Subcategories have been removed entirely (type, Firebase helpers, UI, Firestore rule and index). Existing `subcategories` documents are inert leftovers

### Nutrition (calories, serving weight, macros)
- `caloriesPerServing?: number`, `servingWeightGrams?: number`, `macrosPerServing?: MacrosPerServing` (`{ proteinGrams, carbsGrams, fatGrams }`) are all **per serving**, never a recipe total: `servings` is editable and cooking mode scales it at runtime. Same shape on `Recipe` and on **both** `ParsedRecipe`s (`types/index.ts`, `recipe-parser.ts`)
- Always an estimate (AI or manual), never a measured value. A `null`/incomplete estimate must not be persisted — `MacrosPerServing` is all-or-nothing (a partial trio can't be expressed), the form blocks submit with a toast if only 1-2 of the 3 macro fields are filled
- kcal/100g is **never persisted**: derived at render time (`caloriesPerServing / servingWeightGrams * 100`), only when both are present and weight `> 0`
- `0` is a legitimate value for weight-independent macros (e.g. `fatGrams: 0`) — every display/aggregation gate on the new fields uses `!= null`, never truthiness. `caloriesPerServing`'s existing truthy gates stay valid only because 0 kcal is unreachable by construction (server min 20, form `> 0`)
- `/api/estimate-calories` fills all three in **one** AI call: the model returns kcal, weight and macros as recipe **totals**; the server (`deriveNutritionPerServing()`, `lib/utils/nutrition-estimate.ts`) divides by servings (kcal rounded to the nearest ten) and clamps (kcal 20-3000/serving, weight 30-1500 g/serving, each macro 0-300 g/serving) plus an Atwater consistency check (`4·protein + 4·carbs + 9·fat` within ±30% of kcal) — a failed check drops macros only, kcal and weight survive independently
- `useEstimateNutrition()` (`lib/hooks/useEstimateNutrition.ts`) is **fill-the-gaps**: re-estimating a recipe only writes fields it doesn't already have, so a manual value is never overwritten
- Daily planner totals come from `computeWeekNutrition()`/`computeDayNutrition()` (`lib/utils/meal-plan-calories.ts`, module name unchanged): kcal and macros have **separate** completeness counters (a pre-macros recipe has kcal but no macros), partial totals render with `≥`
- Not shown in the shopping list — per-serving figures don't aggregate into anything a shopper acts on

### Family plan (people, variants, scaling)
- Slot identity stays `(dayIndex, mealType)`. `MealSlot.servingsPlanned?: number | null` = TOTAL people served (variants included); `MealSlot.variants?: MealSlotVariant[] | null` = `{ id, memberIds, existingRecipeId, recipeTitle }`, **existing cookbook recipes only**. The base meal feeds `servingsPlanned − Σ memberIds.length`, clamped to 0
- **Legacy invariant (sacred)**: `servingsPlanned == null` → no scaling, quantities byte-for-byte as written — such a slot never even enters `scaleQuantity()` (it has no people count to scale to; at any factor other than 1 the scaler also reformats `1/2` → `0,5`, and the bypass keeps old lists immune to future scaler changes). The field is written only by the shuffle, the slot editor after an explicit user action, and `updateSlot` on a previously empty cell. No batch migration: lazy dual-read, like `categoryIds`
- Scaling factor = `people / (recipe.servings || 4)` via `scaleQuantity()`, applied in `buildContributions()` before aggregation (`aggregateIngredients`/`mergeQuantities` untouched). Fetch recipes with `collectPlanRecipeIds(plan)` — it includes the variants'. The ad-hoc list is not scaled
- Slot rules are pure and tested in `lib/utils/meal-plan-slots.ts`; a dish swap and the ↺ re-roll keep people and variants (`withBaseRecipe`). Every plan mutation goes through `applyPlan()` and calls `invalidateShoppingList()`; slot mutations read `latestPlanRef`, not the `currentPlan` closure (CHECKLIST comment on `useMealPlanner`)
- Planner nutrition is **per person**: the headline is the base path (unchanged number for plans without variants), `memberDeltas` lists only the members who eat a variant that day. `servingsPlanned` never enters kcal
- Members/default people: `lib/utils/planner-members.ts`. Default for a newly filled cell = `MealPlan.defaultServingsPlanned` (the people chosen at setup, persisted on the plan and carried by copy-plan; it never rescales existing slots) → else valid family members count → else 2. A variant member removed from the profile stays planned (scaling), disappears from kcal, renders "Componente rimosso" — never auto-cleaned
- `null`, never `undefined`, for both new fields (the whole `slots` array is rewritten on every mutation)

### Recipe sections
- Section headers accept **any** name (`## Ingredienti La pasta`, `## Procedimento per il ragù`); a bare `## Ingredienti` means section `null`. Patterns live in `SECTION_HEADER_PATTERNS` (`recipe-parser.ts`)
- Sections render in **order of first appearance** in the array, never alphabetically — document order is the order of preparation
- On a recipe reorganized after the fact the ingredient array no longer implies anything (it is still the old flat listing), so both columns take their order from the steps via `orderedSectionNamesFromSteps()` — pass it as `orderedSections` to `IngredientListCollapsible` wherever a recipe's ingredients and steps are shown together
- `POST /api/reorganize-recipe` proposes sections for a flat recipe but returns **only** `id → section` assignments: no text, no id is ever rewritten, so active `cooking_sessions` and `{{qty:ingredientId}}` tokens survive. Apply it through `applySectionAssignments()` (`lib/utils/section-assignments.ts`), which writes explicit `null` for unassigned items

### Pantry matching (shopping list, batch add, cooking deduction, department view)
Full rules in [doc/guide/pantry-matching.md](doc/guide/pantry-matching.md). The non-negotiables:
- Match an ingredient to the pantry **only** through `lib/utils/ingredient-matching.ts` — never ad-hoc name equality. A non-match is the safe failure: automatic only on exact canonical key or confirmed alias; fuzzy candidates never act alone; no count ↔ mass conversion
- `PantryItem.aliases` holds `canonicalIngredientKey()` output, a persisted format; write it only with `addPantryItemAlias()` (`arrayUnion`)
- The trivial list (water, ice) is closed; custom list items are never filtered nor matched for pantry availability (they do get a department)
- Multi-document pantry writes go through `applyPantryBatch()`, accumulated per document first
- Keep the `finalizeCooking` write order: pantry → `pantryDeducted` → history with `entryId` = session id → session delete
- Shopping list department classification (`classifyIngredientDepartment`, `lib/utils/ingredient-departments.ts`) follows a fixed precedence: matched pantry entry's `categoryId` → user override (`users/{uid}.ingredientDepartmentOverrides`) → curated dictionary → `'altro'` fallback. `PANTRY_CATEGORIES` (13 slugs) is the single taxonomy for pantry and shopping list — never a second one

### Recipe text and timers
- Recipe text persisted in Firebase should remain plain text
- `extractStepDuration()` is shared between parser and form-side auto-detect
- AI prompts use `[ING:n]`, `[QTY:n]`, and `[DUR:N]` consistently

### AI model and prompts
- Model string is centralized in `AI_MODEL` (`lib/utils/constants.ts`) — change it there, then update tech-stack docs; never hardcode a model literal in a route
- On Sonnet 5.5, `temperature`/`top_p`/`top_k`/`budget_tokens`, `thinking: disabled` and a forced `tool_choice` return **400** — never set them
- Thinking per endpoint: `extract`/`format`/`estimate-calories`/`reorganize-recipe` run `adaptive` + `output_config.effort: 'low'`; `suggest` too (with `max_tokens` sized for thinking); `chat` is adaptive default. `output_config.effort` needs `@anthropic-ai/sdk >= ~0.100`
- `EXTRACTION_PROMPT` and `FORMAT_RECIPE_PROMPT` drop ingredients never used in the procedure (conservative fail-safe: keep everything if the procedure is terse). Keep the rule mirrored in both prompts
- The **prescriptive sections rule** ("distinct components → you MUST create sections") is mirrored between `chat-recipe` and `format-recipe` and deliberately absent from `extract-recipes`, which promises fidelity to the PDF. Don't "fix" the asymmetry — same scoping doctrine as the family context and web search

### Web search and photos (chat only)
- Both are **opt-in per message** and live only on `chat-recipe`: `extract`/`format` promise fidelity to the source, so a second source of truth there would silently substitute a different recipe
- Web search uses `web_search_20260209` (no beta header); never declare `code_execution` alongside it
- Server-tool responses can return `stop_reason: 'pause_turn'` — always go through `createMessageWithToolLoop()` (`lib/api/claude-tool-loop.ts`)
- Photos are **not** kept in the conversation history (only a text marker); the model's own description carries forward

### Confirmations and touch
- Destructive confirmations use the shared `ConfirmDialog` (built on Radix Dialog); never native `confirm()`/`alert()`. Deliberate exception: single-slot planner edits (removing a variant, "Svuota slot") skip it — rebuilt in two taps. Validation/error feedback uses `react-hot-toast`
- Touch-primary context: don't hide controls behind `group-hover` only (invisible on mobile). Reveal on `lg` only, keep visible below
- Category swatches come from `CATEGORY_COLOR_PRESETS` (earthy, on-brand)

### Theming and desktop scroll
- Every theme color in `tailwind.config.js` is `'oklch(var(--x) / <alpha-value>)'`: without the placeholder Tailwind silently emits NO utility for an opacity modifier (`bg-primary/10`…). `borderColor.DEFAULT` is bound to `--border`, so a bare `border` is on-palette in both themes
- Style with semantic tokens (`bg-background`, `text-foreground`, `bg-card`, `border-border`) so dark mode adapts for free; never `bg-white dark:bg-black`. `.dark` overrides store **OKLCH components only** (no `oklch()` wrapper/alpha) — see AGENTS.md
- `position: sticky` breaks inside `.shell-stage` (`overflow:hidden`). Desktop (≥1440px) uses an app-shell: fixed-height shell, internal `<main>` scroll — header/sidebar/footer stay put without sticky

---

## Recent Changes (Latest)

### 2026-12-10 — AI routes down in production (firebase-admin 14 on Vercel), fixed
- **Cause**: since the 2026-12-06 upgrade every AI route answered 500 with an empty body on Vercel, at module load: firebase-admin 14 → `jwks-rsa` 4 → `require()` of `jose` 6 (ESM-only), and Vercel's runtime has no require(esm) on 22.x nor 24.x. Locally (Node 24) everything passed, the live check of 2026-12-06 included, because it ran on `next dev`
- **Fix**: override `jwks-rsa > jose` 4.15.9 (one lockfile entry, audit unchanged); guard test `src/lib/firebase/admin-runtime.test.ts`; record and exit condition in [doc/guide/dipendenze.md](doc/guide/dipendenze.md). The Vercel project stays on Node 22.x
- **Client**: the AI calls that show an error (PDF, free text, chat) read it through `readApiErrorMessage()` (`lib/utils/api-error.ts`): an empty or non-JSON body becomes an Italian message with the status instead of a JSON parse error
- **Verified in production** (2026-12-10, after the deploy of `main`): the six AI routes without a token answer 401 JSON instead of an empty 500
- **Open / next**: `firebase` stays on 10.14.1 waiting for a Firestore SDK off grpc-js 1.9; React 18 goes away with Next 17

Older entries live in `git log` (each feature ships as one squashed PR, e.g. "feat: integrate pantry with shopping list and cooking"), not here.

---

## Environment Variables

| Variable | Scope | Purpose |
|----------|-------|---------|
| `NEXT_PUBLIC_FIREBASE_*` | Client + Server | Firebase web config |
| `ANTHROPIC_API_KEY` | Server only | Claude API access |
| `FIREBASE_ADMIN_CREDENTIALS_BASE64` | Server only | Preferred Firebase Admin credentials |
| `FIREBASE_ADMIN_PROJECT_ID` | Server only | Admin fallback |
| `FIREBASE_ADMIN_CLIENT_EMAIL` | Server only | Admin fallback |
| `FIREBASE_ADMIN_PRIVATE_KEY` | Server only | Admin fallback |
| `NEXT_PUBLIC_SHOW_TEST_CREDENTIALS` | Client | Show test credentials in login (dev only) |

Notes:
- All protected AI routes require Firebase Admin credentials at runtime
- On Vercel, prefer `FIREBASE_ADMIN_CREDENTIALS_BASE64`
- For local development, split admin credentials are often easier to manage

---

## Development Commands

| Command | Description |
|---------|-------------|
| `npm run dev` | Start dev server |
| `npx next build --webpack` | Reliable build verification |
| `npm audit` | Security audit |
| `npm audit fix` | Apply safe dependency fixes |
| `docker compose --env-file .env.local up --build` | Build and run self-hosted app |
| `firebase deploy --only firestore` | Deploy rules and indexes |
| `npm run emulators` | Start Firebase Auth/Firestore/Storage emulators for a verification |
| `npm run test:e2e` | Tracked browser suite on a production build, emulators started and stopped by the runner (`-- --dev <file>` for one area on `next dev`) |
| `node scripts/collaudo-finestre.mjs --email=… --password=… --url=/path` | A live window, when the owner asks to see a page: visible, already signed in, closing by itself (`--chiudi` closes them) |
| `node e2e/mirror-dump.mjs` | Verification: READ-ONLY dump of the personal account from production into `e2e/scratch/mirror/` (gitignored) — see WORKFLOW.md "Mirroring the real account" |
| `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 node e2e/mirror-load.mjs` | Verification: load that dump into the emulators (same uid, local throwaway password) |

---

## Guided testing tooling

Tooling, traps and the full record of every closed verification live in [doc/guide/guided-testing.md](doc/guide/guided-testing.md); the protocol is in [WORKFLOW.md](WORKFLOW.md) § 2, this repo's commands in § 3. What to know before touching anything:

- **Tracked browser suite**: `npm run test:e2e` (`e2e/run.mjs`) starts the Firebase emulators on a demo project and the app on a production build, with a fake environment — it never reads `.env.local`, production or Anthropic. `-- --dev <file>` runs one area on `next dev`. One worker, one throwaway user per spec file
- **`e2e/support/backend.ts`** is the only door to the backend (its literals live in `e2e/support/demo-project.mjs`, read by `e2e/run.mjs` too): users, seeds, sign-in, ID tokens, the owner/intruder read through the rules. A spec asserts on Firestore or on an HTTP status, never on page appearance alone
- **The before and the after** of a change are captured by the `collaudo` skill on the dev server and the emulators (WORKFLOW.md § 3). **`scripts/collaudo-finestre.mjs`** opens a live window, already signed in and closing by itself, only when the owner asks to see a page; never dictate clicks or credentials to the user
- **`e2e/scratch/`** (gitignored) holds one verification's throwaway scripts, deleted when it closes; the suite ignores it unless `PLAYWRIGHT_BASE_URL` or `E2E_SCRATCH=1` is set
- Emulator wiring: client opt-in with `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true`; the Admin SDK follows `FIRESTORE_EMULATOR_HOST` / `FIREBASE_AUTH_EMULATOR_HOST` by itself

Guided tests closed (one line each; the full record is in the guide):
- **2026-12-06 — Sonnet 5.5 on the six AI routes**: live check done and closed; a real refusal, web search and photos in chat not seen
- **2026-10-04 — `users/{uid}` owner-only read**: rules pair on the emulators, 6/6 green
- **2026-09-18 — Family plan + planner redesign**: mirror of the personal account plus fixtures, 11/11 green, tour without findings
- **2026-09-16 — Shopping list by department**: tour first, then A-E green
- **2026-09-15 — Pantry ↔ shopping list ↔ cooking**: 21/21 green; the tour found two issues, both fixed in session; deduction dialog on a phone, dark mode and "Consumato" chips not seen by eye
- **2026-09-15 — Complete nutrition**: 5 phases green; the real AI estimate skipped by user choice
- **2026-09-11 — Ingredient/method sections**: 6 phases green; the tour found the column-order bug, fixed in session
- **2026-08-24 — Meal ordering + spuntino/merenda**: 6 phases green, no application bug

---

## Database Collections

```text
users/{uid}             # User profiles + familyProfile + adHocShoppingRecipes (items may carry pantryIncluded)
recipes/{id}            # Recipes
categories/{id}         # Recipe categories
cooking_sessions/{id}   # Active cooking progress (+ pantryDeducted once the stock was scaled)
cooking_history/{id}    # Completed cooking events (id = session id since 2026-09-15; older docs random ids)
meal_plans/{id}         # Weekly planner documents (defaultServingsPlanned; slots carry servingsPlanned + per-member variants; + shopping state: checked, custom, shoppingPantryIncludedIds)
pantry_items/{id}       # Pantry items with qty, expiry, stock level, aliases (confirmed canonical keys)
```

Composite indexes maintained in repo:
- `categories`: `(userId ASC, order ASC)`
- `cooking_history`: `(userId ASC, completedAt DESC)`
- `cooking_sessions`: `(userId ASC, lastUpdatedAt DESC)`
- `meal_plans`: `(userId ASC, weekStartDate DESC)`
- `pantry_items`: `(userId ASC, createdAt DESC)`
- `recipes`: `(userId ASC, createdAt DESC)`

---

## API Endpoints

| Endpoint | Purpose |
|----------|---------|
| `POST /api/extract-recipes` | PDF → structured recipe extraction |
| `POST /api/format-recipe` | Free text → structured recipe formatting |
| `POST /api/suggest-category` | Category (1-3 names) + season suggestion |
| `POST /api/chat-recipe` | Multi-turn AI recipe generation (opt-in web search + vision) |
| `POST /api/estimate-calories` | Ingredients → estimated kcal, serving weight and macronutrients per serving |
| `POST /api/reorganize-recipe` | Existing flat recipe → section assignments keyed on existing ids |

All endpoints above require an authenticated Firebase session. The weekly meal planner runs entirely client-side (local shuffle) and has no AI endpoint.

---

## Design Context

### Users
Italian households cooking at home. The app is used during real meal prep, often one-handed and in a bright kitchen environment.

### Brand personality
Curated, warm, editorial. It should feel like a private Italian cookbook, not a social food app or a generic SaaS dashboard.

### Aesthetic direction
- Light / dark / system theme (token-driven; dark is a warm "notturno", not pure black)
- Warm cream backgrounds, terracotta primary, sage accent
- Bodoni Moda for editorial emphasis, Jost for body readability
- Strong text hierarchy, generous touch targets, calm surfaces

### Core design principles
1. Cookbook over app
2. Content first
3. Warmth without noise
4. Readability in the kitchen
5. Privacy as a feature
