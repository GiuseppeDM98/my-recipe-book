# 20 — Departments: nearest-entry fallback; trivial items with notes

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 06, 07, 10, 16, 18, 19 · **Size**: S · **Model**: Opus 5.5 · medium

All line numbers are read at commit de6e64a, 2026-12-10, unless a line says it refers to the code
another spec of the series leaves behind. This spec runs after spec 18 (canonical-key guards) and
spec 19 (canonical key v2), and after specs 06 and 07 (shopping list persistence). It starts from
the code those sessions leave.

Series labels (spec numbers, D-numbers, defect ids) never enter code, comments or test names.

## 1. The problem today

### 1.1 G4-g4-dirty-ingredient-name-canonical-key-2 — water and ice with a note in parentheses are not trivial (severity: medium)

- File: `src/lib/utils/ingredient-aggregator.ts`.
- Functions: `isTrivialIngredient` (:351-353), `isTrivialIngredientKey` (:356-358), the list
  `TRIVIAL_INGREDIENT_NAMES` (:328-344) and `TRIVIAL_KEYS` (:348).
- Today the check is exact set membership of the whole canonical key:

  ```ts
  export function isTrivialIngredient(name: string): boolean {
    return TRIVIAL_KEYS.has(canonicalIngredientKey(name));
  }
  ```

  `canonicalIngredientKey` (:275-285) keeps punctuation. So at de6e64a «Acqua (tiepida)» gives
  `acqu (tiepida)`, «Ghiaccio (cubetti)» gives `ghiacc (cubetti)`, «Acqua (circa)» gives
  `acqu (circa)`. None is in `TRIVIAL_KEYS`.
- Readers of the wrong answer:
  - `aggregateIngredients` :190 (`if (isTrivialIngredientKey(key)) continue;`): the weekly list
    shows a row «Acqua (circa)», in department «Altro».
  - `addRecipeToAdHocShoppingList`, `src/lib/firebase/shopping-adhoc.ts:54-55`: the item is copied
    into `users/{uid}.adHocShoppingRecipes`. After spec 07 the same filter lives in
    `upsertAdHocRecipeGroup` (`src/lib/utils/shopping-state.ts`, created by spec 06).
  - `computePantryDeductions`, `src/lib/utils/pantry-deduction.ts:66`: with a pantry entry «Acqua»
    the end-of-cooking dialog proposes a suggestion row to deduct bottled water.
  - `useShoppingList` pantry availability on ad-hoc items (`useShoppingList.ts:552`, after spec 06
    on `adHocRecipes`): «Forse ce l'hai già: Acqua».
- The form comes from the app itself: the PDF prompt gives «Mele (per cubetti)» as the example
  (`src/app/api/extract-recipes/route.ts:107`), and the parser keeps the parentheses
  (`src/lib/utils/recipe-parser.test.ts:32`).
- What spec 19 already closes, and what it leaves. The v2 key turns every non `[a-z0-9 ]`
  character into a space and drops a parenthesis made only of preparation notes
  (`PREPARATION_NOTE_WORDS` + `isPreparationNote`, applied in `canonicalIngredientKey`: spec 19
  § 4.2). Run on spec 19's code (4.7):
  - Trivial with v2 alone (step 1, whole key): «Acqua (circa)» → `acqu`, «Ghiaccio (cubetti)» →
    `ghiacc`, «Acqua (q.b.)», «Acqua (facoltativa)», «Acqua (tiepida, circa)», «Acqua (a piacere)»
    → `acqu`; «Acqua fredda (circa)» → `acqu fredd`; «Cubetti di ghiaccio (facoltativo)» →
    `cubett di ghiacc`; «Acqua (circa) (fredda)», «ACQUA (CIRCA)», «Ghiaccio (tritato)»; a water
    type alone in parentheses, because the v2 key reads the parenthesis as plain words: «Acqua
    (frizzante)» → `acqu frizzant`, the key of «acqua frizzante» in `TRIVIAL_INGREDIENT_NAMES`, and
    likewise «Acqua (gassata)», «Acqua (naturale)».
  - NOT trivial with v2: notes holding a number or a unit, water qualifiers outside
    `PREPARATION_NOTE_WORDS`, and a water type sharing its parenthesis with an amount — «Acqua
    (circa 200 ml)» → `acqu circ 200 ml`, «Cubetti di ghiaccio (circa 200 g)» → `cubett di ghiacc
    circ 200 g`, «Acqua (del rubinetto)» → `acqu del rubinett`, «Acqua (ghiacciata)» → `acqu
    ghiacciat`, «Acqua (frizzante, circa 200 ml)» → `acqu frizzant circ 200 ml`. This residue is
    what this spec closes.
- Groups saved before the fix keep the item: the copy-time filter never runs again on them.

### 1.2 G4-g4-dirty-ingredient-name-canonical-key-5 — a qualified name falls into «Altro» (severity: medium)

- File: `src/lib/utils/ingredient-departments.ts`, function `classifyIngredientDepartment`
  (:250-273). The dictionary is read by whole key only (:267):

  ```ts
  const fromDictionary = DEPARTMENT_BY_KEY.get(canonicalKey);
  ```

