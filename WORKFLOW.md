# Workflow — standing instructions

> **Standing instructions for any AI agent working on this repo.** They are not suggestions and not
> per-session: they hold until this file says otherwise.
>
> **They live in the repo, not in agent memory**: memory is per machine and per install, so the
> rules drift apart; a tracked file travels with the clone. An agent with persistent memory saves
> one pointer to this file, not the rules. If the owner states a new rule, it is added *here*, in that session's commit: to section 3 if it holds
> for this repo only; if it holds for every repo, ask the owner, because it enters the standard
> first (`claude-config/prompts/WORKFLOW_STANDARD.md`) and reaches the repos from there.
>
> Sections 1-2 are the portable standard, identical across every repo that adopts it. Section 3 is
> the only project-specific part: it says what "automate it yourself" and "show the
> before and the after" concretely mean *here*.

---

## 1. Session and collaboration rules

1. **Never commit without explicit approval.** Do not run `git commit` (nor `--amend`) until the
   owner gives the OK for that session's work. Finish it, show the artifact of section 2 (or, for a
   change of documents alone, summarise the diff), then ask. Branches and edits need no approval.
   **That one OK closes the session** (2026-12-17): commit, push, pull request, merge into the
   integration branch, session branch deleted, as far as section 3 goes. «Ok, solo commit» stops
   at the commit. Production is never part of it.

2. **One branch per session.** Before starting implementation work, create a new branch from the
   branch that is active at the start of the session, or from the integration branch (section 3) if that
   one belongs to an earlier session. Check which one it is; never assume `master`/`main`.

3. **One commit per session.** Everything from a session is squashed into a single commit.

4. **Always answer in Italian** when working on this repo. This applies to the conversational
   channel; code, identifiers and comments stay in English. **Every tracked document is written in
   the repo's documentation language** (2026-11-01): English in the open repos, Italian where the
   repo's documentation is Italian (its WORKFLOW.md says which). In an English-language repo, Italian
   is reserved for the UI text a document quotes, page and feature names and the owner's own words, quoted as such. A guide still in the
   other language is rewritten when a session rewrites it anyway, never in a session of its own.

5. **Questions and proposals are asked interactively** (2026-09-11). A decision that is the owner's —
   which layers to build, on which surfaces, a wording — goes through the agent's interactive
   question tool, in groups of four, one topic at a time, multi-select where the options are not
   exclusive, the recommended option first; never a numbered list of questions in prose.

