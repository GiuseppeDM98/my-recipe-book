# 19 — Canonical ingredient key v2 with frozen v1 dual read

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 06, 07, 10, 11, 12, 15, 16, 18 · **Size**: L · **Model**: Opus 5.5 · medium

> Second of the three canonical-key specs (18 guards, 19 the key, 20 the department fallback). Line numbers:
> commit de6e64a, 2026-12-10. Builds on specs 06 (per-item list ops), 07 (`setDepartmentOverride`, ad-hoc carry-over),
> 10 (`seedPantryItem` aliases), 11 (`ingredientNameInContext`), 12 (`deletedMeals`), 18 (`ingredient-key-v1.ts`).

## 1. The problem today

All five defects sit on `canonicalIngredientKey` (`src/lib/utils/ingredient-aggregator.ts:275-285`) and its stemmer
`singularizeWord` (`:295-317`). The key groups the list (`:186-191`), matches the pantry (`ingredient-matching.ts:86-92`),
looks up the dictionary (`ingredient-departments.ts:267`) and, via `toSlug` (`:256-262`), names every plan row (`:228`).
Alias keys, override keys and list ids are persisted.

### G1-pantry-4 — pesca/pesce, grana/grano share a key (with G6-g6-jest-tests-pin-known-bugs-2)
- Where: `singularizeWord` `:301-302` (`-che` → `c`) and `:312-314` (last vowel dropped).
- Today (run): Pesca, Pesche, Pesce, Pesci → `pesc`; Grana, Grano → `gran`; Polpa, Polpo → `polp`. Pantry «Pesche
  1 kg», plan «Pesce 500 g»: `'exact'` match (`ingredient-matching.ts:89-92`), `in-pantry` (`:285-287`): the fish is
  parked in «Hai già in casa» and not bought; «Termina cottura» proposes «Pesce → Pesche» preselected
  (`pantry-deduction.ts:72-101`). Both in one plan: ONE row «500 g + 1 kg». `ingredient-departments.test.ts:86` pins
  `['pesche','pesce']` as known behaviour and `:75-77` forbids a `pesca`/`grano` entry: the test pins the bug.
- Severity: **high** (audit: medium).

### G1-pantry-5 — -cchio/-cchi and -cia/-ce do not merge
- Where: `singularizeWord` `:301-308`: `finocchio` takes the `-io` branch (→ `finocch`), `finocchi` the `chi` branch
  (→ `finocc`); `salsiccia` → `salsicci`, `salsicce` → `salsicc`.
- Today (run): same split for pistacchio, radicchio, arancia, coscia, focaccia. Pantry «Salsiccia», recipe «Salsicce»:
  no match, no suggestion (equal token count discarded, `:133`); two list rows for finocchio/finocchi. The dictionary
  patches only `arance`/`salsicce` (`:71`, `:90`); finocchi, pistacchi, cosce fall into «Altro».
- Severity: **medium** (safe failure, but duplicates and missed matches).

### G3-g3-persisted-canonical-key-formats-4 — two keys, one row id
- Where: `aggregateIngredients` `:228` and `toSlug` `:256-262`, which drops punctuation the key kept.
- Today: «Olio E.V.O.» (`oli e.v.o.`) and «olio evo» are two rows with id `oli-evo`; same for «sale q.b.»/«sale qb».
  `toggleItem` (`useShoppingList.ts:604-608`) checks both; `ShoppingSection.tsx:85` gets duplicate React keys.
- Severity: **medium**.

### G4-g4-dirty-ingredient-name-canonical-key-1 — parentheses and punctuation in the key
- Where: `canonicalIngredientKey` `:275-285` strips only diacritics, case and spaces.
- Today (run): «Burro (morbido)» → `burr (morbido)`: separate row, «Altro» instead of «Latticini», no pantry match.
  Same for «Mele (per cubetti)» (the extraction prompt's own example, `extract-recipes/route.ts:107`), «Uova*», «Sale.»,
  «Pomodori pelati;». «Acqua (tiepida)» escapes the trivial filter (`:348-353`).
- Severity: **high**.

### G4-g4-dirty-ingredient-name-canonical-key-3 — elision and typographic apostrophes
- Today (run): «olio extravergine d'oliva», «… d’oliva», «… di oliva» are three keys and three rows; the elided ones
  miss the dictionary (`:150`) and suggest nothing to each other; the `'` and `’` forms share one id. «Fiocchi d’avena»
  misses `fiocco d'avena` (`:138`). Stopword `'d'` (`ingredient-matching.ts:65`) is dead.
- Severity: **medium**.

---

## 2. Goal and acceptance criteria

The live key becomes version 2 under the same name and signature. Stored v1 aliases, overrides and list ids keep
working through a lazy read of the frozen v1 key. No batch migration, no new persisted field.

- **AC1** — Pesce/Pesci → `pesce`, Pesca/Pesche → `pesca`, Grana → `grana`, Grano/Grani → `grano`, Polpa → `polpa`,
  Polpo/Polpi → `polpo`. Fish and peaches are two rows, never a match nor a suggestion of each other; «pesche» is in
  «Frutta», «grano» in «Cereali e farine». Proof: § 6.1 golden and «keeps different products apart»; § 6.2 «keeps
  fish and peaches on two rows», «does not match fish against peaches», department rows; E2E «should keep the fish…».
- **AC2** — finocchio/finocchi, pistacchio/-i, radicchio/-i, salsiccia/-e, arancia/-e, coscia/cosce, focaccia/-e,
  goccia/-e, buccia/-e share a key; ciliegia/-e, camicia/-e, acacia/-e keep sharing theirs. Proof: § 6.1.
- **AC3** — Punctuation separates, dots vanish: «Olio E.V.O.» = «olio evo», «Sale q.b.» = «sale qb», «Uova*» = «uova»,
  «Sale.» = «sale», «Pomodori pelati;» = «pomodori pelati». Proof: § 6.1.
- **AC4** (D52) — `’ ‘ ʼ ` ´` count as `'`; «d'» reads «di »: the three «olio d'oliva» spellings share `oli di oliv`.
  Proof: § 6.1; § 6.2 department rows.
- **AC5** (D51) — A parenthesis made only of `PREPARATION_NOTE_WORDS` (plus linking words) is ignored; any other
  stays as tokens («Pomodori (pelati)», «Farina (tipo 1)», «Latte (di cocco)», «Pane (grattugiato)» keep their
  identity); «Acqua (tiepida)» is trivial. Proof: § 6.1 «ignores only closed-list preparation notes…», § 6.2.
- **AC6** — Output only `[a-z0-9]` tokens joined by one space (`''` when nothing is left). Row id
  `shoppingItemId(key)` = `'k2-'` + key with hyphens: injective, no shared id or React key. Proof: § 6.1, § 6.2.
- **AC7** — Safety property on the corpus (dictionary keys and their generated plurals, golden, same/different
  lists, mirror names): `V1(X) === v2(Y)` ⇒ `v2(X) === v2(Y)`; no v2 key of the corpus is in `V1_AMBIGUOUS_KEYS`.
  Outside the corpus a bare «Pesco» (`pesc`) or «Gran» (`gran`) yields an ambiguous key, so a stored v1 `pesc`/`gran`
  alias or override is read on it as a v2 key; such names are absent from the dictionary and the corpus, and the
  mirror measurement (§ 7) checks the real names. Proof: § 6.1 «never lets a stored v1 key name a different
  ingredient» and «lists no v2 key among the ambiguous v1 keys».
- **AC8** — Aliases: exact v2 → alias v2 → alias equal to the v1 key of the name (`'alias'`) → suggestions; a v1 alias
  on `pesc`/`gran`/`polp` only heads the suggestions. On a merged row the name is the row's displayed name (its first
  contribution), so a v1 alias saved on another spelling of that row is not read (accepted limit, § 4.3). Writes are
  v2 (call sites unchanged). Proof: § 6.2 matching;
  E2E «should ask again about an old ambiguous alias…» (`aliases` becomes `['pesc','pesce']`).
- **AC9** — Overrides: v2 key first, then the v1 key of the displayed name unless ambiguous (same merged-row limit
  as AC8); writes under v2, v1 entries stay inert. Proof: § 6.2 departments («reads an old override only under the
  old key of the name it is given»); E2E «should move a row under its current key…».
- **AC10** — A row is checked when its `k2-` id is stored or ALL its v1 ids are; re-included when its `k2-` id or ANY
  v1 id is. Checking writes the `k2-` id; unchecking first writes the `k2-` id of a sibling that would lose its mark,
  then removes the row's own id and v1 ids. Nothing is written on load. Proof: § 6.2 `shopping-list-ids.test.ts`;
  § 6.3; E2E.
- **AC11** — Dictionary: `pesca`, `grano` added; `arance`, `salsicce`, `fiocco d'avena` removed; `gocce di cioccolato`
  → `goccia di cioccolato`; no two entries share a key. Proof: § 6.2 «declares every key once».
