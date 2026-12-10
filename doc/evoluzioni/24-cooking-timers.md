# 24 — Cooking timers: audible end, survive reload and screen lock

> **Status**: live — written on 2026-12-10 against the code at commit `de6e64a`; not implemented.
> **Series**: [doc/evoluzioni/00-INDICE.md](00-INDICE.md) · **Depends on**: 05, 11, 12, 13, 21, 22 · **Size**: M · **Model**: Opus 5.5 · medium

Line numbers are «commit de6e64a, 2026-12-10». Specs 11, 12, 21, 22 and 23 run before this one and
edit the same cooking page: 11 makes the timer label `renderStepLabel(…)`, 12 changes the recipe delete call site (`ricette/[id]/page.tsx`
`handleConfirmDelete`, now `deleteRecipe(recipeId, userId, sessionIds)` resolving `'deleted' | 'already-gone'`),
21 replaces the body of `finalizeCooking` with `finalizeCookingTx`, 22 adds the «Per quale pasto?» choice
to the setup screen. Spec 05 moves the theme picker to «Impostazioni» (tour item F4). The implementer
finds the code below by name, not by line.

## 1. The problem today

| Id | Where (de6e64a) | What the code does today, with the proof | Severity |
|---|---|---|---|
| G1-cooking-stats-3 | `src/lib/hooks/useCountdownTimer.ts` · `start` · `:72-103` (decrement `:96`) | The countdown is a counter, not a clock: `:81` stores `durationSeconds`, `:83-98` runs `setInterval(…, 1000)` and each tick writes `current - 1` (`:96`). No end instant, no `Date.now()`, no `visibilitychange`. A 40-minute oven timer (`steps-list-collapsible.tsx:270` passes `step.duration! * 60`), the user switches app for 15 minutes: Chrome throttles a hidden page's chained timers to about one wake-up per minute after 5 minutes, phones freeze the page outright. Every missed tick is a second never subtracted. Back on the page the chip reads about 34:50 (5 normal minutes, then 10 ticks in 10 minutes) on Chrome desktop and still 40:00 on a frozen phone, instead of 25:00; the toast comes minutes late, at best when the user returns. | high |
| G1-cooking-stats-4 | `src/app/(dashboard)/ricette/[id]/cooking/page.tsx` · `handleStartTimer` · `:106-118`; `useCountdownTimer.ts:86-94` | The only end signal is `toast(\`Timer completato — ${stepLabel}\`, { duration: 6000 })` (`:113`). At the same tick the hook deletes the step from `secondsMap` (`:92-93`): chip (`:495-523`) and inline countdown (`steps-list-collapsible.tsx:259-264`, `:385-389`) disappear together with the toast. `grep -rn "AudioContext\|vibrate\|new Audio" src` → 0. Looking at the pan for 6 seconds is enough to miss the end entirely. `onFinish` also runs inside a state updater (`:90`): a side effect there would run twice under StrictMode. | medium |
| G1-cooking-stats-5 | `useCountdownTimer.ts` · `:45-49` (state), `:105-110` (unmount cleanup); `cooking/page.tsx:528` | Timers are `useState` + two `useRef` only. Any unmount clears them (`:106-110`): «Esci dalla modalità cottura» (`:528`, plain `router.push`), any nav link, a reload. Back in cooking, `initSession` (`:152-179`) restores checks and servings from Firestore, not timers: the step shows «Avvia timer (40 min)» again, the running oven timer is gone, without a word. | medium |
| G1-cooking-stats-6 | `cooking/page.tsx` · NoSleep effect · `:132-142`; `node_modules/nosleep.js/src/index.js` (0.12.0) `:27-33`, `:73-92`, `:109-118` | `noSleep.enable()` (`:137`) returns a promise nobody handles. On a refusal nosleep logs and rethrows (`index.js:88-91`) → unhandled rejection. `_wakeLock` is assigned only on success (`:78`), and its own `visibilitychange` retry runs only when `this._wakeLock !== null` (`:28`): after a first refusal it never asks again. A refusal is certain when the page is not visible at mount (recipe opened in a background tab, screen off while loading) and on the video fallback without a gesture (`:109-118`, `play()` of an unmuted video). Result: no wake lock for the whole cooking, the screen sleeps on messy hands. | medium |
| G1-cooking-stats-17 (timer half) | `useCountdownTimer.ts:43-128` | No test covers the timers: `git ls-files` lists 22 Jest files, none under `src/lib/hooks`; `grep -rn "Countdown\|timer" src --include=*.test.*` → only unrelated hits; `e2e/*.spec.ts` never starts a timer. `npx jest src/components/recipe/steps-list-collapsible.test.tsx` (run 2026-12-10): 2 tests, both about section order. The aggregation half (`aggregateCookingHistoryByRecipe`, `cooking-history.ts:80`, `:101`) goes to spec 25 with its bug (§ 10). | low |

---

## 2. Goal and acceptance criteria

A step timer is an end instant kept on the device. It counts right after any pause of the page,
survives a reload and leaving the cooking page, and at its end rings and vibrates until «Fatto» for
at most 10 minutes; then it goes quiet and stays «Tempo scaduto» until «Fatto». The screen stays on
while cooking and while a timer is running or ringing, not once it is quiet. No Firestore write is added.

| AC | Criterion | Proof that closes it |
|---|---|---|
| AC1 | The remaining time is `ceil((endAt − now) / 1000)`, recomputed on every 1 s tick and on `visibilitychange→visible`, `pageshow`, `focus`. After a frozen interval the chip shows the wall-clock remaining time at once. | Jest `cooking-timers-context.test.tsx` «should read the remaining time from the clock after the page was frozen»; Jest `cooking-timers.test.ts` «should compute seconds left from the end instant»; guided phase C1 (page frozen through CDP). |
| AC2 | At the end the chip and the inline step control switch to «Tempo scaduto» + «Fatto»; three beeps + vibration repeat every 2 s until «Fatto», for at most 10 minutes after the end (AC10). The timer is NOT removed at the end. | Jest context «should keep ringing until the timer is dismissed»; Jest `timer-alarm.test.ts` «should repeat the beep cycle and vibration until stopped», «should stop vibration and restore the audio session when stopped»; Jest `steps-list-collapsible.test.tsx` «should show Fatto on an ended step and dismiss it», «should dismiss an ended step from the keyboard without toggling it»; E2E «should keep a step timer through a reload, ring until Fatto and stay quiet 10 minutes after the end» (oscillator and vibration counters). |
| AC3 | Audio is unlocked synchronously inside the «Avvia timer» tap; after a reload the first gesture anywhere unlocks it — the end of a touch (`pointerup`, `touchend`) or a key press, the events that carry user activation on a phone. No permission prompt, no Notification. | Jest context «should unlock the audio inside start», «should unlock the audio on the first tap after a restore»; E2E in a touch context (0 oscillators before the tap, `page.touchscreen.tap` after the reload, then oscillator count > 0). `grep -rn "Notification\." src` → 0 stays true. |
| AC4 | Timers persist in `localStorage['cooking_timers:<uid>']` and come back after a reload with the right time; they keep counting and ringing on every dashboard page, with a link back to the recipe's cooking page. | Jest context «should restore stored timers on mount»; E2E: localStorage entry asserted after the tap, chip present after reload and on `/ricette`. |
| AC5 | Timers never write Firestore: the cooking session document is byte-identical (same `updateTime`) across start, reload and «Fatto». | E2E: `cooking_sessions/<id>` `updateTime` equal before the tap and after «Fatto». |
| AC6 | A session's timers disappear when cooking ends («Termina cottura»), when the session is abandoned from `/cotture-in-corso`, when the recipe is deleted, and on entering cooking for a recipe whose timers belong to another session. | Jest context «should drop a session's timers», «should drop the other sessions' timers of a recipe»; E2E: after «Termina cottura» the stored list is empty; guided phase C5 (both outcomes of spec 12's delete). |
| AC7 | A refused wake-lock request is caught (no unhandled rejection) and retried on `visibilitychange→visible` and on the next gesture (`pointerup`, `touchend`, `keydown`) until one succeeds; the lock is held in cooking mode and while any timer is running or ringing, released otherwise; listeners are removed on release. | Jest `useWakeLock.test.ts` (three tests, § 6); Jest context «should stop ringing and release the screen 10 minutes after the end». |
| AC8 | The stored payload is read tolerantly: missing, non-JSON, another version, malformed entries and timers ended more than 12 h ago are dropped, never thrown. | Jest `cooking-timers.test.ts` «should drop unreadable payloads and entries», «should drop timers ended more than 12 hours ago». |
| AC9 | Two tabs on one device agree: «Fatto» in one tab stops the ringing in the other (`storage` event). | Jest context «should follow a change written by another tab». |
| AC10 | D66: 10 minutes after its end (`ALARM_MAX_RING_MS`, counted from `endAt`) a timer goes quiet — no beep, last vibration `0`, the timers' wake lock released — and still shows «Tempo scaduto» + «Fatto» until tapped. A timer found more than 10 minutes past its end on load never rings. The alarm enforces the instant itself, so a throttled or frozen page plays no cycle after it. | Jest `cooking-timers.test.ts` «should ring for 10 minutes after the end, then stay ended in silence», «should silence the alarm at the latest ringing end plus 10 minutes»; Jest `timer-alarm.test.ts` «should go quiet by itself at the silence instant and move it for a later one»; Jest context «should stop ringing and release the screen 10 minutes after the end», «should restore a timer ended more than 10 minutes ago without ringing»; Jest overlay «should show a quiet ended timer with Fatto and no pulse»; E2E step 7 (§ 6.4); guided phase C7. |

---

## 3. Decisions

Owner's (apply here):
- **D18 (2026-12-10)** — fine timer: «Suono e vibrazione» — sound that repeats until «Fatto» is
  tapped, vibration where available; no permission, no system notification. D66 caps the sound.
