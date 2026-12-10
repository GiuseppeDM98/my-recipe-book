# 02 — Chat delivers through the consegna_risposta tool; phased waiting animation

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 01 · **Size**: L · **Model**: Opus 5.5 · medium

**Chat delivers through the `consegna_risposta` tool; phased waiting animation.**
Line numbers are dated **commit de6e64a, 2026-12-10**. Series labels (spec numbers, D-numbers,
defect ids) appear only in this spec, never in code, comments or test names.

## 1. The problem today

| Id | Where (de6e64a) | What the code does today | Severity |
|---|---|---|---|
| G1-ai-chat-1 | `src/app/api/chat-recipe/route.ts` POST 361-417; `parseClaudeResponse` 240-262 | `max_tokens: isWebSearchEnabled ? 8000 : 6000` (:367) with adaptive thinking counted inside it. Only `isRefusal` (:385) and `truncated` (:400, true only for `pause_turn`, `claude-tool-loop.ts:81`) are checked. A long answer stops on `max_tokens`, `[/RICETTE]` never closes, the regex at :243 finds nothing → `extractedRecipes: ''`. The client saves the truncated `rawContent` in the history (`recipe-chat-input.tsx:295-300`) and shows the reply, or `'Ecco la mia risposta.'` (:308), with no warning. Measured 2026-12-10: 3 of 6 production-parameter requests ended on `max_tokens` with 0 recipes. | high |
| G1-ai-chat-7 | `src/lib/utils/claude-blocks.ts` `extractTextFromBlocks` 38-52 | `.join('\n')` (:51) on every text block. Web-search citations split one sentence into adjacent text blocks, so the bubble (`whitespace-pre-wrap`, `recipe-chat-input.tsx:389`) shows line breaks mid-sentence and `rawContent` carries them into the history. The comment at :34-36 assumes the opposite case. | medium |
| G1-ai-chat-8 | `src/components/recipe/recipe-chat-input.tsx` `handleSend` 302-318; `assistente-ai/page.tsx` 209-211 | `const hasRecipes = !!data.extractedRecipes;` (:302) tests the raw string. A non-empty block with no parsable `# title` (e.g. «(nessuna ricetta)») shows «Ricette generate — vedi sotto» (:413-418) while `handleChatRecipesExtracted` returns silently on 0 parsed recipes (page.tsx:211). | medium |
| G1-ai-chat-9 | `chat-recipe/route.ts` POST 331, 370, 378-381; `recipe-chat-input.tsx` 251, 257-260, 298 | The family context is prepended to the CURRENT user message only (:331: `familyContext.promptContext + recipeContext + messageText`); the client stores that message without it (`historyContent` built from `userApiContent`, :251/:257-260). With automatic caching (:370) the block written to cache at turn N differs at turn N+1: with the family toggle on, no turn ever reads the cache. | medium |
| G1-ai-small-routes-model-6 | `chat-recipe/route.ts` 389-398; `claude-blocks.ts` 38-52 | Only `type === 'text'` blocks are read (:42-49). On Sonnet 5.5 text written between tool calls can come back inside `thinking` blocks (default display `omitted`, skill `streaming.md:32`). Then `[RISPOSTA]` loses its opening and the reply falls back to the text after the search (route.ts:252-256); the photo description VISION_GUIDANCE asks for «all'inizio di [RISPOSTA]» (:143) is lost from the history too. | medium |
| G3-g3-ai-error-transport-1 | `assistente-ai/page.tsx` 259-262, 271-274, 325-328, 337-340; `recipe-chat-input.tsx` 287-290, 319-325 | `if (!response.ok) { const errorData = await response.json(); ...}` with no guard. A platform 502/504 (text or HTML) or an empty body throws `SyntaxError: Unexpected token 'A'...`; its English message goes to the banner, the toast and the chat bubble. A failed fetch shows «Failed to fetch» / «Load failed». | medium |
| G5-g5-pause-turn-resume-protocol-2 | `src/lib/api/claude-tool-loop.ts` `createMessageWithToolLoop` 52-83 | The resume rules (no added user message, paused turn appended, blocks concatenated, cap, `truncated`) are documented (AGENTS.md:92) and covered by no test: no `*tool-loop*.test.ts`, `e2e/ai-routes.spec.ts` only checks guards. After 01, `claude-stream-loop.test.ts` pins one resume, phase dedupe, the cap and `max_tokens` on the new loop, while the chat still calls the untested old one. This spec moves the chat to the tested loop, deletes the old one and adds the two cases 01 leaves out (two consecutive pauses, cap 0). | low |
| G1-ai-chat-13 | `chat-recipe/route.ts` `parseClaudeResponse` 243, 259 | Non-global regex: a second `[RICETTE]` block is ignored; the bubble never shows it either. | low |
| G1-ai-chat-19 | `chat-recipe/route.ts` 240 | `parseClaudeResponse` is not exported and has no test; unclosed, repeated or missing blocks are pinned by nothing. | low |
| G1-ai-grammar-16 | `chat-recipe/route.ts` 38-113 (comment + `CHAT_SYSTEM_PROMPT`), 240-262; `page.tsx` 210 | The chat still speaks a hand-written grammar (`[RISPOSTA]`/`[RICETTE]` + recipe markdown) re-parsed by regex; the comment at :39-42 justifies it with «JSON breaks on newlines», which `json_schema`/strict tools do not. Spec 01 removes it from format/extract; the chat is what remains. | low |
| G1-ai-chat-14 | `claude-blocks.ts` `extractWebSearchSources` 67-107; UI `recipe-chat-input.tsx` 421-439 | Sources are the search results in arrival order, cut at 4 (`MAX_SOURCES` :29, `slice` :106): in practice the first four results of the first search, labelled «Fonti consultate», whether the model used them or not. | low |

---

## 2. Goal and acceptance criteria

The chat answers through one strict client tool, `consegna_risposta`; the three recipe routes
(chat, free text, PDF) stream NDJSON phases and end with one result or one error line; the
client shows a phased indicator (D4) and Italian errors.

- **AC1** — A chat turn's message, recipes and sources come only from the last valid
  `consegna_risposta` call; text outside the tool is ignored. *Proof:* `chat-delivery.test.ts`
  → `chatTurnOutcome` «delivered» case; `chat-recipe/route.test.ts` «delivers recipes through
  the tool»; guided C1.
- **AC2** — `stop_reason: 'max_tokens'` in the chat yields the error line `truncated`, even with
  a tool call present, and nothing of that turn enters the client history; `max_tokens` is
  32000 and `maxDuration` 300. *Proof:* `chatTurnOutcome` «max_tokens with a tool call»;
  route test «stops on max_tokens»; `recipe-chat-input.test.tsx` «failed turn leaves the
  history untouched».
- **AC3** — Adjacent text blocks are joined with nothing; blocks separated by a non-text block
  with one newline. *Proof:* `claude-blocks.test.ts` two cases.
- **AC4** — «Ricette generate — vedi sotto» shows iff `result.recipes.length > 0`, and only
  then is `onRecipesExtracted` called. *Proof:* `recipe-chat-input.test.tsx`.
- **AC5** — The family context travels as a second system block, never in a user message;
  the tool list starts with `consegna_risposta` on every turn. *Proof:* route test «family
  context in system»; guided C2: `[ai-usage]` `cache_read_input_tokens > 0` on turn 2 with the
  family toggle on.
- **AC6** — The reply no longer depends on text between tool calls (closes the 5.5
  thinking-block risk). *Proof:* `chatTurnOutcome` «text outside ignored»; guided C3 (web
  search turn: reply non-empty).
- **AC7** — Every client failure of the three routes shows Italian: 502/504 non-JSON bodies
  before the stream, empty bodies, network failure (a rejected fetch or a rejected forced token
  refresh), interrupted stream; a server `{ error }` JSON keeps its text. *Proof:*
  `read-ai-stream.test.ts` (10 cases); `recipe-chat-input.test.tsx` «offline token refresh →
  Italian bubble».
- **AC8** — `streamMessageWithToolLoop` is covered beyond 01's cases: two consecutive pauses then
  completion (one user message, blocks concatenated, phases still `['thinking','searching','writing']`
  once each) and cap 0 (one call). *Proof:* `claude-stream-loop.test.ts` (01's file, two cases
  added).
- **AC9** — The markdown chat path is gone: `grep -rn "RISPOSTA\|RICETTE\|parseClaudeResponse\|createMessageWithToolLoop\|parseExtractedRecipes\|SECTION_HEADER_PATTERNS\|replaceAiQuantityReferences\|cleanReply" src` → 0 hits; `src/lib/api/claude-tool-loop.ts` and `src/lib/utils/recipe-parser.test.ts` deleted. *Proof:* the grep, run as a gate.
- **AC10** — Sources = pages the model declared AND the turn's search returned (URL compared
  normalized, title from the result); none declared → none, also on a turn without a tool call;
  declared but none matched → first four results. *Proof:* `claude-blocks.test.ts`
  `selectDeclaredSources` (6 cases); `chatTurnOutcome` «no call, text, search done → sources []».
- **AC11** — Waiting shows the phase («Sto pensando…», «Cerco sul web…», «Scrivo la
  risposta…», «Preparo le schede delle ricette…»), `role="status"`, motion off under
  `prefers-reduced-motion`; the PDF/text loader label follows the phase and starts from the
  first label on every extraction. *Proof:* `ai-phase-indicator.test.tsx`;
  `recipe-chat-input.test.tsx` «shows the phase» and «second send starts from thinking»; tour
  F1-F4 (F4 runs two text extractions in a row).
- **AC12** — Errors found before the stream (no session 401, empty body 400) keep their HTTP
  status and JSON body. *Proof:* `e2e/ai-routes.spec.ts` (unchanged, chat/format/extract pairs);
  route tests «400 before the stream».
- **AC13** — A delivered assistant turn in the history is replayed as `tool_use`
  (`toolu_hist_<n>`, n = position in the sent history) + `tool_result` «Consegnata.»; any other
  string as text. *Proof:* `chat-delivery.test.ts` `buildChatMessages` cases; route test
  «rebuilds the history».
- **AC14** — During a silent wait the current phase is re-sent every 15 s; consecutive
  duplicate phases are not written. *Proof:* `ai-stream-response.test.ts`.

---

## 3. Decisions

**Owner (apply here):**
- **D2 (2026-12-10)** — «aumentiamo il max_tokens anche di tanto, ciò che importa è la
  qualità» → chat `max_tokens` 32000.
- **D4 (2026-12-10)** — «Animazione con fasi»: no live text, a curated animation with a phase
  message, the answer appears all at once; phases come from the stream events.
- **D17 (2026-12-10)** — «Un passo per fase» → in the chat prompt through the shared field
  rules.
- **D23, D24, D41, D43 (2026-12-10)** — titles as written, rest time out of prep, servings
  always present, adjectives in the step: carried by the shared field rules and 01's adapter;
  the chat inherits them unchanged.
- **D10 (2026-12-10)** — Vercel plan «Hobby (gratuito)». With Fluid compute (`"fluid": true` in
  `vercel.json`, written by 01) 300 s is both the default and the maximum → the chat route
  exports `maxDuration = 300`, the whole budget the plan gives a 32000-token answer.
- **D42 (2026-12-10)** — «Sì, fino a 12» more real calls: used for the live measurement that
  settled the gate (strict + web search coexist) and the history format.
- **D61 (2026-12-10)** — real calls for the guided verification: **11 authorized for this
  spec** (6 in the checks B-C, 5 in the tour F), invented requests only. Spec 01 has its own 2
  and spec 03 its own 2 under the same decision; none is borrowed from D42's leftover.

**Adopted, reversible (with reason):**
- **A-02-1** Tool `strict: true`. Reason: measured 2026-12-10 (live call, series index § 9),
  web_search_20260209 + strict tool → `stop_reason: tool_use`, no 400.
- **A-02-2** History = string per entry on the client; the server rebuilds a delivered turn as
  `tool_use` + `tool_result`. Reason: measured 2026-12-10 (history replayed as text: 855 chars duplicated outside
  the tool; replayed as the pair: 0). Reverses the verdict's adopted choice «history text only»
  (verdict 2026-12-10, superseded the same day by the measurement).
- **A-02-3** Family context → second system text block; VISION_GUIDANCE → a text block of the
  photo turn's user content (no longer in system). Reason: the system prefix then changes only
  when the profile or the web toggle changes, so turns read the cache. G1-ai-chat-9 closes
  entirely in this spec (AC5, route test, guided C2, closing measure in section 8): no later
  spec moves the family context; 04 appends the cookbook as a third system block and leaves
  `system[0]` and `system[1]` byte-identical (04 § 4).
- **A-02-4** Refusal on the three recipe routes is an in-band error line (`code: 'refusal'`,
  message `AI_REFUSAL_ERROR`) on HTTP 200, not a 422. Reason: the stream is already open when
  the stop reason is known. The three JSON routes keep the 422.
- **A-02-5** Sources: none declared → none (not the first results). Reason: the model is told
  to list the pages it used; showing four results it did not use is the defect.
- **A-02-6** No tool call but text present → that text is the reply with 0 recipes, logged
  `[ai-format] chat no-tool-call`. Reason: 9/9 measured turns called the tool; a text answer is
  still an answer.
- **A-02-7** Phase labels: chat «Sto pensando…» / «Cerco sul web…» / «Scrivo la risposta…» /
  «Preparo le schede delle ricette…» (the verdict wrote «Scrivo la ricetta…»; a chat turn often
  has no recipe). PDF «Leggo il PDF…» / «Trascrivo le ricette…»; text «Leggo il tuo testo…» /
  «Metto in ordine la ricetta…»; both end with «Suggerisco categorie e valori nutrizionali…».
  After 25 s a hint: «Una ricetta completa richiede di solito da trenta secondi a un minuto.»