- **AC12** — A custom item whose name has no key («—») writes no override. Proof: § 6.2 `shopping-departments.test.ts`.
- **AC13** — Stopword `'d'` removed; «olio di oliva» suggests «Olio extravergine d'oliva». Proof: § 6.2.
- **AC14** — Invariance: every Jest file green except the lines rewritten in § 6.2; the frozen v1 block untouched;
  `plan-shopping.spec.ts` green with `['k2-farin']`; `shopping-companions.spec.ts` green unchanged. Proof: § 6.5, phase A.
- **AC15** — The stem-collision limit is gone from the guide and the dictionary comment. Proof: phase C step 7
  (two greps: today 2 and 4 hits, after 0 and 0).

---

## 3. Decisions

Owner (the series index § 4):
- **D7** — «si correggono TUTTI i 27 pacchetti»: -cchio/-cia ship in the same v2 as pesca/pesce.
- **D51** — «note tra parentesi nel nome ingrediente: si ignorano SOLO le note di preparazione di un
  elenco chiuso (morbido, fuso, freddo, tritato, a cubetti, a temperatura ambiente, circa, facoltativo…);
  «(pelati)», «(tipo 1)» restano prodotti diversi». Here: `PREPARATION_NOTE_WORDS` inside the key.
- **D52** — «"d'oliva" = "di oliva": stessa voce». Here: the `d'` → `di ` rewrite.
- **D53** — pesca/pesce, grana/grano: «Sì, separali». It reverses the accepted limit of
  `doc/guide/pantry-matching.md:171-177` (2026-09-16) and brings G6-g6-jest-tests-pin-known-bugs-2 back in.
  The owner accepted that an alias already confirmed on these words comes back once as «è lo stesso?».
- **D59** — «Sì, corrette anche le vecchie»: merged rows (finocchio + finocchi) also merge on
  plans saved before the release. The legacy invariant stays on scaling only (CLAUDE.md «Family plan»).
- **D64** (2026-12-10, makes D49 precise) — the Vercel service key is revoked; the owner keeps a separate key only on
  their own computer for the mirror. Here: the mirror measurement of § 7 runs `mirror-dump` on that key, read-only.
- Adopted by the planner (the series index § 4, «Adopted by the planner (reversible)»): «riga fusa nella settimana del rilascio →
  spuntata solo se lo erano tutte le parti».

Adopted earlier in the planning session (reversible), applied here: same name and signature; bare v2 keys stored (no prefix),
safe by AC7; ASCII class after diacritic removal (`tsconfig.json:3` ES2017, no `\p{L}`); `k2-` list ids; legacy ids
in memory, no `ShoppingItem` field; ambiguous v1 alias → first suggestion, ambiguous v1 override ignored; the frozen v1
lives forever; stopword `'d'` removed.

Adopted in this spec (reversible):
1. **The closed note list** (26 words, § 4.2), following D51's examples and D43 («nel nome resta solo ciò che
   cambia il prodotto da comprare»). Left out because they change what you buy: `pelati`, `tipo`,
   `grattugiato` (pangrattato), `a pezzi`, `a fette`, `spremuto`; size and ripeness notes too («Uova (grandi)»,
   «Cipolla (piccola)», «Pomodori (maturi)»): the size of eggs is what you buy, so these stay tokens — own row,
   «Altro» until spec 20's nearest-entry fallback (`uov grand`, run). `tritato`, `cubetti` stay: the owner named them.
2. **A name made only of a note keeps it** («(facoltativo)» → `facoltativ`): no row vanishes.
3. **`[cg]hio`** rather than `cchio`: every Italian `-chio` pairs with `-chi`.
4. **The `-cia` rule also takes `-cie`/`-gie` after a consonant**: «salsiccie» (misspelt) lands with «salsicce»;
   without it the planning-session run broke AC7.
5. **`STEM_EXCEPTIONS` is a `Map`**: an object would answer `'constructor'` with a function.
6. **Ambiguity is whole-key only**: a stored `pesc spad` is read normally.
7. **Sibling rescue on uncheck, written first**: «Pesce» and «Pesche» sharing stored `pesc` — one tap never clears
   two rows. The sibling's `k2-` id is written before the shared v1 id is removed (spec 06 rolls back only the
   failed op; § 5 lists both single-failure outcomes): a failed remove leaves every mark in place.
8. **One `set-pantry-included` op per id**: spec 06's op carries one id; its contract stays.
9. **The hook exposes effective sets**: `checkedIds`/`pantryIncludedIds` keep their types; no component changes.
10. **New `ingredient-key.test.ts`** holds the v2 golden; spec 18's tripwire block «live ingredient key is still v1»
    is deleted. The frozen block stays in `ingredient-key-v1.test.ts`.
11. **`customItemDepartmentOverride`** in `shopping-departments.ts`, so the page guard is unit-tested.
12. **`ß æ œ ø`** become separators: no such ingredient in the dictionary.
13. **Every dot is removed, also between digits or after an abbreviation**: «1.5 kg farina» → `15 kg farin`,
    «Olio E.V.O.Bio» → `oli evob` (run). Such names are rare and the outcome is a separate row, the safe failure;
    a digits-only rule would not merge «E.V.O.» with «evo».
14. **Merged rows read v1 aliases and overrides through their displayed name only** (the first contribution, as
    `aggregateIngredients` names the row today, `:209-214`). Run: rows [«Salsicce», «Salsiccia»] with override
    `{salsicci: 'surgelati'}` → `carne` from the dictionary; in the reverse order → `surgelati`. The v1 datum of
    another spelling comes back once as a suggestion or as the dictionary department; the owner re-confirms it under
    v2 and it holds from then on. Reason: no contract change, no extra field through the hook and classifiers, and
    the failure is the safe one.

Reversed earlier: `pantry-matching.md:171-177` «accepted, documented limit» and `ingredient-departments.ts:37-49`
(2026-09-16), by D53; the audit note «non cambiare canonicalIngredientKey» (it assumed no dual read); the planning session's
open question on notes in parentheses, answered by D51.

---

## 4. The solution

### 4.1 Schema and data
No new field, no rule, no index, no migration. The persisted formats and how each is read after this spec:

| Format | Written after this spec | Read |
|---|---|---|
| `pantry_items/{id}.aliases[]` | v2 key (write sites unchanged) | v2; then the v1 key of the name, ambiguous → suggestion only |
| `users/{uid}.ingredientDepartmentOverrides` | v2 key (spec 07 write) | v2; then v1 unless ambiguous |
| `meal_plans/{id}.shoppingCheckedIds`, `.shoppingPantryIncludedIds`, localStorage `shopping_list:{uid}:{week}` | `k2-` ids only | `k2-` id; else v1 ids of the row's contributions (ALL for checked, ANY for included) |
| Ad-hoc items (`users/{uid}.adHocShoppingRecipes`) | UUID ids, unchanged | key computed in memory only (spec 07 `carryOverAdHocItems`, spec 18 blank filter) |

Leftover v1 entries stay inert forever. No new persisted value; `legacyIdsByItemId` never reaches Firestore.

### 4.2 `src/lib/utils/ingredient-aggregator.ts`
Import added: `import { canonicalIngredientKeyV1, toSlugV1 } from '@/lib/utils/ingredient-key-v1';` (no cycle:
the v1 file imports nothing). `aggregateIngredients` keeps spec 18's `if (!key) continue;` and changes
`id: toSlug(key)` (`:228`) to `id: shoppingItemId(key)`. `toSlug` (`:252-262`) is deleted. Spec 18's WARNING becomes «a persisted format … any change is a new version:
freeze this one, add its golden test, read both». The block `:252-317` (from the doc comment of `toSlug` to the end of `singularizeWord`) is replaced, whole,
by the code below — written, type-checked and run in the planning session (§ 4.8):

