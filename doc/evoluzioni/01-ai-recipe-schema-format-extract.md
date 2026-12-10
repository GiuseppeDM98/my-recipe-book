# 01 — AI recipe schema and adapter; format-recipe and extract-recipes deliver JSON

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: none · **Size**: M · **Model**: Opus 5.5 · medium

Line numbers: commit de6e64a, 2026-12-10. Series labels (spec numbers, D-numbers, defect ids)
appear only in this spec, never in code, comments or test names.

## 1. The problem today

Both routes ask the model for a hand-written markdown grammar. The client reads it back with
`parseExtractedRecipes()` (`src/lib/utils/recipe-parser.ts:27-46`), called at
`src/app/(dashboard)/assistente-ai/page.tsx:182` (PDF and text) and `:210` (chat). Each defect
below is a place where a deviation from that grammar silently becomes a different recipe. The
same parser also serves the chat, so every grammar defect hits three flows; this spec removes
the grammar from two of them (see §3, A1).

| Id | Where (de6e64a) | What the code does today, with the proof | Severity |
|---|---|---|---|
| G1-ai-extract-format-4 | `recipe-parser.ts` `parseIngredientLine` 250-263 | `line.split(',')` then `parts.slice(1).join(', ')`: the prompt-mandated `Farina, 1,5 kg` is saved as quantity `1, 5 kg`; a line without the separator comma (`Latte 0,5 l`) gives name `Latte 0`, quantity `5 l` (10× wrong). | high |
| G1-ai-extract-format-5 | `parseRecipeSection` 153-157, 195-208 | No `notes` state: after `**Note aggiuntive:**` a `- Variante…` line becomes a step, a prose line is appended to the last step; `NOTA BENE:` lands in the step and again in the notes (206-208). | high |
| G1-ai-extract-format-6 | `extractEquipmentFromSteps` 501-563, drop at 529-537 | An `Attrezzature necessarie:` line appended to a short last step (`Servire.`) is cut out and the whole step is discarded because `cleanedDescription.length <= 10`. | medium |
| G1-ai-extract-format-8 | `parseRecipeSection` 131-135 | `/Porzioni[*:]+\s*(\d+)/i` needs the digit right after the colon: `**Porzioni:** per 6 persone` leaves `servings` undefined, saved as 4 (`page.tsx:374`), nutrition estimate skipped (`recipe-parser.ts:631`). | medium |
| G1-ai-extract-format-10 | `parseExtractedRecipes` 31 | Recipes split only on `/---\s*---/`; a single `---` between two recipes merges them (second `# Titolo` appended to a step). | medium |
| G1-ai-grammar-9 | `parseRecipeSection` 160-174, 195-202; `parseIngredientLine` 312-321 | `**Fase 2:** inforna.` in the procedure is dropped (`!line.startsWith('**')`); `Per la crema:` among ingredients becomes an ingredient with quantity `''`. | medium |
| G1-ai-grammar-10 | `SECTION_HEADER_PATTERNS` 65-68, `capitalizeSectionName` 449-462 | `## Ingredienti per 4 persone` creates the section `Per 4 persone` with no matching step section; `hasNamedSections` then hides "Riorganizza in sezioni". | medium |
| G1-ai-grammar-11 | `parseRecipeSection` 182 | A step is only a line starting with `-` or `N.`: `• Impasta…` before any step is dropped → `steps: []`. `EXTRACTION_PROMPT` never names the dash (`extract-recipes/route.ts:114`). | medium |
| G1-ai-grammar-12 | template lines `format-recipe/route.ts:42,51`, `extract-recipes/route.ts:46,56` | The `*(…)*` instruction lines sit inside the block the model must reproduce "alla lettera" (`format-recipe/route.ts:33`); copied back, `*(Se la ricetta ha più sezioni di ingredienti, usa:)*` becomes an ingredient split on its comma. | low |
| G1-ai-grammar-14 | `toTitleCase` 487-495, call 85 | Every AI title is lowered: `Torta Sacher` → `Torta sacher`, `Spaghetti alla Nerano` → `Spaghetti alla nerano`. | low |
| G1-ai-grammar-15 | `recipe-parser.test.ts` (whole file) | 15 tests, only `[ING]/[QTY]` on one recipe and header forms; nothing on multi-recipe split, metadata, notes, decimals, nor `extractStepDuration` (no test imports it). Run 2026-12-10: 15/15 green over all the defects above. | medium |
| G1-ai-parser-adversarial-1 | `parseRecipeSection` 99, 170-172; `replaceAiQuantityReferences` 399-410 | `ingredientReferenceMap.set` overwrites: with `[ING:n]` restarting per section, `Impasta [QTY:1] di farina con [QTY:2] uova` binds to the ragù's meat and passata; the wrong `{{qty:id}}` is saved. | high |
| G1-ai-parser-adversarial-2 | `parseTimeToMinutes` 415-437 | Hours branch returns first: `1 ora 30 min` → 60, `1,5 ore` → 300, `20 min (+ 12 ore di riposo)` → 720, `mezz'ora` → 0; saved as `prepTime`/`cookTime`/`totalTime` (`page.tsx:375-377`). | high |
| G1-ai-parser-adversarial-4 | `parseRecipeSection` 105, 113 | Case-sensitive `startsWith('## Ingredienti')`: `### Ingredienti`, `**Ingredienti**`, `Ingredienti:` give 0 ingredients and 0 steps, yet the recipe is announced and enriched; `## Preparazione` turns steps into ingredients. | medium |
| G1-ai-parser-adversarial-7 | `parseRecipeSection` 131-157 | Labels only with the colon inside the bold: `**Porzioni**: 4` and `**Note aggiuntive**: …` are dropped; `Difficoltà: facile` is appended to a step. | medium |
| G1-ai-parser-adversarial-11 | `parseRecipeSection` 183-198; `extractStepDuration` 346-350 | `[DUR]` and markdown are stripped from the first line only; a continuation line keeps `[DUR:120]` and `*cura*` in the saved text; a second `[DUR]` stays (`/i` without `/g` at 349). | medium |
| G1-ai-parser-adversarial-12 | `extractStepDuration` 337 (JSDoc), 353-389 | JSDoc promises null "when no single clear time is found", but the first match wins: `riposa 2 ore, poi cuoci 10 minuti` → 120; `20 min … poi 10 min` → 20; `1 ora e mezza` → 60; `mezz'ora` → null; `Cuoci per 1,5 ore` → 300. Same results in the form's "Auto-rileva durate" (`recipe-form.tsx:378`). | medium |
| G1-ai-parser-adversarial-16 | `parseRecipeSection` 195-198 | A closing ```` ``` ```` fence is appended to the last step (`Sfuma col vino. ```` ``` ````). | low |
| G4-g4-dirty-ingredient-name-canonical-key-4 | `parseIngredientLine` 250-263 | `Burro, morbido, 100 g` → name `Burro`, quantity `morbido, 100 g`: not scaled (`scaleQuantity`), not summed (`mergeQuantities` concatenates), `comparePantryStock` → `unparsable`. | medium |
| G6-g6-jest-tests-pin-known-bugs-3 | `recipe-parser.test.ts:74-86` | `should not treat an all-caps header as a section header` asserts `ingredients.toHaveLength(0)`: the silent loss is the expected result. | low |
| G1-ai-extract-format-1 | `src/components/recipe/extracted-recipe-preview.tsx:306-308` | The preview prints `{step.description}` raw: every `[QTY:n]` the parser rewrote shows as `{{qty:3f2a…}}` when the user expands the recipe to check it. | high |

---

## 2. Goal and acceptance criteria

Goal: `format-recipe` and `extract-recipes` get the recipe as schema-validated JSON
(`output_config.format`), turn it into `ParsedRecipe[]` on the server with one pure adapter,
and the page shows and saves that result unchanged. The preview never shows an internal token.
The chat keeps its markdown path, untouched, until spec 02.

| AC | Criterion | Closed by |
|---|---|---|
| AC1 | Both routes call Anthropic through `streamMessageWithToolLoop` with `output_config: { effort: 'low', format: { type: 'json_schema', schema: AI_RECIPES_OUTPUT_SCHEMA } }`, `thinking: { type: 'adaptive' }`, `max_tokens` 32000 (format) / 64000 (extract). | `format-recipe/route.test.ts` › "should request structured output with room for thinking"; same in `extract-recipes/route.test.ts` |
| AC2 | A complete answer gives 200 `{ success: true, recipes: ParsedRecipe[], dropped, truncated: false, userCategories, metadata }`, with no `extractedRecipes` key. | route tests › "should deliver parsed recipes with quantity tokens" |
| AC3 | `stop_reason: 'max_tokens'`: the recipes already closed are delivered with `truncated: true`; with none closed, 502 and an Italian message. | route tests › "should deliver the complete recipes of a truncated answer", "should answer 502 when nothing complete survived"; `salvage-json.test.ts` |
| AC4 | Refusal → 422 `AI_REFUSAL_ERROR` before any parse; text that is not `{ recipes: [] }` JSON → 502, never an empty list. On the page, a 200 whose recipes were all dropped shows `L'AI ha restituito N ricette incomplete: riprova`; an error status with a non-JSON body (a platform 504) shows the generic `Errore durante la formattazione` / `Errore durante l'estrazione`. | route tests › "should answer 422 on a refusal", "should answer 502 on an unreadable answer"; `e2e/ai-assistant.spec.ts` › "should say that the recipes arrived incomplete", "should show the generic error on a non-JSON error body" |
| AC5 | Adapter: app-generated ids; `[QTY:n]` (also `[QTY: n]`) in a step resolved in the step's section first, across the recipe only if unique, else removed; no `[QTY:`/`[DUR:`/`[ING:` token in any output field (title, ingredient name, quantity and section, step text and section, notes, equipment) and no `**`/```` ``` ````; `2*3` kept (not read as emphasis); a section written in two cases keeps its first spelling; `1.5`/`1, 5`/`1/2`/`1 1/2`/`1 e 1/2` normalized, `1.500 g` untouched; every ingredient name starts with a capital, the rest of the name as delivered; a dose written as a section (`per N persone|porzioni`, `Per 1 persona`, `per 4-6 persone`, `Dosi per N persone`) → `null` and its first number into `servings`; all-caps title lowered, mixed case kept; equipment appended to notes as `Attrezzature necessarie:\n- x`; out-of-range numbers dropped; 0 ingredients or 0 steps → recipe dropped and counted; no key set to `undefined`. | `ai-recipe-adapter.test.ts` (11 tests, §6) |
| AC6 | Schema: no unsupported keyword, every object `additionalProperties: false` with all keys in `required`, `servings` a non-nullable integer. | `ai-recipe-schema.test.ts` › "should only use keywords structured outputs accept" |
| AC7 | `extractStepDuration`: all `[DUR]` tokens stripped; two or more time expressions → null; `1 ora e mezza` 90, `mezz'ora` 30, `un'ora` 60, `1,5 ore` 90, `1 minuto e mezzo` 2, ranges one expression, temperatures ignored. | `extract-step-duration.test.ts` (23-row table) |
| AC8 | The preview shows resolved quantities (factor 1) and `4 porzioni (presunte)` when servings are missing. | `extracted-recipe-preview.test.tsx`; `e2e/ai-assistant.spec.ts` |
| AC9 | The page saves what the route delivered: Firestore `recipes/{id}` has the `{{qty:<id>}}` token of an ingredient of the same document, quantity `1,5 kg`, servings as delivered, equipment in `notes`; a truncated answer shows the notice. | `e2e/ai-assistant.spec.ts` (asserts on Firestore through `db`) |
| AC10 | Scope rules hold: the prescriptive sections rule and the family context reach `format-recipe` only; `extract-recipes` sends neither. | route tests › "should keep the prescriptive sections rule out of extraction"; "should pass the family context to formatting only"; "should ignore a family profile sent with the PDF" |
| AC11 | `streamMessageWithToolLoop` resumes `pause_turn` with the paused turn and no new user message, reports a phase only when it differs from the previous one (consecutive duplicates collapsed, a return to an earlier phase reported again), marks `max_tokens` and the resume cap as `truncated`. | `claude-stream-loop.test.ts` |
| AC12 | The chat flow is unchanged: `recipe-parser.test.ts` 15/15 and `e2e/ai-routes.spec.ts` green without edits. | whole Jest run and `npm run test:e2e` (phase A) |
| AC13 | Live, with the 2 real calls the owner authorized (D61): one invented free text and one invented 3-page PDF give 200 with the AC2 shape, quantities with a decimal comma, no fraction, `[QTY]` tokens placed before the name, names capitalized. | guided verification, phase C |
| AC14 | Both route modules export the literal `maxDuration = 300`, and `vercel.json` has `"fluid": true`. | `format-recipe/route.test.ts` › "should allow 300 seconds with Fluid compute on"; `extract-recipes/route.test.ts` › "should allow 300 seconds" |
| AC15 | Both prompts ask for decimals instead of fractions and for `[QTY:n]` written BEFORE the ingredient's name, with an example. | `format-recipe/route.test.ts` and `extract-recipes/route.test.ts` › "should ask for decimals and the quantity token before the name" |

---

## 3. Decisions

**Owner (2026-12-10)**
- D2 — «aumentiamo il max_tokens anche di tanto, ciò che importa è la qualità»: format 32000, extract 64000.
- D17 — «Un passo per fase»: the content rules ask for one step per work phase, one timer per step.
- D23 — «Come li scrive il modello»: an all-caps title is lowered, any other title is kept. Answers the verdict's owner question 2.
- D24 — «Conta solo il lavoro»: rest/leavening never enters `prepTimeMinutes`; it goes in the step and, if useful, the notes.
- D41 — «facciamo in modo che questo caso non capiti se possibile»: `servings` is a required non-nullable integer in the schema; the residual fallback (planner's, reversible) is a preview line `4 porzioni (presunte)`.
- D42 — live probe of this format: the schema and prompts below are the measured ones, plus the three residual fixes of the measurement (the PDF kept `1/2`, wrote the quantity token after the name, left names in lowercase; A5, A6, A15) and `servings` made non-nullable (D41). These changes were not measured: they are first seen live in phase C.
- D43 — «Nel passo, non nel nome»: adjectives and preparations go in the step; the name keeps only what changes the product to buy.
- D61 — real calls for the guided tests: 15 authorized across the series, 2 of them for this spec (one invented free text, one invented PDF, phase C). The session announces each call before launching it.
- Old saved data (planner's adopted rule in the series index § 4): no migration of already-saved `N, M unità` quantities; tolerant reading belongs to spec 16.

**Adopted here (reversible)**
- A1 — Staged removal of the markdown parser. The verdict (A6) deletes `parseExtractedRecipes` and its helpers in this spec, but `page.tsx:210` (chat) still calls it until spec 02 moves the chat to the delivery tool. Deleting it here breaks the chat. So this spec keeps every markdown function of `recipe-parser.ts` for the chat only, changes `extractStepDuration` alone, and spec 02 deletes the rest with its last caller. Reason: each spec must leave the app working.
- A2 — One helper `deliverAiRecipes()` (`src/lib/api/deliver-ai-recipes.ts`) for both routes: text → salvage or parse → per-recipe validation → adapter → one log line. Reason: the two routes must not drift.
- A3 — `RECIPE_FIELD_RULES` (`src/lib/api/ai-recipe-prompts.ts`) is one constant for format now and chat in spec 02, replacing the mirror convention for the prescriptive sections rule. Extract keeps its own rules. Reason: a mirror can drift, a shared constant cannot.
- A4 — Out-of-range numbers are dropped, not clamped: servings outside 1-100, recipe minutes outside 1-2880, step minutes outside 1-9999 → absent/null. Reason: clamping 200 servings to 50 would scale the shopping list wrong without a trace; an absent value shows "presunte" or no timer. Deviates from the verdict's "clamp 1..50".
- A5 — Quantity normalization in the adapter is formatting only: `1.5`→`1,5`, `1, 5`→`1,5`, `1/2`/`1/4`/`3/4`, `N 1/2` and `N e 1/2` → decimals (the extract prompt's own example reads `1 e 1/2 → 1,5`, so a model that copies the source keeps the same reading); `1.500 g` (Italian thousand) and other fractions untouched. Reason: closes the measured `1/2` from the PDF without becoming a second quantity parser (spec 16 owns parsing).
- A6 — Ingredient names get a capital initial (the PDF gave `ceci lessati`). Reason: measured residual; matching is case-insensitive, so no effect on pantry or list.
- A7 — A `[QTY:n]` whose ingredient has an empty quantity is removed: `renderStepDescription` returns such a token raw (`step-description.ts:43-44`).
- A8 — `extractStepDuration`: two or more time expressions → null even when equal; `[DUR]` tokens that disagree → null; `un'ora` added. Reason: the JSDoc's own promise; a timer proposal must be unambiguous.
- A9 — Interim status codes: unreadable answer or truncated with nothing complete → 502. Spec 03 owns the error table and remaps them (§10); the client already shows `errorData.error`.
- A10 — `StreamLoopResult.truncated` = `max_tokens` OR still `pause_turn` after the cap: one meaning, "the answer is cut short".
- A11 — Toasts: truncated → `Il documento era troppo lungo: importate le N ricette complete` (PDF) / `La risposta dell'AI si è interrotta: …` (text), singular `importata 1 ricetta completa`; dropped > 0 → `N ricette incomplete non importate`; no recipe left and dropped > 0 → the error `L'AI ha restituito N ricette incomplete: riprova` (singular `una ricetta incompleta`) instead of the empty message, because the user must know a retry can succeed.
- A12 — The JSON text blocks are joined with `''`, not with `extractTextFromBlocks` (`'\n'`, `claude-blocks.ts:51`): a newline must not land inside a JSON string.
- A13 — Both routes export the literal `export const maxDuration = 300` and `vercel.json` gains `"fluid": true`. Platform facts (vercel.com/docs/project-configuration/vercel-json, read 2026-12-10): `fluid` enables Fluid compute for the deployment; with Fluid the Hobby plan has 300 s as default and as maximum; a `maxDuration` exported by the route file takes priority over `vercel.json`. So the 300 s no longer depend on a dashboard switch, and the owner only reads the result (§8). Measured output speed: ~130 tokens/s (live measurement of 2026-12-10, series index § 9: 5293 tokens in 40 s, 6806 in 50 s), so 300 s hold about 39,000 output tokens: an extraction answer longer than that is cut by Vercel with a 504 before it reaches `max_tokens` 64000. Today's 16000 cap (~120 s) never got there. Until spec 03 stops the stream at its own deadline (270 s) and answers the Italian `AI_TIMEOUT_ERROR`, the page reads an error body with `response.json().catch(() => ({}))`, so that 504 shows `Errore durante l'estrazione` instead of a JSON parse error. Delivering the complete recipes of an answer stopped by the deadline as `truncated` is in no spec of this series: it goes to the next planning session (area «assistente AI sulla ricetta», spec 03 § 10). Spec 03 starts from these two exports and from `"fluid": true` already in `vercel.json`, and adds the export to the routes that still lack it. Reason: D2 asks for room; the rare very long PDF gets a clean error until spec 03.
- A14 — `openTourWindows` (`scripts/collaudo-finestre.mjs`) gains the option `prepareContext`, awaited right after `browser.newContext` (line 107) and before the first page opens. It is born here because phase F replays the real PDF answer through `context.route`, which must be in place before the first navigation; later specs (04, 13) use it as is. Reason: one hook instead of a second copy of the window logic in a scratch script.
- A15 — The quantity token written after the name (`Frullate i ceci lessati sgocciolati [QTY:1]`) is closed in the prompts only: both carry "PRIMA del nome" with an example, a route test pins that text (AC15) and phase C measures it live. The adapter does not reorder a token: moving it in front of the name needs Italian grammar (article, `di`/`d'`, adjectives between name and token, as in the measured step), and the rendered `… ceci sgocciolati 240 g …` is still the right quantity on the right ingredient.

**Overturned from the verdict**
- The verdict's "title lowered only if all caps (default, subject to an owner question)" → confirmed by D23 (2026-12-10).
- The verdict's contract `streamMessageWithToolLoop(…, params: MessageCreateParamsBase, …)` → `Anthropic.Messages.MessageStreamParams`: `MessageCreateParamsBase` is not exported by the `Messages` namespace of SDK 0.110 (tsc TS2724, 2026-12-10). See §11.

---

## 4. The solution

### 4.1 Data

No Firestore field changes. `Recipe`, `Ingredient`, `Step` (`src/types/index.ts:78-122`) and
`ParsedRecipe` (`recipe-parser.ts:7-22`) are unchanged. Ids and `{{qty:id}}` are still
generated by the app, so `cooking_sessions` and saved tokens stay valid. Absent optional values
are omitted keys; `Ingredient.section`, `Step.section` and `Step.duration` are `null`, never
`undefined`. No dual read: the parser never re-reads saved documents.

### 4.2 Pure modules (written and run, see 4.7)

**New `src/lib/utils/ai-recipe-schema.ts`** — schema, types, runtime validation.

```ts
import * as z from 'zod';

/**
 * The one recipe shape the AI delivers, shared by every route that generates or extracts recipes.
 *
 * WHY A SCHEMA AND NOT MARKDOWN:
 * The model used to write a markdown grammar ("## Ingredienti per …", "[ING:n] Nome, 200 g",
 * "---\n---") that a hand-written parser read back. Every deviation (a single "---", a comma
 * inside a decimal, a bullet "•", a header in capitals) silently produced a different recipe.
 * With `output_config.format` (and the strict delivery tool of the chat) the API guarantees this
 * shape, so there is nothing left to re-read: quantity, section, duration and notes are fields.
 *
 * RULES FOR THIS SCHEMA (structured outputs, see AGENTS.md "json_schema with length constraints"):
 * - shape and types only: no minItems/maxItems, minimum/maximum, minLength/maxLength (a 400);
 *   ranges are checked by the adapter (`aiRecipesToParsed`): an out-of-range value is dropped
 * - every object has `additionalProperties: false` and lists ALL its keys in `required`;
 *   optional values are nullable, never missing
 * - keys in English, descriptions in Italian and neutral: the content rules (sections, units,
 *   [QTY:n]) live in the prompts, so `extract-recipes` can keep its fidelity rules
 * - `servings` is a non-nullable integer: the model must always state it, estimating when the
 *   source is silent; the TypeScript type stays nullable for the non-strict paths
 * - no recursion (not supported); a new field goes in `required` as nullable
 */
export interface AiRecipeIngredient {
  /** Progressive number, unique across the whole recipe; `[QTY:ref]` in a step points here. */
  ref: number;
  name: string;
  quantity: string;
  section: string | null;
}

export interface AiRecipeStep {
  text: string;
  section: string | null;
  durationMinutes: number | null;
}

export interface AiRecipe {
  title: string;
  servings: number | null;
  prepTimeMinutes: number | null;
  cookTimeMinutes: number | null;
  ingredients: AiRecipeIngredient[];
  steps: AiRecipeStep[];
  notes: string | null;
  equipment: string[];
}

export const AI_RECIPE_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Nome del piatto.' },
    servings: { type: 'integer', description: 'Numero di porzioni per cui sono scritte le quantità.' },
    prepTimeMinutes: { type: ['integer', 'null'], description: 'Minuti di lavoro attivo, riposi esclusi.' },
    cookTimeMinutes: { type: ['integer', 'null'], description: 'Minuti di cottura.' },
    ingredients: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          ref: { type: 'integer', description: 'Numero progressivo unico in tutta la ricetta, da 1.' },
          name: { type: 'string', description: 'Il prodotto, senza quantità.' },
          quantity: { type: 'string', description: 'Quantità e unità, es. "200 g", "2 spicchi", "q.b.".' },
          section: { type: ['string', 'null'], description: 'Nome della componente, es. "Per il ragù"; null se la ricetta non ha sezioni.' },
        },
        required: ['ref', 'name', 'quantity', 'section'],
        additionalProperties: false,
      },
    },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'Il passo, testo semplice.' },
          section: { type: ['string', 'null'], description: 'Stesso nome usato sugli ingredienti della componente; null se la ricetta non ha sezioni.' },
          durationMinutes: { type: ['integer', 'null'], description: 'Minuti del timer del passo; null se non ha un tempo unico e chiaro.' },
        },
        required: ['text', 'section', 'durationMinutes'],
        additionalProperties: false,
      },
    },
    notes: { type: ['string', 'null'], description: 'Note, varianti, consigli; null se assenti.' },
    equipment: { type: 'array', items: { type: 'string' }, description: 'Attrezzature particolari necessarie; vuoto se bastano quelle comuni.' },
  },
  required: ['title', 'servings', 'prepTimeMinutes', 'cookTimeMinutes', 'ingredients', 'steps', 'notes', 'equipment'],
  additionalProperties: false,
} as const;

/** Output of format-recipe and extract-recipes: `{ recipes: AiRecipe[] }`. */
export const AI_RECIPES_OUTPUT_SCHEMA = {
  type: 'object',
  properties: { recipes: { type: 'array', items: AI_RECIPE_SCHEMA } },
  required: ['recipes'],
  additionalProperties: false,
} as const;

// Runtime check of the same shape. The API guarantees it on a complete strict answer, but not on
// a refusal, a salvaged truncated answer or a non-strict tool; one bad recipe must not sink the rest,
// so each recipe is validated on its own.
const aiRecipeValidator = z.object({
  title: z.string(),
  servings: z.number().int().nullable(),
  prepTimeMinutes: z.number().int().nullable(),
  cookTimeMinutes: z.number().int().nullable(),
  ingredients: z.array(
    z.object({
      ref: z.number().int(),
      name: z.string(),
      quantity: z.string(),
      section: z.string().nullable(),
    })
  ),
  steps: z.array(
    z.object({
      text: z.string(),
      section: z.string().nullable(),
      durationMinutes: z.number().int().nullable(),
    })
  ),
  notes: z.string().nullable(),
  equipment: z.array(z.string()),
});

/**
 * Keeps the values that have the AiRecipe shape and counts the others.
 *
 * @param values - Candidate recipes (parsed JSON, never trusted)
 * @returns The valid recipes in order, and how many were rejected
 */
export function validateAiRecipes(values: unknown[]): { recipes: AiRecipe[]; invalid: number } {
  const recipes: AiRecipe[] = [];
  let invalid = 0;
  for (const value of values) {
    const result = aiRecipeValidator.safeParse(value);
    if (result.success) {
      recipes.push(result.data);
    } else {
      invalid += 1;
    }
  }
  return { recipes, invalid };
}

/**
 * Reads the text of a complete `{ recipes: [...] }` answer.
 *
 * @returns `ok: false` when the text is not JSON or has no `recipes` array — the caller answers
 *          with an error instead of an empty list, which would read as "no recipe in the PDF"
 */
export function readAiRecipesOutput(
  text: string
): { ok: true; recipes: AiRecipe[]; invalid: number } | { ok: false } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false };
  }
  const list = (parsed as { recipes?: unknown } | null)?.recipes;
  if (!Array.isArray(list)) return { ok: false };
  return { ok: true, ...validateAiRecipes(list) };
}
```

**New `src/lib/utils/ai-recipe-adapter.ts`** — `aiRecipesToParsed()`.

```ts
import { v4 as uuidv4 } from 'uuid';
import type { Ingredient, Step } from '@/types';
import type { ParsedRecipe } from '@/lib/utils/recipe-parser';
import type { AiRecipe } from './ai-recipe-schema';
import { createStepQuantityToken } from './step-description';

/**
 * Turns the recipes the AI delivered (AiRecipe, ai-recipe-schema.ts) into the ParsedRecipe the
 * preview and the save already use. Pure: no I/O, ids from `newId`.
 *
 * WHAT IT OWNS, AND WHY HERE:
 * - ids. The model never knows an Ingredient.id: it numbers ingredients (`ref`) and writes
 *   `[QTY:ref]` in a step; the adapter generates the ids and rewrites the token as
 *   `{{qty:<id>}}`. A ref is resolved inside the step's own section first, then across the
 *   recipe only if it is unique there; an ambiguous or unknown ref, or one pointing at an
 *   ingredient with no quantity, is removed (the step still names the ingredient)
 * - ranges. The schema cannot carry min/max (a 400), so values out of range are dropped here
 * - the saved format. Equipment goes into the notes as today ("Attrezzature necessarie:"),
 *   so a recipe saved from the new format is indistinguishable from an older one
 * - defence. Markdown left in a field (`**`, a ``` fence, a list marker) is cleaned up; an
 *   `[ING:n]`, `[QTY:n]` or `[DUR:n]` token is removed from every field (title, name, quantity,
 *   section, notes, equipment), except a `[QTY:n]` in a step, which is resolved as above; a dose
 *   written as a section ("per 4 persone", "Dosi per 4-6 persone") becomes `servings`; one
 *   section written in two cases ("Per il Ragù" / "per il ragù") keeps its first spelling
 *
 * It never emits `undefined` for a key it sets: an absent optional value is an omitted key.
 */

const SERVINGS_MAX = 100;
const RECIPE_MINUTES_MAX = 2880;
const STEP_MINUTES_MAX = 9999;

/** "per 4 persone", "(per 6 porzioni)", "Dosi per 4-6 persone", "Per 1 persona": the first number wins. */
const DOSE_AS_SECTION =
  /^\(?\s*(?:dosi\s+)?per\s+(\d+)(?:\s*[-–]\s*\d+)?\s+(?:persone|persona|porzioni|porzione)\s*\)?$/i;

/** Any model token, with or without a space after the colon ("[QTY: 1]"). */
const AI_TOKEN = /\[(?:ING|QTY|DUR):\s*\d+\]/gi;
const STEP_QTY_TOKEN = /\[QTY:\s*(\d+)\]/gi;
const STEP_OTHER_TOKEN = /\[(?:ING|DUR):\s*\d+\]/gi;

export function aiRecipesToParsed(
  recipes: AiRecipe[],
  newId: () => string = uuidv4
): { recipes: ParsedRecipe[]; dropped: number } {
  const parsed: ParsedRecipe[] = [];
  let dropped = 0;
  for (const recipe of recipes) {
    const result = adaptRecipe(recipe, newId);
    if (result) {
      parsed.push(result);
    } else {
      dropped += 1;
    }
  }
  return { recipes: parsed, dropped };
}

function adaptRecipe(recipe: AiRecipe, newId: () => string): ParsedRecipe | null {
  let servingsFromSection: number | null = null;
  const spellingByKey = new Map<string, string>();
  const readSection = (raw: string | null): string | null => {
    const { name, servings } = normalizeSectionName(raw);
    if (servings !== null && servingsFromSection === null) servingsFromSection = servings;
    if (name === null) return null;
    // One section, one spelling: the first one met (ingredients first, then steps).
    const key = sectionKey(name);
    if (!spellingByKey.has(key)) spellingByKey.set(key, name);
    return spellingByKey.get(key)!;
  };

  // Ingredients: ids, cleaned name and quantity, and the ref lookup tables.
  const ingredients: Ingredient[] = [];
  const refsBySection = new Map<string, Map<number, string[]>>();
  const refsGlobal = new Map<number, string[]>();
  const quantityById = new Map<string, string>();
  for (const item of recipe.ingredients) {
    const name = capitalizeFirst(cleanText(stripAiTokens(item.name)));
    if (!name) continue;
    const id = newId();
    const section = readSection(item.section);
    const quantity = normalizeAiQuantity(cleanText(stripAiTokens(item.quantity)));
    ingredients.push({ id, name, quantity, section });
    quantityById.set(id, quantity);
    pushRef(refsGlobal, item.ref, id);
    const key = sectionKey(section);
    if (!refsBySection.has(key)) refsBySection.set(key, new Map());
    pushRef(refsBySection.get(key)!, item.ref, id);
  }

  // Steps: section order by first appearance, tokens resolved, out-of-range durations dropped.
  const rawSteps = recipe.steps
    .map((step) => ({ ...step, section: readSection(step.section) }))
    .filter((step) => cleanText(stripAiTokens(step.text)) !== '');
  const hasSections = rawSteps.some((step) => step.section !== null);
  const sectionRank = new Map<string, number>();
  const steps: Step[] = rawSteps.map((step, index) => {
    const key = sectionKey(step.section);
    if (!sectionRank.has(key)) sectionRank.set(key, sectionRank.size + 1);
    const text = cleanText(step.text.replace(STEP_OTHER_TOKEN, ' ')).replace(STEP_QTY_TOKEN, (_match, ref: string) => {
      const id = resolveRef(Number(ref), key, refsBySection, refsGlobal);
      return id && quantityById.get(id) ? createStepQuantityToken(id) : '';
    });
    return {
      id: newId(),
      order: index + 1,
      description: text.replace(/\s{2,}/g, ' ').replace(/\s+([,.;:])/g, '$1').trim(),
      section: step.section,
      // Same values the markdown parser saved: 0 on a flat recipe, 1..n by first appearance.
      sectionOrder: hasSections ? sectionRank.get(key)! : 0,
      duration: inRange(step.durationMinutes, 1, STEP_MINUTES_MAX),
    };
  });

  if (ingredients.length === 0 || steps.length === 0) return null;

  const result: ParsedRecipe = {
    title: normalizeTitle(cleanText(stripAiTokens(recipe.title))) || 'Ricetta senza titolo',
    ingredients,
    steps,
  };
  const servings = inRange(recipe.servings, 1, SERVINGS_MAX) ?? inRange(servingsFromSection, 1, SERVINGS_MAX);
  if (servings !== null) result.servings = servings;
  const prepTime = inRange(recipe.prepTimeMinutes, 1, RECIPE_MINUTES_MAX);
  if (prepTime !== null) result.prepTime = prepTime;
  const cookTime = inRange(recipe.cookTimeMinutes, 1, RECIPE_MINUTES_MAX);
  if (cookTime !== null) result.cookTime = cookTime;
  const notes = buildNotes(recipe.notes, recipe.equipment);
  if (notes) result.notes = notes;
  return result;
}

function pushRef(map: Map<number, string[]>, ref: number, id: string): void {
  const ids = map.get(ref) ?? [];
  ids.push(id);
  map.set(ref, ids);
}

function sectionKey(section: string | null): string {
  return section === null ? '\u0000' : section.toLowerCase();
}

/** Section first; then the whole recipe, only when the ref is unique there. */
function resolveRef(
  ref: number,
  key: string,
  refsBySection: Map<string, Map<number, string[]>>,
  refsGlobal: Map<number, string[]>
): string | null {
  const inSection = refsBySection.get(key)?.get(ref) ?? [];
  if (inSection.length === 1) return inSection[0];
  if (inSection.length > 1) return null;
  const anywhere = refsGlobal.get(ref) ?? [];
  return anywhere.length === 1 ? anywhere[0] : null;
}

/** Integer inside [min, max], else null (an out-of-range value is dropped, never bent). */
function inRange(value: number | null | undefined, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  return rounded >= min && rounded <= max ? rounded : null;
}

/** Removes every model token; cleanText collapses the spaces left behind. */
function stripAiTokens(text: string): string {
  return text.replace(AI_TOKEN, ' ');
}

/**
 * Plain text, one line: drops markdown emphasis, code fences, a leading list marker and
 * collapses whitespace. The app stores and shows recipe text as typed.
 */
function cleanText(text: string): string {
  return text
    .replace(/```[a-z]*/gi, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/\*\*/g, '')
    // Italic only between non-digits: "2*3 minuti" is a product, not emphasis.
    .replace(/(?<!\d)\*([^*\s][^*]*?)\*(?!\d)/g, '$1')
    .replace(/^\s*(?:[-•*]|\d+[.)])\s+/, '')
    .replace(/^#+\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Section name as the app stores it, or null. A dose written as a section ("per 4 persone",
 * "(per 6 porzioni)", "Dosi per 4-6 persone") is not a component: it becomes null and hands its number to servings.
 */
function normalizeSectionName(raw: string | null): { name: string | null; servings: number | null } {
  if (raw === null) return { name: null, servings: null };
  const name = cleanText(stripAiTokens(raw)).replace(/[\s:]+$/, '');
  if (!name) return { name: null, servings: null };
  const dose = name.match(DOSE_AS_SECTION);
  if (dose) return { name: null, servings: Number(dose[1]) };
  if (name.toLowerCase().startsWith('per ')) return { name: 'Per' + name.substring(3), servings: null };
  return { name: capitalizeFirst(name), servings: null };
}

function capitalizeFirst(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The title as the model or the PDF wrote it ("Torta Sacher" stays). Only a title with no
 * lowercase letter at all ("PATATE AL FORNO") is lowered, keeping the first capital.
 */
function normalizeTitle(title: string): string {
  const hasLetter = /\p{L}/u.test(title);
  if (hasLetter && title === title.toUpperCase()) {
    const lower = title.toLowerCase();
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  }
  return capitalizeFirst(title);
}

/**
 * Formatting only: decimal point → comma ("1.5" → "1,5", but "1.500 g" is an Italian thousand
 * and stays), a stray space after a decimal comma ("1, 5 kg" → "1,5 kg") and the three common
 * fractions ("1/2", "1 1/2", "1 e 1/2", "1/4", "3/4"). Any other fraction stays as written.
 * The comma rule relies on what the schema asks, one amount per field: two amounts written as
 * a list ("3, 2 tuorli") would be joined into "3,2 tuorli". No probe answer had that form.
 */
export function normalizeAiQuantity(quantity: string): string {
  const FRACTIONS: Record<string, number> = { '1/2': 0.5, '1/4': 0.25, '3/4': 0.75 };
  return quantity
    .replace(/(\d),\s+(\d)/g, '$1,$2')
    .replace(/(\d)\.(\d{1,2})(?!\d)/g, '$1,$2')
    .replace(/(?:(\d+)\s+(?:e\s+)?)?\b([13])\/([24])\b/g, (match, whole: string | undefined, num: string, den: string) => {
      const fraction = FRACTIONS[`${num}/${den}`];
      if (fraction === undefined) return match;
      const value = (whole ? Number(whole) : 0) + fraction;
      return String(value).replace('.', ',');
    });
}

/** Notes text, then the equipment block in the format older recipes already carry. */
function buildNotes(notes: string | null, equipment: string[]): string {
  const text = (notes ?? '')
    .split('\n')
    .map((line) =>
      stripAiTokens(line)
        .replace(/```[a-z]*/gi, '')
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .replace(/\*\*/g, '')
        .replace(/[ \t]{2,}/g, ' ')
        .trim()
    )
    .filter(Boolean)
    .join('\n');
  const items = equipment.map((item) => cleanText(stripAiTokens(item))).filter(Boolean);
  if (items.length === 0) return text;
  const block = 'Attrezzature necessarie:\n' + items.map((item) => `- ${item}`).join('\n');
  return text ? `${text}\n\n${block}` : block;
}
```

**New `src/lib/utils/salvage-json.ts`** — `salvageCompleteRecipes()`.

```ts
/**
 * Recovers the recipes that were fully written before an answer was cut off.
 *
 * WHY: with `output_config.format` the answer is one JSON object `{"recipes":[{…},{…},…]}`.
 * When the model hits `max_tokens` the text simply stops, and `JSON.parse` loses every recipe,
 * including the ones already complete. This scanner walks the `recipes` array with a balanced
 * brace count that respects strings and escapes, and returns each element whose closing brace
 * arrived. The SDK's internal partial-JSON parser is not used: it lives under `_vendor`, not a
 * public API.
 *
 * @param text - The raw text of the answer (complete or truncated)
 * @returns The complete elements of `recipes`, parsed but NOT validated (the caller validates
 *          them one by one), and `complete: true` only if the array's closing `]` was reached
 */
export function salvageCompleteRecipes(text: string): { recipes: unknown[]; complete: boolean } {
  const key = text.search(/"recipes"\s*:\s*\[/);
  if (key === -1) return { recipes: [], complete: false };
  let i = text.indexOf('[', key) + 1;

  const recipes: unknown[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;

  for (; i < text.length; i++) {
    const char = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
    } else if (char === '{' || char === '[') {
      if (depth === 0 && char === '{') start = i;
      depth += 1;
    } else if (char === '}' || char === ']') {
      if (depth === 0) {
        // The `]` that closes `recipes` itself.
        return { recipes, complete: char === ']' };
      }
      depth -= 1;
      if (depth === 0 && char === '}' && start !== -1) {
        try {
          recipes.push(JSON.parse(text.slice(start, i + 1)));
        } catch {
          // A malformed element is skipped; the scan goes on with the next one.
        }
        start = -1;
      }
    }
  }
  return { recipes, complete: false };
}
```

**`src/lib/utils/claude-blocks.ts`** — append after `isRefusal` (line 125, end of file):

```ts
/**
 * Tells whether the answer stopped at `max_tokens`: its text may end mid-sentence, and on the
 * `json_schema` routes mid-JSON, so `JSON.parse` would throw. Checked right after `isRefusal`.
 *
 * @param stopReason - `stop_reason` of the final response
 */
export function isTruncated(stopReason: string | null | undefined): boolean {
  return stopReason === 'max_tokens';
}
```

**`src/lib/utils/recipe-parser.ts`** — replace `extractStepDuration` (lines 324-390, JSDoc
included) with the function below; signature unchanged
`extractStepDuration(raw: string): { description: string; duration: number | null }`. Nothing
else in the file changes in this spec (A1). Add one line to the JSDoc of
`parseExtractedRecipes` (line 24-26): `Only the chat still produces this markdown; extraction
and formatting deliver JSON (ai-recipe-schema.ts).`

```ts
/**
 * Extracts step duration from a raw step description string.
 *
 * Two-pass strategy:
 * 1. Explicit AI token [DUR:N] — every token is stripped from the text; the duration is N when
 *    all the tokens agree, null when they disagree
 * 2. Italian heuristic — for steps without a token (the form's "Auto-rileva durate" on saved
 *    recipes, and the markdown chat until it moves to structured output)
 *
 * Heuristic rules:
 * - exactly ONE time expression in the step gives its value; two or more give null
 *   ("riposa 2 ore, poi cuoci 10 minuti" has no single timer to propose)
 * - range "10-15 minuti" → the higher value, counted as one expression
 * - hours to minutes ("1 ora" → 60, "un'ora" → 60, "1,5 ore" → 90, "mezz'ora" → 30)
 * - "1 ora e 30 minuti" and "1 ora e mezza" are ONE expression (90)
 * - "e mezzo" on minutes rounds up ("1 minuto e mezzo" → 2); seconds round up to 1 minute
 * - temperatures ("180°C", "180 gradi") are not times and never count
 *
 * Exported so the recipe form can reuse the same logic for the
 * "Auto-rileva durate" action on already-saved recipes.
 *
 * @returns cleaned description (tokens stripped) and duration in minutes or null
 */
export function extractStepDuration(raw: string): { description: string; duration: number | null } {
  // Pass 1: explicit [DUR:N] tokens emitted by an AI prompt
  const tokens = [...raw.matchAll(/\[DUR:(\d+)\]/gi)].map((match) => Math.max(1, parseInt(match[1], 10)));
  if (tokens.length > 0) {
    const description = raw.replace(/\s*\[DUR:\d+\]/gi, '').replace(/\s{2,}/g, ' ').trim();
    const agree = tokens.every((value) => value === tokens[0]);
    return { description, duration: agree ? tokens[0] : null };
  }

  // Pass 2: Italian time expressions. Each pattern consumes what it matched, so a combined
  // "1 ora e 30 minuti" is not counted again as "1 ora" and "30 minuti".
  let text = ` ${raw.toLowerCase().replace(/[’`]/g, "'")} `;
  const found: number[] = [];
  const NUM = '(\\d+(?:[.,]\\d+)?)';
  const toNumber = (value: string) => parseFloat(value.replace(',', '.'));
  const take = (pattern: RegExp, toMinutes: (match: RegExpMatchArray) => number) => {
    text = text.replace(pattern, (...args) => {
      found.push(toMinutes(args as unknown as RegExpMatchArray));
      return ' ';
    });
  };
  const HOURS = "(?:or[ae]|h)\\b";
  const MINUTES = '(?:minuti|minuto|min)\\b';

  // Ranges: "10-15 minuti", "1-2 ore" → higher value
  take(new RegExp(`(\\d+)\\s*[-–]\\s*(\\d+)\\s*${MINUTES}`, 'g'), (m) => parseInt(m[2], 10));
  take(new RegExp(`(\\d+)\\s*[-–]\\s*(\\d+)\\s*${HOURS}`, 'g'), (m) => parseInt(m[2], 10) * 60);
  // Combined: "1 ora e 30 minuti", "1 h 30 min", "un'ora e 15 minuti"
  take(new RegExp(`(\\d+|\\bun'?\\s?)\\s*${HOURS}\\s*(?:e\\s*)?(\\d+)\\s*${MINUTES}`, 'g'), (m) =>
    (/\d/.test(m[1]) ? parseInt(m[1], 10) : 1) * 60 + parseInt(m[2], 10));
  // "1 ora e mezza/o", "un'ora e mezza"
  take(new RegExp(`(\\d+|\\bun'?\\s?)\\s*${HOURS}\\s*e\\s*mezz[ao]\\b`, 'g'), (m) =>
    (/\d/.test(m[1]) ? parseInt(m[1], 10) : 1) * 60 + 30);
  // "mezz'ora", "mezza ora"
  take(/\bmezz[a']\s?ora\b/g, () => 30);
  // "1 minuto e mezzo"
  take(new RegExp(`(\\d+)\\s*${MINUTES}\\s*e\\s*mezzo\\b`, 'g'), (m) => Math.ceil(parseInt(m[1], 10) + 0.5));
  // Hours: "2 ore", "1,5 ore", "un'ora"
  take(new RegExp(`${NUM}\\s*${HOURS}`, 'g'), (m) => Math.round(toNumber(m[1]) * 60));
  take(/\bun'?\s?ora\b/g, () => 60);
  // Minutes: "10 minuti", "5 min"
  take(new RegExp(`${NUM}\\s*${MINUTES}`, 'g'), (m) => Math.ceil(toNumber(m[1])));
  // Seconds: "30 secondi" → ceil to 1 min minimum
  take(/(\d+)\s*secondi\b/g, (m) => Math.max(1, Math.ceil(parseInt(m[1], 10) / 60)));

  if (found.length !== 1 || !(found[0] > 0)) {
    return { description: raw, duration: null };
  }
  return { description: raw, duration: found[0] };
}
```

### 4.3 Server modules

**New `src/lib/api/claude-stream-loop.ts`** — `AiPhase`, `streamMessageWithToolLoop()`.
`claude-tool-loop.ts` stays for the chat (its only caller, `chat-recipe/route.ts:361`) until
spec 02.

```ts
import Anthropic from '@anthropic-ai/sdk';
import { isTruncated } from '@/lib/utils/claude-blocks';

/**
 * Streams a message and transparently resumes it while the server keeps pausing.
 *
 * WHY STREAMING (server side only):
 * The recipe routes ask for large answers (`max_tokens` 32000-64000, owner's choice: quality
 * over cost). The SDK refuses a non-streaming call whose `max_tokens` could outlast its
 * timeout (about 21,333 tokens measured on SDK 0.110, 2026-12-10), so these calls must stream.
 * The client still receives one JSON answer; the stream ends here, in `finalMessage()`.
 *
 * PAUSE_TURN:
 * With a server-side tool (web search) the API stops after 10 iterations and answers
 * `stop_reason: 'pause_turn'` on HTTP 200. Resume by sending the conversation back with the
 * paused assistant turn appended and NO new user message (a "Continua." reads as a new
 * instruction and the model starts over). Same protocol as `createMessageWithToolLoop`.
 *
 * PHASES:
 * `onPhase` reports what the model is doing, from `content_block_start`: a thinking block →
 * 'thinking', a server tool call → 'searching' (web search, including the `code_execution`
 * calls its dynamic filtering makes), a text or tool_use block → 'writing'. Reported only
 * when it changes.
 */

export type AiPhase = 'thinking' | 'searching' | 'writing';

/** Continuations allowed before giving up, so a pathological turn can't loop forever. */
const MAX_CONTINUATIONS = 5;

export interface StreamLoopResult {
  /** Every content block across the first response and all continuations, in order. */
  blocks: Anthropic.Messages.ContentBlock[];
  /** The final response's stop reason. */
  stopReason: Anthropic.Messages.StopReason | null;
  /** True when the answer was cut short: `max_tokens`, or still paused after the resume cap. */
  truncated: boolean;
  /** Token usage of each request, in order (one per continuation). */
  usage: Anthropic.Messages.Usage[];
  /** How many resume requests were needed (0 when the first response completed). */
  continuations: number;
}

export async function streamMessageWithToolLoop(
  anthropic: Anthropic,
  params: Anthropic.Messages.MessageStreamParams,
  options?: { onPhase?: (phase: AiPhase) => void; maxContinuations?: number; label?: string }
): Promise<StreamLoopResult> {
  const maxContinuations = options?.maxContinuations ?? MAX_CONTINUATIONS;
  const label = options?.label ?? 'stream-loop';
  let lastPhase: AiPhase | null = null;

  const run = async (request: Anthropic.Messages.MessageStreamParams) => {
    const stream = anthropic.messages.stream(request);
    stream.on('streamEvent', (event) => {
      if (event.type !== 'content_block_start') return;
      const phase = phaseOf(event.content_block.type);
      if (phase && phase !== lastPhase) {
        lastPhase = phase;
        options?.onPhase?.(phase);
      }
    });
    return stream.finalMessage();
  };

  let response = await run(params);
  // Token accounting (Vercel logs), one line per request including resumes.
  console.info(`[ai-usage] ${label}`, response.usage);
  const blocks: Anthropic.Messages.ContentBlock[] = [...response.content];
  const usage: Anthropic.Messages.Usage[] = [response.usage];
  const messages = [...params.messages];
  let continuations = 0;

  while (response.stop_reason === 'pause_turn' && continuations < maxContinuations) {
    messages.push({ role: 'assistant', content: response.content });
    response = await run({ ...params, messages });
    console.info(`[ai-usage] ${label} (resume)`, response.usage);
    blocks.push(...response.content);
    usage.push(response.usage);
    continuations += 1;
  }

  return {
    blocks,
    stopReason: response.stop_reason,
    truncated: isTruncated(response.stop_reason) || response.stop_reason === 'pause_turn',
    usage,
    continuations,
  };
}

function phaseOf(blockType: string): AiPhase | null {
  if (blockType === 'thinking' || blockType === 'redacted_thinking') return 'thinking';
  if (blockType === 'server_tool_use') return 'searching';
  if (blockType === 'text' || blockType === 'tool_use') return 'writing';
  return null;
}
```

**New `src/lib/api/deliver-ai-recipes.ts`** — `deliverAiRecipes()`, `AI_UNREADABLE_ERROR`,
`AI_TRUNCATED_EMPTY_ERROR`.

```ts
import type { ParsedRecipe } from '@/lib/utils/recipe-parser';
import { readAiRecipesOutput, validateAiRecipes, type AiRecipe } from '@/lib/utils/ai-recipe-schema';
import { aiRecipesToParsed } from '@/lib/utils/ai-recipe-adapter';
import { salvageCompleteRecipes } from '@/lib/utils/salvage-json';

/** Shown when the answer cannot be read at all, or was cut before a single complete recipe. */
export const AI_UNREADABLE_ERROR = "La risposta dell'AI non è leggibile. Riprova.";
export const AI_TRUNCATED_EMPTY_ERROR =
  "La risposta dell'AI si è interrotta prima di completare una ricetta. Riprova con un testo o un PDF più corto.";

/**
 * From the `json_schema` answer of format-recipe / extract-recipes to the recipes the client
 * receives. Called after `isRefusal`. Pure apart from one log line.
 *
 * - complete answer: `JSON.parse` + per-recipe validation + adapter
 * - truncated answer (`max_tokens`): the recipes already closed are salvaged and delivered with
 *   `truncated: true`; with none, an error (an empty list would read as "no recipe found")
 * - unreadable answer: an error, never an empty list
 *
 * `dropped` counts every recipe lost on the way: invalid shape, or no ingredient / no step.
 */
export function deliverAiRecipes(
  result: { blocks: unknown[]; truncated: boolean },
  label: string
):
  | { ok: true; recipes: ParsedRecipe[]; dropped: number; truncated: boolean }
  | { ok: false; error: string } {
  // Joined with no separator: a JSON answer split across text blocks must not get a newline
  // inside a string value (extractTextFromBlocks joins with a newline, which suits prose).
  const text = result.blocks
    .filter((block): block is { type: 'text'; text: string } =>
      typeof block === 'object' && block !== null && (block as { type?: unknown }).type === 'text' && typeof (block as { text?: unknown }).text === 'string')
    .map((block) => block.text)
    .join('');

  let candidates: { recipes: AiRecipe[]; invalid: number };
  if (result.truncated) {
    candidates = validateAiRecipes(salvageCompleteRecipes(text).recipes);
  } else {
    const read = readAiRecipesOutput(text);
    if (!read.ok) {
      console.warn(`[ai-format] ${label} unreadable answer (${text.length} chars)`);
      return { ok: false, error: AI_UNREADABLE_ERROR };
    }
    candidates = read;
  }

  const { recipes, dropped } = aiRecipesToParsed(candidates.recipes);
  const lost = dropped + candidates.invalid;
  if (lost > 0 || result.truncated) {
    console.warn(`[ai-format] ${label} delivered ${recipes.length}, lost ${lost}, truncated ${result.truncated}`);
  }
  if (result.truncated && recipes.length === 0) {
    return { ok: false, error: AI_TRUNCATED_EMPTY_ERROR };
  }
  return { ok: true, recipes, dropped: lost, truncated: result.truncated };
}
```

**New `src/lib/api/ai-recipe-prompts.ts`** — `RECIPE_FIELD_RULES` (measured on 2026-12-10,
plus: `[QTY:n]` "PRIMA del nome", proper-noun examples in `title`, "Le dosi non sono una
sezione").

```ts
/**
 * Content rules for recipes the AI GENERATES or REWRITES (format-recipe now, chat-recipe next).
 *
 * The schema (ai-recipe-schema.ts) fixes the shape; these rules fix the content of each field.
 * One constant instead of two mirrored copies: format and chat cannot drift apart.
 *
 * SCOPE: it carries the prescriptive sections rule ("components → you MUST create sections"),
 * so extract-recipes must NOT use it — extraction promises fidelity to the PDF and has its own
 * rules in EXTRACTION_PROMPT (AGENTS.md §7 "Prescriptive Sections Scope").
 */
export const RECIPE_FIELD_RULES = `REGOLE PER LE RICETTE:
- title: il nome del piatto con l'iniziale maiuscola; i nomi propri restano maiuscoli ("Torta della nonna Pina", "Spaghetti alla Nerano").
- servings: sempre un numero intero. Se la fonte o l'utente non lo dicono, scegli tu le porzioni per cui scrivi le quantità.
- prepTimeMinutes e cookTimeMinutes: minuti interi di lavoro attivo e di cottura. Riposo, lievitazione e marinatura NON entrano in prepTimeMinutes: scrivili nel passo e, se utile, in notes. null se non sei ragionevolmente sicuro.
- ingredients: ref è un numero progressivo unico in tutta la ricetta, da 1, anche quando ci sono sezioni.
  - name: solo il prodotto da comprare ("Burro", "Pomodori pelati", "Farina 00"). Aggettivi e preparazioni (morbido, fuso, tritato, a cubetti, sgocciolati, a temperatura ambiente) vanno nel passo che usa l'ingrediente, non nel nome. Niente parentesi e niente virgole nel nome.
  - quantity: solo quantità e unità ("200 g", "2 spicchi", "1,5 kg", "q.b."). Unità metriche italiane (g, kg, ml, l, cucchiai, cucchiaini), decimali con la virgola, niente frazioni (0,5 e non 1/2).
- steps: un passo raccoglie le azioni di una stessa fase di lavoro ("Taglia le zucchine a rondelle e grigliale 3 minuti per lato finché sono dorate"). Né una micro-azione per passo, né un'intera preparazione in un passo solo.
  - Quando il passo cita la quantità intera di un ingrediente, scrivi [QTY:n] al posto del numero e dell'unità, PRIMA del nome, con n = ref dell'ingrediente, e scrivi comunque il nome ("Versa [QTY:1] di pasta nell'acqua"). Se ne usi solo una parte ("metà del burro") scrivilo a parole, senza [QTY:n].
  - durationMinutes: i minuti del timer, solo se il passo ha UN tempo di attesa o cottura chiaro; null se il tempo è un intervallo, è ambiguo, o il passo ha più tempi diversi.
- section: se il piatto ha componenti logicamente distinte (impasto + farcitura, pasta + condimento, base + crema, ripieno + salsa) DEVI dividere la ricetta in sezioni: lo stesso nome ("Per il ragù") sugli ingredienti e sui passi di quella componente, nell'ordine in cui si preparano. Una ricetta a componente unica ha section null ovunque. Le dosi ("per 4 persone") non sono una sezione: vanno in servings.
- notes: varianti, conservazione, consigli; null se non ce ne sono.
- equipment: solo attrezzature particolari (planetaria, stampo da 24 cm); lista vuota se bastano pentole e coltelli. Le attrezzature non sono passi.
- Ogni campo è testo semplice: niente asterischi, cancelletti, trattini d'elenco o altri simboli di formattazione.`;
```

### 4.4 Routes

**`src/app/api/format-recipe/route.ts`** (header comment, prompt, call and response rewritten; everything
else unchanged). The markdown `FORMAT_RECIPE_PROMPT` (31-131) and the header comment (8-30)
are replaced; the auth, key, body and family-context checks (147-185) are unchanged; the
`messages.create` call and the response (187-230) become:

```ts
const FORMAT_RECIPE_PROMPT = `L'utente ha scritto o incollato il testo di una ricetta in formato libero. Il testo potrebbe essere non strutturato, incompleto o provenire da fonti diverse (appunti, siti web, dettatura).

Il tuo compito è restituire questa ricetta strutturata e completa nei campi previsti: una sola voce in recipes.

- Usa il titolo fornito dall'utente, o deducilo dagli ingredienti e dal procedimento.
- Se l'utente non ha indicato una quantità, usa giudizio culinario ragionevole o scrivi "q.b.".
- Se il testo originale è vago, espandi i passi con dettagli culinari ragionevoli e corretti (temperature, tempi, tecnica), mantenendo l'ordine cronologico.
- Elimina gli ingredienti che il procedimento non usa mai; se il procedimento è troppo scarno per capirlo ("unire il tutto", "aggiungere i restanti ingredienti"), tienili tutti. In caso di dubbio, tieni l'ingrediente.
- Usa i nomi delle sezioni come li ha scritti l'utente, mantenendo "Per" se presente ("Per il sugo").
- Usa terminologia culinaria italiana corretta e conserva i nomi regionali o dialettali.

${RECIPE_FIELD_RULES}`;

/** Room for adaptive thinking plus the JSON of a long recipe (owner: quality over cost). */
const FORMAT_MAX_TOKENS = 32000;

/**
 * Vercel function limit: 300 s, the Hobby ceiling with Fluid compute (vercel.json "fluid": true).
 * A literal on purpose: Next reads route segment config statically, never from an import.
 */
export const maxDuration = 300;

// … inside POST, after the unchanged checks:
    const anthropic = new Anthropic({ apiKey });
    const result = await streamMessageWithToolLoop(
      anthropic,
      {
        model: AI_MODEL,
        max_tokens: FORMAT_MAX_TOKENS,
        // Adaptive thinking at low effort: light reasoning helps the ingredient/procedure
        // coherence check and the expansion of vague steps, at near no-thinking latency.
        thinking: { type: 'adaptive' },
        output_config: { effort: 'low', format: { type: 'json_schema', schema: AI_RECIPES_OUTPUT_SCHEMA } },
        system: 'Sei un esperto culinario italiano. Il tuo compito è prendere testo grezzo di una ricetta e restituirlo in modo preciso, completo e professionale, rispettando la tradizione culinaria italiana.',
        messages: [
          {
            role: 'user',
            content: `${FORMAT_RECIPE_PROMPT}\n\n${familyContext.promptContext}TESTO DELL'UTENTE:\n\n${text.trim()}`,
          },
        ],
      },
      { label: 'format-recipe' }
    );

    // A refusal arrives on HTTP 200 and may not match the schema: answer it explicitly.
    if (isRefusal(result.stopReason)) {
      return NextResponse.json({ error: AI_REFUSAL_ERROR }, { status: 422 });
    }

    const delivered = deliverAiRecipes(result, 'format-recipe');
    if (!delivered.ok) {
      return NextResponse.json({ error: delivered.error }, { status: 502 });
    }

    return NextResponse.json({
      success: true,
      recipes: delivered.recipes,
      dropped: delivered.dropped,
      truncated: delivered.truncated,
      userCategories,
      metadata: { model: AI_MODEL, source: 'text' },
    });
```

**`src/app/api/extract-recipes/route.ts`** (same treatment). `EXTRACTION_PROMPT` (32-152) is
replaced; the scope note (26-31) is kept, with its first line extended to "do NOT use RECIPE_FIELD_RULES nor mirror the prescriptive sections rule here", "§3 below only preserves…" rewritten as "The rules below only preserve the section names already there" (the new prompt has no numbered sections), and one line added: "The orphan-ingredient rule is mirrored in FORMAT_RECIPE_PROMPT (format-recipe): change both."; validation (188-230) unchanged; the
call and the response (232-290) mirror format with `EXTRACT_MAX_TOKENS = 64000`, the same
`export const maxDuration = 300` with the same comment, the `document` block first, label `extract-recipes`, `metadata: { model: AI_MODEL, fileSize: file.size }`.
The prompt (measured version plus the three residual fixes: fractions → decimals, `[QTY:n]`
before the name with an example, section names verbatim kept from today's §3):

```ts
const EXTRACTION_PROMPT = `Estrai dal PDF allegato tutte le ricette presenti, una voce di recipes per ricetta, restando fedele al documento: non riscrivere, non arricchire, non accorpare.

- Il documento può avere un indice all'inizio: l'indice non è una ricetta, ma usalo come elenco di controllo per non saltarne nessuna. Estrai le ricette nell'ordine in cui appaiono, anche quelle brevi. Ignora introduzioni e pagine senza ricette.
- title: il titolo del documento; se è tutto in maiuscolo, scrivilo con la sola iniziale maiuscola, tenendo maiuscoli i nomi propri.
- section: SOLO se il documento divide già la ricetta in componenti con un proprio titolo; copia quel nome parola per parola, con "Per", "La", "Il" se presenti ("Per i pomodorini confit", "La genovese"). Altrimenti section è null. Le dosi ("per 4 persone") non sono una sezione: vanno in servings.
- servings: il numero scritto nel documento; se manca, stima tu le porzioni dalle quantità.
- prepTimeMinutes e cookTimeMinutes: solo se il documento li indica, altrimenti null. I riposi non entrano in prepTimeMinutes.
- ingredients: ref è un numero progressivo unico in tutta la ricetta, da 1, anche quando ci sono sezioni.
  - name: il prodotto com'è nel documento, senza la quantità. Aggettivi e preparazioni che il documento mette accanto al nome (morbido, sgocciolati, tritato) vanno nel passo che usa l'ingrediente.
  - quantity: quantità e unità del documento, decimali con la virgola; le frazioni diventano decimali (1/2 → 0,5; 1 e 1/2 → 1,5).
- steps: un passo per fase di lavoro, nell'ordine del documento.
  - Quando un passo cita la quantità intera di un ingrediente, scrivi [QTY:n] al posto del numero e dell'unità, PRIMA del nome, con n = ref dell'ingrediente, e scrivi comunque il nome ("Frullate [QTY:1] di ceci con l'uovo"). Se il passo ne usa solo una parte, scrivilo a parole senza [QTY:n].
  - durationMinutes: solo se il passo ha un tempo unico e chiaro; null se è un intervallo, è ambiguo o ci sono più tempi.
- Elimina gli ingredienti che il procedimento non usa mai: quasi sempre sono refusi della fonte. Se il procedimento è sintetico ("unire il tutto", "aggiungere i restanti ingredienti"), tienili tutti. In caso di dubbio, tieni l'ingrediente.
- notes: le "NOTA BENE", i suggerimenti, le varianti, i consigli e i riferimenti a video o immagini del documento; null se non ce ne sono.
- equipment: le attrezzature particolari citate (planetaria, stampo da 24 cm), non come passi.
- Ogni campo è testo semplice, senza asterischi, cancelletti o altri simboli di formattazione.`;
```

Both routes import `streamMessageWithToolLoop`, `deliverAiRecipes`, `AI_RECIPES_OUTPUT_SCHEMA`;
format also `RECIPE_FIELD_RULES`. Order of checks after the call: `isRefusal` → 422;
`deliverAiRecipes` (`!ok` → 502); 200.

**`vercel.json`** — one key added after `"framework": "nextjs"`, the other five unchanged:
`"fluid": true`. It turns Fluid compute on for every deployment, so the 300 s of `maxDuration`
hold whatever the dashboard said before (A13).

### 4.5 Page, component and tour script

**`src/app/(dashboard)/assistente-ai/page.tsx`**
- `processExtractedMarkdown` (181-196) → `processDeliveredRecipes(data, emptyMessage, truncatedMessage)`:

```ts
  /**
   * Shared post-processing for the PDF and text modes: the routes already deliver
   * ParsedRecipe[] (schema + server adapter), so this only reports what arrived and enriches it.
   *
   * @param data - Route answer: `recipes`, `dropped` (recipes lost on the server) and `truncated`
   * @param emptyMessage - Error shown when no recipe arrived
   * @param truncatedMessage - Builds the notice for an answer cut short (N = recipes kept)
   */
  const processDeliveredRecipes = async (
    data: { recipes?: unknown; dropped?: unknown; truncated?: unknown },
    emptyMessage: string,
    truncatedMessage: (count: number) => string
  ) => {
    const parsedRecipes = Array.isArray(data.recipes) ? (data.recipes as ParsedRecipe[]) : [];
    const dropped = typeof data.dropped === 'number' ? data.dropped : 0;

    if (parsedRecipes.length === 0) {
      // Recipes arrived but none was usable: say so, a retry usually succeeds.
      if (dropped > 0) {
        throw new Error(`L'AI ha restituito ${dropped === 1 ? 'una ricetta incompleta' : `${dropped} ricette incomplete`}: riprova`);
      }
      throw new Error(emptyMessage);
    }

    if (data.truncated === true) {
      toast(truncatedMessage(parsedRecipes.length), { duration: 8000 });
    }
    if (dropped > 0) {
      toast(`${dropped} ricett${dropped === 1 ? 'a incompleta non importata' : 'e incomplete non importate'}`, { duration: 8000 });
    }

    // Two-phase AI workflow:
    // Phase 1: Extract/format recipes (Claude) → the route returns ParsedRecipe[]
    // Phase 2: Per-recipe enrichment (category/season + calories), parallelized
    // Total AI calls: 1 extraction/format + 2N enrichment (N = number of recipes)
    toast.success(`${parsedRecipes.length} ricett${parsedRecipes.length === 1 ? 'a trovata' : 'e trovate'}! Ottenimento suggerimenti AI...`);

    setExtractedRecipes(await enrichRecipesWithAI(parsedRecipes));
    toast.success('Suggerimenti AI pronti!');
  };
```

- Lines 266-270 and 332-336: the guard becomes `if (!data.success)`, then a call to
  `processDeliveredRecipes(data, <the existing empty message>, <notice builder>)`. PDF notice:
  "Il documento era troppo lungo: " + `completeRecipesLabel(count)`; text notice:
  "La risposta dell'AI si è interrotta: " + `completeRecipesLabel(count)`.
- New module-level helper `completeRecipesLabel(count)`: `importata 1 ricetta completa` / `importate le N ricette complete`.
- Lines 260 and 326: `const errorData = await response.json().catch(() => ({}));` — a body that is not JSON (Vercel's 504) falls back to the existing generic message (A13).
- `parseExtractedRecipes` stays imported for `handleChatRecipesExtracted` (209-220), unchanged.
- JSDoc: line 38 says PDF/text arrive as schema JSON turned into recipes on the server and the chat as markdown parsed here; the detached block 138-147 (a "Shared post-processing pipeline" comment that today sits above `enrichRecipesWithAI`) is deleted; 201 says "Unlike processDeliveredRecipes"; 283-284 say format returns `ParsedRecipe[]` built by the same schema and adapter as extract.

**`src/components/recipe/extracted-recipe-preview.tsx`**
- Import `renderStepDescription` from `@/lib/utils/step-description`; module constant
  `DEFAULT_SERVINGS_WHEN_MISSING = 4`; in the body `const baseServings = recipe.servings || DEFAULT_SERVINGS_WHEN_MISSING;`
- Line 307: `{renderStepDescription(step, recipe.ingredients, baseServings, baseServings)}` —
  factor 1, so `scaleQuantity` returns the string untouched (`ingredient-scaler.ts:36-38`);
  `step.description` keeps its tokens for the save.
- Lines 117-122: always render the servings line:
  `{recipe.servings ? \`${recipe.servings} porzioni\` : \`${baseServings} porzioni (presunte)\`}`.

**`scripts/collaudo-finestre.mjs`** (A14) — `openTourWindows(options)` gains one option; the CLI
block (156 onward) is unchanged, since a hook is a function and cannot come from the command line.
- JSDoc (86-94): add `@param options.prepareContext - Optional async hook called with the
  Playwright BrowserContext before the first window opens (e.g. context.route to replay an AI
  answer); the windows open after it resolves`.
- Line 107: after `const context = await browser.newContext({ viewport });` add
  `if (options.prepareContext) await options.prepareContext(context);`.
- Header comment, the "Or import it from a throwaway script" lines (28-29): add the example
  `await openTourWindows({ email, password, windows: [{ url }], prepareContext: async (context) => { await context.route(…) } })`
  and the sentence "`prepareContext` installs routes or init scripts on the shared context before any page loads".

### 4.6 Indirect readers (same data read elsewhere)

| Reader | Effect | Action |
|---|---|---|
| `page.tsx:356-397` `handleSaveRecipe` (`servings || 4`, `prepTime || 0`) | receives the same `ParsedRecipe` | none; E2E asserts the saved doc |
| `getAISuggestionForRecipe` / `getAINutritionEstimateForRecipe` (`page.tsx:158-179`) | title/names/quantities now cleaner (`1,5 kg`, no qualifier in name) | none |
| `recipe-form.tsx:368-395` "Auto-rileva durate" | `extractStepDuration` now null on multi-time steps; the summary already counts "step senza tempo chiaro" | none; its JSDoc (365) already promises this |
| Chat parse at `recipe-parser.ts:185` | `[DUR]` stripped with `/g`; heuristic stricter | covered by AC12 |
| Cooking mode timers, `renderStepDescription` in `steps-list*.tsx`, `recipe-form.tsx:783` | read saved `duration` / `{{qty}}` as before | none |
| Shopping list (`buildContributions`, `mergeQuantities`), pantry matching | new recipes have `1,5 kg` and product-only names: more merges and matches | none |
| `e2e/ai-routes.spec.ts` | 401/400 guards unchanged (auth and body checked before the call) | none |
| The other four AI routes and every other function of the deployment | `"fluid": true` applies to the whole deployment: they run on Fluid compute with its default duration (300 s on Hobby) | none; spec 02 (chat) and spec 03 (suggest/estimate/reorganize) add the literal export |
| `types/index.ts:392` second `ParsedRecipe` (planner's legacy `newRecipe`) | not produced by these routes | none |

### 4.7 What was run (2026-12-10, outside the repo)

In `planning-scratch/proto/01/`:
- `tsc -p tsconfig.json` (repo's TypeScript 5, strict, paths to the repo's `src`, SDK 0.110,
  zod 4.6.7, next types) over the six modules, both routes, the page and the preview: 0 errors.
- Both prototype routes carry `export const maxDuration = 300` as in 4.4.
- `node run.mjs` (modules transpiled with the repo's `typescript`): 13 check groups green —
  schema lint (and the lint catches an added `minItems` and a missing `required` key),
  validation, 7 adapter groups (including a token in every field, `[QTY: 1]`, `2*3`, one
  section in three spellings, four dose forms), salvage, the 23-row duration table, stream
  loop ×2 (including thinking, thinking, writing, thinking → three reports).
  Ten mutations each turned a group red (section-first resolution removed; "first time wins";
  strings not honoured in salvage; every title lowered; token kept on an empty quantity;
  tokens cleaned in steps only; first spelling not kept; italic regex without the digit guard;
  dose regex back to `per N persone|porzioni`; phases de-duplicated with a set of seen phases).
- The five real payloads of the live measurement of 2026-12-10 (PDF, free text, lasagne, three
  recipes, menu; series index § 9): 12/12 recipes valid and adapted, 0 dropped, no leftover `[QTY|DUR|ING:`;
  lasagne `sectionOrder` 1-4; the PDF's `1/2` → `0,5`, names capitalized. The PDF's step still reads
  `Frullate i ceci lessati sgocciolati 480 g …` (token after the name): the new extract
  example targets it, and phase C expects `… 240 g di ceci …` (token before the name).
- `node run-routes.mjs` (routes with a fake SDK, stubbed auth, real `next/server` and `uuid`):
  complete → 200 with a 36-char uuid token; truncated with one closed recipe → 200
  `truncated: true`; truncated with none → 502; unreadable → 502; refusal → 422; one valid +
  one stepless + one malformed → 1 recipe, `dropped: 2`; extract → 64000 tokens, `document`
  first, no prescriptive rule in its body while format's carries it.
- `node residui.mjs` (the three measured residuals through the adapter as written in 4.2):
  `1/2`, `1 1/2 tazza`, `1 e 1/2 cucchiaio`, `2 e 1/2 kg`, `3/4 l` → `0,5`, `1,5 tazza`,
  `1,5 cucchiaio`, `2,5 kg`, `0,75 l`, while `1/3`, `1.500 g`, `11/2` stay; names `ceci`,
  `olio extravergine d'oliva`, `Farina 00` → `Ceci`, `Olio extravergine d'oliva`, `Farina 00`,
  every `[QTY:n]` resolved. Two mutations each turned one check red: the `(?:e\s+)?` connector
  removed (red on `1 e 1/2`), `capitalizeFirst` removed from ingredient names (red on `ceci`).
  `run.mjs` stayed 13/13 with the connector in place.
- `run-routes.mjs` also asserts `maxDuration === 300` exported by both route modules: green.
- `npx jest src/lib/utils/recipe-parser.test.ts`: 15/15 (what the chat path pins today).

---

## 5. Constraints and traps

- **Never `undefined` in Firestore** (CLAUDE.md "Firebase"; AGENTS.md:28, :114) — here this means the adapter omits `servings`/`prepTime`/`cookTime`/`notes` when absent and writes `null` for `section`/`duration`; the adapter test asserts no `undefined` value.
- **`json_schema` with length constraints = 400** (AGENTS.md:103) — here this means `AI_RECIPE_SCHEMA` has no `min*`/`max*`/`pattern`; ranges live in the adapter (A4) and a lint test fails on any such keyword.
- **Sonnet 5.5 parameters** (AGENTS.md:42) — here this means no `temperature`, no forced `tool_choice`, no prefill; `thinking: adaptive` + `effort: 'low'` exactly as today.
- **Refusal on HTTP 200** (AGENTS.md:43) — here this means `isRefusal` runs before `deliverAiRecipes`; a refusal may not match the schema.
- **Thinking tokens count in `max_tokens`** (AGENTS.md:356) — here this means 32000/64000, and the truncated branch exists because a cut JSON fails the parse.
- **SDK refuses non-streaming calls with a large `max_tokens`** (measured 2026-12-10, ~21,333 on SDK 0.110) — here this means both routes must go through `messages.stream(…).finalMessage()`; `messages.create` with 32000 throws before any request.
- **Next route segment config is static** — here this means `export const maxDuration = 300` is a literal in each `route.ts`, never an imported constant (Next would ignore it and Vercel would fall back to the default); the route test reads the export.
- **Platform limit before `max_tokens`** (A13) — here this means a 504 with a plain-text body can reach the page before any JSON answer; every error read on the page goes through `response.json().catch(() => ({}))`.
- **`pause_turn` resume protocol** (AGENTS.md:92) — here this means the new loop appends the paused assistant turn and no user message; format/extract have no server tools, but the loop is shared with spec 02.
- **Prescriptive sections scope** (AGENTS.md:352; scope note `extract-recipes/route.ts:26-31`) — here this means `RECIPE_FIELD_RULES` is imported by format only; extract keeps "section SOLO se il documento divide già…" and a test asserts the asymmetry.
- **Family context scope** (AGENTS.md:46, :350) — here this means `familyContext.promptContext` stays in format's user message and extract never reads it.
- **Orphan-ingredient rule mirrored** (AGENTS.md:271; CLAUDE.md "AI model and prompts") — here this means both new prompts keep it, with the fail-safe wording.
- **Web search and photos chat only** (CLAUDE.md) — here this means no `tools` on these routes.
- **`AI_MODEL` only** (AGENTS.md:44) — here this means no model literal in the new modules.
- **Section order = first appearance** (CLAUDE.md "Recipe sections") — here this means `sectionOrder` is the rank of first appearance among steps (flat recipe: 0, as the parser saved it), never alphabetical.
- **`{{qty:id}}` tokens are persisted and scaled by cooking mode** (AGENTS.md:40, :280) — here this means the preview resolves for display only and the saved `description` keeps the token.
- **Discriminated unions** (AGENTS.md:97) — here this means `readAiRecipesOutput` and `deliverAiRecipes` return `{ ok: true … } | { ok: false … }`.
- **Jest vs Playwright file names** (AGENTS.md:110) — here this means route tests are `route.test.ts` under `src/`, the browser test `e2e/ai-assistant.spec.ts`.
- **`client-auth` import in parser tests** — `recipe-parser.ts` imports `@/lib/firebase/client-auth`; a test importing `extractStepDuration` from it needs the same `jest.mock` as `recipe-parser.test.ts:1-3`. The adapter imports `ParsedRecipe` with `import type` so the server never pulls the client module.
- **A spec asserts on Firestore or an HTTP status** (CLAUDE.md "Guided testing tooling") — here this means the E2E reads the saved recipe through `db` from `e2e/support/backend.ts`, not the page alone.
- **Touch and theming** (DESIGN.md, AGENTS.md:61-72) — here this means the preview change reuses existing classes (`text-muted-foreground`); no new colour. The yellow notes box (`extracted-recipe-preview.tsx:321`) is pre-existing and not touched.

---

## 6. Tests

Every test below names the code mutation that turns it red.

**Jest, pure**
- `src/lib/utils/ai-recipe-schema.test.ts`
  - "should only use keywords structured outputs accept" — walks `AI_RECIPES_OUTPUT_SCHEMA`; fails on `minItems|maxItems|minimum|maximum|exclusive*|multipleOf|minLength|maxLength|pattern`, on an object without `additionalProperties: false`, on a property missing from `required`. Red if: add `minItems: 1` to `recipes`; drop `'notes'` from `required`.
  - "should require servings as an integer" — `AI_RECIPE_SCHEMA.properties.servings.type === 'integer'`. Red if: `['integer','null']`.
  - "should keep valid recipes and count the malformed ones" — `validateAiRecipes([good, {…servings:'2'}, {title:'x'}])` → 1 + 2. Red if: validation replaced by a cast.
  - "should refuse text that is not a recipes object" — `readAiRecipesOutput('{"recipes":')` and `('{"ricette":[]}')` → `{ ok: false }`. Red if: it returns `{ ok: true, recipes: [] }` on a parse error.
- `src/lib/utils/ai-recipe-adapter.test.ts` (fixed `newId` counter; invented dishes such as "Lasagne fenicottero")
  - "should resolve a quantity reference inside the step's own section" — refs restarting per section bind farina/uova and carne/passata correctly; rendered `Impasta 300 g di farina con 3 uova.` Red if: section lookup skipped.
  - "should remove an ambiguous, unknown or quantity-less reference" — `Unisci {{qty:…}} di burro, di sale e di zucchero.` Red if: `return id ? token : ''` (empty quantity kept) or global-first resolution.
  - "should turn a dose written as a section into servings" — `(per 4 persone)` → section null, servings 4; explicit servings 2 wins; `per 4-6 persone` → 4, `Dosi per 4 persone` → 4, `Per 1 persona` → 1, `per 2 porzioni:` → 2, each with section null. Red if: `DOSE_AS_SECTION` back to `per N (persone|porzioni)` (run: red on `per 4-6 persone`).
  - "should keep one spelling per section" — ingredients in `Per il Ragù` and `per il ragù`, a step in `PER IL RAGÙ` → every `section` is `Per il Ragù`, and the step's `[QTY:1]` still resolves. Red if: `readSection` returns the name without the first-spelling map (run: red).
  - "should lower only an all-caps title" — `PATATE AL FORNO` → `Patate al forno`; `Torta Sacher` kept. Red if: every title lowered.
  - "should normalize decimal and fraction formatting" — `1.5 kg`→`1,5 kg`, `1/2`→`0,5`, `1, 5 cucchiai`→`1,5 cucchiai`, `1 1/2 tazza`→`1,5 tazza`, `1 e 1/2 cucchiaio`→`1,5 cucchiaio`, `3/4 l`→`0,75 l`; `1.500 g`, `1/3`, `11/2` kept. Red if: the thousand guard `(?!\d)` removed, or the `(?:e\s+)?` connector removed (run: red on `1 e 1/2`).
  - "should capitalize ingredient names and keep the rest" — names `ceci`, `olio extravergine d'oliva`, `Farina 00` → `Ceci`, `Olio extravergine d'oliva`, `Farina 00`; the step's three `[QTY:n]` still resolve. Red if: `capitalizeFirst` removed from the ingredient name (run: red).
  - "should strip markdown, fences, list markers and stray tokens" — `- Taglia le **patate** [QTY:1] a spicchi. [DUR:5]` → `Taglia le patate {{qty:…}} a spicchi.`; a ```` ``` ```` step disappears. Red if: `cleanText` not applied to steps.
  - "should remove every model token from every field" — title `Torta [ING:1]`, name `farina [DUR:3]`, quantity `200 g [QTY:1]`, section `Per la base [ING:1]`, notes `Usa [QTY:1] [DUR:5] **bene**`, equipment `teglia [ING:2]`, step `Unisci [ING:1] [QTY: 1] di farina. [DUR: 5]` → `JSON.stringify(recipe)` has no `[QTY:`/`[DUR:`/`[ING:`, step `Unisci {{qty:…}} di farina.`, notes `Usa bene\n\nAttrezzature necessarie:\n- teglia`; step `Cuoci 2*3 minuti e poi *gira* la torta.` → `Cuoci 2*3 minuti e poi gira la torta.` Red if: `stripAiTokens` applied to steps only (run: red), or the italic regex loses its digit guard (run: red).
  - "should drop out-of-range numbers and never emit undefined" — servings 0, prep 0, cook 5000, step duration 0 → keys absent / null; `Object.values(recipe)` has no `undefined`. Red if: values clamped instead of dropped.
  - "should append equipment to the notes in the saved format and count dropped recipes" — notes `Si conserva 2 giorni.\n\nAttrezzature necessarie:\n- planetaria`; a recipe without ingredients and one without steps → `dropped: 2`. Red if: `buildNotes` ignores equipment, or empty recipes kept.
- `src/lib/utils/salvage-json.test.ts` — full text → all + `complete: true`; cut after the first object → first only; braces and `\"]` inside strings; pretty-printed; no `recipes` key → `[]`. Red if: the string state is ignored (the `}` inside `"A } …"` closes early).
- `src/lib/utils/extract-step-duration.test.ts` (imports from `./recipe-parser` with the `client-auth` mock) — `test.each` over the 23 rows of `run.mjs` (cases listed in 4.2's JSDoc and AC7). Red if: "first expression wins" (`found.length === 0` check), `/g` removed from the token strip, or the `mezz` patterns removed.
- `src/lib/utils/claude-blocks.test.ts` — add "isTruncated should be true only for max_tokens". Red if: `pause_turn` counted.
- `src/lib/api/claude-stream-loop.test.ts` (`@jest-environment node`, fake `messages.stream` with `on`/`finalMessage`) — resume after `pause_turn` sends `[user, assistant]` and no new user turn; phases `['thinking','searching','writing']` for a first turn of thinking, searching, searching and a second of searching, text; one turn of thinking, thinking, text, thinking → `['thinking','writing','thinking']`; cap → `truncated: true`; `max_tokens` → `truncated: true`. Red if: a `{ role: 'user', content: 'Continua.' }` is pushed; phases not de-duplicated; or de-duplicated with a set of seen phases (run: red, the return to `thinking` is lost).
- `src/lib/api/deliver-ai-recipes.test.ts` — complete text → ok; truncated + one closed → ok/truncated; truncated + none → `AI_TRUNCATED_EMPTY_ERROR`; prose → `AI_UNREADABLE_ERROR`; two text blocks splitting a JSON string join without `\n`. Red if: text joined with `'\n'`.

**Jest, routes** (`@jest-environment node`; `jest.mock('@anthropic-ai/sdk')` returning a class whose `messages.stream` yields a scripted message; `jest.mock('@/lib/api/require-user')` → `{ response: null }`; `process.env.ANTHROPIC_API_KEY = 'fake'`; requests built with `new NextRequest(…)`, a `FormData` with a `File` of type `application/pdf` for extract — the same harness ran in `run-routes.mjs`)
- `src/app/api/format-recipe/route.test.ts`: "should request structured output with room for thinking" (max_tokens 32000, `format.type` `json_schema`, effort low, thinking adaptive — red if `messages.create` is used or max_tokens lowered); "should deliver parsed recipes with quantity tokens" (200, uuid token, no `extractedRecipes` — red if the old response is kept); "should deliver the complete recipes of a truncated answer"; "should answer 502 when nothing complete survived"; "should answer 502 on an unreadable answer"; "should answer 422 on a refusal" (red if `isRefusal` moved after `deliverAiRecipes`: a refusal with empty text would give 502); "should pass the family context to formatting only" (body with a valid `familyProfile` + `useFamilyContext: true` → the user message contains the profile text — red if `promptContext` is dropped); "should ask for decimals and the quantity token before the name" (the user message contains `PRIMA del nome`, the example `Versa [QTY:1] di pasta` and `0,5 e non 1/2` — red if either rule leaves `RECIPE_FIELD_RULES`); "should allow 300 seconds with Fluid compute on" (`import { maxDuration } from './route'` is `300`, and `JSON.parse(readFileSync('vercel.json'))` has `fluid === true` — red if the export or the key is dropped).
- `src/app/api/extract-recipes/route.test.ts`: "should request structured output with room for thinking" (64000, `document` block first); "should deliver parsed recipes…" (all-caps title lowered); "should keep the prescriptive sections rule out of extraction" (`JSON.stringify(params)` lacks `DEVI dividere`; red if extract imports `RECIPE_FIELD_RULES`); "should ignore a family profile sent with the PDF" (FormData with `useFamilyContext=true` and a `familyProfile` whose member is named `Ornitorinco` → `JSON.stringify(params)` does not contain `Ornitorinco`; red if extract calls `resolveFamilyContextInput` and appends `promptContext`); "should ask for decimals and the quantity token before the name" (the user content contains `PRIMA del nome`, the example `Frullate [QTY:1] di ceci` and `1/2 → 0,5` — red if either rule leaves `EXTRACTION_PROMPT`); "should allow 300 seconds" (`maxDuration === 300` — red if the export is dropped); refusal 422.

**Jest, component**
- `src/components/recipe/extracted-recipe-preview.test.tsx` (RTL): a recipe with ingredient `{ id: 'i1', name: 'Pasta', quantity: '200 g' }` and step `Unisci {{qty:i1}} di pasta`; click "Espandi" → text `Unisci 200 g di pasta`, no `{{qty:` in the container; `servings` undefined → `4 porzioni (presunte)`; `servings: 6` → `6 porzioni`. Red if: line 307 reverts to `{step.description}`.

**E2E** — `e2e/ai-assistant.spec.ts` (one throwaway user from `createTestUser('assistente-json')`; no Anthropic call: `page.route` fulfils `/api/format-recipe`, `/api/suggest-category` (a suggestion) and `/api/estimate-calories` (500, so no nutrition) in the browser)
- "should show resolved quantities and save the recipe as the route delivered it": fulfil format with one `ParsedRecipe` (title `Torta fenicottero`, ingredients `i1` Farina `1,5 kg`, `i2` Uova `3`, step `Monta {{qty:i2}} uova e unisci {{qty:i1}} di farina.`, servings 6, notes with the equipment block); sign in, `/assistente-ai`, "Testo libero", fill ≥ 50 chars, "Formatta con AI", "Espandi" → `Monta 3 uova e unisci 1,5 kg di farina.` visible and `{{qty:` absent; "Salva Ricetta" → `expect.poll` on `db.collection('recipes').where('userId','==',uid)` → one doc whose `steps[0].description` contains `{{qty:` + the id of the doc's own `Uova` ingredient, `ingredients[0].quantity === '1,5 kg'`, `servings === 6`, `notes` contains `Attrezzature necessarie:`. Red if: the preview prints the raw description; the page still reads `data.extractedRecipes`.
- "should announce a truncated answer and fall back to presumed servings": fulfil with `truncated: true`, one recipe without `servings` → toast `La risposta dell'AI si è interrotta: importata 1 ricetta completa` and `4 porzioni (presunte)`; saved doc `servings === 4`. Red if: the `truncated` notice is removed from `processDeliveredRecipes`.
- "should say that the recipes arrived incomplete": fulfil format with `{ success: true, recipes: [], dropped: 2, truncated: false, userCategories: [], metadata: {} }` → toast `L'AI ha restituito 2 ricette incomplete: riprova`; `recipes` for the uid stays empty. Red if: the `dropped > 0` branch before `emptyMessage` is removed (the toast reads `Non è stato possibile formattare la ricetta dal testo fornito`).
- "should show the generic error on a non-JSON error body": fulfil format with status 504, `contentType: 'text/plain'`, body `An error occurred with your deployment` → toast `Errore durante la formattazione`. Red if: `.catch(() => ({}))` is removed (the toast shows the JSON parse error).
- `e2e/ai-routes.spec.ts` stays as is (AC12).

---

## 7. Guided verification

Fixtures: a throwaway script in `e2e/scratch/` creates one user (`createTestUser('collaudo-json')`)
and writes an invented free text and an invented 3-page PDF (index page + 2 recipes; decoy
words *fenicottero*, *ornitorinco*; the PDF has `1/2 cipolla`, `PATATE ORNITORINCO` in caps,
`Ceci, sgocciolati, 240 g`, two components with titles, `per 6 persone`). Emulators + `next dev`
with `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true` and the two emulator hosts, as in the
2026-12-06 live check (guided-testing guide).

- **A — Invarianza.** Expected before running: `npm run test` all green, `recipe-parser.test.ts` 15/15 untouched, `e2e/ai-routes.spec.ts` green (401 then 400 on both routes).
- **B — Cambio di contesto.** Expected: a direct `POST /api/format-recipe` with `idTokenFor(user)` and a 10-character text → 400 (validation still before any call); the route module no longer contains `extractedRecipes` (grep); both route modules contain `export const maxDuration = 300` and `vercel.json` contains `"fluid": true` (grep).
- **C — Comportamento nuovo (2 real calls, authorized by the owner on 2026-12-10, D61; the session announces each one in chat before launching it).** Expected for the text: 200, `recipes.length === 1`, every quantity matches `/^(\d+(,\d+)?\s?\S*|q\.b\.)/` or is a count, no `/`, no `[QTY|DUR|ING:`, title contains *fenicottero* with its case, `servings` an integer, rest not in `prepTime`. Expected for the PDF: 200, 2 recipes (index ignored), `Patate ornitorinco` title, `Cipolla` quantity `0,5`, `Ceci` name without `sgocciolati`, the step that uses ceci has the token BEFORE the name when rendered (`… 240 g di ceci …`), section names verbatim, servings 6, `truncated: false`, `dropped: 0`. Then the script saves one recipe through the UI and reads `recipes/{id}`: tokens point to ids of the same doc. If the PDF's ceci step still renders the quantity after the name, the result is recorded as a residual of A15 and handed to spec 11 (step quantity tokens); it does not fail the phase, because the quantity is still on the right ingredient.
- **D — Sotto la UI.** Expected: covered by the route Jest tests (truncated, 502, 422) — no live way to provoke `max_tokens` without paying for a long run; stated, not skipped silently.
- **E — Casi negativi.** Expected: no token → 401 on both routes; a `.txt` file to extract → 400 `Il file deve essere un PDF` (pair with the PDF of phase C as the positive control).
- **F — Giro guidato** (starts at the owner's go). A scratch script imports `openTourWindows` from `scripts/collaudo-finestre.mjs` (its wait and its closing by tree, as WORKFLOW § 2 requires) and passes the `prepareContext` option this spec adds (A14), which installs `context.route('**/api/extract-recipes', …)` replaying the real PDF answer captured in phase C; one window on `/assistente-ai`, then a second run with `width: 390` (viewport 390×844). The owner uploads any PDF (the reply is the replayed one) and expands the two previews. At most these items: (1) steps read as Italian with quantities, no code-like text — bug: `{{qty:` or `[QTY`; (2) section groups in preparation order — bug: alphabetical or a `Per 6 persone` group; (3) notes show the equipment list — bug: equipment as a step; (4) on a phone the servings and times line wraps cleanly — bug: overlap. Not covered by the tour: chat (unchanged), truncation (Jest only).
- **G — Ripristino.** Expected: scratch scripts and PDF deleted, emulators and dev server stopped, `node ~/.claude/processi-collaudo.mjs` → 0; outcome line in CLAUDE.md "Guided tests closed", full record in `doc/guide/guided-testing.md`.

---

## 8. Rollout

- Firestore rules/indexes: none. Environment variables: none new.
- Platform configuration: `vercel.json` `"fluid": true` and the two `maxDuration = 300` exports ship in the same release as the code (A13).
- Deploy order: code only; the client and the routes ship together (the page reads `recipes`, the routes stop sending `extractedRecipes`). A tab opened before the deploy and used after it gets `Nessuna ricetta trovata` / `Non è stato possibile formattare` once; a reload fixes it. Accepted: no persistent state is involved.
- Owner-only steps, one per line, with the expected outcome:
  - After the release, Vercel → Project → Settings → Functions: the owner reads whether Fluid compute shows as on and says so in chat → expected: on (`vercel.json` turns it on with this deployment).
  - After the release, one real PDF extraction from the deployed app → expected: recipes in the preview, no error toast.
- Closing measure: one week of Vercel logs after the release with zero `[ai-format] … unreadable answer` lines and `[ai-usage] extract-recipes` / `format-recipe` lines present for every request (the owner searches `[ai-format]` in the Logs tab).

---

## 9. Documentation

Deltas are NET per document for this spec alone; the session measures each file before and after.

| Document | Change | Net delta |
|---|---|---|
| CLAUDE.md, outside "Recent Changes" and "Guided tests closed" | "Recipe sections" (134) rewritten: in format/extract the section is a field of the AI schema; header patterns (`SECTION_HEADER_PATTERNS`) only for the chat's markdown (≈ +80). "Recipe text and timers" (151) `AI prompts use [ING:n], [QTY:n], and [DUR:N] consistently` rewritten: format/extract deliver `AI_RECIPES_OUTPUT_SCHEMA` JSON turned into `ParsedRecipe` by `aiRecipesToParsed()` (`[QTY:ref]` in step text, `durationMinutes` field); the markdown tokens stay in the chat only (≈ +150). "AI model and prompts", the "Thinking per endpoint" bullet (156) gains: format/extract stream through `streamMessageWithToolLoop()` (`max_tokens` 32000/64000) and export `maxDuration = 300` (`vercel.json` `"fluid": true`) (≈ +150); the prescriptive sections bullet (158) `is mirrored between chat-recipe and format-recipe` → `lives in RECIPE_FIELD_RULES (format) and the chat prompt` (≈ 0). | ≈ +380 (≤ 450) |
| CLAUDE.md, "Recent Changes" | This spec's dated entry (≤ 700 characters: JSON schema for format/extract, adapter, streamed calls with 32000/64000 tokens and 300 s, preview without codes) REPLACES the 2026-12-06 entry; older entries live in `git log`. | ≈ −800 |
| CLAUDE.md, "Guided tests closed" | One line for this guided test (≤ 140 characters: phases, the 2 real calls of D61); the oldest line (2026-08-24, meal ordering) leaves, so the block keeps 8 lines; its full record is already in `doc/guide/guided-testing.md`. | ≈ +50 |
| AGENTS.md | Row :18 (leftover `[QTY]`) rewritten: the adapter resolves section-first and removes ambiguous refs; the renderer fallback sentence kept (≈ −100). Row :41 (AI quantity references) rewritten: the model numbers ingredients (`ref`), `aiRecipesToParsed()` generates ids (≈ +40). Row :92 (`pause_turn`) rewritten to name `streamMessageWithToolLoop()` next to `createMessageWithToolLoop()` (≈ +90). §5 :269 (Step Duration) rewritten: `extractStepDuration()` gives a value only for ONE time expression (≈ +90). §5 :273-278 (the `[DUR]` prompt snippet block) replaced by one paragraph: `durationMinutes` in the schema for format/extract, `[DUR:N]` in the chat only (≈ −120). §5 :280 (Dynamic Step Quantities) rewritten: converted in the adapter, not the parser (≈ +40). §5 :288 (Sections) rewritten: a schema field for format/extract, header patterns for the chat (≈ +70). §7 :352 (Prescriptive Sections Scope): the "FORMAT_RECIPE_PROMPT §4 (mirror convention…)" clause → `RECIPE_FIELD_RULES`, and "`EXTRACTION_PROMPT` §3 only **preserves**" → "`EXTRACTION_PROMPT` only **preserves**" (the new extract prompt has no numbered sections) (≈ −25). §7 :356 (Model): the `json_schema` sentence names all five non-chat routes (`format-recipe` and `extract-recipes` with `AI_RECIPES_OUTPUT_SCHEMA`); the `max_tokens` sentence is rewritten: 32000/64000 on format/extract, streamed, `maxDuration = 300` literal in the route (≈ +230). New row "Non-streaming call refused for a large `max_tokens`" — new row: no existing row covers it (≈ +300). New row "Truncated JSON loses every recipe → `salvageCompleteRecipes()`" — new row: no existing row covers it (≈ +300). | ≈ +925 |
| `doc/guide/guided-testing.md` | Full record of this guided test (phases, signals, the 2 real calls of D61). One paragraph on `openTourWindows`'s `prepareContext` option (A14): what it receives, when it runs, the `context.route` replay of a captured AI answer as the example. | ≈ +1,550 |
| README.md | :155 (`[DUR:N]` → duration field), :642 (`recipe-parser.ts` description: chat markdown + `extractStepDuration`; add `ai-recipe-adapter.ts`, `ai-recipe-schema.ts`), :894-896 (pipeline: JSON schema → adapter), :1528-1585 (POST /api/extract-recipes: response `{ success, recipes: ParsedRecipe[], dropped, truncated, userCategories, metadata: { model, fileSize } }` replacing the `extractedRecipes` markdown example; error codes add 422 refusal and 502 unreadable or truncated with no complete recipe; Max Output 64,000 tokens, streamed; the Performance lines keep their figures and add "the function stops at 300 seconds: a longer answer ends with an error"); :1195 `10-second serverless function timeout on free tier` → `Recipe import from text or PDF runs up to 300 s (Hobby with Fluid compute)` (≈ +30); spec 03 rewrites it for all AI routes starting from the text 01 leaves. | ≈ +530 |
| Draft Release Temp.md | Improvements, Assistente AI: "Improved: recipes read from a PDF or formatted from text keep decimal quantities, sections, notes and step timers exactly as delivered, and a PDF too long for one answer now imports only the complete recipes, with a notice, instead of the last one cut in half." Bug Fixes: rewrite :76 to its final state: "Fixed the recipe preview showing internal codes instead of ingredient quantities in the steps." | ≈ +240 |
| Code comments | Route headers (pipeline) and the `maxDuration` comment (§4.4), extract's scope note (§4.4), `page.tsx` JSDoc (§4.5), `parseExtractedRecipes` JSDoc, `scripts/collaudo-finestre.mjs` header and JSDoc (§4.5), `chat-recipe/route.ts:29-30` ("Output: Same recipe markdown format as /api/extract-recipes" → "Output: recipe markdown read by recipe-parser.ts; the chat is now its only producer"). | in the code |
| WORKFLOW.md, DESIGN.md, SETUP.md, dipendenze.md, pantry-matching.md | no change | 0 |

---

## 10. Out of scope

- Chat through the `consegna_risposta` tool; deletion of the markdown grammar in `recipe-parser.ts` (`parseExtractedRecipes`, `parseRecipeSection`, `parseIngredientLine`, `parseTimeToMinutes`, `toTitleCase`, `extractEquipmentFromSteps`, `replaceAiQuantityReferences`, `capitalizeSectionName`, `stripMarkdown`, `SECTION_HEADER_PATTERNS`) and of its tests (including the all-caps pin test), `parseClaudeResponse`, `claude-tool-loop.ts`; the AGENTS.md :106 header gotcha; phases over NDJSON and the animation → **spec 02**.
- `maxDuration` on the chat route → **spec 02**.
- `maxDuration` on suggest/estimate/reorganize (format/extract already export it and `vercel.json` already has `"fluid": true`: spec 03 starts from there), a deadline that ends the stream before the platform limit and answers `AI_TIMEOUT_ERROR` (A13), the 429/529/timeout error table, `isTruncated` on suggest/estimate/reorganize, remapping this spec's interim 502s, README's timeout line (:1195) for all AI routes, starting from the text 01 leaves → **spec 03**.
- Delivering the complete recipes of an answer stopped by spec 03's deadline as `truncated` (it needs the partial text of an aborted stream, which `StreamLoopResult` does not carry) → **next planning session, area «assistente AI sulla ricetta»**.
- Page state across tabs (D31), D33 "new extraction appends", saving flow, nutrition estimate when servings are missing → **spec 04**.
- Boundary-safe `{{qty}}` substitution and orphan tokens in `renderStepDescription` → **spec 11**.
- Free-text length limit (30,000 characters, planner's adopted rule), allowlist and input limits → **spec 14**.
- Tolerant reading of already-saved `1, 5 kg` quantities → **spec 16**.
- Already-saved lowered titles, `Per 4 persone` sections, qualifiers in names: no migration (owner-accepted rule); canonical key changes → **specs 18-19**.
- The preview's yellow notes box (raw Tailwind colour) → **spec 33**.
- Any documentation contradiction found outside the lines listed in §9 → **spec 34**.

---

## 11. Contracts and files

**Created here** (shared with later specs — names, signatures and files are fixed)

| Name | Signature | File |
|---|---|---|
| `AiRecipe`, `AiRecipeIngredient`, `AiRecipeStep` | `interface AiRecipe { title: string; servings: number \| null; prepTimeMinutes: number \| null; cookTimeMinutes: number \| null; ingredients: { ref: number; name: string; quantity: string; section: string \| null }[]; steps: { text: string; section: string \| null; durationMinutes: number \| null }[]; notes: string \| null; equipment: string[] }` | `src/lib/utils/ai-recipe-schema.ts` |
| `AI_RECIPE_SCHEMA`, `AI_RECIPES_OUTPUT_SCHEMA` | JSON schema objects; output = `{ recipes: AiRecipe[] }` | same |
| `validateAiRecipes`, `readAiRecipesOutput` | `validateAiRecipes(values: unknown[]): { recipes: AiRecipe[]; invalid: number }`; `readAiRecipesOutput(text: string): { ok: true; recipes: AiRecipe[]; invalid: number } \| { ok: false }` | same |
| `aiRecipesToParsed`, `normalizeAiQuantity` | `aiRecipesToParsed(recipes: AiRecipe[], newId?: () => string): { recipes: ParsedRecipe[]; dropped: number }`; `normalizeAiQuantity(quantity: string): string` | `src/lib/utils/ai-recipe-adapter.ts` |
| `salvageCompleteRecipes` | `(text: string): { recipes: unknown[]; complete: boolean }` | `src/lib/utils/salvage-json.ts` |
| `streamMessageWithToolLoop`, `AiPhase`, `StreamLoopResult` | `type AiPhase = 'thinking' \| 'searching' \| 'writing'`; `streamMessageWithToolLoop(anthropic: Anthropic, params: Anthropic.Messages.MessageStreamParams, options?: { onPhase?: (phase: AiPhase) => void; maxContinuations?: number; label?: string }): Promise<StreamLoopResult>`; `StreamLoopResult = { blocks: ContentBlock[]; stopReason: StopReason \| null; truncated: boolean; usage: Usage[]; continuations: number }` | `src/lib/api/claude-stream-loop.ts` |
| `isTruncated` | `(stopReason: string \| null \| undefined): boolean` | `src/lib/utils/claude-blocks.ts` |
| `deliverAiRecipes`, `AI_UNREADABLE_ERROR`, `AI_TRUNCATED_EMPTY_ERROR` | `deliverAiRecipes(result: { blocks: unknown[]; truncated: boolean }, label: string): { ok: true; recipes: ParsedRecipe[]; dropped: number; truncated: boolean } \| { ok: false; error: string }` | `src/lib/api/deliver-ai-recipes.ts` |
| `RECIPE_FIELD_RULES` | `const RECIPE_FIELD_RULES: string` (content rules with the prescriptive sections rule; never imported by extract) | `src/lib/api/ai-recipe-prompts.ts` |
| `openTourWindows` option `prepareContext` (A14) | `openTourWindows(options: { email: string; password: string; windows: { url: string; title?: string }[]; base?: string; minutes?: number; width?: number; height?: number; prepareContext?: (context: BrowserContext) => Promise<void> }): Promise<string>` — `BrowserContext` from `@playwright/test`; the hook is awaited right after `browser.newContext` (line 107), before the first page; the result is why the wait ended | `scripts/collaudo-finestre.mjs` |
| `maxDuration` export (format, extract) | `export const maxDuration = 300` (literal) | `src/app/api/format-recipe/route.ts`, `src/app/api/extract-recipes/route.ts` |
| Fluid compute on | `vercel.json`: `"fluid": true` | `vercel.json` |

**Changes to the verdict's shared contracts (explicit)**
- `streamMessageWithToolLoop`: `params` typed `Anthropic.Messages.MessageStreamParams` instead of `MessageCreateParamsBase` (not exported by SDK 0.110's `Messages` namespace); `options.label` added (log label); result gains `continuations` and fixes `usage` as `Usage[]` (one per request) and `truncated` as "max_tokens or still paused after the cap". Spec 02 uses it as written here.
- `AI_RECIPE_SCHEMA.servings` is `{ type: 'integer' }` (non-nullable, D41); the TypeScript `AiRecipe.servings` stays `number | null` as in the verdict, for non-strict paths.
- `aiRecipesToParsed` ranges: dropped outside 1-100 / 1-2880 / 1-9999 instead of clamped 1-50 (A4).
- New contracts not in the verdict: `validateAiRecipes`, `readAiRecipesOutput`, `normalizeAiQuantity`, `deliverAiRecipes`, `RECIPE_FIELD_RULES`. Spec 02 validates the delivery tool's `recipes` with `validateAiRecipes` and builds `CHAT_SYSTEM_PROMPT` on `RECIPE_FIELD_RULES`.
- Unchanged and used: `createStepQuantityToken(ingredientId)` (`step-description.ts:18-20`), `renderStepDescription` (`step-description.ts:34-63`), `isRefusal`/`AI_REFUSAL_ERROR` (`claude-blocks.ts:110-125`), `ParsedRecipe` (`recipe-parser.ts:7-22`), `openTourWindows(options)` (`scripts/collaudo-finestre.mjs:95`, extended by A14).

**Contracts used from earlier specs:** none (first spec of the series).

**Files**
- New: `src/lib/utils/ai-recipe-schema.ts`, `src/lib/utils/ai-recipe-adapter.ts`, `src/lib/utils/salvage-json.ts`, `src/lib/api/claude-stream-loop.ts`, `src/lib/api/deliver-ai-recipes.ts`, `src/lib/api/ai-recipe-prompts.ts`; tests `src/lib/utils/ai-recipe-schema.test.ts`, `ai-recipe-adapter.test.ts`, `salvage-json.test.ts`, `extract-step-duration.test.ts`, `src/lib/api/claude-stream-loop.test.ts`, `deliver-ai-recipes.test.ts`, `src/app/api/format-recipe/route.test.ts`, `src/app/api/extract-recipes/route.test.ts`, `src/components/recipe/extracted-recipe-preview.test.tsx`, `e2e/ai-assistant.spec.ts`.
- Changed: `src/app/api/format-recipe/route.ts`, `src/app/api/extract-recipes/route.ts`, `src/lib/utils/recipe-parser.ts` (`extractStepDuration` + one JSDoc line), `src/lib/utils/claude-blocks.ts` (+`isTruncated`), `src/lib/utils/claude-blocks.test.ts`, `src/app/(dashboard)/assistente-ai/page.tsx`, `src/components/recipe/extracted-recipe-preview.tsx`, `src/app/api/chat-recipe/route.ts` (comment 29-30 only), `scripts/collaudo-finestre.mjs` (option `prepareContext`, A14), `vercel.json` (`"fluid": true`), CLAUDE.md, AGENTS.md, README.md, `doc/guide/guided-testing.md`, `Draft Release Temp.md`.

---

## 12. Size and model

**M · Opus 5.5 · medium.** One area (AI import path), 15 repo files created or changed besides
the documents (6 new modules, 2 routes, page, preview, parser, claude-blocks, chat comment, tour
script, `vercel.json`) and 11 test files, no migration; 2 real calls (D61). Opus because the spec creates contracts reused by specs 02 and 03 (schema,
adapter, stream loop, delivery helper, prompt rules). Medium suffices: the modules are written
and run; nothing calls for high.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **M**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/01-ai-recipe-schema-format-extract.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/01-ai-recipe-schema-format-extract.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
- Il collaudo prevede 2 chiamate vere ad Anthropic, già autorizzate (D61), con richieste
  inventate: annunciale prima di lanciarle; oltre quel numero serve un mio nuovo OK
- A lavoro chiuso e collaudato, nella stessa sessione: la riga Status in testa alla spec e la
  riga della spec 01 nella tabella dell'indice passano a «implemented <data>»
```