- **A-02-8** `eager_input_streaming` off on the chat tool (deviation from the skill's default
  rule, `tool-use-concepts.md:49`). Reason: no live text (D4), and the server-side validation
  of the buffered input is what `strict` buys.
- **A-02-9** The last valid `consegna_risposta` of a turn wins (no `disable_parallel_tool_use`:
  not measured with web search).
- **A-02-10** The chat error stays a bubble in this spec (now Italian); D32 (toast, text back
  in the field) is spec 04's.
- **A-02-11** The tool's `recipes` are validated one by one with 01's `validateAiRecipes`; the
  invalid ones are added to `dropped`. The zod envelope checks only `message`, `sources` and that
  `recipes` is an array. Reason: 01's rule «one bad recipe must not sink the rest»; with strict the
  shape is guaranteed, but a value the validator refuses must not cost the message.
- **A-02-12** format/extract map 01's `deliverAiRecipes` failure to a code by the loop's own flag:
  `result.truncated ? 'truncated' : 'invalid'`, message = `delivered.error` (01's constants, no
  new texts). Reason: 01's `{ ok: false; error }` carries no discriminant, and the flag is the
  fact that decides it; 01's contract stays unchanged.
- **A-02-13** On the three NDJSON routes the client maps an HTTP 504 to `AI_TIMEOUT_ERROR` only
  before the stream opens; a platform kill after the 200 closes the stream and reads as
  `AI_INTERRUPTED_ERROR`. Reason: the status has already left; the line protocol cannot carry a
  status the server never wrote.

**Earlier choices reversed:** verdict «la storia resta solo testo» (2026-12-10) → A-02-2, same
day. AGENTS.md:356 «The chat history is text only…» and AGENTS.md:43 «every route … answers
422» are rewritten (section 9, full final text); CLAUDE.md:181 says the same inside the
Recent Changes entry, which 01's entry already replaces.

---

## 4. The solution

### 4.1 Data

- **Firestore:** no change. No persisted field is added; `ParsedRecipe` (`recipe-parser.ts:7-22`)
  and the saved `Recipe` are untouched.
- **Wire:** the three recipe routes answer `application/x-ndjson`; types in 4.2.1.
- **Client history (`ApiHistoryMessage.content`, `recipe-chat-input.tsx:81-85`) stays a
  string.** New content for an assistant turn = `result.rawContent` = JSON of the validated
  tool input (or the plain text of a no-tool turn). Lazy dual read: any string that is not a
  valid delivery JSON (old `[RISPOSTA]…` turns from a tab opened before the deploy) is
  replayed as text. No migration; the history lives in memory only.
- JSON-over-the-wire optional fields are omitted, never `undefined` in a persisted object (no
  persistence here).

### 4.2 Pure modules (code written and run)

Prototype run of the planning session (not in the repo), 2026-12-10: `node run.mjs` → **44 checks passed** (text join, sources, delivery, one
invalid recipe dropped while the message survives, history rebuild, outcome ordering, no-call
turn with a search → `sources: []`, the delivered log line carries `historyEntries` /
`familyContext`, NDJSON reader incl. 504/502/empty/network/interrupted and a rejected request
promise, writer dedupe + heartbeat + throw + cancel); `node loop-check.mjs` → the fake
`MessageStream` of the loop test validated against a JS transcription of 01's loop (phase dedupe
included: two pauses give `['thinking','searching','writing']`); `tsc -p tsconfig.json` (strict,
repo TypeScript, 01's modules stubbed in `stub/` with 01's exported names: `validateAiRecipes`
public, the zod validator private) → exit 0, the component included.

#### 4.2.1 NEW `src/lib/utils/read-ai-stream.ts` (protocol types + client reader)

```ts
/**
 * The NDJSON protocol of the three recipe AI routes (chat, free text, PDF), and its reader.
 *
 * WHY A STREAM OF EVENTS AND NOT ONE JSON BODY:
 * A long answer takes 20-90 s. The server streams from Anthropic anyway (large max_tokens need
 * it), so it forwards only the PHASE it is in (thinking, searching the web, writing) and then
 * one terminal line: the result or an error. The client shows the phase and renders the result
 * all at once; it never sees partial text.
 *
 * One JSON object per line. Every stream ends with exactly one `result` or `error` line;
 * `phase` lines may repeat (the server re-sends the current phase as a heartbeat).
 *
 * Errors found BEFORE the stream opens (no session, bad input, missing key) keep their HTTP
 * status and their `{ error }` JSON body: the reader turns them into the same AiStreamError.
 */
import type { AiPhase } from '@/lib/api/claude-stream-loop';
import type { ParsedRecipe } from '@/lib/utils/recipe-parser';
import type { WebSearchSource } from '@/lib/utils/claude-blocks';

export type AiStreamErrorCode = 'truncated' | 'refusal' | 'upstream' | 'invalid';

export interface AiPhaseEvent {
  type: 'phase';
  phase: AiPhase;
}

export interface AiResultEvent {
  type: 'result';
  recipes: ParsedRecipe[];
  /** Recipes the adapter discarded (no ingredients or no steps). */
  dropped: number;
  /** True when the output hit max_tokens and only the complete recipes were kept. */
  truncated: boolean;
  /** Chat only: the message for the bubble. */
  reply?: string;
  /** Chat only: web pages the model declared AND the search returned. */
  sources?: WebSearchSource[];
  /** Chat only: what the client stores as the assistant turn of the history. */
  rawContent?: string;
}

export interface AiErrorEvent {
  type: 'error';
  code: AiStreamErrorCode;
  message: string;
}

export type AiStreamEvent = AiPhaseEvent | AiResultEvent | AiErrorEvent;

export const AI_STREAM_CONTENT_TYPE = 'application/x-ndjson; charset=utf-8';

/** The server's codes, plus what only the client can observe. */
export type AiClientErrorCode = AiStreamErrorCode | 'http' | 'network';

export class AiStreamError extends Error {
  readonly code: AiClientErrorCode;
  readonly status: number | null;

  constructor(message: string, code: AiClientErrorCode, status: number | null = null) {
    super(message);
    this.name = 'AiStreamError';
    this.code = code;
    this.status = status;
  }
}

export const AI_NETWORK_ERROR = 'Connessione assente. Controlla la rete e riprova.';
export const AI_INTERRUPTED_ERROR = 'La risposta si è interrotta prima della fine. Riprova.';
export const AI_TIMEOUT_ERROR = "L'assistente ha impiegato troppo tempo a rispondere. Riprova con una richiesta più breve.";
export const AI_UNAVAILABLE_ERROR = 'Il servizio AI non è disponibile in questo momento. Riprova tra qualche minuto.';
export const AI_TOO_LARGE_ERROR = 'La richiesta è troppo grande. Prova con un file o delle foto più leggere.';
export const AI_GENERIC_ERROR = "Si è verificato un errore con l'assistente AI. Riprova.";

const PHASES: readonly AiPhase[] = ['thinking', 'searching', 'writing'];
const ERROR_CODES: readonly AiStreamErrorCode[] = ['truncated', 'refusal', 'upstream', 'invalid'];

/**
 * Italian message for an HTTP failure whose body carried no usable `error` (the platform's own
 * 502/504 pages are text or HTML, never our JSON).
 */
export function httpErrorMessage(status: number): string {
  if (status === 504) return AI_TIMEOUT_ERROR;
  if (status === 413) return AI_TOO_LARGE_ERROR;
  if (status === 429 || status === 502 || status === 503 || status === 529) return AI_UNAVAILABLE_ERROR;
  return AI_GENERIC_ERROR;
}

/** Splits a growing buffer into complete lines and the unfinished remainder. */
export function splitNdjson(buffer: string): { lines: string[]; rest: string } {
  const parts = buffer.split('\n');
  const rest = parts.pop() ?? '';
  return { lines: parts.map(line => line.trim()).filter(Boolean), rest };
}

/** One line → one event; null for a blank, non-JSON or unknown line (ignored, never thrown). */
export function parseAiStreamLine(line: string): AiStreamEvent | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const event = value as Record<string, unknown>;

  if (event.type === 'phase') {
    return PHASES.includes(event.phase as AiPhase) ? { type: 'phase', phase: event.phase as AiPhase } : null;
  }
  if (event.type === 'error') {
    const code = ERROR_CODES.includes(event.code as AiStreamErrorCode) ? (event.code as AiStreamErrorCode) : 'upstream';
    const message = typeof event.message === 'string' && event.message.trim() ? event.message : AI_GENERIC_ERROR;
    return { type: 'error', code, message };
  }
  if (event.type === 'result') {
    if (!Array.isArray(event.recipes)) return null;
    return {
      type: 'result',
      recipes: event.recipes as ParsedRecipe[],
      dropped: typeof event.dropped === 'number' ? event.dropped : 0,
      truncated: event.truncated === true,
      ...(typeof event.reply === 'string' ? { reply: event.reply } : {}),
      ...(Array.isArray(event.sources) ? { sources: event.sources as WebSearchSource[] } : {}),
      ...(typeof event.rawContent === 'string' ? { rawContent: event.rawContent } : {}),
    };
  }
  return null;
}

async function readHttpError(response: Response): Promise<AiStreamError> {
  let text = '';
  try {
    text = await response.text();
  } catch {
    // Body unreadable: the status alone decides the message.
  }
  try {
    const body = JSON.parse(text) as { error?: unknown };
    if (typeof body?.error === 'string' && body.error.trim()) {
      return new AiStreamError(body.error, 'http', response.status);
    }
  } catch {
    // Not our JSON (platform 502/504 page, empty body): fall through.
  }
  return new AiStreamError(httpErrorMessage(response.status), 'http', response.status);
}

/**
 * Reads one AI route response to its terminal line.
 *
 * @param response - The fetch promise itself (so a network failure becomes an Italian message
 *   too) or an already-resolved Response
 * @param onPhase - Called for every phase line, heartbeats included (dedupe in the UI)
 * @returns The result line
 * @throws AiStreamError - for an error line, an HTTP failure, a network failure, or a stream
 *   that closed without a terminal line. Its message is always Italian and user-facing.
 */
export async function readAiStream(
  response: Response | Promise<Response>,
  onPhase?: (phase: AiPhase) => void
): Promise<AiResultEvent> {
  let res: Response;
  try {
    res = await response;
  } catch {
    throw new AiStreamError(AI_NETWORK_ERROR, 'network');
  }

  if (!res.ok) throw await readHttpError(res);
  if (!res.body) throw new AiStreamError(AI_INTERRUPTED_ERROR, 'network', res.status);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const handle = (line: string): AiResultEvent | null => {
    const event = parseAiStreamLine(line);
    if (!event) return null;
    if (event.type === 'phase') {
      onPhase?.(event.phase);
      return null;
    }
    if (event.type === 'error') throw new AiStreamError(event.message, event.code, res.status);
    return event;
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const { lines, rest } = splitNdjson(buffer);
      buffer = rest;
      for (const line of lines) {
        const result = handle(line);
        if (result) {
          reader.cancel().catch(() => undefined);
          return result;
        }
      }
    }
    buffer += decoder.decode();
    const last = buffer.trim();
    const result = last ? handle(last) : null;
    if (result) return result;
  } catch (error) {
    if (error instanceof AiStreamError) throw error;
    throw new AiStreamError(AI_INTERRUPTED_ERROR, 'network', res.status);
  }

  throw new AiStreamError(AI_INTERRUPTED_ERROR, 'network', res.status);
}
```

#### 4.2.2 NEW `src/lib/api/ai-stream-response.ts` (server writer)

```ts
/**
 * Server half of the NDJSON protocol (reader and event types: lib/utils/read-ai-stream.ts).
 *
 * The route validates auth and body BEFORE calling this, so those failures keep their HTTP
 * status. From here on the status is 200 and every outcome travels as a line: phases while the
 * model works, then exactly one `result` or `error` line.
 *
 * HEARTBEAT: while the model writes a tool input the API sends nothing for 20-30 s (the input is
 * buffered and validated before it is emitted). Proxies may close a connection that stays silent
 * that long, so the current phase is re-sent every 15 s.
 */
import type { AiPhase } from '@/lib/api/claude-stream-loop';
import {
  AI_STREAM_CONTENT_TYPE,
  type AiErrorEvent,
  type AiResultEvent,
  type AiStreamEvent,
} from '@/lib/utils/read-ai-stream';

export const AI_UPSTREAM_ERROR = "L'assistente AI non ha risposto. Riprova tra qualche secondo.";

const HEARTBEAT_MS = 15_000;

export function encodeAiStreamEvent(event: AiStreamEvent): string {
  return `${JSON.stringify(event)}\n`;
}

/**
 * @param run - Does the model call. `emit` forwards a phase (consecutive duplicates are
 *   dropped); `signal` aborts when the client goes away. Returns the terminal event; a throw
 *   becomes an `upstream` error line (logged, never shown raw).
 * @param options.heartbeatMs - Override for tests
 * @param options.label - Log label (`[ai-stream] <label>`)
 */
export function aiStreamResponse(
  run: (emit: (phase: AiPhase) => void, signal: AbortSignal) => Promise<AiResultEvent | AiErrorEvent>,
  options: { heartbeatMs?: number; label?: string } = {}
): Response {
  const encoder = new TextEncoder();
  const abort = new AbortController();
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let current: AiPhase = 'thinking';
      let lastWritten: AiPhase | null = null;

      const write = (event: AiStreamEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(encodeAiStreamEvent(event)));
        } catch {
          closed = true;
        }
      };

      const emit = (phase: AiPhase) => {
        current = phase;
        if (phase === lastWritten) return;
        lastWritten = phase;
        write({ type: 'phase', phase });
      };

      heartbeat = setInterval(() => {
        lastWritten = current;
        write({ type: 'phase', phase: current });
      }, options.heartbeatMs ?? HEARTBEAT_MS);

      run(emit, abort.signal)
        .then(
          terminal => write(terminal),
          error => {
            console.error(`[ai-stream] ${options.label ?? 'route'} failed:`, error);
            write({ type: 'error', code: 'upstream', message: AI_UPSTREAM_ERROR });
          }
        )
        .finally(() => {
          clearInterval(heartbeat);
          if (!closed) {
            closed = true;
            controller.close();
          }
        });
    },
    cancel() {
      closed = true;
      clearInterval(heartbeat);
      abort.abort();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': AI_STREAM_CONTENT_TYPE,
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}
```