- **D66 (2026-12-10, precisa D18)** — an ended timer rings and vibrates for 10 minutes, then goes
  quiet; on screen it stays «Tempo scaduto» until «Fatto»; once the sound stops the timer no longer
  keeps the screen on (AC10; cooking mode's own lock is a separate choice, below).
- **D19 (2026-12-10)** — timers saved «Sul dispositivo» (localStorage), not on the Firestore session.
- **D20 (2026-12-10)** — a cooking session older than 12 hours asks «Riprendi»/«Ricomincia». Used
  here only to size the stale-timer cut (12 h): spec 25 implements D20.
- **D27 (2026-12-10)** — deleting a recipe with cooking in progress «Avvisa e chiude la cottura»:
  its timers go with it (AC6), whether spec 12's delete resolves `'deleted'` or `'already-gone'`.
- **D62 (2026-12-10)** — the theme picker lives only on «Impostazioni» (spec 05): the tour's
  dark-theme item goes through it (§ 7 F4).

Adopted in this spec (reversible, with the reason):
- **Timers live in one provider in the dashboard layout**, not in the cooking page. Reason: the
  defect is that a page owns device state; a timer must ring on whatever page the user moved to
  (shopping list, recipe). The cooking page reads the same provider.
- **Storage key `cooking_timers:<uid>`**, payload `{ v: 1, timers: [...] }`, same naming family
  as `shopping_list:<uid>:<week>` (`useShoppingList.ts:28-30`) and `shopping_list_view:<uid>`
  (`lista-spesa/page.tsx:18-20`). Per uid, so a second account on the device never sees them.
  Not cleared at sign-out (same tolerance as the shopping keys); the 12 h cut bounds what stays.
  Signing out while a timer rings unmounts the provider (`ProtectedRoute` renders nothing without a
  user): the alarm is disposed and goes silent. The same user signing in again within 12 h finds the
  timer; it rings again only while its end is less than 10 minutes old (D66), otherwise it shows
  «Tempo scaduto» in silence. That is the intended behaviour.
- **D66's 10 minutes are counted from `endAt`**, not from the moment this page started ringing: a
  page reloaded 4 minutes after the end rings 6 more minutes; one reloaded or unfrozen more than 10
  minutes after the end shows «Tempo scaduto» in silence at once. Reason: the wall clock is the only
  time base that survives a reload, and § 4.1 stores no ring start. Two timers ringing together go
  quiet at the later one's instant (`alarmSilenceAt`). A quiet ended timer stays until «Fatto»; the
  12 h stale cut applies on read, so it drops the timer only at the next load after 12 h.
- **The cooking page keeps its own wake lock in cooking mode** (`useWakeLock(!isSetupMode)`, today's
  NoSleep behaviour). D66 releases the lock the timers hold (the provider's): on any other page the
  screen switches off by itself once the sound stops; on the cooking page in cooking mode it stays on
  for the cooking itself. Reason: the cooking-mode lock predates the timers and serves messy hands,
  not a timer.
- **«Fatto» or «Ferma timer» is the only exit for a timer whose session was closed on ANOTHER
  device** (finished, abandoned, or its recipe deleted there), apart from the 12 h cut: this device
  prunes a recipe's foreign timers only when it enters cooking for that recipe (4.8) or itself ends,
  abandons or deletes (4.8, 4.10, 4.11). For a deleted recipe the chip's link opens «Ricetta non
  trovata»; the chip keeps its own «Fatto»/«Ferma timer». Reason: a cross-device prune would need a
  Firestore read per tick or a listener, and D19 keeps timers off Firestore.
- **A step longer than 9999 minutes is clamped** to `MAX_TIMER_SECONDS` by `start`. Reason: only an AI
  `[DUR:N]` reaches it (`recipe-parser.ts:348` floors at 1 and has no ceiling; the form caps at
  `max={9999}`, `recipe-form.tsx:862`), and the reader drops a longer one, so without the clamp the
  timer would vanish at the first reload.
- **Sound**: three 150 ms sine beeps at 880 Hz, gain 0.3, every 2 s for at most 10 minutes (D66);
  vibration `[200,100,200,100,200]` every cycle. Reason: a kitchen-timer pattern that is distinct from a notification and short
  enough to tap «Fatto» between cycles. The owner hears it in the tour (§ 7 F).
- **No sound scheduled on the audio clock in advance.** The context stays open from the tap that
  unlocks it to the last timer (it must, or a later beep would need a new gesture); the sound is
  still not scheduled ahead because what a frozen Android page does with pre-scheduled audio cannot
  be verified with this repo's tooling, and iOS interrupts the context at lock anyway. With the
  screen locked by hand the alarm starts as soon as the page runs again (§ 5, § 8 owner steps).
- **The provider re-renders its consumers once a second while a timer is running or ringing**
  (`timers` changes on every tick); a quiet ended timer needs no tick. Accepted: the cooking page already redraws every second while a timer runs today
  (`useCountdownTimer` state), and the other consumers (`/ricette/[id]`, `/cotture-in-corso`, the
  overlay) are small trees; pages that do not call `useCookingTimers()` are passed as `children` and
  do not re-render.
- **iOS silent switch**: `navigator.audioSession.type = 'playback'` while ringing, `'auto'` after,
  feature-detected. Reason: on iOS 17+ Web Audio otherwise stays mute with the switch on.
- **The audio context is closed when no timer is running or ringing** and reopened by the next
  «Avvia timer» tap.
- **Wake lock** while in cooking mode (not on the setup screen) and while any timer is running or
  ringing, on any page; a quiet ended timer does not hold it (D66). Reason: an unattended screen that
  locks freezes the page and silences the alarm.
- **No exit confirmation** on «Esci dalla modalità cottura»: the timers survive leaving.
- **No toast at the end** any more: the chip's ringing state replaces it (a 6 s toast was the defect).
- **«Avvia timer» needs a session**: with `cookingSession === null` (create succeeded, read failed
  — `handleStartCooking` `:213-219`) the steps show the static «Tempo: N min».
- **Chip colour while ringing stays terracotta** (`bg-primary`), with a pulsing `BellRing` and a
  cream «Fatto» button. Reason: DESIGN.md § 2 keeps Alert Rust for destructive/error only.

Earlier decisions reversed: none for this area.

---

## 4. The solution

### 4.1 Data

No Firestore field, rule or index. `CookingSession` (`src/types/index.ts:317`) is unchanged.

One localStorage key per user: `cooking_timers:<uid>` →
`{"v":1,"timers":[{"sessionId","recipeId","stepId","label","durationSeconds","endAt"}]}`
(`endAt` epoch ms; `label` = step description cut to 50 characters). Nothing was ever persisted
before, so there is no old data to read: version 1 is the first. Every field is always present
(no `undefined` reaches `JSON.stringify`). No ring start is stored: D66's 10 minutes derive from `endAt`.

### 4.2 Pure module — `src/lib/utils/cooking-timers.ts` (new)

Run in the planning session of 2026-12-10 (runner not in the repo): this file and 4.3 were
transpiled with the repo's TypeScript and exercised — **24 checks passed**: 18 behaviour checks
(seconds rounding and floor, the 40-minute/15-minute frozen case reads `25:00`, phase boundary,
D66's ring window at the exact millisecond, `alarmSilenceAt` with two ringing timers plus a
silenced and a running one, `MM:SS` identical to today's two formatters, round trip byte-exact,
eight unreadable payloads, malformed entries, 12 h cut at the exact millisecond, duplicate,
upsert/remove/prune, ordering, and the 4.3 alarm checks) and 6 mutations, each loaded as a mutated
copy that turns its check red (`<` → `<=` in the ring window; the silenced phase removed;
`alarmSilenceAt` keeping the earliest instant or counting a running timer; the deadline check
removed from `playCycle`; `ringUntil` not moving the instant of a running alarm). The code of
4.2-4.6 was type-checked there in strict mode against the repo's React types: **0 errors**.

```ts
/**
 * Cooking step timers as device state: what is stored in localStorage and how a
 * stored timer is read back. Pure: no React, no storage access, `now` is a parameter.
 *
 * A timer is an absolute end instant (`endAt`, epoch ms), never a counter: the
 * remaining time is recomputed from the wall clock on every read, so a page that the
 * browser throttled or froze (hidden tab, locked phone) shows the right time as soon
 * as it runs again.
 */

/** Bump only with a migration in parseStoredTimers: older payloads are dropped otherwise. */
export const COOKING_TIMERS_STORAGE_VERSION = 1;

/** A timer that ended more than this long ago is dropped on read (same 12 h as an "old" cooking session). */
export const STALE_TIMER_MS = 12 * 60 * 60 * 1000;

/** Longest step duration the recipe form accepts (max={9999} minutes), in seconds. */
export const MAX_TIMER_SECONDS = 9999 * 60;

/** An ended timer rings this long after its end, then goes quiet and stays «Tempo scaduto» until «Fatto». */
export const ALARM_MAX_RING_MS = 10 * 60 * 1000;

export interface StoredCookingTimer {
  sessionId: string;
  recipeId: string;
  stepId: string;
  /** Step description cut to 50 characters, shown on the chip on any page */
  label: string;
  durationSeconds: number;
  /** Epoch milliseconds at which the timer ends */
  endAt: number;
}

/**
 * running = counting down; ringing = ended less than ALARM_MAX_RING_MS ago (sound and
 * vibration); silenced = ended longer ago, quiet. Both ended phases stay until «Fatto».
 */
export type CookingTimerPhase = 'running' | 'ringing' | 'silenced';

export interface CookingTimerView extends StoredCookingTimer {
  phase: CookingTimerPhase;
  secondsLeft: number;
}

export function cookingTimersStorageKey(uid: string): string {
  return `cooking_timers:${uid}`;
}

/** Whole seconds left, rounded up so a fresh 60 s timer reads 01:00, never below 0. */
export function secondsLeftAt(endAt: number, now: number): number {
  return Math.max(0, Math.ceil((endAt - now) / 1000));
}

export function timerPhaseAt(endAt: number, now: number): CookingTimerPhase {
  if (now < endAt) return 'running';
  return now - endAt < ALARM_MAX_RING_MS ? 'ringing' : 'silenced';
}

/**
 * The wall-clock instant at which the alarm must go quiet: the latest `endAt +
 * ALARM_MAX_RING_MS` among the timers ringing at `now`; null when none rings.
 */
export function alarmSilenceAt(timers: StoredCookingTimer[], now: number): number | null {
  let latest: number | null = null;
  for (const t of timers) {
    if (timerPhaseAt(t.endAt, now) !== 'ringing') continue;
    const at = t.endAt + ALARM_MAX_RING_MS;
    if (latest === null || at > latest) latest = at;
  }
  return latest;
}

/** "MM:SS"; minutes are not capped at 59 (a 150-minute step reads 150:00). */
export function formatTimerClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function toStoredTimer(value: unknown): StoredCookingTimer | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (!isNonEmptyString(v.sessionId) || !isNonEmptyString(v.recipeId) || !isNonEmptyString(v.stepId)) {
    return null;
  }
  const durationSeconds = v.durationSeconds;
  const endAt = v.endAt;
  if (typeof durationSeconds !== 'number' || !Number.isFinite(durationSeconds)) return null;
  if (durationSeconds <= 0 || durationSeconds > MAX_TIMER_SECONDS) return null;
  if (typeof endAt !== 'number' || !Number.isFinite(endAt)) return null;
  return {
    sessionId: v.sessionId,
    recipeId: v.recipeId,
    stepId: v.stepId,
    label: typeof v.label === 'string' ? v.label : '',
    durationSeconds,
    endAt,
  };
}

/**
 * Reads the stored payload back. Tolerant by design: anything unreadable (missing,
 * not JSON, another version, a malformed entry) is dropped rather than thrown, and a
 * timer that ended more than STALE_TIMER_MS ago is dropped too. A duplicate
 * (sessionId, stepId) keeps the last entry.
 */
export function parseStoredTimers(raw: string | null, now: number): StoredCookingTimer[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (typeof parsed !== 'object' || parsed === null) return [];
  const payload = parsed as { v?: unknown; timers?: unknown };
  if (payload.v !== COOKING_TIMERS_STORAGE_VERSION || !Array.isArray(payload.timers)) return [];

  let result: StoredCookingTimer[] = [];
  for (const entry of payload.timers) {
    const timer = toStoredTimer(entry);
    if (!timer || now - timer.endAt > STALE_TIMER_MS) continue;
    result = upsertTimer(result, timer);
  }
  return result;
}

export function serializeTimers(timers: StoredCookingTimer[]): string {
  return JSON.stringify({ v: COOKING_TIMERS_STORAGE_VERSION, timers });
}

/** Adds a timer, replacing the one of the same step in the same session (a restart). */
export function upsertTimer(
  timers: StoredCookingTimer[],
  timer: StoredCookingTimer
): StoredCookingTimer[] {
  return [
    ...timers.filter((t) => !(t.sessionId === timer.sessionId && t.stepId === timer.stepId)),
    timer,
  ];
}

export function removeTimer(
  timers: StoredCookingTimer[],
  sessionId: string,
  stepId: string
): StoredCookingTimer[] {
  return timers.filter((t) => !(t.sessionId === sessionId && t.stepId === stepId));
}

export function removeSessionTimers(
  timers: StoredCookingTimer[],
  sessionId: string
): StoredCookingTimer[] {
  return timers.filter((t) => t.sessionId !== sessionId);
}

/**
 * Drops the timers of a recipe that belong to any session other than `keepSessionId`
 * (all of them when it is null): a session closed elsewhere (another device, the
 * recipe deleted, a restart) must not keep ringing on this one.
 */
export function pruneRecipeTimers(
  timers: StoredCookingTimer[],
  recipeId: string,
  keepSessionId: string | null
): StoredCookingTimer[] {
  return timers.filter((t) => t.recipeId !== recipeId || t.sessionId === keepSessionId);
}

/** Timers as the UI reads them, the soonest end first. */
export function viewTimers(timers: StoredCookingTimer[], now: number): CookingTimerView[] {
  return [...timers]
    .sort((a, b) => a.endAt - b.endAt)
    .map((t) => ({ ...t, phase: timerPhaseAt(t.endAt, now), secondsLeft: secondsLeftAt(t.endAt, now) }));
}
```

### 4.3 Alarm — `src/lib/utils/timer-alarm.ts` (new; browser side, environment injected)

Checked in the same run: one context per unlock, idempotent `unlock`/`ringUntil`, 3 oscillators per
cycle on a 2000 ms interval, vibration per cycle, `vibrate(0)` and audio session `'auto'` on stop,
silent-but-vibrating before any gesture, a suspended context resumed by the cycle, quiet by itself
at the silence instant with no caller involved, a later instant moving the deadline of a running
alarm, an instant already past starting nothing.

```ts
/**
 * The audible end of a cooking timer: a beep pattern generated with Web Audio
 * (no audio file, no dependency) plus vibration where the device has it, repeated
 * until the caller turns it off or the silence instant it was given has passed. No
 * permission and no system notification.
 *
 * Autoplay: browsers start an AudioContext only from a user gesture. `unlock()` must be
 * called synchronously inside one (the tap on «Avvia timer», or the first tap after a
 * reload); until then a ringing alarm still vibrates (where allowed) but is silent.
 */

export interface TimerAlarm {
  /** Creates or resumes the audio context. Call synchronously inside a user gesture. */
  unlock: () => void;
  /**
   * Rings until the wall-clock instant `silenceAt` (epoch ms), then goes quiet by itself;
   * null stops at once. Idempotent; a later instant moves the deadline of a running alarm.
   */
  ringUntil: (silenceAt: number | null) => void;
  /** Stops ringing and closes the audio context; a later unlock() opens a new one. */
  dispose: () => void;
}

/** One cycle every 2 s: three 150 ms beeps at 880 Hz, 100 ms apart. */
export const ALARM_CYCLE_MS = 2000;
export const BEEP_FREQUENCY_HZ = 880;
export const BEEP_SECONDS = 0.15;
export const BEEP_GAP_SECONDS = 0.1;
export const BEEPS_PER_CYCLE = 3;
export const BEEP_GAIN = 0.3;
export const VIBRATION_PATTERN: number[] = [200, 100, 200, 100, 200];

/** Start/end of each beep of one cycle, in audio-clock seconds. Pure. */
export function beepCycleTimes(startAt: number): Array<{ start: number; end: number }> {
  return Array.from({ length: BEEPS_PER_CYCLE }, (_, i) => {
    const start = startAt + i * (BEEP_SECONDS + BEEP_GAP_SECONDS);
    return { start, end: start + BEEP_SECONDS };
  });
}

export interface TimerAlarmEnv {
  /** Wall clock in epoch ms (Date.now in the browser) */
  now: () => number;
  createAudioContext: () => AudioContext | null;
  vibrate: (pattern: number | number[]) => void;
  /**
   * iOS 17+ (Audio Session API): 'playback' lets Web Audio sound with the silent switch
   * on; 'auto' gives the default back. No-op where the API is missing.
   */
  setAudioSessionType: (type: 'playback' | 'auto') => void;
}

function browserEnv(): TimerAlarmEnv {
  return {
    now: () => Date.now(),
    createAudioContext: () => {
      if (typeof window === 'undefined') return null;
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      return Ctor ? new Ctor() : null;
    },
    vibrate: (pattern) => {
      // Missing on iOS Safari; Chrome ignores it before the first tap on the page.
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    },
    setAudioSessionType: (type) => {
      if (typeof navigator === 'undefined') return;
      const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
      if (!session) return;
      try {
        session.type = type;
      } catch {
        // value refused by this browser: keep its default
      }
    },
  };
}

export function createTimerAlarm(env: TimerAlarmEnv = browserEnv()): TimerAlarm {
  let ctx: AudioContext | null = null;
  let cycle: ReturnType<typeof setInterval> | null = null;
  let silenceAt: number | null = null;

  const stopCycle = () => {
    silenceAt = null;
    if (cycle === null) return;
    clearInterval(cycle);
    cycle = null;
    env.vibrate(0);
    env.setAudioSessionType('auto');
  };

  const playCycle = () => {
    // Checked on every cycle, not only by the caller: a page throttled or frozen past the
    // silence instant must not play one more cycle before the caller's next redraw.
    if (silenceAt === null || env.now() >= silenceAt) {
      stopCycle();
      return;
    }
    env.vibrate(VIBRATION_PATTERN);
    if (!ctx) return;
    // A context interrupted by the system (screen lock on iOS) is resumed here, which some
    // systems allow without a gesture; where it stays interrupted, the next tap calls unlock().
    if (ctx.state !== 'running') {
      void ctx.resume().catch(() => undefined);
      return;
    }
    for (const { start, end } of beepCycleTimes(ctx.currentTime + 0.05)) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = BEEP_FREQUENCY_HZ;
      // Short ramps: a square on/off of the gain clicks.
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(BEEP_GAIN, start + 0.01);
      gain.gain.setValueAtTime(BEEP_GAIN, end - 0.02);
      gain.gain.linearRampToValueAtTime(0, end);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(end);
    }
  };

  return {
    unlock: () => {
      if (!ctx) {
        try {
          ctx = env.createAudioContext();
        } catch {
          ctx = null;
        }
      }
      // Called on every tap while a timer runs or rings: once the context runs, nothing to do.
      if (!ctx || ctx.state === 'running') return;
      void ctx.resume().catch(() => undefined);
      // Older iOS needs a sound started inside the gesture: one silent sample.
      try {
        const buffer = ctx.createBuffer(1, 1, 22050);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.start(0);
      } catch {
        // not fatal: resume() above is what modern browsers need
      }
    },
    ringUntil: (at) => {
      if (at === null || env.now() >= at) {
        stopCycle();
        return;
      }
      silenceAt = at;
      if (cycle !== null) return;
      env.setAudioSessionType('playback');
      playCycle();
      cycle = setInterval(playCycle, ALARM_CYCLE_MS);
    },
    dispose: () => {
      stopCycle();
      if (ctx) void ctx.close().catch(() => undefined);
      ctx = null;
    },
  };
}
```

### 4.4 Hook — `src/lib/hooks/useWakeLock.ts` (new)

Final signature `useWakeLock(active: boolean): void`.

```ts
'use client';

import { useEffect } from 'react';
import NoSleep from 'nosleep.js';

/**
 * Keeps the screen on while `active` is true (cooking mode, a timer running or ringing).
 *
 * nosleep.js 0.12 rethrows a refused request and, once its first request failed, never
 * tries again by itself (its own visibilitychange retry runs only after a success). A
 * request is refused when the page is not visible (opened in a background tab, screen
 * off while loading) or, on the video fallback, without a user gesture. So: every
 * rejection is caught, and the request is retried when the page becomes visible and on
 * the next gesture, until one succeeds.
 *
 * Gesture events: the end of a touch (`pointerup`, `touchend`) and `keydown`. A touch's
 * `pointerdown` carries no user activation, so a video `play()` started there is refused.
 */
const GESTURE_EVENTS = ['pointerup', 'touchend', 'keydown'] as const;

export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const noSleep = new NoSleep();
    let disposed = false;

    const tryEnable = () => {
      if (disposed || noSleep.isEnabled) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void noSleep.enable().catch(() => undefined);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') tryEnable();
    };

    tryEnable();
    document.addEventListener('visibilitychange', onVisibility);
    for (const type of GESTURE_EVENTS) document.addEventListener(type, tryEnable, true);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      for (const type of GESTURE_EVENTS) document.removeEventListener(type, tryEnable, true);
      noSleep.disable();
    };
  }, [active]);
}
```

### 4.5 Provider — `src/lib/context/cooking-timers-context.tsx` (new)

Final signatures: `CookingTimersProvider({ children }: { children: ReactNode })`,
`useCookingTimers(): CookingTimersValue`. All side effects (alarm, storage) run outside state
updaters. The tick, the unlock listeners, the alarm and the wake lock run only while a timer is
running or ringing (`hasLiveTimers`); a silenced timer only waits for «Fatto».

```tsx
'use client';

import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/lib/hooks/useAuth';
import { useWakeLock } from '@/lib/hooks/useWakeLock';
import {
  MAX_TIMER_SECONDS,
  CookingTimerView,
  alarmSilenceAt,
  StoredCookingTimer,
  cookingTimersStorageKey,
  parseStoredTimers,
  pruneRecipeTimers,
  removeSessionTimers,
  removeTimer,
  serializeTimers,
  upsertTimer,
  viewTimers,
} from '@/lib/utils/cooking-timers';
import { TimerAlarm, createTimerAlarm } from '@/lib/utils/timer-alarm';

/** Events that carry user activation on touch and keyboard: the audio unlocks there. */
const UNLOCK_EVENTS = ['pointerup', 'touchend', 'keydown'] as const;

export interface StartCookingTimerInput {
  sessionId: string;
  recipeId: string;
  stepId: string;
  label: string;
  durationSeconds: number;
}

export interface CookingTimersValue {
  /** Every timer of the signed-in user on this device, soonest end first */
  timers: CookingTimerView[];
  /** Starts (or restarts) a step timer. Call it synchronously from the tap: it unlocks the audio. */
  start: (input: StartCookingTimerInput) => void;
  /** Stops a running timer, or dismisses a ringing one («Fatto») */
  stop: (sessionId: string, stepId: string) => void;
  /** Drops every timer of a session (cooking ended or abandoned) */
  clearSession: (sessionId: string) => void;
  /** Drops the timers of a recipe that belong to any session other than keepSessionId */
  pruneRecipe: (recipeId: string, keepSessionId: string | null) => void;
}

const CookingTimersContext = createContext<CookingTimersValue | undefined>(undefined);

/**
 * Cooking step timers as DEVICE state (localStorage, one key per user), mounted once
 * in the dashboard layout so a timer keeps counting and rings on any page of the app.
 *
 * - Time is read from the wall clock (endAt) on every tick and whenever the page
 *   becomes visible again: a throttled or frozen page never runs late.
 * - The 1 s tick only redraws (every consumer of this context, once a second); it runs
 *   only while a timer is running or ringing.
 * - An ended timer rings (sound + vibration) for ALARM_MAX_RING_MS after its end, then
 *   goes quiet; it stays on screen as ended until stop() («Fatto»).
 * - The screen is kept on only while a timer is running or ringing.
 * - No Firestore write: timers never touch cooking_sessions.
 */
export function CookingTimersProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [stored, setStored] = useState<StoredCookingTimer[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const storedRef = useRef<StoredCookingTimer[]>([]);
  const alarmRef = useRef<TimerAlarm | null>(null);

  const getAlarm = useCallback((): TimerAlarm => {
    if (!alarmRef.current) alarmRef.current = createTimerAlarm();
    return alarmRef.current;
  }, []);

  const load = useCallback(() => {
    if (!uid) {
      storedRef.current = [];
      setStored([]);
      return;
    }
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(cookingTimersStorageKey(uid));
    } catch {
      raw = null;
    }
    const next = parseStoredTimers(raw, Date.now());
    storedRef.current = next;
    setStored(next);
    setNow(Date.now());
  }, [uid]);

  useEffect(() => {
    load();
  }, [load]);

  const commit = useCallback(
    (next: StoredCookingTimer[]) => {
      storedRef.current = next;
      setStored(next);
      setNow(Date.now());
      if (!uid) return;
      try {
        localStorage.setItem(cookingTimersStorageKey(uid), serializeTimers(next));
      } catch {
        // Storage full or unavailable: the timer still runs for this page's lifetime.
      }
    },
    [uid]
  );

  const timers = useMemo(() => viewTimers(stored, now), [stored, now]);
  // A silenced timer only waits for «Fatto»: no tick, no unlock, no sound, no wake lock.
  const hasLiveTimers = timers.some((t) => t.phase !== 'silenced');
  const silenceAt = useMemo(() => alarmSilenceAt(stored, now), [stored, now]);

  // Redraw tick + catch-up on return; only while a timer is running or ringing.
  useEffect(() => {
    if (!hasLiveTimers) return;
    const refresh = () => setNow(Date.now());
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    const tick = setInterval(refresh, 1000);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(tick);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [hasLiveTimers]);

  // Another tab of the same app changed the timers (started, dismissed).
  useEffect(() => {
    if (!uid) return;
    const key = cookingTimersStorageKey(uid);
    const onStorage = (event: StorageEvent) => {
      if (event.key === key) load();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [uid, load]);

  // After a reload the audio is locked until a gesture: the first one anywhere unlocks it.
  // Only events that carry user activation on a phone: the END of a touch (pointerup,
  // touchend) and keydown; a touch's pointerdown has none, so resume() there is refused.
  useEffect(() => {
    if (!hasLiveTimers) return;
    const unlock = () => getAlarm().unlock();
    for (const type of UNLOCK_EVENTS) document.addEventListener(type, unlock, true);
    return () => {
      for (const type of UNLOCK_EVENTS) document.removeEventListener(type, unlock, true);
    };
  }, [hasLiveTimers, getAlarm]);

  // Side effects live here, never inside a state updater (StrictMode runs updaters twice).
  // silenceAt is a number that changes only when a timer starts or stops ringing, not per tick.
  useEffect(() => {
    if (silenceAt !== null) getAlarm().ringUntil(silenceAt);
    else alarmRef.current?.ringUntil(null);
  }, [silenceAt, getAlarm]);

  // Nothing running or ringing: close the audio context (the next «Avvia timer» tap opens a new one).
  useEffect(() => {
    if (!hasLiveTimers) {
      alarmRef.current?.dispose();
      alarmRef.current = null;
    }
  }, [hasLiveTimers]);

  useEffect(
    () => () => {
      alarmRef.current?.dispose();
      alarmRef.current = null;
    },
    []
  );

  // The screen stays on while a timer runs or rings, on whatever page the user is; not once it is quiet.
  useWakeLock(hasLiveTimers);

  const start = useCallback(
    (input: StartCookingTimerInput) => {
      getAlarm().unlock(); // synchronous, inside the tap
      // The reader drops a longer timer: clamp so it survives a reload (an AI step can exceed the form's 9999 min).
      const durationSeconds = Math.min(input.durationSeconds, MAX_TIMER_SECONDS);
      const timer: StoredCookingTimer = { ...input, durationSeconds, endAt: Date.now() + durationSeconds * 1000 };
      commit(upsertTimer(storedRef.current, timer));
    },
    [commit, getAlarm]
  );

  const stop = useCallback(
    (sessionId: string, stepId: string) => commit(removeTimer(storedRef.current, sessionId, stepId)),
    [commit]
  );

  const clearSession = useCallback(
    (sessionId: string) => commit(removeSessionTimers(storedRef.current, sessionId)),
    [commit]
  );

  const pruneRecipe = useCallback(
    (recipeId: string, keepSessionId: string | null) => {
      const next = pruneRecipeTimers(storedRef.current, recipeId, keepSessionId);
      if (next.length !== storedRef.current.length) commit(next);
    },
    [commit]
  );

  const value = useMemo(
    () => ({ timers, start, stop, clearSession, pruneRecipe }),
    [timers, start, stop, clearSession, pruneRecipe]
  );

  return <CookingTimersContext.Provider value={value}>{children}</CookingTimersContext.Provider>;
}

export function useCookingTimers(): CookingTimersValue {
  const context = useContext(CookingTimersContext);
  if (context === undefined) {
    throw new Error('useCookingTimers must be used within a CookingTimersProvider');
  }
  return context;
}
```

### 4.6 Overlay — `src/components/recipe/cooking-timers-overlay.tsx` (new)

`CookingTimersOverlay(): JSX.Element | null` — reads `useCookingTimers()` and `usePathname()`;
renders nothing without timers. Replaces the page-local overlay (`cooking/page.tsx:493-523`) with
the same container (`fixed top-16 right-4 z-50 flex flex-col gap-2`, `max-w-[240px]`) and the
same chip (`rounded-xl bg-primary text-primary-foreground px-4 py-3 shadow-lg
animate-slide-in-right motion-reduce:animate-none`), one per timer, key `sessionId:stepId`:
- running: label (`timer.label.slice(0, 35) || 'Timer'`, `text-xs opacity-75 truncate`), `MM:SS`
  via `formatTimerClock` (`font-mono text-2xl font-bold`), an icon button `aria-label="Ferma timer"`
  enlarged to `h-11 w-11` that calls `stop(sessionId, stepId)`;
- ended (`phase !== 'running'`, ringing or silenced): `role="alert"`, `BellRing` (lucide,
  `aria-hidden`, `motion-safe:animate-pulse` only while `phase === 'ringing'`), the text «Tempo
  scaduto» (`text-lg font-bold`), a «Fatto» button `h-11 min-w-[44px] rounded-lg bg-background
  text-foreground font-semibold` that calls `stop(sessionId, stepId)`. A silenced chip differs from a
  ringing one only by the still bell;
- when `pathname !== /ricette/<recipeId>/cooking` the label block is a `next/link` to that path.

The whole file (type-checked in the planning session, 0 errors):

```tsx
'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BellRing, X } from 'lucide-react';
import { useCookingTimers } from '@/lib/context/cooking-timers-context';
import { formatTimerClock } from '@/lib/utils/cooking-timers';
import { cn } from '@/lib/utils/cn';

/**
 * Floating chips, one per timer, on every dashboard page (fixed top-right).
 * Running: label + MM:SS + «Ferma timer». Ended: «Tempo scaduto» + «Fatto», which
 * removes the timer; the bell pulses only while it rings (the first 10 minutes).
 * Away from that recipe's cooking page the label links back to it.
 */
export function CookingTimersOverlay() {
  const { timers, stop } = useCookingTimers();
  const pathname = usePathname();
  if (timers.length === 0) return null;

  return (
    <div className="fixed top-16 right-4 z-50 flex max-w-[240px] flex-col gap-2">
      {timers.map((timer) => {
        const cookingPath = `/ricette/${timer.recipeId}/cooking`;
        const label = timer.label.slice(0, 35) || 'Timer';
        const isEnded = timer.phase !== 'running';
        const isRinging = timer.phase === 'ringing';
        const text = (
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-xs opacity-75">{label}</span>
            <span className={cn('mt-0.5 font-bold leading-none', isEnded ? 'text-lg' : 'font-mono text-2xl')}>
              {isEnded ? 'Tempo scaduto' : formatTimerClock(timer.secondsLeft)}
            </span>
          </div>
        );
        return (
          <div
            key={`${timer.sessionId}:${timer.stepId}`}
            role={isEnded ? 'alert' : undefined}
            className={cn(
              'flex items-center gap-3 rounded-xl px-4 py-3 shadow-lg animate-slide-in-right motion-reduce:animate-none',
              'bg-primary text-primary-foreground'
            )}
          >
            {isEnded && (
              <BellRing
                className={cn('h-5 w-5 flex-shrink-0', isRinging && 'motion-safe:animate-pulse')}
                aria-hidden
              />
            )}
            {pathname === cookingPath ? text : <Link href={cookingPath} className="min-w-0">{text}</Link>}
            {isEnded ? (
              <button
                type="button"
                onClick={() => stop(timer.sessionId, timer.stepId)}
                className="ml-auto h-11 min-w-[44px] flex-shrink-0 rounded-lg bg-background px-3 text-base font-semibold text-foreground"
              >
                Fatto
              </button>
            ) : (
              <button
                type="button"
                aria-label="Ferma timer"
                onClick={() => stop(timer.sessionId, timer.stepId)}
                className="ml-auto flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full transition-colors hover:bg-primary-foreground/20"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
```

### 4.7 Layout — `src/app/(dashboard)/layout.tsx`

`DashboardLayout` (`:28-146`): inside `<ProtectedRoute>` (`:99`) wrap everything in
`<CookingTimersProvider>` and render `<CookingTimersOverlay />` as its first child, OUTSIDE the
`shellRef` div (`:100-143`), so the chips are not inside `.shell-stage`'s `isolation: isolate`
stacking context (`globals.css:219`) and stay above the shell independently of later shell changes
(spec 32). Signature
unchanged. `ProtectedRoute` guarantees `user` is set before the provider reads `user.uid`.

### 4.8 Cooking page — `src/app/(dashboard)/ricette/[id]/cooking/page.tsx`

Signature unchanged (`export default function CookingModePage()`).
- Imports: remove `NoSleep` (`:24`) and `useCountdownTimer` (`:34`); add `useCookingTimers` and
  `useWakeLock` (`renderStepLabel` is already imported by spec 11).
- `:93` `const timer = useCountdownTimer();` → `const cookingTimers = useCookingTimers();`
  and, after `cookingSession` is known,
  `const sessionTimers = cookingSession ? cookingTimers.timers.filter((t) => t.sessionId === cookingSession.id) : [];`
- `:95-100` `formatTimerSeconds` removed (the overlay and the steps list use `formatTimerClock`).
- `handleStartTimer` (`:106-118`) becomes:
  ```ts
  const handleStartTimer = useCallback(
    (stepId: string, durationSeconds: number) => {
      if (!cookingSession) return;
      const step = recipe?.steps.find((s) => s.id === stepId);
      cookingTimers.start({
        sessionId: cookingSession.id,
        recipeId,
        stepId,
        label: step && recipe
          ? renderStepLabel(step, recipe.ingredients, recipe.servings || 4, servings, 50) || 'Passo'
          : 'Passo',
        durationSeconds,
      });
    },
    [cookingSession, recipe, recipeId, servings, cookingTimers]
  );
  ```
  The label is plain text: `renderStepLabel` (spec 11, `src/lib/utils/step-description.ts`)
  resolves `{{qty:<ingredientId>}}` tokens and strips legacy `[QTY:n]`, exactly the line spec 11
  already wrote into this handler. The raw `step.description` must never be stored: the label is
  persisted and shown on every page and as the chip's link name.
  `start` is reached synchronously from the button's `onClick` (`steps-list-collapsible.tsx:270`,
  `:394`): no `await` may be added on that path, or the audio unlock leaves the gesture.
- `:132-142` NoSleep effect → `useWakeLock(!isSetupMode);` — cooking mode's own lock, independent of
  the provider's timer lock (§ 3).
- `initSession` (`:156-176`): after `getCookingSession` resolves, both branches call
  `cookingTimers.pruneRecipe(recipeId, session ? session.id : null)`; the `catch` (`:173-175`)
  prunes nothing (state unknown). Add `cookingTimers.pruneRecipe` to the effect's deps (stable
  `useCallback`; the `sessionInitialized` ref still guards the single run).
  A resolved `null` is trusted as «no session» here. Until spec 27, `getCookingSession` is a plain
  `getDocs` (`cooking-sessions.ts:65`) that can resolve empty from the cache offline; in that case
  the recipe's running timer is pruned together with the setup screen that the same fake empty
  already shows today. Accepted for the specs in between: from spec 27 the read goes through
  `readQuery`, rejects without a server answer, lands in the `catch` and prunes nothing.