6. **Figures in tests are invented and round, never the owner's** (2026-10-12). A unit-test
   fixture, an E2E decoy or a seed carries amounts like 2500, 1120, 50: the owner's real data never
   enters the repo, not even as an expected value. A copy of real data that § 3 provides for the
   captures serves them only, and phase G removes it.
   **Nothing of the owner's real data in a tracked file or a commit message** (2026-09-20, 2026-10-15; code comments
   too since 2026-11-15): a draft, comment, critique, screenshot, fixture or example sentence takes
   invented figures and generic names, never an amount, holding, account, start date or family
   detail from the real data. A public repo has no exception; a private one may waive or narrow it
   only in § 3, with the owner's decision and its date. Public data that is not the owner's (a
   listed company's published accounts) is not the owner's data.

7. **After an audit or an analysis, stop and wait for the owner's go-ahead** (2026-10-19). An audit,
   a review or an analysis ends with the findings; no file changes until the owner has chosen which
   fixes to apply and in what order (through rule 5). The independent reading of section 2 is not
   such an audit: its fixes belong to the session.

8. **Dependencies: compare at session start, upgrade in a session of their own** (2026-10-26). If
   the repo has a lockfile, a session first installs from it with every server stopped (`npm ci`,
   `pnpm install --frozen-lockfile`; 2026-11-17: the audit reads the lock),
   then runs the package manager's audit and compares it with
   `doc/guide/dipendenze.md`, which records the date of the last audit, the framework version and
   every open advisory with the owner's decision. The answer is one line: «dipendenze: invariate
   dal <data>» or «N avvisi nuovi: …». A new advisory is written into the guide with its decision,
   asked through rule 5; nothing is upgraded in that session. An upgrade is a session on its own
   branch with its own verification; never `audit fix --force` or the command an advisory suggests:
   the version is chosen and installed by hand, preferring a release at least a few days old. A
   missing guide is created by the session that notices it (`TEMPLATES.md`). A repo without a
   lockfile skips this rule.

9. **`SESSION_NOTES.md` is the session's temporary container** (2026-10-26). A working file in the
   repo root, created at the start of the session and never committed. Before the documents step it
   ends with one block per thing learned: *Cosa* (what was done), *Perché* (the decision behind
   it), *Nota* (traps and measurements, dated), *Dove va a fine sessione* (`AGENTS.md`
   if it holds for the whole repo · `doc/guide/<tema>.md` if a domain lesson · `WORKFLOW.md` if a
   session rule · `CLAUDE.md` if project state · a comment at the right line if it is the why of one
   line). The documents step, which comes before the gates, writes every entry into its
   destination and deletes the file; a note that names no destination is lost. A `SESSION_NOTES.md` still on the
   remote means a session was not closed.

10. **The commit's «Model: … · effort …» line is never asked** (2026-11-18, 2026-12-17). A session
    that implements a spec writes the model and effort the spec names; without a spec it writes its
    own model, and the effort only if it knows it. The owner says so if they changed either.

---

## 2. Verification (*collaudo*)

The session that writes a change verifies it whole, before its single commit (2026-12-17). **Every
phase, A to G, is the agent's.** The owner reads one artifact at the end and answers: OK, or what to
change. This section says what must be true; the `collaudo` skill (`~/.claude/skills/collaudo/`)
holds the scripts and the page. Where the skill is missing (a cloud session), say so and follow this
section by hand.

### Five obligations

1. **You prepare the test data.** A throwaway script, never tracked, plants **decoy words** that
   exist nowhere else in the data (*fenicottero*, *ornitorinco*). Where a list changes: zero, one
   and many rows.

2. **Run the phases in a row**, without waiting for a go between them. Stop only for a step of the
   closed list in obligation 4: one step per message, with the exact command or page and its
   expected outcome.

3. **State the expected outcome before running, not after**: otherwise the reading bends to fit what
   happened.

4. **Automate every check.** Drive a real browser with a test identity, and verify against the
   database or the HTTP response, never the look of the page alone. See a new check fail once before
   you trust it. A guard takes the pair: one's own resource accepted, someone else's refused, same
   shape. **Only these steps are the owner's**: production · a real login (OAuth, MFA, a protected
   preview) · a real phone or device · a call to a paid model or service · paper · hardware or
   secrets. A spec names the step and its reason. A text that asks more of the owner is out of date:
   this list wins, and the session corrects it in the files it edits anyway.

5. **Show the before and the after in one artifact, then ask for the OK.** Before the first
   edit, capture on the starting code every screen that will change. At the end, capture them again
   with the same script, data, clock and widths. Use the copy of real data § 3 names, or fixtures
   when that copy lacks the state to show. With nothing visible, the pair is a measure or an answer,
   before and after. Captures of real data live only in the scratchpad and in the private artifact,
   never in a tracked file.

### The phases

| | Phase | What it establishes |
| --- | --- | --- |
| **A** | Invarianza | What worked before still works |
| **B** | Cambio di contesto | The new role or state is really active |
| **C** | Comportamento nuovo | It does what it must, and not what it must not |
| **D** | Sotto la UI | The same rules hold when the route is called directly |
| **E** | Casi negativi | Someone without rights is refused, with the right error |
| **F** | Prima e dopo | It looks, answers and reads right to the person who uses it |
| **G** | Ripristino | Configuration restored, fixtures and scripts removed |

Skip a phase that has no object, and say so. What a phase finds becomes a test. Phase F is three
checks:
- **Look**: open every pair yourself, beside probes for overflow, widths and console errors.
- **Use**: real clicks and keys on every control that changed. It answers, or says beside itself why
  it is off; a field keeps a long and a decimal value; the page holds still while content arrives;
  the time from click to answer is compared with the before.
- **Read**: list every new word, label and figure with what it counts. Recalculate each new figure
  from the raw data, not with the app's code. An agent that has not read the spec says what it
  understands. A rule of the owner's that the spec does not state becomes a question in the artifact,
  with the figure beside it: two at most.

