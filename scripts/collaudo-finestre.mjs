/**
 * The guided tour's windows (WORKFLOW.md § 2, obligation 5): opens one or more VISIBLE
 * Chromium windows on the app, already signed in, and EXITS BY ITSELF — when the owner
 * closes every window, when the browser goes, or after a time limit. Never an endless
 * wait: closing a driven window closes the PAGE, not the browser, so `disconnected`
 * alone would never fire.
 *
 * The file is named `collaudo-*` on purpose: `node ~/.claude/processi-collaudo.mjs`
 * counts the live trees of `scripts/collaudo-*`, so a window left open is still found
 * and closed by the session gate.
 *
 * Run it directly:
 *   node scripts/collaudo-finestre.mjs --email=<fixture> --password=<fixture> --url=/lista-spesa
 *     [--url=/pianificatore] [--title="Prima"] [--title="Dopo"] [--base=http://localhost:3000]
 *     [--minutes=30] [--width=390] [--height=844]
 * From Git Bash prefix `MSYS_NO_PATHCONV=1`: without it `--url=/lista-spesa` is turned
 * into a file path and the window dies on ERR_FILE_NOT_FOUND; PowerShell passes it as
 * written.
 *
 * Two `--url` open two windows of ONE signed-in session (a comparison); each tab title
 * starts with its `--title` (default «Finestra N»), so the owner can tell them apart.
 * `--width=390` opens the windows at a FIXED viewport: a phone's width stays that width
 * even if the owner maximises the window. Without it the windows open at 1600x1000,
 * above this repo's `lg` breakpoint (1440px), so the desktop layout is what shows.
 * `--chiudi` closes the windows still alive (every `collaudo-finestre` process tree)
 * and exits: `taskkill` on Windows, where Git Bash has no `pkill`.
 *
 * Or import it from a throwaway script:
 *   await openTourWindows({ email, password, windows: [{ url, title }] })
 *
 * Emulators only: it refuses a base URL that is not local.
 */
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const DEFAULT_BASE = 'http://localhost:3000';
const DEFAULT_MINUTES = 30;
const DESKTOP_VIEWPORT = { width: 1600, height: 1000 };

/** Keeps «<title> · » in front of the page's own title, which the app rewrites on navigation. */
function titlePrefixScript(prefix) {
  return `(() => {
    const prefix = ${JSON.stringify(`${prefix} · `)};
    const apply = () => { if (!document.title.startsWith(prefix)) document.title = prefix + document.title; };
    setInterval(apply, 500);
  })();`;
}

/**
 * Signs in through the real login form. The fill is retried until both values stick: a
 * form filled before React hydrates is reset to empty and the submit does nothing.
 */
async function signIn(page, base, email, password) {
  await page.goto(new URL('/login', base).toString(), { waitUntil: 'domcontentloaded' });
  const emailField = page.getByPlaceholder('Email');
  const passwordField = page.getByPlaceholder('Password');
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await emailField.fill(email);
    await passwordField.fill(password);
    await page.waitForTimeout(300);
    if ((await emailField.inputValue()) === email && (await passwordField.inputValue()) === password) break;
  }
  await page.getByRole('button', { name: 'Accedi', exact: true }).click();
  await page.waitForURL(/\/ricette$/, { timeout: 60_000 });
}

/** Resolves when every page is closed, the browser goes, or the limit passes — whichever comes first. */
function untilDone(browser, pages, minutes) {
  return new Promise((resolve) => {
    let open = pages.length;
    for (const page of pages) {
      page.on('close', () => {
        open -= 1;
        if (open === 0) resolve('finestre chiuse');
      });
    }
    browser.on('disconnected', () => resolve('browser chiuso'));
    setTimeout(() => resolve(`limite di ${minutes} minuti`), minutes * 60_000).unref();
  });
}

/**
 * Opens the windows and waits until they are done.
 *
 * @param options.email - Fixture user's email
 * @param options.password - Fixture user's password
 * @param options.windows - `{ url, title? }` per window; the url is a path on the base
 * @param options.base - Local base URL (default http://localhost:3000)
 * @param options.minutes - Time limit after which the windows close by themselves
 * @param options.width - Fixed viewport width in px (a phone: 390)
 * @param options.height - Fixed viewport height, read only with `width`
 * @returns Why the wait ended
 */