- `handleStartCooking` (`:205-231`): after spec 22 it only passes the targets to
  `createCookingSession`; `cookingTimers.pruneRecipe(recipeId, session.id)` goes inside
  `if (session)` after the read at `:213-219`.
- **Invariant (stated in a comment next to the calls):** every path that settles the cooking
  page's session — a session resumed, the setup screen with no session, a newly created session —
  calls `cookingTimers.pruneRecipe(recipeId, <that session's id, or null>)` right after the id is
  known. Spec 25 rewrites `initSession` and `handleStartCooking` into `resumeSession(session)` and
  `enterSetupMode()`: the calls move to those two functions (`pruneRecipe(recipeId, session.id)` in
  `resumeSession`, `pruneRecipe(recipeId, null)` in `enterSetupMode`), so every later path keeps them.
- `finalizeCooking` (`:339-391`): right after the session is gone — today after
  `await deleteCookingSession(cookingSession.id)` (`:377`), after spec 21 after `finalizeCookingTx`
  resolves with `'done'` OR `'already-finished'` — call `cookingTimers.clearSession(cookingSession.id)`.
  It is local, synchronous and cannot fail the retry-safe write order.
- `:493-523` overlay removed (global, 4.6).
- `<StepsListCollapsible>` (`:577-589`):
  ```tsx
  onStartTimer={cookingSession ? handleStartTimer : undefined}
  isTimerActive={(stepId) => sessionTimers.some((t) => t.stepId === stepId)}
  getTimerSecondsLeft={(stepId) => sessionTimers.find((t) => t.stepId === stepId)?.secondsLeft ?? 0}
  isTimerEnded={(stepId) => sessionTimers.some((t) => t.stepId === stepId && t.phase !== 'running')}
  onDismissTimer={(stepId) => cookingSession && cookingTimers.stop(cookingSession.id, stepId)}
  ```
