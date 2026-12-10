# 11 — Step quantities: boundary-safe token substitution, orphan tokens

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 01, 02, 10 · **Size**: M · **Model**: Opus 5.5 · medium

Line numbers: commit de6e64a, 2026-12-10. Every path is relative to the repo root.
Series labels (spec numbers, D-numbers, defect ids) appear only in this spec, never in
code, comments or test names.

## 1. The problem today

### G1-sections-steps-1 — «Adatta step esistenti» writes a token inside another number (critical)
- `src/lib/utils/step-description.ts`, `adaptStepsToDynamicQuantities` (:109-146) and
  `findAdaptableMatches` (:148-173).
- The quantity is searched as a raw substring: `description.includes(ingredient.quantity)`
  (:151), then `nextDescription.includes(match.quantity)` (:126) and
  `nextDescription.replace(match.quantity, token)` (:127), which replaces the FIRST
  occurrence, wherever it is.
- Case that breaks (re-run in the prototype, section 4): step «Cuoci 20 minuti, poi aggiungi
  2 uova.», ingredient Uova quantity «2» → «Cuoci {{qty:i-uova}}0 minuti, poi aggiungi 2
  uova.». «Impasta 1200 g di farina.» with Farina «200 g» → «Impasta 1{{qty:i-farina}} di
  farina.». A digit inside an existing token id (`{{qty:a2b}}`) is also hit and the token
  breaks.
- A bare count that is a whole number but means something else is tokenized too, because
  the keyword may sit anywhere in the step (:151-160): «Sbatti le uova e cuoci 2 minuti.»
  with Uova «2» → «… cuoci {{qty:i-uova}} minuti.»; «Inforna a 180 gradi la farina.» with
  Farina «180» → «Inforna a {{qty:i-farina}} gradi …». At 8 people from 4 the first reads
  «cuoci 4 minuti».
- The result goes into form state (`src/components/recipe/recipe-form.tsx:347`) and is
  persisted by the normal «Salva Modifiche». The form preview renders at equal servings
  (:783-788), so «20 minuti» still reads right there; in cooking at 8 people from 4 it reads
  «Cuoci 40 minuti» while the eggs stay 2. `convertedCount` counts it as a success.
- No test covers it: `step-description.test.ts:96-120` uses only «300 g»/«100 g».
- Severity: critical (silent, persisted corruption of recipe text).

### G1-sections-steps-4 — orphan token shown raw (medium)
- `src/lib/utils/step-description.ts`, `renderStepDescription` (:34-63): `if
  (!ingredient?.quantity) { return token; }` (:43-45). The header comment (:27-28) says an
  unresolvable token «is left as-is».
- `removeSection` (`recipe-form.tsx:170-172`) and `removeIngredientFromSection` (:216-224)
  filter `ingredientSections` only; `steps[].description` keeps `{{qty:<id>}}`. Saved,
  the detail page and cooking mode (`StepsListCollapsible`, `steps-list-collapsible.tsx:206`
  and `:332`) show «Unisci {{qty:3f2a…}} e mescola». Same for an ingredient whose quantity is
  emptied (`updateIngredientInSection`, :196-214).
- Cooking mode prints the raw description, tokens included, in two more places that do not
  go through the render: the end-of-timer toast (`ricette/[id]/cooking/page.tsx:109`,
  `step?.description?.slice(0, 50) ?? \`Passo\``, toast at :113) and the floating timer chip
  (:499, `step?.description?.slice(0, 35) ?? 'Timer'`, shown at :506). Every step with a
  token, orphan or not, shows «Sbatti {{qty:3f2a…}}» there.
- `step-description.test.ts:52-58` pins the raw output.
- Severity: medium.

### G1-sections-steps-5 — «Inserisci quantità» does nothing on first click (medium)
- `recipe-form.tsx`: state starts empty (:114). The render computes
  `selectedIngredientId = stepIngredientSelections[step.id] || allIngredients[0]?.id || ''`
  (:782) for the select (:879) and the button guard (`disabled={!selectedIngredientId}`,
  :904). `insertIngredientQuantityToken` reads only `stepIngredientSelections[stepId]`
  (:318) and returns silently when undefined (:320-322).
- Case: a step on a recipe with ingredients; the select shows the first ingredient; the
  click inserts nothing and says nothing.
- Related trap (verification notes): a stored selection whose ingredient was later removed is
  truthy, so the render keeps it, the browser shows the first option, and the click inserts a
  token to a deleted ingredient — a new orphan.
- Severity: medium.

### G1-sections-steps-6 — a step the model leaves out jumps to the top (medium)
- `src/lib/utils/section-assignments.ts`, `sanitizeSectionProposal` (:61-102): unknown step
  ids are dropped (:79) and nothing checks that every step is covered; the only rejection is
  fewer than 2 ingredient sections (:96-99). `applySectionAssignments` writes `section:
  null` on uncovered steps (:152-158). `StepsListCollapsible` sorts the null group FIRST
  (`steps-list-collapsible.tsx:118-124`) and numbers globally from it (:204, :234).
- Case: 6 steps, the model returns s6 «Servi caldo» with a mangled id → after «Applica» the
  procedure starts with «1. Servi caldo», in detail and in cooking. The preview dialog lists
  the unassigned row last (`summarizeSectionProposal`, :210-211), so the user approved
  something else.
- `src/app/api/reorganize-recipe/route.ts:89-92` claims «assign every id» is «enforced after
  the fact by sanitizeSectionProposal»: false today.
- Severity: medium.

### G1-sections-steps-7 — a non-contiguous split is accepted and reorders the procedure (medium)
- Same function, :83-94: `sectionOrder` by first appearance, no contiguity check. The
  constraint lives only in the prompt (route.ts:81, «in genere contigui»).
- Case: steps A, A, B, A → `StepsListCollapsible` groups A=[s1,s2,s4], B=[s3]; s4 is shown as
  «3.» and s3 as «4.». The existing test `section-assignments.test.ts:93-116` asserts a
  base, crema, base proposal as valid.
- Severity: medium.

### G1-sections-steps-10 — line breaks collapsed in rendered steps (low)
- `step-description.ts:62`: `.replace(/\s{2,}/g, ' ')` runs on every step, token or not.
- Case: «Prima riga  \nSeconda riga\n\nTerza» → «Prima riga Seconda riga Terza»; the step
  lists split on `\n` for their bullets (`steps-list-collapsible.tsx:238`), so a blank line,
  a trailing space or an indented sub-line merges lines. Line breaks come only from the form
  textarea (`recipe-form.tsx:845-851`).
- The comment «no token → description unchanged» (:25-26) is false.
- Severity: low.

### G1-sections-steps-11 — «3 di uova», «pomodori pelati di pomodoro» (low)
- `step-description.ts:56` always returns `` `${scaledQty} di ${name}` ``;
  `ingredientNameInContext` (:65-70) tests keywords as exact substrings.
- Cases: Uova «3», «Sbatti {{qty:u}} in una ciotola.» → «Sbatti 3 di uova in una ciotola.»;
  Pomodori pelati «400 g», «Aggiungi {{qty:p}} di pomodoro.» → «Aggiungi 400 g di pomodori
  pelati di pomodoro.».
- Reach is narrow: the fallback fires only when the step does not name the ingredient (the
  AI prompts ask for the name; hand-inserted tokens are the main source).
- Severity: low.

---

## 2. Goal and acceptance criteria

