# 04 — AI assistant page: preview, saving and chat client state

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 01, 02, 03 · **Size**: L · **Model**: Opus 5.5 · medium

Line numbers: commit de6e64a, 2026-12-10. Series labels (spec numbers, D-numbers, defect ids) appear only in this spec, never in code, comments or test names.

Starting point: specs 01-03 have landed. 01 delivers `ParsedRecipe[]` from `aiRecipesToParsed` (type unchanged, `src/lib/utils/recipe-parser.ts:7-22`) and removes the markdown parser; 02 moves chat, format and extract to the NDJSON protocol (`aiStreamResponse` / `readAiStream`, `AiPhase`, the phase indicator) and stores `rawContent` as a string; 03 maps transport errors. 01 also adds the optional `prepareContext` of `openTourWindows` (`scripts/collaudo-finestre.mjs`), which this spec's guided tour reuses as is, and creates `e2e/ai-assistant.spec.ts` (user `createTestUser('assistente-json')`) and `src/components/recipe/extracted-recipe-preview.test.tsx`, and already shows «4 porzioni (presunte)» through a private constant `DEFAULT_SERVINGS_WHEN_MISSING` in `extracted-recipe-preview.tsx`; 02 creates `src/components/recipe/recipe-chat-input.test.tsx`, `src/app/api/chat-recipe/route.test.ts`, the `AiWaitStage` type and the page's and chat's `waitStage` state, deletes `cleanReply`, puts the family context in `system[1]` and leaves `existingRecipes` destructured and `recipeContext` in the user text block; 03 moves the nutrition fetch into `requestNutritionEstimate` and adds the fake Anthropic of the browser suite. This spec keeps the NDJSON protocol, the adapter and the error mapping as they are: it changes who holds the state of the assistant page, how a previewed recipe is enriched and saved, and what the chat client sends every turn. The few places where it edits a file of 01-03 are named in § 4 and § 11.

## 1. The problem today

All paths are under `src/`. Severities are the verified ones.

**G1-ai-chat-10** — `components/recipe/recipe-chat-input.tsx` `handleSend` :248-251; `app/api/chat-recipe/route.ts` POST :326-338; `app/(dashboard)/assistente-ai/page.tsx` :75. Medium.
The cookbook block is prefixed to the FIRST user message only (`const isFirstMessage = apiHistory.length === 0;` :249). The server keeps `conversationHistory.slice(-MAX_HISTORY_TURNS)` with `MAX_HISTORY_TURNS = 20` (route.ts:335-337): from the 12th exchange the history has 22 entries and `apiHistory[0]` falls out — the model silently loses «evita duplicati». `useRecipes({ enabled: isChatMode })` (page.tsx:75) returns `[]` while loading or on error; a first send in that window sends `buildExistingRecipesContext([]) === ''` (:208) and never again. The server branch `existingRecipes` (route.ts:298, :327-329) is dead: the client never sends the field, and two copies of `buildExistingRecipesContext` exist (route.ts:216-228 typed on `string[]`, recipe-chat-input.tsx:205-215 typed on `Ingredient[]`).

**G1-ai-chat-12** — `app/(dashboard)/assistente-ai/page.tsx` `handleModeSwitch` :130-136, tabs :487-519, ternary :545-565. Medium.
Any tab tap runs `setExtractedRecipes([])`, `setSavingStates(new Map())`, `setSavedStates(new Set())` with no guard — even a tap on the tab already active (`mode === inputMode` is not checked). The ternary unmounts `RecipeChatInput`, whose `messages`, `apiHistory`, `input`, `attachments` are plain `useState` (recipe-chat-input.tsx:109-116): back on «Chat AI» the conversation is empty.

**G1-ai-chat-18** — `components/recipe/recipe-chat-input.tsx` `handleSend` :229-246, unmount effect :130-134. Low.
On send the photos' object URLs move into `messages[].attachmentPreviews` (:242-244) and `setAttachments([])` (:232) empties `attachmentsRef`. The unmount cleanup revokes only `attachmentsRef.current` (:132). The sent blobs (resized JPEGs, `lib/utils/image-resize.ts:202`) are never revoked.

**G1-ai-extract-format-12** — `app/(dashboard)/assistente-ai/page.tsx` `handleSaveAll` :432-449; `components/recipe/extracted-recipe-preview.tsx` :45-59, :72-75. Medium.
Category and season edits live in the card's `useState` and reach the page only through the card's own `onSave` (:239). `handleSaveAll` re-reads `recipe.aiSuggestion?.categoryNames` and `aiSuggestion.season` (:442-443): remove «Dolci», add «Natale» on card 2, press «Salva Tutte» → Firestore gets «Dolci».

**G1-ai-extract-format-13** — page.tsx `handleSaveAll` :439-446, button :599-603. Medium.
The button has no `disabled`, `handleSaveAll` has no re-entry guard, and each run loops over its own frozen `savedStates`. A second tap while recipe 1 saves starts a second loop that writes recipes 1..4 again (`createRecipe` → `addDoc`, `lib/firebase/firestore.ts:44-58`): duplicates in `recipes`.

**G1-ai-extract-format-15** — page.tsx :71, :213, :245, :308, :384-388. Low.
Provenance is one page-level `currentSourceType`. Start a PDF, switch to «Chat AI», the PDF response lands in the list (:194), a chat turn sets `'chat'` (:213): the PDF recipes save as `{ type: 'manual', name: 'Generata con Chat AI' }`. `source` is shown nowhere (only metadata is wrong).

**G1-ai-save-path-5** — page.tsx `handleSaveRecipe` :413-416, `handleSaveAll` :448. Low.
`handleSaveRecipe` swallows errors and returns nothing; `handleSaveAll` always ends with `toast.success('Tutte le ricette sono state salvate!')`, after the per-recipe error toast. Trap: the `try` also covers `getUserCategories` (:411), which runs after a successful `createRecipe`.

**G1-ai-save-path-14** — page.tsx :362-369; extracted-recipe-preview.tsx `addCategory` :50-55; `lib/firebase/categories.ts` `createCategoryIfNotExists` :226-255. Medium.
`addCategory` dedupes with case-sensitive `selectedCategories.includes(name)` (:52): «Dolci» + «dolci» both pass. The page resolves names with `Promise.all` (:363-368): two parallel read-then-create calls create two categories, or return the same id twice → `categoryIds: ['X','X']`, counted twice by `ricette/page.tsx:106-107`. Same `Promise.all` in `lib/hooks/useMealPlanner.ts:630-632`.

**G1-ai-save-path-16** — extracted-recipe-preview.tsx :72-75, :157-214; page.tsx :443. Low.
The whole Categories/Seasons block renders only under `recipe.aiSuggestion &&` (:157). When `/api/suggest-category` fails the user cannot choose anything, and the save writes `seasons: ['tutte_stagioni']` (:74, :443), a value never shown.

**G1-ai-save-path-21** — page.tsx `enrichRecipesWithAI` :167, `handleSaveRecipe` :374; extracted-recipe-preview.tsx :117-122. Low.
`getAINutritionEstimateForRecipe` returns null without servings (recipe-parser.ts:631-633), the preview shows no servings, then the save writes `servings: recipe.servings || 4` (:374): 4 servings never shown, no estimate. After 01 the model must give servings (D41); the residual case stays here.

**G1-ai-save-path-23** — page.tsx `handleSaveRecipe` :371-397. Low.
The `ParsedRecipe` → document mapping is an inline object in a page component. No unit test, no E2E saves from the assistant (`e2e/auth-recipes.spec.ts` covers the form only).

**G3-g3-ai-error-transport-4** — page.tsx `enrichRecipesWithAI` :158-179, toast :195; recipe-parser.ts :589-592, :652-655. Medium.
2N fetches start at once (nested `Promise.all`), each failure becomes a silent `null`, the toast always says «Suggerimenti AI pronti!» (:195).

**G3-g3-ai-error-transport-5** — page.tsx :181-196, :209-220; recipe-chat-input.tsx :315-318, :326-327. Medium.
`setExtractedRecipes(await enrichRecipesWithAI(parsedRecipes))` (:194): nothing shows until the slowest of 2N calls ends. In chat `await onRecipesExtracted(...)` (:317) keeps `isSending` true, so textarea (:545), send (:557) and attach (:484) stay disabled after the reply is visible.

**G3-g3-ai-error-transport-8** — recipe-parser.ts `getAISuggestionForRecipe` :580, `getAINutritionEstimateForRecipe` :640. Low.
Each call runs `getFirebaseAuthHeader({ forceRefresh: true })` → `getIdToken(true)` (`lib/firebase/client-auth.ts:27`): 2N parallel STS refreshes and 2N token persistences per batch. Cost on re-reading the code: the 2N refreshes run in parallel, about one extra round trip per burst, not 2N sequential ones.

**G3-g3-chat-send-failure-loses-input-1** — recipe-chat-input.tsx `handleSend` :229-233, :319-325. Medium.
`setInput('')` and `setAttachments([])` run before any check; the catch only appends an error bubble. Network drop, 400, 422 refusal, 500 or a local validation error lose text and photos.

**G3-g3-chat-send-failure-loses-input-2** — recipe-chat-input.tsx :236-246, :294-300, :319-325. Medium.
The optimistic user bubble stays after a failure, but `setApiHistory` runs only on success (:296-300): the next turn is sent without it. Shown conversation ≠ sent conversation.

**G3-g3-chat-send-failure-loses-input-3** — recipe-chat-input.tsx :231-232, :263-266. Low.
`validateFamilyContextUsage` (local, synchronous) runs after the field is cleared. Text mode validates first (page.tsx:113-122, :299).

**G3-g3-unsaved-work-navigation-guard-3** — page.tsx :58-71, :194, :218; recipe-chat-input.tsx :109-116, :268-317. Medium.
Everything lives in component state. Leaving through the bottom nav unmounts the page: previews and chat are gone on return (:60). No `beforeunload`, no `AbortController`: a request in flight still runs, `processExtractedMarkdown` (:270) even launches the 2N enrichment calls for a page nobody sees.

**G3-g3-unsaved-work-navigation-guard-4** — page.tsx `handleFileSelected` :240-245, `handleTextSubmit` :303-308. Medium.
Both clear the list before the request; a failure (HTTP error, 422, no recipes) leaves unsaved recipes lost.

**G5-g5-g5-ai-save-state-keyed-by-index-1** — page.tsx :61-62, :404, :620, :625. Medium.
`savedStates` is a `Set<number>` of positions. A save in flight when the list resets lands `add(index)` on whatever recipe now sits there: it shows «Salvata», its button is disabled (extracted-recipe-preview.tsx:240), «Salva Tutte» skips it — never written.

**G5-g5-g5-ai-save-state-keyed-by-index-2** — page.tsx `handleSaveRecipe` :359, :417-421. Low.
The `finally` deletes `index` from `savingStates` unconditionally: an old save finishing late re-enables the button of a new save at the same index, and a second tap writes a duplicate.

---

## 2. Goal and acceptance criteria

Goal: the assistant page keeps each tab's work for the life of the document, saves exactly what the cards show, once, with an honest outcome, shows previews as soon as they exist, and the chat sends the cookbook every turn and never eats a failed message.