- Header comment `:49-53`: «NoSleep integration» → «Wake lock (useWakeLock) in cooking mode; step
  timers are device state (CookingTimersProvider)».

### 4.9 Steps list — `src/components/recipe/steps-list-collapsible.tsx`

`StepsListCollapsibleProps` (`:27-43`) gains two optional props:
```ts
/** True when this step's timer has ended (ringing, or quiet after 10 minutes) and waits for «Fatto» */
isTimerEnded?: (stepId: string) => boolean;
/** «Fatto» on an ended step: removes the timer, which stops the alarm if it rings */
onDismissTimer?: (stepId: string) => void;
```
The two identical timer blocks (`:256-282` and `:382-405`) become one file-local component
`StepTimerControl({ step, isChecked, interactive, onStartTimer, isTimerActive, getTimerSecondsLeft,
isTimerEnded, onDismissTimer })` with three states: idle button «Avvia timer (N min)» (unchanged
text), running `MM:SS` via `formatTimerClock` (unchanged look), ended «Tempo scaduto» + a «Fatto»
button `h-11` that calls `onDismissTimer(step.id)` (the same while ringing and once quiet). The wrapper (today `:257`, `:383`) stops
`click` only, while the cooking-mode row is `role="button"` with an `onKeyDown` that on Enter/Space
calls `preventDefault()` and toggles the step (`:221`, `:347`): Enter on a nested button toggles the
step and cancels the button's click. The wrapper therefore stops both:
`onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}`. This also fixes
«Avvia timer» from the keyboard, which has the same defect today.
The local `formatTimerSeconds` (`:50-55`) is removed. `recipe-detail.tsx:250` passes none of the
timer props and keeps the static «Tempo: N min».

