# Evoluzioni — series index (app audit of 2026-12-10)

> **Status**: series planned on 2026-12-10 (code read at commit `de6e64a`). 34 specs, all live,
> none implemented. Next step: the adversarial reading of the whole series, in a session of its own
> (`/pianifica rileggi evoluzioni`). On 2026-12-18 the series was brought to the method of 2026-12-17
> (§ 7: «State», «The cycle», «Phase F») without that reading: it checks each spec's phase F against
> the rule.

This folder holds one spec per implementation session. A spec is **only** a development
instruction: whoever implements follows it and decides nothing. Every choice was taken in the
planning session and is recorded below with its number and date.

## 1. Theme, in the owner's words

«Tutto ciò che non va nell'app»: dead code and potential bugs; ways to speed the app up; things
that do not work well, could work better, or are known and waiting; the AI interactions («spesso
mi dà problemi nel generare la ricetta nel formato in cui poi l'app la recepisce bene»); what the
move to Claude Sonnet 5.5 may have left behind (prompts written for the previous model,
`max_tokens` and thinking per route, the refusal branch covered by unit tests only).

The symptom, as the owner described it on 2026-12-10: «si trattava sempre di chat AI, il problema
principale è che non riusciva a creare la ricetta sull'app, quindi io la ricetta non la vedevo
nemmeno! né vedevo un errore in console o simili».

Two features were added by the owner during the session and are part of this series: a waiting
animation while the chat reply arrives (spec 02), and an «Installa l'app» button in a settings
page, with the installed app opening without the browser bar (spec 05).

## 2. The audit and its limits

- Six rounds of independent readers over the whole repo at commit `de6e64a`, each finding attacked
  by a verifier that tried to refute it on the code, then a completeness critic that named what
  had not been read. 342 findings came back: 222 held as written, 115 held after being resized,
  1 was refuted, 4 turned out to be decisions already taken. By severity: 6 critical, 20 high,
  148 medium, 168 low. By fix size: 279 S, 60 M, 3 L.
- **The list may be incomplete.** The audit stopped at its sixth round by a round cap, not because
  two rounds in a row came back empty: the sixth still found 11 new defects.
- Not measured: the client bundle size; anything that needed the emulators or a browser (the
  readers were read-only and could start neither), so several defects are proved by tracing the
  code, not by running it — each spec says so in its § 1 and turns the trace into a failing test.
- Two live measurements were taken with the owner's consent, on invented requests (§ 9). Not
  provoked, and so still unseen on Sonnet 5.5: a real refusal, web search and photos in the chat.
  The Vercel settings (Fluid compute, the 300 s limit) were read on the documentation, not on the
  owner's project: spec 01 sets them in `vercel.json` and the owner reads the result after its
  release (spec 01, § 8).
- **How the specs were written.** For each spec an aligned dossier was built from the verified
  defects and from the code, and checked by agents against the code and against the neighbouring
  dossiers; the spec was generated from that dossier, then read in full by the planner, corrected
  and aligned with the specs before and after it (a later spec that exposed an inconsistency
  changed the earlier one). No spec has yet been through the adversarial reading: that is the next
  session, and until then a signature or a line cited by a spec may still be wrong.

## 3. Defects: chosen, discarded, deferred

The owner chose to fix **everything** (D7). Each defect is described — path, function, proof,
severity — in § 1 of the spec that closes it. The audit grouped them in packages; the direction
workflows then split some packages into several specs.

| Package | Defects (critical / high / medium / low) | Specs |
|---|---|---|
| AI — the recipe always arrives (truncation, streaming, errors) | 15 (0/1/12/2) | 01, 02, 03 |
| AI — recipe format (parser, prompts, grammar tests) | 23 (0/1/16/6) | 01, 02 |
| AI — preview, saving, chat client | 23 (0/1/12/10) | 04 |
| Security — access and cost of the AI routes | 12 (0/3/1/8) | 14 |
| Security — Firestore rules, account, first access | 9 (1/0/4/4) | 13 |
| Recipes — the form loses no work | 14 (0/2/7/5) | 15 |
| Recipes — quantities, step tokens, sections | 13 (1/0/10/2) | 11, 16 |
| Recipes — categories, seasons, filters | 17 (0/0/4/13) | 17 |
| Recipes — deleted but still referenced | 6 (0/2/4/0) | 12 |
| Planner — one plan per week, no lost edit | 16 (1/1/6/8) | 08, 09 |
| Planner — shuffle | 3 (0/0/3/0) | 26 |
| Planner — the week between planner and list | 7 (0/0/4/3) | 26 |
| Shopping list — persistence | 14 (2/2/9/1) | 06, 07 |
| Shopping list — ingredient names and canonical key | 11 (0/1/8/2) + 1 (see below) | 18, 19, 20 |
| Shopping list — list, pantry and cooking agree | 13 (0/2/8/3) | 21, 22, 23 |
| Pantry — form, quantities, warnings | 16 (1/0/4/11) | 10 |
| Pantry — concurrent stock writes | 3 (0/1/2/0) | 21 |
| Cooking — reliable timers | 5 (0/1/3/1) | 24 |
| Cooking — sessions and statistics | 14 (0/0/8/6) | 25 |
| Cross-cutting — no network or failed read | 12 (0/0/11/1) | 27, 28 |
| Cross-cutting — family profile | 7 (0/0/3/4) | 30 |
| Cross-cutting — startup and repeated reads | 5 (0/0/2/3) | 31 |
| Interface — shell (fixed bars, navigation, login, 404) | 9 (0/1/1/7) | 32 |
| Interface — colors, dark theme, touch, accessibility | 20 (0/0/4/16) | 33 |
| Maintenance — documentation the code contradicts | 23 (0/1/1/21) | 34, and each spec for its own area |
| Maintenance — tests and tooling | 3 (0/0/0/3) | 34 |
| Maintenance — dead code | 24 (0/0/0/24) | elision after spec 34 (§ 10), except the items a spec takes |

**Discarded (4), 2026-12-10:**
- *The landing page shows «Registrati» with registrations closed* — refuted: `next.config.js`
  redirects `/` to `/ricette` before `src/app/page.tsx` can render; the page is dead code and
  goes to the elision.
- *Editing the servings leaves kcal and macros per serving unchanged* and *re-estimating needs
  the fields emptied by hand* — already decided: the fill-the-gaps rule of the nutrition estimate
  (`useEstimateNutrition.ts`, CLAUDE.md «Nutrition») accepts a stale estimate on purpose.
- *An ad-hoc shopping group stays a snapshot after the recipe changes* — already decided: the
  snapshot is the documented design (`types/index.ts`, AGENTS.md).

**Brought back (1), 2026-12-10:** *pesca/pesce and grana/grano share one canonical key* had been
set aside as the accepted limit written in `doc/guide/pantry-matching.md`; the owner overturned
that limit (D53) and the defect is closed by spec 19.

**Deferred (1):** the blue tints of the Pesce, Bevande and Surgelati departments against the
no-cold-colors rule of DESIGN.md — the owner moved the choice to the session that plans the
redesign (D37).

## 4. Decisions

`D` = taken by the owner (words in quotes are theirs). `A` = adopted by the planner as low-risk
and declared reversible. All dated 2026-12-10.

### The series

- **D1** — The series lives in `doc/evoluzioni/`, index `00-INDICE.md`.
- **D7** — Every package is to be fixed; only the four items of § 3 are discarded.
- **D8** — Order: «Prima l'assistente AI», then what loses data (list, plan, pantry, quantities in
  steps), then security, then the rest.
- **D9** — The repo is public: «Spec complete, ordine normale» — the security specs are tracked
  with full detail, in the order of D8.
- **A4** — Dead code is not a spec: one elision session after spec 34. A spec takes a dead item
  only when it is rewriting that file anyway (§ 10 lists who took what).

### AI assistant

- **D2** — «Aumentiamo il max_tokens anche di tanto, ciò che importa è la qualità»: the response
  ceilings of the AI routes are raised generously; cost is not the constraint.
- **D3**, **D42** — Real Anthropic calls authorized for measuring in the planning session: 10, then
  12 more. 18 were used (§ 9).
- **D61** — Real calls for the verification of the implementation sessions: «Tutte e 15» —
  2 for spec 01, 11 for spec 02, 2 for spec 03, always on invented requests. Any call beyond those
  needs a new consent.
- **D4** — Waiting in chat: «Animazione con fasi». No live text; an animation whose phase message
  changes; the reply appears whole at the end.
- **D10** — The Vercel project is on the Hobby plan.
- **D17** — AI-written steps: «Un passo per fase» — one step gathers the actions of one phase of
  work, no longer one action per step; one timer per step.
- **D23** — AI titles stay as the model writes them; only an all-capitals title is lowered.
- **D24** — A rest time («20 min + 12 ore di riposo») is not preparation time: «Conta solo il
  lavoro»; the rest goes in the step and in the notes.
- **D31** — AI assistant page: «Resta tutto finché non chiudo» — each tab keeps its state while
  the user moves around the app; it is lost only on closing or reloading, after a confirmation
  when something is unsaved.
- **D32** — A failed chat send: «Testo e foto tornano nel campo»; the error is a notice, not a
  chat bubble.
- **D33** — A new extraction with unsaved recipes in preview: «Le nuove si aggiungono».
- **D68** — Signing out with unsaved recipes or an unsaved chat in the AI assistant: «Sì, chiede
  conferma».
- **D41** — Missing servings in an AI recipe: «facciamo in modo che questo caso non capiti se
  possibile» — servings become mandatory in the model's output (it estimates them when the source
  is silent).
- **D43** — Adjectives and preparations of an ingredient («morbido», «tritato», «sgocciolati») go
  «nel passo, non nel nome»; the name keeps only what changes the product to buy («pomodori
  pelati», «farina 00»).

### Installing the app

- **D5** — «Installa l'app» lives in a new «Impostazioni» page, reachable from «Altro» and from
  the sidebar, which gathers theme and installation.
- **D6** — Name under the icon: «Ricettario»; the full name stays «Il Mio Ricettario».
- **D62** — The theme selector lives «Solo in Impostazioni»: it leaves the sidebar footer and the
  «Altro» sheet.
- **A1** — The installed app needs the network: no offline use.
- **A2** — On iPhone the button opens three-step instructions (Apple exposes no install call).
- **A3** — No service worker. On Android the page has two paths, both specified: the browser's
  install dialog when `beforeinstallprompt` has fired, the manual steps otherwise.

### Shopping list

- **D29** — «Azzera spunti» clears everything on screen: the week and the «Voglio preparare
  questo» groups.
- **D30** — The list opens on the last week seen in the planner, with a «Questa settimana»
  button; a fresh start of the app goes back to the current week.
- **D45** — Checks made without network: «Registro subito» — a local log of the checks alone,
  surviving the app being closed, enters this series (spec 29).
- **D50** — «Voglio preparare questo» pressed again on a recipe already in the list: «Chiedi e
  conserva» — the button reads «Già in lista · Aggiorna», asks, and the unchanged items keep
  their check.
- **D51** — A note in brackets in an ingredient name is ignored when comparing ingredients only
  if it belongs to a closed list of preparation notes (morbido, fuso, freddo, tritato, a cubetti,
  a temperatura ambiente, circa, facoltativo…); «(pelati)» and «(tipo 1)» stay different products.
- **D52** — «Olio d'oliva» and «olio di oliva» are the same item.
- **D53** — Pesca/pesce and grana/grano are separated. Overturns the limit accepted in
  `doc/guide/pantry-matching.md`.
- **D54** — An ingredient the department dictionary does not know takes the department of its
  nearest entry («Parmigiano grattugiato» → Latticini).
- **D56** — After «Aggiungi alla dispensa» the app remembers the item was already added: it stays
  checked and is not offered again in that week.
- **D67** — The local log of offline checks holds «Solo le spunte»: no quantity is kept on the
  device, so the «Spuntato con…» note does not appear for a check replayed after reopening.
- **D58** — Ingredients needed only by meals already cooked move to a closed «Già cucinato»
  section at the bottom of the list.
- **D59** — Wrong sums in the list («1.000 g + 200 g» shown as «201 g») are corrected for every
  plan, old weeks included. The legacy invariant stays on scaling, not on summing.

### Planner

- **D26** — Generating or creating a plan on a week that already has one: «Sostituisce, con
  conferma». A week has one plan.
- **D28** — A meal pointing to a deleted recipe shows «Ricetta eliminata» in its cell with an
  action; the shopping list skips that meal and says so in one line.
- **D38** — Shuffle with few in-season recipes in the preferred category: «Usa anche le fuori
  stagione».
- **D44** — Two phones editing the same plan: «Unire da sole» — edits to different meals all
  stay; on the same meal the last one wins.

### Recipes

- **D15** — Difficulty and tags: «Previsti, li tengo» — they stay written; only the default
  difficulty is aligned across the flows. Their visible part belongs to the redesign.
- **D22**, overturned the same day by **D46** — Leaving the recipe form with unsaved changes:
  «Conferma più bozza». The first answer («Conferma prima di uscire», no draft) was withdrawn
  once it was clear a confirmation cannot reliably cover the phone's Back gesture. The draft
  lives in `sessionStorage`.
- **D25** — In the recipe list a season filter also shows the «Tutte le stagioni» recipes.
- **D65** — A recipe saved with no season counts as «Tutte le stagioni»: «Sì, sotto ogni stagione»,
  in the recipe list and in the planner picker, as the shuffle already does.
- **D27** — Deleting a recipe with a cooking in progress: «Avvisa e chiude la cottura».
- **D60** — «1 pizzico» and «1 presa» do not multiply with the servings.

### Pantry and cooking

