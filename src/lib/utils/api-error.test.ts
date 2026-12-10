import { readApiErrorMessage } from './api-error';

function responseWith(status: number, body: string): Response {
  return {
    status,
    ok: false,
    text: async () => body,
  } as unknown as Response;
}

describe('readApiErrorMessage', () => {
  it('returns the route error when the body is JSON with an error field', async () => {
    const response = responseWith(400, JSON.stringify({ error: 'Il testo della ricetta è troppo corto o mancante' }));

    await expect(readApiErrorMessage(response)).resolves.toBe('Il testo della ricetta è troppo corto o mancante');
  });

  it('names the status when the body is empty (route module failed to load)', async () => {
    const response = responseWith(500, '');

    await expect(readApiErrorMessage(response)).resolves.toBe(
      'Il server non ha risposto correttamente (errore 500). Riprova tra poco.'
    );
  });

  it('names the status when the body is plain text (gateway timeout page)', async () => {
    const response = responseWith(504, 'An error occurred with your deployment');

    await expect(readApiErrorMessage(response)).resolves.toBe(
      'Il server non ha risposto correttamente (errore 504). Riprova tra poco.'
    );
  });

  it('names the status when the JSON has no usable error field', async () => {
    const response = responseWith(502, JSON.stringify({ error: '   ', details: 'x' }));

    await expect(readApiErrorMessage(response)).resolves.toBe(
      'Il server non ha risposto correttamente (errore 502). Riprova tra poco.'
    );
  });

  it('does not throw when the body cannot be read', async () => {
    const response = {
      status: 500,
      ok: false,
      text: async () => {
        throw new TypeError('body stream already read');
      },
    } as unknown as Response;

    await expect(readApiErrorMessage(response)).resolves.toBe(
      'Il server non ha risposto correttamente (errore 500). Riprova tra poco.'
    );
  });
});