Goal: a dynamic quantity is written only where it is a whole quantity of that ingredient
(a bare number only when the ingredient's name follows it), is never shown as raw syntax
(step lists, form preview, timer chip, timer toast), survives the removal of its ingredient
as plain text, and section proposals can no longer reorder a procedure.

- **AC1** — «Adatta step esistenti» on «Cuoci 20 minuti, poi aggiungi 2 uova.» (Uova «2»)
  produces «Cuoci 20 minuti, poi aggiungi {{qty:<id>}} uova.». Proof: Jest
  `should tokenize the whole quantity and leave a longer number alone`; E2E
  `should turn only the whole quantity into a dynamic token when adapting steps`
  (Firestore `steps[0].description`).
- **AC2** — No token is written inside «1200 g» for «200 g», inside a token id, nor when the
  quantity appears twice as a whole quantity; a longer quantity is tokenized before a shorter
  one it contains. Proof: Jest `should not match a quantity inside a longer number`,
  `should skip digits inside existing token ids`, `should skip a quantity that appears twice`,
  `should tokenize the longer quantity first`.
- **AC2b** — A bare-number quantity («2», «180», «1/2») is tokenized only when the first
  word after it («di» skipped) is the ingredient's keyword or the same word in another
  number: «2 uova», «1/2 limone» yes; «cuoci 2 minuti», «a 180 gradi», «in 2 ciotole»,
  «200 g … con acqua» for Acqua «200» never. Proof: Jest
  `should not tokenize a bare count that is not followed by the ingredient`.
- **AC3** — `findQuantityOccurrences` rejects decimals, ranges, fractions (ASCII and
  Unicode) and letter-glued units, accepts punctuation after a unit. Proof: Jest
  `test.each` table `findQuantityOccurrences boundaries`.
- **AC4** — Removing an ingredient or a whole ingredient section in the form replaces its
  tokens with the text they rendered at the recipe's servings; other tokens stay tokens.
  The removed token's text reads the same; another token of the same step loses its
  appended name when the inlined text now names one of its keywords (Farina 00 removed
  next to Farina integrale: «… e 100 g di farina integrale.» becomes «… e 100 g.»).
  Proof: Jest `inlineStepQuantityTokens` cases (only removed ids; rendered text identical
  before/after when no other token shares a keyword; the shared-keyword case pinned;
  untouched step is the same object); E2E
  `should keep a removed ingredient's quantity as text in the steps` and
  `should keep a removed section's quantities as text in the steps` (Firestore).
- **AC5** — A token whose ingredient is gone renders as nothing, taking its leading space;
  an ingredient with an empty quantity renders its name, or nothing when the text names it.
  Inside parentheses the empty text leaves «()» («Aggiungi lo zucchero () e mescola.»); at
  the start of a line the rest of the line stays («di zucchero nel latte.»). Proof: Jest
  `should render an orphan token as nothing`,
  `should render the name of an ingredient without quantity`.
- **AC6** — «Inserisci quantità» inserts the ingredient the select shows, on the first click
  and after the chosen ingredient was removed. Proof: Jest `resolveSelectedIngredientId`
  cases; E2E `should insert the ingredient the select shows on the first click` (Firestore).
- **AC7** — Rendered steps keep their line breaks; horizontal runs collapse to one space;
  lines are trimmed; blank lines disappear. Proof: Jest
  `should keep line breaks and collapse horizontal whitespace`.
- **AC8** — A bare count joins with a space («3 uova», «6 uova» scaled; with a mass noun
  the same rule gives «500 farina»); when the word right after the token («di» skipped)
  is the ingredient in another number, no name is appended («400 g di pomodoro»); a word
  elsewhere in the step that only shares a stem does not hide the name («Servi 2 pesche
  accanto al pesce.», «Sala con 1 pizzico di sale.»). Proof: Jest
  `should join a bare count with a space`, `should not repeat the name in another number`,
  `should compare stems only on the word after the token`.
- **AC9** — In a section proposal, a step left without a section joins the previous step's
  section (the leading ones join the first assigned section); with no step assigned, steps
  stay section-less. Proof: Jest `should give an omitted step the previous section`,
  `should give leading unassigned steps the first section`,
  `should leave steps section-less when none is assigned`, plus the three rewritten
  existing tests (section 6).
- **AC10** — A proposal whose step sections are not contiguous is rejected (`null` →
  `reorganized: false`). Proof: Jest `should reject a proposal with non-contiguous step sections`.
- **AC11** — Invariance: every other existing case of `step-description.test.ts` and
  `section-assignments.test.ts` stays as written and green. `recipe-parser.test.ts:9-39`
  no longer exists at this point (the chat-delivery spec deletes `parseExtractedRecipes`
  with its tests); the render's invariance on AI output is carried by
  `src/components/recipe/extracted-recipe-preview.test.tsx` («Unisci 200 g di pasta») and
  `e2e/ai-assistant.spec.ts` («Monta 3 uova e unisci 1,5 kg di farina.»), both added by the
  AI-schema spec, which stay green without edits. `npx tsc --noEmit`,
  `npx next build --webpack`, `npm run test`, `npm run test:e2e` green. Proof: the gate list
  of WORKFLOW § 3.
- **AC12** — The cooking timer chip and the end-of-timer toast show the step's rendered
  text (tokens resolved at the cooking servings, line breaks as spaces), cut at 35 and 50
  characters. Proof: Jest `renderStepLabel should resolve tokens and keep one line`; the
  page wiring is checked in phase F item 5.

---

## 3. Decisions

Owner (applicable):
- **D7 (2026-12-10)** — «si correggono TUTTI i 27 pacchetti»: this spec's package is in.
- **D8 (2026-12-10)** — order «Prima l'assistente AI», then data that gets lost, naming
  «quantità nei passi»: this spec sits in that block.
- **D43 (2026-12-10)** — «Nel passo, non nel nome»: preparations move into the step text, so
  steps name the ingredient more often; the name fallback (AC8) matters less, the context
  check matters more.
- **D53 (2026-12-10)** — pesca/pesce: «Sì, separali». The render's stem check must not let
  «pesce» hide the name of Pesche: it compares stems on one word only (adopted 5).
- **D61 (2026-12-10)** — real Anthropic calls for guided tests are authorized only to specs
  01 (2), 02 (11) and 03 (2): this spec makes none; the reorganize sanitizer is proven in
  Jest and the «Organizza in sezioni» dialog stays out of the tour (section 7).

Adopted by the planner (reversible):
- Recorded in the series index § 4: «token orfano nei passi → non si mostra nulla (il form rimette
  la quantità come testo quando togli l'ingrediente)» — AC4, AC5.
- Adopted on 2026-12-10: «Adatta step esistenti» skips a bare number not followed by the
  ingredient's name («cuoci 2 minuti», «in 2 ciotole»): it converts fewer steps but never
  scales a time or a container count — AC2b, adopted 2, the Jest case
  `should not tokenize a bare count that is not followed by the ingredient` and its
  mutation (section 6).

Adopted in this spec (reversible, with reason):
1. Boundaries checked by hand, no regex lookbehind. Reason: `tsconfig.json:3` targets ES2017,
   `src/` has no lookbehind, TypeScript does not rewrite regexes, and `tsc` 5.9.3 does NOT
   flag a lookbehind at ES2017 (measured: zero diagnostics) — no tool would catch it.
2. More than one whole occurrence in a step → that ingredient is skipped. A
   bare-number quantity is a candidate only when the first word after its occurrence («di»
   skipped) is a keyword of the ingredient or the same word in another number (equal
   `canonicalIngredientKey`); otherwise the step is left as written (the planner's choice of
   2026-12-10 above). Reason: the AGENTS.md:280 «high-confidence matches only» rule, applied
   to position and meaning; a bare «2» next to «minuti» or «ciotole» is a time or a
   container, and tokenizing it scales it. Cost: «Aggiungi 2 grandi uova» is no longer
   converted (the user binds it by hand with «Inserisci quantità»).
3. A removed ingredient's token becomes exactly what the render showed at the recipe's
   servings (quantity, plus name when the step does not name it). Reason: the removed
   token's text reads the same before and after the removal. Limit, accepted: another
   token of the same step whose ingredient shares a keyword with the inlined text loses
   its appended name (the inlined «200 g di farina 00» names «farina», so Farina
   integrale's token renders «100 g»). The quantity is still shown; the case needs two
   ingredients sharing a keyword in one step and the removal of one of them; the Jest case
   pins it.
4. An empty-text token also removes the one space/tab before it («Aggiungi {{qty:x}}.» →
   «Aggiungi.»). Reason: no stray « .»; user text is not touched. Inside parentheses the
   result is «()», at the start of a line the line starts with the next word: accepted,
   pinned in Jest. Reason: an empty-text token exists only in recipes saved before this
   spec (inlining prevents new orphans) or for an ingredient with an empty quantity named
   in the text; removing user punctuation would rewrite user text.
5. Name-in-context = today's substring test OR stem equality (`canonicalIngredientKey`) of
   the single word right after the token («di»/«del»… skipped) with a one-word keyword.
   Reason: that is the exact place of the defect («{{qty}} di pomodoro», «{{qty}} uovo»);
   comparing stems on every word of the step would drop a correct name wherever a word
   shares a v1 stem («Sala con {{qty}}» → «1 pizzico» without «di sale»; «Servi {{qty}}
   accanto al pesce» → «2» without «pesche», against D53). The check can only drop an
   appended name, never add text. Remaining collision: a v1-ambiguous word right after
   the token («{{qty:pesche}} di pesce») hides the name until the canonical-key v2 spec
   separates the stems. Render-only: `findAdaptableMatches` keeps the substring rule for
   its keyword score (AGENTS.md:282).
6. Bare number = only digits, `½¼¾⅓⅔⅛` and `. , / - –` between digits («3», «1,5», «2-3»,
   «1/2»). Joined with one space, whatever the name. Reason: these read naturally before
   a countable plural, «q.b.» and «400 g» keep « di ». Accepted outcome for a bare number
   before a mass noun or a singular name: Farina «500» → «500 farina», Uovo «3» → «3
   uovo», Limone «1/2» at 2→3 → «0,75 limone». The quantity is right and readable; a
   unit-less mass is a data gap the user fixes in the ingredient. A plural test is not
   available: `canonicalIngredientKey` changes singular names too («farina» → «farin»).
7. Lines are trimmed at both ends, then `\n{2,}` → `\n`. Reason: the lists already drop blank
   lines; leading spaces are invisible in HTML anyway.
8. Section proposals: an uncovered step joins its neighbour; a non-contiguous split is
   rejected, not repaired. Reason: an omitted «Servi caldo» belongs to the component being
   finished; repairing A,A,B,A would guess which component a step belongs to. Section names
   are compared after trim, case kept: a proposal that spells one component two ways
   («Per la base», «Per la Base», «Per la base») is non-contiguous and is rejected with
   the existing toast; spelled two ways but contiguous, it is applied as two sections, as
   today. Reason: merging spellings would pick a name the model did not write and would
   have to merge ingredient sections too; rejection leaves the recipe as it was.
9. The reorganize prompt line says contiguity is mandatory. Reason: fewer rejected answers.
10. No migration of already-corrupted or orphan-bearing saved text. Reason: «{{qty:x}}0 minuti» cannot be told apart from intent automatically; the
    render hides orphans; phase A2 lists affected recipes for a hand fix.
11. `seedRecipe` accepts an optional `section` per ingredient. Reason: the section-removal
    E2E needs two sections; absent → `null`, so existing callers write the same document.
12. Timer chip and timer toast labels come from a new pure `renderStepLabel` in
    `step-description.ts` (render, line breaks → spaces, cut). Reason: one place builds a
    plain label from a step, Jest can prove it, and the cooking-timers spec reuses it for
    its persisted label instead of the raw slice.
13. Window accepted until the recipe-form spec: a refetch of the recipe while the edit form
    is open (window focus after the 2-minute `staleTime`) puts back the ingredient sections
    (`useEffect([recipe])`, `recipe-form.tsx:240-284`) but not the steps. After removing an
    ingredient and before saving, such a refetch brings the ingredient back while its step
    already holds the inlined text; saved like that, the step reads correctly at the
    recipe's servings but that quantity no longer scales. The same refetch already discards
    every unsaved ingredient edit today; the recipe-form spec isolates form state from
    refetches and closes both.

Overturned:
- The code decision in `step-description.ts:27-28` («left as-is to avoid silently altering
  user-authored instructions», undated) and its test `step-description.test.ts:52-58`:
  overturned on 2026-12-10 by the adopted orphan rule.
- AGENTS.md:282 «automatically appends "di {simplifiedName}"»: now conditional (AC8).

---

## 4. The solution

### Schema and data
No new field. No Firestore write shape changes. `Step.description` keeps the
`{{qty:ingredientId}}` format (`createStepQuantityToken`, `step-description.ts:18-20`,
unchanged). No migration (adopted 10). No `undefined` introduced: the sanitizer still emits
`section`/`sectionOrder` only for assigned steps and `applySectionAssignments` still writes
`null` for the rest (:152-158, unchanged).

### Prototype — what was run
Planning session of 2026-12-10; the runners are not in the repo, the two modules they ran are
below.
- A runner transpiled the two final modules at ES2017 with the repo's TypeScript and ran 36
  cases (the existing ones plus the new ones) on them AND on the de6e64a originals. Result:
  final modules 36/36 green; on the originals the 23 new-behaviour cases are red and the 13 kept
  cases green (0 unexpected).
- The repo's UNCHANGED `section-assignments.test.ts` and `step-description.test.ts` run against
  the final modules: 19/22 and 9/10, failing exactly the four tests section 6 rewrites.
- 25 mutations of the final modules, one at a time, every mutation listed in the section 6
  tables: 25 applied, 25 turn at least one case red.
- `tsc` with `strict`, target ES2017, repo `@/` paths: exit 0.
- `npx jest src/lib/utils/section-assignments.test.ts` in the repo (baseline): 22/22 green.

### `src/lib/utils/step-description.ts` — full final module
```ts
import { Ingredient, Step } from '@/types';
import { scaleQuantity } from './ingredient-scaler';
import { canonicalIngredientKey } from './ingredient-matching';

const STEP_QUANTITY_TOKEN_REGEX = /\{\{qty:([^}]+)\}\}/g;
// Same token, plus the single space or tab in front of it: a token that resolves to
// nothing takes that space with it, so "Aggiungi {{qty:x}}." never reads "Aggiungi ."
const STEP_QUANTITY_TOKEN_WITH_LEADING_SPACE_REGEX = /([ \t]?)\{\{qty:([^}]+)\}\}/g;
const INGREDIENT_STOP_WORDS = new Set([
  'di', 'del', 'della', 'dello', 'dei', 'degli', 'delle',
  'a', 'da', 'con', 'per', 'il', 'lo', 'la', 'i', 'gli', 'le',
  'al', 'allo', 'alla', 'ai', 'agli', 'alle', 'ed', 'e',
  'restanti', 'restante', 'quanto', 'q', 'qb',
]);
// Words that may sit between a quantity and the ingredient's name ("3 di uova", "d'uovo").
const NAME_CONNECTORS = new Set(['di', 'd', 'del', 'della', 'dello', 'dei', 'degli', 'delle']);
// Characters that continue a number: a quantity found right next to one of them is a
// piece of a bigger number ("2" inside "20", "200 g" inside "1200 g", "3" inside "2-3").
const NUMBER_CHARACTERS = '0123456789½¼¾⅓⅔⅛';
const NUMBER_JOINERS = '.,/-–';
// Latin letters with the Italian accented ones. A class, not \p{L}: tsconfig targets ES2017.
const LETTER_REGEX = /[A-Za-zÀ-ÖØ-öø-ÿ]/;
// A quantity made only of digits and number punctuation ("3", "1,5", "2-3", "1/2").
const BARE_NUMBER_REGEX = /^[0-9½¼¾⅓⅔⅛]+(?:[\s.,/\-–]*[0-9½¼¾⅓⅔⅛]+)*$/;

/**
 * Build the internal token stored in Step.description for an ingredient quantity.
 *
 * The token format is intentionally simple and ASCII-only so it survives
 * copy/paste, Firebase storage, and plain-text editors without extra escaping.
 */
export function createStepQuantityToken(ingredientId: string): string {
  return `{{qty:${ingredientId}}}`;
}

/**
 * Resolve dynamic quantity tokens inside a step description.
 *
 * A token is internal syntax, never user text, so it is never shown raw:
 * - ingredient found with a quantity → the (scaled) quantity, plus the ingredient
 *   name when the surrounding text does not already name it ("3 uova",
 *   "15 g di noci o mandorle");
 * - ingredient found with an empty quantity → its name, or nothing when the text
 *   already names it;
 * - ingredient gone (an orphan token) → nothing. The recipe form inlines a token's
 *   text when its ingredient is removed, so an orphan only survives in recipes
 *   saved before that.
 *
 * Whitespace: runs of spaces/tabs become one space and every line is trimmed, but
 * line breaks are kept — the step lists split on "\n" to draw their bullets.
 */
export function renderStepDescription(
  step: Step,
  ingredients: Ingredient[],
  originalServings: number,
  targetServings: number
): string {
  const resolved = substituteQuantityTokens(step.description, ingredientId => {
    const ingredient = ingredients.find(item => item.id === ingredientId);
    return resolveQuantityToken(step.description, ingredientId, ingredient, originalServings, targetServings);
  });

  // Strip any raw [QTY:n] tokens that survived from legacy Firestore data or a failed
  // parser mapping (the parser now strips them at source, but older saved recipes may
  // still contain them).
  return normalizeRenderedWhitespace(resolved.replace(/\[QTY:\d+\]/gi, ''));
}

/**
 * A one-line, plain-text label for a step (timer chip, toast): tokens resolved like the
 * step list shows them, line breaks turned into spaces, cut at `maxLength` characters.
 */
export function renderStepLabel(
  step: Step,
  ingredients: Ingredient[],
  originalServings: number,
  targetServings: number,
  maxLength: number
): string {
  return renderStepDescription(step, ingredients, originalServings, targetServings)
    .replace(/\n/g, ' ')
    .slice(0, maxLength);
}

/**
 * Replace the tokens of removed ingredients with the text they render to today.
 *
 * Called by the recipe form when an ingredient (or a whole section) is removed, so the
 * step keeps reading the same at the recipe's own servings and no orphan token is saved.
 * The quantity becomes static text: it no longer scales, which is the honest outcome
 * for an ingredient the recipe no longer lists.
 *
 * @param steps - Current steps
 * @param removed - The ingredients being removed, with their name and quantity
 * @returns The steps; an untouched step is returned as the same object
 */
export function inlineStepQuantityTokens(steps: Step[], removed: Ingredient[]): Step[] {
  if (removed.length === 0) return steps;
  const removedById = new Map(removed.map(ingredient => [ingredient.id, ingredient]));

  return steps.map(step => {
    const description = substituteQuantityTokens(step.description, ingredientId => {
      const ingredient = removedById.get(ingredientId);
      if (!ingredient) return null;
      return resolveQuantityToken(step.description, ingredientId, ingredient, 0, 0);
    });
    return description === step.description ? step : { ...step, description };
  });
}

/**
 * The ingredient a step's "Inserisci quantità" control points at.
 *
 * The select shows the first ingredient until the user changes it, and keeps showing
 * it when the chosen ingredient is removed; the button must act on what is shown.
 *
 * @returns The stored choice when it still exists, else the first ingredient's id
 */
export function resolveSelectedIngredientId(
  selections: Record<string, string>,
  stepId: string,
  all: Ingredient[]
): string | undefined {
  const selected = selections[stepId];
  if (selected && all.some(ingredient => ingredient.id === selected)) {
    return selected;
  }
  return all[0]?.id;
}

/**
 * Where a quantity appears in a step as a whole quantity, outside existing tokens.
 *
 * An occurrence counts only when it is not a piece of a bigger number or word: no
 * digit right before or after it, no ".,/-–" joined to a digit on the other side,
 * and no letter glued to a quantity that starts or ends with a letter. Checked by
 * hand rather than with a lookbehind (tsconfig targets ES2017).
 *
 * @returns Start indexes in `description`, in order
 */
export function findQuantityOccurrences(description: string, quantity: string): number[] {
  if (quantity.trim() === '') return [];

  const tokenRanges = Array.from(description.matchAll(STEP_QUANTITY_TOKEN_REGEX), match => {
    const start = match.index ?? 0;
    return [start, start + match[0].length] as const;
  });

  const occurrences: number[] = [];
  let from = 0;
  for (;;) {
    const index = description.indexOf(quantity, from);
    if (index === -1) break;
    from = index + 1;
    const end = index + quantity.length;
    if (tokenRanges.some(([start, stop]) => index < stop && end > start)) continue;
    if (!hasQuantityBoundaries(description, index, end, quantity)) continue;
    occurrences.push(index);
  }
  return occurrences;
}

function hasQuantityBoundaries(text: string, start: number, end: number, quantity: string): boolean {
  const before = text[start - 1];
  const after = text[end];
  if (isNumberCharacter(before) || isNumberCharacter(after)) return false;
  if (isNumberJoiner(before) && isNumberCharacter(text[start - 2])) return false;
  if (isNumberJoiner(after) && isNumberCharacter(text[end + 1])) return false;
  if (isLetter(quantity[0]) && isLetter(before)) return false;
  if (isLetter(quantity[quantity.length - 1]) && isLetter(after)) return false;
  return true;
}

function isNumberCharacter(char: string | undefined): boolean {
  return char !== undefined && NUMBER_CHARACTERS.includes(char);
}

function isNumberJoiner(char: string | undefined): boolean {
  return char !== undefined && NUMBER_JOINERS.includes(char);
}

function isLetter(char: string | undefined): boolean {
  return char !== undefined && LETTER_REGEX.test(char);
}

/**
 * Runs `resolve` on every token. `null` keeps the token as it is; '' removes it
 * together with the single space in front of it.
 */
function substituteQuantityTokens(
  description: string,
  resolve: (ingredientId: string) => string | null
): string {
  return description.replace(
    STEP_QUANTITY_TOKEN_WITH_LEADING_SPACE_REGEX,
    (match, leadingSpace: string, ingredientId: string) => {
      const text = resolve(ingredientId);
      if (text === null) return match;
      return text === '' ? '' : `${leadingSpace}${text}`;
    }
  );
}

/** The text one token stands for; '' when there is nothing honest to show. */
function resolveQuantityToken(
  description: string,
  ingredientId: string,
  ingredient: Ingredient | undefined,
  originalServings: number,
  targetServings: number
): string {
  if (!ingredient) return '';

  const token = createStepQuantityToken(ingredientId);
  const tokenIndex = description.indexOf(token);
  const textWithoutToken = description.replace(token, '');
  const textAfterToken = tokenIndex === -1 ? '' : description.slice(tokenIndex + token.length);
  const nameInContext = ingredientNameInContext(ingredient.name, textWithoutToken, textAfterToken);
  const name = simplifyIngredientName(ingredient.name);

  if (!ingredient.quantity?.trim()) {
    return nameInContext ? '' : name;
  }

  const scaledQty = (originalServings <= 0 || targetServings <= 0)
    ? ingredient.quantity
    : scaleQuantity(ingredient.quantity, originalServings, targetServings);

  if (nameInContext || name === '') {
    return scaledQty;
  }

  // A bare count reads "3 uova", a measured amount "400 g di pomodori".
  return BARE_NUMBER_REGEX.test(scaledQty.trim()) ? `${scaledQty} ${name}` : `${scaledQty} di ${name}`;
}

/**
 * True when the step text already names the ingredient: a keyword as a substring of the
 * text (the historical rule), or the word right after the token ("di" skipped) is the
 * same ingredient in another number ("{{qty}} di pomodoro" for "Pomodori pelati").
 * The stem comparison looks at that one word only: elsewhere in the step a word that
 * merely shares a stem ("Sala" for Sale, "pesce" for Pesche) must not hide the name.
 */
function ingredientNameInContext(name: string, text: string, textAfterToken: string): boolean {
  const keywords = getIngredientKeywords(name);
  if (keywords.length === 0) return true;
  const normalizedText = normalizeText(text);
  if (keywords.some(kw => normalizedText.includes(kw))) return true;
  return nextWordNamesIngredient(textAfterToken, keywords);
}

/**
 * True when the first word of `text` (one "di"/"del"… skipped) is one of the keywords,
 * or the same word in another number (equal canonicalIngredientKey stems).
 */
function nextWordNamesIngredient(text: string, keywords: string[]): boolean {
  const words = normalizeText(text).split(' ');
  const word = NAME_CONNECTORS.has(words[0]) ? words[1] : words[0];
  if (!word) return false;
  const wordStem = canonicalIngredientKey(word);
  return keywords.some(kw => !kw.includes(' ') && (kw === word || canonicalIngredientKey(kw) === wordStem));
}

// Strip parenthetical annotations and lowercase for mid-sentence use.
// "Noci o mandorle (o misto)" → "noci o mandorle"
function simplifyIngredientName(name: string): string {
  return name.replace(/\s*\([^)]*\)/g, '').trim().toLowerCase();
}

function normalizeRenderedWhitespace(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .split('\n')
    .map(line => line.trim())
    .join('\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

// listStepQuantityIngredientIds and interface AdaptedStepsResult: unchanged from de6e64a (:78-99).

/**
 * Convert legacy static quantities in step text into dynamic quantity tokens.
 *
 * The matcher is intentionally conservative:
 * - the quantity must appear exactly once in the step as a whole quantity
 *   (findQuantityOccurrences: never inside "20 minuti" or "1200 g")
 * - a bare number must be followed by the ingredient's name ("2 uova", never "2 minuti")
 * - ingredient must have at least one meaningful keyword overlap with the step
 * - ambiguous matches are skipped rather than guessed
 */
export function adaptStepsToDynamicQuantities(
  steps: Step[],
  ingredients: Ingredient[]
): AdaptedStepsResult {
  let convertedCount = 0;
  let skippedCount = 0;

  const nextSteps = steps.map(step => {
    const originalDescription = step.description;
    let nextDescription = originalDescription;
    const usedIngredientIds = new Set(listStepQuantityIngredientIds(step.description));
    const matches = findAdaptableMatches(step.description, ingredients)
      .filter(match => !usedIngredientIds.has(match.ingredient.id))
      .sort((a, b) => b.quantity.length - a.quantity.length);

    matches.forEach(match => {
      // Searched again on the text being rewritten: a longer quantity replaced first
      // can have consumed this one, and the tokens written so far are skipped.
      const occurrences = findQuantityOccurrences(nextDescription, match.quantity);
      // Never more than one here: findAdaptableMatches kept only single occurrences, and
      // a replacement can only remove occurrences. Zero means a longer quantity took it.
      if (occurrences.length === 0) return;
      const [index] = occurrences;
      nextDescription =
        nextDescription.slice(0, index) +
        createStepQuantityToken(match.ingredient.id) +
        nextDescription.slice(index + match.quantity.length);
      usedIngredientIds.add(match.ingredient.id);
    });

    if (nextDescription !== originalDescription) {
      convertedCount += 1;
      return { ...step, description: nextDescription };
    }

    skippedCount += 1;
    return step;
  });

  return {
    steps: nextSteps,
    convertedCount,
    skippedCount,
  };
}

function findAdaptableMatches(description: string, ingredients: Ingredient[]) {
  const normalizedDescription = normalizeText(description);
  const candidates = ingredients
    .filter(ingredient => {
      if (!ingredient.quantity) return false;
      const occurrences = findQuantityOccurrences(description, ingredient.quantity);
      if (occurrences.length !== 1) return false;
      // A bare number ("2", "180") is a count only when the ingredient's name follows it:
      // "2 uova" yes; "cuoci 2 minuti", "a 180 gradi", "in 2 ciotole" never.
      if (!BARE_NUMBER_REGEX.test(ingredient.quantity.trim())) return true;
      return nextWordNamesIngredient(
        description.slice(occurrences[0] + ingredient.quantity.length),
        getIngredientKeywords(ingredient.name)
      );
    })
    .map(ingredient => {
      const keywordMatches = getIngredientKeywords(ingredient.name)
        .filter(keyword => normalizedDescription.includes(keyword));

      return {
        ingredient,
        quantity: ingredient.quantity,
        keywordScore: keywordMatches.length,
      };
    })
    .filter(candidate => candidate.keywordScore > 0);

  return candidates.filter(candidate => {
    const competingCandidates = candidates.filter(other =>
      other !== candidate &&
      other.quantity === candidate.quantity &&
      other.keywordScore === candidate.keywordScore
    );

    return competingCandidates.length === 0;
  });
}

// getIngredientKeywords and normalizeText: unchanged from de6e64a (:175-200).
```
`getIngredientKeywords` and `normalizeText` stay byte-identical (AGENTS.md:282 couples them
to both render and adapt). Import `canonicalIngredientKey` from `./ingredient-matching` (the
contract module, `ingredient-matching.ts:37`), not from the aggregator; no import cycle
(matching → aggregator → scaler).

### `src/lib/utils/section-assignments.ts` — changed parts
`sanitizeSectionProposal` keeps its signature `(proposal: SectionProposal, ingredients: { id:
string }[], steps: { id: string }[]): SectionProposal | null`. Its doc comment becomes:
```ts
/**
 * Cleans a model-produced proposal into one that is safe to apply.
 *
 * Five things are enforced here, in order:
 * 1. Unknown ids and blank/non-string section names are dropped. The model is told to
 *    reuse the ids verbatim, but a hallucinated id must never reach `updateRecipe`.
 * 2. A step left without a section (omitted, or its assignment dropped by rule 1) joins
 *    the section of the step before it — the first steps, the section of the first
 *    assigned step. The step lists draw a section-less group FIRST, so a forgotten
 *    "Servi caldo" would otherwise become step 1. When no step is assigned at all the
 *    steps stay section-less, all in one group, in their order.
 * 3. The result is rejected when a section's steps are not contiguous (A, A, B, A): the
 *    step lists group by section, so applying it would move step 4 before step 3.
 * 4. `sectionOrder` is recomputed from the ORIGINAL step order — the first section to
 *    appear gets 1, the next 2, and so on. The field stays in the response schema
 *    because asking for it makes the model reason about sequence, but the server is
 *    the authority: this removes any dependency on the model's arithmetic.
 * 5. The result is rejected outright when it leaves fewer than two distinct ingredient
 *    sections, which is the "nothing useful to propose" case.
 *
 * An ingredient left without a section stays in the base (null) group, which is drawn
 * first on purpose: it holds what the whole recipe uses.
 *
 * @param proposal - Raw assignments as returned by the model
 * @param ingredients - The recipe's ingredients; only their ids are read
 * @param steps - The recipe's steps IN RECIPE ORDER; the order drives sectionOrder
 * @returns The sanitized proposal, or null when there is nothing worth applying
 */
```
The step walk (:83-94) becomes:
```ts
  const sectionPerStep = fillUnassignedStepSections(
    steps.map(step => sectionByStepId.get(step.id) ?? null)
  );
  if (!areSectionsContiguous(sectionPerStep)) {
    return null;
  }

  // Walk the steps in their real order so section 1 is the one that actually starts first.
  const orderBySection = new Map<string, number>();
  const stepSections: StepSectionAssignment[] = [];
  steps.forEach((step, index) => {
    const section = sectionPerStep[index];
    if (!section) return;

    if (!orderBySection.has(section)) {
      orderBySection.set(section, orderBySection.size + 1);
    }
    stepSections.push({ stepId: step.id, section, sectionOrder: orderBySection.get(section)! });
  });
```
New private helpers, above `normalizeSectionName`:
```ts
/**
 * Gives every section-less step the section of the step before it; the leading ones
 * take the first assigned section. All-null stays all-null.
 */
function fillUnassignedStepSections(sections: (string | null)[]): (string | null)[] {
  const firstAssigned = sections.find((section): section is string => section !== null) ?? null;
  let previous = firstAssigned;
  return sections.map(section => {
    if (section !== null) {
      previous = section;
      return section;
    }
    return previous;
  });
}

/** True when no section starts again after another one has begun. */
function areSectionsContiguous(sections: (string | null)[]): boolean {
  const closed = new Set<string | null>();
  let current: string | null | undefined;
  for (const section of sections) {
    if (section === current) continue;
    if (closed.has(section)) return false;
    if (current !== undefined) closed.add(current);
    current = section;
  }
  return true;
}
```
Ingredients left out stay in the null group (drawn first on purpose). `applySectionAssignments`,
`summarizeSectionProposal`, `orderedSectionNamesFromSteps`, `hasNamedSections` unchanged.

### Component — `src/components/recipe/recipe-form.tsx`
Import `inlineStepQuantityTokens` and `resolveSelectedIngredientId` from
`@/lib/utils/step-description` (:20-25).
```tsx
  const removeSection = (sectionId: string) => {
    const removed = ingredientSections.find(s => s.id === sectionId)?.ingredients ?? [];
    setSteps(currentSteps => inlineStepQuantityTokens(currentSteps, removed));
    setIngredientSections(sections => sections.filter(s => s.id !== sectionId));
  };

  const removeIngredientFromSection = (sectionId: string, ingredientId: string) => {
    const removed = ingredientSections
      .find(s => s.id === sectionId)?.ingredients
      .filter(ing => ing.id === ingredientId) ?? [];
    setSteps(currentSteps => inlineStepQuantityTokens(currentSteps, removed));
    setIngredientSections(sections => /* unchanged, :217-223 */);
  };
```
`insertIngredientQuantityToken` (:317-322):
```tsx
    const ingredientId = resolveSelectedIngredientId(stepIngredientSelections, stepId, allIngredients);
    if (!ingredientId) {
      return;
    }
```
Render (:782):
```tsx
            const selectedIngredientId =
              resolveSelectedIngredientId(stepIngredientSelections, step.id, allIngredients) ?? '';
```
No other form change. No visible control is added or moved.

### Page — `src/app/(dashboard)/ricette/[id]/cooking/page.tsx`
Import `renderStepLabel` from `@/lib/utils/step-description`. Two label lines change; the
fallbacks stay.
```tsx
      // handleStartTimer (:107-118), deps become [recipe, servings, timer]
      const stepLabel = step && recipe
        ? renderStepLabel(step, recipe.ingredients, recipe.servings || 4, servings, 50) || 'Passo'
        : 'Passo';
```
```tsx
            // timer chip (:499)
            const label = step
              ? renderStepLabel(step, recipe.ingredients, originalServings, servings, 35) || 'Timer'
              : 'Timer';
```
`originalServings` is the existing `recipe.servings || 4` of :405, in scope at :499. The toast
label is taken when the timer starts (today's behaviour): a change of servings while a
timer runs is not reflected in that toast.

### Route — `src/app/api/reorganize-recipe/route.ts`
Shape, status codes and response unchanged. Two text edits (the AI-format and transport specs
before this one move line numbers: locate by text):
- Prompt line :81 becomes «- Rispetta la sequenza del procedimento: gli step di una stessa
  sezione DEVONO essere contigui; una proposta con sezioni che si alternano viene scartata.
  NON proporre sezioni che richiederebbero di riordinare gli step.»
- Comment :89-92: «"2 to 5 sections" and "assign every id" live in the prompt; the server
  enforces at least two ingredient sections, gives an omitted step its neighbour's section and
  rejects a non-contiguous split (sanitizeSectionProposal). An omitted ingredient stays in the
  base group.»

### Test support — `e2e/support/backend.ts`
`SeedIngredient` (:97-101) gains `section?: string | null`; `seedRecipe` (:122) writes
`section: ingredient.section ?? null`. Existing callers produce the same document.

### Indirect readers (same data elsewhere)
Searched with `grep -rn "\.description" src` over step objects. Touched here:
- Cooking timer toast and chip (`ricette/[id]/cooking/page.tsx:109`, `:499`): printed the raw
  description; now `renderStepLabel` (page section above).
Re-measured, nothing else to change:
- `extracted-recipe-preview.tsx:307`: prints the raw description at de6e64a; the AI-schema
  spec makes it render through `renderStepDescription` at factor 1, with its RTL test and
  `e2e/ai-assistant.spec.ts` asserting rendered strings («Unisci 200 g di pasta», «Monta 3
  uova e unisci 1,5 kg di farina.»). Both strings name the ingredient in the text, so the
  new name rules leave them identical (AC11).
- `StepsListCollapsible` (`steps-list-collapsible.tsx:206`, `:332`), used by
  `recipe-detail.tsx:250` and `ricette/[id]/cooking/page.tsx:577`: they get the new render;
  the bullet split at :238 now sees real line breaks (intended, AC7).
- Form preview (`recipe-form.tsx:783-788`, shown at :917): same render; an orphan now shows
  nothing instead of the raw token.
- `steps-list.tsx:26`: orphan component (dead since 2025-10-13), follows automatically; its
  removal belongs to the elision.
- `reorganize-recipe/route.ts:62` lists raw descriptions, tokens included, in the prompt:
  model input only, never shown; unchanged.
- `recipe-parser.ts:408` creates tokens with `createStepQuantityToken`: unchanged.
- `SectionProposalDialog` (`section-proposal-dialog.tsx:50`) through
  `summarizeSectionProposal`: after the fill, a «Senza sezione» row counts steps only when no
  step was assigned.
- `useReorganizeRecipe.ts:54-55`: a rejected non-contiguous split shows the existing toast
  «La ricetta è già ben organizzata così com'è.» (accepted; section 10).
- Active `cooking_sessions` track steps by id: no id changes anywhere.
- `canonicalIngredientKey` gains a display-only reader (render). The canonical-key specs must
  list it among readers; it persists nothing.

---

## 5. Constraints and traps

- **ES2017 target, no lookbehind** (`tsconfig.json:3`). Here this means the boundary check
  stays hand-written; `\p{L}` is also out (letters are an explicit class). `matchAll` is
  already used at `step-description.ts:85`.
- **`getIngredientKeywords` is shared by render and adapt** (AGENTS.md:282). Here this means
  it is not touched; the stem comparison lives only in the render-side
  `ingredientNameInContext`.
- **«Legacy recipes: auto-adapt, high-confidence matches only»** (AGENTS.md:280). Here this
  means two whole occurrences → skip; a bare number whose next word is not the ingredient
  → skip; never guess a position or a meaning.
- **Never persist `undefined`** (CLAUDE.md Firebase). Here this means the sanitizer emits
  assignments only for sectioned steps and `applySectionAssignments` keeps writing `null`.
- **Proposals carry ids only, never text** (CLAUDE.md «Recipe sections»). Here this means the
  fill and the contiguity check work on ids and section names; no description is rewritten
  by reorganize.
- **Sections render in order of first appearance; null ingredient group first** (CLAUDE.md,
  AGENTS.md:288). Here this means `StepsListCollapsible` is not changed; the sanitizer makes
  sure no step reaches it as null after a proposal.
- **Match an ingredient to the pantry only through `ingredient-matching.ts`** (CLAUDE.md
  Pantry matching). Here this means the render's stem check is not a pantry match; it only
  imports `canonicalIngredientKey` from that module and never acts on stock.
- **`canonicalIngredientKey` is a persisted format** (`ingredient-aggregator.ts:272-273`).
  Here this means it is called, never changed; the later canonical-key v2 changes the
  render's stem check automatically and harmlessly (no persisted output).
- **Shared `ConfirmDialog`, no native confirm; touch-first** (CLAUDE.md). Here this means
  nothing: no new control, no confirmation (removing an ingredient stays one tap; its text
  survives in the steps).
- **The form resets ingredients on a refetch** (`useEffect([recipe])`,
  `recipe-form.tsx:240-284`; fixed by the recipe-form spec). Here this means an E2E that
  removes an ingredient saves without leaving the page, and the real-user window of
  adopted 13 (ingredient back, step already inlined, that quantity static once saved) is
  accepted until the recipe-form spec.
- **Repo files are CRLF in the working tree.** Here this means a scripted edit that matches
  `\n` across lines fails silently (it did in the prototype).
- **A spec asserts on Firestore or HTTP, never on page appearance alone** (CLAUDE.md
  Guided testing tooling). Here this means render behaviour is proven in Jest; E2E asserts
  the saved `steps[].description`.

---

## 6. Tests

### Jest — `src/lib/utils/step-description.test.ts`
Rewritten: :52-58 `should leave unresolved tokens unchanged` becomes
`should render an orphan token as nothing` (expects «Aggiungi e mescola.» and, with
«Aggiungi {{qty:missing}}.», «Aggiungi.»; pinned accepted rows: «Aggiungi lo zucchero
({{qty:zz}}) e mescola.» → «Aggiungi lo zucchero () e mescola.», «{{qty:zz}} di zucchero nel
latte.» → «di zucchero nel latte.»). Every other existing case stays as written.

New, each with the mutation that turns it red (all 25 mutations of the two tables were run in
the planning session: 25 applied, 25 red):
| Test | Mutation that makes it red |
|---|---|
| `should tokenize the whole quantity and leave a longer number alone` («Cuoci 20 minuti, poi aggiungi 2 uova.») | replace loop back to `includes`/`indexOf` first hit |
| `should not match a quantity inside a longer number` («Impasta 1200 g di farina.», Farina «200 g», convertedCount 0) | drop the digit-before check |
| `should skip digits inside existing token ids` (`{{qty:a2b}}` + «2 uova») | drop the token-range skip |
| `should skip a quantity that appears twice` («Pesa 200 g di farina, poi altri 200 g a pioggia.», Farina «200 g») | `occurrences.length !== 1` → `=== 0` |
| `should tokenize the longer quantity first` (ingredients `[Miele «2 cucchiai», Zucchero «2 cucchiai colmi»]`, «Unisci 2 cucchiai colmi di zucchero e il miele.» → only zucchero tokenized) | remove the length sort |
| `should not tokenize a bare count that is not followed by the ingredient` («Sbatti le uova e cuoci 2 minuti.» Uova «2»; «Inforna a 180 gradi la farina.» Farina «180»; «Dividi in 2 ciotole e aggiungi le uova.» Uova «2»; «Unisci 200 g di farina con acqua.» Acqua «200» → all unchanged, convertedCount 0; «Monta 1/2 limone e 3 tuorli d'uovo.» Limone «1/2» → tokenized) | drop the next-word check for bare numbers |
| `findQuantityOccurrences boundaries` (`test.each`: «Versa 1,5 l» / «5 l» → []; «0.5 l» / «5 l» → []; «2-3» / «3» → []; «2–3» / «2» → []; «1/2» / «2» → []; «1½» / «1» → []; «200 gr» / «200 g» → []; «Pesa 200 g, poi 200 g.» → [5, 16]; «Pesa 200 g.» → [5]; «Sala q.b. e mescola» / «q.b.» → [5]; empty quantity → []; token `{{qty:x200 g}} e 200 g` → [17]) | drop the joiner checks; drop the letter check; drop `½…` from the number characters (one row red each) |
| `should render an orphan token as nothing` | return the token for a missing ingredient; keep the leading space on '' |
| `should render the name of an ingredient without quantity` (Farina «» → «Unisci farina e mescola.»; «Unisci {{qty}} di farina.» → «Unisci di farina.») | return '' for an empty quantity |
| `should keep line breaks and collapse horizontal whitespace` («Prima riga  \nSeconda riga\n\nTerza» → «Prima riga\nSeconda riga\nTerza»; «Riga A\r\nRiga B»; indented sub-line) | revert to `/\s{2,}/g` |
| `should join a bare count with a space` (Uova «3» → «Sbatti 3 uova in una ciotola.»; 2→4 servings → «6 uova»; pinned accepted row Farina «500», «Aggiungi {{qty}} e impasta.» → «Aggiungi 500 farina e impasta.») | always ` di ` |
| `should not repeat the name in another number` («Aggiungi {{qty}} di pomodoro.» → «Aggiungi 400 g di pomodoro.»; «Sbatti {{qty}} di uovo.» → «Sbatti 3 di uovo.») | stem comparison removed (`kw === word` only) |
| `should compare stems only on the word after the token` (Pesche «2», «Servi {{qty}} accanto al pesce.» → «Servi 2 pesche accanto al pesce.»; Sale «1 pizzico», «Sala con {{qty}}.» → «Sala con 1 pizzico di sale.») | stem comparison on every word of the step |
| `renderStepLabel should resolve tokens and keep one line` (Uova «3», «Sbatti {{qty}}\nin una ciotola capiente e grande», 2→4, max 30 → «Sbatti 6 uova in una ciotola c») | keep the line breaks |
| `inlineStepQuantityTokens should inline only the removed ingredients` | resolve every token, not only removed ids |
| `inlineStepQuantityTokens should keep the rendered text identical` (property over removing Farina «200 g», Uova «3», Sale «», and three at once, next to Zucchero; no two ingredients share a keyword) | inline the raw quantity without the name |
| `inlineStepQuantityTokens should drop the name of a token sharing a keyword` (Farina 00 «200 g» removed next to Farina integrale «100 g»: «Unisci {{qty:a}} e {{qty:b}}.» → stored «Unisci 200 g di farina 00 e {{qty:b}}.», rendered «Unisci 200 g di farina 00 e 100 g.») | inline the raw quantity without the name |
| `inlineStepQuantityTokens should return untouched steps as the same object` (`toBe`) | always spread the step |
| `resolveSelectedIngredientId should fall back to the first existing ingredient` (`{}` → first; stale id → first; valid kept; `[]` → undefined) | drop the existence check |

### Jest — `src/lib/utils/section-assignments.test.ts`
Rewritten (they assert today's behaviour that this spec removes):
- :31-51 `should drop assignments referencing ids…`: step ids become `['s1','s2','s3']`, all
  «Per la base» (the ingredient expectation stays).
- :93-116 `should recompute sectionOrder…`: proposal base(7), base(7), crema(3) →
  `sectionOrder` `[1, 1, 2]`.
- :118-139 `should order step sections…shuffled`: expects s1 base 1, s2 base 1, s3 crema 2.

New:
| Test | Mutation that makes it red |
|---|---|
| `should give an omitted step the previous section` (s3 omitted → «Per la crema», order 2) | no fill |
| `should give leading unassigned steps the first section` (s1 with invented id) | fill starting from `null` |
| `should leave steps section-less when none is assigned` (`stepSections: []` → `[]`, proposal kept) | reject when no step is assigned (`if (sectionByStepId.size === 0) return null`) |
| `should reject a proposal with non-contiguous step sections` (A, A, B, A → `null`) | remove the contiguity check |

Kept unchanged: all `applySectionAssignments`, `hasNamedSections`,
`orderedSectionNamesFromSteps`, `summarizeSectionProposal` tests, and the null/trim cases.

### Component / renderHook
None: the form changes are three call sites of tested pure functions, proven end to end
below. The two cooking-page labels call the tested `renderStepLabel`; their wiring is
checked by eye in phase F item 5 (a timer chip is page appearance only, no Firestore
effect to assert on).

### E2E — `e2e/auth-recipes.spec.ts` (owner user of the file, recipes seeded per test)
| Test | Seed | Gesture | Firestore assertion | Mutation that makes it red |
|---|---|---|---|---|
| `should turn only the whole quantity into a dynamic token when adapting steps` | «Frittata fenicottero», Uova `i-uova` «2», step «Cuoci 20 minuti, poi aggiungi 2 uova.» | edit → «Adatta step esistenti» → «Salva Modifiche» | `steps[0].description` = «Cuoci 20 minuti, poi aggiungi {{qty:i-uova}} uova.» | adapt loop back to `String.replace` |
| `should keep a removed ingredient's quantity as text in the steps` | Farina `i-farina` «200 g», Zucchero `i-zucchero` «100 g»; step «Unisci {{qty:i-farina}} di farina e {{qty:i-zucchero}} di zucchero.» | `page.getByTitle('Rimuovi ingrediente').first()` (the button's content is «✕», its text is in `title`, `recipe-form.tsx:720-728`, so `getByRole` by name finds nothing) → save | description = «Unisci 200 g di farina e {{qty:i-zucchero}} di zucchero.»; `ingredients` = [zucchero] | remove the inline call in `removeIngredientFromSection` |
| `should keep a removed section's quantities as text in the steps` | same, farina in «Per la base», zucchero in «Per la crema» | `page.getByTitle('Elimina sezione e tutti i suoi ingredienti').first()` (`recipe-form.tsx:691-699`, same «✕» content) → save | same description; `ingredients` = [zucchero] | remove the inline call in `removeSection` |
| `should insert the ingredient the select shows on the first click` | Farina, Zucchero; step «Unisci e mescola.» | «Inserisci quantità» without touching the select → save | description = «Unisci e mescola. {{qty:i-farina}}» | `insertIngredientQuantityToken` back to `stepIngredientSelections[stepId]` |

Pattern (first test; the others differ only in seed and gesture):
```ts
test('should turn only the whole quantity into a dynamic token when adapting steps', async ({ page }) => {
  const recipeId = await seedRecipe(owner, {
    title: 'Frittata fenicottero',
    servings: 2,
    ingredients: [{ id: 'i-uova', name: 'Uova', quantity: '2' }],
    steps: ['Cuoci 20 minuti, poi aggiungi 2 uova.'],
  });
  await signIn(page, owner);
  await page.goto(`/ricette/${recipeId}/edit`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByLabel('Titolo')).toHaveValue('Frittata fenicottero');

  await page.getByRole('button', { name: 'Adatta step esistenti' }).click();
  await page.getByRole('button', { name: 'Salva Modifiche' }).click();

  await expect
    .poll(async () => (await db.doc(`recipes/${recipeId}`).get()).get('steps')[0].description)
    .toBe('Cuoci 20 minuti, poi aggiungi {{qty:i-uova}} uova.');
});
```
The suite grows by 4 tests. The count is re-measured at session start (the earlier specs
add tests too) and at closing, and written on WORKFLOW § 3's `Browser tests:` line with the
wall time.

---

## 7. Guided verification

Prerequisites: collaudo count at zero (`node ~/.claude/processi-collaudo.mjs`); emulators up
(`npm run emulators`); `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true npm run dev`. A throwaway
script in `e2e/scratch/` seeds through `e2e/support/backend.ts`: user «cuoco-fenicottero»,
throwaway local password, and two invented recipes:
- «Frittata fenicottero» (2 porzioni): Uova `i-uova` «3», Pomodori pelati `i-pom` «400 g»,
  Farina `i-farina` «200 g». Steps: «Sbatti {{qty:i-uova}} in una ciotola.» · «Aggiungi
  {{qty:i-pom}} di pomodoro.» · «Prepara la padella:\n\n- ungi il fondo  \n- scalda a fuoco
  medio» · «Unisci {{qty:ornitorinco}} e mescola.» (orphan) · «Unisci {{qty:i-farina}} di
  farina e mescola.» The script sets `duration: 5` on step 1 (minutes, `Step.duration`,
  `types/index.ts:118`) so cooking mode offers its timer.
- «Torta ornitorinco» (4 porzioni, legacy text): Uova «2», Farina «200 g». Steps: «Cuoci 20
  minuti, poi aggiungi 2 uova.» · «Impasta 1200 g di farina.» · «Sbatti le uova e cuoci 2
  minuti.»

**A — Invarianza.**
- A1: `npm run test`, `npx tsc --noEmit`, `npx next build --webpack`. Expected: all green;
  Jest count = previous + new cases, the four rewritten ones green.
- A2 (realistic data, read-only): after `mirror-dump` and `mirror-load`, a scratch script
  reads every `recipes` document of the mirror account and counts steps (a) with a
  `{{qty:…}}` immediately followed by a digit or preceded by a digit (the corruption
  signature), (b) with an orphan token, (c) with a line break. Expected: the script writes
  nothing (each document's `updateTime` unchanged), prints three counts and, for (a), the
  recipe titles — in chat only, never in a file. Those recipes are the owner's hand-fix list
  (section 8). The signature finds only a token glued to a digit; a whole bare number
  tokenized in the wrong meaning («cuoci {{qty:x}} minuti») is indistinguishable in saved
  data from an intended token and is not counted.

**B — Cambio di contesto** (scripted, read-only): «Frittata fenicottero» read in its three
contexts — detail page (recipe servings), cooking at 4 people, the edit form's step preview.
Expected: step 1 reads «Sbatti 3 uova in una ciotola.» in detail and in the form preview and
«Sbatti 6 uova in una ciotola.» in cooking; the orphan step reads «Unisci e mescola.» in all
three; no `{{qty` in the text of any of the three pages; the recipe's `updateTime` is unchanged
(reading writes nothing).

**C — Comportamento nuovo** (scripted, Playwright on the dev server, assertions on Firestore):
- C1: «Torta ornitorinco» → edit → «Adatta step esistenti» → save. Expected:
  step 1 = «Cuoci 20 minuti, poi aggiungi {{qty:<uova>}} uova.», step 2 unchanged «Impasta
  1200 g di farina.», step 3 unchanged «Sbatti le uova e cuoci 2 minuti.».
- C2: «Frittata fenicottero» → edit → remove Farina → save. Expected: step 5 = «Unisci 200 g
  di farina e mescola.»; no `{{qty:i-farina}}` anywhere.
- C3: same recipe, add a step «Servi.» → «Inserisci quantità» untouched select → save.
  Expected: the new step ends with `{{qty:i-uova}}` (first ingredient).

**D — Sotto la UI** (scripted, no Anthropic call): after C1-C3 the script reads the two recipes
with the Admin SDK. Expected: every `steps[].id` and every surviving `ingredients[].id` equals
the seeded one (no id rewritten); «Frittata fenicottero» no longer lists `i-farina`; no step
holds `{{qty:i-farina}}`; the orphan `{{qty:ornitorinco}}` is still stored as written (the render
hides it, nothing migrates it). The one route this spec edits, `reorganize-recipe`, is called only
up to its guards: without a token → 401, with a token and an empty body → 400; neither reaches
Anthropic. Its sanitizer is pure and covered by Jest.

**E — Casi negativi** (scripted, on Firestore; no access rule changes, so no owner/intruder pair
applies): «Torta ornitorinco» step 3 «Sbatti le uova e cuoci 2 minuti.» and step 2 «Impasta 1200 g
di farina.» are byte-identical after «Adatta step esistenti» + save (C1); a second «Adatta step
esistenti» + save on the same recipe changes nothing more (step 1 keeps one token, `updateTime`
aside); on a copy of «Frittata fenicottero» whose steps hold no static quantity, «Adatta step
esistenti» + save leaves every `steps[].description` as seeded.

**F — Giro guidato** (at the owner's go; windows opened by
`MSYS_NO_PATHCONV=1 node scripts/collaudo-finestre.mjs --email=… --password=… --url=…`
with the fixture identity; the agent passes the credentials, never the owner; one item per
message):
1. `/ricette/<frittata>` — must read «Sbatti 3 uova in una ciotola.», «Aggiungi 400 g di
   pomodoro.», the padella step as three bullet lines, «Unisci e mescola.». Bug: any
   `{{qty`, «3 di uova», «pomodori pelati di pomodoro», a single merged paragraph.
2. Same page at `--width=390 --height=844`: the bullets stay separate lines on a phone.
3. `/ricette/<frittata>/cooking` at 4 people: «Sbatti 6 uova». Bug: «6 di uova» or 3.
4. `/ricette/<frittata>/edit` (a fresh copy seeded before the item): remove «Pomodori
   pelati» and look at the «Anteprima step» of step 2: it must still read «Aggiungi 400 g di
   pomodoro.». Bug: «Aggiungi di pomodoro.» or a token.
5. `/ricette/<frittata>/cooking` at 4 people, start the timer of step 1: the chip reads
   «Sbatti 6 uova in una ciotola.» (cut at 35 characters) and, when it ends, the toast
   «Timer completato — Sbatti 6 uova in una ciotola.». Bug: any `{{qty` in chip or toast.
Not covered by the tour: the «Organizza in sezioni» dialog (it needs a real AI answer and
D61 gives this spec no calls; the sanitizer is unit-tested only), dark mode (no style
change).

**G — Ripristino:** stop the windows (`--chiudi`), count at zero; stop emulators and dev
server; delete the scratch script and `e2e/scratch/mirror/`; record the outcome (section 9);
then run `npm run test:e2e` last, on the untouched tree.

---

## 8. Rollout

- Firestore rules / indexes: none. Storage: none.
- Environment variables: none.
- Real Anthropic calls: none (D61).
- Order: code only; ships with the normal merge to `main` (Vercel).
- Owner-only steps:
  1. The tour, phase F. Expected: the five items read as stated.
  2. Optional, after release: open each recipe listed by phase A2 (a), correct the step text
     in «Modifica» and save. Expected: a rerun of the A2 count on a new mirror gives 0 for (a).
- Closing measure: Jest green (count reported), `tsc` and build green, `npm run test:e2e`
  green with 4 more tests than at session start, the § 3 line re-measured, tour done.

---

## 9. Documentation

| Document | Change | Net delta |
|---|---|---|
| `AGENTS.md` | Three §5 paragraphs, each named with what it rewrites; texts below. | +560 (+820 / −260) |
| `CLAUDE.md`, outside the two capped blocks | One new bullet in «Recipe text and timers» (new: no existing bullet covers it; spec 02 rewrites the `[QTY:ref]` bullet of that block, :151, which this spec does not touch) and one clause appended to the «Recipe sections» reorganize bullet (:137, which no earlier spec of the series rewrites); texts below. | +355 (≤ 450) |
| `CLAUDE.md` «Recent Changes» | This spec's entry (text below, about 580 characters) replaces the previous spec's entry, which leaves the block; nothing is summed. | entry replaced |
| `CLAUDE.md` «Guided tests closed» | One line added (text below), the oldest of the eight lines the block holds at that point removed (its record stays in `doc/guide/guided-testing.md`). | about ±0 |
| `README.md` | Reorganize «Guarantees» (:1733-1737; no earlier spec of the series edits it): new bullet «A step the model leaves out takes the section of the step before it; a proposal whose steps would alternate between sections is rejected (`reorganized: false`), so a procedure is never reordered.» | +230 |
| `Draft Release Temp.md` | «Bug Fixes»: three new bullets — adapting steps no longer corrupts numbers like «20 minuti» and never turns a time into a quantity; removing an ingredient keeps its quantity in the steps and raw codes never show, timers included; multi-line steps keep their bullets, «3 uova» reads naturally, organized sections never move a step out of order. | +700 |
| `doc/guide/guided-testing.md` | Record of the closed guided test (phases, outcomes, what the tour did not see). | +700 |
| `WORKFLOW.md` § 3 | Starting from the text spec 10 leaves: the `Browser tests:` line rewritten with the new wall time and the re-measured test count. | ±10 |
| Code comments | `step-description.ts` header and adapt doc (in the module above); `section-assignments.ts` sanitize doc; `route.ts` :89-92 comment. | in code |

`DESIGN.md`, `doc/guide/pantry-matching.md`, `SETUP.md`: no change.

**AGENTS.md — each change with what it rewrites** (no spec of the series between 03 and 10
touches these paragraphs)
- §5 «Dynamic Step Quantities» (:280) — starting from the text spec 02 leaves; that text is
  kept and the last sentence extended (+300). Whole final paragraph: «**Dynamic Step
  Quantities**: stored as `{{qty:ingredientId}}`, resolved at runtime. The AI writes
  `[QTY:ref]` in the step text on all three recipe routes and `aiRecipesToParsed()`
  (`lib/utils/ai-recipe-adapter.ts`) converts it. Legacy recipes: use the auto-adapt button in
  edit mode, high-confidence matches only: `adaptStepsToDynamicQuantities` tokenizes only a
  whole quantity found once (`findQuantityOccurrences`), a bare number only when the
  ingredient's name follows it («cuoci 2 minuti» stays text). Removing an ingredient inlines
  its tokens (`inlineStepQuantityTokens`); corrupted saved text is not migrated.»
- §5 «`renderStepDescription` — name fallback» (:282; no earlier spec of the series rewrites
  it) — its first sentence («automatically appends "di {simplifiedName}"», −260) is
  replaced; the `getIngredientKeywords` sentence is kept (+150 net). Whole final paragraph:
  «**`renderStepDescription` — name fallback**: the name is appended only when the text does
  not name the ingredient (a keyword substring, or the stem of the word right after the
  token): a space after a bare count, « di » otherwise. Orphan token → nothing; line breaks
  kept; timer labels via `renderStepLabel()`. If you change `getIngredientKeywords`, it
  affects both rendering and `adaptStepsToDynamicQuantities`.»
- §5 «Sections» (:288) — starting from the text spec 02 leaves (02 rewrites only its first
  sentence); one sentence appended after «…which writes explicit `null` on unassigned
  items.» (+110): «`sanitizeSectionProposal()` gives an omitted step its neighbour's section
  and rejects a non-contiguous split.»

**CLAUDE.md — final texts**
- New bullet, last of «Recipe text and timers» (+259): «- `{{qty:id}}` tokens
  (`step-description.ts`): auto-adapt tokenizes only a whole quantity found once, a bare
  number only before the ingredient's name; an orphan renders as nothing; removing an
  ingredient inlines its text; timer labels use `renderStepLabel()`»
- «Recipe sections» :137, appended at the end of the line (+96): «; the sanitizer gives an
  omitted step its neighbour's section and rejects a non-contiguous split»
- «Recent Changes», the entry that replaces the previous one:
  «### <session date> — Step quantity tokens and section proposals
  - **Steps**: «Adatta step esistenti» tokenizes only whole quantities (never «20 minuti»), a
    bare number only before the ingredient's name; removing an ingredient keeps its quantity
    as text; orphan tokens never show, timer chip and toast included; rendered steps keep
    their line breaks
  - **Sections**: a step the model leaves out joins its neighbour's section; a non-contiguous
    proposal is rejected
  - **Open / next**: steps corrupted before this release are fixed by hand from the guided
    test's list (no migration)»
- «Guided tests closed», new first line: «- **<session date> — Step quantity tokens**:
  <phases and outcome of the guided test>» (the session writes the actual outcome).

---

## 10. Out of scope

| Item | Heir |
|---|---|
| A step added from the form without a section in an already-sectioned recipe still renders first (`steps-list-collapsible.tsx:118-124`, entry `recipe-form.tsx:289`) | 15 recipe-form-state (it recomputes `sectionOrder` and owns how the form writes step sections) |
| `sectionOrder` stale after moving steps in the form (G1-sections-steps-8) | 15 recipe-form-state |
| Empty ingredient/step rows discarded on save, inlining their tokens first | 15 recipe-form-state (uses `inlineStepQuantityTokens`) |
| Scaling of «1.000 g», mixed fractions, «–» ranges, «circa» inside rendered tokens; «(non adattata)» mark | 16 quantity-parser |
| Canonical key v2 changes the render's stem check (one word after the token; v2 separates pesca/pesce, so «{{qty:pesche}} di pesce» gets its name back); render to be listed among key readers | 18 canonical-key-guards / 19 canonical-key-v2 |
| The persisted timer label of the cooking-timers spec (its spec builds it from `step?.description?.slice(0, 50)`) must use `renderStepLabel`, or it persists raw tokens to localStorage | 24 cooking-timers |
| The refetch window of adopted 13 (ingredient back, step already inlined) | 15 recipe-form-state |
| Raw tokens in the AI preview (preview to render through `renderStepDescription`) | 01 ai-recipe-schema-format-extract |
| Toast wording «già ben organizzata» also shown for a rejected non-contiguous split | next planning session, area «assistente AI sulla ricetta» |
| Dead `steps-list.tsx` | elision (dead-code package) |
| Already-saved corrupted text («{{qty:x}}0 minuti») | not deferred: adopted no-migration; hand-fix list from phase A2 |

---

## 11. Contracts and files

Created:
- `findQuantityOccurrences(description: string, quantity: string): number[]` —
  `src/lib/utils/step-description.ts`
- `inlineStepQuantityTokens(steps: Step[], removed: Ingredient[]): Step[]` —
  `src/lib/utils/step-description.ts`
- `resolveSelectedIngredientId(selections: Record<string, string>, stepId: string, all:
  Ingredient[]): string | undefined` — `src/lib/utils/step-description.ts`

Also created:
- `renderStepLabel(step: Step, ingredients: Ingredient[], originalServings: number,
  targetServings: number, maxLength: number): string` — `src/lib/utils/step-description.ts`.
  Used here by the cooking page; the cooking-timers spec must build its persisted timer
  label with it instead of `step?.description?.slice(0, 50)`.

Used:
- `canonicalIngredientKey(name: string): string` — `ingredient-aggregator.ts`, re-exported by
  `ingredient-matching.ts` (semantics change in spec 19, name and
  signature invariant).
- `scaleQuantity(q, from, to): string` — `ingredient-scaler.ts` (signature invariant through spec 16).
- `createStepQuantityToken(ingredientId)` — `step-description.ts` (invariant; used by spec 01's adapter).

Files touched:
- `src/lib/utils/step-description.ts`
- `src/lib/utils/step-description.test.ts`
- `src/lib/utils/section-assignments.ts`
- `src/lib/utils/section-assignments.test.ts`
- `src/components/recipe/recipe-form.tsx`
- `src/app/(dashboard)/ricette/[id]/cooking/page.tsx`
- `src/app/api/reorganize-recipe/route.ts`
- `e2e/support/backend.ts`
- `e2e/auth-recipes.spec.ts`
- `AGENTS.md`, `CLAUDE.md`, `README.md`, `Draft Release Temp.md`,
  `doc/guide/guided-testing.md`, `WORKFLOW.md` (§ 3 line only)

---

## 12. Size and model

- Size: **M** — two pure modules with their tests, three call sites in one component, two
  label lines in the cooking page, a prompt/comment edit, four E2E tests.
- Model: **Opus 5.5 · medium**. Reason: the spec creates four shared contracts reused by the
  recipe-form spec, the cooking-timers spec and the future AI assistant on the recipe (rubric: shared contract → Opus,
  even if small). Nothing requires high.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **M**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/11-step-quantity-tokens.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/11-step-quantity-tokens.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 11 nella tabella dell'indice passano a «implemented <data>»
```
