# 16 — One quantity parser for scaling, aggregation and pantry comparison

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 07, 08 · **Size**: M · **Model**: Opus 5.5 · medium

Line numbers: commit de6e64a, 2026-12-10. Series labels (spec numbers, D-numbers, defect ids)
appear only in this spec, never in code, comments or test names.

Starting point: the code left by specs 01-15. None of them touches `ingredient-scaler.ts`,
`ingredient-aggregator.ts` (quantity part) or `parseQuantity` (checked in specs 01-10: spec 01
adds a write-time *formatter* in the AI adapter, spec 07 adds a *reader* of `parseQuantity`,
spec 10 touches `pantry-batch.ts` around `toPantryUnits` only). Spec 11 rewrites the render of
`step-description.ts` but keeps the `scaleQuantity` call. Specs 11 and 12 edit
`cooking/page.tsx` in other regions (timer toast and chip `:109`, `:499`, steps `:577`; not-found
`:397-403`); the regions this spec edits (`:17`, `:25`, `:68`, `:181-195`, `:555-567`) are cited at
de6e64a and are untouched by them.

## 1. The problem today

Verified by re-reading the code and by running the de6e64a originals side by side with the
modules of section 4 (planning session of 2026-12-10, section 4.8).

| Id | Path · function · lines | What the code does today | Severity |
|---|---|---|---|
| G1-sections-steps-2 | `src/lib/utils/ingredient-scaler.ts` · `scaleNumericQuantity` · 61-105 | `:64` rewrites every `digit [.,] digit` into a decimal comma, so «1.000 g» is 1. The three readers are anchored on the first number (`:67` fraction `^(\d+)\/(\d+)`, `:80` range `^…-…`, `:93` number `^(\d+(?:,\d+)?)`) and the rest goes into the unit. Run 4→8: «1.000 g» → «2 g»; «1 1/2 tazza» → «2 1/2 tazza»; «2 o 3 cucchiai» → «4 o 3 cucchiai»; «2–3 cucchiai» → «4 –3 cucchiai»; «1 / 2 tazza» → «2 / 2 tazza». Same result reaches cooking (`cooking/page.tsx:191`), step tokens (`step-description.ts:49`), the family-plan list (`ingredient-aggregator.ts:111`, `:132`) and the pantry deduction (`pantry-deduction.ts:70`). | medium |
| G1-sections-steps-3 | `ingredient-scaler.ts` · `scaleQuantity` / `scaleNumericQuantity` · 43-47, 93-104 | A quantity starting with a word or a Unicode fraction matches none of the anchored regexes and `:104` returns it unchanged, silently: «circa 200 g», «ca. 100 g», «½ bicchiere» stay as written at 8 people. «1 ½ cucchiaio» → «2 ½ cucchiaio» (wrong number). The list at `:43` holds «un pizzico» but not «pizzico», so «1 pizzico di sale» → «2 pizzico di sale». Cooking still says «Le quantità degli ingredienti sono state adattate automaticamente» with no condition (`cooking/page.tsx:555-559`). | medium |
| G1-shopping-10 | `src/lib/utils/ingredient-aggregator.ts` · `parseQuantity` · 455-461; scaler `:64`, `:93-100` | `:455` converts only the comma; `:458` `^(\d+(?:\.\d+)?)\s*(.*)$` reads «1.000» as a decimal; `:461` `parseFloat` → 1. «1.000 g» + «200 g» → «201 g». Through `comparePantryStock` (`ingredient-matching.ts:215`) a 500 g stock "covers" «1.000 g»: a false «Hai già in casa». | medium |
| G1-defect-classes-4 | `ingredient-aggregator.ts` · `parseQuantity` / `mergeQuantities` · 412-471; scaler 61-105 | `parseQuantity` reads the first number and puts the rest in the unit. Merges (run): «1 1/2 cucchiaio» ×2 → «2 1/2 cucchiaio»; «1/2 tazza» ×2 → «2 /2 tazza»; «2-3» ×2 → «4 -3»; «1.000 g» + «200 g» → «201 g». Two parsers, two answers for the same string: the scaler reads «1/2 tazza» right, the aggregator reads it as 1 «/2 tazza». Other readers: `ingredient-matching.ts:215`, `pantry-batch.ts:92`, `:97`. | medium |
| G4-g4-pantry-coverage-double-counted-plan-adhoc-5 | `ingredient-aggregator.ts` · `mergeQuantities` · 438-440 | The sum branch (`:415-436`) needs every quantity parsed and one dimension. Otherwise `:439` `[...new Set(quantities…)]` collapses identical strings. Run: «1 spicchio», «1 spicchio», «q.b.» → «1 spicchio + q.b.»; «200 g», «200 g», «1 cucchiaio» → «200 g + 1 cucchiaio». The list asks for half. | medium |

Also read, not assigned but constraining the design:
- `ingredient-aggregator.ts:107-111`: a legacy slot (`servingsPlanned == null`) copies
  `ing.quantity` and never calls the scaler. Pinned by `ingredient-aggregator.test.ts:267-325`.
- `ingredient-aggregator.ts:222-225`: only a row with 2+ contributions enters `mergeQuantities`;
  a single contribution is shown as written.
- `pantry-batch.ts:89` splits a list quantity on `' + '`; `ingredient-matching.ts:213` treats any
  `' + '` as `unparsable`. The separator is a contract.
- `NON_SCALABLE_RE` exists twice: `ingredient-aggregator.ts:370` (regex) and the array at
  `ingredient-scaler.ts:43`. `formatNumber` (`ingredient-scaler.ts:119-135`) and
  `formatItalianNumber` (`ingredient-aggregator.ts:484-488`) are the same function written twice.
- `tsconfig.json:3` targets ES2017; no regex lookbehind exists in `src` (grep `(?<`).
- No test imports the scaler (grep). `npx jest src/lib/utils/ingredient-aggregator.test.ts` today:
  35/35 green, no case with thousands, mixed numbers, ranges in a merge or duplicates next to q.b.

---

## 2. Goal and acceptance criteria

Goal: one module reads every ingredient quantity string; scaling, list sums and the pantry
comparison all get the same number from the same string; a string whose leading number cannot be
read whole is left as written and, in cooking, said so. A string holding two quantities («1 kg e
200 g», «2 uova e 1 tuorlo», «1 limone e mezzo», also «1 lattina (400 g)») is unreadable as a
whole; «un/una/uno/un'» and «mezzo/mezza» in front of a unit or a noun are read as 1 and 0,5.