- **D18** — End of a timer: «Suono e vibrazione» — a sound repeating until «Fatto» is tapped,
  vibration where the phone allows it; no permission, no system notification.
- **D66** — A finished timer nobody attends to: «Tace dopo 10 minuti»; «Tempo scaduto» stays on
  screen until «Fatto» is tapped. Narrows D18.
- **D19** — Running timers live on the device and survive a reload; nothing more is written to
  Firestore.
- **D20** — Opening the cooking mode of a recipe that already has a session: «Chiedi se è
  vecchia» — over 12 hours it asks «Riprendi» or «Ricomincia», showing since when it is open.
- **D34** — «In scadenza» means within 7 days, everywhere.
- **D35** — Inside a department the pantry lists first what expires, then the rest alphabetically.
- **D63** — A finished product (quantity 0) that still has an expiry date goes «In fondo, con i
  finiti».
- **D55** — Starting a cooking from the cookbook while the recipe is in the week's plan: the app
  asks «Per quale pasto?» with one tap (the week's meals, «Voglio preparare questo», «Fuori dal
  piano»).
- **D57** — A «Voglio preparare questo» group just cooked closes into «Cucinata il…» with «Togli
  dalla lista»; it never disappears by itself.

### Security and accounts

- **D11** — Registrations were closed by the owner through the Vercel environment variable, which
  hides the form only. The server-side gap is real and spec 14 closes it for the AI routes.
- **D12** — Only the accounts the owner lists may use the AI.
- **D13** — Whether `test@test.com` exists in production: «Non lo so» — the spec blocks it
  server-side and gives the owner the check to run.
- **D14** — Recipe photos: «Abbandonata, si toglie» — the Storage layer, its rules and its
  emulator leave the code; `images` is no longer written.
- **D16** — Account deletion: «Solo correggere il README» — none is built; the README stops
  promising it.
- **D47** — With the list of allowed accounts empty or unset the AI stays «Accesa per tutti»; the
  protection starts when the owner sets the list.
- **D48** — No daily cap per account. A monthly spending limit in the Anthropic console is an
  owner's step.
- **D49** — The Firebase service-account key: «Sì, toglila» — the server verifies the ID token
  without it; the owner revokes the key after the release. A future server-side reader of
  Firestore (an assistant that loads the recipe itself) will not have the Admin SDK.
- **D64** — Which key is revoked: «Ne tengo una sul computer» — the key used on Vercel is revoked;
  the owner keeps a separate one on their own computer only, for the mirror tool. Narrows D49.

### Interface

- **D21** — On a phone the top header keeps scrolling away with the page; the bottom bars
  («Salva» in the form, the cooking bar) become truly fixed. Code and documents that say
  otherwise are corrected.
- **D36** — Italic titles: «Corsivo vero» — the drawn italic of Bodoni Moda is loaded.
- **D37** — Blue department tints: «Decidi nel redesign».
- **D39** — Sheets and dialogs: «Animali» — they get a short transition, off under «riduci
  movimento».
- **D40** — Sidebar: a group «Organizza» with Pianificatore, Lista della spesa and Dispensa;
  «Strumenti AI» keeps the Assistente AI alone.

### Adopted by the planner (reversible)

- Recipes already saved with a malformed quantity («1, 5 kg») are not migrated; reads tolerate
  them.
- A deleted category leaves a tolerated orphan id on its recipes, pruned on read and on save.
- The week being viewed is remembered between planner and list for the whole app session; both go
  back to the current week on a fresh start of the app and when the calendar week has changed
  since it was remembered.
- Stale cooking sessions are only flagged («Ultima attività», «Ferma da N giorni» after 7 days),
  never pruned by the app.
- A pantry item at quantity 0 is allowed in the single form; a row at 0 is left out of a batch.
- A family member removed from the profile triggers no warning on the plans («never auto-clean»
  stands).
- The shell renders before `users/{uid}` has been read. Statistics keep reading the full history.
- Copying a plan: a meal pointing to a deleted recipe is dropped with a notice; a meal holding an
  unsaved AI recipe is copied empty; legacy courses are kept.
- A failed plan save puts the cell back to what is saved and says so. With an empty cookbook
  «Genera» is disabled with an invitation.
- In the release week of the new canonical key, a row merged from two is checked only if both
  parts were.
- «Acqua (circa)» and «Ghiaccio (cubetti)» are hidden like plain water, through a closed list of
  notes.
- A variant's link to its recipe lives in the meal editor only. Contended stock goes first to the
  week's meals, nearest first, then to the «Voglio preparare questo» groups.
- An orphan quantity token in a step renders nothing; the form puts the quantity back as text
  when the ingredient is removed. In cooking, a quantity that cannot be adapted is marked «(non
  adattata)».
- The recipe form edits the notes, not the difficulty. Free text sent to the AI is capped at
  30,000 characters.
- A manual list item added on a week that has no plan yet is merged into the plan when one appears.
  When the week's list fails to load but the «Voglio preparare questo» groups do load, the groups
  stay visible and usable under the notice.
- «Adatta step esistenti» skips a bare number that is not followed by the ingredient's name
  («cuoci 2 minuti»). In cooking, a compound quantity («1 kg e 200 g») is marked «(non adattata)».
- «Continua» from «In cucina» always resumes without asking; the question of D20 is asked when
  entering from the recipe. A cooking closed elsewhere answers «Questa cottura è già stata chiusa
  altrove.». «Termina cottura» with the pantry unreadable from the server stops, writes nothing
  and says the connection is needed.
- A check replayed from the offline log is put back even if another phone removed it meanwhile
  (the log expires after 24 hours).
- `vercel.json` gains `"fluid": true` and the AI routes export `maxDuration = 300`.
- Sage text on a sage tint that falls under 4.5:1 in the dark theme becomes normal text on the
  tint.
- `scripts/collaudo-finestre.mjs` supports Windows only, and says so. The Firebase Hosting option
  leaves SETUP.md. Where a document describes flattened panels on a phone and the code does not
  flatten them, the document is corrected.

## 5. Order and dependencies

The specs are implemented in numerical order, one session each. «Depends on» lists the specs whose
code or contracts the spec starts from: a spec never starts before every spec it names has been
merged. The number is also the only order in which the specs were checked against one another, so
a spec is not moved ahead of a lower number even when it does not name it.

| # | Spec | Depends on | Size | Model · effort | Status |
|---|---|---|---|---|---|
| 01 | [AI recipe schema and adapter; format-recipe and extract-recipes deliver JSON](01-ai-recipe-schema-format-extract.md) | none | M | Opus 5.5 · medium | live |
| 02 | [Chat delivers through the consegna_risposta tool; phased waiting animation](02-ai-chat-delivery-phases.md) | 01 | L | Opus 5.5 · medium | live |
| 03 | [AI routes: durations, truncation and error mapping on all six routes](03-ai-transport-errors.md) | 01, 02 | M | Opus 5.5 · medium | live |
| 04 | [AI assistant page: preview, saving and chat client state](04-ai-assistant-page-state.md) | 01, 02, 03 | L | Opus 5.5 · medium | live |
| 05 | [Installable app (web manifest, icons) and the new Impostazioni page](05-install-settings.md) | none | M | Sonnet 5.5 · medium | live |
| 06 | [Shopping list persistence: per-item writes, no resurrected or lost state](06-shopping-persistence-circuit.md) | none | L | Opus 5.5 · medium | live |
| 07 | [Shopping list companions: department override write, invalidation after recipe edits, re-adding a recipe](07-shopping-persistence-companions.md) | 06 | M | Opus 5.5 · medium | live |
| 08 | [Meal plan: one plan per week, guarded generation, explicit loading and error states](08-plan-week-uniqueness-loading.md) | 06 | M | Opus 5.5 · medium | live |
| 09 | [Meal plan: one transactional write door, per-slot merge across devices, rollback](09-plan-transactional-writes.md) | 08 | M | Opus 5.5 · medium | live |
| 10 | [Pantry: edit form, quantities, expiry thresholds and ordering](10-pantry-form-quantities.md) | none | L | Opus 5.5 · medium | live |
| 11 | [Step quantities: boundary-safe token substitution, orphan tokens](11-step-quantity-tokens.md) | 01, 02, 10 | M | Opus 5.5 · medium | live |
| 12 | [Deleted recipes: cooking sessions, plan slots and lists that still point to them](12-deleted-recipe-references.md) | 06, 07, 08, 09 | L | Opus 5.5 · medium | live |
| 13 | [Firestore rules (userId immutable), first-access seeding, Storage layer removed](13-firestore-rules-first-access.md) | 01, 04, 09 | M | Opus 5.5 · medium | live |
| 14 | [AI routes: who may call them, input limits, token verification without the service account](14-ai-route-access.md) | 01, 02, 03, 04, 13 | M | Opus 5.5 · medium | live |
| 15 | [Recipe form: state isolated from refetches, exit confirmation plus draft, differential save](15-recipe-form-state.md) | 03, 04, 07, 08, 09, 11, 12, 13 | L | Opus 5.5 · medium | live |
| 16 | [One quantity parser for scaling, aggregation and pantry comparison](16-quantity-parser.md) | 07, 08 | M | Opus 5.5 · medium | live |
| 17 | [Categories, seasons and list filters](17-categories-seasons-filters.md) | 04, 08, 09, 13, 15 | L | Opus 5.5 · medium | live |
| 18 | [Canonical ingredient key: literal-output tests and guards before any change](18-canonical-key-guards.md) | 06, 07, 10, 15, 16 | S | Opus 5.5 · medium | live |
| 19 | [Canonical ingredient key v2 with frozen v1 dual read](19-canonical-key-v2.md) | 06, 07, 10, 11, 12, 15, 16, 18 | L | Opus 5.5 · medium | live |
| 20 | [Departments: nearest-entry fallback; trivial items with notes](20-department-fallback-trivial-notes.md) | 06, 07, 10, 16, 18, 19 | S | Opus 5.5 · medium | live |
| 21 | [Pantry stock: transactional writes and idempotent end of cooking](21-pantry-stock-transactions.md) | 07, 10, 12, 13, 18, 19, 20 | M | Opus 5.5 · medium | live |
| 22 | [Cooking target: which meal is being cooked, for how many people, and the cooked mark](22-cooking-target-cooked-marks.md) | 06, 07, 08, 09, 12, 21 | L | Opus 5.5 · medium | live |
| 23 | [Shopping list: pending needs, stock allocation across rows, already-added memory](23-pantry-allocation-list.md) | 06, 07, 08, 10, 12, 16, 19, 21, 22 | L | Opus 5.5 · medium | live |
| 24 | [Cooking timers: audible end, survive reload and screen lock](24-cooking-timers.md) | 05, 11, 12, 13, 21, 22 | M | Opus 5.5 · medium | live |
| 25 | [Cooking sessions and statistics: stale sessions, resume or restart](25-cooking-sessions-stats.md) | 12, 15, 21, 22, 24 | M | Opus 5.5 · medium | live |
| 26 | [Planner shuffle fixes and the week handed from planner to shopping list](26-planner-shuffle-week-handoff.md) | 06, 08, 09, 12, 17, 22, 23 | M | Opus 5.5 · medium | live |
| 27 | [No fake empties: server-certified reads and distinct offline, error and empty states](27-offline-certified-reads.md) | 01, 04, 06, 08, 09, 10, 12, 13, 15, 17, 21, 22, 23, 24, 25, 26 | L | Opus 5.5 · medium | live |
| 28 | [Guarded creations and pending writes: double-tap lock, write timeout, network indicator](28-offline-guarded-writes.md) | 06, 08, 09, 10, 12, 19, 21, 22, 23, 24, 25, 27 | M | Opus 5.5 · medium | live |
| 29 | [Shopping list: a local log of checks that survives closing the app offline](29-shopping-offline-check-log.md) | 04, 06, 07, 15, 19, 23, 26, 27, 28 | M | Opus 5.5 · medium | live |
| 30 | [Family profile fixes](30-family-profile.md) | 13, 14, 22, 27, 28 | M | Opus 5.5 · medium | live |
| 31 | [Startup and repeated reads](31-startup-reads-performance.md) | 04, 06, 07, 08, 09, 13, 15, 17, 22, 25, 27, 28, 29, 30 | M | Opus 5.5 · medium | live |
| 32 | [App shell: fixed bottom bars, navigation groups, login and 404](32-app-shell.md) | 04, 05, 12, 13, 17, 24, 27, 28, 29, 31 | M | Opus 5.5 · medium | live |
| 33 | [Colors, dark theme, touch targets, accessibility, real italics, sheet animations](33-colors-touch-a11y.md) | 01, 02, 04, 05, 10, 12, 15, 16, 17, 24, 27, 32 | M | Sonnet 5.5 · medium | live |
| 34 | [Documentation that the code contradicts; test and tooling fixes](34-docs-tests-alignment.md) | 01, 02, 03, 04, 05, 06, 08, 09, 10, 12, 13, 14, 15, 17, 19, 21, 22, 23, 24, 25, 27, 30, 32, 33 | M | Opus 5.5 · medium | live |

34 specs: 32 on Opus 5.5 and 2 on Sonnet 5.5, all at medium effort; 11 of size L, 21 of size M, 2 of size S.
Specs 01, 05, 06 and 10 depend on nothing and open four independent lines (AI, install, shopping
list, pantry); from 27 on every spec rewrites screens that earlier specs left, so the order there
is strict. The real Anthropic calls the owner authorized for the verifications (D61) are 2
in spec 01, 11 in spec 02 and 2 in spec 03; no other spec makes one.

## 6. Shared contracts