- Concrete cases (run on spec 19's code, 4.7): «Parmigiano Reggiano grattugiato»,
  «Burro morbido», «Zucchero semolato», «Uova medie», «Cipolla bianca», «Farina 00 per dolci»,
  «Spicchio d'aglio», «Scorza di limone», «Foglie di basilico» → `altro`. Their head or their
  complement is in the dictionary.
- On a corpus of 52 invented, realistic names (4.7) only 4 hit the dictionary by whole key under
  spec 19's key; 48 land in «Altro».
- The override written by «Sposta in reparto…» is per spelling: each variant is moved by hand.
- Readers: `buildDepartmentSections` (`src/lib/utils/shopping-departments.ts:60`, `:83`),
  `handleAddCustom` (`src/app/(dashboard)/lista-spesa/page.tsx:90`), `DepartmentSection.tsx:87`
  (hides «Sposta» only on `source === 'pantry'`).

---

## 2. Goal and acceptance criteria

- **AC1** — A name whose parentheses hold only listed words (spec 19's preparation notes and link
  words, `TRIVIAL_PAREN_QUALIFIERS`, numbers, `UNIT_ALIASES` units) is trivial when the name without
  them is in `TRIVIAL_INGREDIENT_NAMES`: «Acqua (circa 200 ml)», «Cubetti di ghiaccio (circa 200
  g)», «Acqua (del rubinetto)», «Acqua (ghiacciata)», «Acqua (circa 1,5 l)», «Acqua (frizzante,
  circa 200 ml)», «Acqua (gassata, circa 200 ml)», «Acqua (naturale, 1 l)». The forms spec 19
  already makes trivial («Acqua (circa)», «Ghiaccio (cubetti)», «Acqua (frizzante)»…) stay
  trivial. Proof: `ingredient-matching.test.ts` «treats "%s" as trivial» (extended table).
- **AC2** — A parenthesis with any word outside the list keeps the name in the list: «Acqua (di
  cocco)», «Acqua (frizzante di marca fenicottero)», «Acqua (per la pasta)», «Acqua (in
  bottiglia)»; so does an unbalanced or nested parenthesis («Acqua (circa 200 ml», «Acqua (circa
  (200 ml))») and a base that is not trivial («Acqua di rose (circa 200 ml)», «Latte (circa 200
  ml)»). Proof: «does not treat "%s" as trivial» (extended).
- **AC3** — The weekly list never shows those trivial forms; «Acqua (di cocco)» stays; the legacy-id
  map of spec 19 skips exactly the rows the aggregator skips. Proof: `ingredient-aggregator.test.ts`
  «drops water and ice written with a number or a unit in parentheses», «legacyShoppingIdsByItemId
  skips the same trivial names as the list», and E2E `e2e/shopping-departments.spec.ts` test 16.
- **AC4** — The end-of-cooking deduction skips «Acqua (circa 200 ml)» even with a pantry «Acqua».
  Proof: `pantry-deduction.test.ts` «skips water written with an amount in parentheses».
- **AC5** — «Voglio preparare questo» never copies «Acqua (circa 200 ml)» or «Cubetti di ghiaccio
  (circa 200 g)» into `users/{uid}.adHocShoppingRecipes`. Proof: E2E test 16, Firestore assertion
  on the new group.
- **AC6** — A group saved before the fix shows no trivial item, counts none, never sends it to
  «Aggiungi alla dispensa» even when it was checked, and its document is not rewritten to remove
  it: the hidden item survives in Firestore after other writes on the group.
  Proof: `shopping-state.test.ts` «hideTrivialAdHocItems …» (3 cases), `useShoppingList.test.tsx`
  «hides trivial items of a saved ad-hoc group and keeps them in the write», E2E test 16.
- **AC7** — A name unknown to the dictionary by whole key takes the department of the longest
  leading run of tokens that is a dictionary key; if none, of the longest leading run of the
  complement after the first «di/del/della…» that is not the first token. `source` is
  `'dictionary'`. Proof: `ingredient-departments.test.ts` «classifies "%s" by its nearest
  dictionary entry» (table).
- **AC8** — `canonicalKey` is always the key of the whole name, so «Sposta in reparto…» writes the
  override under the whole name and never under the matched prefix. Proof: same table asserts
  `canonicalKey`; E2E test 17 (Firestore key of `ingredientDepartmentOverrides`).
- **AC9** — Precedence holds: pantry entry → override by whole key → dictionary whole key → nearest
  entry → `'altro'`. An override written on the prefix key does not spread to longer names. Proof:
  «an override on the whole name beats the nearest entry», «an override on the nearest entry's key
  does not move a longer name», «a matched pantry entry wins over the nearest entry».
- **AC10** — Accepted misses are pinned as behaviour: «Acqua di rose» → bevande, «Pomodori secchi»
  → verdura, «Pasta di mandorle» → cereali, «Salsa di pomodoro» → verdura, «Semi di finocchio» →
  verdura, «Noce di burro» → frutta, «Latte di riso» → latticini. Unknown names stay `'altro'` with `source: 'fallback'` («Bacche di ginepro»,
  «Fenicottero arrosto», `''`). Proof: «pins the accepted misses of the nearest entry», «keeps
  "%s" in altro».
- **AC11** — The nearest entry never reaches merging, pantry matching or the trivial filter: no
  file other than `ingredient-departments.ts` calls `nearestDictionaryDepartment`. Proof: the
  function is not exported through `ingredient-matching.ts`; the guided phase A on the mirror
  (7.1) shows zero rows changing department unless they were in «Altro».
- **AC12** — «Uve» → frutta, by whole key through the new `uve` entry. Proof: table row of test 5
  (red without the entry).

---

## 3. Decisions

Owner (from the series index § 4):
- **D54 (2026-12-10)** — «reparto: un nome non noto prende il reparto della voce più vicina del
  dizionario». Applied as AC7-AC10.
- **D51 (2026-12-10)** — «note tra parentesi nel nome ingrediente: si ignorano SOLO le note di
  preparazione di un elenco chiuso (morbido, fuso, freddo, tritato, a cubetti, a temperatura
  ambiente, circa, facoltativo…); «(pelati)», «(tipo 1)» restano prodotti diversi». Here it
  shapes the trivial rule: a closed list, read only inside parentheses.
- **D7 (2026-12-10)** — every package is fixed, the canonical-key package included.
- **D61 (2026-12-10)** — the 15 real AI calls authorised for guided tests go to specs 01-03: this
  spec makes none (no AI route is involved).
- **D64 (2026-12-10, makes D49 precise)** — the Firebase service key lives only on the owner's
  computer, for the mirror tool: phase A's dump reads it from there, read-only.

Adopted by the planner (the series index § 4, «Adopted by the planner (reversible)»), reversible:
- «"Acqua (circa)"/"Ghiaccio (cubetti)" nascosti come l'acqua (elenco chiuso di note)».

Adopted in this spec, reversible:
- **`TRIVIAL_PAREN_QUALIFIERS` is kept after spec 19's key, with five words** (private to the
  aggregator: `frizzante`, `gassata`, `naturale`, `ghiacciata`, `del rubinetto`), read by the
  trivial rule only. Spec 19's key already makes trivial every parenthesis of preparation notes
  («Acqua (circa)», «Ghiaccio (cubetti)») and a water type alone in parentheses («Acqua
  (frizzante)» → `acqu frizzant`). Exactly what the list adds on top of spec 19, one test row per
  word (§ 6.1 test 1, each red when its word is dropped, run):
  - `del rubinetto` → «Acqua (del rubinetto)» (`acqu del rubinett` under spec 19);
  - `ghiacciata` → «Acqua (ghiacciata)» (`acqu ghiacciat`);
  - `frizzante`, `gassata`, `naturale` → a water type sharing its parenthesis with an amount:
    «Acqua (frizzante, circa 200 ml)», «Acqua (gassata, circa 200 ml)», «Acqua (naturale, 1 l)».
  «Acqua (circa 200 ml)» is not the list's case: numbers and units cover it (next choice), with its
  own test row (red when numbers and units are not accepted). The words stay out of
  `PREPARATION_NOTE_WORDS` because there they would reach the matching key: «frizzante» would merge
  «Vino (frizzante)» with «Vino» and match it to the pantry. The rule reuses spec 19's
  `PREPARATION_NOTE_WORDS` and link words instead of copying them, so the notes live in one list.
  Reason: the series assigns this residue to this spec, and the cost is five words plus a
  function. Spec 19 § 10 already hands this list to spec 20 («its own closed qualifier list for the
  trivial rule, read together with `PREPARATION_NOTE_WORDS`»), and its § 11 keeps
  `NOTE_LINK_WORDS` and `PARENTHESIS` at module level for it.
- **Numbers and the `UNIT_ALIASES` units count as qualifiers inside a parenthesis** («Acqua (circa
  200 ml)»). Reason: an amount is never a product. Spec 19's key keeps them as tokens on purpose
  (a number can name a product: «Farina 00»), so the trivial rule is the only place they are read
  as a note.
- **Unbalanced or nested parentheses are never trivial.** Reason: the safe side keeps the row.
- **Complement rule after «di/del…»** on top of the prefix rule first adopted. Reason: «Spicchio
  d'aglio», «Foglie di basilico», «Scorza di limone», «Rametto di rosmarino» are among the most
  common recipe names and all have the product after «di»; D54 asks for «la voce più vicina», not
  only a prefix. Head first, so «Succo di limone» stays bevande. Cost: pinned misses — from the
  complement «Salsa di pomodoro», «Semi di finocchio» → verdura; from the head «Noce di burro» →
  frutta, «Latte di riso» → latticini, «Pasta di mandorle» → cereali — each fixed with one
  «Sposta».
- **Overrides stay by whole key** (no prefix lookup on overrides). Reason: an override is written
  from one row; widening it silently moves rows the user never touched.
- **`source` stays `'dictionary'` for a nearest-entry answer.** Reason: no reader
  distinguishes the two, `DepartmentSource` is part of a shared contract, «Sposta» must stay.
- **Read-side ad-hoc filter writes nothing.** Hidden items stay in the document; a refresh of the
  group («Già in lista · Aggiorna», spec 07) drops them because the fresh items are filtered.
- **A group whose items are all hidden stays as a group.** Removing a group is the user's action.
- **`isTrivialIngredientKey` is deleted.** At de6e64a its only caller is
  `ingredient-aggregator.ts:190`; spec 19 adds a second one, `legacyShoppingIdsByItemId`
  (spec 19 § 4.2, whose doc says it «skips exactly what aggregateIngredients skips»). Both move to `isTrivialIngredient(c.name)`. A key-only
  check cannot see the parentheses and would silently disagree with the list (the legacy map would
  hold an id for «Acqua (circa 200 ml)» that is no row). No later spec of the series calls
  `isTrivialIngredientKey` (grep on specs 21-34: 0 hits); spec 22's `aggregatePendingNeeds`
  filters through `aggregateIngredients` (spec 22 § 4, spec 23 § 4), so it inherits the
  check by name.
- **Hidden ad-hoc items are inert.** They enter neither the progress count, nor pantry availability,
  nor «Aggiungi alla dispensa» (built from the filtered `adHocRecipes` at
  `ShoppingListContent.tsx:218-222`), nor the `clear-checks` guard: a hidden item checked before
  the fix stays checked in Firestore and is never shown.
- **`uve: 'frutta'` added to the dictionary** (residual plurals under 4 letters, handed over by spec 19 § 10).

Earlier decisions overturned: none touches this spec. (D22 → D46 concerns the recipe form.)
The accepted limit «pesca/pesce share a department» (`doc/guide/pantry-matching.md:171-177`) is
overturned by D53 in spec 19, not here.

---

## 4. The solution

### 4.1 Schema and data

No new field, no migration, no Firestore rule or index. `adHocShoppingRecipes` documents keep the
trivial items saved before the fix; they are hidden on read (lazy, read-only). Overrides keep their
shape and key (`canonicalKey` of the whole name).

### 4.2 Pure module — `src/lib/utils/ingredient-aggregator.ts`

Starting point: the file as spec 19 leaves it (spec 19 § 4.2). The implementer locates by name:
`aggregateIngredients` and its trivial check, `legacyShoppingIdsByItemId`, `PREPARATION_NOTE_WORDS`,
`NOTE_LINK_WORDS`, `PARENTHESIS`, `canonicalIngredientKey`, `TRIVIAL_INGREDIENT_NAMES`, `TRIVIAL_KEYS`,
`isTrivialIngredient`, `isTrivialIngredientKey`, and `UNIT_ALIASES` (declared below the trivial block).

1. In `aggregateIngredients`, the line `if (isTrivialIngredientKey(key)) continue;` (after the
   comment «A filtered item's id may still sit…», kept) becomes:

   ```ts
       // By name, not by key: the note in parentheses is read on the name as written.
       if (isTrivialIngredient(c.name)) continue;
   ```

2. In `legacyShoppingIdsByItemId` (spec 19), the line `if (!key || isTrivialIngredientKey(key))
   continue;` becomes `if (!key || isTrivialIngredient(c.name)) continue;` — same check as
   `aggregateIngredients`, so every key of the map is still the id of a row (its doc comment).

3. Replace the block from the comment «Keys derived once through…» to the end of
   `isTrivialIngredientKey` (`TRIVIAL_KEYS`, `isTrivialIngredient`, `isTrivialIngredientKey`) with
   the code below. `TRIVIAL_INGREDIENT_NAMES` and its doc comment are unchanged. It reads
   `PREPARATION_NOTE_WORDS`, `NOTE_LINK_WORDS` and `PARENTHESIS`, declared above it by spec 19 in
   the same module. Final signature: `isTrivialIngredient(name: string): boolean`.
   `isTrivialIngredientKey` no longer exists.

```ts
/**
 * Extra words a parenthesis after a trivial name may hold, on top of the
 * preparation notes the key already ignores (PREPARATION_NOTE_WORDS):
 * - the two qualifiers recipes use for tap water and iced water
 *   ("Acqua (del rubinetto)", "Acqua (ghiacciata)");
 * - the water types of TRIVIAL_INGREDIENT_NAMES, needed only next to an amount
 *   ("Acqua (frizzante, circa 200 ml)"): alone, "Acqua (frizzante)" already has
 *   the key of "acqua frizzante".
 * Amounts ("Acqua (circa 200 ml)") are numbers and UNIT_ALIASES units, not this list.
 * CLOSED list, read ONLY by isTrivialIngredient: it hides water and ice, it never
 * merges rows nor matches the pantry. NEVER a product word — a parenthesis counts
 * only when every word in it is listed, so "Acqua (di cocco)" stays in the list.
 */
const TRIVIAL_PAREN_QUALIFIERS: readonly string[] = [
  'frizzante', 'gassata', 'naturale', 'ghiacciata', 'del rubinetto',
];

// Keys derived once through the same normalisation as everything else, so the
// readable list above never has to be written in stemmed form.
const TRIVIAL_KEYS = new Set(TRIVIAL_INGREDIENT_NAMES.map(name => canonicalIngredientKey(name)));

// Built on first use: UNIT_ALIASES is declared further down this module, and a
// const read before its declaration throws at load.
let trivialQualifierTokens: ReadonlySet<string> | null = null;

function getTrivialQualifierTokens(): ReadonlySet<string> {
  if (!trivialQualifierTokens) {
    const phrases = [
      ...PREPARATION_NOTE_WORDS,
      ...NOTE_LINK_WORDS,
      ...TRIVIAL_PAREN_QUALIFIERS,
      ...Object.keys(UNIT_ALIASES),
    ];
    trivialQualifierTokens = new Set(
      phrases.flatMap(phrase => canonicalIngredientKey(phrase).split(' ').filter(Boolean))
    );
  }
  return trivialQualifierTokens;
}

/** True when every word of a parenthesis is a note, a listed qualifier, a number or a unit. */
function isTrivialQualifierNote(note: string): boolean {
  const qualifiers = getTrivialQualifierTokens();
  const tokens = canonicalIngredientKey(note).split(' ').filter(Boolean);
  return tokens.length > 0 && tokens.every(token => qualifiers.has(token) || /^\d+$/.test(token));
}

/**
 * True when the ingredient is something nobody shops for (tap water, ice).
 *
 * Two checks, both against the closed TRIVIAL_INGREDIENT_NAMES:
 * 1. the canonical key of the whole name (preparation notes already dropped);
 * 2. the name without its parentheses, but only when every parenthesis holds
 *    nothing but notes, TRIVIAL_PAREN_QUALIFIERS, numbers and units. Read on the
 *    name as written: the key no longer shows where the parentheses were.
 * An unbalanced or nested parenthesis is never trivial (the row stays: safe side).
 */
export function isTrivialIngredient(name: string): boolean {
  if (TRIVIAL_KEYS.has(canonicalIngredientKey(name))) return true;
  if (!name.includes('(')) return false;

  let onlyQualifiers = true;
  const withoutNotes = name.replace(PARENTHESIS, (_parenthesis, note: string) => {
    if (!isTrivialQualifierNote(note)) onlyQualifiers = false;
    return ' ';
  });
  if (!onlyQualifiers || /[()]/.test(withoutNotes)) return false;
  return TRIVIAL_KEYS.has(canonicalIngredientKey(withoutNotes));
}
```

Notes:
- The token split relies on the v2 contract (`canonicalIngredientKey` returns only `[a-z0-9 ]`
  tokens, spec 19's doc comment). «Acqua (circa 1,5 l)» → note tokens `circ`, `1`, `5`, `l`.
- What the function does in the edge cases (all run, 4.7): link words alone («Acqua (per)») are
  trivial — harmless, the base is water; «Acqua (in bottiglia)» is not (`bottigl` unlisted);
  «Acqua (circa (200 ml))» is not (after the inner parenthesis is removed a `(` is left);
  «Acqua (circa 200 ml» is not (no balanced parenthesis, step 1 key `acqu circ 200 ml`).
- `PARENTHESIS` is spec 19's global regex; `String.prototype.replace` resets its `lastIndex`, so
  sharing it with `canonicalIngredientKey` is safe.
- The aggregator header comment («TRIVIAL INGREDIENTS … are dropped here») is unchanged.

### 4.3 `src/lib/utils/ingredient-matching.ts`

Remove `isTrivialIngredientKey` from the import (:7 at de6e64a) and from
the re-export block (:41 at de6e64a). Nothing else. `isTrivialIngredient` stays re-exported (contract listed in `pantry-matching.md:27-28`).

### 4.4 Pure module — `src/lib/utils/ingredient-departments.ts`

Starting point: the file as spec 19 leaves it (dictionary edits of spec 19 § 4.4: `pesca`,
`grano` added; `arance`, `salsicce`, `fiocco d'avena` removed; collision comment rewritten). Line
numbers are de6e64a; after spec 19 they shift by a few lines: locate by name.

1. Module header (:5-15): the chain gets five links:

   ```ts
    * 1. the matched pantry entry's categoryId (via ingredient-matching.ts);
    * 2. the user's manual override (users/{uid}.ingredientDepartmentOverrides);
    * 3. this curated static dictionary, by whole key;
    * 4. the nearest dictionary entry (nearestDictionaryDepartment);
    * 5. 'altro' fallback.
   ```

2. Dictionary, «Frutta» block (:73): `uva: 'frutta',` is followed by
   `uve: 'frutta', // under 4 letters a word is not stemmed: the plural needs its own entry`.

3. `classifyIngredientDepartment` doc comment (:242-249) becomes:

   ```ts
   /**
    * Precedence chain:
    * 1. categoryId of the matched pantry entry (only if a known slug — an
    *    unknown slug on the pantry doc does NOT classify and the chain continues);
    * 2. user override (ignored if it points to a slug that is no longer known);
    * 3. static dictionary, by whole key;
    * 4. nearest dictionary entry (nearestDictionaryDepartment) — department only;
    * 5. 'altro' fallback.
    *
    * canonicalKey is ALWAYS the key of the whole name, whichever link answered:
    * it is the key "Sposta in reparto…" writes the override under.
    */
   ```

4. In the body, :267 becomes:

   ```ts
     const fromDictionary =
       DEPARTMENT_BY_KEY.get(canonicalKey) ?? nearestDictionaryDepartment(canonicalKey);
   ```

   Signature unchanged: `classifyIngredientDepartment(name: string, pantryItems: PantryItem[],
   overrides: Record<string, string>): DepartmentClassification`.

5. New code at the end of the file:

```ts
// "di" and its articled forms, written readable and keyed like everything else
// ("della" → "dell"). They introduce the complement of a name: "Spicchio d'aglio".
const COMPLEMENT_CONNECTOR_KEYS = new Set(
  ['di', 'del', 'dello', 'della', 'dei', 'degli', 'delle'].map(word =>
    canonicalIngredientKey(word)
  )
);

/** Longest run of leading tokens that is a dictionary key, or null. */
function departmentOfLongestPrefix(tokens: readonly string[]): string | null {
  for (let length = tokens.length; length > 0; length--) {
    const department = DEPARTMENT_BY_KEY.get(tokens.slice(0, length).join(' '));
    if (department) return department;
  }
  return null;
}

/**
 * Department of the dictionary entry nearest to a name the dictionary does not
 * know by its whole key. Two tries, in order:
 * 1. the longest run of LEADING tokens that is a dictionary key
 *    ("Parmigiano Reggiano grattugiato" → "parmigiano reggiano");
 * 2. the same on the complement after the first "di"/"del…" that is not the
 *    first token ("Spicchio d'aglio" → "aglio", "Scorza di limone" → "limone").
 *
 * DEPARTMENT ONLY. A wrong department is visible on the list and fixed with one
 * "Sposta in reparto…"; a wrong merge, pantry match or trivial filter would hide
 * something to buy. So this never enters canonicalIngredientKey,
 * aggregateIngredients, matchIngredientToPantry or isTrivialIngredient, and
 * overrides stay by whole key. The department can still be copied into the
 * category of a NEW pantry entry ("Aggiungi alla dispensa"): there it is fixed
 * by editing the entry. Known, accepted misses are pinned in
 * ingredient-departments.test.ts ("Acqua di rose" → bevande, "Noce di burro" → frutta…).
 *
 * @param canonicalKey - canonicalIngredientKey() of the whole name
 * @returns a dictionary department slug, or null when nothing is near
 */
export function nearestDictionaryDepartment(canonicalKey: string): string | null {
  const tokens = canonicalKey.split(' ').filter(Boolean);
  const fromHead = departmentOfLongestPrefix(tokens);
  if (fromHead) return fromHead;

  const connector = tokens.findIndex(
    (token, index) => index > 0 && COMPLEMENT_CONNECTOR_KEYS.has(token)
  );
  return connector < 0 ? null : departmentOfLongestPrefix(tokens.slice(connector + 1));
}
```

- `''` gives no tokens → `null` → `'altro'` (and spec 18 already hides «Sposta» on `''`).
- Exported for tests only; nothing outside this file calls it (AC11).

### 4.5 Pure module — `src/lib/utils/shopping-state.ts` (created by spec 06, extended by spec 07)

Add (it reuses the `isTrivialIngredient` import spec 07 puts there):

```ts
/**
 * Read-side twin of the copy-time trivial filter (upsertAdHocRecipeGroup): a group
 * saved before a trivial form was recognised ("Acqua (circa)") still carries the
 * item. It is hidden from every view, count and pantry check — never deleted:
 * nothing is written, and refreshing the group drops it for good.
 * Returns the same array (and the same group objects) when nothing is hidden,
 * so memoised consumers keep their identity.
 */
export function hideTrivialAdHocItems(groups: AdHocShoppingRecipe[]): AdHocShoppingRecipe[] {
  let hidden = false;
  const visible = groups.map(group => {
    const items = group.items.filter(item => !isTrivialIngredient(item.name));
    if (items.length === group.items.length) return group;
    hidden = true;
    return { ...group, items };
  });
  return hidden ? visible : groups;
}
```

### 4.6 Hook — `src/lib/hooks/useShoppingList.ts`

At the line spec 06 writes as `const adHocRecipes = adHocQuery.data ?? EMPTY_AD_HOC;` (spec 06,
§4, «inside the hook»):

```ts
// Groups saved before a trivial form was recognised still hold it: hidden on read,
// never written away (the per-item writes run on the server list, not on this one).
const adHocRecipes = useMemo(
  () => hideTrivialAdHocItems(adHocQuery.data ?? EMPTY_AD_HOC),
  [adHocQuery.data]
);
```

Import `hideTrivialAdHocItems` from `@/lib/utils/shopping-state`. Every consumer of
`adHocRecipes` inside the hook (pantry availability, progress, «Per reparto» rows, the
`clear-checks` guard) and outside it (`ShoppingListContent.tsx:218-222` builds the «Aggiungi alla
dispensa» entries from the `adHocRecipes` prop) now sees the filtered groups. So a hidden item
checked before the fix never reaches the pantry batch and never triggers `clear-checks`; it stays
checked in Firestore, invisible. The writes keep going through
`mutateAdHocShoppingList(userId, mutate)` (spec 06), whose `mutate` runs on the list read in the
transaction: hidden items survive. No other hook changes.

### 4.7 What was run in the planning session, and the outcome

Run on 2026-12-10 (the runner is not in the repo). It loads the code spec 19 leaves (the real v2 key
with `PREPARATION_NOTE_WORDS`, `STEM_EXCEPTIONS`, `legacyShoppingIdsByItemId`, spec 19's dictionary),
falling back to the repo at de6e64a for the other modules, patches in memory exactly the code of
4.2-4.4 and loads 4.5 as a module of its own. It transpiles with the repo's `typescript` (ES2017
target, `tsconfig.json:3`). One baseline run, then one run per mutation of § 6. Outcome:
- Baseline: **all assertions passed** — 8 names newly trivial (AC1), 12 regression names trivial
  (among them «Acqua (frizzante)», «Acqua (gassata)», «Acqua (naturale)», trivial by spec 19's key
  alone), `Acqua (per)` trivial, 8 non-trivial names (AC2); the aggregator drops «Acqua (circa 200 ml)» and
  «Cubetti di ghiaccio (circa 200 g)» and keeps «Acqua (di cocco)»; `legacyShoppingIdsByItemId`
  holds only the `Farina` row id; 13 nearest-entry rows with `source: 'dictionary'` and the
  whole-name `canonicalKey` (AC7, AC8, AC12); 7 pinned misses and 5 `altro` names (AC10); override
  and pantry precedence (AC9); `hideTrivialAdHocItems` hides a checked legacy item, keeps the
  untouched group's identity, returns the same array when nothing is hidden, does not mutate its
  input; `isTrivialIngredientKey` is gone from the matching module.
- mutation `no-step2` (spec 19's rule alone) → 12 failures (all eight new names, `Acqua
  (per)`, aggregator, legacy map, hide); `no-units` → 9 (the six names with an amount, aggregator,
  legacy map, hide); `drop-del_rubinetto`, `drop-ghiacciata`, `drop-frizzante`, `drop-gassata`,
  `drop-naturale` (one word out of `TRIVIAL_PAREN_QUALIFIERS`) → 1 each, the row of that word
  («Acqua (del rubinetto)», «Acqua (ghiacciata)», «Acqua (frizzante, circa 200 ml)», «Acqua
  (gassata, circa 200 ml)», «Acqua (naturale, 1 l)»); `some` → 3;
  `no-unbalanced` → 1 («Acqua (circa (200 ml))»); `key-only` (aggregator) → 1; `legacy-key-only`
  → 1; `no-uve` → 1; `no-nearest` → 20; `shortest-first` → 1 («Pomodori pelati a pezzi» →
  verdura); `complement-first` → 15 («Succo di limone» → frutta among them); `no-complement` → 5.
- Corpus of 52 invented names under spec 19's key: whole-key hits 4, nearest entry 47, «Altro» 1
  («Bacche di ginepro»). Without this spec «Altro» holds 48 of them.
- Key literal for the E2E: `canonicalIngredientKey('Parmigiano ornitorinco')` = `parmigian
  ornitorinc` on spec 19's code.
- `npx jest src/lib/utils/ingredient-departments.test.ts` on the repo at de6e64a: 20/20 green. It
  pins `'ingrediente inventato'` and `'ingrediente mai visto'` → `altro`: both stay `altro` with
  the nearest entry (run: `fallback`).

### 4.8 Components, pages, routes

None changes. Indirect readers, re-measured, not edited:
- `buildDepartmentSections` (`shopping-departments.ts:59-100`): rows get the nearest department
  through `classifyIngredientDepartment`; `canonicalKey` and `source` unchanged in meaning.
- `DepartmentSection.tsx:87`: «Sposta» shows on nearest-entry rows (source `'dictionary'`).
- `MoveToDepartmentSheet.tsx:43`: marks the nearest department as current (it reads the section).
- `lista-spesa/page.tsx` `handleAddCustom` (through spec 19's `customItemDepartmentOverride`): writes the
  override under the whole key; custom
  items get a nearest department too (they are never filtered, still not trivial-filtered).
- `AdHocRecipeGroup.tsx:40-44`: counts on the filtered `group.items`.
- `ShoppingListContent.tsx:218-222`: «Aggiungi alla dispensa» entries from the filtered groups.
- `upsertAdHocRecipeGroup` (spec 07), `computePantryDeductions` (`pantry-deduction.ts:66`) and
  `cookable-recipes.ts` (spec 10, read by `CookableSuggestions`): call `isTrivialIngredient`, they
  gain the new rule unchanged.
- Later reader, not a contract this spec uses: `buildPantryDraftRows` → `buildCreationRow` (spec
  21, after this one, spec 21 § 4): a new pantry entry takes
  `classifyIngredientDepartment(...).departmentId` as its `categoryId`. After this spec that can be
  a nearest-entry department, accepted misses included («Pasta di mandorle» → cereali). The row
  then becomes `source: 'pantry'` and «Sposta» disappears (`DepartmentSection.tsx:87`); the user
  fixes it by editing the pantry entry. Stated in the `nearestDictionaryDepartment` doc comment and
  in the guide (§ 9); no code change here.
- `useAdHocGroupStatus` (spec 07): presence only, unaffected.

---

## 5. Constraints and traps

- **A non-match is the safe failure** (`pantry-matching.md:32-38`). Here this means the nearest
  entry is confined to the department and never enters `matchIngredientToPantry`,
  `aggregateIngredients` or `isTrivialIngredient`; the trivial rule hides only when EVERY word of
  every parenthesis is listed and the remaining name is already trivial.
- **The trivial list is closed** (`pantry-matching.md:73-79`, comment `ingredient-aggregator.ts:
  319-327`). Here this means `TRIVIAL_INGREDIENT_NAMES` is not touched; the qualifier list is
  closed too and holds no product word. «Acqua di rose (circa)» stays in the list.
- **Custom items are never filtered** (`pantry-matching.md:78`, CLAUDE.md «Pantry matching»). Here
  this means `hideTrivialAdHocItems` runs on ad-hoc groups only, never on `customItems`; a custom
  «Acqua (circa 200 ml)» stays and gets department bevande via the nearest entry (a custom «Acqua
  (circa)» already has key `acqu`, a whole dictionary entry).
- **`PantryItem.aliases` and overrides are persisted keys** (CLAUDE.md «Pantry matching»,
  `pantry-matching.md:53-62`). Here this means `canonicalKey` returned by the classification stays
  the whole-name key; nothing in this spec writes a key.
- **`PANTRY_CATEGORIES` is the single taxonomy** (CLAUDE.md). Here this means the nearest entry
  returns only dictionary values, already guarded by «every value is a known PANTRY_CATEGORIES
  slug» (`ingredient-departments.test.ts:51-55`).
- **Dependency direction matching → aggregator only** (`ingredient-aggregator.ts:247-249`). Here
  this means `TRIVIAL_PAREN_QUALIFIERS` lives in the aggregator, next to spec 19's
  `PREPARATION_NOTE_WORDS`, and `shopping-state.ts` imports `isTrivialIngredient` from
  `ingredient-matching`.
- **Module-load order.** `UNIT_ALIASES` is declared below the trivial block (:376 at de6e64a); reading it at load throws (TDZ). Here this means the qualifier token set
  is built lazily on first call. `PREPARATION_NOTE_WORDS` and `NOTE_LINK_WORDS` are declared above
  it and need no laziness.
- **ES2017 target** (`tsconfig.json:3`). Here this means no `\p{L}` and no `??=`; the code uses
  neither.
- **Never persist `undefined`** (CLAUDE.md «Firebase»). Here this means the read filter writes
  nothing at all; it returns new objects only in memory.
- **Both shopping views render from the same arrays** (AGENTS.md:416). Here this means the filter
  is applied once, in the hook, upstream of both views — never inside one component.
- **Series labels stay out of the code** (series rule). Here this means test names describe
  behaviour («keeps "%s" in altro»), never «D54» or a defect id.
- **Spec 19 changes the key literals.** Here this means every test computes expected keys with
  `canonicalIngredientKey(...)`, except the E2E Firestore key, written as the v2 literal and
  checked against the real function in the same session (6.3).

---

## 6. Tests

### 6.1 Jest, pure

`src/lib/utils/ingredient-matching.test.ts`, `describe('isTrivialIngredient')` (:51-63):
Every test of the new trivial rule uses names spec 19 leaves non-trivial (measured, 4.7); names
spec 19 already makes trivial appear only as regression rows, with no mutation claimed.

1. Extend «treats "%s" as trivial» with the new rows 'Acqua (circa 200 ml)', 'Cubetti di ghiaccio
   (circa 200 g)', 'Acqua (del rubinetto)', 'Acqua (ghiacciata)', 'Acqua (circa 1,5 l)', 'Acqua
   (frizzante, circa 200 ml)', 'Acqua (gassata, circa 200 ml)', 'Acqua (naturale, 1 l)'. Red if:
   step 2 of `isTrivialIngredient` is removed (all eight); numbers and units are not accepted (the
   six rows with an amount, 'Acqua (circa 200 ml)' first among them); one word is dropped from
   `TRIVIAL_PAREN_QUALIFIERS` (its own row: `del rubinetto` → 'Acqua (del rubinetto)', `ghiacciata`
   → 'Acqua (ghiacciata)', `frizzante` → 'Acqua (frizzante, circa 200 ml)', `gassata` → 'Acqua
   (gassata, circa 200 ml)', `naturale` → 'Acqua (naturale, 1 l)'; run: 1 failure each).
   Regression rows in the same table, green before and after this spec: 'Acqua (circa)',
   'Ghiaccio (cubetti)', 'Acqua (q.b.)', 'Acqua fredda (circa)', 'Acqua (tiepida, circa)', 'Acqua
   (facoltativa)', 'Cubetti di ghiaccio (facoltativo)', 'Acqua (circa) (fredda)', 'ACQUA (CIRCA)',
   'Acqua (frizzante)', 'Acqua (gassata)', 'Acqua (naturale)'.
2. Extend «does not treat "%s" as trivial» with: 'Acqua (frizzante di marca fenicottero)', 'Acqua
   (per la pasta)', 'Acqua (in bottiglia)', 'Acqua di rose (circa 200 ml)', 'Latte (circa 200 ml)',
   'Acqua (circa 200 ml', 'Acqua (circa (200 ml))'. Red if: `every` becomes `some` (rows 1-3, run:
   3 failures); the remaining name is not checked against `TRIVIAL_KEYS` (rows 4-5); the `/[()]/`
   check is removed (row 7, run: 1 failure).

`src/lib/utils/ingredient-aggregator.test.ts`, `describe('aggregateIngredients trivial-ingredient
filter')` (:144-171):
3. «drops water and ice written with a number or a unit in parentheses» — contributions 'Acqua
   (circa 200 ml)' 200 ml, 'Cubetti di ghiaccio (circa 200 g)' 1, 'Acqua (di cocco)' 1 l, 'Farina'
   500 g → names `['Acqua (di cocco)', 'Farina']`. Red if the aggregator keeps a key-only check
   (`TRIVIAL_KEYS.has(key)` inlined; run: 1 failure).
3b. «legacyShoppingIdsByItemId skips the same trivial names as the list» (spec 19's describe) —
   contributions 'Acqua (circa 200 ml)' 200 ml, 'Farina' 500 g → the map has exactly the keys of
   `aggregateIngredients(...)` ids, one entry. Red if `legacyShoppingIdsByItemId` keeps a key-only
   check (run: 1 failure, the map holds `k2-acqu-circ-200-ml`, which is no row).

`src/lib/utils/pantry-deduction.test.ts`, next to «skips trivial ingredients…» (:76-80):
4. «skips water written with an amount in parentheses» — `computePantryDeductions([ingredient('Acqua
   (circa 200 ml)', '200 ml')], 4, 4, [pantryItem({ name: 'Acqua', qty: 6, unit: 'L' })])` → `[]`.
   Red if step 2 of `isTrivialIngredient` is removed (run in the planning session: one
   `suggestion` row with candidate «Acqua»).

`src/lib/utils/ingredient-departments.test.ts`, new `describe('classifyIngredientDepartment —
nearest dictionary entry')`:
5. «classifies "%s" by its nearest dictionary entry» — table `[name, department]`:
   'Parmigiano Reggiano grattugiato' latticini, 'Burro morbido' latticini, 'Uova medie' latticini,
   'Cipolla bianca' verdura, 'Farina 00 per dolci' cereali, 'Pomodori pelati a pezzi'
   condimenti, "Spicchio d'aglio" verdura, 'Scorza di limone' frutta, 'Foglie di basilico' spezie,
   'Succo di limone' bevande, 'Parmigiano ornitorinco' latticini, 'Acqua (circa 200 ml)' bevande,
   'Uve' frutta. Each row asserts `departmentId`, `source === 'dictionary'` and `canonicalKey ===
   canonicalIngredientKey(name)`. Every row but 'Uve' goes through the nearest entry (its whole key
   is no dictionary key, run); 'Uve' proves only the new `uve` entry (whole key). Red if: the
   nearest call in `classifyIngredientDepartment` is removed (every row but 'Uve' → altro); the
   shortest prefix is tried first ('Pomodori pelati a pezzi' → verdura); the complement is tried
   before the head ('Succo di limone' → frutta); the complement rule is removed ("Spicchio
   d'aglio", 'Scorza di limone', 'Foglie di basilico' → altro); `canonicalKey` is the matched
   prefix's key; the `uve` entry is removed ('Uve' → altro).
6. «pins the accepted misses of the nearest entry» — 'Acqua di rose' bevande, 'Pomodori secchi'
   verdura, 'Pasta di mandorle' cereali, 'Salsa di pomodoro' verdura, 'Semi di finocchio' verdura,
   'Noce di burro' frutta, 'Latte di riso' latticini. Red if the rule changes (any extension or
   narrowing shows up here first: this is the purpose); removing the complement rule turns the
   two complement rows red (run).
7. «keeps "%s" in altro» — 'Bacche di ginepro', 'Fenicottero arrosto', '' → `{ departmentId:
   'altro', source: 'fallback' }`. Red if the nearest entry matches a token by prefix of
   letters instead of whole tokens, or returns a default department instead of `null`.
8. «an override on the whole name beats the nearest entry» — overrides `{ [key('Parmigiano
   grattugiato')]: 'spezie' }` → spezie, source override. Red if the nearest entry is consulted
   before overrides.
9. «an override on the nearest entry's key does not move a longer name» — overrides `{
   [key('parmigiano')]: 'spezie' }`, name 'Parmigiano grattugiato' → latticini. Red if overrides
   are looked up by prefix.
10. «a matched pantry entry wins over the nearest entry» — pantry 'Burro morbido' in `surgelati`
    → surgelati, source pantry. Red if the chain order is broken.

`src/lib/utils/shopping-state.test.ts` (spec 06 file), new `describe('hideTrivialAdHocItems')`:
11. «hides trivial items of a saved group» — group with 'Acqua (circa 200 ml)' (checked: true) and
    'Farina fenicottero' → items `['Farina fenicottero']`. Red if the filter is removed, or if
    step 2 of `isTrivialIngredient` is removed (run: the item stays).
12. «returns the same array when nothing is hidden» — `toBe(input)`. Red if it always maps (new
    identity every render).
13. «keeps untouched groups and does not mutate the input» — second group `toBe` the original;
    input group still has 2 items. Red if it filters in place.

`src/lib/utils/shopping-departments.test.ts`:
14. «files plan and ad-hoc rows under the nearest department» — plan item 'Parmigiano
    ornitorinco', ad-hoc item 'Scorza di limone' → sections latticini and frutta, rows carry
    `source: 'dictionary'` and the whole-name `canonicalKey`. Red if `buildDepartmentSections`
    bypasses `classifyIngredientDepartment` or the nearest call is removed.

### 6.2 renderHook — `src/lib/hooks/useShoppingList.test.tsx` (spec 06 file, its mocks)

15. «hides trivial items of a saved ad-hoc group and keeps them in the write» — mocked
    `getAdHocShoppingList` resolves `[{ id: 'g1', recipeId: 'r1', recipeTitle: 'Crema
    ornitorinco', addedAt: 0, items: [{ id: 'w1', name: 'Acqua (circa 200 ml)', quantity: '200
    ml', checked: true }, { id: 'f1', name: 'Farina fenicottero', quantity: '500 g', checked:
    false }] }]`. Assert `result.current.adHocRecipes[0].items` ids `['f1']`,
    `result.current.progress` equals `{ checked: 0, total: 1 }` (the plan is empty in the mock),
    and `mutateAdHocShoppingList` not called after the queries settle. Then `toggleAdHocItem('g1',
    'f1')`; take the `mutate` callback passed to `mutateAdHocShoppingList`, apply it to the server
    list above: the result still holds item `w1`, and `f1` is checked. Red if the `useMemo`
    wrapper is removed (`w1` visible, progress `{ checked: 1, total: 2 }`); or if the op is built
    from the filtered list (`w1` lost from the write).

### 6.3 E2E — `e2e/shopping-departments.spec.ts` (new file, its own throwaway user)

Seed (Admin, `e2e/support/backend.ts`): `createTestUser('reparti')`; `seedRecipe` «Torta
fenicottero», servings 2, ingredients `Acqua (circa 200 ml)` 200 ml, `Cubetti di ghiaccio (circa
200 g)` 1, `Acqua (di cocco)` 100 ml, `Parmigiano ornitorinco` 50 g; `seedPlanWithMondayLunch`
servings 2; `seedAdHocGroup` (spec 07) `{ id: 'g-legacy', recipeId: 'r-legacy', recipeTitle: 'Crema
ornitorinco', items: [{ id: 'w1', name: 'Acqua (del rubinetto)', quantity: '200 ml', checked: false
}, { id: 'f1', name: 'Farina fenicottero', quantity: '500 g', checked: false }] }`. All three water
and ice names are non-trivial under spec 19 alone (4.7). Every Firestore assertion uses
`expect.poll`.

16. «should keep parenthesised water and ice off the list and out of saved groups» — `/lista-spesa`:
    checkbox `/Acqua \(di cocco\)/` visible; checkbox `/Acqua \(circa 200 ml\)/` count 0; checkbox
    `/Cubetti di ghiaccio/` count 0; checkbox `/Acqua \(del rubinetto\)/` count 0. Click checkbox
    `/Farina fenicottero/` → poll `users/{uid}`: group `g-legacy` item `f1` checked, item `w1`
    still present. Then the recipe detail → «Voglio preparare questo» → poll
    `users/{uid}.adHocShoppingRecipes`: the group of the seeded recipe has names exactly `['Acqua
    (di cocco)', 'Parmigiano ornitorinco']`. Red if: step 2 is missing (the plan rows show, the
    copied group holds the water and the ice, the legacy item shows); the read filter is missing
    (`/Acqua \(del rubinetto\)/` visible); the read filter writes (`w1` gone).
17. «should move a nearest-entry row under its whole name» — `/lista-spesa` (department view is the
    default): click «Sposta Parmigiano ornitorinco in un altro reparto» → «Spezie» → poll
    `users/{uid}.ingredientDepartmentOverrides`: exactly one key, `'parmigian ornitorinc'`, value
    `spezie`; no key `'parmigian'`. Red if `canonicalKey` is the prefix key, or if «Sposta» is
    hidden on nearest-entry rows (button not found). The literal is the v2 key; in the session,
    before writing it, run `canonicalIngredientKey('Parmigiano ornitorinco')` once with Jest
    (one-line expectation in test 5's file) and use its output.

No route is touched: no HTTP-status test.

---

## 7. Guided verification

Fixtures are invented (decoy words *fenicottero*, *ornitorinco*), written by a throwaway script in
`e2e/scratch/`, on the emulators (`npm run emulators`, `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true npm
run dev`). One phase per message; expected outcome stated first; every check on Firestore.

### 7.1 Phases

- **A — Invarianza (mirror).** Load the mirror (`node e2e/mirror-dump.mjs`, read-only, on the
  owner's computer-only Firebase key, D64; then `e2e/mirror-load.mjs`). A throwaway script reads
  every recipe ingredient name, every ad-hoc item name, every custom item name, the pantry and the overrides, and classifies each name with
  the real chain. The old chain is derived from the outcome, not from a stub
  (`classifyIngredientDepartment` calls the module's own binding of `nearestDictionaryDepartment`,
  so replacing the export has no effect): when `source === 'dictionary'` and
  `DEPARTMENT_BY_KEY.has(canonicalKey)` is false, the old department was `altro`; every other
  outcome is the old one. Expected: **every name whose department differs from the old chain had
  `altro` before** (asserted); 0 names change between pantry/override sources; every name trivial
  now and not under spec 19's rule (`TRIVIAL_KEYS.has(canonicalIngredientKey(name))`) has, after
  removing its parentheses, a key in `TRIVIAL_KEYS` (`acqu…`, `ghiacc…`, `cubett di ghiacc`;
  asserted). The record keeps counts only (names moved out of «Altro», names still in «Altro»,
  names newly trivial), never a name.
- **B — Cambio di contesto.** Expected, same fixtures and script as C: (1) «Per ricetta» and «Per
  reparto» hide the same names (no «Acqua (circa 200 ml)», no «Cubetti di ghiaccio (circa 200 g)»,
  no «Acqua (del rubinetto)» in either view); (2) a custom item «Acqua (circa 200 ml)» added through
  the sheet is shown (custom items are never filtered) and sits in «Bevande» in «Per reparto»; (3) on
  the next week (no plan) the legacy group still shows 1 item and «0/1».
- **C — Comportamento nuovo (fixtures).** Seed user `collaudo-reparti` with the recipe «Torta
  fenicottero» (`Acqua (circa 200 ml)`, `Cubetti di ghiaccio (circa 200 g)`, `Acqua (di cocco)`,
  `Parmigiano ornitorinco`, `Spicchio d'aglio`, `Scorza di limone`, `Pasta di mandorle`), planned
  Monday lunch for 2, plus the legacy group «Crema ornitorinco» (`Acqua (del rubinetto)`, `Farina
  fenicottero`). Expected, by script on the emulators and a headless browser:
  1. the plan list has 5 rows; no «Acqua (circa 200 ml)», no «Cubetti di ghiaccio (circa 200 g)»;
  2. «Per reparto»: Parmigiano ornitorinco in Latticini, Spicchio d'aglio in Verdura, Scorza di
     limone in Frutta, Pasta di mandorle in Cereali (accepted miss), Acqua (di cocco) in Bevande;
  3. the legacy group shows 1 item; after checking «Farina fenicottero» the document still holds
     `Acqua (del rubinetto)`;
  4. «Già in lista · Aggiorna» on «Crema ornitorinco»'s recipe (seeded with the same ingredients)
     → the refreshed group no longer holds `Acqua (del rubinetto)`;
  5. «Sposta» on «Pasta di mandorle» → «Frutta»: the override key is the whole-name key.
- **D — Sotto la UI.** Expected, Admin SDK reads: opening the list in both views leaves the
  `updateTime` of `users/{uid}` unchanged (the read filter writes nothing) and the legacy group with
  its 2 stored items; after C3 the group has `Farina fenicottero` checked and `Acqua (del rubinetto)`
  still stored; after C5 `ingredientDepartmentOverrides` has exactly one key,
  `canonicalIngredientKey('Pasta di mandorle')` computed in node (`past di mandorl`), and no key
  `past`.
- **E — Casi negativi.** Expected: (1) names that must NOT be hidden stay — «Acqua (di cocco)» on the
  plan list and in the group copied by «Voglio preparare questo»; (2) an override on a shorter key
  does not spread: with `{ parmigian: 'spezie' }` written by the script, «Parmigiano ornitorinco»
  stays in «Latticini» (the entry is removed after the check); (3) the intruder's `readStatusAs` on
  `users/<fixture uid>` → 403, the owner's → 200.
- **F — Giro guidato** (after the owner's go). Windows opened by the agent with
  `MSYS_NO_PATHCONV=1 node scripts/collaudo-finestre.mjs --email=<fixture> --password=<fixture>
  --url=/lista-spesa --width=390`; credentials never dictated. Items, one per message:
  1. Phone, «Per reparto»: the five rows sit in the departments listed in C.2; the bug would be a
     row in «Altro» or a missing «Sposta» icon.
  2. Phone, «Per ricetta»: the «Crema ornitorinco» group shows one item and «0/1»; the bug would
     be a visible «Acqua (del rubinetto)» or a count of 2.
  Not covered by the tour: dark mode (no style change), desktop layout (no layout change).
- **G — Ripristino.** Delete the fixtures and the throwaway script, delete `e2e/scratch/mirror/`,
  `--chiudi` the windows, `node ~/.claude/processi-collaudo.mjs` at zero.

### 7.2 Expected record line

«Department nearest entry + trivial notes: mirror invariance 0 changes outside Altro (N names out
of Altro, M left), fixtures C1-C5 green, tour 2/2» — counts filled in by the session.

---

## 8. Rollout

- Firestore rules and indexes: none.
- Environment variables: none.
- Order: client-only; ships with the PR. It needs specs 06, 07, 18 and 19 merged first (it edits
  `shopping-state.ts`, the hook as spec 06 leaves it, and relies on the v2 key).
- Owner steps:
  - Look at the guided tour (phase F) — expected: both items as described.
  - After deploy, on the phone, open «Lista della spesa» «Per reparto» for the current week —
    expected: «Altro» holds only names with no dictionary word in them; no water or ice row whose
    parentheses hold only an amount or a note.
- Measure that closes: phase A on the mirror — 0 department changes outside «Altro», and the
  share of rows in «Altro» falls (counts recorded).

---

## 9. Documentation

Net delta per document; the session measures each file before and after.

| Document | Change | Net chars |
|---|---|---|
| `doc/guide/pantry-matching.md` | «Trivial ingredients» (:73-79), starting from the text specs 18 and 19 leave (18 already names `upsertAdHocRecipeGroup` as the copy-time filter and replaces spec 15's nameless-rows sentence with the blank-name one; 19 adds one sentence on preparation notes; all stay): new sentences: the parenthesis rule of the trivial filter (spec 19's preparation notes, `TRIVIAL_PAREN_QUALIFIERS` — tap and iced water, water types next to an amount —, numbers and units; every word listed; unbalanced or nested = not trivial; read only by the trivial filter, never by the key), «hidden on read in saved ad-hoc groups (`hideTrivialAdHocItems`), never written away, never counted, never sent to the pantry batch» | +600 (added sentences only; nothing removed) |
| `doc/guide/pantry-matching.md` | «Department classification» chain (:146-156); no earlier spec of the series edits these lines (06 and 07 edit «Override writes», :179-182): link 4 «Fallback» becomes link 5, new link 4 «Nearest dictionary entry» (`nearestDictionaryDepartment`: longest leading run, then the complement after «di»; department only; overrides by whole key; `canonicalKey` whole name; accepted misses pinned in `ingredient-departments.test.ts`; the department can be copied into the category of a new pantry entry by «Aggiungi alla dispensa», where it is fixed by editing the entry) | +740 (+760 / −20) |
| `doc/guide/pantry-matching.md` | «Out of scope, by decision» (:184-193), starting from the text specs 06 and 10 leave (06 rewrites the :188 reason, 10 the `CookableSuggestions` clause): the closing clause gains «an override applied to longer names of the same product» | +90 |
| `CLAUDE.md`, outside the two capped blocks | Project Overview (:34): «curated dictionary → "Altro"» becomes «curated dictionary, then its nearest entry → "Altro"» (+24). «Pantry matching» department bullet (:146; no earlier spec of the series rewrites it — 10 and 16 add bullets, 18 and 19 rewrite the alias-key bullet :142): «→ curated dictionary → `'altro'` fallback» becomes «→ curated dictionary (whole key) → nearest dictionary entry (department only; overrides stay by whole key) → `'altro'` fallback» (+86) | +110 (≤ 450) |
| `CLAUDE.md` «Recent Changes» | This spec's dated entry REPLACES the one standing (the block keeps one entry; the replaced one lives in `git log`), about 420 characters: «Departments and trivial notes: a name the dictionary does not know by its whole key takes the department of its nearest entry (`nearestDictionaryDepartment`: longest leading run, then the complement after «di»), overrides stay by whole key; water and ice with an amount or a tap/iced/water-type qualifier in parentheses are trivial, and saved ad-hoc groups hide them on read without rewriting» | new entry − replaced entry |
| `CLAUDE.md` «Guided tests closed» | One line added, «- **<session date> — Department nearest entry + trivial notes**: mirror 0 changes outside Altro, fixtures C1-C5 green, tour 2/2» (the session writes its measured outcome in this shape); the oldest of the eight lines removed (its full record is already in `doc/guide/guided-testing.md`), so the block keeps 8 | ≈ 0 |
| `AGENTS.md` | No row added, none rewritten: the «Shopping List — Derived View» aggregation bullet (:405), as spec 19 leaves it, describes the key and merging and stays true; the trivial rule and the nearest entry live in the domain guide | 0 |
| `doc/guide/guided-testing.md` | Record of the closed guided test (phases A-G, counts only) | +450 |
| `WORKFLOW.md` § 3 | The `Browser tests:` line as the previous spec of the series leaves it: only the test count (+2: tests 16, 17) and the measured wall time change | ±10 |
| `Draft Release Temp.md` | Improvements: «Shopping list "Per reparto": items with an adjective or written as "spicchio d'aglio", "foglie di basilico" now land in the right department instead of "Altro"»; Bug Fixes: «Water and ice written with an amount or a note, such as "Acqua (circa 200 ml)" or "Acqua (del rubinetto)", no longer appear on the shopping list or in the pantry deduction» | +430 |
| Code comments | 4.2, 4.4, 4.5, 4.6 as written | — |
| README, SETUP, DESIGN | No change (no setup, no visual change) | 0 |

---

## 10. Out of scope

- The v2 key, `STEM_EXCEPTIONS`, `pesca`/`grano` entries, removal of `arance`/`salsicce`/`fiocco
  d'avena`, the `'pesche' → 'pesce'` test row and the «Stem collisions» guide section → **spec 19**.
- Empty-key guards (`if (!key) continue`, «Sposta» hidden on `''`) → **spec 18**;
  `setDepartmentOverride` rejecting `''` → **spec 07**.
- D51 inside the main key (whether «Burro (morbido)» merges with «Burro» in list and pantry) →
  **spec 19**.
- An override that also applies to longer names of the same product → **next planning session,
  shopping list area**.
- «Aggiungi alla dispensa» creating pantry entries in `altro` (they then drag the ingredient into
  «Altro»), G1-shopping-7 → **spec 21** (pantry-stock-transactions, spec 21 § 1.4).
- An ad-hoc group left with no visible items (persisted `items: []`, shown as «0/0») → **spec 23**
  (pantry-allocation-list, «Nessun ingrediente da comprare»). A legacy group whose only items are
  hidden by this spec's read filter reaches the same rendering path with `items: []` after the
  filter, so spec 23's rendering covers it.
- Closing ad-hoc groups when the recipe is cooked → **spec 22** (cooking-target-cooked-marks).
- Blue tints of the departments (D37) → **next planning session, redesign**.
- Cleaning trivial items out of saved ad-hoc documents: never (read filter is the design).

---

## 11. Contracts and files

Contracts created:
- `nearestDictionaryDepartment(canonicalKey: string): string | null` —
  `src/lib/utils/ingredient-departments.ts` (exported for tests; no caller outside the file).
- `hideTrivialAdHocItems(groups: AdHocShoppingRecipe[]): AdHocShoppingRecipe[]` —
  `src/lib/utils/shopping-state.ts`.
- `TRIVIAL_PAREN_QUALIFIERS: readonly string[]` — new here, module-private in
  `ingredient-aggregator.ts` (not exported, so not a shared contract), the list spec 19 § 10
  assigns to this spec: limited to the residue spec 19's key leaves (`del rubinetto`, `ghiacciata`; `frizzante`,
  `gassata`, `naturale` next to an amount), read together with spec 19's `PREPARATION_NOTE_WORDS`,
  `NOTE_LINK_WORDS`, numbers and units by `isTrivialIngredient` only. Spec 19's key and
  `PREPARATION_NOTE_WORDS` are unchanged.

Contracts changed (explicit):
- `isTrivialIngredient(name: string): boolean` — signature unchanged; semantics widened by the
  parenthesis rule. Every caller gains it (`aggregateIngredients`, `legacyShoppingIdsByItemId`,
  `upsertAdHocRecipeGroup`, `computePantryDeductions`, `cookable-recipes.ts` of spec 10).
- `isTrivialIngredientKey(key: string): boolean` — **removed** from `ingredient-aggregator.ts` and
  from the re-export of `ingredient-matching.ts`. Not a shared contract of the series. Its
  callers in the series are `aggregateIngredients` (de6e64a) and `legacyShoppingIdsByItemId`
  (spec 19); both move to `isTrivialIngredient(c.name)` here. No later spec calls it (grep on
  specs 21-34: 0 hits); spec 22's `aggregatePendingNeeds` filters through
  `aggregateIngredients` and inherits the check by name.
- `classifyIngredientDepartment` (shared contract: unchanged, `canonicalKey` = the v2 key of the
  whole name) — signature unchanged, `canonicalKey` unchanged; `source: 'dictionary'` now also
  covers a nearest-entry answer.

Contracts used:
- `canonicalIngredientKey(name: string): string` v2, `PREPARATION_NOTE_WORDS: readonly string[]`,
  the module-private `NOTE_LINK_WORDS` and `PARENTHESIS`, `legacyShoppingIdsByItemId(contributions)`
  — spec 19.
- `classifyIngredientDepartment(name, pantryItems, overrides): DepartmentClassification` — today
  (`ingredient-departments.ts:250`), dictionary as spec 19 leaves it.
- `setDepartmentOverride` rejecting `''` — spec 07 (kept green by spec 18).
- `cookable-recipes.ts` calling `isTrivialIngredient` — spec 10 (indirect reader, unchanged here).
- `upsertAdHocRecipeGroup`, `seedAdHocGroup`, `useAdHocGroupStatus` — spec 07.
- `mutateAdHocShoppingList(userId, mutate)`, the module `shopping-state.ts`, `useShoppingList`'s
  `adHocRecipes`, `useShoppingList.test.tsx` — spec 06.
- `UNIT_ALIASES` — today (`ingredient-aggregator.ts:376`, exported; spec 16 keeps its name, export
  and type).
- `createTestUser`, `signIn`, `seedRecipe`, `seedPlanWithMondayLunch`, `db` —
  `e2e/support/backend.ts` (today).

Files touched:
- `src/lib/utils/ingredient-aggregator.ts`, `src/lib/utils/ingredient-aggregator.test.ts`
- `src/lib/utils/ingredient-matching.ts`, `src/lib/utils/ingredient-matching.test.ts`
- `src/lib/utils/ingredient-departments.ts`, `src/lib/utils/ingredient-departments.test.ts`
- `src/lib/utils/shopping-state.ts`, `src/lib/utils/shopping-state.test.ts`
- `src/lib/utils/shopping-departments.test.ts`, `src/lib/utils/pantry-deduction.test.ts`
- `src/lib/hooks/useShoppingList.ts`, `src/lib/hooks/useShoppingList.test.tsx`
- `e2e/shopping-departments.spec.ts` (new)
- `doc/guide/pantry-matching.md`, `doc/guide/guided-testing.md`, `CLAUDE.md`, `WORKFLOW.md` (§ 3
  line), `Draft Release Temp.md`

---

## 12. Size and model

- Size: **S** (two pure functions, one hook line, tests, one small E2E file).
- Model: **Opus 5.5 · medium**. Reason: it changes the behaviour of shared contracts used across
  the series (`classifyIngredientDepartment`, `isTrivialIngredient`) and edits files created by
  specs 06/07 on top of the v2 key of spec 19; the rubric sends a shared contract to Opus even when
  small. Nothing calls for high: no migration, no security, no performance risk.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **S**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/20-department-fallback-trivial-notes.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/20-department-fallback-trivial-notes.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 20 nella tabella dell'indice passano a «implemented <data>»
```