### 4.10 Abandon — `src/app/(dashboard)/cotture-in-corso/page.tsx`

`handleConfirmDeleteSession` (`:72-86`): after `await deleteCookingSession(pendingDeleteId)` (`:78`)
call `clearSession(pendingDeleteId)` from `useCookingTimers()`.

### 4.11 Recipe delete — `src/app/(dashboard)/ricette/[id]/page.tsx`

`handleConfirmDelete` (`:39-50` today), starting from the body spec 12 leaves (spec 12 § 4: the
re-read of the session ids inlined as the third argument of `deleteRecipe`, the `'already-gone'`
toast, the invalidations, `router.push`, `setQueryData(…, null)`). With
`const cookingTimers = useCookingTimers();` at the top of the component, the `try` opens with:
```ts
// Re-read now: a session closed meanwhile would fail the batch, one opened meanwhile must close too.
const sessionIds = await getCookingSessionIdsForRecipe(recipeId, user.uid);
const outcome = await deleteRecipe(recipeId, user.uid, sessionIds);
// 'deleted' or 'already-gone': either way the recipe and its sessions are gone, and so are its timers.
cookingTimers.pruneRecipe(recipeId, null);
if (outcome === 'already-gone') toast('La ricetta era già stata eliminata.', { icon: 'ℹ️' });
```
and the rest of spec 12's body follows unchanged. A rejection lands in spec 12's `catch`: nothing is
pruned, because the recipe is still there. Mutation it catches: `pruneRecipe` only on `'deleted'` →
C5's second half red (§ 7).

### 4.12 Removed — `src/lib/hooks/useCountdownTimer.ts`

Deleted in this spec: its only consumer is `cooking/page.tsx:34`, `:93`
(`grep -rn useCountdownTimer src` → those two lines and the file itself). Its exported types
(`ActiveTimer`, `StartTimerOptions`, `CountdownTimerControls`, `CountdownTimerState`) have no other reader.

### 4.13 Indirect readers (who else reads the same data)

| Reader | Reads | Action |
|---|---|---|
| `steps-list-collapsible.tsx:259-264`, `:385-389` | `isTimerActive`, `getTimerSecondsLeft` | rewired (4.9) |
| `cooking/page.tsx:495-523` overlay | `timer.timers` | removed, replaced by 4.6 |
| `recipe-detail.tsx:250` | no timer prop | unchanged, re-measured by the existing steps-list test |
| `/cotture-in-corso`, `ricette/[id]/page.tsx`, `finalizeCooking` | delete a session | each clears its timers (4.8, 4.10, 4.11) |
| `useShoppingList.ts:469-488` | its own `visibilitychange`/`pagehide` flush | untouched; the provider adds independent listeners, no shared handler |
| `e2e/pantry-cooking.spec.ts:68-94` | cooking flow without timers | must stay green unchanged (phase A) |
| Any Jest test that renders the cooking page, `/ricette/[id]` or `/cotture-in-corso` (none today; spec 27 plans `cooking/page.test.tsx` mocking `useCountdownTimer`, and `ricette/[id]/page.test.tsx`) | `useCookingTimers()` throws outside a provider; `useCountdownTimer` no longer exists | such a test mocks `@/lib/context/cooking-timers-context` (or wraps the page in `CookingTimersProvider`) and `@/lib/hooks/useWakeLock`; a `jest.mock` of the deleted hook fails. Reported to spec 27 |

### 4.14 Test support — `e2e/support/backend.ts`

`seedRecipe` (`:108-137`) gains an optional field, nothing else changes:
`recipe: { title; servings; ingredients; steps?: string[]; stepDurations?: Array<number | null> }`;
each step gets `duration: recipe.stepDurations?.[index] ?? null` (minutes).

### 4.15 Tour helper — `scripts/collaudo-finestre.mjs`

Timers live in the window's localStorage, which a Node/Admin seed cannot reach, and
`openTourWindows` returns no page handle. Starting from the helper as specs 01 and 13 leave it
(01 adds `prepareContext`, awaited right after `browser.newContext`; 13 adds `afterSignIn`, the
wait that replaces the default `waitForURL(/\/ricette$/)` inside `signIn`, and skips the first
window's `goto` when `window.url` equals the page's current pathname), `openTourWindows(options)`
gains one optional field, programmatic only (no CLI flag):
`options.localStorage?: Record<string, string>`. For the first window, right after `signIn`
returns — that is, after 13's `afterSignIn` wait or the default wait has resolved, with the page
on the app's origin — the helper writes each entry with
`await page.evaluate((entries) => { for (const [k, v] of Object.entries(entries))
localStorage.setItem(k, v); }, options.localStorage)` and only then runs the first window's
`goto`. When `options.localStorage` is given, 13's skip of that `goto` does not apply: the
`goto` always runs (on the same path it is a reload), so the page loads with the entries present —
the provider reads the key at mount only. The other windows share the context and its storage.
The JSDoc of `openTourWindows` and the import example in the header comment name the field.
Signature unchanged: `openTourWindows(options): Promise<string>`.

---

## 5. Constraints and traps

- **CLAUDE.md, Cooking data: `cooking_sessions` is active ephemeral state.** Here this means timers
  stay off it (D19): no field on `CookingSession`, AC5 asserts `updateTime`.
- **CLAUDE.md, Firebase: never persist `undefined`.** Here this means nothing: no Firestore write.
  The localStorage entry is built with every field set, so `JSON.stringify` drops nothing.
- **CLAUDE.md, Confirmations and touch: no `group-hover`-only controls; `ConfirmDialog` for
  destructive confirmations.** Here this means «Ferma timer» and «Fatto» are always visible, 44 px;
  stopping a timer stays a one-tap action without a dialog, as today.
- **CLAUDE.md, Theming: semantic tokens only.** Here this means `bg-primary`,
  `text-primary-foreground`, `bg-background`, `text-foreground`; no new colour, no Alert Rust.
- **CLAUDE.md, Theming and desktop scroll: `position: sticky` breaks in `.shell-stage`.** Here this
  means the overlay is `fixed` and mounted OUTSIDE the shell div (4.7).
- **CLAUDE.md, Pantry matching: keep the `finalizeCooking` write order.** Here this means
  `clearSession` comes after the session delete (or `finalizeCookingTx`), is not awaited and is not
  part of the retry logic.
- **AGENTS.md:60 «Multiple timers» and § 4 `:242-248`.** Both describe the removed
  `Map<stepId, setInterval>` + `Record<stepId, secondsLeft>` pattern; rewritten (§ 9).
- **AGENTS.md:47 «Shopping list debounce non-flushed».** Here this means the provider's
  `visibilitychange` listener is its own; never merge it into `useShoppingList`'s `flushAll()`.
- **AGENTS.md, Delight state drift: toasts are styled globally.** Here this means the end-of-timer
  toast is removed, not restyled.
- **Autoplay.** `AudioContext` starts only inside a user gesture. Here this means `start()` calls
  `unlock()` before any `await`; after a reload the provider's capture listeners on `pointerup`,
  `touchend` and `keydown` unlock on the first gesture. Not `pointerdown`: in the HTML activation
  rules a `pointerdown` grants user activation only when `pointerType` is `'mouse'`; a touch grants
  it at its end (`pointerup`, `touchend`), so a `resume()` in a touch's `pointerdown` is refused and
  only the second tap would unlock. The same holds for `useWakeLock`'s retry (video fallback).
  Before the first gesture a ringing timer is visible and silent; Chrome also ignores
  `navigator.vibrate` until the page has had one.
- **D66, the 10 minutes.** Counted from `endAt` and enforced twice: by the provider (phase
  `'silenced'` → `ringUntil(null)`, timers' wake lock off) and by the alarm itself (`playCycle`
  compares `env.now()` with the silence instant), because on a throttled or just-unfrozen page the
  provider's tick and the alarm's interval wake up in no guaranteed order. On a visible page the
  sound stops within one 2 s cycle of the instant; on a hidden throttled page no cycle plays after it.
  Never derive the ring window from a stored «ring start»: nothing such is persisted.
- **Hidden but not frozen** (Android app switch, desktop background tab). After 5 minutes hidden,
  Chrome's intensive throttling runs chained timers about once a minute: both the 1 s tick and the
  2 s alarm interval. The end can start ringing up to about a minute late and the cycle thins out
  until the page is visible again; the count itself is never wrong (read from `endAt`). The alarm
  is on time only on a visible page, which the wake lock keeps visible while cooking.
- **Screen locked by hand.** Phones freeze the page: nothing in it runs, so nothing can ring until
  the page is visible again; then the alarm starts at once (after a tap if the system suspended the
  audio context), or, more than 10 minutes after the end, the chip shows «Tempo scaduto» in silence
  (D66). Only a system notification could ring earlier, and D18 excludes it. The wake lock
  prevents the automatic lock while cooking, which is the case that matters.
- **iOS.** No `navigator.vibrate`; the silent switch mutes Web Audio unless `audioSession.type` is
  `'playback'` (iOS 17+); a locked screen puts the context in `'interrupted'`, and `playCycle`
  retries `resume()` every cycle.
- **nosleep.js 0.12.** The constructor adds `visibilitychange`/`fullscreenchange` listeners it never
  removes (`index.js:32-33`): `useWakeLock` creates ONE instance per activation, never per render.
  nosleep's own re-enable on `visible` (`:27-30`) calls `enable()` without a `catch`; a refusal there
  is a library-internal unhandled rejection we cannot reach, rare (page visible). Wake Lock needs a
  secure context: on a phone reaching the dev server over plain HTTP it never succeeds.
- **StrictMode (dev).** Effects run twice: the provider disposes and recreates the alarm, the wake
  lock creates two instances in sequence. Harmless; no side effect sits in a state updater.
- **jsdom.** `jest-environment-jsdom` runs with `pretendToBeVisual: true`
  (`node_modules/@jest/environment-jsdom-abstract/build/index.js:90`): `document.visibilityState`
  is `'visible'`; a test that needs `'hidden'` redefines it with `Object.defineProperty`. jsdom has
  no `AudioContext`: the provider test mocks `@/lib/utils/timer-alarm` (keeping the real
  `@/lib/utils/cooking-timers`, so `ALARM_MAX_RING_MS` is the one under test).
- **Series labels never enter code, comments or test names.**

---

## 6. Tests

Each test names the mutation that turns it red. Fake timers: `jest.useFakeTimers({ now: <fixed> })`
(modern timers also drive `Date.now()`).

### 6.1 Jest, pure — `src/lib/utils/cooking-timers.test.ts` (new)