**An anomaly blocks the commit**, even seen once: a wrong figure, a lost write, a control that does
not answer. Explain it and fix it, or put it at the top of the artifact for the owner to decide.
Never file it as a blind spot.

### The independent reading

After the last change to the code, read-only agents that have not seen the conversation compare the
diff with every criterion, decision and shared contract of the spec, and look for who else reads the
data it changes. Another agent tries to refute each finding. Fix what stands, with its test, and have
the fixes read again, until a round finds no runtime defect; after three rounds, what is left goes to
the owner. The same commit moves what is still true into the guides and deletes the spec: no later
session retires it. A step left to production stays in the series index until it is done.

### The suite and every long run

**Documents first, suite last** (2026-11-22). Finish every edit, documents included, before the
gates. Change nothing in the repo while the suite runs; if a file changes after, run it again.
**One launcher, one waiter** (2026-12-17): the skill's `corsa.mjs` runs it in view in the Terminal
panel, output not redirected; its wait, in the background, ends when the run ends, dies, goes silent
or loses a service. Write no other wait. Reds that follow a dead service are not results.
**A browser suite on a shared backend gives each worker its own data** (2026-11-26): a database,
project or tenant picked by the worker's index and seeded alike. Specs name no backend or session by
literal (one helper does), read nothing another file wrote, wait on conditions and not on time; the
trace is kept only on a retry; the whole run uses a production build. The worker count is measured,
and a test green only at its retry is read like a red. § 3 carries the line `Browser tests: workers <N> ·
isolation <mechanism> · whole run <wall> on <date> (<tests> tests)`; `workers 1` gives its reason.
Nothing else runs on the machine while the suite is measured or gated.

### The artifact

One private page in plain words, checked at 1280 and 390 before it is shown, its link in the last
message. In this order: what is asked of the owner and what could go wrong · what changes, for whom
and from when · what needs the owner's eye (words, figures, look) · the pairs, most important first,
identical ones counted in one line · the defects found · the phases · **what was not covered, and who
covers it** · the steps left to the owner. If the owner asks for a change, capture again the pairs it
touches and update the same page: the capture and seeding scripts stay in the scratchpad until the commit.

### Closing

`node ~/.claude/processi-collaudo.mjs` is the first gate (2026-11-09): zero, or none starts. Close
only what this session started; another session's processes are never touched, unknown ones only on
the owner's yes. The outcome is one line in `CLAUDE.md`; the signals, with one line on the defects
found and by whom, go in the commit message. *A verification that was not recorded counts as not
done.*

---

## 3. What this means in THIS repo

The rules above are the standard. This section is their local translation: the tooling behind
obligations 4 and 5, plus this repo's branches and where things are recorded. It changes from repo
to repo and is the only part to rewrite when the tooling or those conventions change.

The tooling itself (emulators, the tracked browser suite, the helpers) and its traps are
described in [doc/guide/guided-testing.md](doc/guide/guided-testing.md); below are only
the concrete commands and paths. «Guided test» is this repo's older name for a verification
(2026-12-17): it stays in that guide's name and in the name of CLAUDE.md's list.

**Verified commands** (`package.json`):
- `node ~/.claude/processi-collaudo.mjs` → collaudo count, **the first gate**: zero collaudo
  trees and forgotten services (the Firebase emulators, the Next `dev` server), or the gates
  below do not start (§ 2)
- `npm run test` → Jest (unit/integration)
- No lint step: Next 16 removed `next lint` and the repo has no ESLint
  configuration, so `package.json` has no `lint` script (see AGENTS.md) —
  type-check and build below cover it
- `npx tsc --noEmit` → type-check (no dedicated script in `package.json`, but
  `tsconfig.json` is present and `tsc` resolves the project)
- `npx next build --webpack` → verification build (the command recommended by
  CLAUDE.md, more reliable than `npm run build` at catching errors)
- `npm run test:e2e` → the tracked browser suite, whole run: `e2e/run.mjs` starts the
  Firebase emulators on the demo project `demo-ricettario` and Playwright starts the app on
  a **production build** (`next build --webpack` + `next start`, port 3100, output in
  `.next-e2e`). The environment is fake: no `.env.local`, no production, no Anthropic call.
  Launched last, when no file is left to change, through `corsa.mjs` (§ 2) without `--porte`:
  the runner starts its own emulators on the ports of `firebase.json`, so the session's are
  stopped first
  Browser tests: workers 1 (the Firebase project id is inlined into the client bundle at build time: one build, one data universe) · isolation the Firebase emulators on a demo project, one throwaway user per spec file · whole run 68 s on 2026-12-06 (17 tests)