A shared contract is a name that one spec creates and another spec uses or changes. It is used
**identical**: same name, same signature, same file. Each entry gives the file, the spec that
creates it («born»), the specs that use it, the specs that change it, and the areas of the next
planning session it serves (§ 8). The signature is the one in force after the last spec that
changes it; where a spec runs before that change, the note says which form it finds. Each
signature stays on one line so that a grep finds it. Names local to a page or a hook are listed
when a later spec edits around them: the note says they are local, and they have no import path.


### Born in 01 — AI recipe schema and adapter; format-recipe and extract-recipes deliver JSON

- **AiRecipe / AI_RECIPE_SCHEMA / AI_RECIPES_OUTPUT_SCHEMA / validateAiRecipes / readAiRecipesOutput** — `src/lib/utils/ai-recipe-schema.ts` · born 01 · used by 02 · `assistente-ai-ricetta`
  `interface AiRecipe { title: string; servings: number | null; prepTimeMinutes: number | null; cookTimeMinutes: number | null; ingredients: { ref: number; name: string; quantity: string; section: string | null }[]; steps: { text: string; section: string | null; durationMinutes: number | null }[]; notes: string | null; equipment: string[] }; validateAiRecipes(values: unknown[]): { recipes: AiRecipe[]; invalid: number }; readAiRecipesOutput(text: string): { ok: true; recipes: AiRecipe[]; invalid: number } | { ok: false }`
- **aiRecipesToParsed / normalizeAiQuantity** — `src/lib/utils/ai-recipe-adapter.ts` · born 01 · used by 02, 04 · `assistente-ai-ricetta`
  `aiRecipesToParsed(recipes: AiRecipe[], newId?: () => string): { recipes: ParsedRecipe[]; dropped: number }; normalizeAiQuantity(quantity: string): string`
- **streamMessageWithToolLoop / AiPhase / StreamLoopResult** — `src/lib/api/claude-stream-loop.ts` · born 01 · used by 02, 03, 04, 34 · changed by 03 · `assistente-ai-ricetta`
  `type AiPhase = 'thinking' | 'searching' | 'writing'; streamMessageWithToolLoop(anthropic: Anthropic, params: Anthropic.Messages.MessageStreamParams, options?: { onPhase?: (phase: AiPhase) => void; maxContinuations?: number; label?: string }): Promise<StreamLoopResult>; StreamLoopResult = { blocks: ContentBlock[]; stopReason: StopReason | null; truncated: boolean; usage: Usage[]; continuations: number }`
- **isTruncated** — `src/lib/utils/claude-blocks.ts` · born 01 · used by 02, 03 · `assistente-ai-ricetta`
  `isTruncated(stopReason: string | null | undefined): boolean`
- **deliverAiRecipes / AI_UNREADABLE_ERROR / AI_TRUNCATED_EMPTY_ERROR** — `src/lib/api/deliver-ai-recipes.ts` · born 01 · used by 02 · `assistente-ai-ricetta`
  `deliverAiRecipes(result: { blocks: unknown[]; truncated: boolean }, label: string): { ok: true; recipes: ParsedRecipe[]; dropped: number; truncated: boolean } | { ok: false; error: string }`
- **RECIPE_FIELD_RULES** — `src/lib/api/ai-recipe-prompts.ts` · born 01 · used by 02 · `assistente-ai-ricetta`
  `const RECIPE_FIELD_RULES: string`
  Imported by `format-recipe` and by the chat; never by `extract-recipes`.
- **maxDuration = 300 + vercel.json fluid** — `src/app/api/format-recipe/route.ts`, `src/app/api/extract-recipes/route.ts`, `vercel.json` · born 01 · used by 02, 03 · changed by 02, 03 · `assistente-ai-ricetta`
  `export const maxDuration = 300`
  A literal in each AI route file: 01 writes it in the two recipe routes, 02 in the chat, 03 in
  the three small routes. `vercel.json` gains `"fluid": true` (01).
- **openTourWindows (options)** — `scripts/collaudo-finestre.mjs` · not touched by the series (amended on 2026-12-18) · `redesign`
  `openTourWindows(options: { email: string; password: string; windows: { url: string; title?: string }[]; base?: string; minutes?: number; width?: number; height?: number }): Promise<string>`
  Until 2026-12-18 specs 01, 13, 24, 27 and 33 added six options to it (`prepareContext`, `afterSignIn`,
  `localStorage`, `afterOpen`, `colorScheme`, `reducedMotion`) for the windows of the owner's tour. Phase F
  is now captured by the `collaudo` skill, whose plan does those things (`prepara`, the steps of `accesso`
  and of an item, a `script` step, `tema`, `video`): the script stays as it is, for a live window on
  request (`WORKFLOW.md` § 3). Spec 34 still fixes its `--chiudi` (`closeTourWindows`, below).

### Born in 02 — Chat delivers through the consegna_risposta tool; phased waiting animation

- **read-ai-stream protocol** — `src/lib/utils/read-ai-stream.ts` · born 02 · used by 03, 04, 14, 15 · changed by 03 · `assistente-ai-ricetta`
  `AiStreamEvent = AiPhaseEvent | AiResultEvent | AiErrorEvent; AiStreamErrorCode = 'truncated'|'refusal'|'upstream'|'invalid'; AiClientErrorCode = AiStreamErrorCode | 'http' | 'network'; AiStreamError(message: string, code: AiClientErrorCode, status: number | null = null); readAiStream(response: Response | Promise<Response>, onPhase?: (p: AiPhase) => void): Promise<AiResultEvent>; httpErrorMessage(status); AI_STREAM_CONTENT_TYPE`
- **aiStreamResponse / encodeAiStreamEvent / AI_UPSTREAM_ERROR** — `src/lib/api/ai-stream-response.ts` · born 02 · used by 03, 14 · `assistente-ai-ricetta`
  `aiStreamResponse(run: (emit: (p: AiPhase) => void, signal: AbortSignal) => Promise<AiResultEvent | AiErrorEvent>, options?: { heartbeatMs?: number; label?: string }): Response`
- **chat delivery tool** — `src/lib/utils/chat-delivery.ts` · born 02 · used by 03, 04, 14 · `assistente-ai-ricetta`
  `CHAT_DELIVERY_TOOL, DELIVERY_TOOL_NAME, chatDeliveryInputSchema, findDelivery, buildChatMessages(history: unknown, current: ContentBlockParam[]): MessageParam[], chatTurnOutcome(loop: { blocks; stopReason; truncated }, context: ChatTurnLogContext): AiResultEvent | AiErrorEvent, serializeDeliveryForHistory, parseHistoryDelivery, deliveryReply, plainChatMessage, MAX_HISTORY_ENTRIES`
- **AiPhaseIndicator and label sets** — `src/components/ui/ai-phase-indicator.tsx` · born 02 · used by 04, 33 · changed by 04 · `assistente-ai-ricetta` `redesign`
  `AiPhaseIndicator, AiWaitStage, AiWaitLabels, CHAT_WAIT_LABELS, TEXT_WAIT_LABELS, PDF_WAIT_LABELS`
  04 removes `'enriching'` from `AiWaitStage`; 33 makes the animation respect reduced motion.

### Born in 03 — AI routes: durations, truncation and error mapping on all six routes

- **startAiDeadline / createAiClient / AiDeadline** — `src/lib/api/ai-transport.ts` · born 03 · used by 14 · `assistente-ai-ricetta`
  `startAiDeadline(route: AiRouteName, now?: () => number, budgetMs?: number): AiDeadline; createAiClient(apiKey: string, deadline: AiDeadline, abortSignal?: AbortSignal): Anthropic`
- **classifyAiError / AiFailure / aiErrorResponse / AI_CONFIG_ERROR** — `src/lib/api/ai-errors.ts` · born 03 · used by 14 · `assistente-ai-ricetta`
  `classifyAiError(error: unknown, context?: { deadline?: AiDeadline | null; input?: AiRequestInput }): AiFailure; interface AiFailure { reason: AiFailureReason; status: number; code: AiStreamErrorCode; message: string; retryAfterSeconds: number | null }; aiErrorResponse(failure: AiFailure): NextResponse`
- **readAiHttpError** — `src/lib/utils/read-ai-stream.ts` · born 03 · used by 14 · `assistente-ai-ricetta`
  `readAiHttpError(response: Response): Promise<AiStreamError>`
- **requestNutritionEstimate** — `src/lib/utils/recipe-parser.ts` · born 03 · used by 04, 15 · changed by 04 · `assistente-ai-ricetta`
  `requestNutritionEstimate(recipeTitle: string, ingredients: Ingredient[], servings: number, options?: AiRequestOptions): Promise<RecipeNutritionEstimate>`
  03 creates it with three parameters; 04 adds the optional `options` (`AiRequestOptions`, same
  file), which 15 also uses.
- **fake Anthropic / FAKE_ANTHROPIC_PORT** — `e2e/support/fake-anthropic.mjs`, `e2e/support/demo-project.mjs` · born 03 · used by 04, 14 · changed by 14 · `assistente-ai-ricetta`
  `FAKE_SCENARIOS; fakeAnthropicAnswer(rawBody); startFakeAnthropic(port?) → { hits(word), close() }; export const FAKE_ANTHROPIC_PORT = 3189`

### Born in 04 — AI assistant page: preview, saving and chat client state

- **ai-assistant-state helpers** — `src/lib/utils/ai-assistant-state.ts` · born 04 · used by 13, 14, 15, 17 · changed by 13, 14, 15, 17 · `assistente-ai-ricetta`
  `normalizeCategoryNames(names: readonly string[]): string[]; buildRecipeDataFromPreview(entry: PreviewEntry, categoryIds: readonly string[]): Omit<Recipe, 'id' | 'userId' | 'createdAt' | 'updatedAt'>; beginChatTurn<A extends ChatAttachment>(state: ChatTurnState<A>, turnId: string): { state: ChatTurnState<A>; text: string; attachments: A[] } | null; hasUnsavedAssistantWork(input: UnsavedWorkInput): boolean`
  13 removes the `images` line from `buildRecipeDataFromPreview`; 14 adds
  `isChatDraftTooLong(draftText: string): boolean` to the same file.
- **cookbook-context** — `src/lib/utils/cookbook-context.ts` · born 04 · used by 14, 17 · changed by 17 · `assistente-ai-ricetta`
  `summarizeCookbook(recipes: readonly Pick<Recipe, 'title' | 'ingredients' | 'seasons' | 'season'>[], maxRecipes: number = COOKBOOK_CONTEXT_MAX_RECIPES): CookbookSummaryEntry[]; sanitizeCookbookSummary(raw: unknown): CookbookSummaryEntry[]; buildCookbookContext`
- **resolveCategoryIds** — `src/lib/firebase/categories.ts` · born 04 · used by 17 · `assistente-ai-ricetta`
  `resolveCategoryIds(userId: string, names: readonly string[], resolveOne: (userId: string, name: string) => Promise<string> = createCategoryIfNotExists)`
- **useAiAssistant store / useAiAssistantHasUnsavedWork / AiAssistantContext** — `src/lib/hooks/useAiAssistant.ts` · born 04 · used by 14, 15, 17, 29, 31, 32 · changed by 17, 31 · `assistente-ai-ricetta`
  `useAiAssistant(): { state: AiAssistantState; actions: AiAssistantActions }; useAiAssistantHasUnsavedWork(): boolean; aiAssistantStore; AiAssistantContext`
  `useAiAssistantHasUnsavedWork` is the flag behind the sign-out confirmation (D68): the header
  reads it in 04, the startup notice's «Esci» in 31. 31 removes `onCategoriesChanged` from
  `AiAssistantContext`.
- **existingRecipes request field** — `src/app/api/chat-recipe/route.ts` · born 04 · used by 14, 34 · changed by 14 · `assistente-ai-ricetta`
  `existingRecipes: CookbookSummaryEntry[]`
  Sent on every `POST /api/chat-recipe` turn and placed as the last system text block; 14
  validates it with the other inputs.

### Born in 05 — Installable app (web manifest, icons) and the new Impostazioni page

- **app identity constants** — `src/lib/utils/app-identity.ts` · born 05 · used by 33 · `redesign`
  `APP_NAME, APP_SHORT_NAME, THEME_COLOR_LIGHT = '#F9F4EE', THEME_COLOR_DARK = '#110C08', MANIFEST_ICONS; buildWebManifest(): MetadataRoute.Manifest`
- **Route /impostazioni** — `src/app/(dashboard)/impostazioni/page.tsx` · born 05 · used by 24, 32, 33 · changed by 32, 33 · `redesign`
  `ImpostazioniPage()`
  Default export; the only place where `ThemePicker` is mounted (D62). 32 names its entry
  `SETTINGS_NAV_ITEM` in `nav-items.ts`; 24 and 33 add or restyle its cards.
- **WORKFLOW § 3 «Browser tests:» line** — `WORKFLOW.md` · born 05 · used by 33 · changed by 06, 08, 11, 20, 21, 22, 25, 26, 29, 31, 32, 33
  One line of `WORKFLOW.md` § 3 with the suite's wall time and test count. Every spec that adds or
  removes a browser test rewrites it, starting from the text the previous spec left; § 3 stays
  under 12,000 characters.

### Born in 06 — Shopping list persistence: per-item writes, no resurrected or lost state

- **setMealPlanShoppingChecked** — `src/lib/firebase/meal-plans.ts` · born 06 · used by 19, 23, 28, 29 · changed by 23, 28 · `lista-spesa`
  `setMealPlanShoppingChecked(planId: string, ids: string[], checked: boolean, quantities: Record<string, string>): Promise<void>`
  06 creates it with the first three parameters; 23 adds `quantities`; 28 tracks the write.