| Test | Mutation that turns it red |
|---|---|
| should compute seconds left from the end instant (60000 ms → 60, 59001 → 60, 59000 → 59, 0 and negative → 0) | `Math.ceil` → `Math.floor`, or the `Math.max(0, …)` removed |
| should read 25:00 left of a 40-minute timer after 15 minutes, whatever ran in between | `secondsLeftAt` returning `durationSeconds` minus a counter |
| should switch from running to ringing exactly at endAt | `<` → `<=` in `timerPhaseAt` |
| should ring for 10 minutes after the end, then stay ended in silence (`ALARM_MAX_RING_MS` 600 000; `endAt + 599 999` → ringing, `endAt + 600 000` → silenced, 1 h later → silenced) | `<` → `<=` in the ring window, or the silenced phase removed (rings forever) |
| should silence the alarm at the latest ringing end plus 10 minutes (two ringing → the later `endAt` + 600 000; only a silenced and a running one → null; `[]` → null) | the earliest instant kept instead of the latest, or a running timer counted |
| should format MM:SS without capping minutes (0 → 00:00, 65 → 01:05, 9000 → 150:00) | hours split in, or `padStart` dropped |
| should round-trip the stored payload byte for byte | a field renamed in `toStoredTimer`, or the version omitted |
| should drop unreadable payloads and entries (null, '', not JSON, 42, null, v 2, no timers, timers not an array; empty stepId, duration 0, duration over 9999 minutes, endAt not a number) | a `JSON.parse` without `try`, or a missing guard in `toStoredTimer` |
| should drop timers ended more than 12 hours ago and keep one ended exactly 12 hours ago | `>` → `>=`, or the stale check removed |
| should keep the last entry of a duplicated step | `upsertTimer` replaced by a push |
| should replace a restarted step and keep the same step of another session | filter on `stepId` only |
| should drop a session's timers / the other sessions' timers of a recipe (keep null drops all) | `pruneRecipeTimers` ignoring `keepSessionId` |
| should list the soonest end first with phase and seconds (a silenced, a ringing and two running timers) | sort removed |

### 6.2 Jest — `src/lib/utils/timer-alarm.test.ts` (new; fake `AudioContext` and env injected, its `now` a test clock)

| Test | Mutation |
|---|---|
| should create one context on the first unlock and do nothing once it runs | the `state === 'running'` early return removed (second silent buffer) |
| should repeat the beep cycle and vibration until stopped (`ringUntil(now + 600 000)`: 3 oscillators now, 3 more at +2000 ms, vibration pattern each cycle, a second `ringUntil` adds no interval) | the `cycle !== null` guard removed (6 oscillators per cycle) |
| should stop vibration and restore the audio session when stopped (`ringUntil(null)`: `vibrate(0)`, session `['playback','auto']`, no interval left) | `env.vibrate(0)` or `setAudioSessionType('auto')` removed |
| should go quiet by itself at the silence instant and move it for a later one (injected `now`: `ringUntil(now + 3000)`; the cycle at +2000 beeps; `ringUntil(now + 5000)` adds no interval; the cycle at +4000 beeps; the cycle at +6000 plays nothing, no interval left, last vibration 0; `ringUntil` with an instant already past starts nothing) | the deadline check removed from `playCycle` (the +6000 cycle beeps), or `ringUntil` not moving the instant of a running alarm (the +4000 cycle is silent), or `ringUntil` without its past-instant check (an interval is left after the past instant) |
| should vibrate and stay silent when no context could be created | `playCycle` throwing on `ctx === null` |
| should resume a suspended context and beep on the next cycle | `resume()` call removed from `playCycle` |
| should close the context on dispose and open a new one on the next unlock | `ctx = null` removed from `dispose` |

### 6.3 Jest, hooks and provider (renderHook, `@testing-library/react` 16)

`src/lib/hooks/useWakeLock.test.ts` (new; `jest.mock('nosleep.js')` with a class whose `enable`
is a `jest.fn` with `mockRejectedValueOnce` twice, then `mockImplementation` resolving and setting the
flag that `isEnabled` reads):

| Test | Mutation |
|---|---|
| should catch a refused request and retry when the page becomes visible and on the next gesture (`process.on('unhandledRejection')` spy sees 0 calls after flushing; `enable` called 1 at mount (rejected) → 2 after `visibilitychange` (rejected) → 3 after a `pointerup` on `document` (resolved) → still 3 after a second `pointerup`) | the `.catch` removed (spy sees 1); the `visibilitychange` listener removed (count stays 1 after `visibilitychange`); the gesture listener removed or registered on `pointerdown` (count stays 2); the `isEnabled` check removed (4 after the second gesture) |
| should not ask while the page is hidden | the `visibilityState` check removed |
| should release the lock and stop listening when inactive (rerender `false` → `disable` called; a later `pointerup` or `keydown` does not call `enable`) | `removeEventListener` calls removed |

`src/lib/context/cooking-timers-context.test.tsx` (new; `jest.mock('@/lib/hooks/useAuth')` with
`{ user: { uid: 'u-fenicottero' } }`, `jest.mock('@/lib/utils/timer-alarm')` returning
`{ unlock, ringUntil, dispose }` spies, `jest.mock('@/lib/hooks/useWakeLock')` recording its argument):

| Test | Mutation |
|---|---|
| should read the remaining time from the clock after the page was frozen (start 40 min; `jest.setSystemTime(+15 min)` WITHOUT advancing timers; dispatch `visibilitychange` → `secondsLeft` 1500) | `now` updated only by the tick, or `secondsLeft` decremented |
| should restore stored timers on mount (unmount, mount a new provider → same timer, right seconds; localStorage holds the payload) | `localStorage.setItem` removed from `commit`, or `load` not run on mount |
| should keep ringing until the timer is dismissed (advance past end → phase `ringing`, `ringUntil(endAt + 600 000)`; +10 s still present, `ringUntil` not called again; `stop` → removed, `ringUntil(null)`) | the timer removed at its end, or the `ringUntil` effect removed |
| should stop ringing and release the screen 10 minutes after the end (last `useWakeLock` argument `true` while ringing; advance to `endAt + 600 000` → phase `silenced`, `ringUntil(null)`, last `useWakeLock` argument `false`, the timer still listed; `stop` → removed) | `useWakeLock(stored.length > 0)` instead of the live timers (the argument stays `true`), or `silenced` counted as live |
| should restore a timer ended more than 10 minutes ago without ringing (stored `endAt` = now − 11 min; mount → phase `silenced`, `ringUntil` never called with a number, a `pointerup` does not call `unlock`) | every ended timer treated as ringing (`phase !== 'running'` as the ring test) |
| should unlock the audio inside start (`unlock` called before `start` returns) | `getAlarm().unlock()` removed from `start` |
| should unlock the audio on the first tap after a restore (stored timer, mount; a `pointerdown` alone → `unlock` not called; `pointerup` on `document` → `unlock` called; a `keydown` → called again) | the capture listeners removed, or registered on `pointerdown` |
| should clamp a step longer than 9999 minutes (`start` with `durationSeconds` 700 000 → stored `durationSeconds` 599 940, `endAt` = now + 599 940 000; the timer is still there after a new provider mounts) | the `Math.min` clamp removed (the reader drops it on remount) |
| should drop a session's timers / the other sessions' timers of a recipe (storage updated) | `commit` skipped in `clearSession` / `pruneRecipe` |
| should follow a change written by another tab (write the key, dispatch `StorageEvent` → timers updated) | the `storage` listener removed |
| should keep timers per user (a provider for `u-ornitorinco` sees none) | storage key without uid |

`src/components/recipe/steps-list-collapsible.test.tsx` (existing, +2 tests):