#### 4.2.3 NEW `src/lib/utils/chat-delivery.ts` (tool, validation, history, outcome)

```ts
/**
 * Chat delivery: the client tool the chat model calls once per turn to hand over its answer,
 * plus the pure helpers around it.
 *
 * WHY A TOOL AND NOT DELIMITED TEXT:
 * The tool input is JSON the API validates against the schema (`strict: true`), so the message,
 * the recipes and the sources arrive as separate fields: no grammar to re-parse, nothing lost
 * when a web search splits the text. Text the model writes OUTSIDE the tool is ignored when the
 * tool was called (Sonnet 5.5 sometimes narrates before calling it).
 *
 * HISTORY: the client stores each assistant turn as a string. For a delivered turn that string
 * is the tool input as JSON; the server turns it back into the `tool_use` + `tool_result` pair
 * the model produced (measured 2026-12-10: replayed as plain text, the model duplicated its
 * answer outside the tool; replayed as the pair, it did not). Any other string (a turn without
 * a tool call, a tab opened before this format) is replayed as plain text.
 */
import { z } from 'zod';
import type Anthropic from '@anthropic-ai/sdk';
import { AI_RECIPE_SCHEMA, validateAiRecipes } from '@/lib/utils/ai-recipe-schema';
import { aiRecipesToParsed } from '@/lib/utils/ai-recipe-adapter';
import {
  AI_REFUSAL_ERROR,
  extractTextFromBlocks,
  extractWebSearchSources,
  isRefusal,
  isTruncated,
  selectDeclaredSources,
} from '@/lib/utils/claude-blocks';
import type { AiErrorEvent, AiResultEvent } from '@/lib/utils/read-ai-stream';

export const CHAT_TRUNCATED_ERROR =
  'La risposta era troppo lunga e si è interrotta prima della fine. Chiedi meno ricette per volta.';
export const CHAT_SEARCH_TOO_LONG_ERROR =
  'La ricerca ha richiesto troppi passaggi. Prova a chiedere qualcosa di più specifico.';
export const CHAT_INVALID_ERROR = "L'assistente non ha prodotto una risposta leggibile. Riprova.";

export const DELIVERY_TOOL_NAME = 'consegna_risposta';

/** The tool_result content replayed after a delivered turn. */
export const DELIVERY_TOOL_RESULT = 'Consegnata.';

/** History entries replayed to the model (10 exchanges). */
export const MAX_HISTORY_ENTRIES = 20;

const HISTORY_TOOL_ID_PREFIX = 'toolu_hist_';

/**
 * Always declared, always FIRST in `tools`: the tool list then changes only when web search is
 * toggled, so the cached prefix survives the other turns.
 * `strict: true` coexists with web_search_20260209 (measured 2026-12-10, no 400).
 * No `eager_input_streaming`: the client shows phases, not live text, and strict validation of
 * the input is the point.
 */
export const CHAT_DELIVERY_TOOL: Anthropic.Messages.Tool = {
  name: DELIVERY_TOOL_NAME,
  description:
    "Consegna all'utente la risposta del turno: il messaggio per la chat, le ricette complete da importare nel ricettario e le fonti web usate. Va chiamato una sola volta, alla fine del turno, dopo eventuali ricerche.",
  strict: true,
  input_schema: {
    type: 'object',
    properties: {
      message: { type: 'string', description: 'Messaggio conversazionale in italiano, testo semplice.' },
      recipes: {
        type: 'array',
        items: AI_RECIPE_SCHEMA,
        description: 'Ricette complete generate in questo turno; vuoto se nessuna.',
      },
      sources: {
        type: 'array',
        description: 'Pagine web davvero usate; vuoto se non hai cercato.',
        items: {
          type: 'object',
          properties: { url: { type: 'string' }, title: { type: 'string' } },
          required: ['url', 'title'],
          additionalProperties: false,
        },
      },
    },
    required: ['message', 'recipes', 'sources'],
    additionalProperties: false,
  },
};

/**
 * The envelope of the tool input. Recipes are checked one by one later (validateAiRecipes), so
 * one malformed recipe is counted as dropped instead of sinking the message and the others.
 */
export const chatDeliveryInputSchema = z.object({
  message: z.string(),
  recipes: z.array(z.unknown()),
  sources: z.array(z.object({ url: z.string(), title: z.string() })),
});

export type ChatDeliveryInput = z.infer<typeof chatDeliveryInputSchema>;

export type DeliveryOutcome =
  | { kind: 'delivered'; input: ChatDeliveryInput; textOutsideChars: number }
  | { kind: 'invalid'; textOutsideChars: number }
  | { kind: 'none'; text: string };

/**
 * Reads the turn's outcome from the response blocks.
 *
 * @param blocks - Every block of the turn (continuations included)
 * @param text - The turn's text, already joined by extractTextFromBlocks
 * @returns The LAST consegna_risposta call, validated; or the text when no call was made
 */
export function findDelivery(blocks: unknown[], text: string): DeliveryOutcome {
  let last: { input?: unknown } | null = null;
  for (const block of Array.isArray(blocks) ? blocks : []) {
    if (typeof block !== 'object' || block === null) continue;
    const candidate = block as { type?: unknown; name?: unknown; input?: unknown };
    if (candidate.type === 'tool_use' && candidate.name === DELIVERY_TOOL_NAME) last = candidate;
  }
  if (!last) return { kind: 'none', text };

  const parsed = chatDeliveryInputSchema.safeParse(last.input);
  return parsed.success
    ? { kind: 'delivered', input: parsed.data, textOutsideChars: text.length }
    : { kind: 'invalid', textOutsideChars: text.length };
}

/** Same cleanup the bubble used to do client-side: bold and italic markers out, trimmed. */
export function plainChatMessage(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .trim();
}

/** The bubble text for a delivery, or null when there is nothing to show at all. */
export function deliveryReply(input: ChatDeliveryInput): string | null {
  const message = plainChatMessage(input.message);
  if (message) return message;
  if (input.recipes.length === 0) return null;
  return input.recipes.length === 1 ? 'Ecco la ricetta.' : 'Ecco le ricette.';
}

/** The assistant turn as the client stores it (see the module comment). */
export function serializeDeliveryForHistory(input: ChatDeliveryInput): string {
  return JSON.stringify(input);
}

/** A stored assistant turn back to a delivery, or null when it is plain text. */
export function parseHistoryDelivery(content: string): ChatDeliveryInput | null {
  if (!content.trimStart().startsWith('{')) return null;
  try {
    const parsed = chatDeliveryInputSchema.safeParse(JSON.parse(content));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

type HistoryEntry = { role: 'user' | 'assistant'; content: string; index: number };

function readHistory(history: unknown): HistoryEntry[] {
  if (!Array.isArray(history)) return [];
  const entries: HistoryEntry[] = [];
  history.forEach((entry, index) => {
    if (typeof entry !== 'object' || entry === null) return;
    const { role, content } = entry as { role?: unknown; content?: unknown };
    if ((role === 'user' || role === 'assistant') && typeof content === 'string' && content.trim()) {
      entries.push({ role, content, index });
    }
  });
  return entries;
}

function withToolResult(
  toolUseId: string | null,
  content: Anthropic.Messages.ContentBlockParam[]
): Anthropic.Messages.ContentBlockParam[] {
  if (!toolUseId) return content;
  return [{ type: 'tool_result', tool_use_id: toolUseId, content: DELIVERY_TOOL_RESULT }, ...content];
}

/**
 * The `messages` array for one chat turn.
 *
 * - Keeps the last MAX_HISTORY_ENTRIES entries; drops leading assistant entries and any entry
 *   whose role repeats the previous one (the API needs alternation after a tool_use).
 * - A delivered assistant turn becomes a `tool_use` with id `toolu_hist_<n>`, n = its position
 *   in the history the client sent: stable across turns, so the cached prefix stays identical.
 * - The user turn after it opens with the matching `tool_result` (the API requires it first).
 * - A trailing user entry with no answer is dropped: the current turn replaces it.
 *
 * @param history - `conversationHistory` from the request body, unvalidated
 * @param current - This turn's user content (images, guidance, text)
 */
export function buildChatMessages(
  history: unknown,
  current: Anthropic.Messages.ContentBlockParam[]
): Anthropic.Messages.MessageParam[] {
  const entries = readHistory(history);
  const window = entries.slice(Math.max(0, entries.length - MAX_HISTORY_ENTRIES));
  const messages: Anthropic.Messages.MessageParam[] = [];
  let pendingToolUseId: string | null = null;

  for (const entry of window) {
    const previous = messages[messages.length - 1];
    if (!previous && entry.role !== 'user') continue;
    if (previous && previous.role === entry.role) continue;

    if (entry.role === 'assistant') {
      const delivery = parseHistoryDelivery(entry.content);
      if (delivery) {
        const id = `${HISTORY_TOOL_ID_PREFIX}${entry.index}`;
        messages.push({
          role: 'assistant',
          content: [{ type: 'tool_use', id, name: DELIVERY_TOOL_NAME, input: delivery }],
        });
        pendingToolUseId = id;
      } else {
        messages.push({ role: 'assistant', content: entry.content });
        pendingToolUseId = null;
      }
      continue;
    }

    messages.push({
      role: 'user',
      content: pendingToolUseId
        ? withToolResult(pendingToolUseId, [{ type: 'text', text: entry.content }])
        : entry.content,
    });
    pendingToolUseId = null;
  }

  if (messages[messages.length - 1]?.role === 'user') messages.pop();
  const last = messages[messages.length - 1];
  const lastToolUse =
    last?.role === 'assistant' && Array.isArray(last.content) && last.content[0]?.type === 'tool_use'
      ? last.content[0].id
      : null;

  messages.push({ role: 'user', content: withToolResult(lastToolUse, current) });
  return messages;
}

/** Request facts logged with the outcome, so the cache measure can be filtered in the logs. */
export interface ChatTurnLogContext {
  /** Entries of `conversationHistory` the client sent (0 on the first turn). */
  historyEntries: number;
  /** True when the family profile went into the system prompt. */
  familyContext: boolean;
}

/**
 * The terminal event of one chat turn, from the tool loop's output. Order matters:
 * 1. refusal → error (a refusal can cut a tool input mid-way: never use it);
 * 2. max_tokens → error, even with a tool call present (a truncated input can still validate);
 * 3. a valid consegna_risposta call → result (text outside the tool ignored; each recipe
 *    validated on its own, the invalid ones counted in `dropped`);
 * 4. an invalid call → error;
 * 5. no call: paused at the continuation cap → error; text → result with that text, no
 *    recipes and no sources (logged: the prompt asks for the tool every turn); nothing → error.
 * Nothing of a failed turn reaches the client's history: only a result carries rawContent.
 */
export function chatTurnOutcome(
  loop: { blocks: unknown[]; stopReason: string | null; truncated: boolean },
  context: ChatTurnLogContext
): AiResultEvent | AiErrorEvent {
  if (isRefusal(loop.stopReason)) return { type: 'error', code: 'refusal', message: AI_REFUSAL_ERROR };
  if (isTruncated(loop.stopReason)) return { type: 'error', code: 'truncated', message: CHAT_TRUNCATED_ERROR };

  const text = extractTextFromBlocks(loop.blocks);
  const { errorCodes } = extractWebSearchSources(loop.blocks);
  if (errorCodes.length > 0) console.warn('Web search reported errors:', errorCodes);

  const outcome = findDelivery(loop.blocks, text);

  if (outcome.kind === 'delivered') {
    const reply = deliveryReply(outcome.input);
    if (!reply) return { type: 'error', code: 'invalid', message: CHAT_INVALID_ERROR };
    const { recipes: valid, invalid } = validateAiRecipes(outcome.input.recipes);
    const adapted = aiRecipesToParsed(valid);
    const recipes = adapted.recipes;
    const dropped = adapted.dropped + invalid;
    const sources = selectDeclaredSources(outcome.input.sources, loop.blocks);
    console.info('[ai-format] chat delivered', {
      ...context,
      textOutsideChars: outcome.textOutsideChars,
      recipes: recipes.length,
      dropped,
      sourcesDeclared: outcome.input.sources.length,
      sourcesKept: sources.length,
    });
    return {
      type: 'result',
      recipes,
      dropped,
      truncated: false,
      reply,
      sources,
      rawContent: serializeDeliveryForHistory(outcome.input),
    };
  }

  if (outcome.kind === 'invalid') {
    console.warn('[ai-format] chat invalid-tool-input', { ...context, textOutsideChars: outcome.textOutsideChars });
    return { type: 'error', code: 'invalid', message: CHAT_INVALID_ERROR };
  }

  if (loop.truncated) return { type: 'error', code: 'truncated', message: CHAT_SEARCH_TOO_LONG_ERROR };

  const reply = plainChatMessage(outcome.text);
  if (!reply) return { type: 'error', code: 'invalid', message: CHAT_INVALID_ERROR };
  console.warn('[ai-format] chat no-tool-call', { ...context, textChars: outcome.text.length });
  return {
    type: 'result',
    recipes: [],
    dropped: 0,
    truncated: false,
    reply,
    // Nothing was declared, so nothing is shown: the search results alone are not sources.
    sources: [],
    rawContent: outcome.text,
  };
}
```