- **setMealPlanPantryIncluded / addMealPlanCustomItem / removeMealPlanCustomItem / mergeMealPlanShoppingState** — `src/lib/firebase/meal-plans.ts` · born 06 · used by 19, 23, 28 · changed by 28 · `lista-spesa`
  `setMealPlanPantryIncluded(planId: string, id: string, included: boolean): Promise<void>; addMealPlanCustomItem(planId: string, item: ShoppingItem): Promise<void>; removeMealPlanCustomItem(planId: string, item: ShoppingItem): Promise<void>; mergeMealPlanShoppingState(planId: string, state: PlanShoppingState): Promise<void>`
- **mutateAdHocShoppingList** — `src/lib/firebase/shopping-adhoc.ts` · born 06 · used by 07, 20, 22, 23, 28, 29 · changed by 28 · `lista-spesa` `redesign`
  `mutateAdHocShoppingList(userId: string, mutate: (list: AdHocShoppingRecipe[]) => AdHocShoppingRecipe[]): Promise<AdHocShoppingRecipe[]>`
- **addRecipeToAdHocShoppingList** — `src/lib/firebase/shopping-adhoc.ts` · born 06 · used by 07, 28 · changed by 07 · `lista-spesa`
  `addRecipeToAdHocShoppingList(userId: string, recipe: Recipe): Promise<'added' | 'updated'>`
  The return type is today's `AddAdHocResult`. 07 rebuilds the body on `upsertAdHocRecipeGroup`.
- **shopping-state pure ops** — `src/lib/utils/shopping-state.ts` · born 06 · used by 07, 19, 20, 22, 23, 28, 29 · changed by 07, 18, 20, 22, 23 · `lista-spesa` `redesign`
  `PlanShoppingState, PlanShoppingOp, AdHocShoppingOp, applyPlanShoppingOp(state: PlanShoppingState, op: PlanShoppingOp): PlanShoppingState, applyPlanShoppingOps, invertPlanShoppingOp, applyAdHocShoppingOp, invertAdHocShoppingOp, localMigrationOps, emptyPlanShoppingState, isPlanShoppingStateEmpty, setAdHocItemChecked, setAdHocItemPantryIncluded, removeAdHocGroup, removeAdHocItem, clearAdHocChecks`
  The last five map an `AdHocShoppingRecipe[]` to an `AdHocShoppingRecipe[]`. Every later list
  feature adds an op here, never a direct write.
- **shoppingListBlocks** — `src/lib/utils/shopping-state.ts` · born 06 · used by 27 · `lista-spesa` `redesign`
  `shoppingListBlocks(planError: boolean, adHocError: boolean, adHocGroupCount: number): ShoppingListBlocks`
  `ShoppingListBlocks` is four booleans: `planBanner`, `adHocBanner`, `content`, `canAddCustom`.
  27 keeps the rule and derives the two error flags from `planState` and `adHocState`.