- **AC1** Switching tab, or leaving the page and coming back, keeps each tab's previews, selections, save states, chat messages, chat draft (text and photos), free-text draft, selected PDF and family toggle. Proof: E2E `should keep the previews and the chat after leaving the page and switching tab`; Jest `useAiAssistant > should keep entries when the active mode changes`.
- **AC2** Closing or reloading the document with unsaved work asks the browser's confirmation; with nothing unsaved it does not. Proof: E2E `should ask before closing the tab with an unsaved preview` (dialog type `beforeunload`); Jest `hasUnsavedAssistantWork` cases.
- **AC3** A new PDF/text extraction appends to that tab's list; a failed one leaves the list untouched. Proof: Jest `useAiAssistant > should append a second extraction and keep the list when one fails`.
- **AC4** «Salva Tutte» and every single save write the categories and seasons shown on the card. Proof: E2E `should save the categories and seasons edited in the card with «Salva Tutte»` (Firestore `categoryIds` resolves to «Natale» only, `seasons == ['inverno']`).
- **AC5** Any number of taps on «Salva Tutte» or «Salva Ricetta» writes each recipe once and ends with one summary toast. Proof: same E2E (count of `recipes` with the decoy title == 1); Jest `useAiAssistant > should write each entry once under a double «Salva Tutte»` (one `createRecipe` per entry, exactly one summary toast).
- **AC6** The end of «Salva Tutte» says success only when all saved; otherwise «Salvate N su M: riprova le altre.» and the failed cards stay savable. Proof: Jest `saveAllOutcomeMessage`; Jest store test with one rejected `createRecipe`.
- **AC7** Save state is keyed by a stable entry id and the entry's own `saveStatus` is its lock: a save finishing after its list was cleared marks nothing else and re-enables nothing else. Proof: Jest `useAiAssistant > should not mark a new entry when an old save ends after the list was cleared`.
- **AC8** Each saved recipe carries its own provenance (`pdf` / text / chat) whatever tab is active when it is saved or when its response arrives. Proof: Jest `buildRecipeDataFromPreview` source cases; Jest `useAiAssistant > should land a PDF response in the PDF list after switching to chat`.
- **AC9** Category names are deduped case-insensitively in the card and before resolution, resolved one at a time, and `categoryIds` never repeats an id. Proof: Jest `normalizeCategoryNames`, `resolveCategoryIds` (max one call in flight, ids unique); E2E Firestore check (one «Natale» category).
- **AC10** Without a suggestion the card still offers categories and seasons, starts from none, and saving omits `seasons` and `categoryIds` (a recipe without season is legitimate: D65 counts it as «Tutte le stagioni» in every filter, 17 implements the filter). Proof: E2E `should offer categories and seasons when the suggestion fails`; component test `ExtractedRecipePreview`.
- **AC11** A recipe without servings shows «4 porzioni (presunte)», is estimated with 4 and saved with 4, through one function (`effectiveServings`) for preview, estimate and save. Proof: 01's cases in `extracted-recipe-preview.test.tsx` and 01's E2E «should announce a truncated answer and fall back to presumed servings» (`servings === 4`) stay green on the new code; Jest store test `should estimate a recipe without servings with four`.
- **AC12** Previews appear as soon as the extraction or chat result arrives; enrichment runs at most 3 recipes at a time across every tab and batch of the document, with one forced token refresh per batch; the chat input is usable as soon as the reply arrives. Proof: Jest store tests (entries present while enrichment fetches are pending; `pendingTurnId === null`; two batches started together never have more than 6 enrichment fetches in flight; one `getFirebaseAuthHeader({ forceRefresh: true })` per batch); Jest `createLimiter`.
- **AC13** After an enrichment batch the toast is a success only when every recipe got both answers; otherwise it says how many are complete. Proof: Jest `enrichmentOutcomeMessage`.
- **AC14** A failed chat send (network, HTTP error, stream error, family validation) puts text and photos back in the field, removes the user bubble, shows the error as a warning above the field, and adds nothing to the history; family validation fails before anything is cleared or sent; while a turn is in flight the field, «Allega» and «Invia» are disabled and the store refuses draft edits. Proof: E2E `should give back text and photos when a chat send fails`; Jest `failChatTurn`, store test for the family case (no fetch).
- **AC15** Every chat turn sends the cookbook summary (snapshot taken at the first turn sent with a ready cookbook) and the route puts it in the last system block; the user message carries no cookbook prefix; send waits for the recipes query; a turn sent while the query is in error carries no cookbook and leaves the snapshot empty, so the first turn after the query recovers takes it. Proof: E2E (intercepted body of turn 1 and turn 2: `message` without «RICETTARIO», `existingRecipes` with the seeded decoy); E2E `e2e/ai-routes.spec.ts` `should pass the cookbook to the model on a chat turn` (fake Anthropic hit count); Jest route test (cookbook block on a turn with 22 history entries, after the family block; none with an empty cookbook); Jest store test `should take the cookbook snapshot once the recipes query recovers`.
- **AC16** Chat object URLs are revoked when the conversation is dropped («Nuova conversazione», user change, sign-out), never while a bubble or the draft shows them. Proof: Jest store test (`URL.revokeObjectURL` called with every URL of messages and draft on reset, not on failure).
- **AC17** Another user signing in on the same document sees an empty assistant. Proof: Jest store test (auth callback with a different uid resets); guided phase B.
- **AC18** (D68) «Logout», from any page of the app, with unsaved assistant work in any tab asks `ConfirmDialog` first («Uscire dall'account?»); «Annulla» keeps the session and the work; with nothing unsaved it signs out at once. Proof: E2E `should ask before signing out with an unsaved preview` (after «Annulla» the preview saves: one Firestore doc); Jest `header.test.tsx` cases `should ask before signing out with unsaved assistant work`, `should keep the session when the sign-out is cancelled` and `should sign out at once with nothing unsaved`; Jest store test `should report unsaved work of every tab to the header until it is saved`.
- **AC19** The test account keeps today's guards: PDF and text actions return with today's toasts, the chat stays disabled. Proof: Jest store test `should not call fetch for the test account`.

---

## 3. Decisions

Owner (2026-12-10):
- **D31** — «Resta tutto finché non chiudo»: each tab keeps its state while moving around the app; lost only closing/reloading, with confirmation if something is unsaved.
- **D32** — failed chat send: «Testo e foto tornano nel campo»; the error is a warning, not a bubble.
- **D33** — new extraction with unsaved recipes: «Le nuove si aggiungono».
- **D41** — missing servings: «facciamo in modo che questo caso non capiti se possibile» (01 makes servings required in the model output); residual fallback, adopted by the planner: preview «4 porzioni (presunte)».
- **D2** — «ciò che importa è la qualità»: the concurrency cap below is about reliability (429 bursts), not cost.
- **D65** — a recipe without season counts as «Tutte le stagioni» under every season filter. Here this means the assistant saves no `seasons` when none was chosen (adopted 7) and the recipe is still found under every season; the filter itself is 17's (`recipeMatchesSeasonFilter`, `src/lib/utils/recipe-seasons.ts`).
- **D68** — signing out with unsaved previews or an unsaved chat in the AI assistant asks for confirmation (shared `ConfirmDialog`, Italian text in the register of the page's own «Svuota elenco» / «Nuova conversazione» dialogs).

Earlier decisions overturned (2026-12-10): by D31/D33, the code comment «Reset is intentional» (page.tsx:124-129) and the docblock «PDF/text modes replace on each submission» (page.tsx:47-48); by D68, today's behaviour of «Logout» (header.tsx:52 `onClick={signOut}`, the page state lost without asking). The docblock «existing recipes context is injected only on the first message» (recipe-chat-input.tsx:33-34) is overturned by this spec's adopted choice 8.

Adopted, reversible (each with its reason):
1. **Module-level store, no new dependency, no sessionStorage.** `useSyncExternalStore` (React 18) over a module singleton survives client navigation and dies with the document — exactly D31. sessionStorage would survive a reload, which D31 does not ask for, and cannot hold object URLs or `File`.
2. **One preview list per tab.** D31 says each tab keeps its own state; it also fixes provenance by construction (a late PDF response lands in the PDF list).
3. **Entries keyed by `entryId` (uuid) generated when a recipe enters a list.** Fixes the index-keyed state; React `key` too.
4. **Enrichment: one module-level limiter of 3 recipes (≤ 6 requests) shared by every batch of every tab, one forced token per batch, 90 s client timeout per call counted from the moment the call starts.** A per-batch cap would let two PDFs and a chat reply run 18 requests together; a shared limiter keeps the whole document under typical request-rate bursts. One token per batch keeps the AGENTS.md §7 refresh rule (fresh token per request burst); the timeout bounds how long a card stays «Suggerimenti in arrivo…».
5. **A card cannot be saved while its own enrichment is pending** (button «Suggerimenti in arrivo…»); «Salva Tutte» is disabled while any card of the tab is pending. Saving before the estimate would store a recipe without kcal and without the suggested categories.
6. **All assistant saves go through one serial queue (`createLimiter(1)`), and the entry's `saveStatus` is the lock**: `saveEntry` moves the entry to `saving` synchronously, before any `await`, and `isEntrySavable` requires `idle`, so no separate lock set exists. Category names are resolved one at a time. Removes the read-then-create race inside the app; a race with another device remains (accepted, no deterministic category id). While an entry is `saving`, its selectors are disabled and `editSelection` returns it unchanged: the document written is the one shown at the tap.
7. **No suggestion → seasons `[]`, categories `[]`**, like a new recipe in the form (`recipe-form.tsx:107-111`). The planner treats no season as year-round (`meal-plan-shuffle.ts:119-122`) and, by D65, so do the list filters once 17 lands: writing `['tutte_stagioni']` for a choice the user never made is not needed.
8. **Cookbook every turn, in the system prompt, as the last text block (after 02's prompt and family blocks); snapshot per conversation; most recent 200 recipes, 5 ingredients each.** In the system prompt it is outside the 20-message window and inside the cached prefix; the snapshot keeps that prefix stable (recipes saved from the chat are already in the history).
9. **Chat send disabled while the recipes query loads; on query error the send proceeds without cookbook and a warning says so.** The cookbook is context, not a precondition. The component passes `null` (not `[]`) when the query is in error; the snapshot is taken only from a ready cookbook (`[]` included), so a turn sent during the error leaves it `null` and the next turn after recovery takes it.
10. **«Svuota elenco» (PDF/text) and «Nuova conversazione» (chat)**, with `ConfirmDialog` when unsaved recipes or messages would be dropped. With D31 nothing else empties a tab before a reload.
11. **Unsaved work** = a request in flight, a card not saved, a chat with messages or a non-empty chat draft, or free text typed and not yet submitted. The native `beforeunload` prompt is browser-imposed: a documented exception to «never `confirm()`», the same one 15 notes for the form.
12. **Failed send → `StatusBanner` warning «Messaggio non inviato» above the field**, closed by «Chiudi» or by the next send.
13. **D68's dialog reads one selector, and the store reset follows the auth state.** The header's «Logout» is the app's only sign-out control (`header.tsx:52`; § 4.5), and it asks only when `useAiAssistantHasUnsavedWork()` is true — the same `hasUnsavedAssistantWork` that drives `beforeunload`, over all three tabs. Texts: «Uscire dall'account?» / «Le ricette generate e la conversazione non salvate dell'Assistente AI verranno eliminate.», confirm «Esci», cancel «Annulla». After the sign-out, or on any other uid change seen by `onAuthStateChanged` (a session ended elsewhere), the store resets and revokes the chat URLs; results of requests started by the previous user are dropped (generation counter). A uid change the user did not ask for resets without asking: nothing can be saved for a user who is no longer signed in.
14. **The guided tour serves mocked AI responses through 01's `prepareContext` option of `openTourWindows`** (`context.route` installed before the first page): no real AI call and no cost for a state-management spec; `scripts/collaudo-finestre.mjs` is not touched.
15. **Toasts:** single save keeps «"…" salvata con successo!»; during «Salva Tutte» only failures toast per recipe, then one summary toast. `sendChat` keeps 02's toast for recipes the adapter dropped (`result.dropped > 0`); `extractPdf`/`formatText` keep 01's truncation toast.
16. **02's client stage `'enriching'` is removed** from `AiWaitStage`, the three label sets and `STAGE_ICONS`: previews now appear before enrichment and the waiting indicator is gone by then (PDF/text: `busy` is false; chat: the turn is complete), so no screen can show it. Each card says «Suggerimenti AI in arrivo…» instead.
17. **The test-account guard moves into the store unchanged**: `AiAssistantContext.isTestAccount`; `extractPdf`/`formatText` return with today's toasts (page.tsx:235-238, :294-297), `sendChat` returns silently (the chat is disabled for that account, page.tsx:559). 14 replaces the literal on the server side.

---

## 4. The solution

### 4.1 Schema and data

No Firestore change: no new field, rule or index. The saved document is the same as today's (`page.tsx:371-397`) except: `seasons` is omitted instead of `['tutte_stagioni']` when nothing was chosen (a legitimate document: D65 reads it as «Tutte le stagioni», as a form recipe saved without season already is); `categoryIds` never repeats; `servings` is the number the preview showed. No migration: documents with repeated ids are tolerated (read-side dedupe → heir 17).

Request body of `POST /api/chat-recipe`: `existingRecipes: CookbookSummaryEntry[]` on EVERY turn (today never sent). `message` no longer carries the «RICETTARIO…» prefix. A tab open across the deploy keeps running the old client: it puts the prefix in its first message and never sends `existingRecipes`, so the route adds no block; a reload starts a fresh conversation on the new client (the store dies with the document).

### 4.2 Pure modules (new; prototyped)

Prototype run of the planning session (2026-12-10; its scripts are not in the repo, the three files they ran are below in full): `run.mjs` transpiled the three files with the repo's `typescript` and ran 18 checks, including a simulated store (double «Salva Tutte», failure count, late save after a list reset), two batches sharing one limiter (peak 3, call order kept, a failure frees its slot) and the two mutations of § 6 (without the `savingAll` guard a double tap writes once and toasts twice; without the `idle` condition of `isEntrySavable` two `saveEntry` calls write the same recipe twice). Run: `node run.mjs` → `18 checks passed`. Type-check: `tsc -p tsconfig.json` (strict, `@/*` mapped to the repo's `src`) → no error in the three files (the only errors are `process` in `src/lib/firebase/config.ts`, pulled in transitively with `types: []`).

#### `src/lib/utils/ai-assistant-state.ts` (new)

```ts
import type { ParsedRecipe, RecipeNutritionEstimate } from '@/lib/utils/recipe-parser';
import type { AISuggestion, Recipe, Season } from '@/types';

/**
 * Pure state of the AI assistant page: the preview lists (one per input mode), the chat
 * turn bookkeeping and the mapping from a previewed recipe to the saved document.
 *
 * Everything is keyed by a stable `entryId` generated when a recipe enters a list, never
 * by its position: a save that finishes after the list changed must land on the recipe
 * it started from, or nowhere.
 */

export type AssistantMode = 'pdf' | 'text' | 'chat';

/** Outcome of one enrichment call for one previewed recipe. */
export type EnrichmentStatus = 'pending' | 'done' | 'failed';

export type PreviewSaveStatus = 'idle' | 'saving' | 'saved';

export interface PreviewEntry {
  /** Stable key for the whole life of the entry: React key, save lock, late results. */
  entryId: string;
  /** Where the recipe came from; decides `Recipe.source` on save. */
  source: AssistantMode;
  recipe: ParsedRecipe;
  /** What the card shows and what any save writes (single or «Salva Tutte»). */
  categoryNames: string[];
  seasons: Season[];
  /** True once the user touched categories or seasons: a late suggestion must not overwrite them. */
  selectionEdited: boolean;
  suggestion: EnrichmentStatus;
  nutrition: EnrichmentStatus;
  saveStatus: PreviewSaveStatus;
  savedRecipeId: string | null;
}

/** Servings assumed when a recipe still arrives without them (the app-wide `|| 4`). */
export const PRESUMED_SERVINGS = 4;

/**
 * The servings a previewed recipe is shown, estimated and saved with.
 *
 * `presumed` is true when the recipe had none: the preview must say so, because the saved
 * document will carry the number anyway.
 */
export function effectiveServings(recipe: Pick<ParsedRecipe, 'servings'>): { servings: number; presumed: boolean } {
  const servings = recipe.servings;
  if (typeof servings === 'number' && Number.isFinite(servings) && servings >= 1) {
    return { servings: Math.round(servings), presumed: false };
  }
  return { servings: PRESUMED_SERVINGS, presumed: true };
}

/**
 * Trims, drops empties and removes case-insensitive duplicates, keeping the first spelling.
 * «Dolci» suggested by the AI and «dolci» typed by the user are one category.
 */
export function normalizeCategoryNames(names: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of names) {
    const name = raw.trim();
    if (!name) continue;
    const key = name.toLocaleLowerCase('it-IT');
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(name);
  }
  return result;
}

/** New entries for freshly delivered recipes: enrichment pending, nothing selected yet. */
export function createPreviewEntries(
  recipes: readonly ParsedRecipe[],
  source: AssistantMode,
  newId: () => string
): PreviewEntry[] {
  return recipes.map((recipe) => ({
    entryId: newId(),
    source,
    recipe,
    categoryNames: [],
    seasons: [],
    selectionEdited: false,
    suggestion: 'pending',
    nutrition: 'pending',
    saveStatus: 'idle',
    savedRecipeId: null,
  }));
}

/**
 * Replaces one entry through `update`. An unknown id returns the SAME array: a late
 * result for an entry that is gone changes nothing and re-renders nothing.
 */
export function updateEntry(
  entries: readonly PreviewEntry[],
  entryId: string,
  update: (entry: PreviewEntry) => PreviewEntry
): PreviewEntry[] {
  const index = entries.findIndex((entry) => entry.entryId === entryId);
  if (index === -1) return entries as PreviewEntry[];
  const next = entries.slice();
  next[index] = update(entries[index]);
  return next;
}

/** Applies the category/season suggestion, or records that it failed. */
export function applySuggestion(entry: PreviewEntry, suggestion: AISuggestion | null): PreviewEntry {
  if (!suggestion) return { ...entry, suggestion: 'failed' };
  const recipe = { ...entry.recipe, aiSuggestion: suggestion };
  if (entry.selectionEdited) return { ...entry, recipe, suggestion: 'done' };
  return {
    ...entry,
    recipe,
    suggestion: 'done',
    categoryNames: normalizeCategoryNames(suggestion.categoryNames),
    seasons: suggestion.season ? [suggestion.season] : [],
  };
}

/** Applies the nutrition estimate field by field; a null field is never written. */
export function applyNutrition(entry: PreviewEntry, estimate: RecipeNutritionEstimate | null): PreviewEntry {
  if (!estimate) return { ...entry, nutrition: 'failed' };
  const recipe: ParsedRecipe = { ...entry.recipe };
  if (estimate.caloriesPerServing != null) recipe.caloriesPerServing = estimate.caloriesPerServing;
  if (estimate.servingWeightGrams != null) recipe.servingWeightGrams = estimate.servingWeightGrams;
  if (estimate.macrosPerServing != null) recipe.macrosPerServing = estimate.macrosPerServing;
  return { ...entry, recipe, nutrition: 'done' };
}

/**
 * The user's own choice of categories and/or seasons; from now on a suggestion only annotates.
 * Refused (same entry back) once a save started: what is written is what was shown at the tap.
 */
export function editSelection(
  entry: PreviewEntry,
  patch: { categoryNames?: string[]; seasons?: Season[] }
): PreviewEntry {
  if (entry.saveStatus !== 'idle') return entry;
  return {
    ...entry,
    selectionEdited: true,
    ...(patch.categoryNames ? { categoryNames: normalizeCategoryNames(patch.categoryNames) } : {}),
    ...(patch.seasons ? { seasons: [...patch.seasons] } : {}),
  };
}

/** A save may start only when nothing about the entry is still moving. */
export function isEntrySavable(entry: PreviewEntry): boolean {
  return entry.saveStatus === 'idle' && entry.suggestion !== 'pending' && entry.nutrition !== 'pending';
}

export function countUnsaved(entries: readonly PreviewEntry[]): number {
  return entries.filter((entry) => entry.saveStatus !== 'saved').length;
}

export function hasPendingEnrichment(entries: readonly PreviewEntry[]): boolean {
  return entries.some((entry) => entry.suggestion === 'pending' || entry.nutrition === 'pending');
}

/** Toast after an enrichment batch: success only when every recipe got both answers. */
export function enrichmentOutcomeMessage(entries: readonly PreviewEntry[]): { kind: 'success' | 'warning'; message: string } {
  const total = entries.length;
  const incomplete = entries.filter((entry) => entry.suggestion === 'failed' || entry.nutrition === 'failed').length;
  if (incomplete === 0) return { kind: 'success', message: 'Suggerimenti AI pronti!' };
  const complete = total - incomplete;
  if (complete === 0) {
    return { kind: 'warning', message: 'Suggerimenti AI non disponibili: scegli tu categorie e stagioni.' };
  }
  return {
    kind: 'warning',
    message: `Suggerimenti AI pronti per ${complete} ${complete === 1 ? 'ricetta' : 'ricette'} su ${total}: completa le altre a mano.`,
  };
}

/** Toast at the end of «Salva Tutte»: never a success when something failed. */
export function saveAllOutcomeMessage(outcomes: readonly ('saved' | 'failed' | 'skipped')[]): { kind: 'success' | 'error'; message: string } | null {
  const saved = outcomes.filter((outcome) => outcome === 'saved').length;
  const failed = outcomes.filter((outcome) => outcome === 'failed').length;
  if (saved === 0 && failed === 0) return null;
  if (failed === 0) {
    return { kind: 'success', message: saved === 1 ? '1 ricetta salvata.' : `${saved} ricette salvate.` };
  }
  if (saved === 0) return { kind: 'error', message: 'Nessuna ricetta salvata: riprova.' };
  return { kind: 'error', message: `Salvate ${saved} su ${saved + failed}: riprova le altre.` };
}

const SOURCE_BY_MODE: Record<AssistantMode, NonNullable<Recipe['source']>> = {
  pdf: { type: 'pdf', name: 'Estratto da PDF con AI' },
  chat: { type: 'manual', name: 'Generata con Chat AI' },
  text: { type: 'manual', name: 'Formattata con AI da testo' },
};

/**
 * The Firestore document for a previewed recipe. Pure: no undefined anywhere, optional
 * fields omitted when empty, servings always the number the preview showed.
 */
export function buildRecipeDataFromPreview(
  entry: PreviewEntry,
  categoryIds: readonly string[]
): Omit<Recipe, 'id' | 'userId' | 'createdAt' | 'updatedAt'> {
  const { recipe } = entry;
  const prepTime = recipe.prepTime || 0;
  const cookTime = recipe.cookTime || 0;
  const uniqueCategoryIds = Array.from(new Set(categoryIds.filter(Boolean)));
  return {
    title: recipe.title,
    description: '',
    servings: effectiveServings(recipe).servings,
    prepTime,
    cookTime,
    totalTime: prepTime + cookTime,
    ingredients: recipe.ingredients,
    steps: recipe.steps,
    aiSuggested: recipe.aiSuggestion ? true : false,
    difficulty: 'media',
    tags: [],
    techniqueIds: [],
    source: { ...SOURCE_BY_MODE[entry.source] },
    notes: recipe.notes || '',
    images: [],
    ...(uniqueCategoryIds.length > 0 ? { categoryIds: uniqueCategoryIds } : {}),
    ...(entry.seasons.length > 0 ? { seasons: [...entry.seasons] } : {}),
    ...(recipe.caloriesPerServing ? { caloriesPerServing: recipe.caloriesPerServing } : {}),
    ...(recipe.servingWeightGrams != null ? { servingWeightGrams: recipe.servingWeightGrams } : {}),
    ...(recipe.macrosPerServing != null ? { macrosPerServing: recipe.macrosPerServing } : {}),
  };
}

// ---------------------------------------------------------------------------
// Chat turns
// ---------------------------------------------------------------------------

export interface ChatAttachment {
  previewUrl: string;
}

export interface ChatSourceLink {
  title: string;
  url: string;
}

export interface ChatBubble<A extends ChatAttachment = ChatAttachment> {
  role: 'user' | 'assistant';
  content: string;
  hasRecipes: boolean;
  /** Set on the optimistic user bubble until its turn succeeds or fails. */
  turnId: string | null;
  attachments: A[];
  sources: ChatSourceLink[];
}

export interface ChatHistoryEntry {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatTurnState<A extends ChatAttachment = ChatAttachment> {
  messages: ChatBubble<A>[];
  apiHistory: ChatHistoryEntry[];
  draftText: string;
  draftAttachments: A[];
  pendingTurnId: string | null;
  /** Shown as a warning above the field, never as a bubble. */
  sendError: string | null;
}

export function emptyChatTurnState<A extends ChatAttachment = ChatAttachment>(): ChatTurnState<A> {
  return { messages: [], apiHistory: [], draftText: '', draftAttachments: [], pendingTurnId: null, sendError: null };
}

/**
 * Moves the draft into an optimistic user bubble. Returns null when there is nothing to
 * send or a turn is already in flight.
 */
export function beginChatTurn<A extends ChatAttachment>(
  state: ChatTurnState<A>,
  turnId: string
): { state: ChatTurnState<A>; text: string; attachments: A[] } | null {
  const text = state.draftText.trim();
  if (state.pendingTurnId || (!text && state.draftAttachments.length === 0)) return null;
  const attachments = state.draftAttachments;
  return {
    text,
    attachments,
    state: {
      ...state,
      messages: [...state.messages, { role: 'user', content: text, hasRecipes: false, turnId, attachments, sources: [] }],
      draftText: '',
      draftAttachments: [],
      pendingTurnId: turnId,
      sendError: null,
    },
  };
}

/** The turn reached the model: its bubble becomes permanent and both sides enter the history. */
export function completeChatTurn<A extends ChatAttachment>(
  state: ChatTurnState<A>,
  turnId: string,
  result: { userHistoryContent: string; assistantRaw: string; reply: string; hasRecipes: boolean; sources: ChatSourceLink[] }
): ChatTurnState<A> {
  if (state.pendingTurnId !== turnId) return state;
  return {
    ...state,
    pendingTurnId: null,
    messages: [
      ...state.messages.map((message) => (message.turnId === turnId ? { ...message, turnId: null } : message)),
      { role: 'assistant', content: result.reply, hasRecipes: result.hasRecipes, turnId: null, attachments: [], sources: result.sources },
    ],
    apiHistory: [
      ...state.apiHistory,
      { role: 'user', content: result.userHistoryContent },
      { role: 'assistant', content: result.assistantRaw },
    ],
  };
}

/**
 * The turn never reached the model: its bubble goes away, text and photos go back into
 * the field, the error becomes a warning. Nothing is dropped: the store refuses draft
 * edits while a turn is in flight, so the draft is empty here; if it is not, the failed
 * text comes first and both sets of photos stay, so no object URL is orphaned.
 */
export function failChatTurn<A extends ChatAttachment>(
  state: ChatTurnState<A>,
  turnId: string,
  message: string
): ChatTurnState<A> {
  if (state.pendingTurnId !== turnId) return state;
  const failed = state.messages.find((bubble) => bubble.turnId === turnId);
  const messages = state.messages.filter((bubble) => bubble.turnId !== turnId);
  const base = { ...state, messages, pendingTurnId: null, sendError: message };
  if (!failed) return base;
  const draft = state.draftText.trim();
  return {
    ...base,
    draftText: draft ? `${failed.content}\n${draft}` : failed.content,
    draftAttachments: [...failed.attachments, ...state.draftAttachments],
  };
}

/** Every object URL the chat still owns: revoke them all when the conversation is dropped. */
export function collectChatObjectUrls(state: ChatTurnState): string[] {
  return [
    ...state.messages.flatMap((message) => message.attachments.map((attachment) => attachment.previewUrl)),
    ...state.draftAttachments.map((attachment) => attachment.previewUrl),
  ];
}

// ---------------------------------------------------------------------------
// Unsaved work
// ---------------------------------------------------------------------------

export interface UnsavedWorkInput {
  entriesByMode: Record<AssistantMode, readonly PreviewEntry[]>;
  busyModes: readonly AssistantMode[];
  /** Free text typed in «Testo libero» and not yet submitted. */
  textDraftPending: boolean;
  chat: Pick<ChatTurnState, 'messages' | 'draftText' | 'draftAttachments'>;
}

/** True when closing or reloading the document would lose something: the browser must ask. */
export function hasUnsavedAssistantWork(input: UnsavedWorkInput): boolean {
  if (input.busyModes.length > 0 || input.textDraftPending) return true;
  const modes: AssistantMode[] = ['pdf', 'text', 'chat'];
  if (modes.some((mode) => countUnsaved(input.entriesByMode[mode]) > 0)) return true;
  return input.chat.messages.length > 0 || input.chat.draftText.trim().length > 0 || input.chat.draftAttachments.length > 0;
}
```

#### `src/lib/utils/cookbook-context.ts` (new)

```ts
import type { Recipe } from '@/types';

/**
 * The user's cookbook as the chat model sees it: one short line per recipe, sent with
 * EVERY turn and placed in the system prompt, so it survives the history window and stays
 * in the cached prefix.
 */
export interface CookbookSummaryEntry {
  title: string;
  ingredients: string[];
  seasons: string[];
}

/** Most recent recipes first (getUserRecipes orders by createdAt desc). */
export const COOKBOOK_CONTEXT_MAX_RECIPES = 200;
export const COOKBOOK_CONTEXT_MAX_INGREDIENTS = 5;
export const COOKBOOK_CONTEXT_MAX_TITLE_CHARS = 120;
export const COOKBOOK_CONTEXT_MAX_INGREDIENT_CHARS = 60;

function clip(value: string, max: number): string {
  const trimmed = value.trim();
  return trimmed.length > max ? trimmed.slice(0, max).trimEnd() : trimmed;
}

/** Client side: the cookbook summary sent in the request body. */
export function summarizeCookbook(
  recipes: readonly Pick<Recipe, 'title' | 'ingredients' | 'seasons' | 'season'>[],
  maxRecipes: number = COOKBOOK_CONTEXT_MAX_RECIPES
): CookbookSummaryEntry[] {
  return recipes
    .filter((recipe) => typeof recipe.title === 'string' && recipe.title.trim().length > 0)
    .slice(0, maxRecipes)
    .map((recipe) => ({
      title: clip(recipe.title, COOKBOOK_CONTEXT_MAX_TITLE_CHARS),
      ingredients: (recipe.ingredients ?? [])
        .map((ingredient) => clip(ingredient?.name ?? '', COOKBOOK_CONTEXT_MAX_INGREDIENT_CHARS))
        .filter(Boolean)
        .slice(0, COOKBOOK_CONTEXT_MAX_INGREDIENTS),
      seasons: recipe.seasons?.length ? [...recipe.seasons] : recipe.season ? [recipe.season] : [],
    }));
}

/**
 * Server side: the body is untrusted, so keep only well-typed entries, within the same
 * caps the client applies.
 */
export function sanitizeCookbookSummary(raw: unknown): CookbookSummaryEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: CookbookSummaryEntry[] = [];
  for (const item of raw) {
    if (entries.length >= COOKBOOK_CONTEXT_MAX_RECIPES) break;
    if (!item || typeof item !== 'object') continue;
    const { title, ingredients, seasons } = item as Record<string, unknown>;
    if (typeof title !== 'string' || !title.trim()) continue;
    entries.push({
      title: clip(title, COOKBOOK_CONTEXT_MAX_TITLE_CHARS),
      ingredients: Array.isArray(ingredients)
        ? ingredients
            .filter((name): name is string => typeof name === 'string')
            .map((name) => clip(name, COOKBOOK_CONTEXT_MAX_INGREDIENT_CHARS))
            .filter(Boolean)
            .slice(0, COOKBOOK_CONTEXT_MAX_INGREDIENTS)
        : [],
      seasons: Array.isArray(seasons)
        ? seasons.filter((season): season is string => typeof season === 'string' && season.length <= 20).slice(0, 5)
        : [],
    });
  }
  return entries;
}

/** The system-prompt block. Empty cookbook → empty string, and the route adds no block. */
export function buildCookbookContext(entries: readonly CookbookSummaryEntry[]): string {
  if (entries.length === 0) return '';
  const lines = entries.map((entry) => {
    const seasons = entry.seasons.length > 0 ? entry.seasons.join(', ') : 'tutte le stagioni';
    const ingredients = entry.ingredients.join(', ');
    return `- ${entry.title} (${seasons})${ingredients ? ` — ingredienti principali: ${ingredients}` : ''}`;
  });
  return `RICETTARIO ESISTENTE DELL'UTENTE (considera queste ricette per suggerire qualcosa di originale o complementare — evita duplicati diretti):\n${lines.join('\n')}`;
}
```

#### `src/lib/utils/concurrency.ts` (new)

```ts
/**
 * A limiter shared by every caller that holds it: at most `limit` tasks run at once, the
 * others wait in call order. A failed task frees its slot like a successful one and does
 * not stop the tasks queued after it. `createLimiter(1)` is a serial queue.
 */
export function createLimiter(limit: number): <T>(task: () => Promise<T>) => Promise<T> {
  const size = Math.max(1, Math.floor(limit));
  let active = 0;
  const waiting: (() => void)[] = [];
  const release = () => {
    active -= 1;
    const next = waiting.shift();
    if (next) next();
  };
  return <T>(task: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const start = () => {
        active += 1;
        let run: Promise<T>;
        try {
          run = Promise.resolve(task());
        } catch (error) {
          run = Promise.reject(error);
        }
        run.then(resolve, reject).finally(release);
      };
      if (active < size) start();
      else waiting.push(start);
    });
}
```

### 4.3 Data layer

**`src/lib/utils/recipe-parser.ts`** — the enrichment helpers take an optional last argument; without it every caller behaves as after 03.
```ts
/** Lets a caller that fires a burst reuse one fresh token and bound each call. */
export interface AiRequestOptions { authHeader?: Record<string, string>; signal?: AbortSignal }
export async function getAISuggestionForRecipe(recipeTitle: string, ingredients: Ingredient[], userCategories: { name: string }[], options?: AiRequestOptions): Promise<AISuggestion | null>
export async function requestNutritionEstimate(recipeTitle: string, ingredients: Ingredient[], servings: number, options?: AiRequestOptions): Promise<RecipeNutritionEstimate>
export async function getAINutritionEstimateForRecipe(recipeTitle: string, ingredients: Ingredient[], servings: number | undefined, options?: AiRequestOptions): Promise<RecipeNutritionEstimate | null>
```
- `getAISuggestionForRecipe` (today :568-600, unchanged by 03): headers `...(options?.authHeader ?? await getFirebaseAuthHeader({ forceRefresh: true }))`, `signal: options?.signal` on its `fetch`; an abort lands in the existing `catch` → `null`.
- `requestNutritionEstimate` (03's, which holds the nutrition `fetch`): same two changes on its `fetch`; an abort rejects like any rejected `fetch` (03 maps it to `AiStreamError(AI_NETWORK_ERROR)`).
- `getAINutritionEstimateForRecipe` (03's silent wrapper): forwards `options` to `requestNutritionEstimate`; its servings guard and `.catch(() => null)` stay, so an abort → `null`.

**`src/lib/firebase/categories.ts`** — new helper next to `createCategoryIfNotExists` (:226):
```ts
/**
 * Resolves category names to ids one at a time (never in parallel: createCategoryIfNotExists
 * reads then creates), after a case-insensitive dedupe; the result has no repeated id.
 */