#### 4.2.4 CHANGED `src/lib/utils/claude-blocks.ts`

`extractTextFromBlocks` (:31-52) is replaced and two exports are added; `isTruncated` is 01's.
The comment at :34-36 is replaced by the one below.

```ts
function isTextBlock(block: unknown): block is { type: 'text'; text: string } {
  return (
    typeof block === 'object' &&
    block !== null &&
    (block as { type?: unknown }).type === 'text' &&
    typeof (block as { text?: unknown }).text === 'string'
  );
}

/**
 * Concatenates the text of every `text` block, in order.
 *
 * Two kinds of split, two joins:
 * - ADJACENT text blocks are one passage cut by citations (web search splits a sentence at
 *   every cited span), so they are joined with nothing in between;
 * - text blocks with another block between them (a search, a thinking block) are separate
 *   passages, joined with a newline so one sentence's end is not welded onto the next.
 * A malformed entry (no `type`, a text block without text) is skipped and splits nothing.
 */
export function extractTextFromBlocks(blocks: unknown[]): string {
  if (!Array.isArray(blocks)) return '';

  let text = '';
  let sawText = false;
  let previousWasText = false;

  for (const block of blocks) {
    if (isTextBlock(block)) {
      if (sawText && !previousWasText) text += '\n';
      text += block.text;
      sawText = true;
      previousWasText = true;
    } else if (
      typeof block === 'object' &&
      block !== null &&
      typeof (block as { type?: unknown }).type === 'string' &&
      (block as { type: string }).type !== 'text'
    ) {
      previousWasText = false;
    }
  }

  return text;
}

// … extractWebSearchSources unchanged (:54-107) …

/**
 * Comparison key for a URL: scheme, lower-cased host, path without trailing slashes, query.
 * The fragment is dropped. Null for anything that is not an absolute URL.
 */
export function normalizeSourceUrl(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return `${parsed.protocol}//${parsed.host.toLowerCase()}${parsed.pathname.replace(/\/+$/, '')}${parsed.search}`;
  } catch {
    return null;
  }
}

/**
 * The sources to show under a chat reply: the pages the model DECLARED it used, kept only if
 * the search of this turn actually returned them (a declared URL the search never returned is
 * an invention and is dropped). Titles come from the search result, not from the model.
 *
 * - No search result in this turn → no sources, whatever the model declared.
 * - The model declared none → none: it is saying it used no page.
 * - It declared some but none matched (a URL rewritten on the way) → the first results of the
 *   search, as before this rule existed (extractWebSearchSources).
 */
export function selectDeclaredSources(declared: WebSearchSource[], blocks: unknown[]): WebSearchSource[] {
  const results = new Map<string, WebSearchSource>();
  for (const source of collectAllSearchResults(blocks)) {
    const key = normalizeSourceUrl(source.url);
    if (key && !results.has(key)) results.set(key, source);
  }
  if (results.size === 0 || declared.length === 0) return [];

  const kept: WebSearchSource[] = [];
  const seen = new Set<string>();
  for (const source of declared) {
    const key = normalizeSourceUrl(source.url);
    if (!key || seen.has(key)) continue;
    const match = results.get(key);
    if (!match) continue;
    seen.add(key);
    kept.push(match);
  }

  return kept.length > 0 ? kept.slice(0, MAX_SOURCES) : extractWebSearchSources(blocks).sources;
}

function collectAllSearchResults(blocks: unknown[]): WebSearchSource[] {
  if (!Array.isArray(blocks)) return [];
  const found: WebSearchSource[] = [];
  for (const block of blocks) {
    if (typeof block !== 'object' || block === null) continue;
    if ((block as { type?: unknown }).type !== 'web_search_tool_result') continue;
    const content = (block as { content?: unknown }).content;
    if (!Array.isArray(content)) continue;
    for (const result of content) {
      if (typeof result !== 'object' || result === null) continue;
      const url = (result as { url?: unknown }).url;
      if (typeof url !== 'string') continue;
      const title = (result as { title?: unknown }).title;
      found.push({ url, title: typeof title === 'string' && title.trim() ? title : url });
    }
  }
  return found;
}
```

### 4.3 Component

**NEW `src/components/ui/ai-phase-indicator.tsx`** — `AiPhaseIndicator({ stage, labels, className })`,
`AiWaitStage = AiPhase | 'enriching'`, `CHAT_WAIT_LABELS`, `TEXT_WAIT_LABELS`, `PDF_WAIT_LABELS`,
`AI_SLOW_HINT`. Design (DESIGN.md): the assistant bubble's own surface (`bg-muted/70`,
`rounded-2xl rounded-bl-sm`, taupe border), a small terracotta stamp (`bg-primary/10` circle
with the phase icon: ChefHat, Globe, PenLine, Sparkles) breathing with the existing
`animate-gentle-pulse`, the Jost label cross-fading on each change (`key={stage}` +
`animate-fade-up`, 400 ms ease-out-quart); every motion class paired with
`motion-reduce:animate-none`; no bounce (AGENTS.md:67), no blue, terracotta ≤ one stamp.

```tsx
'use client';

import { useEffect, useState } from 'react';
import { ChefHat, Globe, PenLine, Sparkles, type LucideIcon } from 'lucide-react';
import type { AiPhase } from '@/lib/api/claude-stream-loop';
import { cn } from '@/lib/utils/cn';

/**
 * Waiting indicator of the AI assistant: one calm line that says what the assistant is doing
 * (the phase comes from the server's NDJSON stream), never live text. The answer appears all
 * at once when it is ready.
 *
 * `enriching` is the client's own last stage: the answer has arrived and the recipe previews
 * are being enriched (category, season, nutrition).
 */
export type AiWaitStage = AiPhase | 'enriching';
export type AiWaitLabels = Record<AiWaitStage, string>;

export const CHAT_WAIT_LABELS: AiWaitLabels = {
  thinking: 'Sto pensando…',
  searching: 'Cerco sul web…',
  writing: 'Scrivo la risposta…',
  enriching: 'Preparo le schede delle ricette…',
};

export const TEXT_WAIT_LABELS: AiWaitLabels = {
  thinking: 'Leggo il tuo testo…',
  searching: 'Leggo il tuo testo…',
  writing: 'Metto in ordine la ricetta…',
  enriching: 'Suggerisco categorie e valori nutrizionali…',
};

export const PDF_WAIT_LABELS: AiWaitLabels = {
  thinking: 'Leggo il PDF…',
  searching: 'Leggo il PDF…',
  writing: 'Trascrivo le ricette…',
  enriching: 'Suggerisco categorie e valori nutrizionali…',
};

export const AI_SLOW_HINT = 'Una ricetta completa richiede di solito da trenta secondi a un minuto.';

const SLOW_AFTER_MS = 25_000;

const STAGE_ICONS: Record<AiWaitStage, LucideIcon> = {
  thinking: ChefHat,
  searching: Globe,
  writing: PenLine,
  enriching: Sparkles,
};

interface AiPhaseIndicatorProps {
  stage: AiWaitStage;
  labels: AiWaitLabels;
  className?: string;
}

/** Chat variant: sits where the assistant's next bubble will appear. */
export function AiPhaseIndicator({ stage, labels, className }: AiPhaseIndicatorProps) {
  const [isSlow, setIsSlow] = useState(false);

  // Mounted once per wait: the hint appears only on a genuinely long answer.
  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  const Icon = STAGE_ICONS[stage];

  return (
    <div role="status" className={cn('flex justify-start', className)}>
      <div className="max-w-[85%] rounded-2xl rounded-bl-sm border border-border/70 bg-muted/70 px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <span
              aria-hidden="true"
              className="absolute inset-0 rounded-full border border-primary/20 animate-gentle-pulse motion-reduce:animate-none"
            />
            <Icon key={stage} aria-hidden="true" className="relative h-4 w-4 animate-fade-in motion-reduce:animate-none" />
          </span>
          <p key={stage} className="text-sm text-foreground animate-fade-up motion-reduce:animate-none">
            {labels[stage]}
          </p>
        </div>
        {isSlow && <p className="mt-2 text-xs leading-5 text-muted-foreground">{AI_SLOW_HINT}</p>}
      </div>
    </div>
  );
}
```

**CHANGED `src/components/ui/editorial-loader.tsx`** — root `div` gets `role="status"`; the
label paragraph (`<p className="relative z-10 mt-2 font-display …">{label}</p>`) gets
`key={label}` and `animate-fade-in motion-reduce:animate-none`, so a changing label cross-fades.
Its only user is `assistente-ai/page.tsx` (grep), whose other labels never change.

### 4.4 Client

**CHANGED `src/components/recipe/recipe-chat-input.tsx`**
- Props: `onRecipesExtracted: (recipes: ParsedRecipe[]) => Promise<void>` (was `(markdown: string)`, :88).
- Delete `cleanReply` (:37-55) and the `ChatSource` interface (:65-68; use `WebSearchSource`).
- New state `const [waitStage, setWaitStage] = useState<AiWaitStage>('thinking');`, reset to
  `'thinking'` at the start of `handleSend`.
- `handleSend`, from the fetch (:268) to the end of `try`. The forced token refresh
  (`getFirebaseAuthHeader({ forceRefresh: true })`, awaited today inside the fetch arguments,
  :272; it calls `currentUser.getIdToken(true)`, `client-auth.ts:27`) moves INSIDE the promise
  handed to `readAiStream`: offline, that refresh rejects with Firebase's English
  `auth/network-request-failed` before any fetch exists, and the reader maps every rejection of
  the request promise to `AI_NETWORK_ERROR`:

```ts
const request = (async () =>
  fetch('/api/chat-recipe', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(await getFirebaseAuthHeader({ forceRefresh: true })),
    },
    body: JSON.stringify({ /* unchanged (:275-284) */ }),
  }))();
const result = await readAiStream(request, setWaitStage);

setApiHistory((prev) => [
  ...prev,
  { role: 'user', content: historyContent },
  { role: 'assistant', content: result.rawContent ?? result.reply ?? '' },
]);

const hasRecipes = result.recipes.length > 0;
setMessages((prev) => [...prev, {
  role: 'assistant',
  content: result.reply ?? '',
  hasRecipes,
  ...(result.sources && result.sources.length > 0 ? { sources: result.sources } : {}),
}]);

if (result.dropped > 0) {
  toast.error(result.dropped === 1
    ? 'Una ricetta era incompleta e non è stata importata.'
    : `${result.dropped} ricette erano incomplete e non sono state importate.`);
}
if (hasRecipes) {
  setWaitStage('enriching');
  await onRecipesExtracted(result.recipes);
}
```
- The `catch` keeps the bubble (A-02-10); its text is `err.message` (always Italian now) with
  the current fallback.
- The typing indicator (:445-456) becomes `{isSending && <AiPhaseIndicator stage={waitStage} labels={CHAT_WAIT_LABELS} />}`.

**CHANGED `src/app/(dashboard)/assistente-ai/page.tsx`**
- `handleChatRecipesExtracted(recipes: ParsedRecipe[])` (:209-220): no parse; `if (recipes.length === 0) return;` stays as a guard.
- `handleFileSelected` (:253-270) and `handleTextSubmit` (:311-336): `setWaitStage('thinking')`
  next to `setIsExtracting(true)` (:240, :303) (so a second extraction in a row opens on «Leggo il PDF…» /
  «Leggo il tuo testo…», not on the previous run's «Suggerisco categorie…»); then the same lazy
  request as the chat: `(async () => fetch(url, init))()` with the token awaited inside the async
  function, headers and body as today (extract :253-257, format :311-322), passed to `const result = await readAiStream(request, setWaitStage);`, then
  01's post-processing with `result.recipes` / `result.truncated`; `setWaitStage('enriching')`
  before the enrichment. The `!response.ok` / `response.json()` blocks (:259-268, :325-334)
  disappear.
- New state `const [waitStage, setWaitStage] = useState<AiWaitStage>('thinking');`;
  `loadingMessage` (:454-458) is replaced by
  `(inputMode === 'pdf' ? PDF_WAIT_LABELS : TEXT_WAIT_LABELS)[waitStage]` passed to `EditorialLoader`.
- Remove the `parseExtractedRecipes` import (:11): the function is deleted (4.7).

### 4.5 Routes

**CHANGED `src/app/api/chat-recipe/route.ts`** (whole file rewritten around the unchanged guards)
- Header comment (:19-42) rewritten: tool delivery, NDJSON, history rebuild.
- `CHAT_SYSTEM_PROMPT` = the text measured live on 2026-12-10:

```text
Sei un esperto culinario italiano e assistente personale del ricettario. Il tuo stile è caldo, curioso e professionale. Puoi suggerire ricette nuove, rispondere a domande culinarie, proporre varianti, e aiutare con gli ingredienti disponibili.

COME CONSEGNI LA RISPOSTA:
Chiudi SEMPRE il turno con una sola chiamata allo strumento consegna_risposta: l'app mostra nella chat solo ciò che passa da lì, e importa le ricette nel ricettario. Il testo scritto fuori dallo strumento non viene mostrato.
- message: il tuo messaggio in italiano. Puoi fare domande di chiarimento, commentare le scelte culinarie, spiegare tecniche, suggerire varianti. Scrivi in modo naturale e amichevole.
- recipes: le ricette complete che generi in questo turno. Lista vuota se stai solo conversando o chiedendo chiarimenti.
- sources: le pagine web da cui hai preso qualcosa. Lista vuota se non hai cercato.

