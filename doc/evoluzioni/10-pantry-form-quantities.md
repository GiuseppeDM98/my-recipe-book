# 10 — Pantry: edit form, quantities, expiry thresholds and ordering

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: none · **Size**: L · **Model**: Opus 5.5 · medium

Line numbers: commit de6e64a, 2026-12-10. Defect ids appear only in this
spec, never in code, comments or test names.

Scope: the whole DIS-A package (16 defects), including the critical edit form. Owner decisions D34
("in scadenza" = within 7 days everywhere), D35 (what expires first, then no-expiry alphabetically) and
D63 (a finished entry goes last in its category, alphabetically, even with an expiry date).
Adopted by the planner: quantity 0 allowed in the single form, a row at 0 left out of the batch;
numeric fields kept as strings in state. The design below is the
planner's, the smallest that closes the defects at the root without touching saved data.

Starting point: the code left by specs 01-09. None of them touches the pantry page, `pantry-utils.ts`,
`pantry-batch.ts`, `pantry-deduction.ts` or `ingredient-matching.ts` below line 300. Specs 06/07 keep the
props of `AddCheckedToPantrySheet` (spec 06 § 4); the edits here stay inside `handleSave`, the Save
button and `DraftRowCard`.

## 1. The problem today

| # | id | Severity | Where (de6e64a) |
|---|----|----------|-----------------|
| 1 | G1-pantry-1 | critical | `src/components/pantry/PantryAddSheet.tsx` `PantryAddSheet` 45, 49-68, 92-97, 104 |
| 2 | G6-g6-numeric-inputs-native-validation-2 | medium | `PantryAddSheet.tsx` 121, 141-148 |
| 3 | G6-g6-numeric-inputs-native-validation-3 | low | `AddCheckedToPantrySheet.tsx` 208-216; `PantryAddSheet.tsx` 146, 233; `PantryDeductionDialog.tsx` 216-224; `pantry-batch.ts` 225-236, 254-268 |
| 4 | G1-pantry-16 | low | `PantryAddSheet.tsx` 228-235 |
| 5 | G1-pantry-15 | low | `PantryAddSheet.tsx` 74-101; `PantryItemQuickSheet.tsx` 85-89 |
| 6 | G1-pantry-9 | medium | `ExpiringStrip.tsx` 14-17; `PantryNotificationsSheet.tsx` 24-31; `dispensa/page.tsx` 89-96, 102-105; `PantryHero.tsx` 19-22; `PantryDesktopSidebar.tsx` 13-16 |
| 7 | G1-pantry-10 | low | `PantryHero.tsx` 18-27; `PantryDesktopSidebar.tsx` 13-21; `PantryNotificationsSheet.tsx` 33-38, 142; `dispensa/page.tsx` 147-149, 164-168 |
| 8 | G1-pantry-14 | low | `src/lib/firebase/pantry.ts` `getPantryItems` 75-80; `dispensa/page.tsx` 110-121, 63 |
| 9 | G1-pantry-17 | low | `dispensa/page.tsx` 101 |
| 10 | G1-pantry-8 | medium | `src/components/pantry/StockBar.tsx` 15-20, 25 |
| 11 | G1-pantry-11 | low | `src/lib/utils/ingredient-matching.ts` `convertBaseToPantryUnit` 332-339 |
| 12 | G6-g6-jest-tests-pin-known-bugs-1 | medium | `ingredient-matching.test.ts` 310-314; `pantry-deduction.test.ts` 116-127 |
| 13 | G6-g6-numeric-inputs-native-validation-4 | low | `src/lib/utils/pantry-batch.ts` `buildIncrementRow` 153-155, 168-170 |
| 14 | G1-pantry-12 | low | `PantryItemQuickSheet.tsx` 41-45, 65-74, 152 |
| 15 | G1-pantry-13 | low | `pantry-batch.ts` `toPantryUnits` 175-189, `buildPantryBatchOps` 240-249 |
| 16 | G1-pantry-7 | low | `src/components/pantry/CookableSuggestions.tsx` 35-39, 42-61, 76-98 |

**1 — Edit form never loads the entry (critical).** `form` is state of a component that is never
unmounted (`PantryAddSheet.tsx:45`, mounted unconditionally at `dispensa/page.tsx:257-261`). The only
code that fills it is `handleOpenChange(true)` (49-66), passed to the controlled `Sheet` (104). The page
opens the sheet by prop (`handleEditItem`, `page.tsx:123-126`; also from the quick sheet, `page.tsx:272`
→ `PantryItemQuickSheet.tsx:185`), and a controlled Radix Dialog only calls `onOpenChange` for its own
internal changes, never for a prop change. So the form shows `DEFAULT_FORM` (23-33) or the previous
opening's values, and "Aggiorna" (92-93) writes them on the real id. Case A: page just opened, "Modifica" on "Mozzarella 2 pz, scade 12/12, note: di bufala" → empty name;
the user retypes the name and saves → `qty 1, unit pz, categoryId condimenti, expires null, notes null,
min 0`. Case B: after adding "Latte 1 L", "Modifica" on "Uova" shows the Latte and turns Uova into a
second Latte. "Aggiungi" too restarts from the previous entry (`handleOpenChange(false)` at 97 does not
reset). No test covers the edit (`e2e/pantry-cooking.spec.ts:35-55` covers only the add).

**2 — `step={0.1}` blocks valid quantities.** `type="number" min={0} step={0.1}` (141-148) inside a form
without `noValidate` (121): 0,25 or 1,25 is a `stepMismatch`, the submit is blocked natively. The app itself
writes such values (`pantry-batch.ts:175-189`, `pantry-deduction.ts:170`); once #1 is fixed, such an entry
could not be saved even to change its expiry.

**3 — Fields can't be cleared; zeros are written silently.** `parseFloat(e.target.value) || 0` on
number-bound inputs (`AddCheckedToPantrySheet.tsx:213`, `PantryAddSheet.tsx:146`, `PantryDeductionDialog.tsx:223`;
`parseInt` for `min` at 233): clearing sets 0, React writes "0" back, typing shows "05". A ticked batch row
at 0 still yields an update that only stamps `purchased` (`pantry-batch.ts:227-236`, 271-283) or a qty-0
creation (254-268), and the toast counts it.

**4 — Threshold integers only.** `step={1}` + `parseInt(...) || 0` (230-233): 0,5 kg becomes 0, i.e. "no
threshold" (`pantry-utils.ts:86-87`), or is blocked natively.