export async function openTourWindows(options) {
  const base = options.base ?? DEFAULT_BASE;
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) {
    throw new Error(`Solo il server locale degli emulatori, non ${base}`);
  }
  const minutes = options.minutes ?? DEFAULT_MINUTES;
  const viewport = options.width ? { width: options.width, height: options.height ?? 844 } : DESKTOP_VIEWPORT;
  const browser = await chromium.launch({ headless: false });
  const stop = () => void browser.close().finally(() => process.exit(0));
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  try {
    const context = await browser.newContext({ viewport });
    const pages = [];
    for (const [index, window] of options.windows.entries()) {
      const page = await context.newPage();
      await page.addInitScript(titlePrefixScript(window.title ?? `Finestra ${index + 1}`));
      // The first window signs in; the others share its session (one context).
      if (index === 0) await signIn(page, base, options.email, options.password);
      await page.goto(new URL(window.url, base).toString(), { waitUntil: 'domcontentloaded' });
      pages.push(page);
    }
    console.log(
      `[collaudo-finestre] ${pages.length} finestra/e aperte come ${options.email}; si chiudono da sole entro ${minutes} min`
    );
    return await untilDone(browser, pages, minutes);
  } finally {
    await browser.close().catch(() => undefined);
  }
}

/**
 * Closes every live `collaudo-finestre` tree except this process and its own parents
 * (closing by name without sparing them would kill the caller).
 *
 * @returns How many root processes were closed
 */
export function closeTourWindows() {
  if (process.platform !== 'win32') {
    try {
      execFileSync('pkill', ['-TERM', '-f', 'scripts/collaudo-finestre.mjs']);
      return 1;
    } catch {
      return 0;
    }
  }
  const script = [
    '$all = Get-CimInstance Win32_Process;',
    `$keep = @(); $cur = ${process.pid};`,
    'while ($cur) { $keep += $cur; $p = $all | Where-Object { $_.ProcessId -eq $cur }; if (-not $p) { break }; $cur = $p.ParentProcessId };',
    '$n = 0;',
    "$all | Where-Object { $_.CommandLine -match 'collaudo-finestre' -and $_.Name -eq 'node.exe' -and $keep -notcontains $_.ProcessId } |",
    'ForEach-Object { taskkill /PID $_.ProcessId /T /F | Out-Null; $n++ };',
    '$n',
  ].join(' ');
  const output = execFileSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8' });
  return Number(output.trim()) || 0;
}

// CLI. `pathToFileURL`, not `file://` + argv[1]: on Windows the URL is `file:///C:/…` and
// the path `C:\…`, so a plain concatenation never matches and the script exits silently.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const values = (name) =>
    process.argv.filter((arg) => arg.startsWith(`--${name}=`)).map((arg) => arg.slice(name.length + 3));
  if (process.argv.includes('--chiudi')) {
    console.log(`[collaudo-finestre] chiusi ${closeTourWindows()} processi`);
    process.exit(0);
  }
  const [email] = values('email');
  const [password] = values('password');
  const urls = values('url');
  if (!email || !password || urls.length === 0) {
    console.error(
      'Uso: node scripts/collaudo-finestre.mjs --email=<fixture> --password=<fixture> --url=<path> [--url=…] [--title=…] [--base=…] [--minutes=N] [--width=PX] [--height=PX] | --chiudi'
    );
    process.exit(1);
  }
  const titles = values('title');
  const number = (name) => (values(name)[0] ? Number(values(name)[0]) : undefined);
  const reason = await openTourWindows({
    email,
    password,
    windows: urls.map((url, index) => ({ url, title: titles[index] })),
    base: values('base')[0],
    minutes: number('minutes'),
    width: number('width'),
    height: number('height'),
  });
  console.log(`[collaudo-finestre] fine: ${reason}`);
  process.exit(0);
}