- **UseShoppingListReturn / ShoppingListQueryData** — `src/lib/hooks/useShoppingList.ts` · born 06 · used by 08, 12, 19, 22, 23, 26, 27, 28, 29 · changed by 12, 19, 20, 22, 23, 27, 28, 29, 31 · `lista-spesa` `redesign`
  `UseShoppingListReturn`
  Today's interface, grown by one spec at a time: 06 adds `planError: boolean`, `adHocError:
  boolean`, `retry: () => void`; 12 `deletedPlanMeals`; 19 `legacyIdsByItemId`; 22 `cookedItemIds:
  Set<string>` and `pendingById: ReadonlyMap<string, PendingNeed>`; 23 `storeInPantry`,
  `pendingQuantities`, `checkedEarlierQuantities`, `storedIds`; 27 `planState: ShoppingPlanState`
  and `adHocState: QueryView`; 29 `pendingCheckCount: number`. 20, 28 and 31 change the body, not
  the shape.
- **seedAdHocGroups / SeedAdHocGroup / deleteMealPlansOf** — `e2e/support/backend.ts` · born 06 · used by 07, 27, 28, 29 · `lista-spesa`
  `seedAdHocGroups(user: TestUser, groups: SeedAdHocGroup[]): Promise<void>; deleteMealPlansOf(user: TestUser): Promise<void>`
- **commitPlanOp / commitAdHocOp** — `src/lib/hooks/useShoppingList.ts` · born 06 · used by 23, 27, 28, 29 · changed by 28, 29 · `lista-spesa`
  Local to the hook: the two functions through which every tap on the list becomes an op, an
  optimistic change and a write. 28 adds `settleAdHoc`/`failAdHoc` inside `commitAdHocOp`; 29's
  edits to the success and catch paths land there.

### Born in 07 — Shopping list companions: department override write, invalidation after recipe edits, re-adding a recipe

- **upsertAdHocRecipeGroup / AdHocUpsertDeps / AdHocUpsertResult** — `src/lib/utils/shopping-state.ts` · born 07 · used by 15, 18, 19, 20, 22, 23 · changed by 15, 18, 20 · `lista-spesa` `redesign`
  `upsertAdHocRecipeGroup(list: AdHocShoppingRecipe[], recipe: Pick<Recipe, 'id' | 'title' | 'ingredients'>, deps: AdHocUpsertDeps): AdHocUpsertResult; interface AdHocUpsertDeps { now: number; newId: () => string }; interface AdHocUpsertResult { list: AdHocShoppingRecipe[]; result: 'added' | 'updated' }`
- **carryOverAdHocItems / isSameAdHocQuantity** — `src/lib/utils/shopping-state.ts` · born 07 · used by 16, 19, 23 · `lista-spesa`
  `carryOverAdHocItems(previous: AdHocShoppingItem[], fresh: AdHocShoppingItem[]): AdHocShoppingItem[]; isSameAdHocQuantity(a: string, b: string): boolean`
- **adHocShoppingQueryKey** — `src/lib/utils/user-profile-queries.ts`, `src/lib/hooks/useAddToAdHocShoppingList.ts` · born 07 · used by 22, 28, 29, 31 · changed by 31 · `lista-spesa`
  `adHocShoppingQueryKey(uid: string): readonly ['adHocShopping', string]`
  07 defines it in the hook file. 31 moves the definition to `user-profile-queries.ts` and
  re-exports it from the hook file, so the import path of 07, 22, 28 and 29 keeps working.
- **useAdHocGroupStatus / AdHocGroupStatus** — `src/lib/hooks/useAddToAdHocShoppingList.ts` · born 07 · used by 20, 22, 31 · `lista-spesa`
  `useAdHocGroupStatus(recipeId: string): AdHocGroupStatus; type AdHocGroupStatus = 'loading' | 'absent' | 'present' | 'error'`
- **seedAdHocGroup** — `e2e/support/backend.ts` · born 07 · used by 12, 20, 21, 22, 23, 31 · `lista-spesa`
  `seedAdHocGroup(user: TestUser, group: SeedAdHocGroup): Promise<void>`
- **setDepartmentOverride (write shape)** — `src/lib/firebase/department-overrides.ts` · born 07 · used by 18, 19, 20 · `lista-spesa`
  `setDepartmentOverride(userId: string, canonicalKey: string, departmentId: string): Promise<void>`
  Writes the nested key only, never the whole map; rejects an empty key.

### Born in 08 — Meal plan: one plan per week, guarded generation, explicit loading and error states

- **PlannerError / PlannerErrorKind / isPlanGoneError / plannerErrorMessage** — `src/lib/utils/planner-errors.ts` · born 08 · used by 09, 12, 22, 28 · changed by 09, 12 · `batch-cooking`
  `class PlannerError extends Error { readonly kind: PlannerErrorKind; readonly planId: string | null; constructor(kind: PlannerErrorKind, message: string = PLANNER_ERROR_MESSAGES[kind], planId: string | null = null) }; isPlanGoneError(err: unknown): boolean; plannerErrorMessage(err: unknown, fallback: string): string`
  `PlannerErrorKind` is `'guard' | 'week-taken' | 'gone' | 'slot-changed' | 'write'`. 08 creates
  the class with a required `message`; 09 gives it the default, and every call form of 08 keeps
  working. Only a `PlannerError`'s own text reaches a toast.
- **getMealPlansByWeek / getMealPlanByWeek / pickCanonicalWeekPlan** — `src/lib/firebase/meal-plans.ts`, `src/lib/utils/meal-plan-slots.ts` · born 08 · used by 09, 22, 26, 27, 34 · changed by 27 · `lista-spesa` `batch-cooking`
  `getMealPlansByWeek(userId: string, weekStartDate: string): Promise<MealPlan[]>; getMealPlanByWeek(userId: string, weekStartDate: string): Promise<MealPlan | null>; pickCanonicalWeekPlan(plans: MealPlan[]): MealPlan | null`
- **PlanContent / buildPlanReplacement / buildPlanCopy / countUnsavedRecipeSlots** — `src/lib/utils/meal-plan-slots.ts` · born 08 · used by 12, 22, 23 · changed by 22, 23 · `batch-cooking`
  `buildPlanReplacement(content: PlanContent): Omit<PlanContent,'weekStartDate'> & Required<Pick<MealPlan,'shoppingCheckedIds'|'shoppingCustomItems'|'shoppingPantryIncludedIds'>>; buildPlanCopy(plan: MealPlan, targetWeekStartDate: string): PlanContent; countUnsavedRecipeSlots(plan: MealPlan): number`
- **replaceMealPlanContent / createMealPlan** — `src/lib/firebase/meal-plans.ts` · born 08 · used by 09, 28 · changed by 28
  `replaceMealPlanContent(planId: string, userId: string, content: PlanContent): Promise<MealPlan>; createMealPlan(userId: string, planData: PlanContent): Promise<string>`
- **recipesReady / getRecipesAvailability** — `src/app/(dashboard)/pianificatore/page.tsx`, `src/lib/utils/planner-flow.ts` · born 08 · used by 04, 09, 12, 27 · changed by 27
  `recipesReady = getRecipesAvailability({ loading, error, count: recipes.length }) === 'ready'; getRecipesAvailability(state: { loading: boolean; error: string | null; count: number }): RecipesAvailability`
- **useMealPlanner creations / loadPlanById / runWeekCreation** — `src/lib/hooks/useMealPlanner.ts` · born 08 · used by 09, 26, 28, 31 · changed by 09, 28, 31 · `batch-cooking`
  `generateShuffledPlan(config, recipes, options?: { replacePlanId?: string | null }): Promise<MealType[]>; createManualPlan(config, options?: { replacePlanId?: string | null }): Promise<void>; loadPlanById(planId: string): Promise<void>`
- **seedWeekPlan / mondayOfWeekFromNow / weekPlans** — `e2e/support/backend.ts` · born 08 · used by 09, 16, 22, 23, 26, 27, 31
  `seedWeekPlan(user: TestUser, plan: { id?: string; weekStartDate: string; slots: Array<Record<string, unknown>>; updatedAt?: Timestamp; shoppingCheckedIds?: string[] | null }): Promise<string>; mondayOfWeekFromNow(weeks); weekPlans(user, week)`

### Born in 09 — Meal plan: one transactional write door, per-slot merge across devices, rollback

- **PlanPatch / PlanOp / mutateMealPlan / runPlanOp** — `src/lib/utils/meal-plan-slots.ts`, `src/lib/firebase/meal-plans.ts`, `src/lib/hooks/useMealPlanner.ts` · born 09 · used by 12, 17, 22, 26, 28, 34 · changed by 28 · `batch-cooking`
  `type PlanPatch = Partial<Pick<MealPlan,'slots'|'activeDays'|'activeMealTypes'>>; type PlanOp = (plan: MealPlan) => PlanPatch | null; mutateMealPlan(planId: string, userId: string, op: PlanOp): Promise<MealPlan>; runPlanOp(op: PlanOp): Promise<void>`
- **buildPlannerRecipeData / withMealType / withSavedNewRecipe** — `src/lib/utils/meal-plan-slots.ts` · born 09 · used by 13, 15, 17, 26 · changed by 13, 15
  `withMealType(plan: MealPlan, mealType: MealType, prefilledSlots: MealSlot[]): PlanPatch | null; withSavedNewRecipe(slots: MealSlot[], dayIndex: number, mealType: MealType, newRecipeTitle: string, recipeId: string): MealSlot[] | null; buildPlannerRecipeData(recipe: ParsedRecipe, categoryIds: string[], seasons: Season[]): Omit<Recipe, 'id' | 'userId' | 'createdAt' | 'updatedAt'>`
  13 removes the `images` line from `buildPlannerRecipeData`; 15 aligns its fields with the recipe
  form.
- **refreshPlan / reportPlanWriteError** — `src/lib/hooks/useMealPlanner.ts`, `src/app/(dashboard)/pianificatore/page.tsx` · born 09 · used by 31
  `refreshPlan: () => Promise<PlanRefreshOutcome>; type PlanRefreshOutcome = 'skipped' | 'unchanged' | 'updated' | 'gone'`
  `reportPlanWriteError(err: unknown, fallback: string): void` is local to the planner page.

### Born in 10 — Pantry: edit form, quantities, expiry thresholds and ordering

- **roundPantryQty / scalePantryQty / parsePantryQty / convertBaseToPantryUnit** — `src/lib/utils/ingredient-matching.ts` · born 10 · used by 21, 23 · `miscele-farine` `batch-cooking`
  `roundPantryQty(value: number): number; scalePantryQty(item: Pick<PantryItem, 'qty' | 'unit'>, remainingRatio: number): number; parsePantryQty(item: Pick<PantryItem, 'qty' | 'unit'>): ParsedQuantity; convertBaseToPantryUnit(baseValue: number, item: Pick<PantryItem, 'unit'>): number`
- **pantry form / willSaveDraftRow** — `src/lib/utils/pantry-form.ts`, `src/lib/utils/pantry-batch.ts` · born 10 · used by 21, 23, 28 · changed by 21 · `lista-spesa`
  `pantryItemToForm(item: PantryItem | null): PantryFormState; pantryFormToWriteData(form: PantryFormState): PantryFormResult; PantryItemWriteData; willSaveDraftRow(row: PantryDraftRow): boolean`
- **seedPantryItem (widened)** — `e2e/support/backend.ts` · born 10 · used by 19, 21, 33 · `lista-spesa`
  `seedPantryItem(user: TestUser, item: { name: string; qty: number; unit: string; categoryId: string; position?: PantryItem['position']; expires?: string | null; notes?: string | null; min?: number; aliases?: string[] }): Promise<string>`
- **Pantry components (CookableSuggestions, StockBar, PantryNotificationsSheet, PantryDesktopSidebar)** — `src/components/pantry/*.tsx` · born 10 · used by 33 · changed by 33 · `redesign`
  Rewritten by 10 together with their tests; 33 restyles them starting from 10's text.

### Born in 11 — Step quantities: boundary-safe token substitution, orphan tokens

- **inlineStepQuantityTokens / resolveSelectedIngredientId** — `src/lib/utils/step-description.ts` · born 11 · used by 15 · `assistente-ai-ricetta`
  `inlineStepQuantityTokens(steps: Step[], removed: Ingredient[]): Step[]; resolveSelectedIngredientId(selections: Record<string, string>, stepId: string, all: Ingredient[]): string | undefined`
- **renderStepLabel** — `src/lib/utils/step-description.ts` · born 11 · used by 24 · `batch-cooking`
  `renderStepLabel(step: Step, ingredients: Ingredient[], originalServings: number, targetServings: number, maxLength: number): string`

### Born in 12 — Deleted recipes: cooking sessions, plan slots and lists that still point to them

- **RecipeRef / resolveRecipeRef / useRecipeLookup** — `src/lib/utils/recipe-refs.ts`, `src/lib/hooks/useRecipeLookup.ts` · born 12 · used by 26, 27 · `redesign`
  `resolveRecipeRef(recipeId: string | null | undefined, storedTitle: string | null | undefined, lookup: RecipeLookup | null): RecipeRef; useRecipeLookup(recipeIds: readonly string[], listed: readonly RecipeRefSource[] | null): RecipeLookup | null`
- **findDeletedPlanMeals / DeletedPlanMeal / DeletedMealsNote** — `src/lib/utils/ingredient-aggregator.ts`, `src/components/shopping-list/DeletedMealsNote.tsx` · born 12 · used by 19, 22 · changed by 22 · `lista-spesa` `redesign`
  `findDeletedPlanMeals(plan: MealPlan, recipesById: Map<string, Recipe>): DeletedPlanMeal[]; DeletedMealsNote({ meals })`
- **firestoreErrorCode / isPermissionDeniedError** — `src/lib/utils/firestore-errors.ts` · born 12 · used by 21, 23, 25
  `firestoreErrorCode(error: unknown): string | null; isPermissionDeniedError(error: unknown): boolean`
- **deleteRecipe / getCookingSessionIdsForRecipe** — `src/lib/firebase/firestore.ts`, `src/lib/firebase/cooking-sessions.ts` · born 12 · used by 24, 32, 34 · `batch-cooking`
  `deleteRecipe(recipeId: string, userId: string, sessionIds: string[]): Promise<'deleted' | 'already-gone'>; getCookingSessionIdsForRecipe(recipeId: string, userId: string): Promise<string[]>`
- **getRecipe null semantics / RecipeNotFound** — `src/lib/firebase/firestore.ts`, `src/components/recipe/recipe-not-found.tsx` · born 12 · used by 25, 27, 32 · changed by 27, 32 · `redesign`
  `getRecipe(recipeId, userId): Promise<Recipe | null>; RecipeNotFound()`
  Signature unchanged, semantics now true: `null` on permission-denied, rethrow otherwise. 27
  reads through `readDoc`; 32 reuses `RecipeNotFound` for an unknown recipe address.
- **seedCookingSession** — `e2e/support/backend.ts` · born 12 · used by 21, 25, 27, 28 · changed by 25 · `batch-cooking`
  `seedCookingSession(user: TestUser, recipeId: string, fields?: { startedAt?: Date; lastUpdatedAt?: Date; servings?: number | null; checkedIngredients?: string[]; checkedSteps?: string[]; pantryDeducted?: boolean }): Promise<string>`
  12 creates it with two parameters; 25 adds the optional `fields` (an absent key is omitted from
  the written document).

### Born in 13 — Firestore rules (userId immutable), first-access seeding, Storage layer removed

- **seedFirstAccess / resolveFirstAccessProfile / FirstAccessProfile / PendingSignUp** — `src/lib/firebase/user-profile.ts`, `src/lib/utils/first-access.ts` · born 13 · used by 27, 30, 31 · changed by 27
  `seedFirstAccess(profile: FirstAccessProfile): Promise<boolean>; resolveFirstAccessProfile(identity: FirstAccessIdentity, pending: PendingSignUp | null): FirstAccessProfile`
- **ownerUnchanged rule** — `firebase/firestore.rules` · born 13 · used by 21 · `batch-cooking`
  `function ownerUnchanged()`
  Rules helper: an update may not change `userId`.
- **createAuthOnlyUser and e2e backend helpers** — `e2e/support/backend.ts` · born 13 · used by 31
  `RestValue, newAccountCredentials, createAuthOnlyUser, uidOfEmail, registerThroughForm, seedOwnedDocument, writeStatusAs, deleteStatusAs`

### Born in 14 — AI routes: who may call them, input limits, token verification without the service account

- **ai-input-schemas** — `src/lib/api/ai-input-schemas.ts` · born 14 · used by 30, 34 · `assistente-ai-ricetta`
  `ChatRecipeInput, FormatRecipeInput, EstimateCaloriesInput, ReorganizeRecipeInput, SuggestCategoryInput, UserCategoriesInput, FamilyProfileInput, AI_JSON_BODY_MAX_BYTES, AI_UPLOAD_BODY_MAX_BYTES, CHAT_HISTORY_*, FAMILY_MEMBERS_MAX, FAMILY_LABEL_MAX_CHARS, FAMILY_NOTES_MAX_CHARS`
- **AI_ALLOWED_UIDS** — `.env.example`, `compose.yaml`, `CLAUDE.md` · born 14 · used by 34 · `assistente-ai-ricetta`
  `AI_ALLOWED_UIDS`
  Server-only environment variable: uids separated by commas, spaces or new lines; `*`, empty or
  unset means everyone (D47).
- **createTestUser options** — `e2e/support/backend.ts` · born 14 · used by 30
  `createTestUser(label, options?: { uid?: string; email?: string }); createAiTestUser(): Promise<TestUser>`

### Born in 15 — Recipe form: state isolated from refetches, exit confirmation plus draft, differential save

- **timestampMillis** — `src/lib/utils/timestamps.ts` · born 15 · used by 25 · `batch-cooking`
  `timestampMillis(value: unknown): number | null`
- **recipe-form-state** — `src/lib/utils/recipe-form-state.ts` · born 15 · used by 17 · changed by 17 · `redesign` `assistente-ai-ricetta`
  `recipeToFormState(recipe?: Recipe): RecipeFormState; buildNewRecipeData(state: RecipeFormState): NewRecipeData; buildRecipePatch(initial: RecipeFormState, current: RecipeFormState, del: () => unknown): Record<string, unknown>`
- **clearRecipeDrafts and the signOut body** — `src/lib/utils/recipe-draft.ts`, `src/lib/context/auth-context.tsx` · born 15 · used by 29, 31 · changed by 29
  `clearRecipeDrafts(storage: DraftStorage): void`
  15 calls it inside a `try/catch` in `signOut`, before `await firebaseSignOut(auth)`; 29 appends
  `clearShoppingCheckLogs()` before the same `await`; 31 empties the query cache when the user
  becomes `null`. Each spec starts from the body the previous one left.
- **seedCategory / seedRecipe extras** — `e2e/support/backend.ts` · born 15 · used by 17, 24 · changed by 17, 24
  `seedCategory(user: TestUser, name: string, options?: { order?: number; color?: string; icon?: string }): Promise<string>`
  15 creates `seedCategory(user, name)` and the `extra` object of `seedRecipe`; 17 adds `options`;
  24 adds `recipe.stepDurations?: Array<number | null>` to `seedRecipe`.

### Born in 16 — One quantity parser for scaling, aggregation and pantry comparison

- **parseQuantity / parseQuantityExpression / scaleQuantityDetailed** — `src/lib/utils/ingredient-aggregator.ts`, `src/lib/utils/quantity.ts`, `src/lib/utils/ingredient-scaler.ts` · born 16 · used by 23 · `miscele-farine` `lista-spesa`
  `parseQuantity(q: string): ParsedQuantity | null; parseQuantityExpression(raw: string): QuantityExpression; scaleQuantityDetailed(q: string, from: number, to: number): { text: string; scaled: boolean }`
- **IngredientListCollapsibleProps.unadaptedIngredientIds** — `src/components/recipe/ingredient-list-collapsible.tsx` · born 16 · used by 25, 33 · changed by 25, 33 · `redesign`
  `unadaptedIngredientIds?: string[]`

### Born in 17 — Categories, seasons and list filters

- **getRecipeCategoryIds / reshuffleSlot / matchesSeason** — `src/lib/utils/recipe-categories.ts`, `src/lib/hooks/useMealPlanner.ts`, `src/lib/utils/meal-plan-shuffle.ts` · born 17 · used by 26
  `getRecipeCategoryIds(recipe, knownCategoryIds?: ReadonlySet<string> | null): string[]; reshuffleSlot(dayIndex, mealType, recipes, knownCategoryIds: ReadonlySet<string> | null); matchesSeason(recipe: Recipe, season: Season): boolean`
- **useCategories / categoriesQueryKey / invalidateCategories** — `src/lib/hooks/useCategories.ts` · born 17 · used by 27, 31 · changed by 27 · `redesign`
  `useCategories(options?: UseCategoriesOptions): UseCategoriesResult; categoriesQueryKey(uid); invalidateCategories(queryClient, uid): Promise<void>`
  `UseCategoriesOptions` carries `enabled?` and `freshRead?`; the result carries
  `knownCategoryIds`. 27 adds `status: QueryView` to the result.

### Born in 18 — Canonical ingredient key: literal-output tests and guards before any change

- **canonicalIngredientKeyV1 / toSlugV1 / V1_AMBIGUOUS_KEYS** — `src/lib/utils/ingredient-key-v1.ts` · born 18 · used by 19 · `miscele-farine` `lista-spesa`
  `canonicalIngredientKeyV1(name: string): string; toSlugV1(key: string): string; V1_AMBIGUOUS_KEYS: ReadonlySet<string>`
- **canMoveRow** — `src/components/shopping-list/DepartmentSection.tsx` · born 18 · used by 19 · `lista-spesa`
  `canMoveRow(row: DepartmentRow): boolean`
  Module-level in the component file, not exported.

### Born in 19 — Canonical ingredient key v2 with frozen v1 dual read

- **canonicalIngredientKey v2 / PREPARATION_NOTE_WORDS** — `src/lib/utils/ingredient-aggregator.ts` · born 19 · used by 20, 21, 23, 28 · changed by 20 · `miscele-farine` `lista-spesa`
  `canonicalIngredientKey(name: string): string; PREPARATION_NOTE_WORDS: readonly string[]`
  Same signature as today, new semantics (version 2). The version-1 function stays frozen in 18's
  `ingredient-key-v1.ts` for the dual read.
- **shoppingItemId / legacyShoppingIdsByItemId** — `src/lib/utils/ingredient-aggregator.ts` · born 19 · used by 20, 23, 34 · `lista-spesa`
  `shoppingItemId(key: string): string; legacyShoppingIdsByItemId(contributions: IngredientContribution[]): Map<string, string[]>`
- **isPlanItemChecked / isPlanItemPantryIncluded / effectivePlanItemIds / planItemIdChange** — `src/lib/utils/shopping-list-ids.ts` · born 19 · used by 23, 29 · `lista-spesa`
  `isPlanItemChecked, isPlanItemPantryIncluded: (id: string, legacyIds: readonly string[], set: ReadonlySet<string>) => boolean; effectivePlanItemIds(itemIds, legacyIdsByItemId, set, isOn): Set<string>; planItemIdChange(itemId, next, legacyIdsByItemId, set, isOn): PlanItemIdChange`

### Born in 20 — Departments: nearest-entry fallback; trivial items with notes

- **classifyIngredientDepartment / nearestDictionaryDepartment** — `src/lib/utils/ingredient-departments.ts` · born 20 · used by 21, 23 · `lista-spesa` `miscele-farine`
  `classifyIngredientDepartment(name, pantryItems, overrides): DepartmentClassification; nearestDictionaryDepartment(canonicalKey: string): string | null`
  `classifyIngredientDepartment` keeps today's signature; the precedence chain gains the
  nearest-dictionary step before `'altro'`.
- **isTrivialIngredient (widened) / hideTrivialAdHocItems** — `src/lib/utils/ingredient-aggregator.ts`, `src/lib/utils/shopping-state.ts` · born 20 · used by 23 · `lista-spesa`
  `isTrivialIngredient(name: string): boolean; hideTrivialAdHocItems(groups: AdHocShoppingRecipe[]): AdHocShoppingRecipe[]`

### Born in 21 — Pantry stock: transactional writes and idempotent end of cooking

- **applyStockChanges / StockChange / PantryCreateData / StockChangesResult** — `src/lib/firebase/pantry.ts`, `src/types/pantry.ts` · born 21 · used by 22, 23, 28 · changed by 28 · `batch-cooking` `lista-spesa`
  `applyStockChanges(userId: string, input: { creations: PantryCreateData[]; changes: StockChange[] }, tx?: Transaction): Promise<StockChangesResult>; StockChangesResult = { applied: Array<{ itemId: string; qty: number }>; skipped: Array<{ itemId: string; reason: 'missing' }> }; StockChange = { itemId: string; op: StockOp; extra?: Partial<Pick<PantryItem, 'categoryId' | 'position' | 'purchased' | 'expires' | 'unit'>>; addAliases?: string[] }`
- **finalizeCookingTx / FinalizeCookingArgs / FinalizeCookingResult** — `src/lib/firebase/cooking-finalize.ts` · born 21 · used by 22, 24, 25, 28, 34 · changed by 22, 28 · `batch-cooking`
  `finalizeCookingTx(args: FinalizeCookingArgs): Promise<FinalizeCookingResult>; FinalizeCookingResult = 'done' | 'already-finished'; FinalizeCookingArgs = { userId: string; sessionId: string; recipe: Recipe; servings: number | null; changes: StockChange[]; aliases: Array<{ itemId: string; canonicalKey: string }> }`
  22 adds `targets: CookingTarget[]` to the args and the cooked marks to the same transaction; 28
  guards the call.
- **finishCookingErrorMessage / leaveAlreadyFinished** — `src/app/(dashboard)/ricette/[id]/cooking/page.tsx` · born 21 · used by 25, 27, 28 · changed by 28 · `batch-cooking`
  `finishCookingErrorMessage(err: unknown): string`
  `leaveAlreadyFinished(): void` is local to the cooking page.
- **isCookingSessionOpen** — `src/lib/firebase/cooking-sessions.ts` · born 21 · used by 25, 27, 28 · `batch-cooking`
  `isCookingSessionOpen(sessionId: string, recipeId: string, userId: string): Promise<boolean>`
- **buildPantryBatchOps / buildPantryDraftRows / describeSkippedPantryRows** — `src/lib/utils/pantry-batch.ts` · born 21 · used by 23, 27 · changed by 23 · `lista-spesa`
  `buildPantryBatchOps(rows, today): { creations: PantryCreateData[]; changes: StockChange[] }; buildPantryDraftRows(checked, pantryItems, overrides: Record<string, string>, allocation: ReadonlyMap<string, PantryAllocation>); describeSkippedPantryRows(count: number): string`
  21 creates `buildPantryDraftRows` with three parameters; 23 adds `allocation`.
- **usePantry / useDepartmentOverrides isFetched** — `src/lib/hooks/usePantry.ts`, `src/lib/hooks/useDepartmentOverrides.ts` · born 21 · used by 27, 28 · changed by 27, 31 · `lista-spesa`
  `usePantry(): { items: PantryItem[]; status: QueryView; isLoading: boolean; isSuccess: boolean; refetch(): void; addItem; updateItem; changeStock; deleteItem }`
  `changeStock` (a mutation of `StockChange`) is 21's; the shape above is 27's.
  `useDepartmentOverrides()` also returns `isFetched: boolean` (21); 31 moves
  `departmentOverridesQueryKey` to `user-profile-queries.ts` with a re-export.
- **cookingHistoryEntryData** — `src/lib/firebase/cooking-history.ts` · born 21 · used by 28 · `batch-cooking`
  `cookingHistoryEntryData(input: CookingHistoryEntryInput)`
  Replaces `createCookingHistoryEntry`: the history document is written only inside
  `finalizeCookingTx`.

### Born in 22 — Cooking target: which meal is being cooked, for how many people, and the cooked mark

- **CookingTarget / CookingSession.targets** — `src/types/index.ts` · born 22 · used by 25, 28 · `batch-cooking`
  `type CookingTarget = { kind:'slot'; planId:string; dayIndex:number; mealType:MealType; part:'base'|string; recipeId:string } | { kind:'adhoc'; groupId:string; groupAddedAt:number; recipeId:string }; CookingSession.targets?: CookingTarget[] | null`
- **slotTargetKey / MealPlan.cookedSlotKeys / personsForPart** — `src/lib/utils/meal-plan-slots.ts`, `src/types/index.ts` · born 22 · used by 23, 30 · `batch-cooking`
  `slotTargetKey(dayIndex: number, mealType: MealType, part: 'base' | string, recipeId: string): string; MealPlan.cookedSlotKeys?: string[] | null; personsForPart(slot: MealSlot, part: 'base' | string): number | null`
- **aggregatePendingNeeds / PendingNeed** — `src/lib/utils/ingredient-aggregator.ts` · born 22 · used by 23 · `lista-spesa` `batch-cooking`
  `IngredientContribution.targetKey: string; interface PendingNeed { pendingQuantity: string | null; allCooked: boolean }; aggregatePendingNeeds(contributions: IngredientContribution[], cookedKeys: ReadonlySet<string>): Map<string, PendingNeed>`
- **ad-hoc cooked mark** — `src/lib/utils/shopping-state.ts`, `src/types/index.ts` · born 22 · used by 23 · `lista-spesa` `batch-cooking`
  `AdHocShoppingRecipe.cookedAt?: number | null; isAdHocGroupCooked(group: AdHocShoppingRecipe): boolean; markAdHocGroupCooked(list: AdHocShoppingRecipe[], target: Pick<Extract<CookingTarget,{kind:'adhoc'}>,'groupId'|'groupAddedAt'>, cookedAt: number): AdHocShoppingRecipe[]; formatAdHocCookedDate(cookedAt: number): string`
- **createCookingSession / markMealPlanSlotsCooked** — `src/lib/firebase/cooking-sessions.ts`, `src/lib/firebase/meal-plans.ts` · born 22 · used by 25, 28 · changed by 28 · `batch-cooking`
  `createCookingSession(recipeId: string, userId: string, servings?: number, targets: CookingTarget[] = []): Promise<string>; markMealPlanSlotsCooked(planId: string, keys: string[]): Promise<void>`
  The session document stores `targets` or `null`, never `undefined`.
- **CookedItemsSection / ShoppingListContent props** — `src/components/shopping-list/CookedItemsSection.tsx`, `src/components/shopping-list/ShoppingListContent.tsx` · born 22 · used by 23, 26 · changed by 23, 26 · `lista-spesa` `redesign`
  `CookedItemsSection({ items })`
  `ShoppingListContentProps` gains the required `cookedItemIds: Set<string>` and `pendingById:
  ReadonlyMap<string, PendingNeed>`; 23 and 26 add their own props to the same interface.
- **loadTargetChoices / targetsReady / targetOptions / selectedTargetKey** — `src/app/(dashboard)/ricette/[id]/cooking/page.tsx` · born 22 · used by 25, 27, 28 · changed by 25, 28 · `batch-cooking`
  Local state and helpers of the cooking page (no import path). 25 and 28 rewrite the flows around
  them and keep the names.

### Born in 23 — Shopping list: pending needs, stock allocation across rows, already-added memory

- **storeInPantry / storeCheckedInPantry / StoreInPantryResult** — `src/lib/firebase/shopping-to-pantry.ts`, `src/lib/hooks/useShoppingList.ts` · born 23 · used by 27, 28 · changed by 28 · `lista-spesa`
  `storeCheckedInPantry(userId: string, rows: PantryDraftRow[], today: string): Promise<StoreInPantryResult>; interface StoreInPantryResult { stock: StockChangesResult; createdCount: number; adHoc: AdHocShoppingRecipe[] | null; alreadyStored: AdHocItemRef[] }; storeInPantry: (rows: PantryDraftRow[]) => Promise<StoreInPantryResult>`
- **allocatePantryStock / PantryAllocation / setMealPlanShoppingStored** — `src/lib/utils/ingredient-matching.ts`, `src/lib/firebase/meal-plans.ts` · born 23 · used by 27, 28, 34 · `lista-spesa` `miscele-farine`
  `allocatePantryStock(demands: PantryDemand[], pantryItems: PantryItem[]): Map<string, PantryAllocation>; setMealPlanShoppingStored(planId: string, ids: string[], stored: boolean): Promise<void>`
- **MealPlan / AdHocShoppingItem stored fields** — `src/types/index.ts` · born 23 · used by 29 · `lista-spesa`
  `MealPlan.shoppingCheckedQuantities?: Record<string, string>; MealPlan.shoppingStoredIds?: string[] | null; AdHocShoppingItem.storedInPantry?: true`
- **buildPantryRowProps / pantry-row-props.test.ts** — `src/components/shopping-list/pantry-row-props.ts` · born 23 · used by 34 · `lista-spesa`
  23 makes the existing function take a `PantryAllocation` and creates its test file; 34 appends
  four cases to that file.

### Born in 24 — Cooking timers: audible end, survive reload and screen lock

- **CookingTimersProvider / useCookingTimers / CookingTimersOverlay** — `src/lib/context/cooking-timers-context.tsx`, `src/components/recipe/cooking-timers-overlay.tsx` · born 24 · used by 25, 27, 28, 32 · `batch-cooking`
  `useCookingTimers(): CookingTimersValue; CookingTimersValue = { timers: CookingTimerView[]; start(input: StartCookingTimerInput): void; stop(sessionId: string, stepId: string): void; clearSession(sessionId: string): void; pruneRecipe(recipeId: string, keepSessionId: string | null): void }; CookingTimersOverlay(): JSX.Element | null`
  Invariant for every later rewrite of the cooking page: each path that settles the session calls
  `pruneRecipe(recipeId, <session id or null>)` as soon as the id is known.
- **StepsListCollapsibleProps timer props / StepTimerControl** — `src/components/recipe/steps-list-collapsible.tsx` · born 24 · used by 25, 33 · changed by 25, 33 · `batch-cooking` `redesign`
  `isTimerEnded?: (stepId: string) => boolean; onDismissTimer?: (stepId: string) => void`
- **useWakeLock** — `src/lib/hooks/useWakeLock.ts` · born 24 · used by 27 · `batch-cooking`
  `useWakeLock(active: boolean): void`

### Born in 25 — Cooking sessions and statistics: stale sessions, resume or restart

- **cooking session rules** — `src/lib/utils/cooking-session-rules.ts`, `src/app/(dashboard)/ricette/[id]/cooking/page.tsx` · born 25 · used by 27, 28, 34 · changed by 28 · `batch-cooking`
  `cookingSessionsQueryKey(uid: string); pickResumeSession<T>(sessions: readonly T[]): T | null; decideSessionOnOpen(session: Pick<CookingSession, 'startedAt'>, historyEntryExists: boolean | null, nowMs: number, resumeRequested?: boolean): SessionOpenAction; restartRecordsCooking(session: Pick<CookingSession, 'pantryDeducted'>): boolean`
  `SessionOpenAction` is `'discard' | 'ask' | 'resume'`. Local to the cooking page:
  `settleExistingSession(resumeRequestId: string | null): Promise<'opened' | 'none'>`,
  `resumeSession`, `enterSetupMode`, `discardSession`, `openFinish`; 28 replaces the provisional
  `startLockRef` with `runGuardedWrite`.
- **cookingHistoryQueryKey / cookingHistoryEntryExists / setCookingSessionItemChecked** — `src/lib/utils/cooking-stats.ts`, `src/lib/firebase/cooking-history.ts`, `src/lib/firebase/cooking-sessions.ts` · born 25 · used by 27, 28 · changed by 27, 28 · `batch-cooking`
  `cookingHistoryQueryKey(uid: string); cookingHistoryEntryExists(entryId: string): Promise<boolean>; setCookingSessionItemChecked(sessionId: string, field: 'checkedIngredients' | 'checkedSteps', itemId: string, checked: boolean): Promise<void>`
- **seedCookingHistoryEntry** — `e2e/support/backend.ts` · born 25 · used by 31
  `seedCookingHistoryEntry(user: TestUser, entry: { entryId: string; recipeId: string; recipeTitle: string; completedAt: Date; servings?: number | null }): Promise<string>`

### Born in 26 — Planner shuffle fixes and the week handed from planner to shopping list

- **ShoppingListContentProps.onOpenPlanner** — `src/components/shopping-list/ShoppingListContent.tsx` · born 26 · used by 27 · `lista-spesa` `redesign`
  `onOpenPlanner: () => void`

### Born in 27 — No fake empties: server-certified reads and distinct offline, error and empty states

- **readQuery / readDoc / isOfflineError / OfflineReadError** — `src/lib/firebase/server-read.ts` · born 27 · used by 28, 29, 30, 31 · `lista-spesa` `batch-cooking`
  `readQuery<T>(q: Query<T>): Promise<QuerySnapshot<T>>; readDoc<T>(ref: DocumentReference<T>): Promise<DocumentSnapshot<T>>; isOfflineError(e: unknown): boolean; class OfflineReadError extends Error { readonly code: 'unavailable' }`
- **queryView / QueryView / QueryStateBanner** — `src/lib/utils/query-view.ts`, `src/components/ui/query-state-banner.tsx` · born 27 · used by 30, 31, 32, 33 · changed by 33 · `redesign`
  `type QueryView = 'loading' | 'offline' | 'error' | 'ready'; queryView(q: QueryViewInput): QueryView; QueryStateBanner({ state: 'offline'|'error'; what: string; onRetry: () => void; retrying?: boolean; description?: ReactNode; secondaryAction?: ReactNode; className?: string })`
- **AuthContext authError / retryAuthSync** — `src/lib/context/auth-context.tsx` · born 27 · used by 31, 32 · changed by 31
  `authError: Error | null; retryAuthSync(): Promise<void>`
- **sessionStatus** — `src/app/(dashboard)/ricette/[id]/cooking/page.tsx` · born 27 · used by 28 · `batch-cooking`
  `sessionStatus: QueryView`
  Local to the cooking page; replaces 25's `isCheckingSession`.
- **ShoppingPlanState / planState / adHocState** — `src/lib/hooks/useShoppingList.ts` · born 27 · used by 29 · `lista-spesa`
  `type ShoppingPlanState = 'loading'|'offline'|'error'|'none'|'ready'; planState: ShoppingPlanState; adHocState: QueryView`
- **cutFirestore** — `e2e/support/backend.ts` · born 27 · used by 28, 29
  `cutFirestore(page: Page): Promise<() => Promise<void>>`

### Born in 28 — Guarded creations and pending writes: double-tap lock, write timeout, network indicator

- **runGuardedWrite** — `src/lib/utils/guarded-write.ts` · born 28 · used by 31 · `batch-cooking` `assistente-ai-ricetta`
  `runGuardedWrite<T>(key: string, write: () => Promise<T>, opts?: { timeoutMs?: number; onLateSettle?: (r: { ok: true; value: T } | { ok: false; error: unknown }) => void }): Promise<{ status: 'done'; value: T } | { status: 'waiting-network' } | { status: 'locked' }>`
- **trackWrite / getPendingWrites** — `src/lib/firebase/pending-writes.ts` · born 28 · used by 29, 30, 31 · `lista-spesa` `batch-cooking`
  `trackWrite<T>(p: Promise<T>, label: string): Promise<T>`
  `getPendingWrites()` returns the live count the indicator reads.
  `src/lib/firebase/write-doors.test.ts` lists the files whose writes must pass through here: 29
  and 30 add theirs to the list.
- **NetworkIndicator** — `src/components/layout/network-indicator.tsx` · born 28 · used by 32 · `redesign`
  `NetworkIndicator()`
  Mounted once in the dashboard layout.
- **ConfirmDialog waiting state / CONFIRM_WAITING_NOTE** — `src/components/ui/confirm-dialog.tsx` · born 28 · used by 30, 31 · `redesign`
  `CONFIRM_WAITING_NOTE`
  While its confirm waits for the network the dialog shows the note and stays open; it becomes
  closable after `WRITE_PENDING_TIMEOUT_MS`.
- **holdFirestoreTraffic / FIRESTORE_WRITE_STREAM / FIRESTORE_TRANSACTION_RPCS** — `e2e/support/backend.ts` · born 28 · used by 30, 31
  `holdFirestoreTraffic(page, opts?: { match?: RegExp })`
  Holds the writes of one page without cutting the reads; `cutFirestore` (27) cuts both.

### Born in 29 — Shopping list: a local log of checks that survives closing the app offline

- **clearShoppingCheckLogs** — `src/lib/firebase/shopping-check-log-store.ts` · born 29 · used by 31 · `lista-spesa`
  `clearShoppingCheckLogs(): void`
  Called in `signOut` after 15's `clearRecipeDrafts` block and before `await
  firebaseSignOut(auth)`.
- **useShoppingCheckLogReplay** — `src/lib/hooks/useShoppingCheckLog.ts` · born 29 · used by 32 · `lista-spesa`
  `useShoppingCheckLogReplay(): void`

### Born in 30 — Family profile fixes

- **useFamilyProfile status** — `src/lib/hooks/useFamilyProfile.ts` · born 30 · used by 31 · changed by 31 · `assistente-ai-ricetta`
  `status: ReturnType<typeof queryView>; isClearing; clear()`
  Added to what `useFamilyProfile()` returns. 30 also tracks the profile writes in
  `src/lib/firebase/user-profile.ts`; 31 serves the read from the profile cache
  (`familyProfileQueryKey`), with the same `enabled`.

### Born in 31 — Startup and repeated reads

- **ProfileGate / AuthUser / profileStatus / contentGate** — `src/components/auth/profile-gate.tsx`, `src/lib/utils/auth-session.ts`, `src/lib/context/auth-context.tsx` · born 31 · used by 32 · `redesign`
  `ProfileGate({ children }: { children: ReactNode }); type AuthUser = FirstAccessProfile; type ProfileStatus = 'checking' | 'seeding' | 'ready' | 'error'; type ContentGate = 'open' | 'wait'; resolveContentGate(status: ProfileStatus, waitForProfile: boolean): ContentGate`
  `AuthContextType` becomes `{ user: AuthUser | null; loading; authError; retryAuthSync;
  profileStatus; contentGate }`: `user` is set from the Auth identity before the profile read and
  kept on `authError`; `loading` means only «auth state unknown».
- **user-profile-queries** — `src/lib/utils/user-profile-queries.ts` · born 31 · `lista-spesa` `assistente-ai-ricetta`
  `adHocShoppingQueryKey, departmentOverridesQueryKey, familyProfileQueryKey; adHocListFromProfile(profile: User | null): AdHocShoppingRecipe[]; departmentOverridesFromProfile(profile: User | null): Record<string, string>; familyProfileFromProfile(profile: User | null): FamilyProfile | null; primeUserProfileQueries(client: PrimingClient, uid: string, profile: User): Array<readonly [string, string]>`
  One read of `users/{uid}` at startup fills the three caches. A new field of the user document
  that a screen reads gets its key and its `…FromProfile` here.
- **useSavedMealPlans / savedMealPlansQueryKey** — `src/lib/hooks/useSavedMealPlans.ts` · born 31 · `batch-cooking`
  `savedMealPlansQueryKey(uid: string): readonly ['mealPlans', string]; useSavedMealPlans(): { savedPlans: MealPlan[]; refreshSavedPlans: () => Promise<void> }`
- **recordFirestoreReads / parseListenTargets** — `e2e/support/backend.ts`, `e2e/support/listen-targets.ts` · born 31
  `recordFirestoreReads(page: Page): FirestoreReadLog; parseListenTargets(postData: string | null): ListenTarget[]`
  Counts the reads a page really sends; the budget of each screen is asserted in
  `e2e/startup-reads.spec.ts`.

### Born in 32 — App shell: fixed bottom bars, navigation groups, login and 404

- **nav-items** — `src/components/layout/nav-items.ts` · born 32 · used by 34 · `redesign`
  `NavItem, NavGroup, SIDEBAR_NAV_GROUPS, SETTINGS_NAV_ITEM, BOTTOM_NAV_ITEMS, MORE_NAV_ITEMS, SIDEBAR_HREFS, PHONE_NAV_HREFS`
- **auth-redirect / active-nav / auth-errors** — `src/lib/utils/auth-redirect.ts`, `src/lib/utils/active-nav.ts`, `src/lib/utils/auth-errors.ts` · born 32 · `redesign`
  `safeNextPath(raw: string | null | undefined): string; nextPathFromSearch(search: string): string; loginPathFor(pathname: string, search: string): string; DEFAULT_AFTER_SIGN_IN; activeNavHref(pathname: string, hrefs: readonly string[]): string | null; authErrorMessage(error: unknown): string | null; authErrorTitle(mode: AuthFormMode): string`
- **AuthLoadingScreen / submitLoginForm / shell clipping** — `src/components/auth/auth-loading-screen.tsx`, `e2e/support/backend.ts`, `src/app/globals.css` · born 32 · `redesign`
  `AuthLoadingScreen(); submitLoginForm(page: Page, user: TestUser): Promise<void>`
  `.shell-stage` and `<main>` use `overflow: clip`; the header is `relative z-30`; the bottom
  navigation is `max-lg:portrait:h-20`. `src/app/not-found.tsx` is the app's 404.

### Born in 33 — Colors, dark theme, touch targets, accessibility, real italics, sheet animations

- **--warning token / motion-classes / design-audit** — `src/app/globals.css`, `tailwind.config.js`, `src/components/ui/motion-classes.ts`, `src/lib/utils/design-audit.ts` · born 33 · used by 34 · changed by 34 · `redesign`
  `reducedMotionStill: string; collapsedContentClass(isOpen: boolean): string`
  Token `--warning` (OKLCH components) with the Tailwind colour `warning`; `theme.extend.opacity`
  gains 8, 12, 14, 18 and 78. The finders of `design-audit.ts` return `ClassFinding[]` and are
  test support: 34 reuses them.
- **overlayCloseButtonClass / sheetCenteredOnDesktop / roving-focus / ThemeColorSync / Button icon size** — `src/components/ui/dialog.tsx`, `src/components/ui/sheet.tsx`, `src/lib/utils/roving-focus.ts`, `src/components/ui/theme-color-sync.tsx`, `src/components/ui/button.tsx` · born 33 · `redesign`
  `overlayCloseButtonClass: string; sheetCenteredOnDesktop: string; nextRovingIndex(current: number, key: string, count: number): number | null; rovingTabStop(checkedIndex: number): number; ThemeColorSync(): null`
  Button `size: 'icon'` is `h-11 w-11` (44 px).

### Born in 34 — Documentation that the code contradicts; test and tooling fixes

- **closeTourWindows / docs-consistency test** — `scripts/collaudo-finestre.mjs`, `src/docs-consistency.test.ts` · born 34
  `closeTourWindows(): number`
  Throws outside win32 instead of failing silently. The test file pins the documents to the code
  (routes, collections, commands, limits): a later spec that changes one of those facts updates
  the document in the same commit or the test goes red.

## 7. Series rules

- **Labels stay here.** Spec numbers, `D`/`A` numbers and audit wording never enter code,
  comments, test names or commit subjects of the implementation: they die with this folder.
- **Local labels.** A spec numbers the low-risk choices it adopts on its own (`A-NN-n`, «Choice n»
  or a named `A-…`, according to the spec). They are local to that spec and are not the `A1`–`A4`
  of § 4.
- **Line numbers are dated.** Every `path:line` in a spec was read at commit `de6e64a` on
  2026-12-10. An implementer finds the function by name; a shifted line is not an error in the
  spec, a missing name or a different signature is — stop and report it. The method pass of
  2026-12-18 rewrote the passages on the owner's tour in `WORKFLOW.md` § 3, in `CLAUDE.md` (the
  guides table, the commands table, «Guided testing tooling»), in two lines of `AGENTS.md` and in
  `doc/guide/guided-testing.md` (header, pieces, «A live window, on request», one trap, the mirror
  section): a spec that cites one of them by line reads today's text.
- **Shared contracts are used identical** (§ 6): same name, same signature, same file. A spec
  that needs one changed says so in its own text, and the change is propagated here and to every
  live spec that cites it, in the same commit.
- **Document limits.** `CLAUDE.md` stays under 40,000 characters (24,564 on 2026-12-10),
  `WORKFLOW.md` § 3 under 12,000 (9,864; about 10,800 since the method pass of 2026-12-18), `Draft
  Release Temp.md` under 60,000 (35,957). A spec
  states the net change per document in its § 9, never a running total: the session measures the
  file before and after. In `CLAUDE.md` «Recent Changes» holds one entry — each spec replaces the
  previous one — and «Guided tests closed» holds the latest eight lines — adding one removes the
  oldest, whose full record stays in `doc/guide/guided-testing.md`; outside those two blocks a
  spec adds at most 450 characters net. `AGENTS.md` (70,087) has no declared ceiling: every row a
  spec adds names the row it rewrites, or says it is new. A spec that edits a row an earlier spec
  of the series rewrote starts from the text that spec left.
- **Audit ids.** § 1 of a spec names each defect with the id the audit gave it (`G1-pantry-1`).
  The id is only a label shared by the specs and this index, so that a defect handed from one
  spec to another can be followed; the audit files themselves are not in the repo.
- **State.** Each spec opens with a `> **Status**:` line; the table in § 5 repeats it. The values
  are `live` (written, not implemented) and, in the table only, `merged on <date>` with what the
  spec still owes to production (what, the command, the order): the session after takes the debt
  out of the row once it is paid. The file of a spec leaves with its own commit; its row stays,
  without the link, until the folder goes.
- **The cycle** (2026-12-17). One session per spec, `/implementa <spec>`. The session implements
  the spec and verifies it whole, phase F included; agents that did not write the code read it
  against the spec's criteria; what must outlive the spec is poured into AGENTS.md, the guides,
  CLAUDE.md or a code comment, the contracts the implementation changed are carried into the live
  specs, and the file is deleted: all in one commit, on the owner's one «ok», merged into `develop`
  (`develop` → `main` is production, a separate step of the owner's). No session retires a spec
  later. The last spec removes this folder.
- **Phase F** (2026-12-17). The items a spec lists under F are captured by the `collaudo` skill: on
  the starting code before the first change, and again at the end with the same plan, data and
  widths (`WORKFLOW.md` § 3). Before writing code the session declares each item: `cambia` where
  the item names a defect of today, `identica` for a control, `nuova` where the starting code
  cannot reach the state. The «Bug:» of an item is what the session looks for on the «after» before
  it shows the pair. What a capture cannot show is listed in the artifact with who covers it; a
  «Not covered» line is a floor, not a ceiling: a screen that changes and that a plan can reach is
  captured. `scripts/collaudo-finestre.mjs` is not grown by this series (§ 6).
- **What is not in the repo.** A spec may name a «direction verdict» (for eight areas the planning
  session had three independent proposals judged against the code; the spec carries the whole
  outcome, the verdict is only its origin) and paths under `planning-scratch/` (throwaway
  prototypes on which the pure modules of § 4 were run with node). Neither exists in the repo and
  neither is needed: the code is in the spec, and the tests of § 6 are what proves it again.
- **Before a spec starts**, its session greps the contracts it uses (§ 6) and stops if one is
  missing or has another signature.
- **Dead code** is removed in one session after spec 34, with the elision prompt, from the list
  in § 10 — the audit's list minus what the specs took: the Storage layer and the `techniques` rule and
  type (spec 13), the markdown recipe parser and the server branch for `existingRecipes` (specs
  01, 02, 14), the recipe fields written and never read (spec 15), the animation classes that
  generate no CSS (spec 33, which makes them work instead).

## 8. What touches the next planning session

The next planning session covers the shopping list, an AI assistant on the recipe, Batch
Cooking, flour blends and the redesign. Tags: `lista-spesa`, `assistente-ai-ricetta`,
`batch-cooking`, `miscele-farine`, `redesign`. § 6 marks each shared contract with the tags it
serves; the points below are the decisions and limits that session inherits.

- `assistente-ai-ricetta` — the «delivery tool» pattern of spec 02 and the recipe schema of spec
  01 are the base; editing a saved recipe must return a patch keyed on existing ids, like
  `reorganize-recipe`, never regenerate ids. With D49 the server has no Admin SDK: the client
  sends the recipe.
- `batch-cooking` — several recipes in one answer is the case that used to be truncated; a meal
  linked to a batch is a pure plan operation through the single write door of spec 09; the
  cooking target and the cooked marks of spec 22 are where a batch attaches.
- `lista-spesa` — every list feature becomes a per-item operation (spec 06); a manual item that
  can be edited needs `shoppingCustomItems` turned into a map by id; the local check log
  (spec 29) is the first device-side store and stays limited to checks.
- `miscele-farine` — a blend is a section today; the recipe schema accepts new nullable fields,
  never recursive ones.
- `redesign` — the department tints (D37), the visible part of difficulty and tags (D15), the
  phase indicator and the settings page are isolated components; the redesign must not
  reintroduce direct writes from components.

### Handed over by the specs

Each item below was left out of a spec on purpose and names the next planning session as its heir
(§ 10 of the spec in brackets). Nothing here is built by this series.

**`assistente-ai-ricetta`**

- An assistant scoped to one recipe, reusing the delivery tool and the phases (02); one that edits
  a saved recipe, reusing the store pattern and `AiRequestOptions` (04); AI proposals as patches,
  the conflict dialog between devices and the click-snapshot pattern of `useReorganizeRecipe` (15);
  AI rewriting the ingredient names of a saved recipe (19).
- The recipe write path: the save from the assistant while offline, the double-tap lock and the
  write timeout on «Crea Ricetta» / «Salva Modifiche», a category save that waits forever, and the
  tracking and guarding of recipe, category and department-override writes and of the family
  profile save (04, 15, 17, 28). `runGuardedWrite` and `trackWrite` of spec 28 are the tools.
- Complete recipes delivered as `truncated` when spec 03's deadline stops the stream (01, 03);
  recovering a chat answer produced while the phone was locked (02); a retry that honours
  `Retry-After`, and short references instead of UUIDs in the reorganize output (03).
- What needs the credential D49 removed: a per-account daily cap, `checkRevoked`, an AI route that
  reads the recipe from Firestore (14).
- Smaller items: notes editable in the extraction preview (15); the toast «già ben organizzata»
  shown also for a rejected non-contiguous split (11); number words beyond «un/una/mezzo» in a
  quantity, normalised at write time, and unadapted quantities marked inside step text (16); the
  raw `err.message` on the assistant page (32); a deterministic plan id per week and
  `applyPlanOpForWeek(uid, week, op)` for writers outside the planner (09).

**`lista-spesa`**

- Ad-hoc taps queued offline, which needs the ad-hoc list as a map keyed by id (06, 29); everything
  done offline other than checks — manual items, «Mi serve comunque», removals — which D45 leaves
  out (29); per-item timestamps for the same item changed on two phones, the log synchronised
  between two tabs, clearing `shopping_list:{uid}:{week}` at sign-out (29).
- «Aggiungi a lista» from the pantry (06, 07); remembering hand-removed ad-hoc items, a page to
  manage department overrides (07); an override that also applies to longer names of the same
  product (20); a bulk «sistema reparti» (21); «Togli i completati» and «Togli i gruppi
  completati», relinking an orphan ad-hoc group to a re-created recipe (12, 22).
- Quantities: singular and plural of a summed count unit, a mark on the list for a quantity that
  could not be adapted, a trailing «circa», and a measurement on real data of how many saved
  recipes hold forms the parser does not read (16).
- Stock: two pantry entries with the same key are not pooled; a second device with a stale list
  can store the same plan rows twice; an empty ad-hoc group created from a recipe with only
  trivial ingredients (23). `CookableSuggestions` on the matching engine (10).
- Reads: department overrides that fail to load fall back to the dictionary without a notice
  (27); the cooking-setup target picker reads from a cache (31); a hint «c'è un piano per la
  settimana dopo» (26). A service worker or a persistent cache only if the owner reverses A1 and
  A3 (05, 27).
- Tests: the real alias write path, and the wiring of `buildPantryRowProps` in `ShoppingSection`
  and `AdHocRecipeGroup` (34). A deterministic plan id `${uid}_${weekStartDate}` (08).

**`batch-cooking`**

- One session cooking several meals: `CookingSession.targets` is already an array and
  `slotTargetKeysByPlan` is ready (22); one stock write for several recipes through
  `applyStockChanges(…, tx)` and `finalizeCookingTx` (21); a ×N scaling UI on
  `scaleQuantityDetailed` (16).
- Two devices tapping «Avvia» in the same second and several sessions of one recipe: a key per
  batch (28). Timers of several recipes grouped by recipe in the overlay (24). Slots added through
  the shuffle must pass `existingSlots` (26).
- The per-recipe statistics counter beyond about 1,000 history entries (31).

**`miscele-farine`**

- «Farina tipo 00» against «Farina 00» (19); one demand spread over several pantry entries (21);
  masses read through `parseQuantityExpression`, with no count ↔ mass conversion (16).

**`redesign`**

- Recipe: photos as a feature (13, closed for now by D14); the controls for difficulty and tags
  (15, D15); legacy blank steps still rendered, the «Ingredienti» round-trip artifact (15); visible
  ordering of categories (17); touch size of the filter chips and of the season buttons (33).
- Planner: chip layout and page states, legacy slots holding only a title (08); the kcal tooltip
  that counts a deleted recipe as «senza stima» (12); one word for «back to this week», a year on
  the chips of same-named weeks, per-meal category rules not persisted (26); the saved-plans read
  failing alone without a notice (27).
- Pantry and cooking: the «Lista spesa auto — In arrivo» card and the «Valore stimato» tile (10);
  refreshing the other device's checks live in cooking (25).
- Shell and states: `queryView` on the remaining pages and the final look of `QueryStateBanner`
  (27); the notice next to `NetworkIndicator` (29); `error.tsx` and `global-error.tsx`, a 404
  inside the dashboard shell, the `router.push` after «Termina cottura» that lets Back return to a
  closed cooking (32); a richer install UI with manifest `screenshots` and `shortcuts` (05); a full
  CSP (14).
- Family profile: a failed profile load still read as «no profile» by planner and assistant, an
  exit confirmation for unsaved edits, touch targets of the card, numeric inputs with `min`/`max`
  outside a `<form>` (30).
- Colour: the blue department hues (20, 33, D37); the hover of outline and ghost buttons and the
  contrast of the `/90` hovers; flattening `.shell-panel` on phones (34).

## 9. Measurements of 2026-12-10

All on `claude-sonnet-5-5`, SDK 0.110.0, invented requests, never the owner's data.

**The chat as it is today** (same parameters as the route):

| Request | `max_tokens` | `stop_reason` | Output tokens (thinking) | Seconds | Recipes that reached the app |
|---|---|---|---|---|---|
| one simple recipe | 6000 | `end_turn` | 2976 (1747) | 22 | 1 |
| three recipes | 6000 | `max_tokens` | 6000 (3322) | 42 | 0 |
| lasagne with three components | 6000 | `max_tokens` | 6000 (3922) | 40 | 0 |
| 150-entry cookbook as context | 6000 | `end_turn` | 3301 (1950) | 24 | 1 |
| four-course menu | 6000 | `max_tokens` | 6000 (6000) | 45 | 0, empty text |
| web search | 8000 | `end_turn` | 2419 (750) | 21 | 1 |
| three recipes | 32000, streaming | `end_turn` | 6199 | 43 | 3 |
| lasagne | 32000, streaming | `end_turn` | 5679 | 39 | 1 |
| four-course menu | 32000, streaming | `end_turn` | 14263 | 90 | 5 |

Three of six requests at today's parameters are cut by `max_tokens`, no route checks that stop
reason, and the recipe vanishes without an error: this is the owner's symptom.

**The new format** (chat: client tool `consegna_risposta`, `strict: true`, `tool_choice` auto,
32000, streaming; format and extract: `output_config.format` JSON schema, effort low):

| Request | `stop_reason` | Seconds | Output tokens | Outcome |
|---|---|---|---|---|
| chat with `web_search_20260209` and the strict tool | `tool_use` | 22 | 1830 | no 400: the strict tool and web search coexist; 1 recipe, 2 declared sources |
| chat, a question with no recipe | `tool_use` | 11 | 796 | tool called, empty recipe list |
| chat, three recipes | `tool_use` | 40 | 5293 | 3 recipes |
| chat, lasagne from scratch | `tool_use` | 35 | 4543 | 1 recipe, 4 consistent sections, 11 steps (44 before D17) |
| chat, four-course menu | `tool_use` | 50 | 6806 | 5 recipes |
| format, free text | `end_turn` | 8 | 833 | 1 recipe |
| extract, an invented three-page PDF | `end_turn` | 10 | 1348 | 2 recipes, the index page ignored |
| chat, second turn, history as plain text | `tool_use` | 22 | 3030 | tool called, plus 855 characters of duplicate text outside it |
| chat, second turn, history rebuilt as tool call and result | `tool_use` | 18 | 2499 | tool called, nothing outside it |

Nine of nine delivered; no duplicate reference, no unresolved quantity reference, no comma or
bracket in a name, no markdown in a field.

**Vercel**, read on its documentation the same day: with Fluid compute a function may run 300 s
on Hobby (default and maximum); `maxDuration` in the route file wins over `vercel.json`; the
limit covers the whole stream; a request body is capped at 4.5 MB, a streamed response is not; a
timeout answers 504 `FUNCTION_INVOCATION_TIMEOUT`.

## 10. Dead code left to the elision

One session after spec 34, with the elision prompt. Each item was verified dead at commit
`de6e64a`; the session re-proves it with a grep before deleting, because 34 specs came in between.

- `src/components/recipe/steps-list.tsx` and `src/components/recipe/ingredient-list.tsx`: imported
  by nothing since the collapsible versions replaced them.
- `formatTime` (`src/lib/utils/formatting.ts`) and `getCurrentUser` (`src/lib/firebase/auth.ts`):
  no reader.
- `getLatestMealPlan` (`src/lib/firebase/meal-plans.ts`), `toggleIngredientChecked` and
  `toggleStepChecked` (`src/lib/firebase/cooking-sessions.ts`), with the comments that describe
  them as used. **`getMealPlan` is not in this list**: specs 08, 09, 22 and 29 call it.
- The fields of `MealPlanSetupConfig` left by the old AI planner: top-level `excludedCategoryIds`,
  `newRecipeCount`, `courseCategoryMap`, `newRecipePerMeal`, `userNotes`, `dietaryRestrictions`.
- The declarations `tsc --noUnusedLocals --noUnusedParameters` reports (18 in 13 files at
  `de6e64a`; several of those files are rewritten by the specs, the cooking page among them, so the
  session runs the command again and takes its current output).
- `.animate-scale-in` with its keyframes and `.animation-delay-[--delay]` in `src/app/globals.css`.
- The Radix toast stack nobody calls: the `<Toaster>` mounted in `src/components/providers.tsx`,
  `src/components/ui/toast.tsx`, `src/components/ui/toaster.tsx`, `src/lib/hooks/use-toast.ts`,
  `src/lib/hooks/useToast.ts`, the `@radix-ui/react-toast` dependency, and with them the `toast.tsx`
  entry of `RAW_PALETTE_ALLOWED` in spec 33's design-audit test.
- `ts-jest` (unused: `next/jest` compiles with SWC); `@types/jest` and `@testing-library/*` move to
  `devDependencies`.
- The second `useAuth` and the guard that can never fire (`src/lib/hooks/useAuth.ts`); the unused
  `router` in `AuthForm`.
- The `pb-safe` utility: without `viewport-fit=cover`, which spec 32 keeps off, it never applies.
- The comment on `recipeId` in the ad-hoc list type, which describes a use the field does not have
  (`addedAt`, named by the same audit item, is live: specs 07 and 22 read it).
- The composite index `pantry_items (userId, createdAt)` in `firebase/firestore.indexes.json`,
  used by no query; removing it is a `firebase deploy --only firestore:indexes` by the owner.
- `userCategories` sent to, read by and echoed from `extract-recipes` and `format-recipe` without
  ever being used. Removing it also touches spec 01's route test on the response shape and the
  input schema of spec 14.
- The `ParsedRecipe` of `src/types/index.ts`, merged into the one of `recipe-parser.ts` only if no
  reader of `MealSlot.newRecipe` is left when the session runs (spec 34 corrects its JSDoc and
  keeps both).
- `src/app/page.tsx`: `next.config.js` redirects `/` before it can render.

Not in the list because a spec took them: `src/lib/utils/validation.ts` (spec 14 deletes it; `zod`
itself is live from spec 01 on), `APP_NAME` (spec 05 moves it to `app-identity.ts`), the Storage layer and the `techniques` rule and type
(spec 13), the markdown recipe parser (specs 01 and 02), the recipe fields written and never read
(spec 15), the animation classes without their plugin (spec 33, which installs it), the dead
layout classes of header and bottom navigation (spec 32). The server branch for
`existingRecipes` in `chat-recipe` is alive again after spec 04.
