/**
 * Reads the error message out of a failed API response, whatever its body is.
 *
 * WHY: the AI routes answer their own failures with `{ error }` JSON, but a failure
 * outside the handler never reaches that code. When a route module cannot even load
 * (2026-12-10: firebase-admin 14 on Vercel's Node 22 runtime, ERR_REQUIRE_ESM), the
 * platform answers 500 with an EMPTY body, and a plain `response.json()` then throws
 * "Unexpected end of JSON input", which the page showed to the user as the error.
 * A gateway timeout answers plain text, with the same effect.
 */

/**
 * @param response - A response whose `ok` is false; its body is consumed
 * @returns The route's own `error` string when the body is JSON carrying one,
 *          otherwise an Italian message naming the HTTP status. Never throws.
 */
export async function readApiErrorMessage(response: Response): Promise<string> {
  let body = '';
  try {
    body = await response.text();
  } catch {
    // A body that cannot be read is the same case as an empty one.
  }

  try {
    const data = JSON.parse(body);
    if (data && typeof data.error === 'string' && data.error.trim()) {
      return data.error;
    }
  } catch {
    // Not JSON: fall through to the status message.
  }

  return `Il server non ha risposto correttamente (errore ${response.status}). Riprova tra poco.`;
}