export async function resolveCategoryIds(
  userId: string,
  names: readonly string[],
  resolveOne: (userId: string, name: string) => Promise<string> = createCategoryIfNotExists
): Promise<string[]> {
  const ids: string[] = [];
  for (const name of normalizeCategoryNames(names)) {
    const id = await resolveOne(userId, name);
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}
```
`normalizeCategoryNames` imported from `ai-assistant-state.ts`. The JSDoc of `createCategoryIfNotExists` (:219-220 «This idempotent function prevents duplicate categories») gains «only when calls do not overlap: use resolveCategoryIds». `lib/hooks/useMealPlanner.ts:630-632` replaces its `Promise.all` with `await resolveCategoryIds(user.uid, categoryNames)`. The comments at `app/api/suggest-category/route.ts:75-76` and `types/index.ts:366-367` are rewritten the same way.

### 4.4 Store — `src/lib/hooks/useAiAssistant.ts` (new, client)

Module singleton read through `useSyncExternalStore(aiAssistantStore.subscribe, aiAssistantStore.getState, getServerState)`. `getServerState` returns one frozen initial state (`activeMode: 'pdf'`, empty lists, `uid: null`), so the server render of the client page and the first client render agree; the real state appears after hydration. `onAuthStateChanged` and the `beforeunload` listener are registered only when `typeof window !== 'undefined'`. Final shape:

```ts
export interface ModeState {
  entries: PreviewEntry[];
  busy: boolean;                 // a request of this tab is in flight
  phase: AiWaitStage;            // 02's type from '@/components/ui/ai-phase-indicator' (an alias of AiPhase once 'enriching' is removed); 'thinking' at every request start, then readAiStream's onPhase
  error: string | null;          // PDF/text banner
  savingAll: boolean;
  useFamilyContext: boolean;     // text and chat only
}
export interface AiAssistantState {
  uid: string | null;
  generation: number;            // bumped by every reset; late results of an older generation are dropped
  activeMode: AssistantMode;
  modes: Record<AssistantMode, ModeState>;
  pdfFile: File | null;
  textDraft: string;
  textDraftSubmitted: boolean;
  chat: ChatTurnState<ResizedImage> & {
    useWebSearch: boolean;
    isProcessingImages: boolean;
    cookbookSnapshot: CookbookSummaryEntry[] | null;
  };
}
export interface AiAssistantContext {
  uid: string;
  userCategoryNames: { name: string }[];
  familyProfile: FamilyProfile | null;
  queryClient: QueryClient;
  onCategoriesChanged: () => void;
  isTestAccount: boolean;
}
export interface AiAssistantActions {
  setActiveMode(mode: AssistantMode): void;                       // never clears anything
  setFamilyContext(mode: 'text' | 'chat', on: boolean): void;
  setPdfFile(file: File | null): void;
  setTextDraft(text: string): void;
  extractPdf(ctx: AiAssistantContext): Promise<void>;
  formatText(ctx: AiAssistantContext): Promise<void>;
  setChatDraftText(text: string): void;
  addChatAttachments(images: ResizedImage[]): void;
  removeChatAttachment(index: number): void;                      // revokes that URL
  setChatWebSearch(on: boolean): void;
  setChatProcessingImages(on: boolean): void;
  sendChat(ctx: AiAssistantContext, cookbook: CookbookSummaryEntry[] | null): Promise<void>;
  dismissChatError(): void;
  editEntrySelection(mode: AssistantMode, entryId: string, patch: { categoryNames?: string[]; seasons?: Season[] }): void;
  saveEntry(mode: AssistantMode, entryId: string, ctx: AiAssistantContext, opts?: { quiet?: boolean }): Promise<'saved' | 'failed' | 'skipped'>;
  saveAll(mode: AssistantMode, ctx: AiAssistantContext): Promise<void>;
  clearMode(mode: AssistantMode): void;                           // chat: messages, history, draft, snapshot, chat entries; revokes URLs
}
export const aiAssistantStore: { getState(): AiAssistantState; subscribe(listener: () => void): () => void; actions: AiAssistantActions };
export function useAiAssistant(): { state: AiAssistantState; actions: AiAssistantActions };
/** For the header's «Logout»: true while closing the session would lose assistant work. */
export function useAiAssistantHasUnsavedWork(): boolean;
export const ENRICHMENT_CONCURRENCY = 3;
export const ENRICHMENT_TIMEOUT_MS = 90_000;
```

Rules inside the module (each one is what fixes a defect):
- **Identity**: the first `subscribe` registers `onAuthStateChanged(auth, …)` (`auth` from `@/lib/firebase/config`); a uid different from `state.uid` (null included) → `reset(uid)`: revoke `collectChatObjectUrls(state.chat)`, fresh state, `generation + 1`. Every action starts with `if (ctx.uid !== state.uid) return` and captures `generation`; every commit after an `await` checks it. The header subscribes through `useAiAssistantHasUnsavedWork()` on every dashboard page, so the listener is in place from the first dashboard render and a sign-out resets the store even when the assistant page is not mounted.
- **Unload guard**: after every `setState`, `hasUnsavedAssistantWork({ entriesByMode, busyModes, textDraftPending: !!textDraft.trim() && !textDraftSubmitted, chat })` adds or removes one `beforeunload` listener (`event.preventDefault(); event.returnValue = ''`). `setTextDraft` sets `textDraftSubmitted = false`: a submitted text edited again counts as unsaved.
- **Dirty flag for the header** (D68): one private `selectUnsavedWorkInput(state): UnsavedWorkInput` (entries of the three modes, `busyModes` = the modes with `busy`, the text-draft rule above, `state.chat`) feeds both the unload guard and `useAiAssistantHasUnsavedWork()`, whose body is `return useSyncExternalStore(aiAssistantStore.subscribe, () => hasUnsavedAssistantWork(selectUnsavedWorkInput(aiAssistantStore.getState())), () => false);`. The snapshot is a boolean, so it is stable between renders; the server snapshot is `false` (no dialog in a server render). One function decides «unsaved» for the browser prompt and for «Logout»: they cannot disagree.
- **Extraction** (`extractPdf`, `formatText`): `ctx.isTestAccount` → today's toast and return; refuse if `modes[m].busy`; set `busy`, `phase = 'thinking'`, clear `error`; never touch `entries` before the result. `fetch` exactly as 02 leaves it, then `readAiStream(response, (phase) => setPhase(m, phase, generation))`. On result: zero recipes → error message (today's wording, page.tsx:270/:336); otherwise `appendEntries(m, createPreviewEntries(result.recipes, m, uuidv4))`, the «N ricette trovate» toast, 01's truncation toast if `result.truncated`, clear `pdfFile` / set `textDraftSubmitted = true`, `busy = false`, then `void enrichEntries(m, entries, ctx, generation)` — not awaited. On failure: `error` + `toast.error`, entries untouched. `formatText` runs `validateFamilyContextUsage` first (today's `validateFamilyToggle`, page.tsx:113-122).
- **Enrichment** (`enrichEntries`): one `getFirebaseAuthHeader({ forceRefresh: true })` per batch (failure → every entry `applySuggestion(null)` + `applyNutrition(null)`), then every entry goes through ONE module-level `const enrichmentLimiter = createLimiter(ENRICHMENT_CONCURRENCY)` shared by all batches and tabs (`Promise.all(entries.map((e) => enrichmentLimiter(() => enrichOne(e))))`): per entry, when its slot opens, `signal = AbortSignal.timeout(ENRICHMENT_TIMEOUT_MS)` and `Promise.all([getAISuggestionForRecipe(…, { authHeader, signal }), getAINutritionEstimateForRecipe(title, ingredients, effectiveServings(recipe).servings, { authHeader, signal })])`; an entry whose generation is stale or that is gone when its slot opens is skipped without a fetch. Results are committed through `updateEntry(…, e => applyNutrition(applySuggestion(e, s), n))` as soon as that entry is done. At the end one toast from `enrichmentOutcomeMessage` over the batch's entries still present (`toast.success` or plain `toast`).
- **Chat draft while a turn is in flight**: `setChatDraftText`, `addChatAttachments`, `removeChatAttachment` are no-ops while `chat.pendingTurnId !== null`; the component disables the textarea, «Allega» and «Invia» on the same condition (as today's `isSending`, recipe-chat-input.tsx:484, :545, :557). So `failChatTurn` always finds an empty draft and gives back exactly the failed text and photos.
- **Chat** (`sendChat`): `ctx.isTestAccount` → return. `validateFamilyContextUsage` → `toast.error` and return, nothing cleared. `beginChatTurn(state.chat, uuidv4())`; null → return. `phase = 'thinking'`. `snapshot = state.chat.cookbookSnapshot ?? cookbook` (the `cookbook` argument is `null` when the recipes query is in error); `chat.cookbookSnapshot = snapshot` is committed with the turn, so it stays `null` after a turn sent without a cookbook. Body: `message: text` (no prefix), `conversationHistory` = the pre-turn `apiHistory`, `useFamilyContext`, `familyProfile`, `useWebSearch`, `images` (base64 + mediaType of the turn's attachments), `existingRecipes: snapshot ?? []`. `readAiStream` → `completeChatTurn(…, { userHistoryContent: text + photo marker (today's :257-260), assistantRaw: result.rawContent, reply: result.reply || 'Ecco la mia risposta.', hasRecipes: result.recipes.length > 0, sources: result.sources ?? [] })`, `busy = false`; 02's toast when `result.dropped > 0`; then append chat entries and `void enrichEntries('chat', …)`. Any rejection before the result → `failChatTurn` (no URL is revoked: every photo is back in the draft), `busy = false`.
- **Save** (`saveEntry`): find by `entryId`; missing or `!isEntrySavable(entry)` → `'skipped'`. Mark it `saving` synchronously, before any `await` — this status is the lock (no separate set) — then run on the module's `const saveQueue = createLimiter(1)`: read the entry again (its selection cannot have changed: `editSelection` refuses a `saving` entry), `resolveCategoryIds(uid, entry.categoryNames)`, `createRecipe(uid, buildRecipeDataFromPreview(entry, ids))` → `updateEntry(… saved, savedRecipeId)` (no-op if the entry is gone), invalidate `recipesQueryKey(uid)`, success toast unless `quiet`; outcome `'saved'` is fixed here. Category reload (`ctx.onCategoriesChanged()`) is a separate `try`. Failure → back to `idle` (through `updateEntry`, so only that `entryId`, and nothing if it is gone), `toast.error('Errore nel salvataggio di "…"')`, `'failed'`.
- **Save all** (`saveAll`): return if `modes[m].savingAll`; set it; `ids` = entries `isEntrySavable` at call time; sequential `await saveEntry(m, id, ctx, { quiet: true })`; `saveAllOutcomeMessage(outcomes)` → toast; `savingAll = false` in `finally`.
- **Clear** (`clearMode`): refused while `modes[m].busy`, while any entry of the tab is `saving`, and for chat while `pendingTurnId`; the buttons are disabled on the same conditions. The page asks `ConfirmDialog` first when `countUnsaved > 0` (or chat messages exist); at that moment no entry is `saving`, so the count in the dialog is exactly what will be dropped.

### 4.5 Components

**`components/recipe/extracted-recipe-preview.tsx`** — controlled; local state only `isExpanded` and `categoryInput`.
```ts
interface ExtractedRecipePreviewProps {
  entry: PreviewEntry;
  position: number;                                   // the number badge (index + 1)
  onSave: () => void;
  onSelectionChange: (patch: { categoryNames?: string[]; seasons?: Season[] }) => void;
}
```
- The Categories/Seasons block always renders. Header: «Suggerimenti AI» with the sparkle when `entry.recipe.aiSuggestion`; «Categorie e stagioni» otherwise. While `entry.suggestion === 'pending'`: line «Suggerimenti AI in arrivo…»; when `'failed'`: «Suggerimento AI non disponibile: scegli tu.»
- `addCategory` uses `normalizeCategoryNames([...entry.categoryNames, name])`; `SeasonSelector` keeps `aiSuggested={!!entry.recipe.aiSuggestion}`. The category input, the remove buttons and `SeasonSelector` are disabled while `entry.saveStatus !== 'idle'`.
- Servings: `effectiveServings(entry.recipe)` → «N porzioni» or «4 porzioni (presunte)»; it also gives the `baseServings` of 01's `renderStepDescription` call. 01's private constant `DEFAULT_SERVINGS_WHEN_MISSING` is removed (one source: `PRESUMED_SERVINGS`).
- Save button: `disabled={!isEntrySavable(entry)}`; label «Salvata» / «Salvataggio...» / «Suggerimenti in arrivo…» / «Salva Ricetta».
- 01's `renderStepDescription` fix at :307 stays.

**`components/recipe/recipe-chat-input.tsx`** — no conversation state of its own.
```ts
export interface RecipeChatInputProps {
  disabled?: boolean;
  context: AiAssistantContext | null;                 // null while signed out
  cookbook: { status: 'loading' | 'ready' | 'error'; entries: CookbookSummaryEntry[] };
}
```
Reads `state.chat` / `state.modes.chat` through `useAiAssistant()`; `onRecipesExtracted` and the props `useFamilyContext`, `familyProfile`, `existingRecipes` (page.tsx:557-562) go away (they come from the store and `context`). Send calls `actions.sendChat(context, cookbook.status === 'ready' ? cookbook.entries : null)`. `cleanReply` is already gone (02). Removed: `buildExistingRecipesContext` (:205-215), the `ApiHistoryMessage` interface (:81-85, replaced by `ChatHistoryEntry`), 02's `waitStage` state, the unmount revoke effect (:128-134) and `attachmentsRef` (:121-126) — ownership moved to the store. `handleFilesSelected` keeps its checks and calls `setChatProcessingImages` / `addChatAttachments`. Send disabled when `cookbook.status === 'loading'` (placeholder «Carico il tuo ricettario…»). `cookbook.status === 'error'` → `StatusBanner` warning «Non riesco a leggere il ricettario: l'AI non saprà quali ricette hai già.» `sendError` → `StatusBanner` tone `warning`, title «Messaggio non inviato», action «Chiudi» (`dismissChatError`). «Nuova conversazione» (outline) shown when `messages.length > 0`, disabled while a turn is pending. Textarea, «Allega» and «Invia» disabled while `pendingTurnId !== null`. 02's indicator renders `{state.chat.pendingTurnId && <AiPhaseIndicator stage={state.modes.chat.phase} labels={CHAT_WAIT_LABELS} />}`. Bubble thumbnails read `message.attachments[].previewUrl`.

**`components/ui/ai-phase-indicator.tsx`** (02's) — `'enriching'` removed from `AiWaitStage` (now `export type AiWaitStage = AiPhase;`), from `CHAT_WAIT_LABELS`, `TEXT_WAIT_LABELS`, `PDF_WAIT_LABELS` and `STAGE_ICONS` (with the `Sparkles` import), and the docblock paragraph about it. `npx tsc --noEmit` (phase A) fails on any use left behind.

**`components/layout/header.tsx`** (D68) — the app's only sign-out control. Read on de6e64a: `signOut` from `useAuth()` is called only at `header.tsx:52`; `sidebar.tsx` and `more-sheet.tsx` hold `ThemePicker` (:170, :69) and no sign-out. Later specs keep it that way: 05 moves the theme to the new Impostazioni page and leaves `header.tsx` unchanged (05 § 4.7), with no sign-out on Impostazioni; 32 reorders the navigation groups and changes only the header's `sticky` class (`header.tsx:18`), «Logout» stays in the header; 27's startup banner «Esci» (`protected-route.tsx`) renders only while the profile of a freshly signed-in uid is unread, when the store of that uid is necessarily empty (the store resets on every uid change), so it calls `signOut()` directly. The header:
- `const hasUnsavedAssistantWork = useAiAssistantHasUnsavedWork(); const [confirmSignOut, setConfirmSignOut] = useState(false);`
- «Logout» `onClick={() => (hasUnsavedAssistantWork ? setConfirmSignOut(true) : void signOut())}`;
- `<ConfirmDialog open={confirmSignOut} onOpenChange={setConfirmSignOut} title="Uscire dall'account?" description="Le ricette generate e la conversazione non salvate dell'Assistente AI verranno eliminate." confirmLabel="Esci" onConfirm={async () => { setConfirmSignOut(false); await signOut(); }} />` (`cancelLabel` stays the default «Annulla», `variant` the default `destructive`).
After «Esci» the auth listener sees `null`: the store resets (identity rule), the `beforeunload` listener goes with the unsaved work, `ProtectedRoute` sends to `/login` (`router.push` at `protected-route.tsx:17` today; 32 makes it a `replace`).

**`components/recipe/recipe-text-input.tsx`** — controlled: `{ value: string; onChange(text: string): void; onTextSubmit(): void; isLoading: boolean; disabled?: boolean }`.

**`components/recipe/recipe-extractor-upload.tsx`** — controlled: `{ selectedFile: File | null; onSelectedFileChange(file: File | null): void; onUpload(): void; isLoading: boolean; disabled?: boolean }`.

### 4.6 Page — `app/(dashboard)/assistente-ai/page.tsx`

Keeps: header, test-account banner (`user?.email === 'test@test.com'`, 14 replaces the literal), tabs, family toggle, help section, `getUserCategories` effect (:99-111). Removes every recipe/saving/source `useState`, `enrichRecipesWithAI`, `processExtractedMarkdown`, `handleChatRecipesExtracted`, `handleFileSelected`, `handleTextSubmit`, `handleSaveRecipe`, `handleSaveAll`, `handleModeSwitch`.
- `const { state, actions } = useAiAssistant(); const mode = state.activeMode;`
- `const { recipes, loading, error } = useRecipes({ enabled: mode === 'chat' }); const recipesReady = !loading && !error;` (the same `recipesReady` expression specs 08, 09 and 27 use for the planner) and `cookbook = useMemo(() => ({ status: loading ? 'loading' : error ? 'error' : 'ready', entries: recipesReady ? summarizeCookbook(recipes) : [] }), …)`. The `entries: []` of the error case never reaches the store: the chat input sends `null` unless `status === 'ready'`.
- `ctx: AiAssistantContext | null` built from `user`, `userCategories`, `familyProfile`, `queryClient`, the categories reload and `isTestAccount` (today's `user?.email === 'test@test.com'`, :81).
- 02's `waitStage` state goes away; the loader label is `(mode === 'pdf' ? PDF_WAIT_LABELS : TEXT_WAIT_LABELS)[state.modes[mode].phase]`, shown while `state.modes[mode].busy`.
- Tabs call `actions.setActiveMode`. Lists render `state.modes[mode].entries` with `key={entry.entryId}`. Banner: «N ricette pronte»; action «Salva Tutte (countUnsaved)» `disabled={savingAll || hasPendingEnrichment(entries)}` plus «Svuota elenco» (PDF/text). `ConfirmDialog` for «Svuota elenco» and «Nuova conversazione» when something unsaved would go: «Svuotare l'elenco?» / «Le N ricette non salvate verranno eliminate.»; «Iniziare una nuova conversazione?» / «La conversazione e le ricette generate non salvate verranno eliminate.»
- Docblock :33-52 rewritten (per-tab state for the document's life; appends; stable ids).

### 4.7 Route — `app/api/chat-recipe/route.ts`

- Reads `existingRecipes` on every turn: `const cookbookBlock = buildCookbookContext(sanitizeCookbookSummary(body.existingRecipes));`. 02 left `existingRecipes` destructured, `isFirstMessage` and `recipeContext` (today :326-329) and `recipeContext + messageText` in the user text block: `isFirstMessage` and `recipeContext` are removed, the user text block becomes `{ type: 'text', text: messageText || 'Guarda le foto che ho allegato.' }`. The local `buildExistingRecipesContext` (:216-228) is deleted.
- The cookbook is appended as the LAST system block, after 02's: `const system = [ { type: 'text', text: CHAT_SYSTEM_PROMPT + (isWebSearchEnabled ? WEB_SEARCH_GUIDANCE : '') }, ...(familyContext.promptContext ? [{ type: 'text' as const, text: familyContext.promptContext }] : []), ...(cookbookBlock ? [{ type: 'text' as const, text: cookbookBlock }] : []) ];` — 02's blocks stay byte-identical, the top-level `cache_control` (today :370) is unchanged.
- Docblocks at :205-215 and :273 rewritten («sent with every turn, placed in the system prompt»).

### 4.8 Other surfaces

- **`scripts/collaudo-finestre.mjs`** — not touched: the tour passes 01's `prepareContext` (§ 7).
- **`lib/hooks/useMealPlanner.ts:630-632`** — `resolveCategoryIds`, nothing else.
- **`components/layout/header.test.tsx`** — `jest.mock('@/lib/hooks/useAiAssistant', () => ({ useAiAssistantHasUnsavedWork: jest.fn(() => false) }))`; the two existing cases stay, three new cases (§ 6).

### 4.9 Indirect readers (re-measured)

- `useEstimateNutrition` (after 03 it calls `requestNutritionEstimate`; today `useEstimateNutrition.ts:35` still calls the wrapper) → no options: one forced refresh per call, unchanged.
- `getRecipeCategoryIds` (`recipe-categories.ts:10`) and the per-category counts (`ricette/page.tsx:106-107`): new saves never repeat ids; old duplicates untouched (heir 17).
- `matchesSeason` (`meal-plan-shuffle.ts:119-122`): no season = year-round, same as before for the planner. The cookbook season filter (`ricette/page.tsx:60-92`) matches `seasons.includes(selected)`: until 17 lands, a recipe saved with no season appears under no season pill, like a recipe created from the form today (`recipe-form.tsx:107-111`). D65 fixes the meaning: no season = «Tutte le stagioni», listed under every season pill; 17 implements it in `recipeMatchesSeasonFilter` for the list and the planner's picker. This spec writes no season and adds no filter rule.
- Shopping list scaling and cooking mode read `servings || 4`: the saved value equals what they assumed.
- `e2e/ai-routes.spec.ts:25-50`: validation and auth run before the body's new field matters; unchanged.
- The `AiStreamEvent` result (02): consumed, not changed.

---

## 5. Constraints and traps

- **Never persist `undefined`** (CLAUDE.md Firebase; AGENTS.md §2). Here this means `buildRecipeDataFromPreview` omits keys with conditional spreads; the test asserts no value is `undefined`.
- **Destructive confirmations use `ConfirmDialog`, never `confirm()`** (AGENTS.md:85, §6). Here this means «Svuota elenco», «Nuova conversazione» and «Logout» with unsaved assistant work (D68) use `ConfirmDialog`; `beforeunload` is the browser's own prompt — a documented exception, written next to the listener.
- **Invalidate queries after every write** (AGENTS.md Quick Reference «React Query stale cache after write»). Here this means the store invalidates `recipesQueryKey(uid)` after each save, even with the page unmounted (same `QueryClient` singleton from `ctx`).
- **AI route auth: refreshed token** (AGENTS.md:35, §7 :338). Here this means one `getIdToken(true)` per enrichment batch, reused for ≤ 2N calls within minutes; the chat and extraction keep one forced refresh per request.
- **Images are never replayed in the history** (AGENTS.md:95 «Images replayed in the history»). Here this means the history keeps the text marker in `ChatHistoryEntry.content` (a string, as `ApiHistoryMessage.content` was); the store holds `ResizedImage` only for bubbles and draft, revoked on reset.
- **Family context scope** (AGENTS.md:46, §7). Here this means the PDF tab has no toggle in the store (`useFamilyContext` is read for text and chat only).
- **Web search and photos are chat-only and opt-in per message** (CLAUDE.md). Here this means `useWebSearch` persists in the chat state across navigation but stays per tab, default off after a reset.
- **Prompt caching**: the system prompt must stay byte-identical across turns (route.ts:116-120 comment). Here this means the cookbook is the LAST system block, after 02's prompt and family blocks, and its content is the per-conversation snapshot.
- **The cookbook block is client-supplied text in the system prompt.** Here this means: the route is authenticated and the field carries only the signed-in user's own recipe titles and ingredient names (the client builds it from `useRecipes`, which filters by `userId`); whatever a caller puts there affects only that caller's own conversation; `sanitizeCookbookSummary` drops non-string values and clips every entry (≤ 200 recipes × title 120, 5 ingredients × 60, 5 seasons × 20); the block opens with the header «RICETTARIO ESISTENTE DELL'UTENTE …», which names it as a list of the user's recipes. 14 adds the schema and the access door before the stream.
- **`max-lg:portrait:`, no page padding, touch targets ≥ 44 px, no hover-only controls** (CLAUDE.md, DESIGN.md §5-6). Here this means «Svuota elenco» / «Nuova conversazione» / «Chiudi» use `Button size="lg"` (44 px, DESIGN.md:167; `sm` is 36 px, `button.tsx:21`), always visible.
- **Style with tokens** (AGENTS.md §6). Here this means warnings use `StatusBanner tone="warning"`; no new colour classes.
- **Firestore web `addDoc` offline does not reject, it waits** (audit note on save-path-5). Here this means an offline save stays «Salvataggio...» and keeps the save queue busy until the network returns; guarding recipe writes is out of scope (§ 10).
- **Safari iOS ignores `beforeunload`** (known browser behaviour). Here this means AC2 is verified on Chromium; on iPhone D31's confirmation is best effort, stated in the guide.
- **Sign-out while previews are unsaved** asks `ConfirmDialog` from the header (D68, adopted 13); a uid change the user did not ask for (session ended elsewhere) resets without asking, because nothing can be saved for a user who is no longer signed in.
- **A sign-out control that skips the dirty flag loses work silently.** Today the header's «Logout» is the only one (§ 4.5). Here this means any later control that calls `signOut()` while assistant work can exist reads `useAiAssistantHasUnsavedWork()` and asks the same `ConfirmDialog`; the rule is written in the AGENTS.md row (§ 9), next to the header's own comment.
- **Never decide «unsaved» twice.** Here this means the header's selector and the `beforeunload` guard both call `hasUnsavedAssistantWork(selectUnsavedWorkInput(state))`; a header that reads only the active tab (`state.modes[state.activeMode]`) would sign out over an unsaved PDF while the chat tab is open.
- **Jest and Playwright share `*.spec.ts`** (AGENTS.md:110). Here this means the E2E tests live in `e2e/` and unit tests are `*.test.ts(x)` under `src/`.
- **Next renders client pages on the server too.** Here this means `useSyncExternalStore` gets `getServerState`, and no `window`, `auth` listener or `URL.revokeObjectURL` runs at module load.

---

## 6. Tests

Every test below names the mutation that turns it red.

**Jest, pure** — `src/lib/utils/ai-assistant-state.test.ts` (new)
- `effectiveServings presumes 4 only when the recipe has none` — mutation: return `recipe.servings ?? 4` without the `>= 1` check → `{servings: 0}` case red.
- `normalizeCategoryNames dedupes case-insensitively and keeps the first spelling` — mutation: compare without `toLocaleLowerCase` → red.
- `applySuggestion fills an untouched selection and only annotates an edited one` — mutation: drop the `selectionEdited` branch → red.
- `applySuggestion records a failure without touching the selection` — mutation: set `'done'` on null → red.
- `applyNutrition never writes a null field` — mutation: unconditional spread → `servingWeightGrams` key present, red.
- `updateEntry returns the same array for an unknown id` — mutation: always `slice()` → identity check red.
- `isEntrySavable waits for both enrichments` — mutation: ignore `nutrition` → red.
- `buildRecipeDataFromPreview maps provenance per entry` (pdf / text / chat) — mutation: constant source → red.
- `buildRecipeDataFromPreview writes presumed servings, unique ids, no empty seasons, no undefined` — mutations: `servings: recipe.servings` (red: undefined), drop `Set` (red: `['c1','c1']`), `seasons` unconditional (red).
- `enrichmentOutcomeMessage is a warning when any recipe misses an answer` — mutation: count only `suggestion` → nutrition-only failure case red.
- `saveAllOutcomeMessage never reports success after a failure` — mutation: success when `saved > 0` → red.
- `failChatTurn removes the bubble and restores text and photos` — mutation: keep the bubble → length red; skip restore → draft red; drop the draft merge → the «draft written meanwhile» case loses `blob:2`, red.
- `editSelection is refused once a save started` — mutation: drop the `saveStatus !== 'idle'` early return → `categoryNames` changes on a `saving` entry, red.
- `completeChatTurn ignores a stale turn id` — mutation: drop the `pendingTurnId` check → second call appends, red.
- `collectChatObjectUrls returns bubbles and draft` — mutation: draft omitted → red.
- `hasUnsavedAssistantWork` (busy, unsaved entry, saved entry, chat draft, text draft) — mutation: ignore `textDraftPending` → red.

**Jest, pure** — `src/lib/utils/cookbook-context.test.ts` (new)
- `summarizeCookbook caps recipes and ingredients and reads the legacy season` — mutation: no `slice(0, maxRecipes)` → 250, red.
- `sanitizeCookbookSummary keeps only well-typed entries` — mutation: accept non-string ingredients → red.
- `buildCookbookContext is empty for an empty cookbook and keeps today's line format` — mutation: header for `[]` → red.

**Jest, pure** — `src/lib/utils/concurrency.test.ts` (new)
- `createLimiter never runs more than its limit across two callers, in call order` (two batches of 4 and 3 tasks started together, limit 3) — mutation: `if (active < size)` → `if (true)` → peak 7, red; `waiting.pop()` instead of `shift()` → start order red.
- `createLimiter frees the slot of a failed task` (limit 1, first task rejects) — mutation: `release` only on resolve (`run.then(resolve, reject)` followed by `.then(release)` instead of `.finally(release)`) → second task never starts, test times out red.

**Jest, data layer**
- `src/lib/firebase/categories.test.ts` (new, `resolveOne` injected, `@/lib/firebase/config` mocked): `resolveCategoryIds never overlaps two resolutions and returns unique ids` — mutation: `Promise.all` → max in-flight 2, red; drop `includes` check → duplicate id, red.
- `src/lib/utils/recipe-parser.test.ts` (03's file, with its `getFirebaseAuthHeader` mock): `getAISuggestionForRecipe uses the caller's auth header and signal` — mutation: ignore `options.authHeader` → mock called, red; `getAINutritionEstimateForRecipe forwards the header and the signal to requestNutritionEstimate's fetch` — mutation: the wrapper calls `requestNutritionEstimate` without `options` → fetch init lacks `signal` and the header mock is called, red.

**Jest, store** — `src/lib/hooks/useAiAssistant.test.ts` (new, jsdom; mocks: `@/lib/firebase/config` (`auth`), `firebase/auth` (`onAuthStateChanged` capturing the callback), `@/lib/firebase/firestore` (`createRecipe`), `@/lib/firebase/categories` (`resolveCategoryIds`), `@/lib/firebase/client-auth`, `@/lib/utils/read-ai-stream` (`readAiStream`), `global.fetch`, `URL.revokeObjectURL`, `react-hot-toast`)
- `should keep entries when the active mode changes` — mutation: clear entries in `setActiveMode` → red.
- `should append a second extraction and keep the list when one fails` — mutations: replace instead of append → red; clear before fetch → red.
- `should land a PDF response in the PDF list after switching to chat` — mutation: append to `activeMode` → red.
- `should show entries while enrichment is pending and free the chat at once` — fetch for enrichment never resolves; mutation: await `enrichEntries` before committing → entries empty / `pendingTurnId` set, red.
- `should run at most three recipes of enrichment at a time across two batches, one forced token per batch` (a PDF of 4 and a text of 3 delivered together, enrichment fetches held open) — mutations: limiter created inside `enrichEntries` (one per batch) → 12 fetches in flight, red; header per call → `getFirebaseAuthHeader` called more than 2 times, red.
- `should estimate a recipe without servings with four` — mutation: pass `recipe.servings` → third argument `undefined`, red.
- `should write each entry once under a double «Salva Tutte»` — asserts one `createRecipe` per entry and exactly one summary toast. Mutations: drop the `savingAll` return → two summary toasts, red; drop `saveStatus === 'idle'` from `isEntrySavable` → the second run writes the entries again, red (both checked in the prototype, § 4.2).
- `should write once when «Salva Ricetta» is tapped twice` (two `saveEntry` calls on one entry in the same tick) — mutation: mark `saving` after the first `await` instead of before it → two `createRecipe` calls, red.
- `should report a partial «Salva Tutte» and leave the failed entry savable` — one `createRecipe` rejects; mutation: outcome `'saved'` in catch → red.
- `should not mark a new entry when an old save ends after the list was cleared` — mutation: key saved state by position → red.
- `should restore the draft and add no history when the chat request fails` — mutation: skip `failChatTurn` → draft empty, red. (02's «failed turn leaves the history untouched» moves here: the next body has `conversationHistory: []`.)
- `should refuse draft edits while a turn is in flight` — mutation: drop the `pendingTurnId` check in `setChatDraftText` → draft changes during the turn, red.
- `should not clear the draft nor call fetch when the family context is invalid` — mutation: validate after `beginChatTurn` → red.
- `should send the cookbook snapshot on every turn and no prefix in the message` — mutation: send only when history empty → second body lacks it, red.
- `should take the cookbook snapshot once the recipes query recovers` (turn 1 with `cookbook = null`, turn 2 with a ready list) — mutation: commit `cookbookSnapshot = snapshot ?? []` → turn 2 body has `existingRecipes: []`, red.
- `should deliver chat recipes to the chat list` and `should show the phase of the chat request` (02's `recipe-chat-input.test.tsx` cases «1 recipe → indicator + callback» and «shows the phase» moved onto the store: `state.modes.chat.entries` has the `ParsedRecipe`, `state.modes.chat.phase === 'searching'` after the mocked `onPhase('searching')`) — mutations: entries appended to `activeMode` → chat list empty when another tab is active, red; `onPhase` not wired → phase stays `'thinking'`, red.
- `should not call fetch for the test account` — mutation: drop the `isTestAccount` return in `formatText` → fetch called, red.
- `should reset and revoke every chat URL when another user signs in` — mutation: no revoke on reset → red.
- `should not revoke URLs when a send fails` — mutation: revoke failed attachments → red.
- `should report unsaved work of every tab to the header until it is saved` (`renderHook(useAiAssistantHasUnsavedWork)`: `false` at start; a text extraction appended while `activeMode` is `'chat'` → `true`; the entry saved → `false`; a chat draft typed → `true`; `clearMode('chat')` → `false`) — mutations: the selector reads only `state.modes[state.activeMode]` → `false` with the unsaved text entry, red; the selector built on its own condition instead of `hasUnsavedAssistantWork` (entries only) → the chat-draft step stays `false`, red.

**Jest, component** — `src/components/recipe/extracted-recipe-preview.test.tsx` (01's file; its cases are rewritten on the `entry` prop and stay, including `servings` undefined → «4 porzioni (presunte)»; this spec adds four)
- `should show categories and seasons without a suggestion` — mutation: restore `recipe.aiSuggestion &&` gate → «Aggiungi categoria e premi Invio» not found, red.
- `should disable the selectors while the recipe is saving` — mutation: drop `disabled` from the category input → enabled, red.
- `should not add a category that differs only by case` — mutation: case-sensitive includes → `onSelectionChange` called with two names, red.
- `should keep the save button disabled while suggestions are on their way` — mutation: `disabled={entry.saveStatus !== 'idle'}` → enabled, red.

**Jest, component** — `src/components/recipe/recipe-chat-input.test.tsx` (02's file, rewritten on the store: the props are `{ disabled, context, cookbook }`, the store is reset in `beforeEach`; its callback, phase and history cases move to `useAiAssistant.test.ts` as listed above; 02's expectation that a failed turn keeps the bubble is replaced by D32's restore)
- `should give back text and photos after a failed send` (`readAiStream` mocked to reject) — mutation: the component clears the textarea from its own state → textarea empty, red.
- `should disable sending while the cookbook loads` — mutation: drop the `cookbook.status === 'loading'` condition → «Invia» enabled, red.

**Jest, component** — `src/components/layout/header.test.tsx` (existing; `useAiAssistantHasUnsavedWork` mocked)
- `should ask before signing out with unsaved assistant work` — mutation: `onClick={signOut}` kept → `signOut` called on the first click, no dialog, red.
- `should keep the session when the sign-out is cancelled` (flag `true`, «Logout», then «Annulla») — mutation: `onOpenChange` that calls `signOut()` on close → `signOut` called, red.
- `should sign out at once with nothing unsaved` — mutation: always open the dialog → `signOut` not called, red.

**Jest, route** — `src/app/api/chat-recipe/route.test.ts` (02's file) gains two cases:
- `should put the cookbook in the last system block on a turn with a long history` (22 history entries) — with the family toggle off: 2 system blocks with a cookbook; with it on: the cookbook is `system[2]` and `system[1]` is the family block; the user text block has no «RICETTARIO». Mutation: keep the first-turn condition → no cookbook block, red; cookbook put before the family block → `system[1]` red.
- `should add no cookbook block when existingRecipes is empty or malformed` — 1 system block with the toggle off. Mutation: always push the block → red.

**E2E** — `e2e/ai-assistant.spec.ts` (01's file; this spec adds six tests that use 01's throwaway user `createTestUser('assistente-json')` and seed one recipe «Risotto fenicottero» for it in `beforeAll`; AI routes answered with `page.route` — NDJSON for chat/format/extract as 02's `AiStreamEvent` lines, JSON for suggest/estimate — so no request reaches Anthropic; assertions on Firestore via `db` or on intercepted request bodies)
- `should save the categories and seasons edited in the card with «Salva Tutte»` — format returns «Torta fenicottero» (no servings) and «Zuppa ornitorinco» (2); suggest → `Dolci`/`inverno`. Remove «Dolci», add «Natale» on the first card, double-click «Salva Tutte». Firestore: exactly one doc per title; torta `categoryIds` → the single category named «Natale», `seasons == ['inverno']`, `servings == 4`, `source == { type: 'manual', name: 'Formattata con AI da testo' }`; zuppa → «Dolci». Mutations: save-all re-reads `aiSuggestion` (red), the `savingAll` guard and the `idle` condition of `isEntrySavable` both removed (red, count 2), servings fallback removed (red).
- `should keep the previews and the chat after leaving the page and switching tab` — preview, go to «Ricette» via navigation, back, switch to «Chat AI» and back: the card is there; save → doc exists. Mutation: clear on mode switch (red).
- `should give back text and photos when a chat send fails` — chat answers 500 `{ error: 'Errore di prova' }`; type text, attach a 1×1 PNG; send → textarea has the text, one staged thumbnail, no user bubble, «Messaggio non inviato» visible. Then chat answers a result; send twice → both intercepted bodies: `message` equals the text with no «RICETTARIO», `existingRecipes` contains «Risotto fenicottero». Mutations: no restore (red), cookbook first-turn only (second body red).
- `should offer categories and seasons when the suggestion fails` — suggest answers 500; the card shows «Aggiungi categoria e premi Invio»; save → doc has neither `categoryIds` nor `seasons`. Mutations: gate restored (red), `['tutte_stagioni']` default (red).
- `should ask before closing the tab with an unsaved preview` — after a preview, `page.close({ runBeforeUnload: true })` → a `dialog` event of type `beforeunload` (dismissed). Mutation: listener never added → no dialog within the wait, red.
- `should ask before signing out with an unsaved preview` (D68; each test signs in on its own page through `signIn(page, user)`, so the sign-out ends only this test's session) — format returns «Crostata fenicottero»; with the card unsaved, go to «Ricette» through the app's navigation link (no `page.goto`: a reload would drop the store) and tap «Logout» there (the flag is global, not the assistant page's) → dialog «Uscire dall'account?»; «Annulla»; back on «Assistente AI», «Salva Ricetta» → Firestore has exactly one doc «Crostata fenicottero» for the user (the session and the preview survived the cancel); «Logout» again → no dialog, `page.waitForURL('**/login**')`. Mutations: header kept on `onClick={signOut}` → the first tap signs out, the save never happens, doc count 0, red; the flag read from the assistant page's mount instead of the store → no dialog on «Ricette», doc count 0, red.

**E2E** — `e2e/ai-routes.spec.ts` (03 starts the fake Anthropic in `beforeAll`):
- `should pass the cookbook to the model on a chat turn` — POST `/api/chat-recipe` with an ID token from `idTokenFor`, `message: 'Che cosa cucino stasera?'`, `conversationHistory: []`, `existingRecipes: [{ title: 'Risotto fenicottero', ingredients: ['riso'], seasons: [] }]`; read the whole NDJSON body (the fake answers 400 to a tool request, so the stream ends with an error line); `fake.hits('Risotto fenicottero') === 1`. Mutation: the route ignores `existingRecipes` → 0 hits, red. Where the block sits in `system` is the Jest route test's job.

---

## 7. Guided verification

Fixtures (throwaway script `e2e/scratch/assistente-stato-seed.mjs`, Admin SDK on the emulators): user `cuoco-fenicottero` with recipes «Risotto fenicottero», «Polenta ornitorinco» and categories «Primi», «Dolci»; second user `cuoca-ornitorinco` with no recipe; both with local passwords chosen by the script. Mocked AI answers in `e2e/scratch/assistente-stato-mock.mjs`, passed to `openTourWindows({ …, prepareContext })` (01's option, unchanged). Emulators plus `next dev` with `ANTHROPIC_BASE_URL` on 03's fake (started by the seed script). No real AI call.

- **A — Invarianza.** Expected before running: `npx tsc --noEmit` clean, `npm run test` all green, `npx next build --webpack` ok, then the whole `npm run test:e2e` last, all green, with the test count read before this spec's changes (after 03) plus 7 (six in `ai-assistant.spec.ts`, one in `ai-routes.spec.ts`).
- **B — Cambio di contesto.** Expected: signed in as `cuoco-fenicottero` with one unsaved preview, «Logout» tapped on «Pianificatore» opens «Uscire dall'account?»; «Annulla» keeps the session and, back on the assistant, the preview; «Logout» again, «Esci», then sign in as `cuoca-ornitorinco` in the same window → the assistant page shows no preview and an empty chat; Firestore of `cuoca-ornitorinco` has no recipe. Script-driven (Playwright), asserted on the page state and on Firestore.
- **C — Comportamento nuovo.** Script with route mocks, expected outcomes stated per step: (1) PDF with 3 recipes appears before the enrichment mocks answer (mocks delayed 3 s): 3 cards with «Suggerimenti in arrivo…»; (2) a second PDF appends → 6 cards; (3) a failing third PDF → 6 cards, error banner; (4) «Salva Tutte» double-clicked → 6 docs; (5) chat: 3 sends, the 3rd failing → bubble gone, text back, history of the 4th request has 4 entries.
- **D — Sotto la UI.** Expected: a chat turn POSTed over HTTP to the local app with `existingRecipes` holding «Risotto fenicottero» and a 22-entry plain-text history reaches 03's fake once (`hits('Risotto fenicottero') === 1`; the fake answers 400 to a tool request, so the stream ends with an error line); the same turn with `existingRecipes: []` gives 0 hits. Where the block sits in `system` is closed by the Jest route test, green.
- **E — Casi negativi.** Expected: chat 422 (refusal) → text back, warning with the refusal message; suggest 429 on 2 of 3 recipes → toast «Suggerimenti AI pronti per 1 ricetta su 3: completa le altre a mano.» and selectors visible on the 2 cards.
- **F — Giro guidato** (at the owner's go, before the commit; windows opened with `scripts/collaudo-finestre.mjs` through `openTourWindows` + 01's `prepareContext`, signed in as the fixture; never clicks or credentials dictated). Six items, one per message:
  1. `/assistente-ai`, 1600×1000, PDF tab with 3 mocked previews: the cards appear first, then the suggestions fill in. Bug: nothing until all suggestions arrive.
  2. Same window: go to «Ricette», come back, switch tabs. Must: everything still there. Bug: an empty tab.
  3. Phone width 390, chat: a send that fails. Must: text and photo back in the field, amber «Messaggio non inviato». Bug: an error bubble, empty field.
  4. A card without suggestion: Categorie e stagioni block, «4 porzioni (presunte)». Must read clearly; bug: no selectors, or servings missing.
  5. Reload with an unsaved card: the browser's leave prompt. Must appear; bug: silent reload.
  6. Phone width 390, an unsaved card, then «Logout» from «Lista della spesa»: «Uscire dall'account?» with «Annulla» and «Esci», readable on the phone. Must: the dialog, then «Annulla» keeps everything. Bug: straight to the login page.
  Not covered by the tour: iPhone Safari (no `beforeunload`), real AI answers, dark mode of the new warning (token-based).
- **G — Ripristino.** Expected: scratch scripts deleted, emulators stopped, `node ~/.claude/processi-collaudo.mjs` count zero; outcome recorded (§ 9).

---

## 8. Rollout

- Firestore rules / indexes: none. Environment variables: none.
- Deploy order: one deploy; client and route change together. An open tab from before the deploy keeps working (no `existingRecipes` → no block).
- Owner-only steps:
  - On the installed app on an Android phone, send a chat message and lock the screen for 30 s → on unlock either the reply is there or the text is back in the field with «Messaggio non inviato».
  - In Chrome on the computer, leave a preview unsaved and close the tab → Chrome asks to confirm leaving.
- Measure that closes the spec: the whole E2E run green with the 7 new tests and the tour approved.

---

## 9. Documentation

- **CLAUDE.md** — «Recent Changes»: this spec's dated entry REPLACES the one standing (≈ 650 characters: per-tab assistant store for the document's life, previews before enrichment, «Salva Tutte» honest and once, failed chat send given back, cookbook every turn, «Logout» asks with unsaved work). «Guided tests closed»: one line added (≈ 150), the oldest line standing removed (its full record is already in `doc/guide/guided-testing.md`), net ≈ 0. Outside those two blocks: new «Critical Patterns» heading «AI assistant page» with one bullet, net +400 (measured on the draft): «State lives in the module store `useAiAssistant()` (`lib/hooks/useAiAssistant.ts`) for the document's life: one preview list per tab keyed by `entryId`; the chat sends the cookbook every turn as the last system block. Unsaved work asks before closing (`beforeunload`) and at «Logout» (`useAiAssistantHasUnsavedWork()`). Detail: AGENTS.md «Assistant state keyed by position»». The detail (save lock, serial queue, enrichment cap, sign-out rule) lives in AGENTS.md.
- **AGENTS.md** — net ≈ +870, row by row:
  - Quick Reference «Assistant state keyed by position» — new row: no existing row covers it (+530): page `useState` loses work on navigation and index-keyed save state marks the wrong card; fix: `useAiAssistant` module store, `entryId` keys, the entry's `saveStatus` is its lock, one serial save queue, `resolveCategoryIds()`, and any control that signs out reads `useAiAssistantHasUnsavedWork()` and asks `ConfirmDialog` first (D68).
  - §7 «AI Route Authentication» (:338-346) — new bullet after the four existing ones, none of which covers a burst (+230): one `getIdToken(true)` per enrichment batch passed as `AiRequestOptions.authHeader`, at most 3 recipes at a time through the shared `createLimiter` (`lib/utils/concurrency.ts`). No earlier spec of the series rewrites these bullets.
  - Quick Reference «Native `confirm()`/`alert()`» (:85) — the fix cell gains one sentence (+110): the browser's own `beforeunload` prompt for unsaved work is the exception (assistant page). No earlier spec rewrites this row.
  - Quick Reference «Images replayed in the history» (:95) — last sentence rewritten, same length (±0): «`ApiHistoryMessage.content`» → «`ChatHistoryEntry.content` (`lib/utils/ai-assistant-state.ts`)». No earlier spec rewrites this row.
- **doc/guide/guided-testing.md** — +1,400: full record of this guided test (≈ +1,100) and one paragraph on the route-mock pattern for AI pages (`page.route` / `context.route` answering NDJSON for chat/format/extract and JSON for suggest/estimate, so no request reaches Anthropic) (≈ +300). The `prepareContext` option itself is documented by 01.
- **README.md** :125-130 — +250: «Cookbook-aware» line rewritten (every message) and a bullet «Your work stays while you move around the app until you close it».
- **Draft Release Temp.md** — +750: Improved «AI Assistant keeps each tab's results and chat while you move around the app, and asks before closing with unsaved recipes»; Fixed «Save All saves your edited categories, never twice, and reports failures»; Fixed «A failed chat message comes back in the field with its photos»; Improved «Previews appear before suggestions finish»; Improved «Logout asks first when the AI Assistant has unsaved recipes». The entry at :80 (a loading flash when switching tabs) is a different fix and stays.
- **WORKFLOW.md § 3**: unchanged (0).
- **DESIGN.md**: unchanged (0; no new component or token).
- **Code comments**: page docblock :33-52, `recipe-chat-input.tsx` :20-35, `createCategoryIfNotExists` JSDoc, `suggest-category/route.ts:75-76`, `types/index.ts:366-367`, `route.ts` :205-215 and :273, `client-auth.ts:24-26` (burst note), `header.tsx` (one comment above «Logout»: the only sign-out control; any new one reads `useAiAssistantHasUnsavedWork()`).

---

## 10. Out of scope

- Read-side dedupe of already-saved repeated `categoryIds`, and the season filter that lists a recipe without season under every season pill (D65) → **17** (categories-seasons-filters).
- `images: []` in `buildRecipeDataFromPreview` (D14) → **13** (Storage layer removed).
- `difficulty: 'media'` default alignment across flows (D15) → **15** (recipe-form-state).
- Typing `existingRecipes` in `ChatRecipeInput` with zod and the body caps; `TEST_ACCOUNT_EMAIL` → **14** (ai-route-access).
- Offline assistant save (waits, keeps the save queue busy), write timeout and pending-write indicator for recipe and category writes → **next planning session**, area «assistente AI sulla ricetta», which takes recipe and category writes from 28 (28 § 10).
- Categories loaded with a raw `getUserCategories` effect on every mount → **31** (startup-reads-performance).
- `SeasonSelector` blue badge (`bg-blue-100`) → **33** (colors-touch-a11y).
- The dead `existingRecipes` branch (dead-code package, `G1-ai-chat-11`): made live here; the **elision** prompt must skip it.
- An assistant that edits a saved recipe → next planning session (assistente AI sulla ricetta), reusing this store pattern and `AiRequestOptions`.

---

## 11. Contracts and files

Created (full signatures in § 4):
- `src/lib/utils/ai-assistant-state.ts`: `AssistantMode`, `PreviewEntry`, `effectiveServings`, `PRESUMED_SERVINGS`, `normalizeCategoryNames`, `createPreviewEntries`, `updateEntry`, `applySuggestion`, `applyNutrition`, `editSelection`, `isEntrySavable`, `buildRecipeDataFromPreview`, `ChatTurnState` + `beginChatTurn` / `completeChatTurn` / `failChatTurn` / `collectChatObjectUrls`, `hasUnsavedAssistantWork` (and the message helpers).
- `src/lib/utils/cookbook-context.ts`: `CookbookSummaryEntry`, `summarizeCookbook`, `sanitizeCookbookSummary`, `buildCookbookContext`, the caps.
- `src/lib/utils/concurrency.ts`: `createLimiter(limit)`.
- `src/lib/utils/recipe-parser.ts`: `AiRequestOptions`, optional last parameter of `getAISuggestionForRecipe`, `requestNutritionEstimate` (03's) and `getAINutritionEstimateForRecipe`.
- `src/lib/firebase/categories.ts`: `resolveCategoryIds(userId, names, resolveOne?)`.
- `src/lib/hooks/useAiAssistant.ts`: `useAiAssistant`, `useAiAssistantHasUnsavedWork` (the header's D68 flag), `aiAssistantStore`, `AiAssistantState`, `AiAssistantContext`, `AiAssistantActions`, `ENRICHMENT_CONCURRENCY`, `ENRICHMENT_TIMEOUT_MS`.
- Request field `existingRecipes: CookbookSummaryEntry[]` on every `POST /api/chat-recipe` turn, placed as the last system text block (after 02's prompt and family blocks).

Used: `ParsedRecipe` and the output of `aiRecipesToParsed` (01); `readAiStream`, `AiStreamEvent` result/error, `AiPhase` (`src/lib/api/claude-stream-loop.ts`, type-only), `AiPhaseIndicator` and its label sets, `rawContent` as string, `result.dropped` (02); `requestNutritionEstimate`, error codes and Italian messages surfaced by `readAiStream`, `startFakeAnthropic` (03); `openTourWindows({ prepareContext })` in `scripts/collaudo-finestre.mjs` (01, unchanged); the `recipesReady` expression (`!loading && !error`), written the same way in specs 08, 09 and 27.

Explicit contract changes:
- An earlier direction of the planning session left `existingRecipes` out of the route's schema as dead code («il ramo resta a MORTO»). This spec overturns it and keeps the field live. 14 types it in `ChatRecipeInput` with caps at least as wide as the client's (14 § 4: title ≤ 300, ingredients ≤ 200 × 300, seasons ≤ 10 × 30, at most `COOKBOOK_CONTEXT_MAX_RECIPES` entries), so a body built by `summarizeCookbook` always passes; `sanitizeCookbookSummary` still clips to 120 / 5 × 60 / 5 × 20 in the route.
- 02's `AiWaitStage` loses `'enriching'` (becomes `AiPhase`), and the three label sets and `STAGE_ICONS` lose that key.
- 02's `RecipeChatInputProps` (`onRecipesExtracted: (recipes: ParsedRecipe[]) => Promise<void>`, plus `useFamilyContext`, `familyProfile`, `existingRecipes`) becomes `{ disabled?, context, cookbook }`.
- 01's private `DEFAULT_SERVINGS_WHEN_MISSING` in `extracted-recipe-preview.tsx` is replaced by `effectiveServings` / `PRESUMED_SERVINGS`.

Files touched: `src/lib/utils/ai-assistant-state.ts` (new), `src/lib/utils/ai-assistant-state.test.ts` (new), `src/lib/utils/cookbook-context.ts` (new), `src/lib/utils/cookbook-context.test.ts` (new), `src/lib/utils/concurrency.ts` (new), `src/lib/utils/concurrency.test.ts` (new), `src/lib/hooks/useAiAssistant.ts` (new), `src/lib/hooks/useAiAssistant.test.ts` (new), `src/lib/utils/recipe-parser.ts`, `src/lib/utils/recipe-parser.test.ts`, `src/lib/firebase/categories.ts`, `src/lib/firebase/categories.test.ts` (new), `src/lib/firebase/client-auth.ts` (comment), `src/lib/hooks/useMealPlanner.ts`, `src/app/(dashboard)/assistente-ai/page.tsx`, `src/components/recipe/extracted-recipe-preview.tsx`, `src/components/recipe/extracted-recipe-preview.test.tsx` (01's), `src/components/recipe/recipe-chat-input.tsx`, `src/components/recipe/recipe-chat-input.test.tsx` (02's, rewritten on the store), `src/components/ui/ai-phase-indicator.tsx` (02's), `src/components/layout/header.tsx`, `src/components/layout/header.test.tsx`, `src/components/recipe/recipe-text-input.tsx`, `src/components/recipe/recipe-extractor-upload.tsx`, `src/app/api/chat-recipe/route.ts`, `src/app/api/chat-recipe/route.test.ts` (02's), `src/app/api/suggest-category/route.ts` (comment), `src/types/index.ts` (comment), `e2e/ai-assistant.spec.ts` (01's), `e2e/ai-routes.spec.ts`, `CLAUDE.md`, `AGENTS.md`, `README.md`, `Draft Release Temp.md`, `doc/guide/guided-testing.md`.

---

## 12. Size and model

**L** — one area, but a new client store that replaces the page's state, seven components (preview, chat input, text input, upload, phase indicator, header, page), one route, five new test files and tests added to seven existing ones (01's preview and E2E files, 02's chat-input and route files, `header.test.tsx`, `ai-routes.spec.ts`, `recipe-parser.test.ts`); it creates contracts that 13, 14, 15 and 17 touch and edits contracts of 01 and 02. **Opus 5.5 · medium**: shared contracts and size L; nothing here needs high (no migration, no security boundary, the hard parts are prototyped).

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **L**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/04-ai-assistant-page-state.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/04-ai-assistant-page-state.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 04 nella tabella dell'indice passano a «implemented <data>»
```