```ts
/**
 * Id of a plan row on the shopping list: 'k2-' + the canonical key, spaces as hyphens.
 *
 * Injective: a key holds only [a-z0-9] tokens joined by single spaces, so two
 * different keys never share an id (the v1 slug dropped punctuation and did:
 * "Olio E.V.O." and "olio evo" were two rows with one id). The prefix keeps these
 * ids apart from the v1 slugs still stored on older plans (see
 * legacyShoppingIdsByItemId) and from the UUIDs of custom and ad-hoc items.
 *
 * WARNING: persisted in shoppingCheckedIds / shoppingPantryIncludedIds (and their
 * localStorage copy). A change needs a new prefix and a legacy read, like this one.
 */
export function shoppingItemId(key: string): string {
  return `k2-${key.replace(/ /g, '-')}`;
}

/**
 * For each plan row id, the v1 ids its contributions had before the v2 key — what a
 * plan saved earlier may still hold in shoppingCheckedIds / shoppingPantryIncludedIds.
 * Computed in memory on every read, never persisted. Skips exactly what
 * aggregateIngredients skips, so every key of the map is the id of a row.
 */
export function legacyShoppingIdsByItemId(
  contributions: IngredientContribution[]
): Map<string, string[]> {
  const byId = new Map<string, string[]>();
  for (const c of contributions) {
    const key = canonicalIngredientKey(c.name);
    if (!key || isTrivialIngredientKey(key)) continue;
    const legacyId = toSlugV1(canonicalIngredientKeyV1(c.name));
    if (!legacyId) continue;
    const id = shoppingItemId(key);
    const legacyIds = byId.get(id);
    if (!legacyIds) byId.set(id, [legacyId]);
    else if (!legacyIds.includes(legacyId)) legacyIds.push(legacyId);
  }
  return byId;
}

/**
 * Words with two unrelated meanings that the stemmer would collapse onto one key
 * (pesca the fruit / pesce the fish …). Each keeps a whole-word lemma ending in a
 * vowel, which no regular stem does: no word of the test corpus produces an
 * ambiguous v1 key ('pesc', 'gran', 'polp') in v2. CLOSED table, pinned on that
 * corpus by ingredient-key.test.ts.
 */
const STEM_EXCEPTIONS: ReadonlyMap<string, string> = new Map([
  ['pesca', 'pesca'], ['pesche', 'pesca'],
  ['pesce', 'pesce'], ['pesci', 'pesce'],
  ['grana', 'grana'], ['grane', 'grana'],
  ['grano', 'grano'], ['grani', 'grano'],
  ['polpa', 'polpa'], ['polpe', 'polpa'],
  ['polpo', 'polpo'], ['polpi', 'polpo'],
]);

/**
 * Preparation notes the key ignores when they fill a whole parenthesis:
 * "Burro (morbido)" is "Burro", "Mele (a cubetti)" is "Mele". Anything else inside
 * a parenthesis stays part of the name: "Pomodori (pelati)", "Farina (tipo 1)",
 * "Acqua (di cocco)" keep their identity. Written readable; compared after the
 * same stemming as everything else, so gender and number don't matter.
 * CLOSED list: every word added here merges shopping rows and creates automatic
 * pantry matches ("Hai già in casa"). Never add a word that changes the product.
 */
export const PREPARATION_NOTE_WORDS: readonly string[] = [
  // temperature and texture
  'morbido', 'ammorbidito', 'fuso', 'sciolto', 'freddo', 'caldo', 'tiepido', 'bollente',
  'temperatura', 'ambiente',
  // work done at home on the same product
  'tritato', 'cubetti', 'dadini', 'sbattuto', 'setacciato', 'sgocciolato', 'lavato', 'mondato',
  // amount and optionality
  'circa', 'facoltativo', 'opzionale', 'qb', 'quanto', 'basta', 'piacere', 'abbondante',
];

// Linking words allowed between notes ("a temperatura ambiente", "per cubetti").
// Never a note on their own: "(a)" or "(per)" stays in the name.
const NOTE_LINK_WORDS: ReadonlySet<string> = new Set(['a', 'al', 'ed', 'e', 'o', 'per', 'in', 'ben', 'molto']);

const NOTE_STEMS: ReadonlySet<string> = new Set(PREPARATION_NOTE_WORDS.map(word => singularizeWord(word)));

const PARENTHESIS = /\(([^()]*)\)/g;

function isPreparationNote(inner: string): boolean {
  const words = inner.replace(/[^a-z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
  const isNote = (word: string) => NOTE_STEMS.has(singularizeWord(word));
  return words.some(isNote) && words.every(word => isNote(word) || NOTE_LINK_WORDS.has(word));
}

/** Diacritics, case, typographic apostrophes, dots and the elision d' → "di ". */
function normalizeIngredientText(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // strip diacritics (à → a, é → e …)
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc`\u00b4]/g, "'") // ’ ‘ ʼ ` ´ → '
    .replace(/\./g, '') // "e.v.o." → "evo", "q.b." → "qb", "Sale." → "sale"
    .replace(/(^|[^a-z0-9])d'\s*/g, '$1di '); // "d'oliva" → "di oliva"
}

function keyFromText(text: string): string {
  return text
    .replace(/[^a-z0-9\s]/g, ' ') // ASCII class on purpose: target ES2017, no \p{L}
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(word => STEM_EXCEPTIONS.get(word) ?? singularizeWord(word))
    .join(' ');
}

/**
 * Builds the canonical key of an ingredient name (version 2): accent-insensitive,
 * tolerant of regular Italian singular/plural forms, blind to punctuation, to the
 * apostrophe's shape and to preparation notes in parentheses. The output holds only
 * [a-z0-9] tokens joined by single spaces; '' for a name with nothing in it.
 *
 * Each word is stemmed independently, so multi-word names keep their distinguishing
 * tokens ("pomodori pelati" never collapses onto "pomodori"). The display name is
 * preserved separately by the caller.
 *
 * WARNING: a persisted format. PantryItem.aliases and the department overrides store
 * its output; plan shopping ids derive from it (shoppingItemId). Data written before
 * this version is read through the FROZEN v1 (ingredient-key-v1.ts). Any change is a
 * new version: freeze this one, add its golden test, read both.
 */
export function canonicalIngredientKey(name: string): string {
  const text = normalizeIngredientText(name);
  const withoutNotes = keyFromText(
    text.replace(PARENTHESIS, (_group, inner: string) => (isPreparationNote(inner) ? ' ' : ` ${inner} `))
  );
  // A name made only of a note ("(facoltativo)") keeps it rather than vanish.
  return withoutNotes || keyFromText(text);
}

/**
 * Reduces a single Italian word to a singular/plural-agnostic stem.
 *
 * Conservative by design — it handles the regular masculine (-o/-i), feminine
 * (-a/-e), velar (-co/-chi, -ga/-ghe, -cchio/-cchi), -cia/-ce after a consonant
 * and -io patterns that cover most kitchen ingredients, and leaves anything it
 * cannot confidently normalise untouched so unrelated words are not merged.
 */
export function singularizeWord(word: string): string {
  if (word.length < 4) return word;
  let stem = word;

  if (/[cg]hio$/.test(stem)) {
    // finocchio/finocchi, radicchio/radicchi: drop the singular's -hio like the plural's -hi.
    stem = stem.slice(0, -3);
  } else if (/[^aeiou][cg]i[ae]$/.test(stem)) {
    // salsiccia/salsicce, arancia/arance: after a consonant the i is only spelling.
    // After a vowel it stays (ciliegia/ciliegie, camicia/camicie keep merging on -i).
    stem = stem.slice(0, -2);
  } else if (/(chi|che)$/.test(stem)) {
    // Velar plurals insert an "h" (fungo→funghi). Back to the base consonant.
    stem = stem.slice(0, -3) + 'c';
  } else if (/(ghi|ghe)$/.test(stem)) {
    stem = stem.slice(0, -3) + 'g';
  } else if (stem.endsWith('io')) {
    // -io singulars share the plural's stem (olio/oli, aglio/agli).
    stem = stem.slice(0, -2) + 'i';
  }

  // Drop a single trailing vowel so regular -o/-i and -a/-e pairs collapse to
  // the same stem (pomodoro/pomodori → "pomodor", mela/mele → "mel").
  if (stem.length >= 4 && /[aeiou]$/.test(stem)) {
    stem = stem.slice(0, -1);
  }

  return stem;
}
```

Cases the code settles by itself (run): nested or unclosed parentheses keep their content as tokens — «Burro
(morbido (a temperatura ambiente))» and «Burro (morbido» → `burr morbid`, a separate row (one regex pass reads only
an innermost closed pair, here the note, which goes; the leftover symbols become spaces); «Sale_fino» → `sal fin` (`_` is outside the class).

Order inside the file matters: `NOTE_STEMS` is built at load with the hoisted `singularizeWord`, and
`TRIVIAL_KEYS` (`:348`) is built after this block. Final signatures: `canonicalIngredientKey(name: string): string`
(unchanged), `singularizeWord(word: string): string` (unchanged), new `shoppingItemId(key: string): string`,
`legacyShoppingIdsByItemId(contributions: IngredientContribution[]): Map<string, string[]>`,
`PREPARATION_NOTE_WORDS: readonly string[]`. `isTrivialIngredient`/`isTrivialIngredientKey` unchanged: they
follow the key («Acqua (tiepida)» becomes trivial, «Acqua (di cocco)» stays).

### 4.3 `src/lib/utils/ingredient-matching.ts`
- Import `canonicalIngredientKeyV1, V1_AMBIGUOUS_KEYS` from `./ingredient-key-v1`.
- `STOPWORD_TOKENS` (`:63-69`): remove `'d'` (`:65`).
- The module doc (`:22-28`) is unchanged. Contract exports (`:36-44`) unchanged; signature
  `matchIngredientToPantry(name: string, pantryItems: PantryItem[]): PantryMatch` unchanged. The doc gains a
  «LEGACY ALIASES» paragraph; after the v2 alias check (`:94-97`) the body ends with:

```ts
  const suggestions = findSuggestions(key, pantryItems);
  const legacyKey = canonicalIngredientKeyV1(name);
  if (legacyKey && legacyKey !== key) {
    const legacyAlias = pickHighestStock(pantryItems.filter(item => (item.aliases ?? []).includes(legacyKey)));
    if (legacyAlias && !V1_AMBIGUOUS_KEYS.has(legacyKey)) return { item: legacyAlias, confidence: 'alias' };
    if (legacyAlias) {
      const rest = suggestions.filter(item => item.id !== legacyAlias.id);
      return { item: null, suggestions: [legacyAlias, ...rest].slice(0, MAX_SUGGESTIONS) };
    }
  }
  return { item: null, suggestions };