${RECIPE_FIELD_RULES}
```
  `RECIPE_FIELD_RULES` is 01's constant, imported from `@/lib/api/ai-recipe-prompts` exactly as
  format-recipe imports it (prescriptive sections rule included — mirror convention,
  AGENTS.md:352).
- `WEB_SEARCH_GUIDANCE` = the text measured live on 2026-12-10 (today's constant, route.ts:123-131, with its
  last three bullets rewritten for the tool); the constant keeps its two leading newlines:

```text
RICERCA WEB:
Hai accesso alla ricerca web. Usala con criterio:
- Cerca quando ti servono informazioni che non hai: ricette regionali poco note, preparazioni tradizionali specifiche, prodotti o ingredienti particolari, tecniche di cui non conosci i dettagli.
- NON cercare per ricette classiche che conosci già bene (carbonara, ragù, tiramisù): rallenta la risposta senza migliorarla.
- Riscrivi sempre le ricette con parole tue. Non copiare testo dalle fonti.
- Finite le ricerche, chiudi comunque con consegna_risposta; in sources metti solo le pagine che hai davvero usato.
```
- `VISION_GUIDANCE` (:139-146): «all'inizio di [RISPOSTA]» → «all'inizio di message»; leading
  `\n\n` removed (it is now its own block).
- `buildExistingRecipesContext` and the `existingRecipes` branch (:216-228, :326-329): untouched
  (dead, spec 04).
- `parseClaudeResponse` (:230-262) and `MAX_HISTORY_TURNS` (:335) deleted.
- `export const maxDuration = 300;` (Hobby maximum with Fluid compute, D10; `"fluid": true` is
  in `vercel.json` and format/extract export the same literal since 01; spec 03 adds it to the
  three small routes).
- POST after the unchanged validation (:283-322):

```ts
const isWebSearchEnabled = useWebSearch === true;
const isFirstMessage = !conversationHistory || conversationHistory.length === 0;
const recipeContext = /* unchanged :327-329 */;
const messageText = hasText ? message.trim() : '';

const userContent: Anthropic.Messages.ContentBlockParam[] = [
  ...imageBlocks,
  ...(imageBlocks.length > 0 ? [{ type: 'text' as const, text: VISION_GUIDANCE }] : []),
  { type: 'text', text: recipeContext + messageText || 'Guarda le foto che ho allegato.' },
];

const system: Anthropic.Messages.TextBlockParam[] = [
  { type: 'text', text: CHAT_SYSTEM_PROMPT + (isWebSearchEnabled ? WEB_SEARCH_GUIDANCE : '') },
  ...(familyContext.promptContext ? [{ type: 'text' as const, text: familyContext.promptContext }] : []),
];

const anthropic = new Anthropic({ apiKey });
const params = {
  model: AI_MODEL,
  max_tokens: 32000,                       // room for adaptive thinking plus several full recipes
  cache_control: { type: 'ephemeral' as const },
  system,
  tools: [
    CHAT_DELIVERY_TOOL,                    // always first: stable prefix
    ...(isWebSearchEnabled
      ? [{ type: 'web_search_20260209' as const, name: 'web_search' as const, max_uses: 4 }]
      : []),
  ],
  messages: buildChatMessages(conversationHistory, userContent),
};

const logContext = {
  historyEntries: Array.isArray(conversationHistory) ? conversationHistory.length : 0,
  familyContext: Boolean(familyContext.promptContext),
};