| Test | Mutation |
|---|---|
| should show Fatto on an ended step and dismiss it (`isTimerEnded → true`; click «Fatto» → `onDismissTimer('s1')`, `onToggleStep` not called) | `StepTimerControl` ignoring `isTimerEnded`, or the `onClick` `stopPropagation` dropped |
| should dismiss an ended step from the keyboard without toggling it (`fireEvent.keyDown(Fatto, { key: 'Enter' })` → the row's handler not reached: `onToggleStep` not called; then `click` → `onDismissTimer('s1')`) | the wrapper's `onKeyDown` `stopPropagation` dropped (the row toggles the step) |
| should show the countdown of a running step («12:05» for 725 s) | `formatTimerClock` not used / wrong seconds getter |

`src/components/recipe/cooking-timers-overlay.test.tsx` (new; context and `usePathname` mocked):

| Test | Mutation |
|---|---|
| should link a chip back to its cooking page from another page, and not on that page | the `pathname === cookingPath` branch inverted or removed |
| should stop a ringing timer with Fatto (`stop('s1','step-1')`) | «Fatto» wired to nothing |
| should show a quiet ended timer with Fatto and no pulse (phase `silenced`: «Tempo scaduto» and «Fatto» present, the bell without `animate-pulse`) | the ended branch keyed on `phase === 'ringing'` (a silenced timer falls back to `00:00` and «Ferma timer») |

### 6.4 E2E — `e2e/pantry-cooking.spec.ts` (+1 test, same throwaway user)

Seed in `beforeAll`: `seedRecipe(user, { title: 'Sformato ornitorinco', servings: 2, ingredients:
[{ id: 'i1', name: 'acqua', quantity: '1 l' }], steps: ['Versare {{qty:i1}} di acqua nello stampo e
infornare.', 'Servire.'], stepDurations: [1, null] })` (water is trivial: no pantry match, «Termina
cottura» finishes at once; the token checks that the stored label is rendered text).

The test sits in a `test.describe` with `test.use({ hasTouch: true })`: a touch-capable context, where
mouse clicks still work and `page.touchscreen.tap` sends a real touch.

`test('should keep a step timer through a reload, ring until Fatto and stay quiet 10 minutes after the end, without writing Firestore')`:
1. `page.addInitScript` counts `AudioContext.prototype.createOscillator` calls and replaces
   `navigator.vibrate` with a recorder (`window.__alarm = { oscillators, vibrations }`).
2. `signIn`; open `/ricette/<id>/cooking`; «Avvia modalità cottura»; poll the session; keep its
   `updateTime`.
3. Click «Avvia timer (1 min)». `page.evaluate` reads `localStorage['cooking_timers:<uid>']`:
   one timer, `sessionId` = the Firestore id, `stepId` `step-1`, `durationSeconds` 60,
   `endAt − Date.now()` in (50 000, 60 000], `label` starting with «Versare» and containing neither
   `{{` nor `qty:`.
4. Go to `/ricette`: a link to `/ricette/<id>/cooking` whose name contains «acqua nello stampo» is there.
5. Still on `/ricette`: rewrite the stored `endAt` to `Date.now() + 1500`, reload; wait until the
   chip is back (the link of step 4 visible: the provider exists only once auth has resolved,
   `protected-route.tsx:21-28`), then until «Tempo scaduto» is visible; wait 2.5 s more and assert
   `oscillators === 0` (the context is locked after a reload; this also proves the browser enforces
   the gesture rule, so the next assertion is meaningful). Then `page.touchscreen.tap` at the centre
   of the heading «Le mie ricette» (`ricette/page.tsx:190`, plain text, no control). Poll: `oscillators > 0`, `vibrations.length > 0`.
6. Click «Fatto». Poll: stored timers `[]`, last vibration `0`.
7. Still on `/ricette`: write back the step-3 payload with `endAt = Date.now() − 601 000` (ended
   10 minutes and 1 second ago), reload (the init script runs again: counters at 0); wait for the
   chip's «Tempo scaduto» and «Fatto»; tap the heading as in step 5; wait 2.5 s: `oscillators === 0`,
   `vibrations` empty. Click «Fatto» → stored timers `[]`.
8. Session `updateTime` still equal to step 2 (no write since the session read).
9. Back on the cooking page: start the timer again, check every box (as `:77-79` does), «Termina cottura» → poll: session gone, stored timers `[]`.

Mutations: persistence removed → step 3 red; the raw description stored as label → step 3 red;
restore removed → step 5 red; unlock listeners on `pointerdown` instead of `pointerup`/`touchend` →
step 5 red (a touch's `pointerdown` grants no activation, oscillators stay 0); alarm not wired →
counters 0; «Fatto» not stopping → last vibration ≠ 0; all three guards of D66 removed together
(the silenced phase in `timerPhaseAt`, the past-instant check in `ringUntil`, the deadline check in
`playCycle`) → step 7 red (oscillators > 0 after the tap). Each guard alone keeps step 7 green
(`alarmSilenceAt` then returns an instant already past, and the other two refuse it), so each is
held by Jest: the silenced phase by `cooking-timers.test.ts` «should ring for 10 minutes after the
end…» and the context's «should restore a timer ended more than 10 minutes ago without ringing»,
the two alarm checks by `timer-alarm.test.ts` «should go quiet by itself at the silence instant…»;
a Firestore write of the timer → step 8 red; `clearSession` dropped from `finalizeCooking` → step 9 red.

Run while working: `npm run test:e2e -- --dev e2e/pantry-cooking.spec.ts`; the whole suite last.

---

## 7. Guided verification

Emulators + `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true npm run dev`; a throwaway seed in
`e2e/scratch/` creates the users `cuoca-fenicottero` and `cuoco-ornitorinco` (local throwaway
passwords) and, for `cuoca-fenicottero`, the recipes «Sformato ornitorinco» (step 1 «Infornare lo
sformato.» 1 min, step 2 «Lasciar riposare.» 2 min), «Crostata fenicottero» (step 1 «Cuocere la
base.» 1 min), «Budino ornitorinco» (step 1 «Cuocere la crema.» 1 min, deleted in C5) and «Brodo
fenicottero» (step 1 «Sobbollire.» 20000 min, used in E); every recipe has the single ingredient
«acqua» 1 l, trivial, so «Termina cottura» finishes at once with no deduction dialog. No mirror of the real account: no
pre-existing data is involved (nothing was ever persisted for timers). The scratch Playwright
scripts read their results from localStorage, from the counters of § 6.4 and from Firestore.

**A — Invarianza.** Expected: `npx jest` green (the 2 existing steps-list tests unchanged), the
existing three `pantry-cooking` E2E tests green, the recipe detail page still shows «Tempo: 1 min»
with no timer button (scratch probe on `/ricette/<id>`: the text present, no «Avvia timer» button).

**B — Cambio di contesto.**
- B1 Second account on the same device. As `cuoca-fenicottero` start the 2-min timer of «Sformato
  ornitorinco», then the header's «Logout» (no assistant work open, so spec 04's confirmation does
  not appear). Expected: the chip leaves with the dashboard and the oscillator counter stops
  growing; `localStorage['cooking_timers:<uid fenicottero>']` still holds the timer. Sign in as
  `cuoco-ornitorinco`: no chip on `/ricette`, no `cooking_timers:<uid ornitorinco>` key. «Logout»,
  sign in again as `cuoca-fenicottero` within the two minutes. Expected: the chip is back and reads
  `endAt − now` ±1 s.
- B2 Every page of the app. With a 10-min timer running, open in turn `/ricette`,
  `/ricette/<sformato>`, `/lista-spesa`, `/dispensa`, `/pianificatore`, `/cotture-in-corso`,
  `/statistiche`. Expected on each: one chip, its label a link to `/ricette/<sformato>/cooking`;
  on the cooking page itself the chip has no link and the step shows the same `MM:SS` inline.
- B3 Phone and desktop. The same running timer at 390 px and at 1600 px. Expected: the chip is
  inside the viewport (its bounding box within `innerWidth`), «Ferma timer» measures 44 × 44 px.

**C — Comportamento nuovo (real Chromium).**
- C1 Frozen page. Start the 1-min timer; freeze the page with CDP
  `Page.setWebLifecycleState({ state: 'frozen' })` for 20 s; set it `'active'`. Expected: within one
  second the chip reads `endAt − now` ±1 s (about 00:40 when frozen right after the start),
  where the old counter would read about 01:00.
- C2 End while frozen. Freeze 70 s across the end. Expected: on `'active'` the chip is ringing at
  once, the oscillator counter grows, «Fatto» stops it (last vibration 0).
- C3 Two tabs. Same user, two pages on the cooking page, timer ringing in both. Expected: «Fatto»
  in tab 1 → within 1 s tab 2's stored list is empty and its vibration recorder ends with 0.
- C4 Two recipes. Timers on both recipes; abandon «Crostata fenicottero» from `/cotture-in-corso`.
  Expected: only the crostata's timer leaves storage; the sformato's keeps counting.
- C5 Deleted recipe. Delete «Crostata fenicottero» with a running timer (after a new session).
  Expected: its timer leaves storage, the sessions are gone in Firestore (spec 12's batch; outcome
  `'deleted'`). Then start a timer on «Budino ornitorinco» (new session), open its «Elimina»
  dialog, delete the recipe document through the Admin `db` of `e2e/support/backend.ts` (another
  device), confirm «Elimina e chiudi la cottura». Expected: the toast «La ricetta era già stata
  eliminata.» and the timer leaves storage (outcome `'already-gone'`, D27).
- C6 Wake lock refused at load. An init script wraps `navigator.wakeLock.request`: the first call
  rejects with a `NotAllowedError` (what a hidden page gets), later calls go through; it counts
  them. Open the cooking page in cooking mode, then tap the page once. Expected: no `pageerror`
  (unhandled rejection) recorded; the request count is 2 after the tap and the second resolved;
  a third tap makes no new request.
- C7 Ten minutes, then quiet (D66). On `/lista-spesa` (not the cooking page, whose cooking mode keeps
  its own lock), an init script records the § 6.4 counters and wraps `navigator.wakeLock.request` to
  keep each sentinel and its `release` event. Write a timer with `endAt = now − 9 min 54 s`, reload,
  tap the page text. Expected: oscillators grow for about 6 s, then the count stays still for 10 s;
  the last vibration is `0`; the sentinel is released within 2 s of `endAt + 10 min`; the chip still
  reads «Tempo scaduto» with «Fatto», and «Fatto» removes it from storage. Then a second timer with
  `endAt = now − 9 min 57 s`, reload, tap, freeze the page through CDP for 10 s across the instant,
  set it `'active'`. Expected: no oscillator created after the instant (the alarm's own deadline
  check), the chip «Tempo scaduto».

**D — Sotto la UI.**
- D1 The stored payload. After «Avvia timer (1 min)» on the sformato:
  `localStorage['cooking_timers:<uid>']` parses to `{ v: 1, timers: [ one object ] }` whose keys are
  exactly `sessionId`, `recipeId`, `stepId`, `label`, `durationSeconds`, `endAt`; `sessionId` is
  the id of the `cooking_sessions` document, `label` is «Infornare lo sformato.». After «Ferma
  timer» the value is `{"v":1,"timers":[]}`.
- D2 Nothing on Firestore. The `updateTime` of `cooking_sessions/<id>` and of `users/<uid>`, read
  through the Admin `db`, is the same before the start, after a reload with the timer running and
  after «Fatto»; the session document has the same field names as before (no timer field).
- D3 End of cooking. Start a timer, check every box, «Termina cottura». Expected: the session
  document is gone, `cooking_history/<session id>` exists (spec 21's transaction), the stored value
  is `{"v":1,"timers":[]}`.

**E — Casi negativi.**
- E1 Unreadable storage. Write `cooking_timers:<uid>` = `not json`, then `{"v":2,"timers":[]}`,
  then a v1 payload whose only timer has `endAt = now − 12 h − 1 s`; reload after each. Expected
  each time: no chip, no `pageerror`, the cooking page works; «Avvia timer (1 min)» then writes a
  valid v1 payload with one timer.
- E2 Storage refused. An init script makes `localStorage.setItem` throw for keys starting with
  `cooking_timers:`. Start the 1-min timer. Expected: no `pageerror`, the chip counts and at the end
  rings; after a reload there is no chip (nothing was stored).
- E3 A timer of a session that no longer exists. With a running timer on «Crostata fenicottero»,
  delete its `cooking_sessions` document through the Admin `db` (closed on another device), then
  open `/ricette/<crostata>/cooking`. Expected: the setup screen, and the crostata's timer leaves
  storage (`pruneRecipe(recipeId, null)`); a timer running on the sformato stays.
- E4 A step beyond the form's ceiling. On «Brodo fenicottero» tap «Avvia timer (20000 min)».
  Expected: the stored `durationSeconds` is 599 940 and the chip is still there after a reload.
- E5 Another account's data. `readStatusAs(cuoco-ornitorinco, 'cooking_sessions/<id of the
  sformato session>')` → 403, the owner → 200: unchanged by this spec, and B1 already showed the
  second account sees none of the first one's timers.

**F — Giro guidato** (at the owner's go, fixtures alive; one item per message; the owner never
types a URL or a password). The scratch seed also writes, through Admin, an open cooking session of
«Sformato ornitorinco» for `cuoca-fenicottero` (servings 2, nothing checked); its id is the
`sessionId` of the timers below. Timers live in the window's localStorage, so a scratch script
opens the windows by importing `openTourWindows` with the new `localStorage` option (4.15), the
payload built with `serializeTimers` at the moment the script runs:
`openTourWindows({ email, password, base: 'http://localhost:3000', width: 390, windows: [{ url:
'/ricette/<sformato>/cooking', title: 'Telefono' }], localStorage: { 'cooking_timers:<uid>':
<step-1 timer, durationSeconds 600, endAt now + 10 min; step-2 timer, durationSeconds 120, endAt
now + 2 min> } })`. Items 3-4 are a second call at desktop width (no `width`) on `/lista-spesa` with a
step-1 timer ending now + 10 min and a step-2 timer ending now + 3 min.
1. Phone width 390, cooking page, two running timers (about 10 min and 2 min left). Look at the two
   chips and the inline countdowns. Must: same terracotta chip as before, readable `MM:SS`, the
   2-min one first. Bug: overlap with the header that hides a control, text cut.
2. Same window, when the 2-min chip ends (within the first two minutes): look, then tap once on the
   page text (not on a button), then listen. Must: at the end the chip says «Tempo scaduto» with a
   bell and is silent (the window was opened without a tap, the declared behaviour after a reload);
   after the tap three short beeps every 2 s from the PC speakers; «Fatto» is big; one tap on
   «Fatto» stops everything and the 10-min chip keeps counting. Bug: harsh or clicking sound,
   silence after the tap, «Fatto» hard to hit.
3. Desktop 1600: `/lista-spesa` with a running timer. Must: the chip is there and tapping its label
   opens the cooking page. Bug: chip covering the list's controls.
4. Same desktop window, dark theme («Impostazioni» in the sidebar → «Scuro», the only place the
   theme picker lives since spec 05, D62; then back to «Lista della spesa»), once the 3-min chip has
   ended: one chip running and one ringing side by side. Must: readable, warm. Bug: cream-on-cream or
   a white button.
Not covered by the tour: a real phone with the screen locked, vibration, iOS, the 10-minute silence
seen by eye (C7 measures it; owner step 6, § 8).

**G — Ripristino.** Delete the scratch scripts and the seed; stop the windows (`--chiudi`), the
dev server and the emulators; `node ~/.claude/processi-collaudo.mjs` → 0. Record the outcome in
`doc/guide/guided-testing.md` and one line in CLAUDE.md «Guided tests closed» (the oldest of its 8
lines leaves).

---

## 8. Rollout

- Firestore rules and indexes: nothing to deploy.
- Environment variables: none.
- Order: one deploy of the code; nothing on the server side.
- Owner steps, on their Android phone, on production after the deploy (one per line, expected
  outcome stated):
  1. Open a recipe with a timed step in cooking mode, start the timer, put the phone down → the
     screen does not switch off; at the end three beeps + vibration repeat until «Fatto», for 10
     minutes at most.
  2. Start a 1-min timer, lock the screen with the side button, wait 2 minutes, unlock → the chip
     already says «Tempo scaduto» and the sound starts at once, or at the end of the first tap if
     the phone suspended the audio; the count was never behind.
  3. Start a 2-min timer, pull to reload the page → the chip comes back with the right time; at
     the end it rings after one tap anywhere (a single tap, not two).
  4. Start a timer, open «Lista della spesa» → the chip is there and rings there at the end.
  5. If an iPhone is at hand: same as 1 → sound also with the silent switch on (iOS 17+), no
     vibration (iOS has none).
  6. Start a 1-min timer, open «Lista della spesa», leave the phone untouched for 12 minutes → it
     rings and vibrates for 10 minutes after the end, then goes quiet; the chip still says «Tempo
     scaduto»; after the silence the screen switches off with the phone's usual timeout.
- The measure that closes: steps 1-4 and 6 as expected. A failure on 2 that is only «the sound starts at
  the first tap» is the declared behaviour, not a bug.

---

## 9. Documentation

Net deltas per document; the session measures each file before and after.

| Document | Change | Net delta |
|---|---|---|
| `CLAUDE.md` | Outside the two capped blocks: «Cooking data» (`:104-107`, untouched by the earlier specs) +1 bullet: step timers are device state — `CookingTimersProvider` in the dashboard layout, `localStorage` `cooking_timers:<uid>`, `endAt`-based, ring 10 min then quiet until «Fatto», never on `cooking_sessions`; `useWakeLock` for the screen (+360). «Recent Changes»: this session's entry replaces the block's single entry (one entry kept). «Guided tests closed»: one line in (≈ +150), the oldest of the 8 lines out. | +360 outside the capped blocks |
| `AGENTS.md` | (1) Quick Reference row `:60` «Multiple timers», untouched by the earlier specs, rewritten into «Countdown by ticks» (symptom: late or frozen timers in a hidden page; fix: end instant + recompute on visible; one provider) −170/+300. (2) § 4 «Multiple timers in parallel» snippet (`:242-248`), untouched by the earlier specs (spec 21 rewrites the neighbouring «Pantry deduction at completion» paragraph `:240`, not this one), rewritten into «Device timers»: unlock inside the tap, side effects outside updaters, `ringUntil(alarmSilenceAt(…))` with the 10 minutes counted from `endAt`, clear on session end −300/+700. (3) Quick Reference row «NoSleep first refusal is final» — new row: no existing row covers it (no row of the table mentions the wake lock) +380. | +910 |
| `doc/guide/pantry-matching.md` | «End-of-cooking deduction», starting from the text spec 21 leaves (21 rewrites `:133-135` into the one-transaction rule) and the line on targets spec 22 adds: one sentence appended — after the session is gone its device timers are cleared, outside the transaction and the retry. | +160 |
| `doc/guide/guided-testing.md` | Closed record of this guided test; traps: freezing a page with CDP `Page.setWebLifecycleState` is how a throttled/locked page is simulated; AudioContext in a driven browser needs a gesture before it sounds, and on touch only the end of the tap counts (`page.touchscreen.tap` in a `hasTouch` context); device state (localStorage) reaches a tour window only through `openTourWindows`' `localStorage` option; a wake-lock sentinel's `release` event is how «the screen is no longer kept on» is measured. | +1 500 |
| `README.md` | `:85` wake lock line (also while a timer runs or rings, retried after a refusal) and `:93-94` timers (survive reload and leaving the page, ring + vibrate up to 10 minutes then «Tempo scaduto» until «Fatto», visible on every page), both untouched by the earlier specs. | +420 |
| `Draft Release Temp.md` | «Fixed» cooking timers running late with the phone locked or the app in background; «Added» audible end with vibration for up to 10 minutes, then «Tempo scaduto» until «Fatto»; «Improved» timers survive reload and leaving cooking mode; «Fixed» screen switching off when cooking mode opened in background. | +700 |
| `WORKFLOW.md` § 3 | The `Browser tests:` line re-measured after the whole run (+1 test, new wall time). | ±10 |
| `DESIGN.md`, `SETUP.md` | No change. | 0 |
| Code comments | Headers of the four new files (as in § 4); `cooking/page.tsx:49-53` rewritten; Italian comments of the deleted hook leave with it. | in code |

---

## 10. Out of scope

| Item | Heir |
|---|---|
| `aggregateCookingHistoryByRecipe` test (the other half of G1-cooking-stats-17), written together with its `lastCompletedAt` fix | Spec 25 cooking-sessions-stats |
| «Ricomincia» on an old session (D20) must drop the old session's timers | Spec 25: `clearSession` in `discardSession` and in the legacy branch of `handleRestart`, plus the prune invariant of 4.8 moved into its `resumeSession` (`pruneRecipe(recipeId, session.id)`) and `enterSetupMode` (`pruneRecipe(recipeId, null)`) |
| A cooking-page test mocking `useCountdownTimer` (deleted here) | Spec 27: its `cooking/page.test.tsx` and `ricette/[id]/page.test.tsx` mock `@/lib/context/cooking-timers-context` and `@/lib/hooks/useWakeLock` instead (4.13) |
| A server-certified «no session» before pruning a recipe's timers | Spec 27: `getCookingSession` through `readQuery` (4.8) |
| Chip position against the header and the fixed bottom bars | Spec 32 app-shell |
| Global review of touch targets, contrast and reduced motion (the chip pulse uses `motion-safe:`) | Spec 33 colors-touch-a11y |
| A sound while the page is frozen (system notification, push, service worker) | Not deferred: excluded by D18 and AC3. If reopened: the next planning session, Batch Cooking area (several recipes, many timers) |
| Timers shared across devices | Not deferred: excluded by D19 |
| Several concurrent recipes' timers grouped by recipe in the overlay | Next planning session, Batch Cooking area |

---

## 11. Contracts and files

Contracts created (names, signatures and files exactly as in § 4):
- `CookingTimersProvider({ children }: { children: ReactNode })` and
  `useCookingTimers(): CookingTimersValue` with `CookingTimersValue = { timers: CookingTimerView[];
  start(input: StartCookingTimerInput): void; stop(sessionId: string, stepId: string): void;
  clearSession(sessionId: string): void; pruneRecipe(recipeId: string, keepSessionId: string | null): void }`
  and `StartCookingTimerInput = { sessionId; recipeId; stepId; label; durationSeconds }`
  — `src/lib/context/cooking-timers-context.tsx`. Used later by spec 25 (restart of an old session)
  and by the Batch Cooking planning.
- `src/lib/utils/cooking-timers.ts`: `COOKING_TIMERS_STORAGE_VERSION = 1`, `STALE_TIMER_MS`,
  `MAX_TIMER_SECONDS`, `ALARM_MAX_RING_MS = 600 000`; `StoredCookingTimer`,
  `CookingTimerPhase = 'running' | 'ringing' | 'silenced'`, `CookingTimerView`;
  `cookingTimersStorageKey(uid: string): string`,
  `secondsLeftAt(endAt: number, now: number): number`,
  `timerPhaseAt(endAt: number, now: number): CookingTimerPhase`,
  `alarmSilenceAt(timers: StoredCookingTimer[], now: number): number | null`,
  `formatTimerClock(seconds: number): string`,
  `parseStoredTimers(raw: string | null, now: number): StoredCookingTimer[]`,
  `serializeTimers(timers: StoredCookingTimer[]): string`,
  `upsertTimer(timers: StoredCookingTimer[], timer: StoredCookingTimer): StoredCookingTimer[]`,
  `removeTimer(timers: StoredCookingTimer[], sessionId: string, stepId: string): StoredCookingTimer[]`,
  `removeSessionTimers(timers: StoredCookingTimer[], sessionId: string): StoredCookingTimer[]`,
  `pruneRecipeTimers(timers: StoredCookingTimer[], recipeId: string, keepSessionId: string | null): StoredCookingTimer[]`,
  `viewTimers(timers: StoredCookingTimer[], now: number): CookingTimerView[]`. The key and payload
  `{ v: 1, timers }` are a persisted format.
- `createTimerAlarm(env?: TimerAlarmEnv): TimerAlarm` with `TimerAlarm = { unlock(): void;
  ringUntil(silenceAt: number | null): void; dispose(): void }` and `TimerAlarmEnv = { now(): number;
  createAudioContext(): AudioContext | null; vibrate(pattern: number | number[]): void;
  setAudioSessionType(type: 'playback' | 'auto'): void }`, `beepCycleTimes(startAt: number): Array<{ start: number; end: number }>` and the
  sound constants — `src/lib/utils/timer-alarm.ts`.
- `useWakeLock(active: boolean): void` — `src/lib/hooks/useWakeLock.ts`.
- `CookingTimersOverlay(): JSX.Element | null` — `src/components/recipe/cooking-timers-overlay.tsx`.
- `StepsListCollapsibleProps.isTimerEnded?: (stepId: string) => boolean`,
  `.onDismissTimer?: (stepId: string) => void` — `src/components/recipe/steps-list-collapsible.tsx`.
- `openTourWindows(options)` gains `options.localStorage?: Record<string, string>` —
  `scripts/collaudo-finestre.mjs` (4.15).
- `seedRecipe(user, recipe)` gains `recipe.stepDurations?: Array<number | null>` — `e2e/support/backend.ts` (4.14).
- **Invariant:** every path that settles the cooking page's session (resume, setup with no session,
  a newly created session) calls `cookingTimers.pruneRecipe(recipeId, <that session id or null>)`
  right after the id is known; a later rewrite of `initSession`/`handleStartCooking` keeps it.
  Reported to spec 25, whose § 4.6 code needs the call in `resumeSession` and `enterSetupMode`.

Contracts used:
- `renderStepLabel(step: Step, ingredients: Ingredient[], originalServings: number,
  targetServings: number, maxLength: number): string` — spec 11, `src/lib/utils/step-description.ts`
  (the timer label; unchanged).
- `deleteRecipe(recipeId: string, userId: string, sessionIds: string[]): Promise<'deleted' | 'already-gone'>`
  — spec 12, `src/lib/firebase/firestore.ts`, and
  `getCookingSessionIdsForRecipe(recipeId: string, userId: string): Promise<string[]>` — spec 12,
  `src/lib/firebase/cooking-sessions.ts` (call site only: `pruneRecipe` on both outcomes; unchanged).
- `finalizeCookingTx(args: FinalizeCookingArgs): Promise<'done' | 'already-finished'>` — spec 21,
  `src/lib/firebase/cooking-finalize.ts`: `clearSession` runs after it resolves with either value. Unchanged.
- The theme picker on `src/app/(dashboard)/impostazioni/page.tsx` — spec 05 (D62; tour item F4 only).

No shared contract of the series index § 6 changes.

Files touched:
- new: `src/lib/utils/cooking-timers.ts`, `src/lib/utils/cooking-timers.test.ts`,
  `src/lib/utils/timer-alarm.ts`, `src/lib/utils/timer-alarm.test.ts`,
  `src/lib/hooks/useWakeLock.ts`, `src/lib/hooks/useWakeLock.test.ts`,
  `src/lib/context/cooking-timers-context.tsx`, `src/lib/context/cooking-timers-context.test.tsx`,
  `src/components/recipe/cooking-timers-overlay.tsx`, `src/components/recipe/cooking-timers-overlay.test.tsx`
- changed: `src/app/(dashboard)/layout.tsx`, `src/app/(dashboard)/ricette/[id]/cooking/page.tsx`,
  `src/components/recipe/steps-list-collapsible.tsx`, `src/components/recipe/steps-list-collapsible.test.tsx`,
  `src/app/(dashboard)/cotture-in-corso/page.tsx`, `src/app/(dashboard)/ricette/[id]/page.tsx`,
  `e2e/support/backend.ts`, `e2e/pantry-cooking.spec.ts`, `scripts/collaudo-finestre.mjs`
- deleted: `src/lib/hooks/useCountdownTimer.ts`
- docs: `CLAUDE.md`, `AGENTS.md`, `README.md`, `Draft Release Temp.md`, `WORKFLOW.md`,
  `doc/guide/pantry-matching.md`, `doc/guide/guided-testing.md`

---

## 12. Size and model

**M — Opus 5.5 · medium.** One area (cooking), but it creates a provider contract that spec 25 and
the Batch Cooking planning reuse, a persisted localStorage format, and browser-policy work
(autoplay, wake lock, frozen pages) where a wrong guess is silent. About 10 new files, most of them
tests; the pure modules are already written and run. Medium is enough: nothing here needs a
migration, a rule or a security decision.

## 13. Prompt

Recommended: **Opus 5.5 · medium** · size **M**.

```
Ciao, in questa sessione vorrei implementare la spec doc/evoluzioni/24-cooking-timers.md

Contesto, prima di toccare qualsiasi file (le regole del repo cambiano il modo di lavorare):
- Leggi doc/evoluzioni/24-cooking-timers.md PER INTERO: è l'istruzione di sviluppo di questa sessione e ha già deciso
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
  riga della spec 24 nella tabella dell'indice passano a «implemented <data>»
```