- `npm run test:e2e -- --dev e2e/<area>.spec.ts` → area run on `next dev` while working
  (any Playwright argument passes through: `--headed`, `-g "name"`)
- There is no CI (`.github/workflows` is absent): the session runs the commands above
  before it asks for the OK.

**Isolated local environment**: Firebase Emulator Suite, already wired up.
- `npm run emulators` → starts Auth (`:9099`), Firestore (`:8080`), Storage
  (`:9199`), UI on `:4000` (config in `firebase.json`)
- `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true npm run dev` → points the client SDK
  (`src/lib/firebase/config.ts`, `src/lib/firebase/storage.ts`) at the emulators
  instead of production
- The Admin SDK (`src/lib/firebase/admin.ts`) attaches to the emulators on its own
  when the standard `FIRESTORE_EMULATOR_HOST` / `FIREBASE_AUTH_EMULATOR_HOST` env
  vars are set — no flag to pass, and no real service-account credentials required
  in that case

**Test identities**: `e2e/support/backend.ts` is the one door to the backend (§ 2); its
literals (demo project, emulator hosts) live in `e2e/support/demo-project.mjs`, which
`e2e/run.mjs` reads too. `createTestUser(label)` creates the Auth account and its `users/{uid}` profile on
the emulators, `signIn(page, user)` goes through the real login form, `idTokenFor(user)`
gives a real ID token for a route called below the UI, `readStatusAs(user, path)` reads a
document through the security rules (the owner/intruder pair). A tracked spec and a
verification's throwaway script both take their users and seeds from there; a plain
`.mjs` script that cannot import TypeScript uses the Admin SDK the same way
(`getAuth().createUser(...)` with `FIREBASE_AUTH_EMULATOR_HOST` set). The tracked mirror
scripts cover only the real account.