return aiStreamResponse(
  async (emit) =>
    chatTurnOutcome(
      await streamMessageWithToolLoop(anthropic, params, { onPhase: emit, label: 'chat-recipe' }),
      logContext
    ),
  { label: 'chat-recipe' }
);
```
  No `tool_choice` (auto by default; forced is a 400 on 5.5), no `thinking`, no
  `eager_input_streaming`. The outer `catch` (:418-428) now only sees pre-stream failures.

**CHANGED `src/app/api/format-recipe/route.ts` and `src/app/api/extract-recipes/route.ts`**
Everything after the body/file validation runs inside `aiStreamResponse(async (emit) => …, { label })`;
01's `streamMessageWithToolLoop` call keeps its options (`{ label: 'format-recipe' }` /
`{ label: 'extract-recipes' }`) and gains `onPhase: emit`. After the call:

```ts
if (isRefusal(result.stopReason)) {
  return { type: 'error', code: 'refusal', message: AI_REFUSAL_ERROR };
}
const delivered = deliverAiRecipes(result, 'format-recipe'); // 'extract-recipes' in extract
if (!delivered.ok) {
  // 01's helper says WHAT failed (its message); the loop's flag says WHY.
  return { type: 'error', code: result.truncated ? 'truncated' : 'invalid', message: delivered.error };
}
// Zero recipes is a result too: 01's page logic tells «nothing found» from «N incomplete».
return { type: 'result', recipes: delivered.recipes, dropped: delivered.dropped, truncated: delivered.truncated };
```

| Outcome after the model call | 01 answers | 02 writes |
|---|---|---|
| `isRefusal` | 422 `AI_REFUSAL_ERROR` | `{type:'error', code:'refusal', message: AI_REFUSAL_ERROR}` |
| `delivered.ok`, `truncated: true` (salvage ≥ 1 recipe) | 200 `{recipes, dropped, truncated:true}` | `{type:'result', recipes, dropped, truncated:true}` |
| `!delivered.ok`, `result.truncated` | 502 `AI_TRUNCATED_EMPTY_ERROR` | `{type:'error', code:'truncated', message: delivered.error}` (01's text) |
| `!delivered.ok`, not truncated | 502 `AI_UNREADABLE_ERROR` | `{type:'error', code:'invalid', message: delivered.error}` (01's text) |
| `delivered.ok`, 0 recipes | 200 with `recipes: []` | `{type:'result', recipes: [], dropped, truncated}`: 01's `processDeliveredRecipes` keeps showing its empty message or its «N ricette incomplete» toast |
| `delivered.ok` | 200 | `{type:'result', recipes, dropped, truncated:false}` |
| SDK throws | 500 | `{code:'upstream'}` via `aiStreamResponse` |

No new user-facing text on these two routes. `success`, `userCategories` and `metadata` are not
part of the result line (the verdict's `AiResultEvent`); the page reads `recipes`, `dropped` and
`truncated` only.

### 4.6 Other surfaces

- **NEW tests** (section 6). **DELETED** `src/lib/api/claude-tool-loop.ts` (no caller left).
- `README.md` API section: the three recipe routes' response blocks (4.8 / section 9).

### 4.7 Removed code (AC9)

`parseClaudeResponse`, `MAX_HISTORY_TURNS` and the delimiter comment (chat route);
`createMessageWithToolLoop` + `ToolLoopResult` (whole file); `cleanReply`, `assistantRaw`
(:295), `ChatSource` (chat input); the `parseExtractedRecipes` import (`page.tsx:11`) and call
(`page.tsx:210`); in `src/lib/utils/recipe-parser.ts`, the markdown grammar 01 kept for the chat:
`parseExtractedRecipes`, `parseRecipeSection`, `parseIngredientLine`, `parseTimeToMinutes`,
`toTitleCase`, `extractEquipmentFromSteps`, `replaceAiQuantityReferences`,
`capitalizeSectionName`, `stripMarkdown`, `SECTION_HEADER_PATTERNS` (grep at de6e64a: these names
occur only in `recipe-parser.ts`, `recipe-parser.test.ts` and the `page.tsx` import); what stays
in the file is `ParsedRecipe` (:7-22), `extractStepDuration` and the fetch helpers of the JSON
routes. `src/lib/utils/recipe-parser.test.ts` is DELETED: every case in it exercises
`parseExtractedRecipes` (:5 import, describes at :8 and :58, plus 01's all-caps pin), and 01's
`extract-step-duration.test.ts` already covers `extractStepDuration`. The test
`should keep [RISPOSTA]/[RICETTE] parseable…` (`claude-blocks.test.ts:53-70`) goes too.

### 4.8 Indirect readers (re-measure or touch)

- `e2e/ai-routes.spec.ts:8-50` — reads the status of chat/format/extract before the stream:
  unchanged and still load-bearing (validation stays before `aiStreamResponse`).
- `e2e/ai-assistant.spec.ts` (01's) — fulfils `/api/format-recipe` with a JSON body through
  `page.route`. After this spec the page reads it with `readAiStream`: a JSON body has no `type`
  line, the final flush finds no terminal event and every test there fails on
  `AI_INTERRUPTED_ERROR`. CHANGED: the format fulfils answer
  `contentType: 'application/x-ndjson'` with a local helper
  `ndjson(...events) => events.map((e) => JSON.stringify(e) + '\n').join('')` (e2e specs do not
  import from `src/`) and the events `{type:'phase',phase:'writing'}` +
  `{type:'result', recipes, dropped, truncated}` carrying the same recipes, `dropped` and
  `truncated` as 01's bodies; 01's non-JSON 504 test now expects the toast
  `AI_TIMEOUT_ERROR` («L'assistente ha impiegato troppo tempo a rispondere…») instead of
  «Errore durante la formattazione». The suggest/estimate fulfils stay JSON.
- `src/lib/utils/recipe-parser.ts` fetch helpers (`getAISuggestionForRecipe` etc.,
  :589-598/:654/:729) call the JSON routes: untouched (no NDJSON there).
- `[ai-usage]` log lines: written by 01's loop, labelled `chat-recipe` for the chat (the label
  is passed in 4.5); this spec adds `[ai-format] chat delivered` / `chat invalid-tool-input` /
  `chat no-tool-call`, each with `historyEntries` and `familyContext` — the measure in section 8
  reads both in the same request.
- `doc/guide/guided-testing.md:159` checks `success: true` / `metadata.model` on the three
  routes: those fields no longer exist on them; the new record (section 9) states the NDJSON
  form. The old line stays as history.
- Spec 03 (error mapping) writes `code:'upstream'` refinements into the same error line; spec
  04 (chat client state) reads `AiStreamError` and `result.rawContent`.

---

## 5. Constraints and traps

- **Forced `tool_choice` → 400 on Sonnet 5.5** (AGENTS.md:42; skill `tool-use-concepts.md:106`).
  *Here this means* no `tool_choice` at all; the prompt asks for the tool, and A-02-6 covers a
  missing call.
- **Truncated tool input can validate** (skill `streaming.md:131-138`). *Here this means*
  `isTruncated` is checked before `findDelivery`; a `max_tokens` turn never produces a result.
- **Refusal on HTTP 200** (AGENTS.md:43). *Here this means* `isRefusal` is the first check in
  `chatTurnOutcome` and in format/extract, and it becomes an error line, not a 422 (A-02-4).
- **pause_turn resume: no added user message** (AGENTS.md:92). *Here this means* the chat goes
  through 01's `streamMessageWithToolLoop`; its test pins the message shape.
- **Thinking blocks are never replayed** (AGENTS.md:356; preserved-thinking check). *Here this
  means* the rebuilt history contains `tool_use`/`tool_result` and text only; measured
  2026-12-10 (live call) that Sonnet 5.5 accepts a tool_use turn without its thinking.
- **`tool_result` must open the user turn after a `tool_use`.** *Here this means*
  `buildChatMessages` puts it before images and text, and keeps role alternation.
- **Photos not replayed** (AGENTS.md:95). *Here this means* the stored user turn keeps the text
  marker; the photo description now lives in `message`, inside the stored JSON.
- **Family context scope** (AGENTS.md:46, :350): chat and free text only. *Here this means* the
  move into the chat's system changes where it sits, not who gets it; format is untouched.
- **Prescriptive sections mirror** (AGENTS.md:352). *Here this means* the chat imports the same
  `RECIPE_FIELD_RULES` (`@/lib/api/ai-recipe-prompts`) as format; extract keeps its own.
- **Web search: never declare `code_execution`** (CLAUDE.md:162). *Here this means* `tools` is
  `[consegna_risposta, web_search?]`; `server_tool_use` named `code_execution` still appears
  (the search's internal filtering) and maps to «searching».
- **Next route files export only handlers and config.** *Here this means* the tool, the prompts
  the tests need and the outcome logic live in `chat-delivery.ts`; the route exports `POST` and
  `maxDuration` only.
- **Compression can buffer a stream** (`output: 'standalone'`, `next.config.js`). *Here this
  means* the response sends `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`;
  guided D measures arrival times on `next dev`, rollout step 2 on Vercel.
- **Jest runs in jsdom** (`jest.config.js:11`). *Here this means* route, reader, writer and loop
  tests start with `/** @jest-environment node */`; the chat input test mocks `readAiStream`
  (keeping the real `AiStreamError`) and `@/lib/firebase/client-auth` (pattern of
  `recipe-parser.test.ts:1-3`). jsdom has no `scrollIntoView` and `jest.setup.ts` only imports
  jest-dom, while the chat scrolls `messagesEndRef` on every message (`recipe-chat-input.tsx:137-139`,
  ref at :458): the test stubs `Element.prototype.scrollIntoView` in `beforeAll`.
- **Motion needs a reduced-motion fallback; no bounce** (AGENTS.md:67, §6 :330). *Here this
  means* every `animate-*` in the indicator carries `motion-reduce:animate-none`.
- **Shared loading states** (AGENTS.md:68). *Here this means* PDF/text keep `EditorialLoader`;
  the chat indicator is one shared component, not ad-hoc classes.
- **Deploy skew.** A tab opened before the deploy JSON-parses an NDJSON body once (English
  SyntaxError); a reload fixes it. Declared in rollout.
- **The forced token refresh is a network call** (`client-auth.ts:27`,
  `getIdToken(forceRefresh)`). *Here this means* it is awaited inside the promise handed to
  `readAiStream` on all three callers (4.4), never while building the fetch arguments outside
  it; otherwise, offline, Firebase's English `auth/network-request-failed` reaches the bubble,
  the toast and the banner. `getFirebaseAuthHeader` also throws «Autenticazione richiesta» with
  no signed-in user (:20-22); inside the promise that case reads as `AI_NETWORK_ERROR`. It is
  unreachable on the dashboard, whose layout wraps every page in `ProtectedRoute`
  (`src/app/(dashboard)/layout.tsx:99`).
- **A 504 is only visible before the stream** (A-02-13). *Here this means* a platform timeout
  after the 200 reads «La risposta si è interrotta prima della fine. Riprova.»; the chat sets
  `maxDuration = 300` so the platform limit is the Hobby ceiling with Fluid compute (on through
  01's `vercel.json`), not a shorter default; route test «maxDuration is 300» pins the export.
- **Known limit: screen locked or app in the background during the wait.** iOS suspends the
  page, the fetch stream breaks and the reader shows `AI_INTERRUPTED_ERROR`, while the server
  finishes and pays for an answer nobody reads (the `signal` of `aiStreamResponse` is not wired
  into the SDK call before spec 03). *Here this means* the turn is lost, the history is untouched
  (nothing of a failed turn enters it), and a resend costs one more call. The owner sees it
  once on their phone after the deploy (rollout step 3); stopping the paid work is spec 03's,
  recovering the answer is out of scope (section 10).

---

## 6. Tests

Every test below names the mutation that turns it red.

**Jest, pure (`src/lib/utils/`)**
- `claude-blocks.test.ts` (changed)
  - «joins adjacent text blocks with nothing» → red if `extractTextFromBlocks` goes back to `join('\n')`.
  - «keeps a newline across a non-text block» (existing :22-36, kept) → red if all blocks are joined with `''`.
  - «a malformed entry splits nothing» (`[{type:'text',text:'a'}, null, {type:'text',text:'b'}]` → `'ab'`) → red if `null` resets `previousWasText`.
  - `selectDeclaredSources`: «declared and returned: kept, title from the result» → red if the declared title is used; «trailing slash and host case match» → red without `normalizeSourceUrl`; «invented URL dropped, others kept» → red if declared sources are returned unfiltered; «none declared → none» → red if the fallback also runs on an empty declaration; «declared, none matched → first four results» → red if it returns `[]`; «no search in the turn → none» → red if declared sources are returned when there are no results.
  - Delete :53-70 (delimiter test).
- `chat-delivery.test.ts` (new)
  - `findDelivery` «last call wins» → red if the first call is taken; «invalid input» → red without `safeParse`.
  - `deliveryReply` «bold removed / empty message with recipes → Ecco la ricetta» → red without `plainChatMessage` / without the fallback.
  - `buildChatMessages`: «delivered turn → tool_use + tool_result» → red if assistant JSON is replayed as text; «old `[RISPOSTA]` string → text» → red if every assistant turn is wrapped; «ids are positions in the SENT history» with 24 entries (id `toolu_hist_5` for the delivered turn at index 5) → red if numbered inside the 20-entry window; «tool_result precedes images» → red if appended after; «leading assistant, repeated role, dangling user dropped» → red if any guard is removed (roles asserted).
  - `chatTurnOutcome` (second argument `{ historyEntries: 2, familyContext: true }`): «refusal first, even with a tool call» → red if the delivery is read first; «max_tokens with a tool call → truncated» → red if `isTruncated` moves after `findDelivery`; «delivered → result, rawContent is the input JSON, text outside ignored» → red if `rawContent` is the reply; «one invalid recipe is dropped, the message and the valid recipe survive» (a second recipe with `servings: 'quattro'` → `recipes.length 1`, `dropped 1`, reply kept) → red if the envelope validates recipes with a zod array (the whole delivery becomes `invalid`) or if `invalid` is not added to `dropped`; «paused at cap without call → search error» → red without the `loop.truncated` branch; «no call, text → reply, 0 recipes» → red if it errors; «no call, text, search done → sources []» → red if the no-call branch returns the search results; «nothing → invalid» → red if an empty reply is returned; «the delivered log line carries the request context» (spy on `console.info`: first argument `'[ai-format] chat delivered'`, `historyEntries 2`, `familyContext true`) → red if the context is not spread into the log.
  - `CHAT_DELIVERY_TOOL`: `strict === true`, no `eager_input_streaming`, `required` = all three keys, and 01's schema-visitor test applied to `input_schema` → red on `eager_input_streaming: true`, on `strict` removed, or on a `maxItems` added.
- `read-ai-stream.test.ts` (new, node env): «phases then result, a line split across chunks» → red without the `rest` buffer; «last line without newline» → red without the final flush; «error line → AiStreamError(code)» → red if error lines are ignored; «closed without terminal line → interrupted» → red if it resolves; «dropped mid-stream → interrupted» → red if the TypeError leaks; «504 text body → AI_TIMEOUT_ERROR» and «502 HTML → AI_UNAVAILABLE_ERROR» → red with an unguarded `response.json()`; «our JSON `{error}` keeps its text» → red if the status message always wins; «rejected request promise → AI_NETWORK_ERROR» (the promise rejects with `Error('Firebase: Error (auth/network-request-failed).')`, as the forced token refresh does offline) → red if `readAiStream` awaits the promise outside its `try`; «garbage lines ignored» → red if unknown lines throw. Ten cases.

**Jest, server modules (node env)**
- `src/lib/api/ai-stream-response.test.ts` (new): «dedupes consecutive phases» → red without the `lastWritten` check; «re-sends the phase every heartbeat» (heartbeatMs 25, run waits 70 ms) → red without the interval; «exactly one terminal line» → red if both a result and an error are written; «a throw → one upstream line» → red if the rejection propagates; «cancel aborts the run's signal» → red without `abort.abort()` in `cancel`; «content-type NDJSON + no-transform» → red if a header is dropped.
- `src/lib/api/claude-stream-loop.test.ts` (CHANGED, created by 01; 01's cases stay as they are): two cases added on 01's fake client (`messages.stream(params)` records `structuredClone(params)` and returns `{ on('streamEvent', cb), finalMessage() }` firing one `content_block_start` per block; shape checked in the planning session against a transcription of 01's loop). «two consecutive pauses then tool_use»: 3 calls, call 2 ends with the first paused content, call 3 with the second, one user message in every call, blocks concatenated in order, `truncated:false`, `continuations:2`, phases `['thinking','searching','writing']` (01's dedupe holds across continuations) → red if a «Continua.» user turn is added on the second resume, if the second paused content is not appended, or if `lastPhase` is reset per request (`searching` twice). «cap 0» (`maxContinuations: 0`, one pause) → one call, `truncated:true`, `stopReason:'pause_turn'` → red on an off-by-one in the `while` condition.

**Jest, routes (node env, `jest.mock('@/lib/api/require-user')` resolving a user, `jest.mock('@anthropic-ai/sdk')` with the same fake)**
- `src/app/api/chat-recipe/route.test.ts` (new): «400 before the stream on an empty message» → red if validation moves inside the stream; «delivers recipes through the tool» (result line, recipes from the adapter, `rawContent` parses to the input) → red if the route reads text; «stops on max_tokens» → red without `isTruncated`; «refusal line» → red without `isRefusal`; «tools[0] is consegna_risposta, with and without web search; max_tokens 32000; no tool_choice, no thinking» → red on any of those changed; «family context in system[1], not in the user text» → red if prepended again; «VISION guidance in the photo turn's content, system unchanged» → red if appended to system; «rebuilds the history» (a JSON assistant turn reaches `params.messages` as `tool_use`) → red if history is passed raw; «maxDuration is 300» → red if the export is dropped; «usage logged under chat-recipe» (spy on `console.info`: a call whose first argument is `'[ai-usage] chat-recipe'`, and the `[ai-format] chat delivered` call carries `historyEntries` equal to the sent history's length) → red if the loop's `label` or the route's `logContext` is dropped.
- `src/app/api/format-recipe/route.test.ts`, `src/app/api/extract-recipes/route.test.ts` (CHANGED, created by 01): 01's answer cases are rewritten as NDJSON lines, one per row of the table in 4.5 (the test reads the body with `readAiStream` or splits it on `\n`): «deliver parsed recipes» → result line; «complete recipes of a truncated answer» → result with `truncated:true`; «502 when nothing complete survived» → error line `truncated` with `AI_TRUNCATED_EMPTY_ERROR`; «502 on an unreadable answer» → error line `invalid` with `AI_UNREADABLE_ERROR`; «422 on a refusal» → error line `refusal` on HTTP 200; new «zero recipes → result with `recipes: []`» → red if a route turns it into an error. Each red if its row reverts to 01's JSON answer or if the code is taken from the message instead of `result.truncated`. 01's request-parameter cases (max_tokens, `json_schema`, effort, family context only in format, prescriptive rule absent from extract, family profile ignored by extract) stay unchanged. Added: «400 before the stream» (format: empty text; extract: multipart without file) → red if validation moves inside the stream.

**Jest, components (jsdom)**
- `src/components/ui/ai-phase-indicator.test.tsx` (new): «shows the label of the stage» → red if labels are not indexed by stage; «role=status» → red if dropped; «slow hint after 25 s» (fake timers) → red without the timer; «every animated element has motion-reduce:animate-none» → red if one is removed.
- `src/components/recipe/recipe-chat-input.test.tsx` (new). Harness: `beforeAll(() => { Element.prototype.scrollIntoView = jest.fn(); })`; `jest.mock('@/lib/utils/read-ai-stream', () => ({ ...jest.requireActual('@/lib/utils/read-ai-stream'), readAiStream: jest.fn() }))` (the real `AiStreamError` and message constants stay); `jest.mock('@/lib/firebase/client-auth', () => ({ getFirebaseAuthHeader: jest.fn().mockResolvedValue({ Authorization: 'Bearer test' }) }))`; `global.fetch = jest.fn()`. Cases: «0 recipes → no indicator, onRecipesExtracted not called» → red with `hasRecipes = !!reply`; «1 recipe → indicator + callback with ParsedRecipe[]» → red if the callback gets a string; «shows the phase» (the mock calls `onPhase('searching')` before resolving → «Cerco sul web…» visible) → red if `onPhase` is not wired; «failed turn leaves the history untouched» (first send rejects with `AiStreamError`, second send's request body has `conversationHistory: []`) → red if the history is updated before the result; «next turn sends rawContent» → red if `reply` is stored; «second send starts from thinking» (first send's mock calls `onPhase('writing')`; second send's mock stays pending → «Sto pensando…» visible) → red without the reset at the start of `handleSend`; «offline token refresh → Italian bubble» (for this case `readAiStream` uses `jest.requireActual`'s implementation and `getFirebaseAuthHeader` rejects with `Error('Firebase: Error (auth/network-request-failed).')` → the bubble shows `AI_NETWORK_ERROR`, `fetch` never called) → red if the header is awaited outside the promise handed to `readAiStream`.

**E2E (`e2e/*.spec.ts`, `e2e/support/backend.ts`)** — `e2e/ai-routes.spec.ts` unchanged: the
chat, format and extract 401/400 pairs assert HTTP statuses before the stream (mutation:
validation inside `aiStreamResponse` → 200 → red). `e2e/ai-assistant.spec.ts` (01's) CHANGED as
in 4.8: its format fulfils become NDJSON; its assertions on Firestore (`db.collection('recipes')`)
and on the toasts stay, except the 504 case, which now expects the `AI_TIMEOUT_ERROR` toast →
red if the page goes back to `response.json()` (the NDJSON body fails to parse and no recipe is
saved) or if `httpErrorMessage` stops mapping 504. No new spec file: the suite's environment
makes no Anthropic call (`e2e/run.mjs:32`), and every post-call branch is covered by the route
tests.

---

## 7. Guided verification

Fixtures: one throwaway user `collaudo-chat@example.test` created on the Auth emulator by
`e2e/scratch/chat-fasi.mjs`, with a family profile «Adulto 40 anni, Bambino 7 anni, note:
ornitorinco»; decoy words «ornitorinco», «fenicottero»; an invented two-recipe PDF generated by
the script with Playwright (`page.setContent(html)` + `page.pdf({ format: 'A4' })`, one invented recipe per page). Environment: `npm run emulators`, then
`FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true npm run dev`
(the two hosts make the Admin SDK verify emulator tokens, `src/lib/firebase/admin.ts:75-79`;
without them every route answers 401 to the emulator user; the dev server reads the real
Anthropic key from `.env.local`; 11 real calls, authorized by D61: 6 in B-C, 5 in F, invented
requests only). The
script calls the routes with `idTokenFor`-style tokens and logs every NDJSON line with its
arrival time.

- **A — Invarianza.** Expected: `npx jest` whole suite green; `npm run test:e2e` whole suite
  green, `e2e/ai-routes.spec.ts` and 01's `e2e/ai-assistant.spec.ts` (NDJSON fulfils) included.
- **B — Cambio di contesto.** Expected: chat with «Che differenza c'è tra fenicottero e ornitorinco in cucina? Non voglio ricette.» → `content-type: application/x-ndjson`, ≥ 1 `phase` line, then one `result` with `recipes: []`, non-empty `reply`, `rawContent` parsing as `{message, recipes, sources}`. (1 call)
- **C — Comportamento nuovo.** Expected, each a real call:
  C1 family toggle on, «Una frittata di ornitorinco per stasera, ricetta completa» → ≥ 1
  recipe, ingredient/step ids are UUIDs, no `[QTY:` left in steps; phases `thinking` → `writing`.
  C2 turn 2 on C1's history, «Fammela senza uova» → result ok; dev-server log line
  `[ai-format] chat delivered` with `textOutsideChars: 0`, `historyEntries: 2`,
  `familyContext: true`; the `[ai-usage] chat-recipe` line of the same request shows
  `cache_read_input_tokens > 0` (closes the cache defect by measurement).
  C3 web search on, «Cerca la ricetta tradizionale del frico friulano» → a `searching` phase
  before `writing`; `sources` ⊆ the turn's search URLs (log `sourcesKept ≤ sourcesDeclared`);
  `reply` non-empty.
  C4 format «fenicottero al forno: 2 patate, 1 cipolla, 20 minuti a 200 gradi» → `result` with 1 recipe.
  C5 extract on the invented PDF → `result` with 2 recipes. (5 calls)
- **D — Sotto la UI.** Expected: in C1-C5 the first `phase` line arrives seconds before the
  result (timestamps differ by > 3 s): the stream is not buffered on `next dev`.
- **E — Casi negativi.** Expected: no token → 401 JSON; empty body → 400 JSON with `error`
  (E2E above, same routes). No per-user resource, so no owner/intruder pair applies.
- **F — Giro guidato** (owner's go). The scratch script `e2e/scratch/chat-giro.mjs` imports
  `openTourWindows` from `scripts/collaudo-finestre.mjs` and opens one window on
  `/assistente-ai` (a second run with `width: 390` for F3), signed in as
  `collaudo-chat@example.test`, with the `prepareContext` option (01, A14). The hook answers the
  page's per-recipe enrichment with a fixed JSON through `context.route(…).fulfill`:
  `**/api/suggest-category` → `{ success: true, suggestion: { categoryNames: ['Secondi'], season: 'tutte_stagioni' } }`,
  `**/api/estimate-calories` → `{ caloriesPerServing: 450, servingWeightGrams: 300, macrosPerServing: { proteinGrams: 20, carbsGrams: 50, fatGrams: 18 } }`.
  The tour's only real calls are F1, F2, F3 and F4 ×2 (5 calls); the `enriching` stage and its
  label still show, because the page sets it before the two fetches.
  F1 desktop, Chat AI, a recipe request: the bubble shows one calm line that changes phase,
  the answer appears all at once, «Ricette generate — vedi sotto» only with cards below. Bug:
  three bouncing dots, live text, or the indicator line jumping.
  F2 same with «Cerca sul web»: «Cerco sul web…» appears; «Fonti consultate» lists pages that
  match the recipe. Bug: no searching phase, or sources unrelated.
  F3 phone window (`--width=390`), light theme, a chat recipe request: indicator legible,
  terracotta stamp only, the bubble does not overflow. Bug: text cut, stamp off-centre, blue
  ring.
  F4 Testo libero, two formats in a row: each time the loader's italic line starts at «Leggo il
  tuo testo…», then «Metto in ordine la ricetta…», then «Suggerisco categorie…». Bug: static
  label, or the second run opening on «Suggerisco categorie…».
  Not covered by the tour: dark theme (the tour tool has no theme option at this commit,
  `scripts/collaudo-finestre.mjs` CLI :168; the indicator uses semantic tokens only, and spec 33
  adds `--scheme=dark` and checks the assistant in dark), reduced motion (component test), the
  504/network messages (reader and component tests), the history rebuild (C2 and unit tests).
  A screen lock during the wait is not in the tour: the tour windows are desktop Chromium, which
  does not suspend a fetch the way iOS does; the mechanism (stream cut → interrupted message,
  history untouched) is pinned by the reader test «dropped mid-stream» and the component test
  «failed turn leaves the history untouched», and the owner sees it once on their phone after the
  deploy (rollout step 3). (5 calls: F1, F2, F3, F4 ×2)
- **G — Ripristino.** Expected: windows closed with `--chiudi`, `node ~/.claude/processi-collaudo.mjs`
  → zero; emulators and dev server stopped; `e2e/scratch/chat-fasi.mjs`, `e2e/scratch/chat-giro.mjs` and the PDF deleted;
  outcome recorded (section 9).

---

## 8. Rollout

- Firestore rules/indexes: none. Environment variables: none new.
- Platform: `"fluid": true` is already in `vercel.json` (01); this spec adds no platform
  setting. The chat's `maxDuration = 300` ships in the route file with the code.
- Owner steps, one per line, with the expected outcome (the 11 real calls of section 7 are
  already authorized, D61: no step before the guided verification):
  1. After the deploy, on the phone: Assistente AI → Chat AI → send one recipe request → the
     phase line changes at least once before the answer. If it never changes but the answer
     arrives, Vercel buffers the stream: report it; not blocking.
  2. Any Assistente AI tab open before the deploy: reload it once → no English error on the next send.
  3. On the phone, send one recipe request and lock the screen for 30 s during the wait, then
     unlock → the bubble reads «La risposta si è interrotta prima della fine. Riprova.» (or the
     answer, if it arrived before the lock); the next send works and continues the same
     conversation.
- Order: code only; no backend step precedes it.
- **Closing measure** (one week of Vercel logs, Logs tab, search `[ai-format] chat`):
  `chat no-tool-call` + `chat invalid-tool-input` lines < 5% of all three kinds together
  (`chat delivered` + `chat no-tool-call` + `chat invalid-tool-input`); and for the requests
  whose `[ai-format] chat delivered` line has `historyEntries ≥ 2` and `familyContext: true`, the
  `[ai-usage] chat-recipe` line of the same request shows `cache_read_input_tokens > 0`.

---

## 9. Documentation

Net delta per document; the session measures each file before and after. Where spec 01 already
rewrites a line, the text below starts from the text spec 01 leaves (01 § 9) and is the full
final text of that line after this spec; spec 03 starts from it.

| Document | Change | Net Δ chars |
|---|---|---|
| CLAUDE.md, outside the two blocks below | 5 lines, texts below: «Recipe sections» :134 and «Recipe text and timers» :151 rewritten (≈ −50, ≈ −40 against 01's lines), «Thinking per endpoint» :156 rewritten (≈ +15 against 01's line), «Web search and photos» :163 rewritten (+2), one new bullet in «AI model and prompts» (+372) | ≈ +300 |
| CLAUDE.md «Recent Changes» | the entry below replaces 01's entry (one entry in the block) | entry ≈ 860, 01's removed |
| CLAUDE.md «Guided tests closed» | one line added; the 2026-09-11 line (ingredient/method sections) leaves, so the block keeps 8; its full record stays in `doc/guide/guided-testing.md` | ≈ +40 |
| AGENTS.md | rows and paragraphs listed below, each with what it rewrites | +1,490 / −685 ≈ +805 |
| doc/guide/guided-testing.md | record of this guided test: phases A-G, the 11 real calls with their arrival timings, the cache measure of C2, what the tour did not cover (dark theme, screen lock); the sentence «Tour windows opened with the `prepareContext` option of `openTourWindows`, which answers `/api/suggest-category` and `/api/estimate-calories` with a fixed JSON (`context.route(…).fulfill`): the tour's only real calls are F1, F2, F3 and F4 ×2 (5 calls).» | ≈ +1,520 |
| README.md | API section: the response blocks of chat, format and extract become NDJSON (event types, error codes); :642 project tree `recipe-parser.ts # Markdown → Recipe parser` → `# ParsedRecipe type, step duration, AI helper fetches`; :155 rewritten whole to «AI-generated recipes (chat, free text, PDF) carry the minutes of a timed step in the `durationMinutes` field; the adapter turns it into `step.duration`» | +650 / −400 ≈ +250 |
| Draft Release Temp.md | rewrite :58 («…cite its sources» → the sources are the pages it actually used); add «Improved: while Chat AI, Free Text and PDF work, the assistant shows what it is doing (thinking, searching the web, writing)»; add «Fixed long Chat AI answers losing their recipes without warning: the chat now says the answer was too long» | +450 / −60 ≈ +390 |
| Code comments | `chat-recipe/route.ts` header (:19-42) rewritten; `claude-blocks.ts` :31-37 rewritten; new module headers as in 4.2 | in the code |