**5 — Rejected writes are silent.** `handleSubmit` is `try/finally` without `catch` (79-100); `handleMove`
(`PantryItemQuickSheet.tsx:85-89`) has no `try`. `permission-denied`, or `not-found` on an entry deleted
elsewhere within the 2-minute cache → no message, unhandled rejection. (Offline writes stay pending, they
don't reject: § 10.)

**6 — Finished entries are "expiring".** Every expiry filter reads only `expiryStatus(item.expires)`
(strip 14-17, sheet 24-26, page 89-94 and 102-105, hero 19-22, sidebar 13-16). Entries at 0 exist by design
("Tutto", `PantryItemQuickSheet.tsx:68`/152; clamp at `pantry-deduction.ts:170`; pantry-matching.md:135).
Mozzarella 1 pz expiring tomorrow, cooked to 0 → "Da usare subito: Mozzarella 0 pz", red badge, hero "Hai
un prodotto che scade presto".

**7 — Every surface counts differently.** ≤ 7 days on header, badge, sidebar, sheet; ≤ 3 on hero
(`PantryHero.tsx:21`) and strip (`ExpiringStrip.tsx:16`). Low stock: `'basso'` on hero and sidebar
(`PantryHero.tsx:26`, `PantryDesktopSidebar.tsx:20`), `'basso'`+`'parziale'` in the sheet (35); the badge
(`page.tsx:164-168`) counts expiries only while the sheet total (38) sums both. Footer (142) promises "Ti
avviso 3 giorni prima della scadenza." — no notification exists. Three items at 5 days and one at 2 →
header 4, sidebar 4, hero "un prodotto"; two items under threshold, no expiry → no badge, sheet "2 avvisi".

**8 — Random order.** `getPantryItems` has no `orderBy` (`pantry.ts:77`, document-id order); `itemsByCategory`
(`page.tsx:110-121`) and `CategorySection` (63) keep it: a new item lands anywhere in its section.

**9 — Search.** `item.name.toLowerCase().includes(search.toLowerCase())` (`page.tsx:101`): "caffe" misses
"Caffè", "latte " misses "Latte". `matchesSearch` (`search.ts:53-63`) already normalises elsewhere.

**10 — Invisible stock bar.** `'var(--destructive)'` / `'var(--accent)'` (`StockBar.tsx:17`, 20) as
`style.background` (25); tokens hold bare components (`globals.css:106`, 109, dark 143, 146), the
declaration is invalid, the fill transparent. On mobile (`PantryItemRow.tsx:56-60`) nothing else says
"scorta bassa".

**11-13 — One decimal on kg/L loses everything under 50 g.** `convertBaseToPantryUnit` =
`roundToOneDecimal(baseValue / factor)` (`ingredient-matching.ts:332-339`). Deduction: Burro 0,5 kg, 30 g
→ 0; the row is ticked (`PantryDeductionDialog.tsx:51`) but `deductQty <= 0` is skipped
(`pantry-deduction.ts:159`): stock never drops. Batch: Parmigiano 0,5 kg, list 520 g → buy 20 g → prefill 0
with `isUnitComparable` true (no "imposta tu" note), caption "→ diventa 0,5 kg", saving stamps only
`purchased` ("1 prodotto aggiornato", `pantry-batch.ts:153-155`, 271-283); 250 g prefills 0,3 (+50 g). New
entries are exact (`toPantryUnits`, 0,001). Tests pin it: `ingredient-matching.test.ts:313` (1234 → 1.2),
`pantry-deduction.test.ts:126` (320 g → 0.3). `formatQty` (`pantry-utils.ts:112-117`) shows one decimal
(1,25 kg reads "1,3 kg"). pantry-matching.md:137-138 chose one decimal "the rows are editable" without
considering the zero.

**14 — "Un po'" / "Metà" do nothing on small kg/L.** `roundToOneDecimal(item.qty * ratio)`
(`PantryItemQuickSheet.tsx:152`): 0,1 kg → 0,1 for both chips; 0,2 kg "Un po'" → 0,2. Same qty written,
sheet closes as if consumed.

**15 — Twin entries from the batch.** Creations merge on `name|unit` (`pantry-batch.ts:242`) while
`toPantryUnits` (175-189) gives kg ≥ 1000 g, g below: "Farina 1,5 kg" (plan) + "farina 500 g" (ad-hoc), none
in stock → two creates, against the intent at 214-215.

**16 — "Con quello che hai".** Exact lowercase names are a documented decision (pantry-matching.md:191-192)
and stay. Outside it: trivial ingredients count (`CookableSuggestions.tsx:50`), so a recipe with "Acqua"
never reaches "Hai tutto"; a name repeated in two sections counts twice (52-54); cards are `div`s (76-98),
the recipe does not open; `STATUS_COLORS` (35-39) is never read.

---

## 2. Goal and acceptance criteria

- **AC1** Opening "Modifica prodotto" (from the row's desktop pencil or the quick sheet) shows every saved
  field of that entry. Proof: `PantryAddSheet.test.tsx` → "fills the form from the entry the page opens
  it with"; E2E `should keep every field when an entry is edited`.
- **AC2** "Aggiorna" after changing only the notes leaves `qty`, `unit`, `categoryId`, `position`,
  `purchased`, `expires`, `min` and `aliases` unchanged on Firestore. Proof: same E2E, reads
  `pantry_items/{id}`.
- **AC3** "Aggiungi" opened after an edit or after a previous add starts from the empty form and writes
  nothing carried over. Proof: `PantryAddSheet.test.tsx` → "starts empty after an edit"; E2E `should
  start empty after an edit and save a decimal quantity` (Firestore: `notes null`, `expires null`).
- **AC4** The form accepts 0,25 / 0.25 / 1,25 (no native step), can be cleared, refuses an empty or
  unreadable quantity with a toast, saves quantity 0. Proof: `pantry-form.test.ts`,
  `PantryAddSheet.test.tsx` → "saves a quantity with two decimals", same E2E (`qty 0.25`).
- **AC5** The threshold accepts decimals (0,5) and empty = 0. Proof: `pantry-form.test.ts`; the edit E2E
  asserts `min 0.5` survives.
- **AC6** A rejected write in the form or in "Sposta in" shows a toast and keeps the sheet open with the
  values typed. Proof: `PantryAddSheet.test.tsx` → "keeps the sheet open and says so when the write is
  refused"; `PantryItemQuickSheet.test.tsx` → "says so when moving fails".
- **AC7** One "in scadenza": in stock (`qty > 0`) and expired or expiring within 7 days. Header, Avvisi
  sheet, strip, hero, desktop sidebar and the "Scade presto" filter show the same set; an entry at 0 is
  never counted. Proof: `pantry-utils.test.ts` → `isExpiringSoon`, `summarizePantryAlerts`;
  `dispensa/page.test.tsx` → "every surface counts the same expiring entries".
- **AC8** The Avvisi badge equals the sheet total (expiring + below threshold); the footer says what the
  sheet lists, no promised notification. Proof: `dispensa/page.test.tsx` → "the Avvisi badge is the
  sheet total".
- **AC9** Inside each category: what expires first (earliest first, expired included), then no-expiry
  entries alphabetically (accent-insensitive), then entries at 0 alphabetically, their expiry date
  ignored; the query and the React Query cache keep their order. Proof: `pantry-utils.test.ts` →
  `comparePantryItems`; `dispensa/page.test.tsx` → "orders each category"; existing
  `ingredient-matching.test.ts:106` tie test stays green.
- **AC10** Search ignores accents, case and outer spaces. Proof: `dispensa/page.test.tsx` → "finds Caffè
  from caffe".
- **AC11** The stock bar fill is visible for all three levels in both themes. Proof: `StockBar.test.tsx`;
  tour item F3 (dark).
- **AC12** kg/L conversions keep one gram/millilitre: a 30 g deduction on a 0,5 kg entry proposes 0,03 and
  writes 0,47; a 20 g purchase prefills 0,02 ("→ diventa 520 g"); 250 g prefills 0,25. Proof:
  `ingredient-matching.test.ts`, `pantry-deduction.test.ts`, `pantry-batch.test.ts` (cases in § 6).
- **AC13** "Un po'" and "Metà" always lower a measured entry by at least one gram/millilitre; a chip that
  would remove nothing is disabled. Proof: `ingredient-matching.test.ts` → `scalePantryQty`;
  `PantryItemQuickSheet.test.tsx`.
- **AC14** Batch: new rows of one ingredient in g and kg (or ml and L, or pz spellings) become one
  creation; a row at 0 is neither written nor counted, and the Save label counts only rows that will be
  written. Proof: `pantry-batch.test.ts`; Save label in guided phase C4.
- **AC15** Every numeric pantry field (batch rows, deduction rows) can be cleared and accepts "0,03".
  Proof: `decimal-input.test.tsx`; guided phase C4.
- **AC16** "Con quello che hai": water/ice don't count, a repeated name counts once, an entry at 0 doesn't
  count, the card opens `/ricette/{id}`. Proof: `cookable-recipes.test.ts`, `CookableSuggestions.test.tsx`.

---

## 3. Decisions

Owner (from the series index § 4):
- **D34 (2026-12-10)** — "dispensa «in scadenza» = entro 7 giorni, ovunque". Here: `EXPIRING_SOON_DAYS =
  7` feeds every count, the strip included.
- **D35 (2026-12-10)** — "ordine in dispensa: prima ciò che scade, poi senza scadenza in alfabetico".
- **D63 (2026-12-10)** — a finished product (quantity 0) goes last in its category, alphabetically with
  the other finished products, even when it has an expiry date. Here: the `aEmpty`/`bEmpty` branch of
  `comparePantryItems` runs before any date comparison; same reading as AC7 (a finished entry is "to
  restock", never "to use up").
- **D7 (2026-12-10)** — every package is fixed, DIS-A included.

Adopted by the planner in the series index § 4 (reversible):
- Quantity 0 allowed in the single form; a row at 0 excluded from the batch.
- Numeric fields kept as strings in state.

Adopted in this spec (reversible, with reason):
- **A-10.1 Precision of written pantry quantities = 3 decimals (1 g / 1 ml on kg/L), everywhere.**
  Reason: creations and deduction updates already write 3 decimals (`pantry-batch.ts:204-206`,
  `pantry-deduction.ts:174-177`); one decimal was the outlier and the root of #11-#14. This **rewrites the
  documented choice** of doc/guide/pantry-matching.md:137-138 (2026-09-15, not an owner decision).
  Visible effect: a deduction proposal reads 0,32 kg instead of 0,3.
- **A-10.2 `formatQty` shows the stored value up to 3 decimals** ("1,25 kg", "0,075 kg"). Reason: the
  one-decimal display was the stated justification of the rounding and already misreported stored values.
- **A-10.3 Numeric fields are `type="text" inputMode="decimal"`, comma or dot accepted, no native
  `step`/`min`.** Reason: removes stepMismatch for good and lets Italian keyboards type a comma.
- **A-10.4 The strip uses the same 7-day set and is retitled «Da usare presto»** (matches the header
  "N da usare presto"). Reason: D34 "ovunque".
- **A-10.5 Low stock = below the threshold (`'basso'` or `'parziale'`) on every surface; the badge is the
  sheet total; an entry both expiring and low counts twice (it is listed twice).**
- **A-10.6 Footer of the Avvisi sheet becomes «Qui trovi ciò che scade entro 7 giorni e le scorte sotto
  la soglia minima.»** Reason: no notification exists.
- **A-10.7 In this spec the edit is a full write of the form's fields through `updatePantryItem`** (no
  field-level diff). Reason: the form now loads the true values, which closes the critical defect with
  the smallest change. Spec 21 keeps `updatePantryItem` and narrows the write to the fields the user
  changed (`changedPantryFields`, new in `pantry-form.ts`, spec 21 § 3 point 13).
- **A-10.8 An empty threshold field means 0 ("vuota = nessuna").**
- **A-10.9 `roundToOneDecimal` is removed** (its two callers move to the new helpers).

Earlier choices overturned: pantry-matching.md:137-138 "Deductions on kg/L entries round to one decimal"
(2026-09-15) → A-10.1. Nothing from the owner is overturned.

---

## 4. The solution

### 4.1 Schema and data

No new field, no migration, no rule or index change. `pantry_items` keeps its shape (`src/types/pantry.ts:3-23`).
Saved values are read as they are: integers, one-decimal and three-decimal quantities all display and
edit correctly. `aliases` is never part of a form write (type `PantryItemWriteData` omits it; `updateDoc`
merges). `null`, never `undefined`: empty dates and notes become `null` as today.

### 4.2 Pure modules (code written and run)

Written and run in the planning session of 2026-12-10 (the runner is not in the repo; the code is below
in full). The runner transpiled the modules below plus the untouched repo modules they import
(`ingredient-aggregator.ts`, `ingredient-scaler.ts`) with the repo's TypeScript and checked 16 groups of
cases → **16 checks green**; removing the `unmerged:` branch turns the no-canonical-key check red;
removing the `aEmpty`/`bEmpty` branch of `comparePantryItems` turns both ordering checks red. A strict
`tsc` with paths to the repo, on the modules and on `PantryAddSheet.tsx`, `StockBar.tsx`,
`decimal-input.tsx` → **exit 0, no errors**. Baseline `npx jest src/lib/utils/pantry-batch.test.ts` on
de6e64a → 25/25 green.

**New `src/lib/utils/decimal-input.ts`**
```ts
/**
 * Decimal numbers typed in a text field (Italian keyboards type a comma).
 *
 * Numeric form fields keep their text as a string in state and convert on
 * save: a controlled <input type="number"> bound to a number can't be cleared
 * (React writes "0" back, typing then shows "05") and its `step` blocks the
 * native submit on values like 0,25. These two helpers are the only
 * conversion between the text and the number.
 */

const DECIMAL_TEXT = /^(\d*)(?:[.,](\d*))?$/;

/**
 * "0,25" / "0.25" / ",5" / "3" / " 2 " → number; "" → null; anything else
 * (sign, letters, two separators, exponent) → null. Never negative.
 * A dot is always the decimal separator: "1.000" → 1, never 1000 (a decimal
 * keyboard has no thousands separator, and pantry amounts are typed bare).
 */
export function parseDecimalInput(text: string): number | null {
  const match = DECIMAL_TEXT.exec(text.trim());
  if (!match) return null;
  const [, integerPart, fractionPart = ''] = match;
  if (!integerPart && !fractionPart) return null;
  return Number(`${integerPart || '0'}.${fractionPart || '0'}`);
}

/** 1.25 → "1,25", 0.1 + 0.2 → "0,3", 3 → "3": at most three decimals, comma separator. */
export function formatDecimal(value: number): string {
  const rounded = Math.round(value * 1000) / 1000;
  return String(rounded).replace('.', ',');
}

/** The text a numeric field starts from: '' for null. */
export function formatDecimalInput(value: number | null): string {
  return value === null ? '' : formatDecimal(value);
}
```

**New `src/lib/utils/pantry-form.ts`**
```ts
import type { PantryItem } from '@/types/pantry';
import { formatDecimal, formatDecimalInput, parseDecimalInput } from './decimal-input';
import { roundPantryQty } from './ingredient-matching';

/** Every field as the user sees it: numbers stay text until saved. */
export interface PantryFormState {
  name: string;
  qty: string;
  unit: string;
  categoryId: string;
  position: PantryItem['position'];
  purchased: string; // '' = not set
  expires: string;   // '' = no expiry
  min: string;       // '' = no threshold
  notes: string;
}

/**
 * What the form writes. `aliases` is deliberately absent: an update merges, so
 * the confirmed aliases of an edited entry are never touched.
 */
export type PantryItemWriteData = Omit<PantryItem, 'id' | 'userId' | 'createdAt' | 'updatedAt' | 'aliases'>;

export const EMPTY_PANTRY_FORM: PantryFormState = {
  name: '', qty: '1', unit: 'pz', categoryId: 'condimenti', position: 'dispensa',
  purchased: '', expires: '', min: '', notes: '',
};

/** The form an opening starts from: the entry being edited, or the empty form. */
export function pantryItemToForm(item: PantryItem | null): PantryFormState {
  if (!item) return { ...EMPTY_PANTRY_FORM };
  return {
    name: item.name,
    qty: formatDecimalInput(item.qty),
    unit: item.unit,
    categoryId: item.categoryId,
    position: item.position,
    purchased: item.purchased ?? '',
    expires: item.expires ?? '',
    min: item.min > 0 ? formatDecimal(item.min) : '',
    notes: item.notes ?? '',
  };
}

export type PantryFormResult = { ok: true; data: PantryItemWriteData } | { ok: false; error: string };

/**
 * Validates the form and builds the write. Quantity 0 is legitimate (a
 * finished product kept to restock); an empty or unreadable quantity is not.
 * An empty threshold means 0 ("nessuna"). Empty dates and notes become null.
 */
export function pantryFormToWriteData(form: PantryFormState): PantryFormResult {
  const name = form.name.trim();
  if (!name) return { ok: false, error: 'Scrivi il nome del prodotto.' };

  const qty = parseDecimalInput(form.qty);
  if (qty === null) return { ok: false, error: 'Indica la quantità (anche 0).' };

  const min = form.min.trim() ? parseDecimalInput(form.min) : 0;
  if (min === null) return { ok: false, error: 'La soglia minima deve essere un numero.' };

  return {
    ok: true,
    data: {
      name,
      qty: roundPantryQty(qty),
      unit: form.unit,
      categoryId: form.categoryId,
      position: form.position,
      purchased: form.purchased || null,
      expires: form.expires || null,
      min: roundPantryQty(min),
      notes: form.notes.trim() || null,
    },
  };
}
```
A legacy entry whose `unit` or `categoryId` is not in the select lists keeps its value in state and is
written back unchanged (the select only displays the first option).

**New `src/lib/utils/cookable-recipes.ts`**
```ts
import type { Recipe } from '@/types';
import type { PantryItem } from '@/types/pantry';
import { isTrivialIngredient } from './ingredient-matching';

/**
 * "Con quello che hai" on the pantry page. Matching stays on exact lowercase
 * names by decision (doc/guide/pantry-matching.md, "Out of scope"): no aliases,
 * plurals or quantities. Within that rule each recipe counts its distinct
 * ingredient names once and leaves out the trivial ones (water, ice), which
 * otherwise made "Hai tutto" unreachable.
 */
export type CookableStatus = 'completa' | 'quasi' | 'parziale';

export interface CookableRecipe { recipe: Recipe; have: number; total: number; status: CookableStatus }

function nameKey(name: string): string {
  return name.toLowerCase().trim();
}

export function cookableStatus(have: number, total: number): CookableStatus {
  if (have === total) return 'completa';
  if (have >= total - 1) return 'quasi';
  return 'parziale';
}

/** The best `limit` recipes by share of ingredients in stock; recipes with none in stock are left out. */
export function rankCookableRecipes(pantryItems: PantryItem[], recipes: Recipe[], limit = 4): CookableRecipe[] {
  const inStock = new Set(pantryItems.filter(item => item.qty > 0).map(item => nameKey(item.name)));
  return recipes
    .map(recipe => {
      const names = new Set(
        recipe.ingredients
          .filter(ingredient => !isTrivialIngredient(ingredient.name))
          .map(ingredient => nameKey(ingredient.name))
      );
      names.delete('');
      const total = names.size;
      if (total === 0) return null;
      const have = [...names].filter(name => inStock.has(name)).length;
      if (have === 0) return null;
      return { recipe, have, total, status: cookableStatus(have, total) };
    })
    .filter((entry): entry is CookableRecipe => entry !== null)
    .sort((a, b) => b.have / b.total - a.have / a.total)
    .slice(0, limit);
}
```

**`src/lib/utils/ingredient-matching.ts`** — `parsePantryQty` (189) widens its parameter, line 332-339
replaced:
```ts
export function parsePantryQty(item: Pick<PantryItem, 'qty' | 'unit'>): ParsedQuantity { /* body unchanged */ }

/**
 * Converts a base-unit amount (g, ml or count) into the pantry entry's own unit,
 * kept to the gram/millilitre on kg/L entries (30 g on a kg entry → 0.03): a
 * coarser rounding turned every amount under 50 g into 0, a deduction or an
 * increment that silently did nothing.
 * Callers must have checked the dimensions are comparable first.
 */
export function convertBaseToPantryUnit(baseValue: number, item: Pick<PantryItem, 'unit'>): number {
  const factor = UNIT_ALIASES[item.unit.trim().toLowerCase()]?.factor ?? 1;
  return roundPantryQty(baseValue / factor);
}

/**
 * The precision of every pantry quantity written by the app: three decimals,
 * i.e. one gram on a kg entry. Strips float noise (1.25 − 0.3) without
 * rounding away meaningful amounts.
 */
export function roundPantryQty(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * What is left of an entry after consuming a share of it ("Un po'" keeps
 * 0.75, "Metà" 0.5, "Tutto" 0). Measured entries are scaled in whole grams or
 * millilitres, so a small kg/L entry still goes down (0,1 kg → 0,075 kg) and a
 * gram entry never gets a fractional gram. Equal to `item.qty` when the share
 * is too small to remove a whole gram/millilitre/piece: the caller must treat
 * that as "nothing to consume", never as a write.
 */
export function scalePantryQty(item: Pick<PantryItem, 'qty' | 'unit'>, remainingRatio: number): number {
  if (item.qty <= 0 || remainingRatio <= 0) return 0;
  if (remainingRatio >= 1) return item.qty;
  const stock = parsePantryQty(item);
  const remainingBase = Math.round(stock.baseValue * remainingRatio);
  return stock.dimension === 'count'
    ? remainingBase
    : convertBaseToPantryUnit(remainingBase, item);
}
```
`roundToOneDecimal` is deleted (callers: `ingredient-matching.ts:334`, `PantryItemQuickSheet.tsx:152`,
both replaced). Measured: 300 → 0.3, 1234 → 1.234, 30 g/kg → 0.03, 50 ml/L → 0.05; scale 0,1 kg ×0.75 →
0.075, ×0.5 → 0.05; 0,2 L ×0.75 → 0.15; 501 g ×0.75 → 376; 1 g ×0.75 → 1 (unchanged → disabled).

**`src/lib/utils/pantry-utils.ts`** — imports `formatDecimal` from `./decimal-input`; adds after the
`ExpiryStatus` type `export const EXPIRING_SOON_DAYS = 7;` (doc comment: one threshold for header, Avvisi,
strip, hero, sidebar, filter); `expiryStatus` line 65 uses `daysLeft <= EXPIRING_SOON_DAYS`; then:
```ts
/**
 * True for an entry that is in stock and expired or expiring within
 * EXPIRING_SOON_DAYS. An entry at qty 0 (finished with "Tutto" or by a cooking
 * deduction, never deleted) is not something to use up, so it never counts.
 */
export function isExpiringSoon(item: Pick<PantryItem, 'qty' | 'expires'>): boolean {
  return item.qty > 0 && expiryStatus(item.expires).daysLeft <= EXPIRING_SOON_DAYS;
}

export interface PantryAlerts {
  /** isExpiringSoon entries, soonest first (comparePantryItems). */
  expiring: PantryItem[];
  /** Entries below their minimum threshold ('basso' or 'parziale'), by name. */
  lowStock: PantryItem[];
  /** What the Avvisi badge and sheet count: an entry in both lists counts twice. */
  total: number;
}

/** The single source of every pantry alert count and list. */
export function summarizePantryAlerts(items: PantryItem[]): PantryAlerts {
  const expiring = items.filter(isExpiringSoon).sort(comparePantryItems);
  const lowStock = items.filter(item => stockLevel(item).level !== 'ok').sort(compareByName);
  return { expiring, lowStock, total: expiring.length + lowStock.length };
}

const NAME_COLLATOR = new Intl.Collator('it', { sensitivity: 'base', numeric: true });

function compareByName(a: PantryItem, b: PantryItem): number {
  return NAME_COLLATOR.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * Display order of pantry entries: what expires first (earliest date first,
 * expired included), then entries without expiry alphabetically; entries at
 * qty 0 last, alphabetically, even when they carry an expiry date (a finished
 * product is to restock, not to use up). Display only: the array order of the pantry
 * query also decides which duplicate wins a tie in matchIngredientToPantry,
 * so never sort the query result or the React Query cache with it.
 */
export function comparePantryItems(a: PantryItem, b: PantryItem): number {
  const aEmpty = a.qty <= 0;
  const bEmpty = b.qty <= 0;
  if (aEmpty !== bEmpty) return aEmpty ? 1 : -1;
  if (!aEmpty) {
    if (a.expires && b.expires && a.expires !== b.expires) return a.expires < b.expires ? -1 : 1;
    if (a.expires && !b.expires) return -1;
    if (!a.expires && b.expires) return 1;
  }
  return compareByName(a, b);
}

/** "1,25 kg", "0,075 kg", "6 pz": the stored quantity at its full precision. */
export function formatQty(item: Pick<PantryItem, 'qty' | 'unit'>): string {
  return `${formatDecimal(item.qty)} ${item.unit}`;
}
```
Measured: entries at day −1, +2, +5, +8 and one at 0 qty/+1 → expiring `[−1, +2, +5]`; `expiryStatus(+7)`
`presto`, `(+8)` `ok`; order of `[Zucchine, aglio, Basilico +3, Carote −2, Basilico +3 qty 0, Èrba
cipollina, Bietole +3]` → `Carote, Basilico, Bietole, aglio, Èrba cipollina, Zucchine, Basilico(0)`;
`[Zafferano 0 qty −1, Acciughe 0 qty +30, Noci, Mozzarella 0 qty +1]` → `Noci, Acciughe, Mozzarella,
Zafferano` (D63: the finished entries ignore their dates).
`stockLevel` is unchanged (qty 0 with a threshold stays `'basso'`: an empty shelf to restock is a valid
low-stock alert).

**`src/lib/utils/pantry-batch.ts`** — imports `roundPantryQty` and drops the private `roundQty` (203-206);
`toPantryUnits` and `formatPantryAmount` call `roundPantryQty`. New export and new body of
`buildPantryBatchOps` (208-286):
```ts
/**
 * True when a row becomes a write: ticked and with a quantity above 0. A row
 * left at 0 (an increment whose units could not be compared and that the user
 * did not fill in, or a field cleared on purpose) adds nothing and would only
 * stamp `purchased`, so it is not saved and not counted.
 */
export function willSaveDraftRow(row: PantryDraftRow): boolean {
  return row.include && row.qty > 0;
}

export function buildPantryBatchOps(rows: PantryDraftRow[], today: string): PantryBatchOp[] {
  const updates = new Map<string, { row: PantryDraftRow; item: PantryItem; increment: number; expires: string }>();
  const creations = new Map<
    string,
    { row: PantryDraftRow; name: string; qty: number; parsed: ParsedQuantity; units: Set<string>; expires: string }
  >();

  for (const row of rows) {
    if (!willSaveDraftRow(row)) continue;

    if (row.existingItem) {
      const pending = updates.get(row.existingItem.id);
      if (pending) {
        pending.increment += row.qty;
        pending.expires = pending.expires || row.expires;
      } else {
        updates.set(row.existingItem.id, { row, item: row.existingItem, increment: row.qty, expires: row.expires });
      }
      continue;
    }

    const name = row.name.trim();
    if (!name) continue;
    const parsed = parsePantryQty(row);
    const canonical = canonicalIngredientKey(name);
    // A name with no canonical key (only symbols) never merges: each row is created on its own.
    const key = canonical ? `${canonical}|${measureKey(parsed)}` : `unmerged:${creations.size}`;
    const pending = creations.get(key);
    if (pending) {
      pending.qty += row.qty;
      pending.parsed = { ...pending.parsed, baseValue: pending.parsed.baseValue + parsed.baseValue };
      pending.units.add(row.unit);
      pending.expires = pending.expires || row.expires;
    } else {
      creations.set(key, { row, name, qty: row.qty, parsed, units: new Set([row.unit]), expires: row.expires });
    }
  }

  const ops: PantryBatchOp[] = [];
  for (const { row, name, qty, parsed, units, expires } of creations.values()) {
    const stored = units.size === 1 ? null : toPantryUnits(parsed);
    ops.push({
      kind: 'create',
      data: {
        name,
        qty: stored ? stored.qty : roundPantryQty(qty),
        unit: stored ? stored.unit : row.unit,
        categoryId: row.categoryId,
        position: row.position,
        purchased: today,
        expires: expires || null,
        min: 0,
        notes: null,
      },
    });
  }
  for (const { row, item, increment, expires } of updates.values()) {
    ops.push({
      kind: 'update',
      itemId: item.id,
      data: {
        qty: roundPantryQty(Math.max(0, item.qty + increment)),
        categoryId: row.categoryId,
        position: row.position,
        purchased: today,
        ...(expires ? { expires } : {}),
      },
    });
  }
  return ops;
}

/** Merge key of a new row's measure: 'mass', 'volume', or 'count:<unit>' with the piece spellings as one. */
function measureKey(parsed: ParsedQuantity): string {
  if (parsed.dimension !== 'count') return parsed.dimension;
  return `count:${areSameCountUnit(parsed.unit, '') ? 'pz' : parsed.unit}`;
}
```
The doc comment of `buildPantryBatchOps` states: only `willSaveDraftRow` rows are written; same name and
same measure merge (g with kg, ml with L, piece spellings together, other counts only with themselves);
rows sharing one unit keep it, mixed units are summed in g/ml and written as g/kg, ml/L. Measured: 1,5 kg
+ 500 g → one create `2 kg`; 700 ml + 500 ml → `1200 ml` (one unit kept); 1 l + 500 ml → `1,5 L`; 200 g +
300 g → `500 g` (existing test unchanged); pz + mazzo → 2 creates; pz + g → 2 creates; an incomparable
increment at 0 and a row at −4 → no op; two names whose canonical key is `''` (today: names made only of
combining marks, `'́'` and `'̀'`; after spec 19 also names without `[a-z0-9]`) → 2 creates. A
`unmerged:<n>` key never meets a canonical key, which always contains `|`. A row at 0 on an existing entry
writes nothing at all: not the quantity, not `expires`, `position`, `categoryId` or `purchased`; the way
to change those is "Modifica prodotto". `buildIncrementRow` needs no edit: it calls
`convertBaseToPantryUnit`, so 20 g on 0,5 kg prefills 0.02 with note "Già in dispensa: 0,5 kg → diventa
520 g", 250 g on 1 kg prefills 0.25 ("→ diventa 1,25 kg").

**`src/lib/utils/pantry-deduction.ts`** — imports `roundPantryQty`, drops the private `roundQty`
(174-177), line 170 uses it. Nothing else: `clampedDeductQty` (124-126) gains gram precision through
`convertBaseToPantryUnit`. Measured: 30 g on 0,5 kg → `deductQty 0.03`, update `qty 0.47`; 320 g alias on
1 kg → `0.32`; the 200 g at 6 servings case stays `0.3`, the merged 200+300 g clamp stays `0.4`.

### 4.3 Components

**New `src/components/ui/decimal-input.tsx`** (the whole file, type-checked):
```tsx
'use client';

import * as React from 'react';
import { formatDecimalInput, parseDecimalInput } from '@/lib/utils/decimal-input';

export interface DecimalInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'defaultValue' | 'onChange' | 'inputMode'> {
  value: number | null;
  /** The parsed number, or `emptyValue` while the text is empty or unreadable ("1,2,"). */
  onValueChange: (value: number | null) => void;
  /** What an empty field means to the caller: null (default) or a number such as 0. */
  emptyValue?: number | null;
}

/**
 * A decimal field for state that is a number (the "Aggiungi alla dispensa"
 * rows, the "Scala la dispensa" rows). The text lives here, so the field can
 * be cleared and accepts "0,25" or "0.25"; there is no native `step`, so no
 * value the app itself writes is ever refused. The text is rewritten only
 * when `value` changes from outside, never as an echo of what the user typed.
 */
export const DecimalInput = React.forwardRef<HTMLInputElement, DecimalInputProps>(
  ({ value, onValueChange, emptyValue = null, ...props }, ref) => {
    const [text, setText] = React.useState(() => formatDecimalInput(value));
    const lastEmittedRef = React.useRef<number | null>(value);

    React.useEffect(() => {
      if (value !== lastEmittedRef.current) {
        lastEmittedRef.current = value;
        setText(formatDecimalInput(value));
      }
    }, [value]);

    return (
      <input
        {...props}
        ref={ref}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={text}
        onChange={event => {
          const next = event.target.value;
          const parsed = parseDecimalInput(next) ?? emptyValue;
          setText(next);
          lastEmittedRef.current = parsed;
          onValueChange(parsed);
        }}
      />
    );
  }
);
DecimalInput.displayName = 'DecimalInput';
```
`emptyValue` exists because the deduction draft uses `qty === null` to mean "not comparable, hide the
field" (`PantryDeductionDialog.tsx:44-45`, 212): an empty field there must mean 0, not null.

**`src/components/pantry/PantryAddSheet.tsx`** — the whole file is at the end of this entry
(type-checked). Shape:
- `PantryAddSheet({ open, onOpenChange, editItem }: PantryAddSheetProps)` (props unchanged) passes
  `onOpenChange` straight to `Sheet` and renders `<PantryItemForm key={opening} editItem={editItem ?? null}
  onDone={() => onOpenChange(false)} />` inside `SheetContent`. `opening` increments on each false→true edge
  of `open`, computed during render (React's "state from previous render" pattern, no effect):
  ```tsx
  const [prevOpen, setPrevOpen] = useState(open);
  const [opening, setOpening] = useState(0);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) setOpening(count => count + 1);
  }
  ```
  Comment: the page opens the sheet through `open`, and a controlled Radix Dialog never calls
  `onOpenChange` for that; the form state lives inside `SheetContent`, never in the always-mounted parent.
  The root fix is that placement: today Radix Presence unmounts the content as soon as the dialog closes,
  because no exit animation runs (`react-presence/dist/index.mjs:59-60` unmounts when the animation name is
  `none`; `sheet.tsx` has no `forceMount`; `tailwind.config.js:87-95` registers only `.pb-safe`, so the
  `animate-out`/`duration-300` classes emit nothing). The per-opening `key` and the captured `target` are
  defensive: they become load-bearing when spec 33 adds the sheet exit animation (D39), where the content
  stays mounted during the close and a reopen inside it would otherwise keep the old form. No jsdom test can
  see them (jsdom's `animationName` is `''`, so Presence unmounts at once).
- `PantryItemForm({ editItem, onDone })` (file-private): `const [target] = useState(editItem)`; `const [form,
  setForm] = useState<PantryFormState>(() => pantryItemToForm(target))`; `handleSubmit` runs
  `pantryFormToWriteData(form)` → `toast.error(result.error)` on `!ok`; then
  `updateItem.mutateAsync({ id: target.id, data: result.data })` or `addItem.mutateAsync(result.data)`;
  `onDone()` on success; `catch` → `console.error` + `toast.error('Impossibile salvare il prodotto.
  Riprova.')`, sheet left open; `finally` resets `isSubmitting`.
- Header, form and footer move into `PantryItemForm`. Quantity and "Soglia minima" become `type="text"
  inputMode="decimal" autoComplete="off"` bound to the strings; label "Soglia minima (vuota = nessuna)",
  placeholder "es. 0,5". Every `<label>` gets `htmlFor` and every field an `id` (`pantry-name`,
  `pantry-qty`, `pantry-unit`, `pantry-category`, `pantry-purchased`, `pantry-expires`, `pantry-min`,
  `pantry-notes`) so `getByLabel` works; "Posizione" becomes a `<p>` (no single control), the three buttons
  get `aria-pressed`. `DEFAULT_FORM` (23-33) and `handleOpenChange` (49-68) are deleted.

The file:
```tsx
'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils/cn';
import { PantryItem } from '@/types/pantry';
import { PANTRY_CATEGORIES, PANTRY_UNITS, PANTRY_POSITIONS } from '@/lib/utils/pantry-utils';
import { pantryFormToWriteData, pantryItemToForm, PantryFormState } from '@/lib/utils/pantry-form';
import { usePantry } from '@/lib/hooks/usePantry';

interface PantryAddSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editItem?: PantryItem | null;
}

const FIELD_CLASS =
  'w-full rounded-xl border border-border bg-background text-foreground px-3 py-2.5 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/50';

/**
 * Manual add/edit form for a pantry item.
 *
 * Adding from the shopping list lives in the shopping list itself
 * ("Aggiungi alla dispensa" on checked items, AddCheckedToPantrySheet): that is
 * where the user is at the end of shopping, so no duplicate entry point here.
 */
export function PantryAddSheet({ open, onOpenChange, editItem }: PantryAddSheetProps) {
  // The page opens this sheet through `open`, and a controlled Radix Dialog
  // never calls onOpenChange for that: the form must not be filled there. The
  // form state lives in PantryItemForm, inside SheetContent, which Radix unmounts
  // on close. The key per opening keeps a reopen during a closing animation from
  // reusing the previous form.
  const [prevOpen, setPrevOpen] = useState(open);
  const [opening, setOpening] = useState(0);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) setOpening(count => count + 1);
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        showClose={false}
        className="max-h-[92dvh] rounded-t-[1.75rem] border-border/70 flex flex-col overflow-hidden lg:inset-x-auto lg:left-1/2 lg:-translate-x-1/2 lg:w-[540px] lg:rounded-2xl lg:bottom-auto lg:top-1/2 lg:-translate-y-1/2"
      >
        <PantryItemForm key={opening} editItem={editItem ?? null} onDone={() => onOpenChange(false)} />
      </SheetContent>
    </Sheet>
  );
}

interface PantryItemFormProps {
  editItem: PantryItem | null;
  onDone: () => void;
}

function PantryItemForm({ editItem, onDone }: PantryItemFormProps) {
  const { addItem, updateItem } = usePantry();
  // Captured at mount: the page clears editItem as soon as the sheet closes,
  // and a closing animation must keep the title and the values.
  const [target] = useState(editItem);
  const [form, setForm] = useState<PantryFormState>(() => pantryItemToForm(target));
  const [isSubmitting, setIsSubmitting] = useState(false);

  function update<K extends keyof PantryFormState>(key: K, value: PantryFormState[K]) {
    setForm(prev => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const result = pantryFormToWriteData(form);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }

    setIsSubmitting(true);
    try {
      if (target) {
        await updateItem.mutateAsync({ id: target.id, data: result.data });
      } else {
        await addItem.mutateAsync(result.data);
      }
      onDone();
    } catch (err) {
      // The sheet stays open with what the user typed: nothing was written.
      console.error('Error saving pantry item:', err);
      toast.error('Impossibile salvare il prodotto. Riprova.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <>
      <SheetHeader className="px-1">
        <div className="mx-auto mb-3 h-1.5 w-14 rounded-full bg-border/90 lg:hidden" />
        <SheetTitle className="font-display text-2xl font-semibold italic">
          {target ? 'Modifica prodotto' : 'Aggiungi prodotto'}
        </SheetTitle>
        <SheetDescription className="sr-only">
          {target ? 'Modifica un prodotto nella tua dispensa' : 'Aggiungi un prodotto alla tua dispensa'}
        </SheetDescription>
      </SheetHeader>

      <div className="flex-1 overflow-y-auto mt-4">
        <form id="add-pantry-form" onSubmit={handleSubmit} className="space-y-4 pb-4">
          <div>
            <label htmlFor="pantry-name" className="block text-xs font-medium text-foreground mb-1">
              Prodotto <span className="text-destructive">*</span>
            </label>
            <input
              id="pantry-name"
              required
              type="text"
              placeholder="es. Mozzarella di bufala"
              value={form.name}
              onChange={e => update('name', e.target.value)}
              className={FIELD_CLASS}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="pantry-qty" className="block text-xs font-medium text-foreground mb-1">Quantità</label>
              <input
                id="pantry-qty"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={form.qty}
                onChange={e => update('qty', e.target.value)}
                className={FIELD_CLASS}
              />
            </div>
            <div>
              <label htmlFor="pantry-unit" className="block text-xs font-medium text-foreground mb-1">Unità</label>
              <select
                id="pantry-unit"
                value={form.unit}
                onChange={e => update('unit', e.target.value)}
                className={FIELD_CLASS}
              >
                {PANTRY_UNITS.map(u => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="pantry-category" className="block text-xs font-medium text-foreground mb-1">Categoria</label>
            <select
              id="pantry-category"
              value={form.categoryId}
              onChange={e => update('categoryId', e.target.value)}
              className={FIELD_CLASS}
            >
              {PANTRY_CATEGORIES.map(cat => (
                <option key={cat.id} value={cat.id}>{cat.name}</option>
              ))}
            </select>
          </div>

          <div>
            <p className="block text-xs font-medium text-foreground mb-2">Posizione</p>
            <div className="flex gap-2">
              {PANTRY_POSITIONS.map(pos => (
                <button
                  key={pos.id}
                  type="button"
                  aria-pressed={form.position === pos.id}
                  onClick={() => update('position', pos.id as PantryItem['position'])}
                  className={cn(
                    'flex-1 flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-medium border transition-all duration-200',
                    form.position === pos.id
                      ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                      : 'bg-background text-foreground border-border hover:border-primary/40'
                  )}
                >
                  <span>{pos.icon}</span>
                  <span>{pos.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="pantry-purchased" className="block text-xs font-medium text-foreground mb-1">Acquistato il</label>
              <input
                id="pantry-purchased"
                type="date"
                value={form.purchased}
                onChange={e => update('purchased', e.target.value)}
                className={FIELD_CLASS}
              />
            </div>
            <div>
              <label htmlFor="pantry-expires" className="block text-xs font-medium text-foreground mb-1">Scadenza</label>
              <input
                id="pantry-expires"
                type="date"
                value={form.expires}
                onChange={e => update('expires', e.target.value)}
                className={FIELD_CLASS}
              />
            </div>
          </div>

          <div>
            <label htmlFor="pantry-min" className="block text-xs font-medium text-foreground mb-1">
              Soglia minima <span className="text-muted-foreground font-normal">(vuota = nessuna)</span>
            </label>
            <input
              id="pantry-min"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="es. 0,5"
              value={form.min}
              onChange={e => update('min', e.target.value)}
              className={FIELD_CLASS}
            />
          </div>

          <div>
            <label htmlFor="pantry-notes" className="block text-xs font-medium text-foreground mb-1">Note</label>
            <textarea
              id="pantry-notes"
              rows={2}
              placeholder="es. Bio, marca preferita…"
              value={form.notes}
              onChange={e => update('notes', e.target.value)}
              className={cn(FIELD_CLASS, 'resize-none')}
            />
          </div>
        </form>
      </div>

      <div className="pt-3 border-t border-border/60 flex gap-3">
        <Button type="button" variant="outline" className="flex-1" onClick={onDone}>
          Annulla
        </Button>
        <Button
          type="submit"
          form="add-pantry-form"
          className="flex-1"
          disabled={isSubmitting || !form.name.trim()}
        >
          {isSubmitting ? 'Salvataggio…' : target ? 'Aggiorna' : 'Aggiungi'}
        </Button>
      </div>
    </>
  );
}
```

**`src/components/pantry/PantryItemQuickSheet.tsx`** — import `scalePantryQty` instead of
`roundToOneDecimal` (15). Chips (147-162): `const remaining = scalePantryQty(item, option.remainingRatio)`;
`disabled={updateItem.isPending || remaining === item.qty}`; `onClick={() => void updateQty(remaining)}`.
`handleMove` (85-89):
```ts
async function handleMove(position: PantryItem['position']) {
  if (!item || item.position === position) return;
  try {
    await updateItem.mutateAsync({ id: item.id, data: { position } });
    onClose();
  } catch (err) {
    console.error('Error moving pantry item:', err);
    toast.error('Impossibile spostare il prodotto. Riprova.');
  }
}
```
The comment at 34-40 ("the exact value stays editable from Modifica prodotto") becomes true again.

**`src/components/pantry/StockBar.tsx`** — `bg-destructive` for `'basso'`, `bg-accent` for `'ok'` as classes (token
classes wrap the components in `oklch()` and follow `.dark`), `'parziale'` keeps its literal inline (its
dark-theme contrast is spec 33's), `data-level={level}` on the fill for tests. The whole file:
```tsx
'use client';

import { PantryItem } from '@/types/pantry';
import { stockLevel } from '@/lib/utils/pantry-utils';
import { cn } from '@/lib/utils/cn';

interface StockBarProps {
  item: PantryItem;
}

/**
 * Theme tokens hold bare OKLCH components ("58% 0.22 25"), so `var(--x)` is
 * not a colour: the fills go through the Tailwind token classes, which wrap
 * them in oklch() and follow the dark theme.
 */
export function StockBar({ item }: StockBarProps) {
  const { level, ratio } = stockLevel(item);
  if (item.min === 0) return null;

  const pct = Math.min(100, Math.max(4, ratio * 100));

  return (
    <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
      <div
        data-level={level}
        style={{ width: `${pct}%`, ...(level === 'parziale' ? { background: 'oklch(68% 0.15 75)' } : {}) }}
        className={cn(
          'h-full rounded-full transition-[width] duration-300',
          level === 'basso' && 'bg-destructive',
          level === 'ok' && 'bg-accent'
        )}
      />
    </div>
  );
}
```

**`src/components/pantry/CookableSuggestions.tsx`** — uses `rankCookableRecipes(pantryItems, recipes)` in
one `useMemo`; deletes `getStatus`, `STATUS_COLORS`, the local types; keeps `STATUS_LABELS` and the badge
classes; each card becomes `<Link href={`/ricette/${recipe.id}`} className="… hover:border-primary/30
transition-colors">` (same classes as the `div` at 76-79, plus a hover border). Route verified:
`src/app/(dashboard)/ricette/[id]/`.

**`src/components/pantry/ExpiringStrip.tsx`** — signature `ExpiringStrip({ expiringItems, onItemClick }:
{ expiringItems: PantryItem[]; onItemClick: (item: PantryItem) => void })`: renders the given list (already
filtered and ordered), no own filter; title «Da usare presto».

**`src/components/pantry/PantryNotificationsSheet.tsx`** — signature `({ open, onOpenChange, alerts }:
{ open: boolean; onOpenChange: (open: boolean) => void; alerts: PantryAlerts })`: lists
`alerts.expiring` and `alerts.lowStock`, description from `alerts.total`, footer
`` `Qui trovi ciò che scade entro ${EXPIRING_SOON_DAYS} giorni e le scorte sotto la soglia minima.` ``.
The per-row `isUrgent` tint (71) stays (it is styling, not a count).

**`src/components/pantry/PantryHero.tsx`** — signature `PantryHero({ itemCount, alerts }: { itemCount:
number; alerts: PantryAlerts })`; `getDynamicMessage(itemCount, alerts)` uses `alerts.expiring.length`
and `alerts.lowStock.length`; copy unchanged.

**`src/components/pantry/PantryDesktopSidebar.tsx`** — signature `PantryDesktopSidebar({ itemCount, alerts
}: { itemCount: number; alerts: PantryAlerts })`; "In scadenza" = `alerts.expiring.length`, "Scorte basse"
= `alerts.lowStock.length`. The "Lista spesa auto — In arrivo" card and the "Valore stimato –" tile stay
(see § 10).

**`src/components/pantry/PantryDeductionDialog.tsx`** — the input at 216-225 becomes `<DecimalInput
value={draft.qty} emptyValue={0} onValueChange={qty => onChange({ qty: qty ?? 0 })} disabled={disabled ||
!draft.include} className=… />` inside the same `<label>` (sr-only text kept). `max`/`step`/`min` go away;
`buildPantryDeductionUpdates` already clamps the result at 0.

**`src/components/shopping-list/AddCheckedToPantrySheet.tsx`** — imports `willSaveDraftRow`;
`const savableCount = rows.filter(willSaveDraftRow).length` replaces `includedCount` (72) in `handleSave`
guard (85) and in the button (145, 148: `Salva in dispensa (${savableCount})`); `hasNamelessCreation` (73)
becomes `rows.some(row => willSaveDraftRow(row) && !row.existingItem && !row.name.trim())`. In
`DraftRowCard` the quantity input (208-216) becomes `<DecimalInput value={row.qty} emptyValue={0}
onValueChange={qty => onChange({ qty: qty ?? 0 })} aria-label=… className={FIELD_CLASS} />`, and when
`row.include && row.qty <= 0` a line `<p className="text-xs text-muted-foreground">A 0 questa riga non
viene salvata.</p>`. `PantryDraftRow.qty` stays `number` (the pure contract and its tests).

### 4.4 Page

**`src/app/(dashboard)/dispensa/page.tsx`**
- Imports: `summarizePantryAlerts`, `isExpiringSoon`, `comparePantryItems`, `PANTRY_CATEGORIES` from
  pantry-utils (drop `expiryStatus`, `stockLevel`); `matchesSearch` from `@/lib/utils/search`.
- `const alerts = useMemo(() => summarizePantryAlerts(items), [items]);` replaces `expiringCount` (89-96).
- `filteredItems` (98-108): `if (!matchesSearch(search, item.name)) return false;` and `if (onlyExpiring &&
  !isExpiringSoon(item)) return false;`.
- `itemsByCategory` (110-121): after grouping, `for (const list of map.values()) list.sort(comparePantryItems);`
  — sorting the page's own arrays (built by `push` from `filteredItems`), never `items`.
- Header (147-149): `alerts.expiring.length` "da usare presto"; badge (164-168): `alerts.total` ("9+" above
  9).
- `<PantryHero itemCount={items.length} alerts={alerts} />`, `<ExpiringStrip expiringItems={alerts.expiring}
  onItemClick={setOpenItem} />`, `<PantryDesktopSidebar itemCount={items.length} alerts={alerts} />`,
  `<PantryNotificationsSheet … alerts={alerts} />`.

### 4.5 Routes, rules, other surfaces

No route, no Firestore rule, no index. `getPantryItems` (`pantry.ts:75-80`) is deliberately not given an
`orderBy`: see § 5.

### 4.6 Indirect readers (same data elsewhere)

- `formatQty`: `pantry-row-props.ts:21` ("In dispensa: …" on the shopping list), `PantryDeductionDialog.tsx:229`,
  `pantry-batch.ts:170`/194, quick sheet, rows, strip, sheet. All gain up to 3 decimals; integers read as
  before (`e2e` asserts "In dispensa: 5 pz" and "5 pz → 3 pz", unchanged).
- `convertBaseToPantryUnit`: only `pantry-deduction.ts:125` and `pantry-batch.ts:154` (grep). Both re-measured
  above.
- `parsePantryQty` widening: callers pass full `PantryItem`s, still valid.
- `expiryStatus` thresholds: `ExpiryBadge.tsx:18-20`, 38 and `PantryItemRow.tsx:31-33` read the status for
  colour only; unchanged behaviour (7 was already the `presto` bound).
- `stockLevel`: `PantryItemRow.tsx:86-91` text "Scorta bassa/parziale" unchanged.
- Matching tie order (`matchIngredientToPantry`, pantry-matching.md:43) depends on the query array order:
  untouched because sorting happens only on the page's grouped copies.
- `e2e/pantry-cooking.spec.ts:42` selects `input[type=number]`: rewritten to `getByLabel('Quantità')`.

---

## 5. Constraints and traps

- **Controlled Radix Dialog/Sheet** (new repo-wide gotcha): `onOpenChange` fires only for the dialog's own
  changes. Here this means: never fill a form in the open handler; keep the form state inside
  `SheetContent` (Radix unmounts it on close), keyed per opening for the exit animation of spec 33.
- **Optional numeric field as `number` in state** (AGENTS.md:99): here this means the form state holds
  strings, the number-bound rows go through `DecimalInput`, and no `type="number"` with `step` remains in
  the pantry UI.
- **Never persist `undefined`** (CLAUDE.md Firebase): here this means `pantryFormToWriteData` returns `null`
  for empty dates/notes and never a key with `undefined`; `aliases` is absent from the type.
- **Alias keys are a persisted format** (pantry-matching.md:53-62): here this means the edit must not write
  `aliases` at all (merge keeps them); the E2E asserts the seeded alias survives.
- **Duplicates → first in array order on a tie** (pantry-matching.md:43): here this means
  `comparePantryItems` sorts only the page's per-category arrays, never `getPantryItems`, `usePantry` or the
  query cache.
- **Two updates on one doc in a `writeBatch`** (AGENTS.md:116): here this means the zero-row skip happens
  before accumulation, and the creation merge still yields one op per key.
- **Stock clamps to 0, entries are never deleted** (pantry-matching.md:135): here this means entries at 0 are
  hidden from alerts and sorted last whatever their expiry (D63), never filtered out of the category list.
- **Trivial list is closed** (pantry-matching.md:73-79): here this means `CookableSuggestions` calls
  `isTrivialIngredient`, it does not keep its own list.
- **Exact lowercase names in CookableSuggestions, by decision** (pantry-matching.md:191-192): here this means
  dedupe on `name.toLowerCase().trim()`, not on `canonicalIngredientKey`.
- **Theme tokens are bare OKLCH components** (AGENTS.md § 6, CLAUDE.md Theming): here this means token
  classes (`bg-destructive`, `bg-accent`), never `var(--x)` as a colour.
- **Touch-primary** (CLAUDE.md Confirmations and touch): here this means the "Con quello che hai" link is
  the whole card (≥ 44 px tall), no hover-only reveal.
- **Destructive confirmations / toasts** (CLAUDE.md): here this means errors go through `react-hot-toast`;
  no `alert()`.
- **`lg` is 1440 px; Playwright default 1280 is "mobile"** (guided-testing.md:138): here this means the E2E
  runs the mobile path (row → quick sheet → "Modifica prodotto"); the tour checks 390 and 1600.
- **Assert on Firestore, never on page appearance alone** (WORKFLOW § 2): every E2E ends on a
  `db.doc(...)` poll.
- **Series labels** never in code, comments or test names.

---

## 6. Tests

Each test lists the mutation that turns it red.

**Jest, pure**
- `src/lib/utils/decimal-input.test.ts` (new): `parseDecimalInput` → `'0,25'`, `'0.25'` 0.25; `',5'` 0.5;
  `'5,'` 5; `' 3 '` 3; `'0'` 0; `'1.000'` 1 (dot = decimal separator, declared in the doc comment); null for `''`, `','`, `'abc'`, `'-1'`, `'1,2,3'`, `'1e3'`; `formatDecimal`
  1.25 → `'1,25'`, 0.1+0.2 → `'0,3'`, 0.075 → `'0,075'`; `formatDecimalInput(null)` → `''`. Red if: parse
  becomes `parseFloat(t.replace(',', '.')) || null` (`'0'` → null); comma support dropped; format keeps
  `toFixed(1)`.
- `src/lib/utils/pantry-form.test.ts` (new): round trip of an invented entry with `aliases` → form strings
  (`qty '2'`, `min '0,5'`, dates, notes) → write data equal to the saved fields, `'aliases' in data`
  false; `pantryItemToForm(null)` equals and is not the same object as `EMPTY_PANTRY_FORM`; `'0,25'` →
  0.25; `'0'` → ok 0; `''`/`'abc'` qty → `ok:false`; min `''` → 0, `'0,5'` → 0.5, `'x'` → `ok:false`;
  blank name → `ok:false`; empty dates/notes → `null`. Red if: `pantryItemToForm` ignores the item;
  `aliases: item.aliases` is written; min parsed with `parseInt`; empty qty coerced to 0.
- `src/lib/utils/pantry-utils.test.ts` (new; `jest.useFakeTimers().setSystemTime(new Date('2026-12-10T10:00:00'))`):
  `isExpiringSoon` — qty 0 + tomorrow false, +7 true, +8 false, −1 true, `null` false; `expiryStatus`
  +7 `presto`, +8 `ok`; `summarizePantryAlerts` — expiring order by date, `lowStock` includes a `'parziale'`
  entry, `total` = sum; `comparePantryItems` — the D35 case of § 4.2 (expired first, same date by name,
  "Èrba cipollina" between "aglio" and "Zucchine", qty 0 last); "puts finished entries last by name,
  whatever their expiry" (D63: Zafferano 0 qty expired yesterday, Acciughe 0 qty +30, Noci no expiry,
  Mozzarella 0 qty tomorrow → `Noci, Acciughe, Mozzarella, Zafferano`); `formatQty` 1.25 kg → `'1,25 kg'`,
  6 pz → `'6 pz'`. Red if: the `qty > 0` guard is removed; the threshold is 3; the order is by name only;
  the `aEmpty`/`bEmpty` branch is removed or moved after the date comparison (Zafferano first);
  `formatQty` keeps one decimal.
- `src/lib/utils/ingredient-matching.test.ts` (310-318 rewritten): describe `convertBaseToPantryUnit` "keeps
  one gram on kg entries": 300 → 0.3, 1234 → 1.234, 30 → 0.03 (kg), 50 → 0.05 (L), 3 pz → 3. New describe
  `scalePantryQty`: 0,1 kg ×0.75 → 0.075, ×0.5 → 0.05; 0,2 L ×0.75 → 0.15; 501 g ×0.75 → 376; 1 g ×0.75 →
  1; ratio 0 → 0; qty 0 → 0. Red if: one-decimal rounding returns; `scalePantryQty` = `qty*ratio` rounded to
  one decimal (0,1 → 0,1).
- `src/lib/utils/pantry-deduction.test.ts`: line 126 expectation 0.3 → 0.32 (title unchanged); new "proposes
  a deduction under 50 g on a kg entry" (Burro 0,5 kg, 30 g → `deductQty 0.03`) and in
  `buildPantryDeductionUpdates` "deducts a few grams from a kg entry" (→ `qty 0.47`). Red if: one-decimal
  rounding returns (0 → no update).
- `src/lib/utils/pantry-batch.test.ts`: new "prefills a purchase under 50 g on a kg entry" (Parmigiano 0,5 kg,
  list 520 g → `qty 0.02`, note `'Già in dispensa: 0,5 kg → diventa 520 g'`); "prefills 250 g on a kg entry
  exactly" (`0.25`, `'… → diventa 1,25 kg'`); in `buildPantryBatchOps`: "merges new rows of one ingredient
  in g and kg" (1,5 kg + 500 g → one create `qty 2, unit 'kg'`), "merges ml and L" (1 l + 500 ml → `1.5 L`),
  "keeps different count units apart" (pz + mazzo → 2), "keeps pieces and grams apart" (2 creates), "never
  merges names without a canonical key" (`'́'` 100 g + `'̀'` 200 g → 2 creates; red if the
  `unmerged:` branch is removed: one create of 300 g); the test
  at 201-218 becomes "skips excluded rows, nameless rows and rows at 0 or below" (→ `[]`), plus "writes nothing
  for an incomparable increment left at 0" and `willSaveDraftRow` cases. The existing 186-199 (200 g + 300 g
  → 500 g) stays. Red if: the merge key returns to `name|unit` (two creates); the `willSaveDraftRow` guard is
  removed (an op for the 0 row); mixed units are summed without conversion (2 kg becomes 501.5).
- `src/lib/utils/cookable-recipes.test.ts` (new): pantry Farina 1 / Burro 0,2 / Uova 0; recipes pane
  `[Farina, Acqua, Burro]` → `completa 2/2`, frolla `[Burro, Farina, 'burro ', Uova]` → `quasi 2/3`, a recipe
  of only Acqua → absent; `limit` respected. Red if: `isTrivialIngredient` filter removed (pane 2/3);
  the `Set` removed (frolla 3/4); `qty > 0` removed (Uova counted).

**Jest, components (jsdom, `@testing-library/react`, pattern of `DepartmentSection.test.tsx`)**
- `src/components/ui/decimal-input.test.tsx` (new): clearing a field that showed "2" leaves `''` and emits
  `null`; with `emptyValue={0}` emits 0 and the text stays `''` after the parent re-renders with 0; typing
  "0,25" emits 0.25; a parent changing `value` from 2 to 5 rewrites the text to "5". Red if: the input is
  bound to `value` directly (clear shows "0"); `lastEmittedRef` is not updated (clear with emptyValue 0
  shows "0"); the effect is removed (external change ignored).
- `src/components/pantry/PantryAddSheet.test.tsx` (new; `jest.mock('@/lib/hooks/usePantry')` returning
  `addItem`/`updateItem` with `mutateAsync: jest.fn()`, `jest.mock('react-hot-toast')`): "fills the form
  from the entry the page opens it with" (render `open={false}`, rerender `open` + `editItem` → name, qty
  "2", min "0,5", expires, notes visible via `getByLabelText`); "starts empty after an edit" (close,
  rerender `open` without `editItem` → name `''`, qty "1"); "saves a quantity with two decimals"
  (add mode, qty "0,25", unit kg → `addItem.mutateAsync` called with `qty: 0.25`); "writes every field
  and no aliases on Aggiorna" (`updateItem.mutateAsync` arg `{ id, data }` with no `aliases` key);
  "keeps the sheet open and says so when the write is refused" (`mutateAsync` rejects →
  `toast.error('Impossibile salvare il prodotto. Riprova.')`, `onOpenChange` not called, name still in
  the field). Red if: the form state moves back into `PantryAddSheet` (the never-unmounted parent) or is
  filled in an open handler (second opening keeps the first entry); `step`/`type="number"` returns (jsdom value "0,25" unreadable → no call);
  the `catch` is removed.
- `src/components/pantry/PantryItemQuickSheet.test.tsx` (new; same mocks): on "Burro 0,1 kg" tapping
  "Consumato" then "Un po'" calls `updateItem.mutateAsync({ id, data: { qty: 0.075 } })`; on "Sale 1 g" the
  "Un po'" chip is disabled; "says so when moving fails" (`mutateAsync` rejects on "Frigo" → `toast.error`
  called, `onClose` not called). Red if: `roundToOneDecimal` returns (0.1); the `disabled` condition is
  dropped; the `try/catch` in `handleMove` is dropped.
- `src/components/pantry/StockBar.test.tsx` (new): qty 1/min 4 → fill has class `bg-destructive`, qty 6/min
  4 → `bg-accent`, qty 3/min 4 → `expect(fill).toHaveStyle({ background: 'oklch(68% 0.15 75)' })` (jsdom
  rewrites the percentage to `oklch(0.68 0.15 75)`, so never compare the string); no `var(--` in
  `fill.getAttribute('style')`. Red if: the fill goes back
  to `style.background: 'var(--destructive)'`.
- `src/components/pantry/CookableSuggestions.test.tsx` (new): the card for an invented recipe is a link with
  `href="/ricette/r-fenicottero"`. Red if: the card is a `div` again.
- `src/app/(dashboard)/dispensa/page.test.tsx` (new; mocks `usePantry`, `useRecipes`, `useAuth`, fake
  timers on 2026-12-10): fixture of 6 invented entries (one expired, one at +2, one at +5, one at +9, one at
  0 qty with expiry tomorrow, one below threshold). "every surface counts the same expiring entries"
  (header "3 da usare presto", strip shows exactly those 3, the hero sentence names "3 prodotti in
  scadenza", opening Avvisi lists the same 3); "the Avvisi badge is the sheet total" (badge "4", sheet "4 avvisi da
  controllare"); "orders each category" (row names inside one category in D35 order, the 0-qty entry
expiring tomorrow last per D63); "finds Caffè from
  caffe" (search "caffe " → the Caffè row present, others absent); "Scade presto hides the finished entry".
  Red if: any surface keeps its own filter (counts diverge); the badge uses the expiring count; the sort is
  removed; search back to `includes`. (Desktop sidebar is `hidden lg:flex` but rendered in jsdom: its
  "In scadenza" number is asserted too.)

**E2E — `e2e/pantry-cooking.spec.ts` with `e2e/support/backend.ts`**
- `seedPantryItem` (backend.ts:202-219) gains optional fields: `item: { name: string; qty: number; unit:
  string; categoryId: string; position?: PantryItem['position']; expires?: string | null; notes?: string |
  null; min?: number; aliases?: string[] }`, defaults as today (`'frigo'`, `null`, `null`, `0`, no aliases
  key), written before `...item` (today the spread at 209 comes first and the fixed fields at 210-214
  would override it). Existing calls unchanged.
- `should save a pantry entry added from the form` (35-55): the quantity locator becomes
  `sheet.getByLabel('Quantità')`. Red if: labels lose `htmlFor`.
- New `should keep every field when an entry is edited`: seed «capibara» `1.25 kg`, `categoryId
  'latticini'`, `position 'frigo'`, `expires` = today+10, `notes 'di bufala'`, `min 0.5`, `aliases
  ['capibar']`; open `/dispensa`, click the row, "Modifica prodotto", assert the dialog title, replace the
  notes with "aperta", click "Aggiorna"; `expect.poll` on `pantry_items/{id}` until `notes === 'aperta'`,
  then assert `qty 1.25, unit 'kg', categoryId 'latticini', position 'frigo', expires` unchanged, `min 0.5`,
  `aliases ['capibar']`. Red if: the form is filled in an open handler again (empty name → button disabled
  → poll times out); `step={0.1}` returns (1,25 blocked natively); `aliases` is written from the form.
- New `should start empty after an edit and save a decimal quantity`: after an edit of the same entry,
  click the header "Aggiungi"; name field value `''`; fill «tapiro», quantity "0,25", unit "kg", submit;
  poll the `tapiro` doc → `qty 0.25, unit 'kg', notes null, expires null, min 0`. Red if: the form carries
  the previous opening (notes "aperta" written); quantity parsing rejects the comma.

No E2E for the counts, order, chips, batch merge or deduction precision: they are pure functions or
component logic covered above; the browser adds nothing a Firestore assertion could see that the unit tests
don't.

---

## 7. Guided verification

Fixtures (throwaway `e2e/scratch/dispensa-collaudo.spec.ts`, deleted at G), all invented: one user
`createTestUser('collaudo-dispensa')`; pantry entries — Latticini: «Fenicottero affumicato» 1,25 kg, frigo,
expires today+2, notes "di prova", min 0,5; «Armadillo» 2 pz, expires today+9; «Burro di yak» 0,5 kg, min
0,2, no expiry; «Capibara grattugiato» 0 pz, expires tomorrow. Condimenti: «Ornitorinco in salamoia» 0,1 kg;
«Tapiro secco» 0,3 kg, min 0,4, expired yesterday (ratio 0,75 → `'parziale'`, ochre); «Lemure» 1 pz, min 4; «Caffè dei tucani» 250 g; «Sale del
tucano» 1 g. Recipes: «Torta del lemure» ("Burro di yak 30 g", "Acqua 100 ml", "Lemure 1", and "Burro di
yak 20 g" in a second section) and «Pane del tapiro» ("farina di okapi 1,5 kg"), both in the current-week
plan (Monday lunch and dinner, both slots seeded with `servingsPlanned: null`, the legacy path that never
scales, so 1,5 kg stays 1,5 kg); an ad-hoc group «Focaccia dell'okapi» with "farina di okapi 500 g". No okapi
in the pantry. Expected counts from these dates: expiring = Fenicottero, Tapiro (2); below threshold =
Tapiro (parziale), Lemure (basso) (2); badge 4.

- **A — Invarianza.** Expected before running: `npm run test:e2e -- --dev e2e/pantry-cooking.spec.ts`
  green (the add test, "Hai già in casa", the deduction "5 pz → 3 pz"); `npx jest` on the touched test
  files green.
- **B — Cambio di contesto.** Expected before running: the same fixture read at 390 px (hero, strip) and
  at 1600 px (desktop sidebar) gives the same two numbers — expiring 2, below threshold 2 — read by the
  script from each layout; and saved data is read as it is: «Burro di yak» (0,5 kg, a one-decimal value
  as the old code wrote them) opens in the form as "0,5" and, saved with only its notes changed, keeps
  `qty 0.5` on Firestore (no re-rounding of what is stored).
- **C — Comportamento nuovo** (scratch spec, assertions on the emulated Firestore):
  - C1 Edit «Fenicottero affumicato» changing only the expiry from today+2 to today+4 → doc keeps `qty
    1.25`, `min 0.5`, notes; `expires` = today+4 (still within 7 days and before Armadillo's +9, so C5 is
    unchanged).
  - C2 «Ornitorinco in salamoia» → "Consumato" → "Metà" → doc `qty 0.05`; on «Caffè dei tucani» 250 g
    "Un po'" → `188`.
  - C3 Cook «Torta del lemure» to the end → the dialog proposes Burro di yak "0,05" (30+20 g) → doc `qty
    0.45`.
  - C4 Shopping list (after C3, Lemure is at 0): tick both okapi rows and «Lemure»; "Aggiungi alla
    dispensa"; clear the Lemure increment (field shows empty, Save label goes from 3 to 2, the row says "A 0
    questa riga non viene salvata."); save → exactly one new okapi doc `qty 2, unit 'kg'`; Lemure doc
    unchanged (`purchased` not stamped).
  - C5 Counts read by the script, expected before running: header "2 da usare presto", strip 2 cards
    (Tapiro first, then Fenicottero), Avvisi badge "4", sheet "4 avvisi da controllare", sidebar "In
    scadenza 2" / "Scorte basse 2" at 1600 px; «Capibara grattugiato» in none. Latticini order:
    Fenicottero, Armadillo, Burro di yak, Capibara grattugiato (0 pz: last although it expires before
    all the others, D63). Search "caffe " → only «Caffè dei tucani».
- **D — Sotto la UI.** Expected: after C1-C4 the script reads the user's `pantry_items` with the Admin SDK
  and checks what the page cannot show: no `qty` or `min` has more than three decimals; the edited
  «Fenicottero affumicato» document keeps its `userId` and `createdAt`; C4 created exactly one okapi
  document and the Lemure document's `updateTime` is the one read before C4.
- **E — Casi negativi.** No rule or route changes, so no owner/intruder pair applies; the negatives are
  functional, each checked on Firestore. Quantity field emptied in the edit form, «Aggiorna» → toast
  «Indica la quantità (anche 0).», `updateTime` unchanged. Threshold "x" → toast «La soglia minima deve
  essere un numero.», `updateTime` unchanged. An entry deleted with the Admin SDK while its edit form is
  open, then «Aggiorna» → toast «Impossibile salvare il prodotto. Riprova.», the sheet still open with the
  typed values, and no document re-created. A batch row left at 0 writes nothing (C4).
- **F — Giro guidato** (at the owner's go, windows opened by the assistant with
  `MSYS_NO_PATHCONV=1 node scripts/collaudo-finestre.mjs --email=<fixture> --password=<fixture> --url=/dispensa
  [--width=390]`; credentials never dictated; one item per message, windows closed by the assistant
  after each OK):
  1. Phone 390: tap «Fenicottero affumicato» → "Modifica prodotto": every field filled, decimal keyboard
     on the quantity, "1,25" readable. Bug: any empty or default field.
  2. Desktop 1600: header, Avvisi badge, strip «Da usare presto», hero sentence and sidebar "In scadenza"
     say the same number; «Capibara grattugiato» (0 pz) is in none of them. Bug: two different numbers.
  3. Desktop 1600 in light then dark theme: inside Latticini the order follows the dates, then names,
     «Capibara grattugiato» (0 pz, expiring tomorrow) last; the stock bars of «Tapiro secco» (ochre), «Burro di yak» (sage) and
     «Lemure» (red) are visible. Bug: an empty bar track.
  4. Phone 390: quick sheet of «Ornitorinco in salamoia» (now 0,05 kg) shows "0,05 kg"; the chips work;
     on «Sale del tucano» (1 g) "Un po'" is greyed. Bug: a chip that closes the sheet without changing the
     number.
  5. Phone 390: shopping list "Aggiungi alla dispensa": the quantity field clears and accepts "0,25"; the
     zero-row caption reads well. Bug: a "0" that comes back, or a Save count that includes the empty row.
  Not covered by the tour: rejected writes (permission-denied) — covered by component tests only; offline.
- **G — Ripristino.** Stop the windows (`--chiudi`), stop emulators and dev server, delete
  `e2e/scratch/dispensa-collaudo.spec.ts`, `node ~/.claude/processi-collaudo.mjs` → zero. Record the outcome
  in CLAUDE.md "Guided tests closed" (one line; the oldest of the eight lines leaves the block) and in
  doc/guide/guided-testing.md (full record).

---

## 8. Rollout

- Firestore rules/indexes: none. Environment variables: none. Migration: none (no persisted format
  changes; saved one-decimal and three-decimal quantities are read as they are).
- Order: code only, one deploy.
- Owner-only steps: none.
- Closing measure: the whole `npm run test:e2e` run green, with the count left by specs 01-09 plus the two
  new pantry tests (read the previous count from the WORKFLOW § 3 `Browser tests:` line before starting),
  `npx jest` green, `npx tsc --noEmit` and `npx next build --webpack` clean; guided
  test A-G recorded.

---

## 9. Documentation

| Document | Change | Estimate |
|----------|--------|----------|
| `doc/guide/pantry-matching.md` | Starting from the text specs 06 and 07 leave: they change only :179-188, and of the «Out of scope» paragraph (:186-193) spec 06 rewrites the :188 reason; this spec edits only that paragraph's `CookableSuggestions` clause (:191-192) and keeps 06's wording. Rewrite 137-138 (precision: 3 decimals, 1 g on kg/L, `roundPantryQty`, `formatQty` shows it); rewrite 117-120 (increment prefill exact; merge by name + measure, names without a canonical key never merged; a row at 0 saves nothing, not even its expiry or position — "Modifica prodotto" changes those); rewrite 191-192 (`CookableSuggestions`: exact lowercase names, distinct names, trivial excluded); new section "Pantry page" (`summarizePantryAlerts` single source, 7 days, qty 0 never expiring, badge = total; `comparePantryItems` display-only, never on the query, finished entries last whatever their expiry; form strings via `pantry-form.ts`; `scalePantryQty` for the chips); "Where it lives" table + `pantry-utils.ts`, `pantry-form.ts`, `cookable-recipes.ts`, `decimal-input.ts`; tests list | net +1,450 (+1,900 / −450) |
| `AGENTS.md` | No earlier spec of the series rewrites :99. Row "Optional numeric field as `number` in state" (:99) rewritten: its text kept and one sentence appended (`type=number` + `step` in a form blocks the submit (stepMismatch) → text + `inputMode="decimal"`, `parseDecimalInput`/`DecimalInput`), +200. Quick Reference row "Controlled Radix Dialog/Sheet filled in `onOpenChange`" → keep the form state inside `SheetContent` (Radix unmounts it on close); key it per opening once the sheet has an exit animation; example `PantryAddSheet` — new row: no existing row covers it (the nearest, :118 «`lg:hidden` on a Sheet/Dialog content», is the overlay trap, a different one), +450 | net +650 |
| `CLAUDE.md` | Outside the two capped blocks: under "Pantry matching" one bullet — alerts and display order (`summarizePantryAlerts`, `comparePantryItems`, 7 days, finished entries last, never sort the query), +280 (≤ 450). "Recent Changes": this spec's entry (about 600 characters) replaces the previous spec's, which leaves the block; nothing is summed. "Guided tests closed": one line added, the oldest of the eight removed (its record stays in doc/guide/guided-testing.md), about ±0 | net +280 outside the blocks |
| `doc/guide/guided-testing.md` | Full record of the guided test | net +1,000 |
| `README.md` | Pantry section 207-209: strip = items expiring within 7 days; order inside categories (finished items last); "Con quello che hai" opens the recipe; quantities with decimals | net +130 (+250 / −120) |
| `Draft Release Temp.md` | Rewrite in place the unreleased pantry entries (lines 10, 11, 13, 14, 15): strip within 7 days and finished items excluded; tap a suggestion to open the recipe; form editing keeps every field and accepts decimals/thresholds like 0,5 kg; chips work on small amounts; sidebar counts match; in "Aggiungi alla dispensa" a row left at 0 saves nothing, not even its expiry (use "Modifica prodotto" for that) | net +400 (+550 / −150) |
| `DESIGN.md`, `SETUP.md` | No change | 0 |
| Code comments | As written in § 4 (Radix controlled-open reason, `emptyValue`, display-only sort, token classes) | — |

WORKFLOW.md § 3: the `Browser tests:` line is rewritten with the measured wall time and the count N+2,
N being the count the line shows when this spec starts (net ≈ 0 characters).

---

## 10. Out of scope

| Deferred | Heir |
|----------|------|
| Stock written as an absolute value computed from a cached copy (deduction, batch, quick sheet, form) — transactional writes; spec 21's `'scale'` op should reuse `scalePantryQty` | 21 pantry-stock-transactions (G1-pantry-2, DIS-B) |
| Offline: pantry read as empty and cached as success | 27 offline-certified-reads |
| Form/sheet closing with a write still pending offline, double tap while saving, write timeout | 28 offline-guarded-writes |
| Ochre warning literals (`'parziale'` bar, badges, sheet) without a dark override | 33 colors-touch-a11y (G1-ui-a11y-design-6) |
| Pantry row opening only with the mouse, desktop "Modifica" invisible to keyboard focus | 33 colors-touch-a11y (G1-ui-a11y-design-8) |
| Shared Dialog/Sheet close "X" target and label | 33 colors-touch-a11y (G1-ui-a11y-design-10) |
| "Lista spesa auto — In arrivo" card and "Valore stimato –" tile in the desktop sidebar (promises, no defect assigned) | next planning session — redesign |
| `CookableSuggestions` on the matching engine (aliases, plurals, stock quantities) — a documented decision | next planning session — shopping list / pantry area |
| Allocation of the same stock across several list rows (the batch prefill reads one match per row) | 23 pantry-allocation-list |

---

## 11. Contracts and files

Contracts created:
- `roundPantryQty(value: number): number` — `src/lib/utils/ingredient-matching.ts`
- `scalePantryQty(item: Pick<PantryItem, 'qty' | 'unit'>, remainingRatio: number): number` —
  `src/lib/utils/ingredient-matching.ts`
- `convertBaseToPantryUnit(baseValue: number, item: Pick<PantryItem, 'unit'>): number` (3-decimal
  precision) and `parsePantryQty(item: Pick<PantryItem, 'qty' | 'unit'>): ParsedQuantity` (widened) —
  `src/lib/utils/ingredient-matching.ts`
- `EXPIRING_SOON_DAYS = 7`, `isExpiringSoon(item: Pick<PantryItem, 'qty' | 'expires'>): boolean`,
  `PantryAlerts`, `summarizePantryAlerts(items: PantryItem[]): PantryAlerts`,
  `comparePantryItems(a: PantryItem, b: PantryItem): number`,
  `formatQty(item: Pick<PantryItem, 'qty' | 'unit'>): string` — `src/lib/utils/pantry-utils.ts`
- `parseDecimalInput(text: string): number | null`, `formatDecimal(value: number): string`,
  `formatDecimalInput(value: number | null): string` — `src/lib/utils/decimal-input.ts` (new)
- `DecimalInput` (`value: number | null; onValueChange(value: number | null): void; emptyValue?: number |
  null`) — `src/components/ui/decimal-input.tsx` (new)
- `PantryFormState`, `PantryItemWriteData`, `EMPTY_PANTRY_FORM`, `pantryItemToForm(item: PantryItem |
  null): PantryFormState`, `pantryFormToWriteData(form: PantryFormState): PantryFormResult` —
  `src/lib/utils/pantry-form.ts` (new)
- `willSaveDraftRow(row: PantryDraftRow): boolean` — `src/lib/utils/pantry-batch.ts`
- `rankCookableRecipes(pantryItems: PantryItem[], recipes: Recipe[], limit?: number): CookableRecipe[]`,
  `cookableStatus`, `CookableRecipe`, `CookableStatus` — `src/lib/utils/cookable-recipes.ts` (new)
- `seedPantryItem(user: TestUser, item: { name: string; qty: number; unit: string; categoryId: string;
  position?: PantryItem['position']; expires?: string | null; notes?: string | null; min?: number;
  aliases?: string[] }): Promise<string>` (widened; defaults written before the spread of `item`) —
  `e2e/support/backend.ts`

Contracts used: none from specs 01-09. `matchIngredientToPantry`, `canonicalIngredientKey`,
`isTrivialIngredient`, `matchesSearch` are used with today's signatures (spec 19 keeps
`canonicalIngredientKey`'s name and signature).

Explicit notes on shared contracts of a later spec (21):
- Spec 21's `applyStockChanges` writes `roundQty(max(0, op(qty)))`; `roundQty` is a private helper
  today. After this spec the name to use is the exported **`roundPantryQty`**; the private copies in
  `pantry-batch.ts` and `pantry-deduction.ts` no longer exist. spec 21 uses it (21 § 4: `nextStockQty`,
  called by `applyStockChanges`, rounds the add, subtract-clamp and set ops with `roundPantryQty`; the
  scale op goes through `scalePantryQty`).
- Spec 21's `StockChange` op `{ kind: 'scale'; ratio }` (used by the quick sheet chips) computes the
  new quantity with **`scalePantryQty({ qty: current, unit: item.unit }, op.ratio)`** (spec 21 § 4), so
  the chips keep gram precision inside the transaction. No signature of spec 21 changes.
- The manual edit stays outside `applyStockChanges`. In this spec it is
  `updateItem.mutateAsync({ id, data: PantryItemWriteData })`; spec 21 narrows `data` to
  `Partial<PantryItemWriteData>` through its new `changedPantryFields(opened, edited)` in `pantry-form.ts`.

Files touched:
- `src/lib/utils/decimal-input.ts` (new), `src/lib/utils/pantry-form.ts` (new),
  `src/lib/utils/cookable-recipes.ts` (new), `src/components/ui/decimal-input.tsx` (new)
- `src/lib/utils/ingredient-matching.ts`, `src/lib/utils/pantry-utils.ts`, `src/lib/utils/pantry-batch.ts`,
  `src/lib/utils/pantry-deduction.ts`
- `src/components/pantry/PantryAddSheet.tsx`, `PantryItemQuickSheet.tsx`, `StockBar.tsx`,
  `CookableSuggestions.tsx`, `ExpiringStrip.tsx`, `PantryNotificationsSheet.tsx`, `PantryHero.tsx`,
  `PantryDesktopSidebar.tsx`, `PantryDeductionDialog.tsx`
- `src/components/shopping-list/AddCheckedToPantrySheet.tsx`
- `src/app/(dashboard)/dispensa/page.tsx`
- Tests: `src/lib/utils/decimal-input.test.ts`, `pantry-form.test.ts`, `pantry-utils.test.ts`,
  `cookable-recipes.test.ts` (new); `ingredient-matching.test.ts`, `pantry-deduction.test.ts`,
  `pantry-batch.test.ts` (edited); `src/components/ui/decimal-input.test.tsx`,
  `src/components/pantry/PantryAddSheet.test.tsx`, `PantryItemQuickSheet.test.tsx`, `StockBar.test.tsx`,
  `CookableSuggestions.test.tsx`, `src/app/(dashboard)/dispensa/page.test.tsx` (new)
- E2E: `e2e/pantry-cooking.spec.ts`, `e2e/support/backend.ts`
- Docs: see § 9.

---

## 12. Size and model

**L — Opus 5.5 · medium.** Nineteen source files (four new), thirteen Jest files and two E2E files in one
area; the spec also creates contracts that spec 21 reuses (`roundPantryQty`, `scalePantryQty`, `PantryItemWriteData`) and changes the
precision of every pantry quantity the app writes, so the rubric's "shared contract" clause applies.
Medium is enough: the pure modules are already written and run; nothing needs a direction decision or
performance work.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **L**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/10-pantry-form-quantities.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/10-pantry-form-quantities.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 10 nella tabella dell'indice passano a «implemented <data>»
```