```
`name` is what the caller passes: for a list row, the displayed name (`useShoppingList.ts:551`,
`shopping-departments.ts:60`), i.e. the first contribution of a merged row. A v1 alias saved on another spelling
of a row that v2 merges is therefore not read; that row shows the usual suggestions (adopted 14).
Downstream, unchanged and correct by construction: `classifyPantryAvailability` (`:278-283`) keeps a suggestion
only with `qty > 0`; `computePantryDeductions` turns the first suggestion into an unselected `suggestion` row
(`pantry-deduction.ts:73-77`), so an ambiguous old alias is never deducted silently.

### 4.4 `src/lib/utils/ingredient-departments.ts`
- Import `canonicalIngredientKeyV1, V1_AMBIGUOUS_KEYS` from `./ingredient-key-v1`.
- Dictionary edits: `:71` `arancia: 'frutta',` (drop `arance` and its comment); `:74` add `pesca: 'frutta',` before
  `'pesca noce'`; `:90` `salsiccia: 'carne',` (drop `salsicce`); `:97` and `:115` drop the collision comments;
  `:138` drop `"fiocco d'avena"`; `:141` add `grano: 'cereali',` before `'grano saraceno'`; `:170`
  `'goccia di cioccolato': 'condimenti',` (singular convention; its comment goes).
- Module comment `:22-49`: «KEY CONVENTION» keeps lowercase/no accents/singular/multi-word, says the key now
  merges -cchio/-cchi and -cia/-ce («arancia» covers «arance») and that a second form with the same key is
  rejected by the tests; «STEM COLLISIONS» is replaced by one sentence: words with two meanings (pesca/pesce,
  grana/grano, polpa/polpo) have distinct keys (`STEM_EXCEPTIONS`), so each gets its own entry.
- `classifyIngredientDepartment` (`:250-273`), signature unchanged: `:262-265` become
  `const override = readDepartmentOverride(name, canonicalKey, overrides); if (override) { return { departmentId: override, source: 'override', canonicalKey }; }`.
  `canonicalKey` stays the v2 key of the whole name (the key an override is written under). New private function:

```ts
function readDepartmentOverride(name: string, canonicalKey: string, overrides: Record<string, string>): string | null {
  const keys = [canonicalKey];
  const legacyKey = canonicalIngredientKeyV1(name);
  if (legacyKey && legacyKey !== canonicalKey && !V1_AMBIGUOUS_KEYS.has(legacyKey)) keys.push(legacyKey);
  for (const key of keys) {
    const slug = Object.prototype.hasOwnProperty.call(overrides, key) ? overrides[key] : undefined;
    if (slug && KNOWN_DEPARTMENT_IDS.has(slug)) return slug;
  }
  return null;
}
```
(`hasOwnProperty` instead of `Object.hasOwn`: the ES2017 lib target.) `legacyKey` is the v1 key of the `name`
argument, the displayed name of a list row: on a merged row an override saved under another spelling's v1 key is
not read, and the row falls to the dictionary (adopted 14).

### 4.5 New pure module — `src/lib/utils/shopping-list-ids.ts` (new)
The whole file (imports nothing):

```ts
/**
 * Plan shopping ids across the canonical key versions — pure, no Firestore import.
 *
 * A plan row's id is shoppingItemId(key) ('k2-…'). Plans saved before the v2 key
 * hold v1 slugs in shoppingCheckedIds / shoppingPantryIncludedIds; each row knows
 * the v1 ids of its parts (legacyShoppingIdsByItemId). Nothing is migrated: old ids
 * are read here and removed when the user unchecks, new marks are always 'k2-' ids.
 *
 * Both rules lean to buying: a row merged from several v1 rows counts as checked
 * only when ALL its parts were checked, and as re-included ("Mi serve comunque")
 * when ANY part was.
 */

export type PlanItemIdPredicate = (
  id: string,
  legacyIds: readonly string[],
  set: ReadonlySet<string>
) => boolean;

/** Checked: its own id, or every one of its v1 ids. */
export const isPlanItemChecked: PlanItemIdPredicate = (id, legacyIds, set) =>
  set.has(id) || (legacyIds.length > 0 && legacyIds.every(legacyId => set.has(legacyId)));

/** Re-included despite the pantry: its own id, or at least one of its v1 ids. */
export const isPlanItemPantryIncluded: PlanItemIdPredicate = (id, legacyIds, set) =>
  set.has(id) || legacyIds.some(legacyId => set.has(legacyId));

/**
 * The ids to show as on: every stored id (custom items keep theirs; a leftover v1 id
 * matches no row and stays inert) plus every row the predicate turns on.
 */
export function effectivePlanItemIds(
  itemIds: readonly string[],
  legacyIdsByItemId: ReadonlyMap<string, readonly string[]>,
  set: ReadonlySet<string>,
  isOn: PlanItemIdPredicate
): Set<string> {
  const effective = new Set(set);
  for (const id of itemIds) {
    if (isOn(id, legacyIdsByItemId.get(id) ?? [], set)) effective.add(id);
  }
  return effective;
}

export interface PlanItemIdChange {
  /** Ids to write as on (arrayUnion). */
  add: string[];
  /** Ids to write as off (arrayRemove). */
  remove: string[];
}

/**
 * The writes that turn one row on or off, given the stored ids.
 *
 * On: its own id only. Off: its own id and its v1 ids. A v1 id can belong to two
 * rows (pesca and pesce shared one v1 row): removing it would also turn off the
 * other row, so that row gets its own id written in the same gesture.
 */
