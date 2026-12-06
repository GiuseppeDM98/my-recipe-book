import { expect, test } from '@playwright/test';
import { createTestUser, idTokenFor, type TestUser } from './support/backend';

/**
 * The guards in front of the AI routes, called directly. No test here sends a valid
 * request, so nothing ever reaches Anthropic: the suite runs without a key or a cost.
 */
const JSON_ROUTES = [
  '/api/suggest-category',
  '/api/estimate-calories',
  '/api/reorganize-recipe',
  '/api/format-recipe',
  '/api/chat-recipe',
];

let user: TestUser;
let token: string;

test.beforeAll(async () => {
  user = await createTestUser('assistente');
  token = await idTokenFor(user);
});

for (const route of JSON_ROUTES) {
  test(`should refuse ${route} without a session and reach validation with one`, async ({ request }) => {
    const anonymous = await request.post(route, { data: {} });
    expect(anonymous.status()).toBe(401);

    // Same empty body, now authenticated: the answer moves from the auth guard to the
    // parameter check, which proves the token was accepted.
    const authenticated = await request.post(route, {
      data: {},
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(authenticated.status()).toBe(400);
  });
}

test('should refuse /api/extract-recipes without a session and without a file', async ({ request }) => {
  const anonymous = await request.post('/api/extract-recipes', { multipart: { userCategories: '[]' } });
  expect(anonymous.status()).toBe(401);

  const authenticated = await request.post('/api/extract-recipes', {
    multipart: { userCategories: '[]' },
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(authenticated.status()).toBe(400);
});

test('should refuse a token that is not a session', async ({ request }) => {
  const response = await request.post('/api/suggest-category', {
    data: {},
    headers: { Authorization: 'Bearer not-a-token' },
  });
  expect(response.status()).toBe(401);
});