DESIGN.md, WORKFLOW.md § 3, SETUP.md, `doc/guide/dipendenze.md`, `doc/guide/pantry-matching.md`:
no change.

**CLAUDE.md — final texts**
- :134 (starting from the text spec 01 leaves), whole line: «- AI recipes carry sections in the `section` field of `AI_RECIPE_SCHEMA` (`lib/utils/ai-recipe-schema.ts`) on chat, free text and PDF; no section = `null`»
- :151 (starting from the text spec 01 leaves), whole line: «- AI step text carries `[QTY:ref]` and the step minutes travel in `durationMinutes` (`AI_RECIPE_SCHEMA`, all three recipe routes); `aiRecipesToParsed()` turns them into `{{qty:id}}` and `step.duration`»
- :156 (starting from the text spec 01 leaves), whole line: «- Thinking per endpoint: `extract`/`format`/`estimate-calories`/`reorganize-recipe` run `adaptive` + `output_config.effort: 'low'`; `suggest` too (with `max_tokens` sized for thinking); `chat` is adaptive default. Chat/format/extract stream through `streamMessageWithToolLoop()` (`max_tokens` 32000/32000/64000) and export `maxDuration = 300` (`vercel.json` `"fluid": true`). `output_config.effort` needs `@anthropic-ai/sdk >= ~0.100`»
- :163, whole line: «- Server-tool responses can return `stop_reason: 'pause_turn'` — always go through `streamMessageWithToolLoop()` (`lib/api/claude-stream-loop.ts`)»
- New bullet, last of «AI model and prompts» (new: no existing bullet covers it): «- The chat answers only through the strict client tool `consegna_risposta` (`lib/utils/chat-delivery.ts`, first in `tools`): text outside it is ignored, a delivered turn is stored as a JSON string and replayed as `tool_use` + `tool_result`. Chat, free text and PDF stream NDJSON phases then one `result`/`error` line (`aiStreamResponse()`/`readAiStream()`); see AGENTS.md»
- «Recent Changes», the entry that replaces 01's:
  «### <session date> — Chat through the `consegna_risposta` tool, phased waiting
  - **Chat**: answers through one strict client tool (`lib/utils/chat-delivery.ts`); `max_tokens` 32000, `maxDuration` 300; a cut answer is an Italian error, never a silent loss; the family profile moves to the system prompt, so turn 2 reads the cache; sources are the pages the model declared and the search returned
  - **Chat, free text, PDF**: NDJSON phases (`aiStreamResponse`/`readAiStream`), Italian messages for 502/504/network/interrupted, `AiPhaseIndicator` in the chat and phased `EditorialLoader` labels; refusal is an error line on 200 on these three routes
  - **Removed**: the markdown chat grammar (`[RISPOSTA]`/`[RICETTE]`, `parseExtractedRecipes`, `SECTION_HEADER_PATTERNS`) and `claude-tool-loop.ts`
  - **Verified live**: 11 real calls, record in the guided-testing guide»
- «Guided tests closed», new first line: «- **<session date> — Chat delivery tool + NDJSON phases**: A-G green, 11 real calls; cache read on turn 2 with the family profile; dark theme not seen» (the session writes the outcome it measured, in this shape); the last line, «2026-09-11 — Ingredient/method sections», is removed.