export function planItemIdChange(
  itemId: string,
  next: boolean,
  legacyIdsByItemId: ReadonlyMap<string, readonly string[]>,
  set: ReadonlySet<string>,
  isOn: PlanItemIdPredicate
): PlanItemIdChange {
  if (next) return { add: set.has(itemId) ? [] : [itemId], remove: [] };

  const remove = [itemId, ...(legacyIdsByItemId.get(itemId) ?? [])].filter(id => set.has(id));
  const after = new Set([...set].filter(id => !remove.includes(id)));
  const add: string[] = [];
  for (const [otherId, legacyIds] of legacyIdsByItemId) {
    if (otherId === itemId) continue;
    if (isOn(otherId, legacyIds, set) && !isOn(otherId, legacyIds, after)) add.push(otherId);
  }
  return { add, remove };
}
```

### 4.6 `src/lib/hooks/useShoppingList.ts` (as left by specs 06, 07, 12)
- `ShoppingListQueryData` (spec 06) gains `legacyIdsByItemId: Map<string, string[]>`, filled in the plan `queryFn`
  (today `:181-182`) with `legacyShoppingIdsByItemId(contributions)` next to `items` and spec 12's `deletedMeals`.
  In the hook: `const legacyIdsByItemId = data?.legacyIdsByItemId ?? EMPTY_LEGACY_IDS;` (module constant `new Map()`).
- Spec 06's `new Set(shoppingState.checkedIds)` / `new Set(shoppingState.pantryIncludedIds)` become memoised
  `storedCheckedIds` / `storedPantryIncludedIds`. With
  `const planItemIds = useMemo(() => planItems.map(item => item.id), [planItems]);` the exposed sets become
  `checkedIds = effectivePlanItemIds(planItemIds, legacyIdsByItemId, storedCheckedIds, isPlanItemChecked)` and
  `pantryIncludedIds = effectivePlanItemIds(…, storedPantryIncludedIds, isPlanItemPantryIncluded)`. `pantryOwnedIds`,
  `progress` and every consumer (`ShoppingListContent.tsx:216`, `ShoppingSection.tsx:88`, `shopping-departments.ts:68`)
  read these sets: no component changes, `UseShoppingListReturn` unchanged.
- Actions:
  ```ts
  function toggleItem(id: string) {
    const next = !isPlanItemChecked(id, legacyIdsByItemId.get(id) ?? [], storedCheckedIds);
    const change = planItemIdChange(id, next, legacyIdsByItemId, storedCheckedIds, isPlanItemChecked);
    // Add before remove: if only one op fails, a mark can be left over, never lost.
    if (change.add.length > 0) commitPlanOp({ kind: 'set-checked', ids: change.add, checked: true });
    if (change.remove.length > 0) commitPlanOp({ kind: 'set-checked', ids: change.remove, checked: false });
  }
  ```
  The plan branch of `togglePantryIncluded` does the same with `isPlanItemPantryIncluded`, one
  `{ kind: 'set-pantry-included', id, included }` op per id (adopted 8), the `change.add` ids first. Custom items take the same path with no
  legacy ids. `clearChecked` unchanged (it removes every stored id, v1 ones included).
- The pantry-map comment (`:537-538`) reads «Plan item ids ('k2-' + key) and ad-hoc/custom ids (UUIDs) never
  collide». `confirmPantryAlias` (`:690-705`) unchanged: it now writes the v2 key.

### 4.7 Other surfaces and indirect readers
- `src/lib/utils/shopping-departments.ts` — new pure `customItemDepartmentOverride(name, departmentId: string |
  undefined, pantryItems, overrides): CustomItemDepartmentOverride | null`, `interface CustomItemDepartmentOverride
  { canonicalKey: string; departmentId: string; pantryDepartmentId?: string }`, appended at the end of the
  file (its imports of `PantryItem` and `classifyIngredientDepartment` are already there, `:2`, `:4`). `null`
  without a department or when the classified `canonicalKey` is `''`; `pantryDepartmentId` only when the
  source is `'pantry'` (never `undefined`):

  ```ts
  /** What the custom-item sheet's department select writes: the override input, or nothing. */
  export interface CustomItemDepartmentOverride {
    canonicalKey: string;
    departmentId: string;
    /** Present only when a pantry entry classifies the name (it wins over the override). */
    pantryDepartmentId?: string;
  }

  /**
   * The override to save when a custom item is added with a department chosen.
   * null when no department was chosen, or when the name has no canonical key
   * (a punctuation-only name such as "—"): there is nothing to file it under.
   */
  export function customItemDepartmentOverride(
    name: string,
    departmentId: string | undefined,
    pantryItems: PantryItem[],
    overrides: Record<string, string>
  ): CustomItemDepartmentOverride | null {
    if (!departmentId) return null;
    const current = classifyIngredientDepartment(name, pantryItems, overrides);
    if (!current.canonicalKey) return null;
    return current.source === 'pantry'
      ? { canonicalKey: current.canonicalKey, departmentId, pantryDepartmentId: current.departmentId }
      : { canonicalKey: current.canonicalKey, departmentId };
  }
  ```
- `src/app/(dashboard)/lista-spesa/page.tsx` `handleAddCustom` (`:85-97`) becomes `addCustomItem(name, quantity,
  section); const override = customItemDepartmentOverride(name, departmentId, pantryItems, departmentOverrides);
  if (override) setOverride.mutate(override);`. The `classifyIngredientDepartment` import (`:11`) is removed: its
  only use (`:90`) moves into `customItemDepartmentOverride`.
- Unchanged code, re-measured by its tests (gate § 6.5): `pantry-batch.ts:242` merge key (Pesce/Pesche no longer one
  creation); `pantry-deduction.ts:66` `isTrivialIngredient`; `cooking/page.tsx:353-356` alias write (now v2); spec 18
  `canMoveRow` (a `''` key hides «Sposta»); spec 07 `carryOverAdHocItems`/`upsertAdHocRecipeGroup` (keys in memory;
  spec 18's blank filter now also drops «—»); spec 11 `ingredientNameInContext` (render only: more words match,
  «pesce» no longer names «Pesche»); `DEPARTMENT_BY_KEY`, `TRIVIAL_KEYS`, `STOPWORD_TOKENS` (rebuilt at load).
- `src/types/index.ts:41-47`, `:534`, `:541` and `src/types/pantry.ts:15-19`: comments only (§ 9).

### 4.8 What was run in the planning session, and the outcome
Run on 2026-12-10 on patched copies of `ingredient-aggregator.ts`, `ingredient-matching.ts`,
`ingredient-departments.ts`, `shopping-departments.ts`, the new `shopping-list-ids.ts` and spec 18's
`ingredient-key-v1.ts` (the runners are not in the repo; the code is in §§ 4.2-4.7).
- `tsc` (repo TypeScript, ES2017, strict) → exit 0.
- The check runner → 29 checks, 0 failed: frozen v1 equals the de6e64a key on the corpus and the 388 dictionary keys;
  v2 golden (with «Sale_fino», nested and unclosed parentheses, «Uova (grandi)», dotted numbers); output class;
  same/different lists; AC7 over **969 names**, zero violations; `shoppingItemId` injective;
  aggregation → `k2-pesce 500 g`, `k2-pesca 1 kg`, `k2-oli-evo 50 ml`, `k2-finocc 500 g`, `k2-burr 100 g` (water with
  a note and «!!» dropped); legacy map; matching, departments, trivial, list-id, custom-override cases.
- The mutation runner → **26 mutations, 26 red**: every mutation of § 6.1, § 6.2 and the pure rows of
  `shopping-list-ids.test.ts`, including the word class with `_`, `STEM_EXCEPTIONS` read as a plain object, lemmas
  without the final vowel and `pesche` → `pesc`. The hook (§ 6.3) and E2E (§ 6.4) mutations need the repo's test
  runners; the implementing session runs each once and records it red. § 6.1's table was generated by running the
  code, never typed.
- Probe (run): `classifyIngredientDepartment` with override `{salsicci: 'surgelati'}` → «Salsicce» `carne`
  (dictionary), «Salsiccia» `surgelati` (override); «Pesco» → `pesc`, «Gran» → `gran` (both `altro`).
- `npx jest src/lib/utils/ingredient-departments.test.ts` at de6e64a → 20 passed.

---

## 5. Constraints and traps

- **«Match only through `ingredient-matching.ts`; a non-match is the safe failure»** (CLAUDE.md). Here this means:
  an ambiguous v1 alias is a suggestion, never `'alias'`; automatic matches grow only by the closed note list.
- **«`PantryItem.aliases` … a persisted format»** (CLAUDE.md; spec 18). Here this means: freeze, golden and dual
  read all present; write sites unchanged; `ingredient-key-v1.ts` never edited.
- **Never persist `undefined`** (CLAUDE.md «Firebase»). Here this means: no `ShoppingItem` field (it is persisted in
  `shoppingCustomItems`); `legacyIdsByItemId` stays in the cache; `pantryDepartmentId` omitted, not `undefined`.
- **Per-item absolute list writes** (spec 06). Here this means: explicit `checked: false`/`true`, two ops at most,
  the adding op first; spec 06 rolls back only the op that fails. If the add fails, nothing changed and the remove
  still runs (the sibling loses its mark, as today's single write would); the hook test pins the order. If the remove
  fails, the tapped row stays checked (rolled back) and the sibling keeps its correct `k2-` mark: a second tap
  finishes the job. Nothing written on load.
- **Automatic pantry deduction** (`pantry-deduction.ts:85-101`, preselected `proposed` row on an `'exact'` match).
  Here this means: «Burro (facoltativo)» now matches pantry «Burro» exactly, so «Termina cottura» proposes the
  deduction preselected even if the optional butter was skipped. Accepted by D51 («facoltativo» is in the owner's
  list): the row can be deselected in the dialog.
- **ES2017** (`tsconfig.json:3`). Here this means: no `\p{L}`, no lookbehind, no `Object.hasOwn`.
- **Dependency direction** (guide `:29-30`). Here this means: aggregator → v1 file → nothing;
  `shopping-list-ids.ts` imports nothing.
- **The trivial list is closed.** Here this means: no word added; «Acqua (tiepida)» is trivial through the notes.
- **Legacy invariant on scaling** (CLAUDE.md «Family plan»). Here this means: untouched; only grouping changes (D59).

---

## 6. Tests

### 6.1 Jest — `src/lib/utils/ingredient-key.test.ts` (new)
`V2_GOLDEN`, generated by running the code of § 4.2 (never typed), 54 rows; columns: name, v2 key, row id
(`''` for an empty key). The implementing session regenerates it on its own code with a temporary `it`
that prints the three columns, and stops if a row differs:

```ts
const V2_GOLDEN: ReadonlyArray<readonly [string, string, string]> = [
  ['Pomodori', 'pomodor', 'k2-pomodor'],
  ['pomodoro', 'pomodor', 'k2-pomodor'],
  ['Pomodori pelati', 'pomodor pelat', 'k2-pomodor-pelat'],
  ['Pomodori (pelati)', 'pomodor pelat', 'k2-pomodor-pelat'],
  ['Funghi', 'fung', 'k2-fung'],
  ['Finocchio', 'finocc', 'k2-finocc'],
  ['Finocchi', 'finocc', 'k2-finocc'],
  ['Pistacchi', 'pistacc', 'k2-pistacc'],
  ['Radicchio', 'radicc', 'k2-radicc'],
  ['Salsiccia', 'salsicc', 'k2-salsicc'],
  ['Salsicce', 'salsicc', 'k2-salsicc'],
  ['Arancia', 'aranc', 'k2-aranc'],
  ['Arance', 'aranc', 'k2-aranc'],
  ['Cosce di pollo', 'cosc di poll', 'k2-cosc-di-poll'],
  ['Ciliegie', 'ciliegi', 'k2-ciliegi'],
  ['Ciliegia', 'ciliegi', 'k2-ciliegi'],
  ['Camicie', 'camici', 'k2-camici'],
  ['Pesca', 'pesca', 'k2-pesca'],
  ['Pesche', 'pesca', 'k2-pesca'],
  ['Pesce', 'pesce', 'k2-pesce'],
  ['Pesci', 'pesce', 'k2-pesce'],
  ['Grana', 'grana', 'k2-grana'],
  ['Grano', 'grano', 'k2-grano'],
  ['Polpa', 'polpa', 'k2-polpa'],
  ['Polpo', 'polpo', 'k2-polpo'],
  ['Polpa di pomodoro', 'polpa di pomodor', 'k2-polpa-di-pomodor'],
  ['Olio E.V.O.', 'oli evo', 'k2-oli-evo'],
  ['olio evo', 'oli evo', 'k2-oli-evo'],
  ["olio d'oliva", 'oli di oliv', 'k2-oli-di-oliv'],
  ['olio d’oliva', 'oli di oliv', 'k2-oli-di-oliv'],
  ['olio di oliva', 'oli di oliv', 'k2-oli-di-oliv'],
  ['Fiocchi d’avena', 'fiocc di aven', 'k2-fiocc-di-aven'],
  ['Sale q.b.', 'sal qb', 'k2-sal-qb'],
  ['Sale.', 'sal', 'k2-sal'],
  ['Uova*', 'uov', 'k2-uov'],
  ['Caffè', 'caff', 'k2-caff'],
  ['Burro (morbido)', 'burr', 'k2-burr'],
  ['Burro fuso', 'burr fus', 'k2-burr-fus'],
  ['Mele (per cubetti)', 'mel', 'k2-mel'],
  ['Uova (a temperatura ambiente)', 'uov', 'k2-uov'],
  ['Farina 00', 'farin 00', 'k2-farin-00'],
  ['Farina (tipo 1)', 'farin tip 1', 'k2-farin-tip-1'],
  ['Latte (di cocco)', 'latt di cocc', 'k2-latt-di-cocc'],
  ['Acqua (tiepida)', 'acqu', 'k2-acqu'],
  ['Acqua (di cocco)', 'acqu di cocc', 'k2-acqu-di-cocc'],
  ['Aglio', 'agl', 'k2-agl'],
  ['Uva', 'uva', 'k2-uva'],
  ['Prezzemolo tritato', 'prezzemol tritat', 'k2-prezzemol-tritat'],
  ['  Spaghetti   fini ', 'spaghett fin', 'k2-spaghett-fin'],
  ['(facoltativo)', 'facoltativ', 'k2-facoltativ'],
  ['Sale_fino', 'sal fin', 'k2-sal-fin'],
  ['!!', '', ''],
  ['', '', ''],
  ['   ', '', ''],
];
```

| Test | Mutation that turns it red |
|---|---|
| `keys "%s" as "%s" with row id "%s"` (each V2_GOLDEN) | `-cia` rule without the consonant guard (ciliegia → `cilieg`); no empty fallback; no `STEM_EXCEPTIONS` |
| `merges the singular and plural of the same word` (finocchio/finocchi … buccia/bucce, E.V.O./evo, three oliva forms, Burro (morbido)/Burro, Uova*/uovo) | no `[cg]hio` branch; `’` kept; dots kept; no `d'` rewrite; notes never dropped |
| `keeps different products apart` (Pesca/Pesce, Grana/Grano, Polpa/Polpo, (pelati), (tipo 1), (di cocco), Burro fuso, (grattugiato), (a pezzi), (a fette), (circa 50 g), Uova (grandi); «Burro (morbido (a temperatura ambiente))» and «Burro (morbido» → `burr morbid`, not `burr`) | no `STEM_EXCEPTIONS`; every parenthesis dropped |
| `ignores only closed-list preparation notes in parentheses` (each note word in «Burro (x)» → `burr`; «(a)», «(per)» stay) | notes never dropped; link words counted as notes |
| `outputs only ascii tokens` (`/^$|^[a-z0-9]+( [a-z0-9]+)*$/` on golden names, «Sale_fino» included, and dictionary keys) | class `/[^\w\s]/` (keeps `_`: `sale_fin`) |
| `gives every key its own row id` | `shoppingItemId` without prefix |
| `never lets a stored v1 key name a different ingredient` (AC7 on dictionary keys, generated plurals, golden/same/different names) | `pesche` → `pesc` |
| `lists no v2 key among the ambiguous v1 keys` (same corpus as the row above) | lemmas without the final vowel |
| `treats a word that is an object property name as a plain word` (`constructor`) | `STEM_EXCEPTIONS` as a plain object |

Spec 18's block «live ingredient key is still v1» is deleted from `ingredient-key-v1.test.ts`; the frozen block stays.

### 6.2 Jest — edits and new pure files
`ingredient-aggregator.test.ts`:
- Rewritten (spec 18): `produces no row for a blank or whitespace-only name` — `.toEqual(['farin'])` →
  `.toEqual(['k2-farin'])`. Red when `if (!key) continue;` is removed: the two blank names group under `''` and the
  result is `['k2-', 'k2-farin']`.
- `keeps fish and peaches on two rows` → ids `['k2-pesce','k2-pesca']`. Red: no `STEM_EXCEPTIONS`.
- `merges spellings that differ only in punctuation into one row` (E.V.O. 20 ml + evo 30 ml → `k2-oli-evo` «50 ml»). Red: dots kept.
- `merges finocchio and finocchi` → one row «500 g». Red: no `[cg]hio`.
- `hides water with a temperature note, keeps coconut water`. Red: notes kept / all parentheses dropped.
- `maps each row to the old ids of its parts` → `{k2-pesce:['pesc'], k2-pesca:['pesc'], k2-oli-evo:['oli-evo'],
  k2-finocc:['finocch','finocc'], k2-burr:['burr-morbido','burr']}`. Red: trivial not skipped (`acqu-tiepida` appears).

`ingredient-matching.test.ts`:
- `does not match fish against peaches` (null, no suggestion). Red: no `STEM_EXCEPTIONS`.
- `matches a name with a preparation note exactly` (Burro (morbido) vs Burro → `'exact'`; (pelati) vs Pomodori → null).
- `still reads an alias saved before the key change` (`['oli extravergin d’oliv']`, `['salsicci']` → `'alias'`). Red: no legacy branch.
- `turns an ambiguous old alias into the first suggestion` (`['pesc']` on «Filetti ornitorinco»; Pesce and Pesche →
  null, `suggestions[0]` that entry). Red: no `V1_AMBIGUOUS_KEYS` check.
- `prefers an alias saved with the current key` (`['pesce']` qty 1 beats `['pesc']` qty 9). Red: v1 read first.
- `suggests across an elided preposition` (olio di oliva → «Olio extravergine d'oliva»). Red: no `d'` rewrite.

`ingredient-departments.test.ts`: delete `:75-77` and the `:86` row (G6-…-2). Stem rows added: pesche→frutta,
Pesce→pesce, grano→cereali, Grana→latticini, finocchi→verdura, pistacchi→frutta, cosce di pollo→carne, arance→frutta,
Fiocchi d’avena→cereali, Olio extravergine d'oliva→condimenti, Burro (morbido)→latticini, Uova*→latticini, gocce di
cioccolato→condimenti. New: `declares every key once` (red: `arance` re-added); `gives each word with two meanings its
own department` (red: no `grano` entry); `reads an override saved before the key change` (`{'burr (morbido)':'spezie'}`
→ spezie; red: no legacy read); `prefers the override under the current key` (red: v1 first); `ignores an old override
on an ambiguous key` (pesche with `{pesc:'surgelati'}` → frutta; red: no ambiguous guard); `skips an unknown slug and
reads the next key`; `reads an old override only under the old key of the name it is given` (`{salsicci:
'surgelati'}`: «Salsiccia» → surgelati/override, «Salsicce» → carne/dictionary; red: v1 key computed from the v2
key instead of the name, `salsicc` ≠ `salsicci`, first assertion fails).

`shopping-list-ids.test.ts` (new): `treats a merged row as checked only when all its old ids are stored`; `treats a
row as re-included when any old id is stored`; `keeps stored ids and adds rows turned on`; `checks a row by writing
its own id only`; `unchecks a row by removing its old ids and keeps a sibling marked` (`k2-pesca` with `{pesc}` →
`{add:['k2-pesce'], remove:['pesc']}`); `un-includes a row and keeps a sibling included`. Red, all run:
`every`→`some`, `some`→`every`, `remove = [itemId]`, sibling loop removed.

`shopping-departments.test.ts`: `saves no override for a custom item without a key` («—» → null; no department →
null; «Sale (q.b.) ornitorinco» → `{canonicalKey:'sal ornitorinc', departmentId}`; Pesche in a `frutta` entry →
`pantryDepartmentId:'frutta'`). Red: key guard removed (run).

### 6.3 renderHook — `useShoppingList.test.tsx` (spec 06's mocks)
- `shows a merged row as checked only when all its old ids are stored` (Finocchio + Finocchi; `['finocch']` → off,
  `['finocch','finocc']` → on). Red: raw stored set exposed.
- `unchecks a row by removing its old ids too` (`setMealPlanShoppingChecked(planId, ['finocch','finocc'], false)` once,
  no `true` call). Red: spec 06's `ids: [id]`.
- `writes the sibling's own id before removing the shared old id` (Pesce + Pesche, stored `['pesc']`; uncheck «Pesce»
  → mock calls in order `(planId, ['k2-pesca'], true)` then `(planId, ['pesc'], false)`). Red: the two
  `commitPlanOp` lines swapped.
- `writes nothing when the list loads with old ids`. Red: an effect that upgrades stored ids.

Not written: a test that `confirmPantryAlias` writes v2 (call site unchanged, key pinned by § 6.1, E2E covers it).

### 6.4 E2E
`e2e/plan-shopping.spec.ts`: `.toEqual(['farin'])` → `.toEqual(['k2-farin'])`. `e2e/shopping-companions.spec.ts`
unchanged (its keys are the same in v1 and v2).

`e2e/canonical-key.spec.ts` (new), user `createTestUser('chiave')`, helpers from `e2e/support/backend.ts` only.
Seed: recipe «Crostata fenicottero» (servings 2: Pesce 500 g, Pesche 1 kg, Finocchio 200 g, Finocchi 300 g, Burro
(morbido) 50 g); `seedPlanWithMondayLunch` with `servingsPlanned: 2`, then `db` update `shoppingCheckedIds: ['finocch']`;
pantry «Pesche» 1 kg `frutta` and «Filetti ornitorinco» 1 kg `pesce` with `aliases: ['pesc']` (spec 10's `seedPantryItem`);
user overrides `{'burr (morbido)': 'spezie'}`.

| Test (declared order) | Gesture → Firestore | Red under |
|---|---|---|
| `should keep the fish on the list when the pantry holds peaches` | check «Pesce» → `shoppingCheckedIds` `['finocch','k2-pesce']` | no `STEM_EXCEPTIONS` (fish parked, no checkbox) |
| `should check a merged row only when all its old parts were checked` | «Finocchio» unchecked; check → `[…,'k2-finocc']`; uncheck → `['k2-pesce']` | ANY rule; `remove = [itemId]` |
| `should ask again about an old ambiguous alias and save the answer with the current key` | uncheck «Pesce»; «Sì, è lo stesso» on «Forse ce l’hai già: Filetti ornitorinco» → `aliases` `['pesc','pesce']` | ambiguous alias read as `'alias'` |
| `should move a row under its current key and leave the old one` | «Per reparto»: «Burro (morbido)» under «Spezie»; «Sposta Burro (morbido) in un altro reparto» → «Bevande» → overrides `{'burr (morbido)':'spezie', burr:'bevande'}` | no legacy read; write under v1 |

### 6.5 Gates
`node ~/.claude/processi-collaudo.mjs` (zero) → `npx tsc --noEmit` → `npm run test` → `npx next build --webpack` →
`npm run test:e2e` last.

---

## 7. Guided verification

**Mirror measurement first** (WORKFLOW § 3 «Mirroring the real account»; numbers only): `mirror-dump` then
`mirror-load` into the emulators (`mirror-dump` reads production with the owner's computer-only key in `.env.local`,
D64, read-only); a script in `e2e/scratch/` prints how many aliases and override keys hold
punctuation, an apostrophe, `pesc`/`gran`/`polp`, or end in `cch`/`cci`; how many of this week's checked ids are v1
slugs; AC7 on every recipe and pantry name. Expected: 0 violations; the other counts go to the owner as numbers
(how many «è lo stesso?» come back). A violation blocks the release: the word enters `STEM_EXCEPTIONS` with a
`V2_GOLDEN` row, and the measurement is repeated until it reads 0.

Fixtures (decoy words; user `collaudo-chiave-v2@example.test`, local throwaway password): recipe «Sformato
ornitorinco» (servings 2: Pesce 500 g, Pesche 1 kg, Finocchio 200 g, Finocchi 300 g, Olio E.V.O. 20 ml, olio evo 30 ml,
Burro (morbido) 50 g, Acqua (tiepida) 100 ml, Olio extravergine d’oliva 10 ml); plan this week, Monday lunch, 2 people,
`shoppingCheckedIds: ['finocch','pesc']`; pantry «Pesche» 1 kg (frutta), «Filetti fenicottero» 1 kg (pesce,
`aliases: ['pesc']`), «Condimento pangolino» 1 L (condimenti, `aliases: ["oli extravergin d’oliv"]`); overrides
`{'burr (morbido)': 'spezie', pesc: 'surgelati'}`.

**A — Invarianza.** Expected: all Jest files and the E2E areas `plan-shopping`, `shopping-companions`,
`pantry-cooking`, `canonical-key` green; `git diff` empty on the frozen v1 block.

**B — Cambio di contesto.** Expected: stored data stays v1 after opening the list twice (`shoppingCheckedIds` still
`['finocch','pesc']`).

**C — Comportamento nuovo** (Playwright as the fixture user; outcomes from Firestore or DOM state):
1. «Pesce» and «Pesche» separate; one «Olio E.V.O.» row «50 ml»; one «Finocchio» row «500 g»; no «Acqua» row; «Pesche»
   in «Hai già in casa» (a section without checkboxes, `PantryOwnedSection.tsx:28`).
2. «Pesce» checked (the stored `pesc` covers all its parts); «Finocchio» unchecked; no suggestion under «Pesce»
   (hidden on a checked row, `ShoppingItemRow.tsx:133`).
3. Uncheck «Pesce» → `shoppingCheckedIds` `['finocch','k2-pesca']` (Pesche, the parked sibling, keeps its mark under
   its own id).
4. «Olio extravergine d’oliva» in «Hai già in casa» through the v1 alias; `aliases` unchanged.
5. «Per reparto»: «Burro (morbido)» under «Spezie»; «Pesce» under «Pesce», not «Surgelati» (the v1 override `pesc`
   is ignored as ambiguous; the ambiguous v1 alias on «Filetti fenicottero» is only a suggestion, so the pantry does
   not decide).
6. After 3: «Pesce» shows «Forse ce l’hai già: Filetti fenicottero»; «Sì, è lo stesso» → «Filetti fenicottero»
   `aliases` `['pesc','pesce']`.
7. `grep -cE 'never declares the losing word|collapse to .pesc./.gran.' doc/guide/pantry-matching.md` → 0 (today 2)
   and `grep -cE 'documented collision|Do NOT add a' src/lib/utils/ingredient-departments.ts` → 0 (today 4) (AC15).

**D — Sotto la UI.** Expected, Admin SDK reads after C: `shoppingCheckedIds` is exactly `['finocch','k2-pesca']`
(no id written by the two openings, one `k2-` id written by step 3's gesture); «Filetti fenicottero»
`aliases` is `['pesc','pesce']` after step 6 and «Condimento pangolino» keeps its single v1 alias;
`users/{uid}.ingredientDepartmentOverrides` is still `{'burr (morbido)': 'spezie', pesc: 'surgelati'}`
(reading through v1 rewrites nothing); no recipe or pantry document other than «Filetti fenicottero» has a
new `updateTime`.

**E — Casi negativi.** Expected: (1) a custom item named «—» added with the department «Bevande» chosen:
the item is on the list, the overrides map is unchanged and has no `''` key (AC12). (2) A v1 id of an
ingredient that is not in the plan (`'zucchin'`, added to `shoppingCheckedIds` by the script): no row is
checked by it and the array still holds it after the list is opened and a row is toggled (inert, never
cleaned). (3) The intruder's `readStatusAs` on the fixture user's plan and on `users/<fixture uid>` → 403,
the owner's → 200.

**F — Giro guidato** (at the owner's go). `node scripts/collaudo-finestre.mjs --email=… --password=… --url=/lista-spesa`
with the fixture's throwaway credentials; one item per message; the agent closes the windows after each OK.
1. «Per ricetta»: «Pesce» and «Pesche» two rows, «Finocchio» one row «500 g». Bug: one fish/peach row, two fennel rows.
2. «Per reparto»: «Pesce» under «Pesce», «Burro (morbido)» under «Spezie». Bug: «Pesce» under «Surgelati».
Not covered by the tour: stored arrays and aliases (B-C).

**G — Ripristino.** Fixture user and documents deleted; `e2e/scratch/` and `e2e/scratch/mirror/` deleted; windows
closed; `processi-collaudo.mjs` zero; emulators stopped.

---

## 8. Rollout

No rules, indexes or environment variables. Code only. During the deploy window an old tab writes v1 data, which the
new code reads; a `k2-` mark from a new tab looks unchecked in an old tab until reload (no data lost). Best at the
start of a week, not required. Closing measure: § 6.5 gates green, mirror violations 0.

---

## 9. Documentation

Net delta per document; the session measures each file before and after.

| Document | Change | Net chars |
|---|---|---|
| `doc/guide/pantry-matching.md` | Starting from the text specs 06, 07, 10, 15, 16 and 18 leave (none of them touches «Matching» `:40-52` or «Stem collisions» `:171-177`). «Matching»: step 2b «Old alias: equal to the v1 key of the name → `'alias'`; on `V1_AMBIGUOUS_KEYS` → first suggestion only». The section spec 18 names «Ingredient keys are a versioned persisted format», starting from the text spec 18 leaves: the v2 rules (`STEM_EXCEPTIONS`, closed note list, dots, punctuation, «d'»), the dual read per format (§ 4.1 table), `k2-` ids with ALL/ANY and sibling rescue (add before remove), the merged-row limit of the v1 read (adopted 14). «Trivial ingredients», starting from the text spec 18 leaves: one sentence «a preparation note in parentheses does not change the key, so "Acqua (tiepida)" is trivial». «Stem collisions» (`:171-177`) rewritten to two sentences: words with two meanings have distinct keys through `STEM_EXCEPTIONS`, each with its own dictionary entry; the old v1 stems are read only as suggestions. «Where it lives» and the «Tests» line, starting from the text specs 10, 16 and 18 leave: `shopping-list-ids.ts` row, `ingredient-key.test.ts` and `shopping-list-ids.test.ts` added | +950 |
| `CLAUDE.md` — outside the two capped blocks | «Pantry matching» bullet `:142`, starting from the text spec 18 leaves («Ingredient keys are a versioned persisted format: …»), gains at its end: «; live key v2 (`STEM_EXCEPTIONS`, closed-list notes in parentheses, punctuation, «d'» → «di »): v1 aliases and override keys are read through `canonicalIngredientKeyV1`, never on `V1_AMBIGUOUS_KEYS`; list ids are `k2-` + key (`shoppingItemId`), v1 ids read in memory, never migrated» | +282 (≤ 450) |
| `CLAUDE.md` — «Recent Changes» | This spec's dated entry (key v2: fish and peaches apart, singular/plural and punctuation merged, preparation notes ignored, old marks/aliases/overrides read without migration) REPLACES the entry the previous spec left, which goes to `git log`; nothing is summed | this entry ≈ 450 characters, minus the length of the entry it replaces (spec 18's, about 500): ≈ −50 |
| `CLAUDE.md` — «Guided tests closed» | One line for this guided test added; the oldest line the block holds at that moment removed, so it keeps the latest 8 (the full record stays in `doc/guide/guided-testing.md`) | ≈ 0 |
| `AGENTS.md` | Rewrites the «Shopping List — Derived View» bullet `:405` «Aggregation (`ingredient-aggregator.ts`) …» (no earlier spec of the series touches it) to: «Aggregation (`ingredient-aggregator.ts`): canonical key v2 (`canonicalIngredientKey`: accents, case and dots removed, other punctuation splits words, «d'» read as «di », closed-list preparation notes in parentheses dropped, conservative Italian singular/plural with `STEM_EXCEPTIONS` keeping pesca/pesce, grana/grano, polpa/polpo apart); row id `shoppingItemId(key)` = `k2-` + key, old v1 ids read in memory only; quantities summed … (rest of the bullet unchanged)». No row added, no row removed | +271 |
| `doc/guide/guided-testing.md` | Full record of this guided test appended to the closed list (mirror counts as numbers only, phases A-G) | +600 |
| `Draft Release Temp.md` | Bug Fixes, three lines: fish/peaches and grana/grano apart; singular/plural such as finocchio/finocchi, salsiccia/salsicce one item; punctuation, «d'» and preparation notes in brackets merge and find department and pantry | +620 |
| `src/types/index.ts` `:41-47`, `:534`, `:541`; `src/types/pantry.ts:15-19` | Comments, starting from the text spec 18 leaves: v2 key, v1 read; `k2-` ids, v1 slugs read, never migrated | +260 |
| `WORKFLOW.md` § 3, README | No change | 0 |

---

## 10. Out of scope

| Deferred | Heir |
|---|---|
| Nearest-entry department fallback (G4-…-key-5) | spec 20 |
| Read-time filter for trivial items with notes in ad-hoc groups already saved | spec 20 (its own closed qualifier list for the trivial rule, read together with `PREPARATION_NOTE_WORDS`) |
| v1 aliases and overrides saved on a non-first spelling of a row that v2 merges | none: accepted limit (adopted 14), comes back once as a suggestion or dictionary department |
| Plurals under 4 letters (uva/uve), dictionary residues after v2 | spec 20 |
| A checked row absorbing new quantities | spec 23 pantry-allocation-list |
| Adjectives outside parentheses («Burro morbido») | none: D51 (parentheses only), D43 (spec 01) |
| Cleaning inert v1 ids, aliases, overrides | none: inert forever, like `categoryId` |
| AI rewriting the ingredient names of a saved recipe | next planning session, «assistente AI sulla ricetta» |
| «Farina tipo 00» vs «Farina 00» | next planning session, «miscele di farine» |

---

## 11. Contracts and files

Created (shared across the series): `shoppingItemId(key: string): string` and
`legacyShoppingIdsByItemId(contributions: IngredientContribution[]): Map<string, string[]>` in
`ingredient-aggregator.ts`; `isPlanItemChecked`, `isPlanItemPantryIncluded`: `(id: string, legacyIds: readonly
string[], set: ReadonlySet<string>) => boolean` in `shopping-list-ids.ts` (new).
Created, new here: `PlanItemIdPredicate`, `effectivePlanItemIds(itemIds, legacyIdsByItemId, set, isOn): Set<string>`,
`PlanItemIdChange`, `planItemIdChange(itemId, next, legacyIdsByItemId, set, isOn): PlanItemIdChange`
(`shopping-list-ids.ts`); `PREPARATION_NOTE_WORDS: readonly string[]` (`ingredient-aggregator.ts`);
`customItemDepartmentOverride(…): CustomItemDepartmentOverride | null` (`shopping-departments.ts`).

Changed explicitly:
- `canonicalIngredientKey(name: string): string` — same name and signature, v2 semantics.
- `ShoppingListQueryData` (spec 06) gains `legacyIdsByItemId: Map<string, string[]>`.
- Module layout a later spec reads: `PREPARATION_NOTE_WORDS` (exported), `NOTE_LINK_WORDS` and `PARENTHESIS`
  (module-private) stay declared at module level in `ingredient-aggregator.ts`, above the trivial block, so the
  trivial rule of spec 20 reads them from the same module instead of copying them.

Used: spec 18 `canonicalIngredientKeyV1`, `toSlugV1`, `V1_AMBIGUOUS_KEYS`, `canMoveRow`; spec 06 `PlanShoppingOp`,
`commitPlanOp`, `setMealPlanShoppingChecked`, `setMealPlanPantryIncluded`, `ShoppingListQueryData`; spec 07
`setDepartmentOverride`, `carryOverAdHocItems`, `upsertAdHocRecipeGroup`; spec 10 `seedPantryItem` with `aliases`;
spec 11 `ingredientNameInContext` (unchanged, re-measured); spec 12 `deletedMeals`; unchanged
`matchIngredientToPantry`, `classifyIngredientDepartment`, and `createTestUser`, `seedPlanWithMondayLunch`, `db`
(`e2e/support/backend.ts`).

Files: `src/lib/utils/` `ingredient-aggregator.ts` (+test), `ingredient-key.test.ts` (new), `ingredient-key-v1.test.ts`,
`ingredient-matching.ts` (+test), `ingredient-departments.ts` (+test), `shopping-list-ids.ts` (new, +test),
`shopping-departments.ts` (+test); `src/lib/hooks/useShoppingList.ts` (+test); `src/app/(dashboard)/lista-spesa/page.tsx`;
`src/types/index.ts`, `src/types/pantry.ts`; `e2e/canonical-key.spec.ts` (new), `e2e/plan-shopping.spec.ts`;
`doc/guide/pantry-matching.md`, `doc/guide/guided-testing.md`, `CLAUDE.md`, `AGENTS.md`, `Draft Release Temp.md`.

---

## 12. Size and model

- Size: **L** — the key every list, pantry and department path reads; three persisted formats read in two versions;
  one hook, one page, seven test files, one E2E file.
- Model: **Opus 5.5 · medium** — shared contract with a semantic change, lazy migration of persisted data, contracts
  reused by specs 20 and 23. Medium suffices: the pure code is written and type-checked, and every pure test's mutation was run
  (26 of 26 red); the hook and E2E mutations are run once in session.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **L**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/19-canonical-key-v2.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/19-canonical-key-v2.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 19 nella tabella dell'indice passano a «implemented <data>»
```