| AC | Criterion | Closed by |
|---|---|---|
| AC1 | `parseQuantityExpression` reads: integers; decimals with comma or point, spaced comma («1, 5»); the thousands point only before g/gr/grammi/mg/ml/millilitri («1.000 g» = 1000, «1.500 kg» = 1,5, «1.000» = 1); «1/2», «1 / 2», «1 1/2», «1 e 1/2», ½ ¼ ¾ ⅓ ⅔ alone or after an integer; ranges with «-», «–», «—», « o »; prefixes «circa», «ca.», «ca» only; «un», «una», «uno», «un'» = 1 and «mezzo», «mezza» = 0,5 in front of a word («una cipolla», «un'arancia», «mezzo limone»), never in front of «po'», «poco», «pochino», «o», «e». | `quantity.test.ts` tests 1-5, 10 |
| AC2 | A number IMMEDIATELY followed by a digit, «/», a fraction sign or a second decimal part, a zero denominator, a fixed phrase next to another number or number word («100 g + q.b.», «2 cucchiai, a piacere», «un cucchiaio di zucchero e un pizzico di sale»), and a second quantity anywhere in the unit text — a digit, a fraction sign or «un/una/uno/mezzo/mezza» («1 kg e 200 g», «2 uova e 1 tuorlo», «1 limone e mezzo», «una cipolla e mezza», «1 lattina (400 g)», «2 x 125 g») → `unrecognized`. «0.500 g» = 0,5. | `quantity.test.ts` tests 2, 7 |
| AC3 | «q.b.», «quanto basta», «a piacere», «pizzico/pizzichi» and «presa/prese», alone or with their own count («1 pizzico», «una presa», «mezzo pizzico», «3 prese»), and a blank string → `unscalable`. | `quantity.test.ts` test 6 |
| AC4 | Scaling 4→8: «1.000 g» → «2000 g», «1 1/2 tazza» → «3 tazza», «1 ½ cucchiaio» → «3 cucchiaio», «½ bicchiere» → «1 bicchiere», «2 o 3 cucchiai» → «4 o 6 cucchiai», «2–3 cucchiai» → «4-6 cucchiai», «1 / 2 tazza» → «1 tazza», «circa 200 g» → «circa 400 g», «un cucchiaio» → «2 cucchiaio», «una cipolla» → «2 cipolla», «mezzo limone» → «1 limone»; every example of today's doc comment (`ingredient-scaler.ts:16-22`) unchanged. | `ingredient-scaler.test.ts` tests 1-3 |
| AC5 | «1 pizzico di sale», «una presa» and «mezzo pizzico» are never multiplied. | `ingredient-scaler.test.ts` test 4 |
| AC6 | `scaleQuantityDetailed` returns `scaled: false` only for an `unrecognized` string at different servings («un po' di brodo», «100 g + q.b.», «1 kg e 200 g», «1 lattina (400 g)»: text as written); `scaleQuantity` keeps its signature and returns `.text`. | `ingredient-scaler.test.ts` tests 5-6 |
| AC7 | Cooking: an ingredient whose quantity was not adapted shows «(non adattata)» (compound quantities included); the line under the stepper becomes «Le quantità degli ingredienti sono state adattate, tranne quelle segnate» when at least one is marked; a blank quantity and «q.b.» are never marked. | `ingredient-scaler.test.ts` test 7, `ingredient-list-collapsible.test.tsx`, guided F1 |
| AC8 | `parseQuantity` keeps name, export and return type; only a single amount gives a value («una cipolla» = 1 count `cipolla`); range, unscalable and unrecognized (compound included) → `null` (pantry `unparsable`). «1.000 g» against 500 g of stock is comparable and NOT sufficient. | `ingredient-aggregator.test.ts` parseQuantity tests, `ingredient-matching.test.ts` new tests |
| AC9 | `mergeQuantities`: amounts sum per mass/volume dimension or identical count unit («una cipolla» + «1 cipolla» → «2 cipolla»); ranges sum end by end with amounts of the same bucket; only digit-free leftovers are deduplicated, so two compound strings stay two («1 lattina (400 g) + 1 lattina (400 g)»); leftovers join with « + » in order of first appearance; a bucket with one member is shown as written. | `ingredient-aggregator.test.ts` merge tests |
| AC10 | Old weeks: a legacy slot never enters the scaler and a single-contribution row is byte-identical; a row with 2+ contributions shows the corrected sum («1.000 g» + «200 g» → «1,2 kg») and that total reaches the pantry via «Aggiungi alla dispensa» (`pantry_items` doc `qty: 1.2`, `unit: 'kg'`). | `ingredient-aggregator.test.ts` legacy tests; E2E `e2e/quantities.spec.ts` test 2 |
| AC11 | End of cooking deducts «1.000 g» from a 2 kg entry as 1 kg (`pantry_items` doc `qty: 1`). | `pantry-deduction.test.ts` new test; E2E `e2e/quantities.spec.ts` test 1 |
| AC12 | Number reading lives only in `quantity.ts`: no `parseFloat(` and no `NON_SCALABLE_RE =` in `ingredient-scaler.ts` / `ingredient-aggregator.ts`; no lookbehind in `quantity.ts`. | `quantity.test.ts` test 9 |
| AC13 | Existing suites stay green: `ingredient-aggregator.test.ts` (35), `ingredient-matching.test.ts`, `pantry-batch.test.ts`, `pantry-deduction.test.ts`, `step-description.test.ts`, spec 07's `shopping-state` tests; E2E `plan-shopping.spec.ts` («1000 g», «60 g») and `pantry-cooking.spec.ts` («5 pz → 3 pz»). | Jest per file, `npm run test:e2e`, guided A |

---

## 3. Decisions

Owner's (all 2026-12-10, from the series index § 4):
- **D59** — «Sì, corrette anche le vecchie»: the corrected aggregation applies to every plan; the
  legacy invariant stays on SCALING, not on the sum. Here: `buildContributions` unchanged in the
  legacy branch; `mergeQuantities` corrected for every row with 2+ contributions.
- **D60** — «1 pizzico»/«presa»: «non si moltiplicano». Here: they are `unscalable` in the parser.
- **D8** — order: data that is lost («quantità nei passi» included) before the rest; the parser goes
  last of the recipe-form direction, after steps (11) and form (15).
- Adopted by the planner, listed in the series index § 4: «in cottura una quantità non adattabile è
  segnata «(non adattata)»»; «nessuna migrazione delle quantità «N, M unità» già salvate (lettura
  tollerante)» — here the parser keeps reading «1, 5 kg» as 1,5.
- Adopted by the planner on 2026-12-10, reversible:
  - **Compound quantities** («1 kg e 200 g», «2 uova e 1 tuorlo», «1 limone e mezzo») are marked
    «(non adattata)» in cooking instead of being scaled in their first number only. Accepted cost:
    «1 lattina (400 g)» and «2 x 125 g» are marked and left as written too. Here:
    `SECOND_QUANTITY_RE` in `quantity.ts` makes the whole string `unrecognized` (A16-11).
  - **Number words**: «un/una/uno» and «mezzo/mezza» in front of a unit or a noun are 1 and 0,5 and
    are adapted, except pinch and presa (D60). Here: `NUMBER_WORD_RE` in `quantity.ts` (A16-13).

Adopted earlier in the planning session (reversible): thousands point only before
g/gr/grammi/mg/ml/millilitri; ranges never compared with the pantry; « + » separator unchanged;
no regex lookbehind; ranges summed end by end.

Adopted here, reversible:
- **A16-1** `scaled` means "the text is right for the target servings": `false` only for
  `unrecognized` at different servings. `unscalable` («q.b.», a pinch) is `true`. Reason: marking
  every «q.b.» «(non adattata)» is noise; the mark must point at real doubt.
- **A16-2** Blank string → `unscalable` (the contract has four kinds; blank has nothing to adapt).
- **A16-3** A bucket with one member keeps its original text in a merged row («1/2 tazza + q.b.»
  stays as is). Reason: a row changes only where a real sum happened, the smallest visible change
  D59 allows.
- **A16-4** A sum where any member had «circa»/«ca.» is printed «circa …». Reason: approximate
  plus exact is still approximate.
- **A16-5** Two «1 pizzico» in one row → «1 pizzico + 1 pizzico» (today «2 pizzico»). Reason: the
  digit-free dedup rule adopted above; a pinch has no value to add. Rare, truthful.
- **A16-6** Merged range output uses «-»; a scaled « o » range keeps « o ». mass/volume ranges
  switch to kg/l when the upper end is ≥ 1000 («600-800 g» + «400 g» → «1-1,2 kg»).
- **A16-7** The shared formatter keeps the name `formatItalianNumber` and moves to `quantity.ts`,
  re-exported from the aggregator. The planning session first called it `formatQuantityNumber`; renaming would
  touch two importing files (`ingredient-matching.ts:4` and its re-export `:38`, `pantry-batch.ts:7`)
  for nothing. It is not a shared contract of the series.
- **A16-8** Cooking marks unadapted rows through a new optional prop of
  `IngredientListCollapsible`, not by appending text to `quantity` (which renders inside
  parentheses, `ingredient-list-collapsible.tsx:202`: «(un po' (non adattata))»).
- **A16-9** The setup screen sentence «saranno adattate automaticamente»
  (`cooking/page.tsx:467-470`) is unchanged: it lists no quantity yet.
- **A16-10** The mark uses weight, not italics: `text-sm font-medium text-muted-foreground`
  (DESIGN.md:144, «Jost body text is never italicized»).
- **A16-11** One quantity per string. Once the leading quantity is read, a digit, a fraction sign
  or a number word («un/una/uno/mezzo/mezza») left in the unit text makes the whole string
  `unrecognized` (`SECOND_QUANTITY_RE`, checked in the amount, range and number-word paths): «1 kg e
  200 g», «2 uova e 1 tuorlo», «1 limone e mezzo», «una cipolla e mezza», «1 lattina (400 g)», «2 x
  125 g», «1 confezione da 250 g». Where each reader goes with it:
  - cooking: text as written, marked «(non adattata)» (today «2 kg e 200 g», half right, unmarked);
  - family-plan list (`buildContributions` → `scaleQuantity`): copied as written at any people
    count, with no mark — the list has no mark today for any unreadable string («un po'»); «1
    lattina (400 g)» for 8 people from a recipe for 4 reads «1 lattina (400 g)» where today it reads
    «2 lattina (400 g)» (the mark on the list goes to section 10);
  - merge: a digit-bearing leftover, never deduplicated: «1 lattina (400 g)» twice →
    «1 lattina (400 g) + 1 lattina (400 g)» (today «2 lattina (400 g)»);
  - pantry: `parseQuantity` → `null` → `unparsable` (today a count with the unit «kg e 200 g»:
    `dimension-mismatch` against a kg entry, `unit-mismatch` against a pz entry; every reason but
    `empty` is the same badge, `ingredient-matching.ts:295-298`).
  Reason: the planner's choice of 2026-12-10 above — scaling only the first number is half right and
  silent; the mark points at it.
- **A16-12** A fixed phrase («q.b.», «a piacere», a pinch, a presa) is `unscalable` only when no
  other number or number word («un/una/uno/mezzo/mezza») is left once the phrase and its own count
  («1 pizzico», «una presa», «mezzo pizzico») are removed (`FIXED_PHRASE_RE`, then
  `SECOND_QUANTITY_RE` on the remainder); otherwise the string is `unrecognized`: «100 g + q.b.»,
  «2 cucchiai, a piacere» and «un cucchiaio di zucchero e un pizzico di sale» stay as written and
  are marked «(non adattata)». Today the scaler returns them unchanged
  and unmarked (`ingredient-scaler.ts:43-47`, `includes`). Reason: the 100 g was not adapted; the
  mark must point at real doubt (A16-1).
- **A16-13** Number words are read at the start of the body (after an optional «circa»/«ca.»):
  «un», «una», «uno», «un'» = 1, «mezzo», «mezza» = 0,5, only when a word follows
  (`NUMBER_WORD_RE`, a lookahead, ES2017-safe): «un cucchiaio» → 1 `cucchiaio`, «un'arancia» → 1
  `arancia`, «mezzo limone» → 0,5 `limone`; «un filo d'olio», «una noce di burro», «un paio di
  uova» are read the same way (1 of what follows) and are adapted, pinch and presa excepted. Not read in front of «po'», «poco», «pochino» («un po'
  di brodo» stays `unrecognized`, marked) nor of «o»/«e» («una o due cipolle» stays
  `unrecognized`); a bare «mezzo» or «uno» is `unrecognized`. Pinch and presa never reach this
  path: `NON_SCALABLE_RE` runs first, so «un pizzico», «una presa», «mezzo pizzico» stay
  `unscalable` (D60). The scaled text drops the word: «una cipolla» 4→8 → «2 cipolla» (singular
  unit text kept as written, section 10). Today these strings stay as written, unmarked
  (`ingredient-scaler.ts:104`), and the list cannot sum «una cipolla» with «1 cipolla».

Overturned: today «1 pizzico» is scaled («2 pizzico»), by code, not by any documented decision —
D60 (2026-12-10) fixes it. Today «1 kg e 200 g» and «1 lattina (400 g)» scale their first number
only, by code — the planner's choice of 2026-12-10 marks them instead. CLAUDE.md «(`aggregateIngredients`/`mergeQuantities` untouched)» was a
boundary note of the family plan, not a decision on merges; D59 overrides it.

---

## 4. The solution

### 4.1 Data
No Firestore field, rule, index or migration. Quantities stay free text in `Ingredient.quantity`;
saved strings are never rewritten (lazy reading). `ShoppingItem.id` derives from the canonical
key (`ingredient-aggregator.ts:228`), not from quantities: check marks survive the new sums.

### 4.2 New pure module `src/lib/utils/quantity.ts` (complete, run)

```ts
/**
 * The one reader of ingredient quantity strings.
 *
 * Scaling (ingredient-scaler.ts), summing on the shopping list and the pantry
 * comparison (parseQuantity / mergeQuantities in ingredient-aggregator.ts) all
 * read a quantity through parseQuantityExpression(), so "1.000 g" or "1 1/2"
 * can never mean one thing in a sum and another in a scaled list. A new
 * quantity format is added HERE, with its row in quantity.test.ts.
 *
 * Self-contained on purpose: no import, so both the scaler and the aggregator
 * can depend on it without a cycle.
 *
 * ONE QUANTITY PER STRING: a second quantity anywhere in the text ("1 kg e
 * 200 g", "2 uova e 1 tuorlo", "1 limone e mezzo", and also "1 lattina (400 g)",
 * "2 x 125 g") makes the whole string unrecognized, so it is left as written
 * and, in cooking, marked: scaling only its first number would be half right.
 *
 * NO REGEX LOOKBEHIND: tsconfig targets ES2017 and TypeScript does not rewrite
 * regular expressions, so a lookbehind would work or not depending on the
 * browser. Boundaries are checked on the remainder instead.
 */

export type QuantityExpression =
  | { kind: 'amount'; value: number; unitText: string; prefix: string }
  | { kind: 'range'; min: number; max: number; unitText: string; prefix: string; sep: string }
  | { kind: 'unscalable' }
  | { kind: 'unrecognized' };

/**
 * Quantities that do not depend on the servings: "q.b.", "a piacere", a pinch.
 * "1 pizzico" is as fixed as "un pizzico": a pinch is not multiplied.
 */
export const NON_SCALABLE_RE = /q\.\s?b\.?|quanto\s+basta|pizzic|\bpres[ae]\b|a\s+piacere/i;

/**
 * The fixed phrases with the count that belongs to them ("1 pizzico", "una
 * presa", "mezzo pizzico"). Removed before looking for any other number or
 * number word: "100 g + q.b." keeps a "100" and "un cucchiaio di zucchero e un
 * pizzico di sale" keeps an "un" that nobody adapted, so both are unrecognized
 * (marked in cooking), while "1 pizzico di sale" has nothing left to adapt.
 */
const FIXED_PHRASE_RE =
  /(?:\b(?:un|una|uno|mezzo|mezza)\s+|\d+\s*)?(?:q\.\s?b\.?|quanto\s+basta|pizzic\w*|\bpres[ae]\b|a\s+piacere)/gi;

/** Closed whitelist of approximation prefixes read before the number. */
const PREFIX_RE = /^(circa\s+|ca\.\s*|ca\s+)/i;

const UNICODE_FRACTIONS: Record<string, number> = {
  '½': 1 / 2,
  '¼': 1 / 4,
  '¾': 3 / 4,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
};
const FRACTION_CHARS = '½¼¾⅓⅔';

/**
 * Units in front of which "1.000" is an Italian thousands separator. Anywhere
 * else the point stays a decimal point, as before: "1.500 kg" is 1,5 kg and a
 * bare "1.000" is 1.
 */
const THOUSANDS_UNITS = new Set(['g', 'gr', 'grammi', 'mg', 'ml', 'millilitri']);

const MIXED_ASCII_RE = /^(\d+)\s+(?:e\s+)?(\d+)\s*\/\s*(\d+)/;
const MIXED_UNICODE_RE = new RegExp(`^(\\d+)\\s*(?:e\\s+)?([${FRACTION_CHARS}])`);
const FRACTION_RE = /^(\d+)\s*\/\s*(\d+)/;
const UNICODE_RE = new RegExp(`^([${FRACTION_CHARS}])`);
const GROUPED_RE = /^([1-9]\d{0,2}(?:\.\d{3})+)/;
const DECIMAL_RE = /^(\d+(?:\s*[.,]\s*\d+)?)/;
const RANGE_SEP_RE = /^(\s*[-–—]\s*|\s+o\s+)/;

/**
 * "un", "una", "uno", "un'" (1) and "mezzo", "mezza" (0,5) in front of a word:
 * "una cipolla", "un'arancia", "mezzo limone". Not in front of "po'", "poco",
 * "pochino" ("un po' di brodo" has no amount) nor of "o"/"e" ("una o due
 * cipolle"). A pinch or a presa never gets here: NON_SCALABLE_RE comes first.
 */
const NUMBER_WORD_RE =
  /^(?:(un|uno|una|mezzo|mezza)\s+|(un)['’]\s*)(?!(?:o|e|po|poco|pochino)(?![a-zà-ù]))(?=[a-zà-ù])/i;

/**
 * A second quantity in the unit text: a digit, a fraction sign or a number word.
 * "kg e 200 g", "uova e 1 tuorlo", "limone e mezzo", "lattina (400 g)".
 */
const SECOND_QUANTITY_RE = new RegExp(`[\\d${FRACTION_CHARS}]|\\b(?:un|una|uno|mezzo|mezza)\\b`, 'i');

/** What may not follow a number: another digit, a slash, a fraction, a second decimal part. */
const DANGLING_RE = new RegExp(`^\\s*(?:[\\d/${FRACTION_CHARS}]|[.,]\\s*\\d)`);

interface NumberToken {
  value: number;
  length: number;
  grouped: boolean;
}

function readNumber(text: string, allowGrouped: boolean): NumberToken | null {
  let m = text.match(MIXED_ASCII_RE);
  if (m) {
    const den = Number(m[3]);
    if (den === 0) return null;
    return { value: Number(m[1]) + Number(m[2]) / den, length: m[0].length, grouped: false };
  }
  m = text.match(MIXED_UNICODE_RE);
  if (m) return { value: Number(m[1]) + UNICODE_FRACTIONS[m[2]], length: m[0].length, grouped: false };
  m = text.match(FRACTION_RE);
  if (m) {
    const den = Number(m[2]);
    if (den === 0) return null;
    return { value: Number(m[1]) / den, length: m[0].length, grouped: false };
  }
  m = text.match(UNICODE_RE);
  if (m) return { value: UNICODE_FRACTIONS[m[1]], length: m[0].length, grouped: false };
  if (allowGrouped) {
    m = text.match(GROUPED_RE);
    if (m) return { value: Number(m[1].replace(/\./g, '')), length: m[0].length, grouped: true };
  }
  m = text.match(DECIMAL_RE);
  if (m) {
    return { value: Number(m[1].replace(/\s/g, '').replace(',', '.')), length: m[0].length, grouped: false };
  }
  return null;
}

/** First word of the unit text, lowercased, without a trailing period ("g.", "Grammi"). */
function leadingUnitWord(unitText: string): string {
  const m = unitText.match(/^([a-zà-ù]+)/i);
  return m ? m[1].toLowerCase() : '';
}

function parseBody(body: string, prefix: string, allowGrouped: boolean): QuantityExpression {
  const first = readNumber(body, allowGrouped);
  if (!first) return { kind: 'unrecognized' };
  let rest = body.slice(first.length);
  let grouped = first.grouped;

  const sepMatch = rest.match(RANGE_SEP_RE);
  if (sepMatch) {
    const second = readNumber(rest.slice(sepMatch[0].length), allowGrouped);
    if (second) {
      rest = rest.slice(sepMatch[0].length + second.length);
      grouped = grouped || second.grouped;
      if (DANGLING_RE.test(rest)) return { kind: 'unrecognized' };
      const unitText = rest.trim();
      if (grouped && !THOUSANDS_UNITS.has(leadingUnitWord(unitText))) {
        return parseBody(body, prefix, false);
      }
      if (SECOND_QUANTITY_RE.test(unitText)) return { kind: 'unrecognized' };
      const sep = sepMatch[0].trim() === 'o' ? 'o' : '-';
      return { kind: 'range', min: first.value, max: second.value, unitText, prefix, sep };
    }
  }

  if (DANGLING_RE.test(rest)) {
    // "1.000 kg": the grouped reading left nothing dangling but is not allowed
    // for this unit; anything else dangling is unreadable.
    return grouped ? parseBody(body, prefix, false) : { kind: 'unrecognized' };
  }
  const unitText = rest.trim();
  if (grouped && !THOUSANDS_UNITS.has(leadingUnitWord(unitText))) {
    return parseBody(body, prefix, false);
  }
  if (SECOND_QUANTITY_RE.test(unitText)) return { kind: 'unrecognized' };
  return { kind: 'amount', value: first.value, unitText, prefix };
}

function parseNumberWord(body: string, prefix: string): QuantityExpression | null {
  const m = body.match(NUMBER_WORD_RE);
  if (!m) return null;
  const word = (m[1] || m[2]).toLowerCase();
  const unitText = body.slice(m[0].length).trim();
  if (SECOND_QUANTITY_RE.test(unitText)) return { kind: 'unrecognized' };
  return { kind: 'amount', value: word.startsWith('mezz') ? 0.5 : 1, unitText, prefix };
}

/**
 * Reads an ingredient quantity string.
 *
 * - 'amount': one number (integer, decimal with comma or point, "1/2", "1 1/2",
 *   "1 e 1/2", "½", "1 ½", "1.000 g" before g/gr/grammi/mg/ml/millilitri, or
 *   "un"/"una"/"uno"/"un'" = 1 and "mezzo"/"mezza" = 0,5 in front of a word),
 *   optionally after "circa"/"ca."; unitText is the trimmed rest as written.
 * - 'range': two numbers joined by "-", "–", "—" or " o "; sep is '-' or 'o'.
 * - 'unscalable': blank, or a fixed phrase of NON_SCALABLE_RE with no other
 *   number or number word ("q.b.", "1 pizzico di sale", "mezzo pizzico").
 * - 'unrecognized': anything else: a fixed phrase next to another number or
 *   number word ("100 g + q.b.", "un cucchiaio e un pizzico"), a number followed at once by another number, a slash or
 *   a fraction it could not read ("2 3 uova", "1/2/3"), a second quantity in
 *   the unit text ("1 kg e 200 g", "1 limone e mezzo", "1 lattina (400 g)"),
 *   "un po'". Callers leave such a string as written.
 */
export function parseQuantityExpression(raw: string): QuantityExpression {
  const text = raw.trim();
  if (!text) return { kind: 'unscalable' };
  if (NON_SCALABLE_RE.test(text)) {
    return SECOND_QUANTITY_RE.test(text.replace(FIXED_PHRASE_RE, ''))
      ? { kind: 'unrecognized' }
      : { kind: 'unscalable' };
  }

  const prefixMatch = text.match(PREFIX_RE);
  const prefix = prefixMatch ? prefixMatch[1].trim() : '';
  const body = prefixMatch ? text.slice(prefixMatch[0].length) : text;
  return parseNumberWord(body, prefix) ?? parseBody(body, prefix, true);
}

/**
 * Italian number format: decimal comma, at most two decimals, no trailing
 * zeros, never a thousands separator ("1500", "1,5", "0,33").
 */
export function formatItalianNumber(value: number): string {
  if (value % 1 === 0) return String(value);
  const rounded = Math.round(value * 100) / 100;
  return rounded.toString().replace('.', ',');
}
```

### 4.3 `src/lib/utils/ingredient-scaler.ts` — rewritten whole (complete, run)

Final signatures: `scaleQuantity(quantity: string, originalServings: number, newServings: number): string`
(unchanged), `scaleQuantityDetailed(…): ScaledQuantity`, `scaleIngredientList(ingredients: Ingredient[],
originalServings: number, newServings: number): ScaledIngredientList` (new). `scaleNumericQuantity`,
`formatScaledNumber`, `formatNumber` and the `nonScalable` array disappear.

```ts
import type { Ingredient } from '@/types';
import { formatItalianNumber, parseQuantityExpression } from './quantity';

/**
 * Scaling of ingredient quantities to a different number of servings.
 *
 * Every string is read by parseQuantityExpression() (quantity.ts), the parser
 * the shopping-list sums and the pantry comparison use too. Output is always
 * decimal with the Italian comma, never a fraction:
 *   scaleQuantity("200 g", 4, 2)         → "100 g"
 *   scaleQuantity("1/2 tazza", 2, 4)     → "1 tazza"
 *   scaleQuantity("1 1/2 tazza", 4, 8)   → "3 tazza"
 *   scaleQuantity("1.000 g", 4, 8)       → "2000 g"
 *   scaleQuantity("circa 200 g", 4, 8)   → "circa 400 g"
 *   scaleQuantity("2 o 3 cucchiai", 4, 8) → "4 o 6 cucchiai"
 *   scaleQuantity("2–3 cucchiai", 4, 8)  → "4-6 cucchiai"
 *   scaleQuantity("una cipolla", 4, 8)   → "2 cipolla"
 *   scaleQuantity("mezzo limone", 4, 8)  → "1 limone"
 *   scaleQuantity("1 pizzico", 4, 8)     → "1 pizzico" (a pinch is not multiplied)
 *   scaleQuantity("un po' di brodo", 4, 8) → unchanged, scaled: false
 *   scaleQuantity("1 kg e 200 g", 4, 8)  → unchanged, scaled: false (two quantities)
 */

export interface ScaledQuantity {
  text: string;
  /**
   * False only when the servings differ and the string could not be read
   * (kind 'unrecognized'): the text is the original, NOT adapted. True when it
   * was scaled, when it does not depend on servings ("q.b.", blank), and when
   * the servings are equal or invalid.
   */
  scaled: boolean;
}

/**
 * Scales a quantity from originalServings to newServings and says whether the
 * returned text really reflects the new servings.
 *
 * Equal (or invalid) servings return the string untouched — but the legacy
 * shopping-list invariant must NOT lean on this early return: a slot with
 * servingsPlanned == null never calls the scaler at all (buildContributions).
 */
export function scaleQuantityDetailed(
  quantity: string,
  originalServings: number,
  newServings: number
): ScaledQuantity {
  if (originalServings <= 0 || newServings <= 0 || originalServings === newServings) {
    return { text: quantity, scaled: true };
  }
  const factor = newServings / originalServings;
  const expression = parseQuantityExpression(quantity);

  switch (expression.kind) {
    case 'unscalable':
      return { text: quantity, scaled: true };
    case 'unrecognized':
      return { text: quantity, scaled: false };
    case 'amount':
      return {
        text: joinParts(expression.prefix, formatItalianNumber(expression.value * factor), expression.unitText),
        scaled: true,
      };
    case 'range': {
      const separator = expression.sep === 'o' ? ' o ' : '-';
      const numbers =
        formatItalianNumber(expression.min * factor) + separator + formatItalianNumber(expression.max * factor);
      return { text: joinParts(expression.prefix, numbers, expression.unitText), scaled: true };
    }
  }
}

/** Same as scaleQuantityDetailed(), text only. Signature unchanged for every caller. */
export function scaleQuantity(quantity: string, originalServings: number, newServings: number): string {
  return scaleQuantityDetailed(quantity, originalServings, newServings).text;
}

export interface ScaledIngredientList {
  ingredients: Ingredient[];
  /** Ids of the ingredients whose quantity could not be adapted (scaled: false). */
  unadaptedIds: string[];
}

/**
 * Cooking mode's ingredient column: every quantity scaled, plus the ids the
 * page marks «(non adattata)». A blank quantity stays blank and is never marked.
 */
export function scaleIngredientList(
  ingredients: Ingredient[],
  originalServings: number,
  newServings: number
): ScaledIngredientList {
  const unadaptedIds: string[] = [];
  const scaled = ingredients.map(ingredient => {
    if (!ingredient.quantity) return { ...ingredient, quantity: '' };
    const result = scaleQuantityDetailed(ingredient.quantity, originalServings, newServings);
    if (!result.scaled) unadaptedIds.push(ingredient.id);
    return { ...ingredient, quantity: result.text };
  });
  return { ingredients: scaled, unadaptedIds };
}

function joinParts(prefix: string, numbers: string, unitText: string): string {
  return [prefix, numbers, unitText].filter(part => part !== '').join(' ');
}
```

### 4.4 `src/lib/utils/ingredient-aggregator.ts` — changed region (complete, run)

- Imports (after `:2`):
  ```ts
  import { formatItalianNumber, parseQuantityExpression, type QuantityExpression } from '@/lib/utils/quantity';

  // Re-exported: ingredient-matching.ts and pantry-batch.ts import it from here.
  export { formatItalianNumber };
  ```
- `buildContributions` (`:84-147`): **no code change**. Comment `:73-76` rewritten: «…scaled by
  people / recipe servings through scaleQuantity(); every quantity is read by quantity.ts, nothing is
  re-parsed here…». The LEGACY INVARIANT comment `:78-82` keeps its text and gains one sentence:
  «Byte for byte holds per contribution: a row with two or more contributions is a sum, recomputed
  by mergeQuantities(), and that sum is corrected on old plans too.»
- `aggregateIngredients` comment «QUANTITY STRATEGY» `:158-164` rewritten to the three steps of
  `mergeQuantities` below. Code unchanged.
- `:360-488` replaced by the block below. `NON_SCALABLE_RE` leaves this file (no importer, grep);
  `formatItalianNumber`'s body leaves (re-exported). `QuantityDimension`, `ParsedQuantity`,
  `UNIT_ALIASES`, `parseQuantity`, `formatQuantity` keep names, exports and types.

```ts
export type QuantityDimension = 'mass' | 'volume' | 'count';

export interface ParsedQuantity {
  /** Value expressed in the dimension's base unit (g for mass, ml for volume). */
  baseValue: number;
  dimension: QuantityDimension;
  /** Normalised (lowercased) unit token; used to match non-convertible units. */
  unit: string;
}

// UNIT_ALIASES: unchanged (today :372-402).

/** Value + unit text → base value, dimension and lowercased unit token. */
function toParsed(value: number, unitText: string): ParsedQuantity {
  const unit = unitText.toLowerCase();
  const alias = UNIT_ALIASES[unit];
  return alias
    ? { baseValue: value * alias.factor, dimension: alias.dimension, unit }
    : { baseValue: value, dimension: 'count', unit };
}

/** Sum key: one per mass/volume dimension, one per count unit token. */
function bucketKey(parsed: ParsedQuantity): string {
  return parsed.dimension === 'count' ? `count|${parsed.unit}` : parsed.dimension;
}

interface QuantityBucket {
  first: ParsedQuantity;
  min: number;
  max: number;
  isRange: boolean;
  approximate: boolean;
  members: string[];
}

function formatBucket(bucket: QuantityBucket): string {
  // One member: shown exactly as written — a row only changes where a real sum happened.
  if (bucket.members.length === 1) return bucket.members[0].trim();
  const { dimension, unit } = bucket.first;
  const prefix = bucket.approximate ? 'circa ' : '';
  if (!bucket.isRange) {
    if (dimension === 'count') {
      const formatted = formatItalianNumber(bucket.min);
      return prefix + (unit ? `${formatted} ${unit}` : formatted);
    }
    return prefix + formatQuantity(bucket.min, dimension);
  }
  if (dimension === 'count') {
    const numbers = `${formatItalianNumber(bucket.min)}-${formatItalianNumber(bucket.max)}`;
    return prefix + (unit ? `${numbers} ${unit}` : numbers);
  }
  const major = bucket.max >= 1000;
  const divisor = major ? 1000 : 1;
  const unitLabel = dimension === 'mass' ? (major ? 'kg' : 'g') : major ? 'l' : 'ml';
  return `${prefix}${formatItalianNumber(bucket.min / divisor)}-${formatItalianNumber(bucket.max / divisor)} ${unitLabel}`;
}

/**
 * Merges the quantities of one shopping-list row (two or more contributions).
 *
 * 1. Amounts sum per mass/volume dimension (in g/ml, reformatted g↔kg, ml↔l)
 *    or per identical count unit token ("cucchiai").
 * 2. Ranges ("2-3 cucchiai") sum end by end with the amounts of the same
 *    bucket: "2-3" + "2-3" → "4-6", "2-3" + "1" → "3-4".
 * 3. What is left joins with " + ", in order of first appearance. Only strings
 *    WITHOUT digits are deduplicated ("q.b." twice is one "q.b."): two "1 pizzico"
 *    stay two, and so do two "1 lattina (400 g)" (two quantities in one string
 *    are unrecognized, never summed).
 *
 * The " + " separator is a contract: parsePurchasedQuantity (pantry-batch.ts)
 * and comparePantryStock (ingredient-matching.ts) split or detect on it.
 */
function mergeQuantities(quantities: string[]): string {
  const buckets = new Map<string, QuantityBucket>();
  const order: Array<{ bucket: string } | { text: string }> = [];
  const seenTexts = new Set<string>();

  for (const quantity of quantities) {
    if (!quantity.trim()) continue;
    const expression = parseQuantityExpression(quantity);
    let parsedMin: ParsedQuantity | null = null;
    let parsedMax: ParsedQuantity | null = null;
    if (expression.kind === 'amount') {
      parsedMin = parsedMax = toParsed(expression.value, expression.unitText);
    } else if (expression.kind === 'range') {
      parsedMin = toParsed(expression.min, expression.unitText);
      parsedMax = toParsed(expression.max, expression.unitText);
    }

    if (parsedMin && parsedMax) {
      const key = bucketKey(parsedMin);
      const existing = buckets.get(key);
      if (existing) {
        existing.min += parsedMin.baseValue;
        existing.max += parsedMax.baseValue;
        existing.isRange = existing.isRange || expression.kind === 'range';
        existing.approximate = existing.approximate || hasPrefix(expression);
        existing.members.push(quantity);
      } else {
        buckets.set(key, {
          first: parsedMin,
          min: parsedMin.baseValue,
          max: parsedMax.baseValue,
          isRange: expression.kind === 'range',
          approximate: hasPrefix(expression),
          members: [quantity],
        });
        order.push({ bucket: key });
      }
      continue;
    }

    const text = quantity.trim();
    if (/\d/.test(text)) {
      order.push({ text });
      continue;
    }
    const dedupKey = text.toLowerCase().replace(/\s+/g, ' ');
    if (seenTexts.has(dedupKey)) continue;
    seenTexts.add(dedupKey);
    order.push({ text });
  }

  return order
    .map(entry => ('bucket' in entry ? formatBucket(buckets.get(entry.bucket)!) : entry.text))
    .join(' + ');
}

function hasPrefix(expression: QuantityExpression): boolean {
  return (expression.kind === 'amount' || expression.kind === 'range') && expression.prefix !== '';
}

/**
 * Parses "200 g", "1,5 kg", "1.000 g", "1 1/2 cucchiaio", "circa 200 g" into a
 * ParsedQuantity, through parseQuantityExpression() (quantity.ts).
 *
 * Only a single amount produces a value. A range, an unscalable ("q.b.",
 * "1 pizzico") or an unrecognized string returns null — for the pantry that
 * is 'unparsable', the safe failure (never a false "Hai già in casa").
 * Recognised mass/volume units convert to a base unit; any other unit text is
 * a "count" that only sums or compares with an identical token.
 */
export function parseQuantity(quantity: string): ParsedQuantity | null {
  const expression = parseQuantityExpression(quantity);
  if (expression.kind !== 'amount') return null;
  return toParsed(expression.value, expression.unitText);
}

// formatQuantity: unchanged (today :473-481).
```

### 4.5 Component — `src/components/recipe/ingredient-list-collapsible.tsx`

- Props (`:26-41`): add
  ```ts
  /**
   * Ids whose quantity could not be adapted to the servings being cooked
   * (scaleIngredientList). Each gets «(non adattata)» after its quantity.
   */
  unadaptedIngredientIds?: string[];
  ```
  and destructure it with default `[]` (`:48-55`).
- In BOTH row renders — null section `:200-203` and named section `:277-280` — after the quantity span:
  ```tsx
  {unadaptedIngredientIds.includes(ingredient.id) && (
    <span className="ml-1 text-sm font-medium text-muted-foreground">(non adattata)</span>
  )}
  ```
- `recipe-detail.tsx:242` does not pass it: nothing changes there.

### 4.6 Page — `src/app/(dashboard)/ricette/[id]/cooking/page.tsx`

- `:25` import becomes `import { scaleIngredientList, type ScaledIngredientList } from '@/lib/utils/ingredient-scaler';`.
- `:68` `const [scaledIngredients, setScaledIngredients] = useState<Ingredient[]>([]);` →
  `const [scaledView, setScaledView] = useState<ScaledIngredientList | null>(null);`
  (hook stays before every early return, same position).
- `:181-195` effect body →
  ```ts
  // Scale ingredients when servings change. Every quantity is read by
  // quantity.ts; what it cannot read stays as written and is marked.
  useEffect(() => {
    if (recipe && servings > 0) {
      setScaledView(scaleIngredientList(recipe.ingredients, recipe.servings || 4, servings));
    }
  }, [recipe, servings]);
  ```
- `:555-560` sentence:
  ```tsx
  {servings !== originalServings && (
    <p className="…unchanged…">
      <Scale className="h-4 w-4 text-primary/70" />
      {scaledView && scaledView.unadaptedIds.length > 0
        ? 'Le quantità degli ingredienti sono state adattate, tranne quelle segnate'
        : 'Le quantità degli ingredienti sono state adattate automaticamente'}
    </p>
  )}
  ```
- `:566-567`:
  `ingredients={scaledView?.ingredients ?? recipe.ingredients}` and
  `unadaptedIngredientIds={scaledView?.unadaptedIds}`.
- `:17` becomes `import { Recipe, CookingSession } from '@/types';` — `Ingredient` was used only at
  `:68`, replaced (the other hit, `:51`, is a comment).

### 4.7 Other surfaces and indirect readers

No route, no Firestore write path, no hook changes. Readers of the same strings, re-measured by
their existing tests (all must stay green, AC13):

| Reader | What changes for it |
|---|---|
| `step-description.ts:49` `renderStepDescription` (after spec 11) | Calls `scaleQuantity`: token quantities now scale «1.000 g», «1 1/2», «circa», « o », «una cipolla» («2 cipolla»); an unreadable one («un po'», «1 kg e 200 g») stays as written (no mark in steps). |
| `pantry-deduction.ts:68-70` `computePantryDeductions` | Scaled text + `comparePantryStock`: «1.000 g» deducts 1 kg, not 0; a compound quantity is `unparsable`, nothing proposed for it. |
| `ingredient-matching.ts:206-235` `comparePantryStock` → `classifyPantryAvailability`, `amountToBuyBase` | `parseQuantity`: thousands/fractions compared right; ranges, «1 pizzico», compound quantities («1 kg e 200 g») → `unparsable` (were count with a junk unit → `unit-mismatch`: same UI, a badge). «circa 200 g» now comparable (was `unparsable`); «una cipolla» is a count `cipolla`, like «1 cipolla» today. |
| `pantry-batch.ts:88-110` `parsePurchasedQuantity` | Segments are already summed; « + » split unchanged. A merged range row («4-6 cucchiai») → 1 pz with note, as today for any range. |
| `ingredient-aggregator.ts:222-225` → `useShoppingList` → `ShoppingItemRow`, `DepartmentSection` | `displayQuantity` corrected on rows with 2+ contributions; ids unchanged. |
| `ingredient-aggregator.ts:111`, `:132` `buildContributions` (family plan, `servingsPlanned` set) | Calls `scaleQuantity`: number words now scale («una cipolla» for 8 from 4 → «2 cipolla»); a compound quantity is copied as written at any people count, unmarked (A16-11). |
| `src/lib/utils/shopping-state.ts` `isSameAdHocQuantity` (spec 07) | Uses `parseQuantity`, which keeps its name and now reads through `parseQuantityExpression`: «1.000 g» equals «1 kg», «una cipolla» equals «1 cipolla»; a range or a compound quantity falls to text comparison. File not edited; its tests 6.1-8 re-run green. |
| `pantry-batch.ts:80-87` comment of `parsePurchasedQuantity` | «mirror of mergeQuantities» becomes partial: the merge now also sums counts and ranges, this reader keeps mass/volume segments only. Comment rewritten (section 9); code unchanged. |
| AI adapter quantity normalizer (spec 01, `ai-recipe-adapter.ts`) | Untouched: write-time formatting, never arithmetic. Its «1.500 g» kept as written is read here as 1500 g, consistent. |
| `src/types/index.ts:307`, `:321` comments | Still true (scaleQuantity). |

### 4.8 Run in the planning session

The modules of 4.2, 4.3 and the block of 4.4 (composed with the de6e64a head of
`ingredient-aggregator.ts`) were run in the planning session of 2026-12-10; the runner is not in the
repo, the modules are above in full.
- The runner transpiles with the repo's TypeScript (target ES2017) the new modules AND the
  de6e64a originals; **176/176 assertions green**: 88 parser rows (every AC1-AC3 format and the
  negatives, plus «0.500 g» → 0,5, «100 g + q.b.», «2 cucchiai, a piacere», «un cucchiaio di
  zucchero e un pizzico di sale», «mezzo cucchiaio e q.b.» and «una cipolla e q.b.» → unrecognized,
  «sale: 1 pizzico», «1pizzico», «3 prese», «un pizzico di sale», «mezzo pizzico di sale» →
  unscalable; «1 kg e 200 g», «1 lattina (400 g)», «2 uova e 1 tuorlo», «1 limone e mezzo», «una
  cipolla e mezza», «2 x 125 g», «1 limone e ½», «2-3 cucchiai e 1 tuorlo», «1 kg e un pizzico di
  sale» → unrecognized; «un cucchiaio», «Una cipolla», «uno spicchio», «un'arancia», «un’arancia»,
  «mezza tazza», «mezzo limone», «mezzo bicchiere», «circa un bicchiere», «un uovo» → amount;
  «un po' di brodo», «un po’ di brodo», «un poco di brodo», «un pochino di latte», «una o due
  cipolle», «mezzo», «uno», «abbondanti 200 g» → unrecognized), 43 scaling rows (today's doc
  examples included; «un cucchiaio di zucchero e un pizzico di sale» 4→8 as written, `scaled:false`), `scaleIngredientList` (compound marked, number word scaled), 10
  `parseQuantity` rows (the 8 of `ingredient-aggregator.test.ts:173-190`, plus «una cipolla» and
  «1 kg e 200 g»), 27 merges (the 6 merge tests of `ingredient-aggregator.test.ts:33-90` included,
  same outputs), 7 single-contribution rows byte-identical («una cipolla» and «1 kg e 200 g»
  included).
- Before → after on merges (old code run side by side): «1 spicchio»×2+«q.b.» «1 spicchio + q.b.» →
  «2 spicchio + q.b.»; «200 g»×2+«1 cucchiaio» «200 g + 1 cucchiaio» → «400 g + 1 cucchiaio»;
  «2-3»×2 «4 -3» → «4-6»; «1.000 g»+«200 g» «201 g» → «1,2 kg»; «1 1/2 cucchiaio»×2 «2 1/2
  cucchiaio» → «3 cucchiaio»; «1/2 tazza»×2 «2 /2 tazza» → «1 tazza»; «circa 200 g»+«100 g»
  «circa 200 g + 100 g» → «circa 300 g»; «q.b.»+«Q.B.» «q.b. + Q.B.» → «q.b.»; «1 pizzico»×2
  «2 pizzico» → «1 pizzico + 1 pizzico»; «una cipolla»+«1 cipolla» «una cipolla + 1 cipolla» →
  «2 cipolla»; «mezzo limone»+«1 limone» «mezzo limone + 1 limone» → «1,5 limone»; «1 lattina
  (400 g)»×2 «2 lattina (400 g)» → «1 lattina (400 g) + 1 lattina (400 g)»; «1 kg e 200 g»+«300 g»
  «1 kg e 200 g + 300 g» unchanged.
- `tsc` on the new modules (strict, ES2017, `@/types` mapped to the repo): exit 0.
- `npx jest src/lib/utils/ingredient-aggregator.test.ts` on de6e64a: 35/35 green (baseline).

---

## 5. Constraints and traps

- **Legacy invariant (CLAUDE.md «Family plan», AGENTS.md:121)** — here this means: the
  `basePersons === null` branch (`ingredient-aggregator.ts:109-110`) keeps copying `ing.quantity`;
  never "fix" an old list by routing it through the scaler. D59 corrects the SUM only.
- **Equal servings early return (`ingredient-scaler.ts:35`)** — here this means: kept in
  `scaleQuantityDetailed`, but no test may rely on it to protect legacy rows.
- **Safe failure (pantry-matching.md «Philosophy»)** — here this means: a range, a pinch, an
  unreadable string → `null` → `unparsable`; never a value guessed from half a string.
- **« + » is a contract** (`pantry-batch.ts:89`, `ingredient-matching.ts:213`) — here this means:
  the fallback separator is byte-identical; no other joiner.
- **Contract exports (pantry-matching.md:25-30, `ingredient-matching.ts:30-45`)** — here this means:
  `parseQuantity`, `UNIT_ALIASES`, `formatItalianNumber`, `formatQuantity`, `ParsedQuantity`,
  `QuantityDimension` keep names and stay exported from the aggregator. Dependency direction:
  matching → aggregator → scaler → quantity; `quantity.ts` imports nothing.
- **No lookbehind (`tsconfig.json:3`, ES2017)** — here this means: boundaries via `DANGLING_RE` and
  `SECOND_QUANTITY_RE` on the remainder; `NUMBER_WORD_RE` uses lookaheads only (`(?!…)`, `(?=…)`,
  ES3-era syntax); a guard test fails on `(?<`.
- **Pinch before number word (D60)** — here this means: `NON_SCALABLE_RE` is tested before
  `NUMBER_WORD_RE`; reordering would read «una presa» as 1 `presa` and double it.
- **«un po'» is not an amount** — here this means: `NUMBER_WORD_RE`'s negative lookahead keeps
  «po'», «po’», «poco», «pochino» out; widening the word list must keep that exclusion (test 10).
- **Compound quantities and the list** — here this means: an `unrecognized` string has no mark on
  the shopping list; a family-plan row of «1 lattina (400 g)» stays as written at any people count
  (A16-11). Do not "fix" it by scaling the first number again: that is the half-right reading the
  2026-12-10 choice removes.
- **Thousands ambiguity** — here this means: «1.500 kg» stays 1,5 kg and bare «1.000» stays 1;
  only the six units of `THOUSANDS_UNITS` read the point as thousands.
- **Quantity format (AGENTS.md:33)** — here this means: output is always decimal with a comma,
  never a fraction, never a thousands point («2000 g», not «2.000 g»).
- **Touch/Design (DESIGN.md:144, :118)** — here this means: the mark is muted ink, weight not
  italics; it is text, not a hover-only hint.
- **No `undefined` to Firestore** — here this means: nothing is persisted; the new prop is optional
  in React only.
- **Fixtures invented (WORKFLOW § 1 rule 6)** — here this means: *fenicottero*, *ornitorinco*,
  round figures.
- **Series labels never in code** — here this means: test names describe behaviour («should never
  multiply a pinch»), not «D60».

---

## 6. Tests

Each test names the mutation that turns it red.

### 6.1 Jest — `src/lib/utils/quantity.test.ts` (new)
1. «reads integers and decimals with comma, point or spaced comma» — `200 g`, `200g`, `1,5 kg`,
   `1, 5 kg`, `1.5 kg`, `3`. Red if: `DECIMAL_RE` loses `\s*` around `[.,]`.
2. «reads the thousands point only before grams and millilitres» — `1.000 g`→1000,
   `1.000 grammi di farina`, `1.500 ml`, `12.500 mg`; `1.500 kg`→1,5; `1.000`→1; `0.500 g`→0,5.
   Red if: the `THOUSANDS_UNITS` check is removed (1.500 kg → 1500), `GROUPED_RE` is skipped
   (1.000 g → 1), or `GROUPED_RE` accepts a leading zero (`\d{1,3}`: 0.500 g → 500).
3. «reads simple, spaced, mixed and Unicode fractions» — `1/2`, `1 / 2`, `1 1/2`, `1 e 1/2`, `½`,
   `1 ½`, `1½`. Red if: `MIXED_ASCII_RE` or `MIXED_UNICODE_RE` is removed.
4. «reads ranges joined by hyphen, en dash, em dash or o» — `2-3`, `2 - 3`, `2–3`, `2—3`,
   `2 o 3 cucchiai` (sep `'o'`), `100-150g`, `1.000-1.500 g`. Red if: `RANGE_SEP_RE` accepts only `-`.
5. «keeps only the whitelisted approximation prefixes» — `circa`, `Circa`, `ca.`, `ca` → amount
   with prefix; `abbondanti 200 g` → unrecognized; `200 g circa` → amount, unitText `g circa`. Red
   if: `PREFIX_RE` is removed.
6. «treats q.b., a pinch and a presa as unscalable, with or without a number» — `q.b.`, `Q.B.`,
   `quanto basta`, `un pizzico`, `1 pizzico`, `1pizzico`, `sale: 1 pizzico`, `2 pizzichi di sale`,
   `mezzo pizzico di sale`, `una presa`, `1 presa di sale`, `3 prese`, `a piacere`, `''`, `'   '`. Red if: `NON_SCALABLE_RE`
   goes back to `un\s+pizzico|una\s+presa`, `FIXED_PHRASE_RE` loses its `\d+\s*` count (→ `1 pizzico`
   unrecognized) or its `mezzo|mezza` count (→ `mezzo pizzico di sale` unrecognized).
7. «returns unrecognized when the leading number cannot be read whole» — `2 3 uova`, `1/2/3`,
   `1/0 tazza`, `1.000,5 g`, `un po' di brodo`, `100 g + q.b.`, `2 cucchiai, a piacere`; and
   «returns unrecognized for two quantities in one string» — `1 kg e 200 g`, `2 uova e 1 tuorlo`,
   `1 limone e mezzo`, `una cipolla e mezza`, `1 limone e ½`, `1 lattina (400 g)`, `2 x 125 g`,
   `2-3 cucchiai e 1 tuorlo`, `1 kg e un pizzico di sale`, `un cucchiaio di zucchero e un pizzico di
   sale`, `mezzo cucchiaio e q.b.`, `una cipolla e q.b.`. Red if: the `DANGLING_RE` check is removed
   (`2 3 uova` → amount 2), the `FIXED_PHRASE_RE` check is removed (`100 g + q.b.` → unscalable), the
   fixed-phrase check tests `\d` instead of `SECOND_QUANTITY_RE` (`un cucchiaio di zucchero e un
   pizzico di sale` → unscalable), the
   `SECOND_QUANTITY_RE` check is removed from the amount path (`1 kg e 200 g` → amount 1) or from the
   range path (`2-3 cucchiai e 1 tuorlo` → range), or its word alternative is dropped
   (`1 limone e mezzo` → amount 1).
8. «formats numbers the Italian way without a thousands point» — `formatItalianNumber(1500)`→`1500`,
   `1.5`→`1,5`, `1/3`→`0,33`. Red if: `.replace('.', ',')` is dropped.
9. «is the only place that reads quantity numbers» — `fs.readFileSync` of `quantity.ts`,
   `ingredient-scaler.ts`, `ingredient-aggregator.ts`: no `(?<` in the first; no `parseFloat(` and
   no `NON_SCALABLE_RE =` in the other two. Red if: a lookbehind is added, or the old
   `parseFloat` reader returns to either module.
10. «reads un, una, uno, un' and mezzo, mezza in front of a word» — `un cucchiaio` → 1 `cucchiaio`,
   `Una cipolla` → 1 `cipolla`, `uno spicchio`, `un uovo`, `un'arancia` and `un’arancia` → 1
   `arancia`, `mezza tazza` → 0,5 `tazza`, `mezzo limone` → 0,5 `limone`, `circa un bicchiere` → 1
   with prefix `circa`; `un po' di brodo`, `un po’ di brodo`, `un poco di brodo`, `un pochino di
   latte`, `una o due cipolle`, `mezzo`, `uno` → unrecognized. Red if: `NUMBER_WORD_RE` is removed
   (`un cucchiaio` → unrecognized), its negative lookahead is dropped (`un po' di brodo` → amount 1),
   or `parseNumberWord` runs before the `NON_SCALABLE_RE` check (`una presa` → amount 1, caught by
   test 6).

### 6.2 Jest — `src/lib/utils/ingredient-scaler.test.ts` (new)
1. «keeps the documented examples» — the seven of today's comment `:16-22`. Red if: the range
   output joins with `' - '`, or the amount output drops the space before the unit.
2. «scales thousands, mixed numbers, o-ranges, dashes, spaced fractions and number words» — AC4
   rows, plus `un'arancia` 4→2 → `0,5 arancia` and `circa un bicchiere` → `circa 2 bicchiere`. Red if:
   `scaleQuantityDetailed` calls a reader other than `parseQuantityExpression` (e.g. the old
   `scaleNumericQuantity`).
3. «keeps the approximation prefix» — `circa 200 g`→`circa 400 g`, `ca. 100 g`→`ca. 200 g`,
   `200 g circa`→`400 g circa`. Red if: `joinParts` drops `prefix`.
4. «should never multiply a pinch» — `1 pizzico di sale`, `un pizzico`, `una presa`, `mezzo
   pizzico` at 4→8. Red if: `NON_SCALABLE_RE` loses `pizzic` or `pres[ae]`.
5. «marks an unreadable quantity as not adapted only when the servings change» — `un po' di brodo`
   4→8 `scaled:false`; 4→4 `scaled:true`; `q.b.` 4→8 `scaled:true`; `100 g + q.b.` 4→8 → text
   `100 g + q.b.`, `scaled:false`; `un cucchiaio di zucchero e un pizzico di sale` 4→8 → text as
   written, `scaled:false`; `1 kg e 200 g`, `1 lattina (400 g)`, `2 x 125 g`, `1 limone e
   mezzo` 4→8 → text as written, `scaled:false`. Red if: `unrecognized` returns `scaled:true`, the
   early return returns `false`, `parseQuantityExpression` drops the `FIXED_PHRASE_RE` check
   (`100 g + q.b.` → `scaled:true`), or drops `SECOND_QUANTITY_RE` (`1 kg e 200 g` → `2 kg e 200 g`).
6. «scaleQuantity returns the detailed text» — `1.000 g` 4→8 → `2000 g` through `scaleQuantity`.
   Red if: `scaleQuantity` keeps its own body.
7. «lists the ids of the unadapted, non-blank quantities» — `scaleIngredientList` 4→8 with ids
   `a`-`f`: `1.000 g`, `un po'`, `q.b.`, `''`, `1 limone e mezzo`, `una cipolla` → `unadaptedIds:
   ['b', 'e']`, blank kept `''`, `una cipolla` → `2 cipolla`. Red if: the condition becomes
   `result.scaled` instead of `!result.scaled`, `q.b.` returns `scaled: false`, or the compound
   quantity is scaled (`e` missing).

### 6.3 Jest — `src/lib/utils/ingredient-aggregator.test.ts` (edited)
Existing 35 unchanged. Added:
1. `awkwardIngredients` (`:270-276`) gains `['Farina di semola', '1.000 g']` and
   `['Zucchero', '1 ½ cucchiaio']`: both legacy tests still byte-identical. Red if: the legacy branch
   calls `scaleQuantity(ing.quantity, base.servings, DEFAULT_RECIPE_SERVINGS)` (servings 6 in the
   second test → «666,67 g»).
2. «sums identical contributions next to a q.b. instead of collapsing them» — `1 spicchio`×2 +
   `q.b.` → `2 spicchio + q.b.`; `200 g`×2 + `1 cucchiaio` → `400 g + 1 cucchiaio`. Red if:
   `mergeQuantities` goes back to the all-or-nothing rule (any member that does not parse, or a
   second dimension, sends the whole row to the deduplicated fallback: `1 spicchio + q.b.`,
   `200 g + 1 cucchiaio`).
3. «sums ranges end by end» — `2-3 cucchiai`×2 → `4-6 cucchiai`; + `1 cucchiai` → `3-4 cucchiai`;
   `600-800 g` + `400 g` → `1-1,2 kg`. Red if: ranges fall into the leftovers.
4. «reads thousands, fractions and mixed numbers in a sum» — `1.000 g`+`200 g` → `1,2 kg`;
   `1/2 tazza`×2 → `1 tazza`; `1 1/2 cucchiaio`×2 → `3 cucchiaio`. Red if: `parseQuantity` returns
   to the `^(\d+(?:\.\d+)?)` reader.
5. «deduplicates only digit-free leftovers» — `q.b.`+`Q.B.` → `q.b.`; `1 pizzico`×2 →
   `1 pizzico + 1 pizzico`. Red if: dedup removed (first) or extended to digits (second).
6. «shows a lone member as written next to a leftover» — `1/2 tazza`+`q.b.` → `1/2 tazza + q.b.`.
   Red if: `formatBucket` drops the one-member branch (→ `0,5 tazza + q.b.`).
7. «keeps an approximate total approximate» — `circa 200 g`+`100 g` → `circa 300 g`. Red if:
   `approximate` is ignored.
8. parseQuantity «reads the thousands point, fractions and number words» — `1.000 g` → 1000 g
   mass; `1/2 tazza` → 0,5 count `tazza`; `una cipolla` → 1 count `cipolla`. Red if: old reader.
9. parseQuantity «returns null for ranges, pinches and unreadable strings» — `2-3 cucchiai`,
   `1 pizzico`, `2 3 uova`, `200 g + q.b.`, `1 kg e 200 g`. Red if: `parseQuantity` returns
   `range.min`, or `SECOND_QUANTITY_RE` is removed (`1 kg e 200 g` → 1 count `kg e 200 g`).
10. «sums number words with digits and keeps two-quantity strings apart» — `una cipolla`+`1 cipolla`
   → `2 cipolla`; `mezzo limone`+`1 limone` → `1,5 limone`; `1 lattina (400 g)`×2 →
   `1 lattina (400 g) + 1 lattina (400 g)`; `1 kg e 200 g`+`300 g` → `1 kg e 200 g + 300 g`. Red if:
   `NUMBER_WORD_RE` is removed (→ `una cipolla + 1 cipolla`), `SECOND_QUANTITY_RE` is removed
   (→ `2 lattina (400 g)`), or the merge deduplicates digit-bearing leftovers (→ `1 lattina (400 g)`).

### 6.4 Jest — other existing files (edited)
- `ingredient-matching.test.ts` +3: «compares a thousands-separated need at its real weight» —
  `comparePantryStock('1.000 g', {qty: 500, unit: 'g'})` → comparable, `sufficient: false`
  (today `true`). Red if: `GROUPED_RE` is skipped. «never compares a range» — `'2-3 cucchiai'` vs
  `{qty: 6, unit: 'cucchiai'}` → `reason: 'unparsable'`. Red if: `parseQuantity` reads `range.min`.
  «never compares a quantity holding two amounts» — `'1 kg e 200 g'` vs `{qty: 2, unit: 'kg'}` →
  `reason: 'unparsable'` (today `dimension-mismatch`). Red if: `SECOND_QUANTITY_RE` is removed.
- `pantry-deduction.test.ts` +1: «deducts a thousands-separated quantity at its real weight» —
  `computePantryDeductions([{name:'semola', quantity:'1.000 g'}], 4, 4, [semola 2 kg])` →
  `deductQty: 1`. Red if: `GROUPED_RE` is skipped (→ 0).

### 6.5 Component — `src/components/recipe/ingredient-list-collapsible.test.tsx` (new)
1. «marks only the listed ingredients as not adapted, in and out of sections» — one ingredient with
   `section: null` and one with `section: 'Per il ripieno'`, both ids listed, a third not listed →
   exactly two «(non adattata)». Red if: the mark is rendered in one of the two row branches only.
2. «shows no mark without the prop» — recipe-detail usage → zero. Red if: the default is not `[]`
   (crash on `.includes`) or the mark is unconditional.

### 6.6 E2E — `e2e/quantities.spec.ts` (new file, one throwaway user `pesatrice`)
No change to `e2e/support/backend.ts`. The plan is seeded with the helpers the meal-plan
uniqueness spec adds there: `seedWeekPlan(user, { weekStartDate: mondayOfThisWeek(), slots })`
(`slots: Array<Record<string, unknown>>`, free-form records) — `mondayOfThisWeek` exists today
(`backend.ts:139`). Each slot record: `{ dayIndex: 0, mealType: 'pranzo' | 'cena', existingRecipeId,
newRecipe: null, recipeTitle, servingsPlanned: null, variants: null }`. The plan-level
`defaultServingsPlanned` is whatever that helper writes: `buildContributions` reads only
`slot.servingsPlanned` (`ingredient-aggregator.ts:100-101`), so it does not reach the list.

1. «should deduct a thousands-separated quantity from the pantry at its real weight» — recipe
   *Focaccia fenicottero*, servings 4, `semola` `1.000 g`; pantry `semola` 2 kg (`cereali`).
   Cooking at 4: check every box, «Termina cottura», «Aggiorna e termina». Assert
   `expect.poll(() => pantry_items/{id}.qty).toBe(1)`. Red if: `GROUPED_RE` is skipped (1 g → 0 kg
   proposed, qty stays 2).
2. «should sum an old week's row and store the total in the pantry» — two recipes *Torta
   ornitorinco* (`farina` `1.000 g`) and *Pane fenicottero* (`farina` `200 g`); `seedWeekPlan` with
   Monday lunch and dinner, both `servingsPlanned: null`. On
   `/lista-spesa` check the `farina` row, «Aggiungi alla dispensa», «Salva in dispensa». Assert the
   new `pantry_items` doc of the user named `farina` (case-insensitive) has `qty: 1.2`,
   `unit: 'kg'`. Red if: `parseQuantity` returns to the old reader (→ `qty: 201`, `unit: 'g'`).

No E2E for «(non adattata)»: it is page appearance only; closed by 6.2-7, 6.5 and guided F1.

---

## 7. Guided verification

Fixtures: one throwaway script in `e2e/scratch/` (gitignored) seeding the emulators through the
Admin SDK with two users, so that every page opens already in the state to look at (the shopping
list has no week in its URL, `lista-spesa/page.tsx:30` starts on the current week):
- `collaudo-quantita`: recipes *Zuppa fenicottero* (servings 4: `brodo` «un po'», `sale`
  «1 pizzico», `farro` «1 1/2 tazza», `olio` «2 o 3 cucchiai», `pecorino` «circa 100 g», `burro`
  «100 g + q.b.», `cipolla` «una cipolla», `limone` «1 limone e mezzo», `pelati` «1 lattina
  (400 g)»), *Torta ornitorinco* and *Pane fenicottero* (as E2E 2, plus `aglio` «1 spicchio» in both
  and «q.b.» in a third recipe *Salsa ornitorinco*; *Torta* also has `scorza` «mezzo limone» and
  `ricotta` «1 confezione (250 g)»); a legacy plan for THIS week (all
  `servingsPlanned: null`); a `cooking_sessions` document for *Zuppa* with `servings: 8`,
  `checkedIngredients: []`, `checkedSteps: []`, so the cooking page resumes at 8 people
  (`cooking/page.tsx:161-169`).
- `collaudo-quantita-famiglia`: *Torta ornitorinco* only (same ingredients); a family plan for THIS week (Torta at
  Monday lunch, `servingsPlanned: 8`).

- **A — Invarianza.** Expected: all existing Jest files green, run one by one
  (`ingredient-aggregator`, `ingredient-matching`, `pantry-batch`, `pantry-deduction`,
  `step-description`, `shopping-state`); `npm run test:e2e` green with `plan-shopping.spec.ts`
  («1000 g», «60 g») and `pantry-cooking.spec.ts` («5 pz → 3 pz») unchanged. Run last, when no
  file is left to change (WORKFLOW § 2 obligation 4).
- **B — Cambio di contesto.** Expected, by the scratch Playwright script reading the page text: the same
  recipe *Zuppa fenicottero* in three contexts — the detail page (`/ricette/<zuppa>`): every quantity
  as seeded, no «(non adattata)»; cooking at the recipe's own 4 people (the session document set to
  `servings: 4` by the script): every quantity as seeded, no mark, no sentence under the stepper;
  cooking at 8 (session back to `servings: 8`): the marks and the figures of F1. The same recipe
  *Torta ornitorinco* under the two users: on the legacy plan its single-recipe rows are as written,
  on the family plan they are scaled (C).
- **C — Comportamento nuovo.** Expected, by a scratch Playwright script asserting on Firestore
  and on the computed list (`aggregateIngredients(buildContributions(plan, recipes))` run in node
  over the seeded documents): legacy week rows `farina` «1,2 kg», `aglio` «2 spicchio + q.b.»; the
  single-recipe rows of *Zuppa* and *Torta* byte-identical to the seeded strings; the family user's
  `farina` «2000 g» (scaled 4→8, one contribution), `scorza` «1 limone», `ricotta` «1 confezione
  (250 g)» as written. E2E 1 and 2 green.
- **D — Sotto la UI.** Expected, Admin SDK reads on the emulators: after the script's visits (cooking
  at 8 for *Zuppa*, the list for both users) every seeded `recipes` document has the `updateTime` read
  before the visits and `ingredients[].quantity` strings deep-equal to the seed (reading is lazy,
  nothing is rewritten); the `cooking_sessions` document holds ids and `servings` only, no quantity
  text; after E2E 2's path the new `pantry_items` document stores `qty` as the number `1.2` (not the
  string «1,2») and `unit: 'kg'`.
- **E — Casi negativi.** Expected: pantry `olio` 6 cucchiai seeded → the `olio` row «2 o 3
  cucchiai» is not in «Hai già in casa» (`classifyPantryAvailability` → `badge`, asserted in node
  over the seeded data); «un po'» and «1 lattina (400 g)» never scaled at any servings.
- **F — Giro guidato** (owner's go first; one item per message; windows opened by
  `node scripts/collaudo-finestre.mjs --email=… --password=… --url=… --width=390` with the fixture
  identity of the item, never dictated; closed by the helper after each item):
  1. `collaudo-quantita`, `/ricette/<zuppa>/cooking` (resumes at 8 people). Must: «(non adattata)»
     next to *brodo*, *burro*, *limone* and *pelati* only, their text as seeded; sentence
     «…adattate, tranne quelle segnate»; *sale* «1 pizzico»; *farro* «3 tazza»; *olio* «4 o 6
     cucchiai»; *pecorino* «circa 200 g»; *cipolla* «2 cipolla». Bug: a mark on *sale* or
     *cipolla*, «2 pizzico», «2 limone e mezzo», «2 lattina (400 g)», or the mark in italics.
  2. `collaudo-quantita`, `/lista-spesa` (this week, legacy). Must: *farina* «1,2 kg», *aglio*
     «2 spicchio + q.b.»; every other row as written. Bug: «201 g», «1 spicchio + q.b.».
  3. `collaudo-quantita-famiglia`, `/lista-spesa` (this week, family). Must: *farina* «2000 g»,
     *scorza* «1 limone», *ricotta* «1 confezione (250 g)». Bug: «2 g», «mezzo limone»,
     «2 confezione (250 g)».
  Not covered by the tour: dark theme (the helper has no theme option; the mark uses the same
  `text-muted-foreground` token as the quantity span, `ingredient-list-collapsible.tsx:202`), step
  tokens (unchanged code path, `step-description.test.ts`), the deduction dialog (E2E 1), «Aggiungi
  alla dispensa» (E2E 2).
- **G — Ripristino.** Fixtures and the scratch script removed; `node
  ~/.claude/processi-collaudo.mjs` count at zero; outcome line in CLAUDE.md «Guided tests closed»
  (the block keeps 8 lines: the oldest leaves) and the full record in
  `doc/guide/guided-testing.md`.

---

## 8. Rollout

- Firestore rules/indexes: none. Environment variables: none. Code-only deploy.
- Owner steps: none beyond the tour (F).
- Closing measure: Jest files of section 6 green, `npm run test:e2e` green including
  `e2e/quantities.spec.ts` (2 tests); after deploy, the owner's own list of an old week shows no
  fragment like «/2» or «-3» in a merged row (looked at once, nothing recorded from their data).

---

## 9. Documentation

Net delta per document; the session measures each file before and after and checks the ceilings
on the measured result.

| Document | Change | Net chars |
|---|---|---|
| CLAUDE.md | **Outside the two capped blocks (+338, ≤ 450):** (1) «Family plan», legacy-invariant bullet (`:126`), from the de6e64a text (specs 08, 09 and 12 add or rewrite other bullets of the section, not this one): «quantities byte-for-byte as written» → «quantities byte-for-byte as written per contribution (a row with 2+ contributions is a sum and follows `mergeQuantities`, on old weeks too)» (+104). (2) «Family plan», scaling-factor bullet (`:127`), from the de6e64a text: «(`aggregateIngredients`/`mergeQuantities` untouched)» → «(the merge never knows about people)» (−16). (3) «Pantry matching», new bullet (new bullet: no existing bullet covers quantity reading; spec 10's bullet there is about pantry alerts): «Read a quantity string only through `parseQuantityExpression()` (`lib/utils/quantity.ts`): one quantity per string, number words read; `parseQuantity` = amounts only, ranges/pinches/two-quantity strings → `unparsable`; « + » is the merge separator» (+250). The function-level detail (`NUMBER_WORD_RE`, `SECOND_QUANTITY_RE`, buckets) lives in AGENTS.md and the domain guide. **«Recent Changes»:** this spec's entry (about 470 characters: one quantity parser; list sums fixed on every plan, old weeks included; «(non adattata)» in cooking) REPLACES the block's single entry, which goes to `git log`. **«Guided tests closed»:** one line added («One quantity parser»: phases A-E, tour F outcome) and the block's oldest line removed, so it keeps 8 lines. | +338 outside the blocks |
| AGENTS.md | (1) Quick Reference row «Quantity format» (`:33`), from the de6e64a text (no earlier spec rewrites it), whole row becomes: «\| Quantity format \| Fractions shown (`1 1/2`), or a module reading quantities with its own regex (`1.000 g` read as 1 g) \| Output decimals (`1,5`); read only through `parseQuantityExpression()` (`quantity.ts`): thousands point only before g/ml, one quantity per string, `un`/`mezzo` read, pinches never scaled \|» (+241). (2) Row «Scaling a legacy plan» (`:121`), problem cell, from the de6e64a text (spec 09 cites the row, does not rewrite it): «existing shopping lists would change on their own after a deploy» → «each legacy contribution would change on its own after a deploy (only the scaler is bypassed: a row with 2+ contributions is a sum and follows `mergeQuantities`)» (+97). (3) § 9 «Shopping list scaling» (`:376`), starting from the text spec 12 leaves (12 rewrites its `collectPlanRecipeIds` sentence; this spec does not touch it): one sentence appended at the end of the paragraph, «In cooking, an unreadable quantity (`un po'`, two quantities in one string) is left as written and marked «(non adattata)» (`scaleIngredientList`); on the list it is copied as written, unmarked.» (+195). (4) § 9 aggregation bullet (`:405`), from the de6e64a text: «quantities summed per convertible dimension (mass→g, volume→ml) and reformatted (g↔kg, ml↔l), `" + "` fallback for non-convertible or mixed units» → «quantities read by `parseQuantityExpression()`, summed per dimension (mass→g, volume→ml, reformatted g↔kg, ml↔l) or identical count unit, ranges end by end, `" + "` for the rest; only digit-free leftovers deduplicated» (+72). No new row: three rewrites and one sentence. | +605 |
| doc/guide/pantry-matching.md | Starting from the text specs 06, 07, 10 and 15 leave (06 and 07 change only `:179-188`; 10 adds rows to «Where it lives», extends the tests list and adds the «Pantry page» section, and keeps the `:13` row, the contract and «Stock comparison»; 15 appends one sentence to «Trivial ingredients» (:73-79); the edits here, at :13, :27-28 and :67, do not touch that paragraph). (1) «Where it lives», row `:13` (as 10 leaves it): «Name normalisation, quantity parsing, trivial list» → «Name normalisation, quantity sums and `parseQuantity` (reading through `quantity.ts`), trivial list» (+49); new row (new row: no existing row covers it) «\| Quantity reading: one parser for scaling, sums and the pantry \| `src/lib/utils/quantity.ts` (`parseQuantityExpression`, `formatItalianNumber`) \|» (+147); the tests list as spec 10 leaves it gains «, `quantity.test.ts`, `ingredient-scaler.test.ts`» (+49). (2) «Contract» (`:27-28`, de6e64a text): names unchanged; one sentence added, «`parseQuantityExpression` lives in `quantity.ts`, which imports nothing; `parseQuantity` reads through it.» (+109). (3) «Stock comparison» (`:67`, de6e64a text): «a `" + "` concatenation or an unparsable quantity (`q.b.`) → `unparsable`» → «a `" + "` concatenation or a quantity that is not one single amount (`q.b.`, a pinch, a range «2-3 cucchiai», two quantities «1 kg e 200 g») → `unparsable` («1.000 g» is 1000 g, «una cipolla» 1 count)» (+127). | +481 |
| Draft Release Temp.md | Bug Fixes, two entries: «Fixed shopping list totals that came out wrong when several recipes shared an ingredient — e.g. "1.000 g" + "200 g" showed "201 g", two "1 spicchio" next to a "q.b." counted once, "2-3" + "2-3" showed "4 -3" — also on past weeks.» and «Fixed serving changes reading "1.000 g" as 1 g, "1 1/2" as 1 and "2 o 3" as 2, and leaving "circa 200 g", "½ bicchiere", "una cipolla" or "mezzo limone" unchanged; a pinch of salt no longer doubles.» Improvements, one entry: «Cooking mode now marks "(non adattata)" any quantity it cannot adapt to the servings, including two quantities in one line ("1 kg e 200 g", "1 lattina (400 g)"), which are no longer half-scaled.» Nothing removed. | +630 |
| README.md | `:91` «Italian Decimal Format» bullet gains « — thousands ("1.000 g"), mixed fractions, ranges, "una" and "mezzo" read correctly». | +83 |
| doc/guide/guided-testing.md | The closed test's full record (fixtures, phases A-G, tour F1-F3 outcome), as the guide records every closed test. | +~900 |
| Code comments | `ingredient-aggregator.ts:73-76`, `:78-82` (one sentence, 4.4), `:158-164`; `ingredient-scaler.ts` header (rewritten in 4.3); `cooking/page.tsx:181-184`; `pantry-batch.ts:83-86` «(mirror of mergeQuantities)» → «(mass/volume segments only; counts and ranges stay 1 pz with the note)». | in code |

No change to DESIGN.md, WORKFLOW.md, SETUP.

---

## 10. Out of scope

| Deferred | Heir |
|---|---|
| Singular/plural of a summed or scaled count unit («2 spicchio», «3 cucchiaio», «2 cipolla» from «una cipolla») | next planning session, shopping list area |
| Scaling a string that holds two quantities («1 kg e 200 g», «1 limone e mezzo», «1 lattina (400 g)», «2 x 125 g»): here `unrecognized`, left as written and marked in cooking (A16-11) | next planning session, AI assistant on the recipe area (write-time splitting into one quantity per row, or a pack-size reading of «(400 g)» and «x 125 g») |
| A mark on the shopping list for a quantity it could not adapt (family plan: «un po'», two-quantity strings copied as written at any people count) | next planning session, shopping list area |
| Number words beyond «un/una/uno/un'/mezzo/mezza» («due», «tre», «qualche»); an «un/una» phrase is read as one unit of what follows («un paio di uova» → 1 `paio di uova`, «un filo d'olio» → 1 `filo d'olio`) | next planning session, AI assistant on the recipe area (normalised at write time) |
| Trailing «circa» («200 g circa»): the parser gives amount 200, unitText «g circa»; the scaler keeps it («400 g circa»); `toParsed` makes it a count with unit «g circa», so it sums only with another «g circa» («200 g circa» + «100 g» → «200 g circa + 100 g», as today) and against the pantry gives `unit-mismatch` | next planning session, shopping list area |
| Count ↔ mass conversion, density table | none by design (pantry-matching.md «Philosophy»); flour blends area of the next planning session reads masses through `parseQuantityExpression` |
| Marking unadapted quantities inside step text | next planning session, AI assistant on the recipe / redesign area |
| Measuring how many saved recipes hold «1.000 g», «1 1/2», ranges, number words and compound quantities (real data) | next planning session, shopping list area (input for its design; not needed here, D59 already accepts the change) |
| Allocation of stock across list rows, «already added» memory | spec 23 (pantry-allocation-list) |
| Transactional stock writes, idempotent end of cooking | spec 21 (pantry-stock-transactions) |
| Canonical ingredient key changes | specs 18-19 |
| Step token boundaries and orphan tokens | spec 11 (done before this one) |
| Batch Cooking ×N scaling UI | next planning session, Batch Cooking area (uses `scaleQuantityDetailed`) |
| Dead code left by the scaler rewrite (none expected) | elision package after spec 34 |

---

## 11. Contracts and files

Contracts created (shared across the series: names and signatures identical in every later spec):
- `QuantityExpression` / `parseQuantityExpression(raw: string): QuantityExpression` —
  `src/lib/utils/quantity.ts`. Precision, not a change: `sep` is `'-' | 'o'` (typed `string`);
  blank → `unscalable`; `amount` includes «un/una/uno/un'» (1) and «mezzo/mezza» (0,5) in front of a
  word; a string holding two quantities is `unrecognized`.
- `scaleQuantityDetailed(q: string, from: number, to: number): { text: string; scaled: boolean }`
  (declared as `ScaledQuantity`) and `scaleQuantity(q, from, to): string` (unchanged) —
  `src/lib/utils/ingredient-scaler.ts`. Precision: `scaled` is `false` only for `unrecognized`.
- `parseQuantity(q: string): ParsedQuantity | null` — amounts only — `src/lib/utils/ingredient-aggregator.ts`.
- `mergeQuantities` « + » separator — unchanged — `ingredient-aggregator.ts`.
- New, local to this spec: `scaleIngredientList(ingredients: Ingredient[], originalServings: number,
  newServings: number): ScaledIngredientList` (`ingredient-scaler.ts`);
  `IngredientListCollapsibleProps.unadaptedIngredientIds?: string[]`.
- Moved: `NON_SCALABLE_RE` (aggregator → `quantity.ts`), `formatItalianNumber` (body →
  `quantity.ts`, re-exported from the aggregator; the name `formatQuantityNumber` first considered is not
  adopted, A16-7 — not a shared contract).

Contracts used:
- Spec 08 (plan-week-uniqueness-loading): e2e helper `seedWeekPlan(user: TestUser, plan: { id?: string;
  weekStartDate: string; slots: Array<Record<string, unknown>>; updatedAt?: Timestamp;
  shoppingCheckedIds?: string[] | null }): Promise<string>` (`e2e/support/backend.ts`), unchanged.
- Spec 07 (shopping-persistence-companions): its hand-off («replace `parseQuantity` inside
  `isSameAdHocQuantity`») is closed without editing `shopping-state.ts`: `parseQuantity` keeps its
  name and now reads through `parseQuantityExpression`; its tests 6.1-8 re-run green.

Notes for later specs: `src/components/recipe/ingredient-list-collapsible.test.tsx` exists from this
spec on — spec 25 extends it, it does not create it. No `seedPlan` helper exists in
`e2e/support/backend.ts` after this spec: where spec 31 names one, the helper is `seedWeekPlan`.

Files touched:
- new `src/lib/utils/quantity.ts`, `src/lib/utils/quantity.test.ts`,
  `src/lib/utils/ingredient-scaler.test.ts`, `src/components/recipe/ingredient-list-collapsible.test.tsx`,
  `e2e/quantities.spec.ts`
- `src/lib/utils/ingredient-scaler.ts`, `src/lib/utils/ingredient-aggregator.ts`,
  `src/lib/utils/ingredient-aggregator.test.ts`, `src/lib/utils/ingredient-matching.test.ts`,
  `src/lib/utils/pantry-deduction.test.ts`, `src/components/recipe/ingredient-list-collapsible.tsx`,
  `src/app/(dashboard)/ricette/[id]/cooking/page.tsx`, `src/lib/utils/pantry-batch.ts` (comment only)
- docs: `CLAUDE.md`, `AGENTS.md`, `doc/guide/pantry-matching.md`, `Draft Release Temp.md`, `README.md`,
  `doc/guide/guided-testing.md`

---

## 12. Size and model

Size **M**: one new pure module, two rewritten pure modules, one prop, one page effect; 33 Jest
cases (10 parser, 7 scaler, 10 aggregator, 3 matching, 1 deduction, 2 component), 2 E2E. Model **Opus 5.5 · medium**: the spec creates shared contracts
(`parseQuantityExpression`, `scaleQuantityDetailed`, `parseQuantity` semantics) reused by later
specs and the next planning session, and changes visible figures on old lists. Nothing requires
high: the code is written and run.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **M**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/16-quantity-parser.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/16-quantity-parser.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
  tutto. Se un nome, una firma o un file che la spec cita non esiste più così, fermati e dimmelo
- Leggi doc/evoluzioni/00-INDICE.md (decisioni, contratti condivisi, regole della serie) e
  controlla con un grep che i contratti che questa spec USA esistano con quella firma
- Leggi WORKFLOW.md (regole di sessione e di collaudo; l'ultima sezione dice come si
  applicano in questo repo)
- Leggi AGENTS.md (pattern, convenzioni, gotcha)
- CLAUDE.md (l'indice: che cos'è e dove sta ogni cosa, lo stato corrente) è già nel
  contesto: usalo per trovare la guida giusta
- Leggi doc/guide/pantry-matching.md PRIMA di scrivere codice in quel dominio: questa spec lo tocca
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
  riga della spec 16 nella tabella dell'indice passano a «implemented <data>»
```