**Mirroring the real account (realistic data)**: this is the copy of real data that
obligation 5 names. When a verification touches pre-existing data, it starts from a copy of
the personal account inside the emulators, never from production. Full procedure and its reasons:
[doc/guide/guided-testing.md](doc/guide/guided-testing.md#mirroring-the-real-account).
- `node e2e/mirror-dump.mjs` → step 1, read-only on production, loads `.env.local` by
  itself, writes `e2e/scratch/mirror/`
- `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 node
  e2e/mirror-load.mjs` → step 2, same uid, throwaway local password
- The account's email (`MIRROR_SOURCE_EMAIL` in `.env.local`), its uid and any document
  content never enter a tracked file, a commit or a record: the repo is public
- Assertions target the decoy-word fixtures added on top, never the real content;
  `e2e/scratch/mirror/` is deleted when the verification closes

**Inspecting the real data state**: use the Admin SDK with `FIRESTORE_EMULATOR_HOST`
set (the same pattern as the API routes, which already do it) to read the collections
listed in CLAUDE.md directly (`recipes`, `meal_plans`, `pantry_items`,
`cooking_history`, etc.) — never infer state from the page rendering alone.
Alternatively, the Emulator UI on `localhost:4000` for a quick visual inspection
while debugging (not for automated assertions, which remain the script's job).

**Where scripts go**: one verification's throwaway scripts in `e2e/scratch/` — gitignored
(`/e2e/scratch/*` in `.gitignore`), only `.gitkeep` survives; each verification deletes
its own at the end. The suite ignores that folder: a scratch spec runs
with `PLAYWRIGHT_BASE_URL` set to the session's dev server, or with `E2E_SCRATCH=1`
through the runner. The capture plan and its pictures stay in the session's scratchpad
(the `collaudo` skill). What outlives a session is tracked: the suite (`e2e/*.spec.ts`,
`e2e/run.mjs`, `e2e/support/`), the mirror pair (`e2e/mirror-dump.mjs`,
`e2e/mirror-load.mjs`, 2026-09-17) and the live-window helper
`scripts/collaudo-finestre.mjs` (2026-12-06) — named `collaudo-*` so that
`processi-collaudo.mjs` counts a window left open.

**Before and after (obligation 5)**: the app has neither CI nor a preview environment (no
`.github/workflows` folder), so the `collaudo` skill captures on the local dev server.
- **Server**: `npm run emulators`, then `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true npm run dev`
  (Next.js, port `:3000`, `-p` to change it), with the two emulator hosts above when a page
  calls an API route. The session starts both, and seeds before the «before».
- **Plan**: `larghezze: [1600, 390]` — `lg` is 1440 px here, so at the default 1280 the desktop
  layout never shows. `accesso` is the real login form, as the user the seed created:
  `{ "url": "/login", "passi": [["aspetta", 1500], ["scrivi", "Email", "…"], ["scrivi", "Password", "…"], ["clic", "Accedi"]] }`
  (the wait first: a form filled before React hydrates is emptied, guide). A fake answer of a
  route, a cut connection or a stored device state is a `prepara` module (`context.route`,
  `context.addInitScript`); the dark theme is `tema: "dark"` on the item.
- **Out of reach of a capture**: a sound, the installed app, a real phone, two devices at once,
  the deployed site. A test or a measure the spec names proves each; the artifact lists what
  stays uncovered, and who covers it (§ 2).
- **A live window**, only if the owner asks to see a page live: `node scripts/collaudo-finestre.mjs
  --email=<fixture> --password=<fixture> --url=/<page> [--url=…] [--width=390] [--minutes=N]`
  (from Git Bash prefix `MSYS_NO_PATHCONV=1`): URL and credentials are never dictated,
  `--chiudi` closes what is left, and the collaudo count is back to zero before the gates.
- **Roles**: the app has no per-role views (no `role`/`isAdmin` field in the data model): every
  authenticated user sees the same UI, isolated by `userId`. The captures use the personal
  account only if the verification mirrored it (same email, local password chosen by the
  script), otherwise the test account the seed created. A data state a verification needs is
  always created by the script, in the emulators, never on the production account.

**The owner's steps here** (the closed list of § 2, obligation 4, as it falls in this repo):
- **Production**: the PR `develop` → `main`, what is read on the deployed site after it, and a
  deploy of the Firestore rules (`firebase deploy --only firestore`).
- **A real phone**: installing the app, and what only a phone does (the screen lock, a sound).
- **A paid call to Anthropic**: only the calls the owner authorized, by number and date; the
  session announces each one in chat before launching it.
- **The mirror dump** reads production: it runs under the owner's permission rule on that exact
  command, or the owner runs `! node e2e/mirror-dump.mjs` (guide).

**Branches**: `main` is the production/release branch, `develop` is the integration
branch (session branches start from `develop` and merge back into it via PR;
`develop` merges into `main` separately). Verified via `git branch -a` and the
history (`Merge branch '...' into develop`, then `Merge pull request ...` into
`main`). The owner's OK (§ 1 rule 1) goes as far as the merge into `develop`, session branch
deleted; `develop` → `main` is production and stays a separate step of the owner's (2026-12-17).

**Where things are recorded**:
- During the session: `SESSION_NOTES.md` at the root (§ 1 rule 9).
- A verification's outcome: one line in the "Guided tests closed" list of CLAUDE.md
  ("Guided testing tooling"); the full record, with its signals, what the captures did not
  cover and the harness traps it found, in
  [doc/guide/guided-testing.md](doc/guide/guided-testing.md).
- Project state: CLAUDE.md "Recent Changes" keeps only the latest session's entry;
  older ones live in `git log`.
- Repo-wide gotchas: AGENTS.md. A domain lesson goes in `doc/guide/<topic>.md`, and
  AGENTS.md keeps only the listing with the link.
- User-facing release notes: `Draft Release Temp.md` is a draft that **accumulates
  until the tag** — only the user empties it, when publishing the release. Edit it in
  place (never rewrite the file: the diff must only add or rewrite lines); before
  adding an entry, look for one on the same surface and rewrite that one to its final
  state (a feature added and removed before the tag simply disappears); group entries
  by area; English, user-facing, "Added/Fixed/Improved", at most two sentences, no
  file/function names or test figures; 60,000-character ceiling.
