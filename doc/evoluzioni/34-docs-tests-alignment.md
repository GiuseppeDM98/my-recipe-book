# 34 — Documentation that the code contradicts; test and tooling fixes

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 01, 02, 03, 04, 05, 06, 08, 09, 10, 12, 13, 14, 15, 17, 19, 21, 22, 23, 24, 25, 27, 30, 32, 33 · **Size**: M · **Model**: Opus 5.5 · medium

Line numbers: commit de6e64a, 2026-12-10. This spec runs LAST in the series (after 01-33): every
edit below is anchored on text, not only on a line number, and its first step is to re-read the
anchor as 01-33 left it.

## 1. The problem today

Perimeter: the audit's documentation defects (23) and test-and-tooling defects (3), minus what 01-33 already close as part of their
own work. Defects closed upstream are listed in 1.2 with the spec that closes them; this spec only
re-checks them (phase B greps, section 7). Handovers received from other specs are in 1.3.

### 1.1 Owned by this spec

| id | Where (de6e64a) | What is there today (proof) | Severity |
|---|---|---|---|
| G2-g2-setup-guide-deploy-2 | `SETUP.md:200`, `:951`, `:1403`; same class `README.md:342`, `:1163`, `:1886` | Every deploy command is `firebase deploy --only firestore:rules`. The six `where(userId)+orderBy` queries need `firebase/firestore.indexes.json` (`firebase.json:20`). A fresh project following SETUP gets FAILED_PRECONDITION on recipes, categories, history, sessions, plans; statistics shows a fake empty. AGENTS.md:30 and :179 already prescribe `--only firestore`. | high |
| G1-known-items-15 + G2-g2-setup-guide-deploy-4 | `README.md:1214-1235` (Option 2); `SETUP.md:3`, `:17`, `:64-82`, `:103`, `:1166-1290`, `:1405-1406`; `firebase.json:2-15` | A «Firebase Hosting» static-export path. `output: 'export'` cannot build `ricette/[id]`, `[id]/edit`, `[id]/cooking` (client pages without `generateStaticParams`) nor the six POST route handlers; `firebase.json` `hosting.public` is `out`, never produced. SETUP lists only 2 of 6 AI routes as broken. | low |
| G2-g2-setup-guide-deploy-1 (residual after 14) | `SETUP.md:369` «add all 8 variables», `:837` «Check all 8», `:703-709` (logs of 2 routes, «`ANTHROPIC_API_KEY not configured`»), `:829-841`, `:892`, `:912-919` «API key not configured»; `README.md:1896-1907` («"API key not configured"» symptom, «For API key errors» list) | Spec 14 removes the service account (D49, made precise by D64) and edits SETUP :390-392/:400/:1386 and README :259, :456-457, :1201, env block/table, :1202-1208, :1272, :1296, :1925-1941. Left contradicted: the fixed variable count, and the troubleshooting that names a message no route returns (`grep -rn "not configured" src` → only `admin.ts:64`, which 14 deletes). | medium |
| G2-g2-setup-guide-deploy-5 | `SETUP.md:57`, `:930-931`, `:1295-1312` | «10-second serverless function timeout», «Large PDFs (> 3MB) may hit 10s timeout», «Vercel Pro for 60s»; the `vercel.json` snippet keys `api/extract-recipes.ts`, a path no App Router function has (the route is `src/app/api/extract-recipes/route.ts`). After 03 every AI route exports `maxDuration = 300` and `vercel.json` has `"fluid": true` (01). README's same-class lines :1195 and :1921 are 03's (1.2). | low |
| G2-g2-setup-guide-deploy-7 | `SETUP.md:277`, `:286`, `:303-312`, `:485`, `:588`, `:611-640`, `:652-658`, `:979-983` | «Estrattore Ricette» (the page is «Assistente AI»); pricing for «Claude Sonnet 4.5 (as of January 2026)»; bottom nav «4 tabs: Ricette, Categorie, Cotture in Corso, More» (code: `bottom-navigation.tsx:16-19` Ricette, Dispensa, Nuova, Altro); completion «Verify session auto-deleted» at 100% (sessions close only at «Termina cottura», `cooking/page.tsx:618`, `:377`); `tailwind.config.ts` (file is `tailwind.config.js`). | low |
| G1-known-items-14 | `README.md:7-10` badges; `:102`; `:227`; `:486`, `:494`, `:526-534`; `:596-646` tree; `:879`; `:1338-1488` schema | Badges TypeScript 5.3 / Firebase 10.7 (lockfile: 5.9.3 / 10.14.1). «Real-Time Updates … across all devices» (no `onSnapshot`, CLAUDE.md React Query). «4 main tabs + More» (3 + «Altro»). Tree: `AuthContext.tsx` (file is `auth-context.tsx`), 2 API routes of 6, no planner/pantry/shopping/settings. Schema: 4 collections of 7; `CookingSession` with `createdAt/updatedAt`; `Recipe.season` single; `Category.emoji`, no `order`/`isDefault` (`types/index.ts:270-279`). Same class: `CLAUDE.md:48` «React 18.2, TypeScript 5.3» (lockfile 18.3.1 / 5.9.3). | low |
| G1-known-items-13 (residual after 02/14) | `README.md:1636-1650` | The suggest-category request sends `ingredients` as objects; the client sends names only (`recipe-parser.ts:574`, `:584`) and 14's `SuggestCategoryInput` requires `string[]`. 02 rewrites the extract block, 14 the rate-limiting lines. | low |
| G1-known-items-16 | `Draft Release Temp.md:41`, `:75`, `:159` | :75 and :159 promise «subcategory» badges/controls; :225 of the same draft says subcategories were removed. :41 «for AI-assisted planning»: the planner is local; the profile feeds AI quantities (chat, free text) and the planner's members/default people. | low |
| G1-ui-a11y-design-18 | `DESIGN.md:150`, `:152`, `:160`, `:179`, `:202`; `.impeccable/design.json:170`, `:177` | «On mobile … borders, shadows and pseudo-elements disappear». Code flattens only `body` and `.shell-stage` (`globals.css:369-393`); `.shell-panel` and `.dark .shell-panel` (`:349-357`) keep border, shadow and `::before` at every width. Adopted: the document is corrected, not the look. | low |
| G1-ui-a11y-design-19 | `src/components/ui/button.tsx:14`, `:16`; `DESIGN.md:119`, `:170`; `.impeccable/design.json:118` | `outline`/`ghost` hover is `hover:bg-accent hover:text-accent-foreground` (full sage, cream text). DESIGN.md:170 says «soft sage hover», :119 says ghost hover is Dark Cream; the sidecar draws sage at 12 %. Three descriptions, one code. | low |
| G1-ai-save-path-22 | `src/types/index.ts:11-14`, `:358-360`, `:376-391` | The file header and the `AISuggestion`/`ParsedRecipe` JSDoc say this `ParsedRecipe` is the PDF extraction output converted by `ExtractedRecipePreview`. The assistant uses `ParsedRecipe` of `recipe-parser.ts:7-22`; this one is only `MealSlot.newRecipe` (`:480`), inline recipes of legacy AI plans. Risk: a new field lands in the wrong type. | low |
| G1-ai-small-routes-model-8 | `AGENTS.md:356` last sentence; after 01/02 the PAUSE_TURN docblock of `src/lib/api/claude-stream-loop.ts` (new in 01) | «The chat history is text only, so no thinking block is ever replayed». Between turns 02 rebuilds `tool_use`/`tool_result` without thinking (true), but within a turn the pause_turn resume re-sends the paused assistant content unchanged, thinking blocks included (`claude-tool-loop.ts:69-71` today, 01's loop after). A reader could filter those blocks or change `system`/`tools` between resumes. | low |
| G5-g5-pause-turn-resume-protocol-4 (residual after 02) | same docblock | 02 replaces the wrong comment at `chat-recipe/route.ts:365-366` («fetched excerpts» in output). Nowhere does it say `max_tokens` applies to each request, so to each resume (up to 1 + MAX_CONTINUATIONS). | low |
| G4-g4-stale-nutrition-after-recipe-edit-4 | `AGENTS.md:98`; `CLAUDE.md:115`; `src/app/api/estimate-calories/route.ts:21-24` | «A per-serving figure stays correct» when `servings` changes in the form. The form does not rescale ingredients: correcting the yield 4 → 8 leaves a stale kcal/serving (accepted, a known limit already decided; `useEstimateNutrition.ts:20-22`). Per serving is immune only to cooking-mode scaling. | low |
| G5-g5-plan-copy-carries-legacy-and-dangling-slots-5 | `src/types/index.ts:421-423`; `AGENTS.md:372`, `:397` | «no flow creates them any more». «Copia piano» (`buildPlanCopy`, `meal-plan-slots.ts:141-163`) copies `activeMealTypes` and slots of a historical plan into a new document, legacy courses included. Adopted earlier: legacy courses are kept on copy. | low |
| G1-planner-14 (part) | `src/types/index.ts:506`; `src/lib/constants/meal-types.ts:20-22`, `:50-61`, `:67-69`; class: Italian comments in ~20 files | MealPlan JSDoc «the UI shows the most recent by default»: the planner opens the current week (`getMealPlanByWeek`). Comments in Italian against CLAUDE.md «Language». Heuristic grep (section 6, gate G4) finds 44 lines in 22 files: 24 Italian comments, 5 prompt lines and 15 English comments quoting Italian UI text; it misses `tailwind.config.js:12` and `globals.css:383-385`. | low |
| G1-tests-tooling-12 (comments) + G1-defect-classes-20 | `src/types/index.ts:299-316` (`:303`, `:313`), `:547`, `:563`, `:570`; `src/lib/firebase/cooking-sessions.ts:39`, `:138-140`; `SETUP.md:635-640` (`:29` is closed by 21, see 1.2) | «auto-delete at 100% completion» (no such path: today `deleteCookingSession` is called by «Termina cottura» `cooking/page.tsx:377` and by abandon `cotture-in-corso/page.tsx:78`; 12, 21 and 25 change the callers, see 4.6); CHECKLIST path `app/(dashboard)/cotture-in-corso/[id]/page.tsx` does not exist (page is `ricette/[id]/cooking/page.tsx`); MealTypeConfig «for AI planning» (read by the local shuffle); ShoppingItem «aggregated by ingredient name», «slug(name)» (aggregation is by canonical key). | low |
| G1-tests-tooling-10 | `src/components/layout/header.test.tsx:39` | `queryByText('Ciao,')` (exact) cannot see «Ciao, ospite». Proved: `@testing-library/dom` exact `'Ciao,'` on `<span>Ciao, ospite</span>` → not found; `/^Ciao,/` → found (run in the planning session of 2026-12-10). | low |
| G1-tests-tooling-13 | `scripts/collaudo-finestre.mjs:132-140`, `:159-161` | Outside win32, `pkill -TERM -f scripts/collaudo-finestre.mjs` also hits the calling node (same command line); no SIGTERM handler in the CLI branch → it dies before printing; otherwise it returns a fixed 1. Adopted: the tool is Windows only, declared. | low |
| G6-g6-jest-tests-pin-known-bugs-4 | `src/components/shopping-list/DepartmentSection.test.tsx:102-116` | The alias test asserts only `getByText('Farina 00')`; it never clicks «Sì, è lo stesso» (`ShoppingItemRow.tsx:148`) nor checks `onConfirmSuggestion(itemId, itemName, candidate)` (`pantry-row-props.ts:63`). The same wiring serves `ShoppingSection.tsx:91` and `AdHocRecipeGroup.tsx:83`, untested. It is the gesture that writes `PantryItem.aliases`. | low |

### 1.2 Closed upstream — re-checked here only

| id | Closed by | Re-check (phase B) |
|---|---|---|
| G1-security-api-11 (README rate limiting, registrations flag scope) | 14 (AC15, README :740/:758/:1578/:447) | `grep -n "rate-limited\|Rate Limiting" README.md` → 0; `grep -n "NEXT_PUBLIC_REGISTRATIONS_ENABLED" README.md` → its table row says «Client (UI only)» (the six `NEXT_PUBLIC_FIREBASE_*` rows keep «Client+Server»: the server reads the project id) |
| README Admin credentials :259, :456-457, :1201 (part of G2-g2-setup-guide-deploy-1) | 14 (AC15, README net ≈ −600) | gate G1 (section 6) and test 2 of `docs-consistency.test.ts` |
| README «10-second serverless function timeout» :1195, «Increase function timeout (Vercel Pro only)» :1921 | 03 (README net ≈ +100) | gate G2 (section 6) |
| `cooking-sessions.ts:29` «Completion: Auto-deleted at 100% progress» | 21 (rewrites item 4: `finalizeCookingTx` deletes the session in the history transaction) | `grep -n "Auto-deleted at 100% progress" src/lib/firebase/cooking-sessions.ts` → 0 |
| `doc/guide/guided-testing.md:159` «the 422 branch is covered by the `isRefusal` unit tests only» | 03 (§ 9: route tests and E2E now cover the 422) | `grep -n "unit tests only" doc/guide/guided-testing.md CLAUDE.md` → 0 |
| G3-g3-account-deletion-lifecycle-3 (README «easy user deletion») | 13 (AC14) | `grep -n "easy user deletion" README.md` → 0 |
| G2-g2-optimistic-no-rollback-6 (`addDay` without `invalidateShoppingList`) | 09 (`addDay` → `runPlanOp`, invalidation after every settled op) | `addDay` body in `useMealPlanner.ts` goes through `runPlanOp` |
| G4-g4-week-list-ignores-cooked-meals-5 (`pantry-matching.md:123-124` «prevents adding … twice») | 23 (rewrites :123-124 into «Already added») | `grep -n "prevents adding the same purchase twice" doc/guide/pantry-matching.md` → 0 |
| G1-planner-14 (orphan JSDoc above `commitSlots`) | 09 (`commitSlots` removed with its JSDoc) | `grep -n "commitSlots" src/lib/hooks/useMealPlanner.ts` → 0 |
| G1-planner-14 / G1-tests-tooling-12 dead code (`getLatestMealPlan`, `MealPlanSetupConfig` AI fields) | elision after 34 (list in section 10) | — |
| G1-tests-tooling-12 (`interface Technique`) | 13 | `grep -n "interface Technique" src/types/index.ts` → 0 |
| G1-tests-tooling-12 (`ShoppingItem` custom items «localStorage», `types/index.ts:566-567`) | 06 | — |
| G1-tests-tooling-12 (`tags`/`techniqueIds` optional) | not a defect: every creation path writes `[]`; the only reader `recipe-form.tsx:486` already falls back | — |

### 1.3 Handovers received

- 02 → `doc/guide/guided-testing.md:159` overstates coverage: 03 corrects it as part of its own
  work, so it is a re-check in 1.2.
- 05 → README «Project Structure» tree (no planner, pantry, shopping list, settings).
- 12, 25 → `cooking-sessions.ts:29`, `:140` «Auto-deleted at 100%»: :29 is rewritten by 21 (1.2);
  :140 and the `CookingSession` JSDoc are here.
- 13 → `firebase.json` `hosting` block, SETUP's Firebase Hosting option, other stale README sections.
- 27 → README «Real-time synchronization» and «Cloud Firestore 10.7» (`:532-533`); 27 removes `:534`.
- 33 → the outline/ghost hover tint and the hover contrast of `bg-primary/90` / `bg-destructive/90` on
  a cream card (under 4.5:1 for the hover instant): the outline/ghost hover is described as coded
  here (A-34-3); the `/90` hover contrast is a visible change of the same kind and goes to the
  redesign with the hover restyle (section 10).

---

## 2. Goal and acceptance criteria

Goal: every deploy, setup and design statement that the code contradicts is rewritten to what the
code does; the three blind tests can go red; the mechanical part of the drift is guarded by a test
that reads the source of truth.

- **AC1** — No document deploys rules without indexes. Proof: `docs-consistency.test.ts` «should
  deploy rules and indexes together, never rules alone».
- **AC2** — No Firebase Hosting deploy path remains: no `hosting` key in `firebase.json`, no
  Option/Alternative/anchor/`output: 'export'`/`--only hosting` in README or SETUP. Proof:
  «should not offer a static Firebase Hosting deploy the app cannot build»; `firebase deploy --only
  firestore` and `npm run emulators` unaffected (phase A).
- **AC3** — README and SETUP ask for no Firebase Admin credential (14 rewrites the lines; this
  spec keeps them out). Proof: «should not ask for Firebase Admin credentials the server no longer
  reads».
- **AC4** — README «Collections Overview» lists exactly the collections that have a rule block, and
  each points to its TypeScript type. Proof: «should list every collection the Firestore rules
  protect» (names); «should name an exported type for every collection» (each bullet's type is an
  `export interface` or `export type` in the file it names).
- **AC5** — README badges (Next.js, TypeScript, Firebase) and CLAUDE.md tech stack (React,
  TypeScript) quote the lockfile's major.minor. Proof: the two `test.each` blocks.
- **AC6** — README request examples of suggest-category, estimate-calories and reorganize-recipe
  pass 14's input schemas. Proof: «should show request examples the route accepts» (3 cases).
- **AC7** — SETUP: no fixed variable count, timeouts and the `vercel.json` hint match 03 (300 s,
  `maxDuration` in each `route.ts`, Fluid), AI troubleshooting by HTTP status
  (400/401/403/413/422/500/502/503/504), function logs of all six AI routes, the index-deletion
  prompt answered No,
  checklists name «Assistente AI», the bottom bar as coded, «Termina cottura», `tailwind.config.js`,
  pricing without a fixed model. Proof: phase B grep G2 → 0 hits.
- **AC8** — DESIGN.md and its sidecar describe the flat-mobile rule as coded (stage layer flat,
  `shell-panel` decorated at every width) and the outline/ghost hover as coded. Proof: phase B
  reading against `globals.css` and `button.tsx` (checklist in 7); grep G3 → 0.
- **AC9** — Code comments: no «auto-delete at 100%», no nonexistent path, `ParsedRecipe` and
  `MealPlan`/`MealType`/`MealTypeConfig`/`ShoppingItem`/`CookingSession` JSDoc true, no Italian
  code comment outside prompts and UI strings. Proof: grep G4/G5 → 0 (prompt lines excepted by
  name), `npx tsc --noEmit` clean.
- **AC10** — AGENTS.md:98, CLAUDE.md nutrition bullet and the estimate route's WHY PER SERVING say
  that per-serving survives cooking scaling but not a yield change in the form. AGENTS §7 and the
  stream loop docblock say the resume re-sends the paused content unchanged, thinking included,
  with identical `system`/`tools`, and that `max_tokens` applies per request. AGENTS.md:372/:397 and
  the `MealType` comment say a copy carries legacy courses. Proof: phase B reading checklist.
- **AC11** — The alias confirmation wiring is pinned: wrong id, wrong name, wrong candidate, dismiss
  wired to confirm, `isConfirming` lost, ad-hoc group dropped each turn a test red. Proof:
  `pantry-row-props.test.ts` (4) and `DepartmentSection.test.tsx` (3 cases).
- **AC12** — The header test sees a greeting with any name for a signed-out user. Proof:
  `header.test.tsx` mutation in 6.
- **AC13** — `collaudo-finestre --chiudi` outside Windows refuses with a message and exit 1, never
  `pkill`; on Windows unchanged. Proof: phase C command (`node` with faked `process.platform`).
- **AC14** — `Draft Release Temp.md` :41/:75/:159 rewritten in place. Proof: phase B grep G6 →
  only the removal entry.
- **AC15** — The series ends inside the document ceilings: CLAUDE.md ≤ 40,000 characters with one
  «Recent Changes» entry and 8 «Guided tests closed» lines, `Draft Release Temp.md` ≤ 60,000,
  WORKFLOW.md § 3 ≤ 12,000. Proof: phase B measure M (section 6).

---

## 3. Decisions

Owner (applied):
- **D16 (2026-12-10)** — «Solo correggere il README»: already done by 13 (README :676); this spec
  only re-checks.
- **D49 (2026-12-10)** — «Sì, toglila» (service account removed): the deploy documents (README,
  SETUP) ask for no `FIREBASE_ADMIN_*` (AC3).
- **D64 (2026-12-10, makes D49 precise)** — the Vercel key is revoked; the owner keeps a separate
  key only on their own computer for the mirror tool. Here: README and SETUP still name no
  `FIREBASE_ADMIN_*` (the mirror is not a deploy step); the computer-only key is documented by 14
  in `.env.example`, the CLAUDE.md Environment Variables row, WORKFLOW.md § 3 «Mirroring the real
  account» and `doc/guide/guided-testing.md`, none of which this spec edits.
- **D37 (2026-12-10)** — «Decidi nel redesign», for the department tints only; A-34-3 applies
  the same treatment to the button hover by analogy (adopted, not the owner's).
- **D61 (2026-12-10)** — real Anthropic calls for guided tests: 15, all assigned to specs 01-03.
  This spec makes none.
- **D47/D12** — `AI_ALLOWED_UIDS` exists (14); SETUP troubleshooting names its 403.
- **D62, D63, D65, D66, D67, D68 (2026-12-10)** — no effect here: none of the lines this spec
  rewrites describes the theme selector, the pantry order, the season filter, the timer ring, the
  offline check log or signing out.

Adopted earlier in the series (series index § 4, 2026-12-10, reversible), applied here: Firebase Hosting option
removed from SETUP.md; mobile panels: the document is corrected, not the look; collaudo-finestre
Windows only, declared.

Adopted in this spec (reversible):
- **A-34-1** — Firebase Hosting removed everywhere (README Option 2, SETUP option and section,
  Appendix B lines, `firebase.json` `hosting` block), not marked «unsupported». Reason: a path that
  cannot build is not an option; `firebase.json` keeps `firestore` and `emulators`, which are the
  only keys the CLI commands use (`firebase deploy --only firestore`, `npm run emulators`).
- **A-34-2** — README «Database Schema» stops copying interfaces: a collections list (with type and
  file) plus the rules that matter (null not undefined, flat arrays, owner field), and the «Default
  Categories» paragraph kept (13's CHECKLIST points to it). Reason: three hand copies drifted; a
  pointer to `src/types` cannot. Overturns the remark in 15's spec that README :1387 «stays»
  (2026-12-10): that sample is removed here.
- **A-34-3** (by analogy with D37, reversible) — Button hover: DESIGN.md and the sidecar describe
  the code (full sage fill, cream text, plain Tailwind `hover:` with no hover media query, so on
  touch screens it can stay after a tap); `button.tsx` unchanged. The `bg-primary/90` /
  `bg-destructive/90` hover contrast handed over by 33 is not changed either. Reason: a global
  visible change on every button is a taste decision, like the department tints D37 sends to the
  redesign.
- **A-34-4** — The drift guard is ONE Jest file reading files (`src/docs-consistency.test.ts`,
  node environment), limited to mechanical facts (commands, keys, collection names, versions,
  request examples). Prose stays checked by reading. Reason: these are the facts that drifted and
  each is decidable from a file.
- **A-34-5** — `collaudo-finestre`: only `--chiudi` is guarded (throws outside win32); opening
  windows is Playwright and works anywhere, so it is not blocked. Declared «Windows only» in the
  script header and in the guided-testing guide.
- **A-34-6** — `ParsedRecipe` of `types/index.ts` keeps its name and shape; only its JSDoc changes.
  Reason: it types `MealSlot.newRecipe` read from old documents; unifying with
  `recipe-parser.ts`'s type would type legacy data falsely and risk an import cycle
  (`recipe-parser.ts:2` imports `@/types`).
- **A-34-7** — Italian comments are translated in every `src/**` file and in `tailwind.config.js`
  and `globals.css` (comments only; prompts, UI strings and quoted owner words stay Italian).
- **A-34-8** — As the last spec of the series, this one measures the ceilings (AC15). A file over
  its ceiling is brought back under it in this PR: `Draft Release Temp.md` by rewriting entries on
  the same surface to their final state (WORKFLOW.md § 3 rule), CLAUDE.md by moving bullet detail
  to AGENTS.md or the domain guide and leaving one line. Reason: the ceilings are repository
  rules; the last spec is the one that sees the sum.

Overturned: 15's note on README :1387 (A-34-2, same day). Nothing else.

---

## 4. The solution

### 4.1 Data

No Firestore field, rule or index. No migration. `firebase.json` loses `hosting` only (13 already
removed `storage` and `emulators.storage`).

### 4.2 New test `src/docs-consistency.test.ts` (code written and run)

Run in the planning session of 2026-12-10 (runner not in the repo): the file below, transpiled with the
repo's `typescript` and run with a minimal jest shim. On today's repo: 7 of 9 checks red (the Next.js
badge is already right). On a patched copy of the documents (rules without `techniques` as 13 leaves
them, `hosting` removed, deploy commands fixed, collections list, badges, CLAUDE row): 9/9 green.
Mutations re-run one at a time on the patched copy — a `firestore:rules` line back in SETUP, a
`hosting` key back, a dropped `pantry_items` bullet, a `### Option 2: Firebase Hosting` heading back,
`TypeScript 5.3` back in CLAUDE.md — each turned its test red; the console checkbox lines («Don't
check Firebase Hosting», README:366, SETUP:233) stay allowed. The API-example block ran separately
with zod 4.6.7 stand-ins shaped as 14 documents its three schemas: today suggest-category red
(`ingredients.0: expected string, received object`), estimate and reorganize green; after the
example fix 3/3 green. The type-pointer check ran separately (the seven bullets of 4.7 against the
real `src/types/index.ts` and `src/types/pantry.ts`): green; a bullet naming `Pantry` or the wrong
file → `['pantry_items']`; a bullet without a type → 6 entries, so the name comparison goes red.
Final file (the planning run only added a `DOCS_ROOT` override to `ROOT`):

```ts
/**
 * @jest-environment node
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  EstimateCaloriesInput,
  ReorganizeRecipeInput,
  SuggestCategoryInput,
} from '@/lib/api/ai-input-schemas';

/**
 * Deploy and setup documents that contradict the repository.
 *
 * WHY A TEST FOR PROSE:
 * README.md and SETUP.md are followed by hand on a fresh Firebase project. A deploy
 * command that skips the composite indexes, a hosting option that cannot build, a
 * collection list that misses half the database or a version badge that lags the
 * lockfile were each true once and drifted silently. These checks read the source of
 * truth (firebase.json, the rules, package-lock.json, the route input schemas) and fail
 * when a document disagrees. Prose that no file can decide is checked by reading.
 */
const ROOT = join(__dirname, '..');
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8');
const DEPLOY_DOCS = ['README.md', 'SETUP.md'];

function lockedVersion(name: string): string {
  const lock = JSON.parse(read('package-lock.json'));
  return lock.packages[`node_modules/${name}`].version as string;
}

/** `16.4.6` → `16.4`; the documents quote major.minor at least. */
function majorMinor(version: string): string {
  return version.split('.').slice(0, 2).join('.');
}

/** Collections that have a `match` block in the Firestore rules. */
function ruleCollections(): string[] {
  return Array.from(read('firebase/firestore.rules').matchAll(/match \/([a-z_]+)\/\{/g), m => m[1])
    .filter(name => name !== 'databases')
    .sort();
}

/** Collections named in README's "Collections Overview" list (`- \`name/{…}\``). */
function readmeCollections(): string[] {
  const readme = read('README.md');
  const start = readme.indexOf('### Collections Overview');
  const end = readme.indexOf('\n### ', start + 1);
  return Array.from(readme.slice(start, end).matchAll(/^- `([a-z_]+)\/\{/gm), m => m[1]).sort();
}

/** The same bullets with the type they name: `… — type \`X\` (\`src/types/….ts\`)`. */
function readmeCollectionTypes(): { collection: string; type: string; file: string }[] {
  const readme = read('README.md');
  const start = readme.indexOf('### Collections Overview');
  const end = readme.indexOf('\n### ', start + 1);
  return Array.from(
    readme.slice(start, end).matchAll(/^- `([a-z_]+)\/\{[^`]*`.*type `(\w+)` \(`([^`]+)`\)/gm),
    m => ({ collection: m[1], type: m[2], file: m[3] })
  );
}

/** The first ```json block after "**Request**" in README's `### POST /api/<route>` section. */
function requestExample(route: string): unknown {
  const readme = read('README.md');
  const start = readme.indexOf(`### POST /api/${route}`);
  if (start < 0) throw new Error(`README has no section for /api/${route}`);
  const end = readme.indexOf('\n### ', start + 1);
  const section = readme.slice(start, end < 0 ? undefined : end);
  const match = section.match(/\*\*Request\*\*[^\n]*\r?\n```json\r?\n([\s\S]*?)\r?\n```/);
  if (!match) throw new Error(`README /api/${route} has no JSON request example`);
  return JSON.parse(match[1]);
}

describe('deploy documents', () => {
  test('should deploy rules and indexes together, never rules alone', () => {
    for (const file of DEPLOY_DOCS) {
      expect({ file, hits: read(file).match(/--only firestore:rules/g) ?? [] }).toEqual({ file, hits: [] });
    }
  });

  test('should not ask for Firebase Admin credentials the server no longer reads', () => {
    for (const file of DEPLOY_DOCS) {
      expect({ file, hits: read(file).match(/FIREBASE_ADMIN_|Firebase Admin credentials/g) ?? [] }).toEqual({ file, hits: [] });
    }
  });

  test('should not offer a static Firebase Hosting deploy the app cannot build', () => {
    expect(Object.keys(JSON.parse(read('firebase.json')))).not.toContain('hosting');
    for (const file of DEPLOY_DOCS) {
      expect({
        file,
        hits: read(file).match(/--only hosting|output: 'export'|alternative-firebase-hosting|Alternative: Firebase Hosting|Option \d+: Firebase Hosting/g) ?? [],
      }).toEqual({ file, hits: [] });
    }
  });
});

describe('README', () => {
  test('should list every collection the Firestore rules protect', () => {
    expect(readmeCollections()).toEqual(ruleCollections());
  });

  test('should name an exported type for every collection', () => {
    const entries = readmeCollectionTypes();
    expect(entries.map(e => e.collection).sort()).toEqual(ruleCollections());
    const unknown = entries.filter(({ type, file }) => !new RegExp(`export (interface|type) ${type}\\b`).test(read(file)));
    expect(unknown.map(e => e.collection)).toEqual([]);
  });

  test.each([
    ['next', 'Next.js'],
    ['typescript', 'TypeScript'],
    ['firebase', 'Firebase'],
  ])('should quote the locked %s version in its badge', (name, label) => {
    expect(read('README.md')).toContain(`badge/${label}-${majorMinor(lockedVersion(name))}`);
  });

  test.each([
    ['suggest-category', SuggestCategoryInput],
    ['estimate-calories', EstimateCaloriesInput],
    ['reorganize-recipe', ReorganizeRecipeInput],
  ] as const)('should show a %s request example the route accepts', (route, schema) => {
    const result = schema.safeParse(requestExample(route));
    expect(result.success ? [] : result.error.issues.map(issue => issue.path.join('.'))).toEqual([]);
  });
});

describe('CLAUDE.md', () => {
  test.each([
    ['react', 'React'],
    ['typescript', 'TypeScript'],
  ])('should quote the locked %s version in the tech stack', (name, label) => {
    expect(read('CLAUDE.md')).toContain(`${label} ${majorMinor(lockedVersion(name))}`);
  });
});
```

### 4.3 Four cases added to `src/components/shopping-list/pantry-row-props.test.ts` (logic run)

The file is created by 23 (its § 6 lists `pantry-row-props.test.ts` among its pure tests), and 23
changes the info type the function reads: `ShoppingPantryContext.infoById` holds
`PantryAllocation` (= `PantryMatchInfo & { availableBase: number | null; buyBase: number | null }`,
exported from `src/lib/utils/ingredient-matching.ts`). This spec appends four cases to that file;
the fixtures carry `availableBase: null, buyBase: null`, so they type-check under
`npx tsc --noEmit`. The helpers carry an `alias` prefix so they never collide with 23's own helpers in the same
file; the imports merge with the file's. `PantryItem` keeps its de6e64a fields after 10 and 21
(21 adds `PantryCreateData`, `StockOp`, `StockChange` beside it, no field), and
`ShoppingPantryContext` keeps its five members after 23 (23 changes only the value type of
`infoById`), so the factory and the context below are complete.
A run in the planning session checked the four assertions against today's `pantry-row-props.ts`
(transpiled; the two extra fields do not change its logic) and five mutated copies: original 4/4
green; each mutation turns exactly its own case red (see 6). The cases:

```ts
import { Timestamp } from 'firebase/firestore';
import type { PantryAllocation } from '@/lib/utils/ingredient-matching';
import type { PantryItem } from '@/types/pantry';
import { buildPantryRowProps, type ShoppingPantryContext } from './pantry-row-props';

const NO_ALLOCATION = { availableBase: null, buyBase: null };

// A complete PantryItem; only the fields a case needs are overridden.
function aliasPantryItem(overrides: Partial<PantryItem> = {}): PantryItem {
  return {
    id: 'p1', userId: 'u1', name: 'Farina', qty: 200, unit: 'g', categoryId: 'pasta-cereali',
    position: 'dispensa', purchased: null, expires: null, min: 0, notes: null,
    createdAt: Timestamp.fromMillis(0), updatedAt: Timestamp.fromMillis(0),
    ...overrides,
  };
}

function aliasContext(
  info: Record<string, PantryAllocation>,
  overrides: Partial<ShoppingPantryContext> = {}
): ShoppingPantryContext {
  return {
    infoById: new Map(Object.entries(info)),
    confirmingSuggestionId: null,
    onTogglePantryIncluded: jest.fn(),
    onConfirmSuggestion: jest.fn(),
    onDismissSuggestion: jest.fn(),
    ...overrides,
  };
}

describe('buildPantryRowProps alias wiring', () => {
  test('should confirm the alias with the row id, the row name and the most similar candidate', () => {
    // Arrange
    const first = aliasPantryItem({ id: 'p2', name: 'Farina ornitorinco' });
    const second = aliasPantryItem({ id: 'p3', name: 'Farina 1' });
    const context = aliasContext({ a1: { kind: 'suggestion', candidates: [first, second], ...NO_ALLOCATION } });

    // Act
    const props = buildPantryRowProps('a1', 'Farina', context, 'g1');
    props.suggestion?.onConfirm();

    // Assert
    expect(props.suggestion?.candidateName).toBe('Farina ornitorinco');
    expect(context.onConfirmSuggestion).toHaveBeenCalledWith('a1', 'Farina', first);
  });

  test('should dismiss the suggestion with the row id only', () => {
    const context = aliasContext({ i1: { kind: 'suggestion', candidates: [aliasPantryItem({ id: 'p2' })], ...NO_ALLOCATION } });
    buildPantryRowProps('i1', 'Farina', context).suggestion?.onDismiss();
    expect(context.onDismissSuggestion).toHaveBeenCalledWith('i1');
    expect(context.onConfirmSuggestion).not.toHaveBeenCalled();
  });

  test('should disable only the row whose alias is being saved', () => {
    const info: PantryAllocation = { kind: 'suggestion', candidates: [aliasPantryItem()], ...NO_ALLOCATION };
    const context = aliasContext({ i1: info, i2: info }, { confirmingSuggestionId: 'i1' });
    expect(buildPantryRowProps('i1', 'Farina', context).suggestion?.isConfirming).toBe(true);
    expect(buildPantryRowProps('i2', 'Farina', context).suggestion?.isConfirming).toBe(false);
  });

  test('should send a re-included ad-hoc row back with its group', () => {
    const context = aliasContext({ a1: { kind: 'in-pantry', item: aliasPantryItem(), ...NO_ALLOCATION } });
    buildPantryRowProps('a1', 'Farina', context, 'g1').secondaryAction?.onClick();
    expect(context.onTogglePantryIncluded).toHaveBeenCalledWith('a1', 'g1');
  });
});
```

### 4.4 Changed tests

- **`DepartmentSection.test.tsx`** — the test at :102-116 becomes «should confirm the alias
  suggestion with the row id, name and candidate»: after `getByText('Farina 00')`,
  `fireEvent.click(screen.getByRole('button', { name: 'Sì, è lo stesso' }))` and
  `expect(onConfirmSuggestion).toHaveBeenCalledWith('i1', 'Farina', candidate)`. Two new cases:
  «should confirm an ad-hoc row with its item id, not its row key» (row `{ rowKey: 'g1:a1', kind:
  'adhoc', id: 'a1', groupId: 'g1', source: 'dictionary' }`, info keyed `a1` → called with `('a1',
  'Farina', candidate)`); «should dismiss the alias suggestion with the row id» (click `'No'` →
  `onDismissSuggestion('i1')`, confirm not called). The new infos are written like the file's
  existing ones after 23 (`PantryAllocation`, `availableBase: null, buyBase: null`).
- **`header.test.tsx:39`** — `expect(screen.queryByText(/^Ciao,/)).not.toBeInTheDocument();`.

### 4.5 Script `scripts/collaudo-finestre.mjs` (run)

Run in the planning session on a patched copy of the script, with the platform faked: `linux` / `darwin` → throws «--chiudi funziona solo su
Windows (piattaforma: linux): chiudi le finestre a mano»; `win32` → returned 0 (real PowerShell
branch, no window open); CLI `node collaudo-finestre.mjs --chiudi` on Windows → «chiusi 0
processi», exit 0. Diff:

```diff
@@ closeTourWindows
   if (process.platform !== 'win32') {
-    try {
-      execFileSync('pkill', ['-TERM', '-f', 'scripts/collaudo-finestre.mjs']);
-      return 1;
-    } catch {
-      return 0;
-    }
+    // Windows only (declared): `pkill -f` would match this very process, whose command
+    // line carries the same path, and could not count what it closed.
+    throw new Error(
+      `--chiudi funziona solo su Windows (piattaforma: ${process.platform}): chiudi le finestre a mano`
+    );
   }
@@ CLI
   if (process.argv.includes('--chiudi')) {
-    console.log(`[collaudo-finestre] chiusi ${closeTourWindows()} processi`);
+    try {
+      console.log(`[collaudo-finestre] chiusi ${closeTourWindows()} processi`);
+    } catch (error) {
+      console.error(`[collaudo-finestre] ${error.message}`);
+      process.exit(1);
+    }
     process.exit(0);
```

Header comment :25-26, starting from the text specs 01 (`prepareContext`), 24 and 27 (their options) and 33
(`--scheme`, `--motion`) leave — none of them rewrites these two lines — becomes: «`--chiudi` closes the windows still alive (every
`collaudo-finestre` process tree) and exits. **Windows only** (`taskkill`): elsewhere it refuses
and exits 1 instead of guessing with `pkill`, which would match the caller itself.» JSDoc of
`closeTourWindows` gains `@throws Outside Windows`. Signature unchanged: `closeTourWindows():
number`.

### 4.6 Code comments (no behaviour change)

Each block below replaces the quoted text; anchors are the quoted lines.

- **`src/types/index.ts` header :11-14** → «AI ASSISTANT PIPELINE: 1. PDF / free text / chat →
  the AI routes → `ParsedRecipe[]` of `lib/utils/recipe-parser.ts` 2. Preview → `/api/suggest-category`
  → `AISuggestion` attached on the client 3. Save → `Recipe` (`aiSuggested` for transparency).»
- **`AISuggestion` JSDoc :358-360** (the TWO-PHASE block only; the MULTI-CATEGORY paragraph
  :362-367 stays as 04 and 17 leave it) → «WORKFLOW: the assistant page asks
  `/api/suggest-category` for each previewed recipe and stores the answer in
  `ParsedRecipe.aiSuggestion` (`lib/utils/recipe-parser.ts`); the user can change categories and
  season before saving.»
- **`ParsedRecipe` JSDoc :376-391** (whole block; it also replaces 13's edit of :384) → «Inline
  recipe of a LEGACY AI-generated meal plan (`MealSlot.newRecipe`), read from old `meal_plans`
  documents; no flow writes a new one. NOT the AI assistant's type: that is `ParsedRecipe` in
  `lib/utils/recipe-parser.ts`. CHECKLIST: CLAUDE.md asks for the same nutrition fields on both;
  a new field for the assistant goes in recipe-parser.ts, not here.»
- **`MealType` comment :421-423** → «The Italian course types (primo/secondo/contorno/dolce) are
  legacy: no screen offers them; they reach a new document only when «Copia piano» copies a
  historical plan that had them (kept as they are). They stay in the type so those plans render.»
- **`MealPlan` JSDoc :506** → «The planner opens the current week; a week's plan is the one
  `getMealPlanByWeek` returns.»
- **`MealTypeConfig` JSDoc :547-548** → «Per-meal-type category preferences for the local shuffle
  (`lib/utils/meal-plan-shuffle.ts`).»
- **`ShoppingItem` JSDoc :563**, **:570** → «Plan items are aggregated by canonical ingredient key
  (`canonicalIngredientKey`)», «Plan items: `shoppingItemId(key)` (a persisted format: see
  `ingredient-aggregator.ts`)». The :566-567 lines are 06's.
- **`CookingSession` JSDoc :299-316** → item 2 «Cooking mode: track checked ingredients/steps. A
  session ends when «Termina cottura» closes it (`finalizeCookingTx`, one transaction with the
  history), on «Ricomincia», when it is abandoned from «Cotture in corso», when its recipe is
  deleted, or when it is found already in `cooking_history`; never automatically at 100%.»; WHY
  SEPARATE last bullet «Ending the session deletes it (state is temporary, history is in
  `cooking_history`)»; drop «Multiple users can cook same recipe…» (one user per document). Fields
  added by 22/25 are untouched. (These five endings are the end state of 12, 21 and 25:
  `deleteRecipe`'s batch, `finalizeCookingTx`, «Ricomincia» and the stale-session discard.)
- **`src/lib/firebase/cooking-sessions.ts`** :29 is 21's (1.2), not touched here; :39 → «Cooking
  page (app/(dashboard)/ricette/[id]/cooking/page.tsx)»; :138-140 «Called when:» → «the user
  abandons the session from «Cotture in corso» (`handleConfirmDeleteSession`); the cooking page
  discards a session that must not be resumed — «Ricomincia», or a session whose history entry
  already exists (`discardSession`). Deleting the recipe removes its sessions in `deleteRecipe`'s
  batch and «Termina cottura» in `finalizeCookingTx`, without this function.», and the line
  «Auto-deleted at 100% completion» goes. These are the callers 12, 21, 24 and 25 leave
  (`cotture-in-corso/page.tsx` and 25's `discardSession`); phase B checks them with `grep -rn
  "deleteCookingSession(" src --include=*.tsx` → those two call sites only.
- **`src/lib/api/claude-stream-loop.ts`** (new in 01; 02 and 03 edit it) PAUSE_TURN paragraph,
  starting from the text spec 03 leaves, appended: «The paused turn
  is re-sent UNCHANGED, thinking blocks included, with identical `system` and `tools`
  (append-only: never filter or rewrite it). `max_tokens` applies to each request, so to each
  resume: the worst case is 1 + MAX_CONTINUATIONS requests.» The sentence «Same protocol as
  `createMessageWithToolLoop`» that 01 wrote is already gone: 02's AC9 gate (`grep -rn
  "createMessageWithToolLoop" src` → 0) removes it; phase B re-runs that grep.
- **`src/app/api/estimate-calories/route.ts` WHY PER SERVING (:21-24)** → «Cooking mode scales
  `servings` at runtime: a per-serving figure survives that. Changing `servings` or the
  ingredients in the form does NOT rescale or re-estimate it: the saved estimate stays as it was
  (accepted; to re-estimate, clear the fields first). A stored total would be wrong in both
  cases.»
- **`src/lib/constants/meal-types.ts`** :20-22 → «THIS ARRAY IS ALSO THE CANONICAL ORDER of meals
  in a day: `sortMealTypes()` sorts by index here. Do not reorder it without a product
  decision.»; :50-61 → «Sorts meal types in the canonical day order (index in
  SELECTABLE_MEAL_TYPES). Legacy types, absent from it, go last in their relative order
  (Array.prototype.sort is stable since ES2019). ALWAYS returns a new array: inputs are React
  state or plan fields, never mutated in place. Used on write (addMealType, toggleMealType) AND on
  read (WeeklyCalendarGrid, PlanStructureCard, MealPlanSetupForm): reading self-corrects plans
  saved before the fix, without a migration.»; :67-69 → «both legacy: stable order», «only a
  legacy: last», «only b legacy: last».
- **Italian comments, class (A-34-7)** — gate G4 at de6e64a: 44 lines in 22 files. Translated
  (24 lines, anchors on the quoted text): `ricette/page.tsx:76` «Base per i conteggi categoria»;
  `cooking/page.tsx:104` «Più timer possono girare»; `sidebar.tsx:80-82` «Riempie l'altezza della
  riga…»; `providers.tsx:26-27` «Disabilitato: gli errori Firestore…»;
  `steps-list-collapsible.tsx:39`, `:41` «Restituisce true / i secondi…» (24 rewires these props);
  `theme-picker.tsx:56`
  «Evita il mismatch di idratazione»; `meal-types.ts` 8 lines (the blocks above);
  `useCountdownTimer.ts:12`, `:21`, `:34`, `:74` (the file is deleted by 24, so nothing to do);
  `useAddToAdHocShoppingList.ts:14` «lista della spesa» → «shopping list»;
  `section-assignments.test.ts:379` «il caso trovato nel collaudo guidato…» (a comment, the test
  name is untouched). Not found by the gate, translated by hand: `tailwind.config.js:12` «separa
  tablet da desktop»; `globals.css:383-385` «Stessa semplificazione su mobile…» (32 edits
  `.shell-stage` at :220 only, so the anchor survives). A translated line that an earlier spec has
  already rewritten in English or removed (24 rewires the timers of the cooking page and
  `steps-list-collapsible.tsx`, 27 rewrites the React Query config of `providers.tsx`, 32 the
  sidebar lists) is not touched: G4 run on the tree 01-33 leave decides which of the 24 remain.
  Kept (20 lines, the closed list of G4):
  prompt lines `chat-recipe/route.ts:86`, `:91`, `estimate-calories/route.ts:64`,
  `extract-recipes/route.ts:34`, `format-recipe/route.ts:57`; English comments quoting Italian UI
  text `chat-recipe/route.ts:307`, `recipe-chat-input.tsx:226`, `:555` («cosa ci cucino con
  questo?»), `AdHocRecipeGroup.tsx:22`, `PantryOwnedSection.tsx:15`, `ShoppingItemRow.tsx:32`,
  `shopping-adhoc.ts:8`, `:37`, `useAddToAdHocShoppingList.ts:11`, `useShoppingList.ts:97`, `:199`,
  `types/index.ts:33`, `:588`, `:609` («Voglio preparare questo»), `ingredient-matching.ts:62`
  («della» → «dell», a stemming example).

### 4.7 Documents (the content; sizes in 9)

**SETUP.md**
- :3 «using Vercel or Docker Compose»; TOC :17 removed; Option 2 (:64-82) removed, options
  renumbered (Docker becomes Option 2); :103 «…covers Vercel first, then Docker Compose»;
  `## Alternative: Firebase Hosting` (:1166-1290) removed; Appendix B «Deploy hosting» and
  `firebase functions:log` lines removed.
- Step 4 title «Deploy Firestore Security Rules and Indexes»; command `firebase deploy --only
  firestore`; expected output gains the indexes lines (`firestore: deploying indexes…`, `✔
  firestore: deployed indexes in firebase/firestore.indexes.json successfully`); verification
  gains «Firestore → Indexes: every index "Enabled" (building takes a few minutes; until then the
  lists fail to load)». Step 4 also says: «If the CLI asks whether to delete indexes that are not
  in `firebase/firestore.indexes.json`, answer No: they were created by hand in the console; every
  index the app needs is in the file.» Same command at :951 and Appendix B. New troubleshooting
  entry «Lists fail to load / "The query requires an index" (FAILED_PRECONDITION)» →
  `firebase deploy --only firestore`, wait for «Enabled». New troubleshooting line under the
  removed Hosting option's place: «A Firebase Hosting site published in the past from `out/` stays
  online and broken: switch it off with `firebase hosting:disable`.»
- Step 4 env: «add the variables below» (no count); :837 «every variable in the tables of Step 4
  is present». Appendix C «All environment variables added»; «Security rules deployed» →
  «Security rules and indexes deployed». (The `AI_ALLOWED_UIDS` rows of the tables at :390-392 and
  :1386 and the «Critical Notes» line at :400 are 14's.)
- «Vercel Function Logs» (:703-709): «View logs for `/api/extract-recipes` and
  `/api/suggest-category`» → «View the logs of the six `/api/*` routes: `[ai-error]` names the
  cause of a failed AI call, `[ai-usage]` the tokens»; «Common Errors to Monitor» loses
  «`ANTHROPIC_API_KEY not configured`» and points to «AI features fail»; the other three bullets
  stay.
- Limits :55-57 → «4.5 MB request body (Vercel); PDFs up to 4.4 MB», «AI routes run up to 300 s
  (`export const maxDuration = 300` in each `route.ts`; Hobby with Fluid compute, which
  `vercel.json` enables)». Troubleshooting «For timeouts» :927-931 → «A long answer can take 20-90
  s; the function limit is 300 s (see Limits). A 504 FUNCTION_INVOCATION_TIMEOUT means the limit
  was reached: retry with a smaller PDF.» «Performance Optimization» (:1293-1314) removed (the
  duration lives in the routes; memory is not tuned by this app).
- AI troubleshooting (:829-841, :892, :912-919) → one table «AI features fail», by HTTP status
  (the statuses 03 and 14 define): 400 → malformed request or text over the limit (the message
  says which field); 401 → session expired or not signed in (401 for every account with
  `incorrect "aud"` in the log → `NEXT_PUBLIC_FIREBASE_PROJECT_ID` names another project, as
  14's README troubleshooting says); 403 → the account is not in
  `AI_ALLOWED_UIDS`; 413 → request too large; 422 → the model refused, or did not accept the PDF
  or the photo; 500 → `NEXT_PUBLIC_FIREBASE_PROJECT_ID` missing on the server, or an unexpected
  error; 502 → `ANTHROPIC_API_KEY` missing, invalid or without credit, or the answer came back cut
  or unreadable (the log line `[ai-error]` says which); 503 → the AI service is busy, retry later;
  504 → the answer took too long, retry with a shorter request. The «API key not configured»
  strings go.
- Anthropic: :277 «powers the AI assistant (PDF, free text, chat), the nutrition estimate and
  category suggestions»; :286 and Pricing (:303-312) → «Pricing depends on the model set in
  `AI_MODEL` (`src/lib/utils/constants.ts`); see Anthropic's pricing page. The `[ai-usage]` log
  lines report tokens per request.» No model name, no per-PDF figure.
- Checklists: :485/:588 «Open "Assistente AI" → PDF»; Step 8 adds «Testo libero» and «Chat»
  one-liners; Cooking: «Avvia modalità cottura», progress, «Session Persistence» unchanged (the
  page exists), «Completion» → «Tap "Termina cottura" (pantry dialog if something matches) → the
  session leaves "Cotture in corso" and appears in Statistiche»; Mobile → «Bottom bar: the
  entries of `BOTTOM_NAV_ITEMS` (`src/components/layout/nav-items.ts`: Ricette, Dispensa, Nuova)
  plus «Altro», which opens the sheet with `MORE_NAV_ITEMS`» (`nav-items.ts` and both lists are
  32's);
  :979-983 `tailwind.config.js`, `screens.lg: '1440px'`.

**README.md**
- Option 2 Firebase Hosting (:1214-1237) removed, Docker becomes Option 2. The Admin lines
  :259, :456-457 and :1201 are 14's (1.2) and are not edited here.
- :811 `// tailwind.config.ts` → `// tailwind.config.js`; :1801 kebab-case example
  `/estrattore-ricette` → `/assistente-ai` (a route that exists). «PDF Extraction Fails» (:1896-1924):
  the «"API key not configured"» symptom and the «For API key errors» list are replaced by a
  pointer to SETUP's «AI features fail» status table (the same rows); the file-size block stays
  (4.4 MB); «For timeouts» is 03's (its :1921 line) and stays as 03 leaves it.
- :325 «Step 4: Deploy Firestore Security Rules and Indexes», :342/:1163/:1886 `--only firestore`;
  «Permission Denied» troubleshooting gains the index line.
- Badges and Tech Stack from `package-lock.json`: TypeScript 5.9, Firebase 10.14, React 18.3,
  Jest 30.5, zod 4.6, uuid 11.1, nosleep.js at its lockfile version (24 keeps the package); :532-533
  «Real-time synchronization» → «Reads cached by React Query (2 min), refreshed on load and after
  each write»; :102 → «Progress saved to Firestore at every check; another device sees it on its
  next load»; :879 «UI refreshed (React Query invalidation)»; :227 bottom bar as in SETUP
  (`BOTTOM_NAV_ITEMS` plus «Altro»).
- Project Structure (:596-646) regenerated from `src/` as it is then: route groups and every
  dashboard page (including `impostazioni` from 05), the six API routes, component folders as
  `ls src/components` shows them then (de6e64a: `auth`, `family`, `layout`, `meal-planner`,
  `pantry`, `recipe`, `shopping-list`, `ui`, plus `providers.tsx`), `lib/{api,constants,
  context,firebase,hooks,utils}`, `types/{index,pantry}.ts`; one-line comments, no file lists
  below folder level except `lib/api` and `types`.
- Database Schema (:1338-1488, A-34-2): «Collections Overview» = 7 bullets, each
  `` - `name/{id}` — purpose — type `X` (`src/types/…`) ``: users/`User`, recipes/`Recipe`,
  categories/`Category`, cooking_sessions/`CookingSession`, cooking_history/`CookingHistoryEntry`,
  meal_plans/`MealPlan`, pantry_items/`PantryItem` (`src/types/pantry.ts`); then «Rules that
  matter» (owner `userId` on every document, never changed by an update; `null`, never
  `undefined`; flat arrays with `section`; per-serving nutrition); «Default Categories» paragraph
  kept; the interface blocks removed, with the lines 17 (:1447, colour sample) and 30 (:1359,
  `familyProfile` comment) rewrite inside them: the palette stays named by
  `CATEGORY_COLOR_PRESETS` (`src/components/ui/color-palette-picker.tsx`) and the profile's uses by
  README «Family Profile» (:133-136 as 30 leaves it). The «Firestore Security Rules» snippets (:1489-1523, 13's) are outside
  the removed range and stay.
- API Reference: suggest-category request `"ingredients": ["funghi porcini", "riso carnaroli",
  "brodo vegetale"]`. The extract block is 01's, 02's and 14's and is not edited here; phase B
  reads it against the route (413 above a 4.5 MB body, 400 above a 4.4 MB file).

**DESIGN.md** (A-34-3, adopted flat-mobile choice)
- :150 → «On mobile (<1440px) the page-sized decorative layer is removed — body gradients and the
  stage's border, shadow and pseudo-elements — and `shell-stage` becomes a flat tint (cream; the
  background token in dark), because the stage covers the whole viewport. Panels
  (`shell-panel`) keep their border, shadow and `::before` gradient at every width: they are the
  size of a card, not of the page.» :152 «Shadow Vocabulary (stage shadows desktop only)».
  :160 «The Flat-Mobile Rule. Below 1440px the stage layer switches off; panel depth stays.»
  :179 «panel shadow on `shell-panel` (all widths)». :202 «Do switch off the page-sized
  decorative layer below 1440px».
- :119 Dark Cream (de6e64a text; 33 does not edit it): «…toolbar/section backdrops» (drop «ghost
  hover states»). :170 and :110, starting from the text spec 33 leaves (33 edits the Sage row for
  the dark 64 % and the Buttons block for the 44 px icon size; neither touches the hover
  clauses): :170 «outline with taupe border on cream, soft sage hover; transparent ghost with soft
  sage hover» → «outline with taupe border on cream; outline and ghost hover fill with full sage
  and cream text (Tailwind `hover:`; on touch screens it can stay after a tap)»; :110 Sage gains
  «also the hover fill of outline and ghost buttons».
- `.impeccable/design.json`: :116 description → «Azione secondaria: bordo taupe su crema; in hover
  pieno salvia con testo crema.»; :118 `.ds-btn-outline:hover { background: oklch(50% 0.08 148);
  color: oklch(97% 0.01 75); }`; :170 and :177 restated as in DESIGN (sidecar keeps its own
  language).

**AGENTS.md** (four rewrites in place, nothing appended)
- Quick Reference row :98 «Total kcal instead of per serving» (de6e64a text; no earlier spec
  edits it), rewritten: symptom «a recipe total goes wrong when cooking mode scales servings»;
  fix «…always per serving: they survive cooking-mode scaling. A yield or ingredient change in
  the form does NOT rescale them (accepted: re-estimate by clearing the fields).»
- §7 «Model» paragraph (:356), starting from the text spec 03 leaves (01, 02 and 03 edit it in
  that order; the whole paragraph after 02 is quoted in spec 02 § 9): after 02's last sentence
  («The chat history replays text turns and, for a delivered turn, a rebuilt `consegna_risposta`
  `tool_use` + `tool_result` pair; no thinking block is ever replayed…»), one sentence: «Within one
  turn the pause_turn resume re-sends the paused assistant content unchanged — thinking blocks
  included — with identical system and tools; `max_tokens` applies to each request.»
- §9 «Meal types and canonical order» (:372, de6e64a text; no earlier spec edits it): «plus the
  legacy types `primo`/`secondo`/`contorno`/`dolce` (not selectable, only for rendering historical
  plans)» → «… (not selectable; a copied historical plan keeps them)».
- §9 «Copy plan» (:397), starting from the text spec 12 leaves (08, 09 and 12 edit it in that
  order): one sentence appended after 09's («It copies the confirmed server state…»): «Legacy
  course types (primo/secondo/contorno/dolce) travel with `activeMealTypes` and their slots.»

**CLAUDE.md** — outside the two capped blocks: Tech Stack «Frontend» row, starting from the text
spec 33 leaves (33 edits the Tech Stack): «React 18.2, TypeScript 5.3» → «React 18.3, TypeScript
5.9»; Nutrition bullet :115 (de6e64a text; no earlier spec edits it) «`servings` is editable and
cooking mode scales it at runtime» → «cooking mode scales `servings` at runtime and the
per-serving figure survives it; a yield change in the form leaves the estimate as saved».
«Recent Changes»: this spec's dated entry (about 450 characters: the setup guide deploys indexes
with the rules, the Firebase Hosting option and the static-export config are gone, README's schema
becomes a collections list checked against the rules, `src/docs-consistency.test.ts` guards
deploy commands, versions and request examples, the alias confirmation wiring is pinned,
`--chiudi` is Windows only) REPLACES the block's single entry, which goes to `git log`.
«Guided tests closed»: one line («Docs and tests alignment»: phases A-E green, tour <outcome>) is added
and the block's oldest line is removed, so it keeps 8 lines (the full record stays in
`doc/guide/guided-testing.md`).

**Draft Release Temp.md** (in place; :41, :75, :159 are de6e64a text — 17 and 30 add entries
beside them and rewrite none of the three) — :41 «…household members and notes, used to size AI
recipes in chat and free text and to plan meals per family member»; :75 and :159 without «and
subcategory» / «, and subcategory»; Documentation: one line «Fixed the setup guide: the database
indexes are now deployed with the rules, and the Firebase Hosting option that could not build is
gone».

**doc/guide/guided-testing.md** — starting from the text spec 33 leaves (33 rewrites the tooling
bullet :31-32 to «(usage in its header; `--scheme=dark` and `--motion=reduce` for theme and
motion)»; :66 is de6e64a text): :31-32 «(`--chiudi` is Windows only; usage in its header;
`--scheme=dark` and `--motion=reduce` for theme and motion)»; :66
«`--chiudi` (Windows only) closes whatever is still open»; closed-test record appended to the
record list (new entry: no existing entry covers this test). (:159 is 03's.)

**doc/guide/dipendenze.md** — «How an upgrade is done here», one bullet: «A minor or major bump of
`next`, `typescript`, `firebase` or `react` also updates the README badges and the CLAUDE.md Tech
Stack: `src/docs-consistency.test.ts` fails otherwise.»

### 4.8 Indirect readers

- `firebase.json` readers: `firebase deploy --only firestore` (keys `firestore`), `npm run
  emulators` and `e2e/run.mjs` (`emulators`); `grep -rn hosting e2e scripts package.json` → none.
  Re-measured in phase A.
- `buildPantryRowProps` callers `DepartmentSection.tsx:84`, `ShoppingSection.tsx:91`,
  `AdHocRecipeGroup.tsx:83`: unchanged. The function and the `DepartmentSection` call are pinned;
  the `ShoppingSection` and `AdHocRecipeGroup` call sites are not (a wrong id passed there stays
  green, § 10).
- `closeTourWindows` importers: throwaway scripts only; `~/.claude/processi-collaudo.mjs` counts
  trees by name and is outside the repo (unchanged).
- 13's CHECKLIST «update README "Database Schema" → categories» (`auth-context.tsx`/`seedFirstAccess`):
  still valid, it points to the kept «Default Categories» paragraph.
- `.impeccable/design.json` is read by the impeccable skill: same keys, values only.

---

## 5. Constraints and traps

- **Documentation in English, Italian only for UI and prompts** (CLAUDE.md «Language»). Here this
  means the comment sweep never touches prompt text (`EXTRACTION_PROMPT`, chat system prompt), UI
  strings or the error messages users read.
- **Draft Release edited in place, ≤ 60,000** (WORKFLOW § 3 rule at :346-352). Here this means
  three lines rewritten where they are and one line added under Documentation; no file rewrite;
  the file is measured after the edit (gate M) because this is the last spec to add to it.
- **CLAUDE.md: one «Recent Changes» entry, 8 «Guided tests closed» lines, ≤ 450 net per spec
  outside them, ≤ 40,000 in all.** Here this means the entry replaces the previous one, the
  oldest guided-test line leaves, the two bullet edits stay under 100 net, and gate M measures the
  file.
- **AGENTS.md has no ceiling but every addition declares what it rewrites.** Here this means four
  rows/paragraphs rewritten in place (:98, §7, :372, :397), nothing new appended (section 9).
- **The mirror key is the owner's, on the owner's computer only (D64).** Here this means the docs test
  bans `FIREBASE_ADMIN_` in README and SETUP only; `.env.example`, CLAUDE.md, WORKFLOW.md § 3 and
  the guided-testing guide name it by 14's design and are outside the test.
- **`firebase deploy --only firestore` = rules + indexes** (AGENTS.md:30, :179). Here this means
  the guides use that command everywhere; the emulators never enforce indexes, so only the docs
  test can catch a regression.
- **Line endings are CRLF in this repo** (`file README.md` → CRLF). Here this means the test
  regexes use `\r?\n` where they span lines (`requestExample`); found in the planning session.
- **A test that cannot go red is not written.** Here this means no Jest test for
  `collaudo-finestre.mjs` (ESM file importing Playwright; the jsdom environment of `next/jest`
  would have to load a browser driver): its proof is the phase C command.
- **Next segment config and env are static** (03, 14). Here this means SETUP quotes `export const
  maxDuration = 300` as a literal in each `route.ts`, and never suggests a `vercel.json`
  `functions` key.
- **The spec runs after 33 others.** Here this means every anchor is re-read before editing:
  the bottom bar entries (32 moves them to `BOTTOM_NAV_ITEMS` in `nav-items.ts`), `globals.css`
  media query (32/33),
  `PantryItem` factory fields (10, 21), the AGENTS §7 sentence (01/02/03), the README extract block
  (02/14). The text written is what the code says THEN.
- **Never dictate clicks or credentials** (WORKFLOW § 2, obligation 4). Here this means the two tour
  windows of phase F open already signed in through `scripts/collaudo-finestre.mjs`; the rest of the
  tour is read in chat.
- **Series labels never enter code, comments or test names.** Here this means no D-number, spec
  number or defect id in the files above; dates may appear in docs.

---

## 6. Tests

All Jest, one file per command. No E2E: nothing here reads or writes Firestore or calls a route.

**`src/docs-consistency.test.ts`** (new, node environment)
1. «should deploy rules and indexes together, never rules alone» — mutation: put `firebase deploy
   --only firestore:rules` back in SETUP Appendix B → red (run in the planning session).
2. «should not ask for Firebase Admin credentials the server no longer reads» — mutation: put the
   de6e64a README :259 line («…Firebase Admin credentials, and Anthropic API key») back → red (run).
3. «should not offer a static Firebase Hosting deploy the app cannot build» — mutations: `hosting`
   key back in `firebase.json` → red; `### Option 2: Firebase Hosting` back → red (both run).
4. «should list every collection the Firestore rules protect» — mutations: drop the `pantry_items`
   bullet → red (run); add a `match /x/{id}` block to the rules without a bullet → red.
4b. «should name an exported type for every collection» — mutations: `PantryItem` → `Pantry` in its
   bullet → red; `src/types/pantry.ts` → `src/types/index.ts` → red; type dropped from one bullet →
   red (all three run in the planning session).
5. «should quote the locked next/typescript/firebase version in its badge» — mutation: badge
   `TypeScript-5.3` → red (it is red today).
6. «should show a suggest-category/estimate-calories/reorganize-recipe request example the route
   accepts» — mutation: suggest example back to ingredient objects → red (run with stand-ins:
   `ingredients.0`); an estimate example without `servings` → red.
7. «should quote the locked react/typescript version in the tech stack» — mutation: CLAUDE.md
   `TypeScript 5.3` → red (run).

**`src/components/shopping-list/pantry-row-props.test.ts`** (created by 23; four cases added; all
mutations run in the planning session)
8. «should confirm the alias with the row id, the row name and the most similar candidate» —
   mutations: pass `itemName` as id → red; take the last candidate → red.
9. «should dismiss the suggestion with the row id only» — mutation: `onDismiss` wired to
   `onConfirmSuggestion` → red.
10. «should disable only the row whose alias is being saved» — mutation: `isConfirming: false` →
    red.
11. «should send a re-included ad-hoc row back with its group» — mutation: drop `adHocGroupId` →
    red.

**`DepartmentSection.test.tsx`** (changed)
12. «should confirm the alias suggestion with the row id, name and candidate» — mutation:
    `pantry-row-props.ts:63` passes `(itemId, candidate.name, candidate)` → red.
13. «should confirm an ad-hoc row with its item id, not its row key» — mutation:
    `DepartmentSection.tsx:84` passes `row.rowKey` → the info lookup misses, no button → red.
14. «should dismiss the alias suggestion with the row id» — mutation: «No» button `onClick` set to
    `suggestion.onConfirm` in `ShoppingItemRow.tsx` → red.

**`header.test.tsx`** (changed)
15. «renders the header without user information when no user is logged in» with `/^Ciao,/` —
    mutation: render `<span>Ciao, {user?.displayName ?? 'ospite'}</span>` outside `{user && …}` →
    red (the old exact matcher stays green: run in the planning session). Baseline at de6e64a, Jest one
    file per command: `DepartmentSection.test.tsx` 4/4, `header.test.tsx` 2/2.

Gates (phase B), each expected 0 hits unless stated:
- **G1** `grep -rn "firestore:rules\|--only hosting\|FIREBASE_ADMIN_\|Firebase Admin credentials" README.md SETUP.md`
- **G2** `grep -in "all 8\|Estrattore\|API key not configured\|API_KEY not configured\|10-second\|10s timeout\|Sonnet 4.5\|tailwind.config.ts\|auto-deleted\|Vercel Pro only\|Vercel Pro for\|requires Vercel Pro" SETUP.md README.md` (SETUP «Setting Up Alerts (Vercel Pro feature)» is true and not matched)
- **G3** `grep -n "soft sage hover\|ghost hover states\|borders, shadows and pseudo-elements disappear\|every depth decoration\|pointer devices" DESIGN.md` and `grep -n "salvia tenue\|148 / 0.12\|Mobile-Piatto.*ogni decorazione" .impeccable/design.json`
- **G4** `grep -rnE "^\s*(//|\*|/\*).*\b(della|delle|degli|perché|quando|questo|questa|sono|viene|vanno|nella|anche|senza|ogni|dopo|prima|così|solo|già)\b" src tailwind.config.js --include=*.ts --include=*.tsx --include=*.js --include=*.css` → only lines of the closed «Kept» list in 4.6 (matched by file and quoted text, since line numbers move; a kept line that 01-33 removed is simply absent); plus `grep -n "separa\|Stessa semplificazione" tailwind.config.js src/app/globals.css` → 0
- **G5** `grep -rni "auto-delet\|cotture-in-corso/\[id\]\|for AI planning\|shows the most recent\|no flow\s*$\|aggregated by ingredient name\|slug(name)" src`
- **G6** `grep -n "subcategory\|AI-assisted planning" "Draft Release Temp.md"` → only the subcategories removal entry (:225 at de6e64a; the line number moves with the entries 01-33 add)
- **G7** `grep -rn "deleteCookingSession(" src --include=*.tsx` → the two call sites named in 4.6
  (`cotture-in-corso/page.tsx` and `discardSession` in the cooking page)
- **M** (measure, after every edit of this spec) `node -e "const f=require('fs');const n=p=>f.readFileSync(p,'utf8').length;const w=f.readFileSync('WORKFLOW.md','utf8');const s=w.indexOf('\n## 3');const e=w.indexOf('\n## 4',s);console.log(n('CLAUDE.md'),n('Draft Release Temp.md'),w.slice(s,e<0?undefined:e).length)"`
  → three numbers ≤ 40,000 / 60,000 / 12,000; then
  `node -e "const c=require('fs').readFileSync('CLAUDE.md','utf8');const sec=h=>{const s=c.indexOf(h);return c.slice(s,c.indexOf('\n---',s))};console.log((sec('## Recent Changes').match(/^### /gm)||[]).length,(sec('Guided tests closed').match(/^- \*\*/gm)||[]).length)"`
  → «1 8» (one dated «Recent Changes» entry, 8 «Guided tests closed» lines; it prints «1 8» at
  de6e64a too). A number over its ceiling is brought back under it in
  this PR as A-34-8 says.

---

## 7. Guided verification

Nothing visible or stored changes: phases A-E run without a browser. Phase F needs the emulators and one
fixture user (`createTestUser('lettore-fenicottero')`, one recipe «Torta ornitorinco» through
`e2e/support/backend.ts`, seeded by the throwaway `e2e/scratch/collaudo-34-seed.ts`).

- **A — Invarianza.** Expected before running: `npm run test` green with the new count (+19
  tests: 13 in the docs test, 4 in `pantry-row-props.test.ts`, 2 in `DepartmentSection.test.tsx`); `npx tsc --noEmit` clean; `npx next build --webpack` succeeds; `npm run test:e2e` green
  (the runner starts only `auth,firestore` emulators and never reads `hosting`).
- **B — Cambio di contesto.** Expected: gates G1-G7 and M as stated in 6; every re-check of 1.2
  holds; README's extract block (01, 02, 14) read against the route: 413 above a 4.5 MB body, 400
  above a 4.4 MB file;
  `grep -rn "createMessageWithToolLoop" src` → 0; reading checklist done by the implementer and
  pasted in the report: DESIGN §4 against `globals.css` media query (which selectors lose
  border/shadow/pseudo), DESIGN §5 and the sidecar against `button.tsx` variants, AGENTS §7
  against the stream loop, SETUP bottom-bar list against `nav-items.ts`, README tree against
  `ls src/app/(dashboard) src/app/api src/components`, SETUP «AI features fail» table against the
  statuses the AI routes return then (03's 422/502/503/504, 14's 400/403/413).
- **C — Comportamento nuovo.** Expected: each test of 6 red under its mutation, then green
  (mutations applied and reverted by the implementer, never committed). `collaudo-finestre`:
  `node -e "Object.defineProperty(process,'platform',{value:'linux'}); import('./scripts/collaudo-finestre.mjs').then(m=>{try{m.closeTourWindows();console.log('NO THROW')}catch(e){console.log('THROWS', e.message)}})"`
  → `THROWS --chiudi funziona solo su Windows (piattaforma: linux)…`; `node
  scripts/collaudo-finestre.mjs --chiudi` on Windows → «chiusi 0 processi», exit 0.
- **D — Sotto la UI.** Expected: D1 `node -e "console.log(Object.keys(require('./firebase.json')))"` →
  `[ 'firestore', 'emulators' ]`; D2 the command the guides now give deploys what the code queries:
  every `where('userId', …)` + `orderBy(…)` pair found by `grep -rn "orderBy(" src/lib/firebase` has its
  composite index in `firebase/firestore.indexes.json` (the six collections CLAUDE.md lists), read and
  ticked one by one in the report; D3 `npx jest src/docs-consistency.test.ts --verbose` prints 13 passing
  names, and the three schemas it imports are the ones the routes parse with (`grep -rn
  "SuggestCategoryInput\|EstimateCaloriesInput\|ReorganizeRecipeInput" src/app/api` → one use per route);
  D4 `git diff --stat firebase/firestore.rules firebase/firestore.indexes.json` → empty: no rule and no
  index changes.
- **E — Casi negativi.** Expected: E1 no false positive — the console checkbox lines «Don't check
  Firebase Hosting» stay in README and SETUP and the docs test is green; E2 a bullet for a collection
  without a rule block (`- \`techniques/{id}\` — …` added to README, then reverted) turns «should list
  every collection the Firestore rules protect» red; E3 no prompt changed by the comment sweep: `git diff
  -U0 src/app/api` shows no added or removed line inside `EXTRACTION_PROMPT`, `FORMAT_RECIPE_PROMPT` or
  the chat system prompt (read line by line; the only route edits are the WHY PER SERVING comment and the
  stream-loop docblock); E4 the pair — the rules suite of the browser run in phase A (owner reads, intruder
  refused) is green with the trimmed `firebase.json`; E5 `--chiudi` outside Windows: the phase C command
  prints `THROWS`, and `grep -n "pkill" scripts/collaudo-finestre.mjs` → 0.
- **F — Giro guidato** (owner, at their go; one item per message; the documents are quoted in chat as
  rewritten, the two app windows open through `MSYS_NO_PATHCONV=1 node scripts/collaudo-finestre.mjs
  --email=<fixture> --password=<fixture>` and are closed by the agent after each answer):
  1. SETUP Step 4 as rewritten. Expected: one command that deploys rules and indexes, the «No» to the
     index-deletion question, the «Enabled» check. Bug: a step the owner could not follow on a fresh
     project.
  2. SETUP «AI features fail» table. Expected: every status the owner has met in the app has its row and
     a remedy in plain words. Bug: a row that names a message the app never shows.
  3. README «Database Schema». Expected: seven collections, each with its type and file; no copied
     interface. Bug: a collection the owner knows that is missing.
  4. `--url=/ricette --width=390`: DESIGN.md's rewritten flat-mobile paragraph beside the window.
     Expected: the page background flat, the recipe cards with their border and soft shadow, as the
     paragraph says. Bug: the paragraph describes something the window does not show.
  5. `--url=/ricette/<torta>` at 1600 px: the pointer over an outline button («Modifica»). Expected: full
     sage fill with cream text, as DESIGN.md §5 now says. Bug: a soft tint, or the text unreadable.
  Not covered by the tour: how README and SETUP render on GitHub (the owner may read them in the PR); the
  hover that stays after a tap on a touch screen (no touch device in the tour).
- **G — Ripristino.** Every mutation reverted (`git diff` shows only the planned files); windows closed
  with `--chiudi`; the fixture user and its recipe deleted; the scratch seed deleted; emulators and dev
  server stopped; `node ~/.claude/processi-collaudo.mjs` → zero; the outcome recorded in
  `doc/guide/guided-testing.md` and in one line of CLAUDE.md «Guided tests closed».

---

## 8. Rollout

- No Firestore rules or indexes change; nothing to deploy to Firebase. `firebase.json` without
  `hosting` changes no deployed resource: a Hosting site published earlier from `out/` stays as it
  was, and SETUP's troubleshooting line says how to switch it off (`firebase hosting:disable`).
- No environment variable. The `FIREBASE_ADMIN_*` steps of D64 (new computer-only key, Vercel
  variables removed, old key revoked) are 14's rollout, not this spec's.
- Owner steps: none.
- Closing measure: `npx jest src/docs-consistency.test.ts` green on main after the merge, gates
  G1-G6 at 0, G7 at its two call sites, M within the three ceilings.

---

## 9. Documentation

Net delta per document (the session measures each file before and after; gate M checks the
ceilings on the measured result).

| Document | Change | Net Δ chars |
|---|---|---|
| README.md | Firebase Hosting option out; deploy commands and Step 4 title; badges and stack versions; real-time lines :102/:532-533/:879; nav :227; tree regenerated; schema → collections list + rules (A-34-2); suggest example; index troubleshooting; «PDF Extraction Fails» API-key block → pointer. Not here: Admin lines (14), «For timeouts» (03) | ≈ −3,400 (−8,000 / +4,600) |
| SETUP.md | Hosting option + section + Appendix B lines out; indexes in 3 places + output + verification + troubleshooting; env count; function-log block; limits and timeouts; Performance Optimization out; AI troubleshooting table; pricing; checklists | ≈ −3,900 (−7,350 / +3,450) |
| DESIGN.md | §2 Colors: Dark Cream :119 (de6e64a text), Sage :110 (from 33's text); §4 five sentences; §5 outline/ghost hover (from 33's text) | ≈ +250 |
| .impeccable/design.json | outline description and hover css, two rule strings (same keys) | ≈ 0 |
| AGENTS.md (no ceiling) | Four rewrites in place, each named in 4.7: Quick Reference row :98 «Total kcal instead of per serving» (+100); §7 «Model» paragraph, starting from the text spec 03 leaves, one sentence (+190); §9 «Meal types and canonical order» :372 (+20); §9 «Copy plan» :397, starting from the text spec 12 leaves, one sentence (+95). No new row | ≈ +400 |
| CLAUDE.md (ceiling 40,000) | Outside the two capped blocks: Tech Stack «Frontend» row versions (0), Nutrition bullet :115 (+80) → ≈ +80 (≤ 450). «Recent Changes»: this spec's entry REPLACES the single entry in place (net = new entry − replaced entry, measured). «Guided tests closed»: one line in, the oldest out (≈ 0) | ≈ +80 outside the blocks |
| WORKFLOW.md § 3 (ceiling 12,000) | Unchanged: its `--chiudi` line (:311) describes the Windows session it runs in; «Mirroring the real account» is 14's (D64) | 0 |
| Draft Release Temp.md (ceiling 60,000) | :41, :75, :159 in place; one Documentation line | ≈ +170 (−60 / +230) |
| doc/guide/guided-testing.md | `--chiudi` Windows only: :31-32 from 33's text, :66 de6e64a text; closed-test record, new entry (:159 is 03's) | ≈ +600 |
| doc/guide/dipendenze.md | «How an upgrade is done here», new bullet (no existing bullet covers the docs test): version bumps update README badges and CLAUDE.md, or the docs test fails | ≈ +150 |
| doc/guide/pantry-matching.md | No change (23 owns :123-124) | 0 |
| Code comments | `types/index.ts` (7 blocks), `cooking-sessions.ts` (3), `meal-types.ts` (3), `claude-stream-loop.ts` (1), `estimate-calories/route.ts` (1), `collaudo-finestre.mjs` header, Italian-comment sweep | n/a |

---

## 10. Out of scope

| Item | Heir |
|---|---|
| Dead code. Left to the elision: `getLatestMealPlan`, the AI fields of `MealPlanSetupConfig`, `toggleIngredientChecked`/`toggleStepChecked`, the comment on `recipeId` in the ad-hoc type (the rest of G5-…-9 is closed: `addedAt` is live, 07 and 22 read it), `userCategories` in the format route (G1-ai-extract-format-16: removed together with its use in 01's route test and in 14's `FormatRecipeInput`), and what 32 and 33 hand over (`pb-safe`, the second `useAuth`, the unused `router` of `AuthForm`, the landing page, the Radix toast stack, `ingredient-list.tsx`). The elision skips what is live or already gone: `getMealPlan` is live (08, 09, 22 and 29 call it); zod is live and `validation.ts` already deleted (14: G1-dead-code-3 closed); the cooking-page part of the unused locals (G1-dead-code-10) is closed by 25; the server branch `existingRecipes` of `chat-recipe` is live after 04; Storage and `techniques` were removed by 13, the recipe fields written and never read by 15, the animation classes made live by 33 | dead-code elision after 34 (series index § 10) |
| Visible restyle of outline/ghost hover (soft sage or dark cream) and the `bg-primary/90` / `bg-destructive/90` hover contrast handed over by 33 | next planning session, **redesign** area |
| Flattening `.shell-panel` on phones (visible change) | next planning session, **redesign** area |
| A full `ParsedRecipe` unification (one type for assistant and legacy plans) | dead-code elision after 34 (series index § 10), which does it only where no reader of `MealSlot.newRecipe` is left |
| `pantry-matching.md:123-124` «Already added» | 23 (re-checked in 1.2) |
| README sections rewritten by 01/02/03/14 (pipeline, extract block, env block, Admin lines :259/:456-457/:1201, «For timeouts», troubleshooting 401/403/500) | 01, 02, 03, 14 (re-read in phase B) |
| The mirror tool's computer-only key (D64): `.env.example`, CLAUDE.md row, WORKFLOW.md § 3 «Mirroring the real account», guided-testing guide | 14 |
| Real alias write path (`handleConfirmSuggestion` → `addPantryItemAlias`) under test | next planning session, **lista-spesa** area |
| Wiring of `buildPantryRowProps` in `ShoppingSection.tsx` and `AdHocRecipeGroup.tsx` under test (a wrong id passed there stays green today and after this spec) | next planning session, **lista-spesa** area |
| `collaudo-finestre` support for macOS/Linux | none planned (Windows only, declared) |

---

## 11. Contracts and files

Contracts created: none (test helpers are file-local).

Contracts used:
- `SuggestCategoryInput`, `EstimateCaloriesInput`, `ReorganizeRecipeInput` —
  `src/lib/api/ai-input-schemas.ts` (14). Used read-only in the docs test.
- `streamMessageWithToolLoop` / `MAX_CONTINUATIONS` — `src/lib/api/claude-stream-loop.ts` (01;
  02 and 03 edit the file): docblock only.
- `shoppingItemId(key: string): string` — `src/lib/utils/ingredient-aggregator.ts` (19): named in
  a comment only.
- `runPlanOp` (09), `pickCanonicalWeekPlan` (08), `getMealPlanByWeek` (existing,
  `src/lib/firebase/meal-plans.ts:119`, rewired by 08): re-checks and a comment.
- `finalizeCookingTx` (21), `discardSession` (25, cooking page), `deleteRecipe` batch (12,
  `src/lib/firebase/firestore.ts`): named in comments only.
- `buildPantryRowProps(itemId: string, itemName: string, context: ShoppingPantryContext |
  undefined, adHocGroupId?: string)` (`pantry-row-props.ts:29-34`): signature unchanged since 23;
  info type `PantryAllocation` (23, `src/lib/utils/ingredient-matching.ts`). Pinned here.
- `BOTTOM_NAV_ITEMS`, `MORE_NAV_ITEMS` — `src/components/layout/nav-items.ts` (32): named in SETUP
  and README.
- `AI_ALLOWED_UIDS` (14): named in SETUP's status table.
- `closeTourWindows(): number` (`collaudo-finestre.mjs:132`): signature unchanged, now throws
  outside win32.

No shared contract of the series index § 6 changes.

Files touched: `src/docs-consistency.test.ts` (new),
`src/components/shopping-list/pantry-row-props.test.ts` (created by 23, cases added),
`src/components/shopping-list/DepartmentSection.test.tsx`, `src/components/layout/header.test.tsx`,
`scripts/collaudo-finestre.mjs`, `firebase.json`, `src/types/index.ts`,
`src/lib/firebase/cooking-sessions.ts`, `src/lib/constants/meal-types.ts`,
`src/lib/api/claude-stream-loop.ts`, `src/app/api/estimate-calories/route.ts`; the
Italian-comment sweep (comments only, each where G4 still finds the line):
`src/app/(dashboard)/ricette/page.tsx`, `src/app/(dashboard)/ricette/[id]/cooking/page.tsx`,
`src/components/layout/sidebar.tsx`, `src/components/providers.tsx`,
`src/components/recipe/steps-list-collapsible.tsx`, `src/components/ui/theme-picker.tsx`,
`src/lib/hooks/useAddToAdHocShoppingList.ts`, `src/lib/utils/section-assignments.test.ts`,
`tailwind.config.js`, `src/app/globals.css`; docs `README.md`, `SETUP.md`, `DESIGN.md`,
`.impeccable/design.json`, `AGENTS.md`, `CLAUDE.md`, `Draft Release Temp.md`,
`doc/guide/guided-testing.md`, `doc/guide/dipendenze.md`.

---

## 12. Size and model

**M — Opus 5.5 · medium.** Low risk and no data, but it consumes a shared contract (14's input
schemas) and must reconcile the end state of 33 specs across README, SETUP, DESIGN, AGENTS and the
code comments: judgement on what each document should say after the others, not a single-area
change. Medium suffices: every check is mechanical or a stated reading checklist.

---

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **M**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/34-docs-tests-alignment.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/34-docs-tests-alignment.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 34 nella tabella dell'indice passano a «implemented <data>»
```