**AGENTS.md — each change with what it rewrites**
- Quick Reference row :43 «Model refusal on HTTP 200» — rewrites the fix cell (+148); final row: «| Model refusal on HTTP 200 | Sonnet 5.5 can decline a request with `stop_reason: 'refusal'` and no text, on a **200**: the text routes would return an empty recipe, the `json_schema` routes throw a misleading JSON parse error | Every route checks `isRefusal(stop_reason)` (`lib/utils/claude-blocks.ts`) before reading `content`: the three JSON routes answer 422 with `AI_REFUSAL_ERROR`; chat, free text and PDF, whose 200 has already left, write the NDJSON error line `code: 'refusal'` with that message. A new AI route must do the same (2026-12-06) |»
- Quick Reference row :92 «Silent `pause_turn` with server tools» — starting from the text spec 01 leaves (01 adds the stream loop next to the old one); this is the whole final row, which spec 03 extends (+131 against today's row): «| Silent `pause_turn` with server tools | With a server-side tool (web search) the API stops at 10 iterations and returns `stop_reason: 'pause_turn'` on **HTTP 200**: no error. Read as final, the chat turn ends before the `consegna_risposta` call → the user gets no answer and the recipes simply vanish | Always go through `streamMessageWithToolLoop()` (`lib/api/claude-stream-loop.ts`, the only tool loop): it resends the conversation with the paused assistant turn at the end and **no new user message** (a "Continua." breaks the resumption because it reads as a new instruction); still paused at the cap → `truncated: true`, shown by the chat as `CHAT_SEARCH_TOO_LONG_ERROR`. Pinned by `claude-stream-loop.test.ts` (one pause, two in a row, cap 0) |»
- Quick Reference row :106 «Optional group + `$` anchor in a header regex» — removed (−518): `SECTION_HEADER_PATTERNS` and its test file no longer exist (handed to this spec by 01 § 10).
- New Quick Reference row after :92 (new row: no existing row covers it) (+397): «| Chat delivery tool | Sonnet 5.5 may narrate before calling `consegna_risposta`; a cut tool input can still validate; a tool list that changes between turns breaks the cache | Read only the last valid call (`chatTurnOutcome()`, `lib/utils/chat-delivery.ts`), ignore text outside it, check `max_tokens` first; `CHAT_DELIVERY_TOOL` first in `tools`, `strict: true`, no `tool_choice` (2026-12-10) |»
- New Quick Reference row after it (new row: no existing row covers it) (+428): «| NDJSON stream of the recipe routes | After the 200 no status can carry an error; a proxy may close a connection silent for 20-30 s; compression may buffer it | Validate auth and body before `aiStreamResponse()` (`lib/api/ai-stream-response.ts`); then phases and exactly one `result`/`error` line, phase re-sent every 15 s, `Cache-Control: no-cache, no-transform`; the client reads only through `readAiStream()` (2026-12-10) |»
- §5 «AI Duration Token» paragraph (:273-278) — starting from the text spec 01 leaves (snippet block gone, `[DUR]` kept for the chat only); whole final paragraph (≈ −20): «**AI Step Duration**: AI recipes carry the minutes of a step with one clear time in `durationMinutes` (`AI_RECIPE_SCHEMA`, chat, free text and PDF); `null` for a range, an ambiguous time or several times. `aiRecipesToParsed()` writes it to `step.duration`.»
- §5 «Dynamic Step Quantities» (:280) — starting from the text spec 01 leaves; whole final paragraph (≈ +40): «**Dynamic Step Quantities**: stored as `{{qty:ingredientId}}`, resolved at runtime. The AI writes `[QTY:ref]` in the step text on all three recipe routes and `aiRecipesToParsed()` (`lib/utils/ai-recipe-adapter.ts`) converts it. Legacy recipes: use the auto-adapt button in edit mode, high-confidence matches only.»
- §5 «Sections» (:288) — starting from the text spec 01 leaves; its first sentence becomes (≈ −50) «**Sections**: AI recipes carry them in the `section` field of `AI_RECIPE_SCHEMA` (any name; `null` = no section) on all three recipe routes.»; the rest of the paragraph, from «Rendering sorts by **first appearance**», is unchanged.
- §6 «Delight shared states» list (:312-316) — new list item after `EditorialLoader` (new: no existing item covers it) (+94): «- `AiPhaseIndicator` for the chat's wait (phase line from the NDJSON stream, `role="status"`)»
- §7 «Prescriptive Sections Scope» (:352) — starting from the text spec 01 leaves; the clause «— and that's exactly the rule the parser regex bug was betraying (see Quick Reference)» goes (−95): the row it points to (:106) is removed above.
- §7 «Model» paragraph (:356) — starting from the text spec 01 leaves (01 adds the streamed `max_tokens`); this spec rewrites the last sentence and names the chat in the `max_tokens` sentence, whose `maxDuration = 300` clause now covers the chat too (≈ +250 against 01's paragraph). Whole final paragraph, which spec 03 edits next (its `[ai-usage]` baseline clause is still here): «**Model**: `claude-sonnet-5-5` on the AI endpoints (`chat-recipe`, `extract-recipes`, `format-recipe`, `suggest-category`, `estimate-calories`, `reorganize-recipe`). The string is centralized in the `AI_MODEL` constant (`src/lib/utils/constants.ts`): to change model edit **only there** (+ tech stack in README/CLAUDE.md/AGENTS.md). Thinking config per endpoint: every route but the chat sends `thinking: { type: 'adaptive' }` + `output_config: { effort: 'low' }` — `extract-recipes` and `format-recipe` for the ingredient↔procedure consistency check, `estimate-calories` and `reorganize-recipe` for arithmetic over several ingredients / grouping with a bit of sequencing, `suggest-category` because Sonnet 5.5 answers `disabled` with a **400** and at `low` it skips thinking on most simple requests (the owner accepted thinking there, 2026-12-06; `between_tools` was rejected because only Sonnet 5.5 accepts it); `chat-recipe` leaves the adaptive default (effort `high`). Thinking tokens count within `max_tokens`: size it for thinking plus the reply on the `json_schema` routes, where a truncated output fails the parse. Chat (32000), `format-recipe` (32000) and `extract-recipes` (64000) stream through `streamMessageWithToolLoop()` (`lib/api/claude-stream-loop.ts`), because the SDK refuses a non-streaming call with a `max_tokens` that large, and each of the three exports the literal `maxDuration = 300` in its route file. The effort levels were recalibrated between Sonnet 5 and 5.5 and were carried over without a sweep: the `[ai-usage]` log lines are the baseline if cost or latency moves. `suggest-category`, `estimate-calories` and `reorganize-recipe` use `output_config.format` with `json_schema` (`additionalProperties: false` + `required`) instead of stripping backticks by hand. `output_config.effort` requires `@anthropic-ai/sdk >= ~0.100`. No `temperature`/`top_p`/`top_k`/prefill/forced `tool_choice` (a 400 on Sonnet 5.5). Every route checks `isRefusal()` before reading the content (see Quick Reference). The chat history replays text turns and, for a delivered turn, a rebuilt `consegna_risposta` `tool_use` + `tool_result` pair; no thinking block is ever replayed, so the preserved-thinking history check of the 5.5 models does not apply (measured 2026-12-10: Sonnet 5.5 accepts a replayed `tool_use` turn without its thinking).»

---

## 10. Out of scope

| Item | Heir |
|---|---|
| Anthropic 429/529/400 mapped to distinct messages; client timeout/retries; wiring the `signal` of `aiStreamResponse` into the SDK call (G3-g3-ai-error-transport-2/-3) | spec 03 |
| A failed pause_turn resume discarding paid output (G5-g5-pause-turn-resume-protocol-3); json-route truncation (G1-ai-small-routes-model-3/-4/-5) | spec 03 |
| `maxDuration = 300` on suggest-category, estimate-calories, reorganize-recipe | spec 03 |
| The remaining three JSON routes' route tests (rest of G1-tests-tooling-9) | spec 03 |
| Failed chat send: text and photos back in the field, error as a toast (D32; G3-g3-chat-send-failure-loses-input-1/-2/-3) | spec 04 |
| Previews shown before enrichment; input disabled during enrichment (G3-g3-ai-error-transport-5) | spec 04 |
| Cookbook context lost after 10 exchanges and the dead server `existingRecipes` branch (G1-ai-chat-10, G1-ai-chat-11, A4) | spec 04 |
| Tab state kept across navigation (D31) | spec 04 |
| Who may call the routes, size limits on `message`/`conversationHistory` | spec 14 |
| Schema, adapter, salvage, the loop itself, preview `{{qty}}` tokens, `"fluid": true` in `vercel.json` | spec 01 |
| `doc/guide/guided-testing.md:159` overstating coverage | spec 34 |
| Recipe-scoped assistant reusing the delivery tool and the phases | next planning session (assistente AI sulla ricetta) |
| Stopping the paid model call when the client goes away (screen lock, closed tab) | spec 03 (wires the `signal`) |
| Recovering a chat answer produced while the phone was locked (the turn is lost today and stays lost) | next planning session (assistente AI sulla ricetta) |
| The assistant indicator checked in dark theme during a tour (`--scheme=dark` in `scripts/collaudo-finestre.mjs`) | spec 33 |

---

## 11. Contracts and files

**Created (shared; identical names in every later spec)**
- `AiStreamEvent = AiPhaseEvent | AiResultEvent | AiErrorEvent`, `AiStreamErrorCode = 'truncated'|'refusal'|'upstream'|'invalid'`, `AiStreamError(message, code: AiClientErrorCode, status)`, `readAiStream(response: Response | Promise<Response>, onPhase?: (p: AiPhase) => void): Promise<AiResultEvent>`, `httpErrorMessage(status)`, `AI_STREAM_CONTENT_TYPE` — `src/lib/utils/read-ai-stream.ts`.
- `aiStreamResponse(run: (emit: (p: AiPhase) => void, signal: AbortSignal) => Promise<AiResultEvent | AiErrorEvent>, options?: { heartbeatMs?: number; label?: string }): Response`, `encodeAiStreamEvent`, `AI_UPSTREAM_ERROR` — `src/lib/api/ai-stream-response.ts`.
- `CHAT_DELIVERY_TOOL`, `DELIVERY_TOOL_NAME`, `chatDeliveryInputSchema`, `findDelivery`, `buildChatMessages(history: unknown, current: ContentBlockParam[]): MessageParam[]`, `chatTurnOutcome(loop: { blocks; stopReason; truncated }, context: ChatTurnLogContext): AiResultEvent | AiErrorEvent`, `ChatTurnLogContext = { historyEntries: number; familyContext: boolean }`, `serializeDeliveryForHistory`, `parseHistoryDelivery`, `deliveryReply`, `plainChatMessage`, `MAX_HISTORY_ENTRIES` — `src/lib/utils/chat-delivery.ts`.
- `selectDeclaredSources(declared, blocks): WebSearchSource[]`, `normalizeSourceUrl(url): string | null` — `src/lib/utils/claude-blocks.ts`.
- `AiPhaseIndicator`, `AiWaitStage`, `AiWaitLabels`, `CHAT_WAIT_LABELS`, `TEXT_WAIT_LABELS`, `PDF_WAIT_LABELS` — `src/components/ui/ai-phase-indicator.tsx`.

**Deviations from the verdict's contracts (explicit):**
1. *Tool consegna_risposta*: defined in `src/lib/utils/chat-delivery.ts`, not in the route
   (a Next route file may export only handlers/config, and the tests need it); `strict: true`
   fixed by the measured gate. Schema from `ai-recipe-schema.ts` as agreed.
2. *readAiStream*: accepts `Response | Promise<Response>` (superset), so a rejected fetch is
   translated too; `onPhase` optional.
3. *aiStreamResponse*: `run` also receives an `AbortSignal` and returns the terminal event
   (result OR error), plus an `options` argument.
4. *Protocol types* live in `read-ai-stream.ts` (client-safe); `ai-stream-response.ts` imports them.
5. *History*: rebuilt `tool_use`/`tool_result` (A-02-2) instead of «text only».
6. *Error codes*: `AiStreamErrorCode` drops `'no_recipes'`. Zero recipes from format/extract is a
   result line (4.5), so 01's page logic keeps telling «nothing found» from «N incomplete»; a
   chat turn with no recipe is a normal answer. No route writes the code, so it is not declared.

**01's contracts: used unchanged.** No name, signature or file of 01 is renamed or extended here.
`claude-stream-loop.test.ts`, the format/extract route tests and `e2e/ai-assistant.spec.ts` are
01's files that this spec edits (section 6, 4.8); `recipe-parser.test.ts`, which specs 03 and 04
call "existing", is deleted here (every case in it tests the deleted markdown parser): those
specs create it again with the `client-auth` mock of today's lines 1-3.

**Used from spec 01:** `AiRecipe`, `AI_RECIPE_SCHEMA`, `validateAiRecipes(values: unknown[]): { recipes: AiRecipe[]; invalid: number }`
(`src/lib/utils/ai-recipe-schema.ts`); `aiRecipesToParsed` (`src/lib/utils/ai-recipe-adapter.ts`);
`streamMessageWithToolLoop` + `AiPhase` + `StreamLoopResult` (`src/lib/api/claude-stream-loop.ts`);
`isTruncated`, `isRefusal`, `AI_REFUSAL_ERROR` (`src/lib/utils/claude-blocks.ts`);
`deliverAiRecipes`, `AI_UNREADABLE_ERROR`, `AI_TRUNCATED_EMPTY_ERROR`
(`src/lib/api/deliver-ai-recipes.ts`); `RECIPE_FIELD_RULES` (`src/lib/api/ai-recipe-prompts.ts`);
`export const maxDuration = 300` in format-recipe and extract-recipes (`src/app/api/format-recipe/route.ts`,
`src/app/api/extract-recipes/route.ts`); `openTourWindows` with its `prepareContext` option
(`scripts/collaudo-finestre.mjs`, A14); `"fluid": true` in `vercel.json` (platform setting, not
a code contract).

**Files touched:** NEW `src/lib/utils/read-ai-stream.ts`, `src/lib/api/ai-stream-response.ts`,
`src/lib/utils/chat-delivery.ts`, `src/components/ui/ai-phase-indicator.tsx`, tests
`src/lib/utils/chat-delivery.test.ts`, `src/lib/utils/read-ai-stream.test.ts`,
`src/lib/api/ai-stream-response.test.ts`, `src/app/api/chat-recipe/route.test.ts`,
`src/components/ui/ai-phase-indicator.test.tsx`, `src/components/recipe/recipe-chat-input.test.tsx`.
CHANGED `src/app/api/chat-recipe/route.ts`, `src/app/api/format-recipe/route.ts`,
`src/app/api/extract-recipes/route.ts`, `src/lib/utils/claude-blocks.ts`,
`src/lib/utils/claude-blocks.test.ts`, `src/components/recipe/recipe-chat-input.tsx`,
`src/app/(dashboard)/assistente-ai/page.tsx`, `src/components/ui/editorial-loader.tsx`,
`src/lib/utils/recipe-parser.ts` (markdown grammar removed, 4.7); 01's
`src/lib/api/claude-stream-loop.test.ts` (two cases added),
`src/app/api/format-recipe/route.test.ts` and `src/app/api/extract-recipes/route.test.ts`
(answer cases rewritten as NDJSON), `e2e/ai-assistant.spec.ts` (NDJSON fulfils, 504 toast).
DELETED `src/lib/api/claude-tool-loop.ts`, `src/lib/utils/recipe-parser.test.ts`. Docs:
`CLAUDE.md`, `AGENTS.md`, `README.md`, `Draft Release Temp.md`, `doc/guide/guided-testing.md`
(section 9). `vercel.json` is not touched (01's).

---

## 12. Size and model

**L — Opus 5.5 · medium.** Three routes, two client files, a new component, six new test
files and four of 01's test files edited (one E2E); it creates the shared NDJSON protocol and
the delivery tool that specs 03, 04 and the next planning session reuse, and it consumes eight
contracts of 01 unchanged. Medium suffices: every outcome
branch is pinned by a pure test and the live measurements already settled the two API
unknowns (strict + web search, history format). Real calls: 11 (D61).

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **L**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/02-ai-chat-delivery-phases.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/02-ai-chat-delivery-phases.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
- Il collaudo prevede 11 chiamate vere ad Anthropic, già autorizzate (D61), con richieste
  inventate: annunciale prima di lanciarle; oltre quel numero serve un mio nuovo OK
- A lavoro chiuso e collaudato, nella stessa sessione: la riga Status in testa alla spec e la
  riga della spec 02 nella tabella dell'indice passano a «implemented <data>»
```
