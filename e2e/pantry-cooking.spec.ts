import { expect, test } from '@playwright/test';
import {
  createTestUser,
  db,
  seedPantryItem,
  seedPlanWithMondayLunch,
  seedRecipe,
  signIn,
  type TestUser,
} from './support/backend';

/**
 * The pantry and what depends on it: an entry saved from the form, the stock that
 * keeps an ingredient off the shopping list, and the deduction at the end of cooking.
 */
let user: TestUser;
let recipeId: string;
let zucchineId: string;

test.beforeAll(async () => {
  user = await createTestUser('dispensiera');
  recipeId = await seedRecipe(user, {
    title: 'Tortino ornitorinco',
    servings: 2,
    ingredients: [
      { id: 'i1', name: 'farina', quantity: '500 g' },
      { id: 'i2', name: 'zucchine', quantity: '2' },
    ],
    steps: ['Mescolare la farina.', 'Cuocere le zucchine.'],
  });
  await seedPlanWithMondayLunch(user, { recipeId, recipeTitle: 'Tortino ornitorinco', servingsPlanned: 2 });
  zucchineId = await seedPantryItem(user, { name: 'zucchine', qty: 5, unit: 'pz', categoryId: 'verdura' });
});

test('should save a pantry entry added from the form', async ({ page }) => {
  await signIn(page, user);
  await page.goto('/dispensa', { waitUntil: 'domcontentloaded' });

  await page.getByRole('button', { name: 'Aggiungi', exact: true }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByPlaceholder('es. Mozzarella di bufala').fill('fenicottero');
  await sheet.locator('input[type=number]').first().fill('3');
  await sheet.getByRole('button', { name: 'Aggiungi', exact: true }).click();

  await expect
    .poll(async () => {
      const found = await db
        .collection('pantry_items')
        .where('userId', '==', user.uid)
        .where('name', '==', 'fenicottero')
        .get();
      return found.docs.map((doc) => doc.get('qty'));
    })
    .toEqual([3]);
});

test('should keep an ingredient the pantry covers off the shopping list', async ({ page }) => {
  await signIn(page, user);
  await page.goto('/lista-spesa', { waitUntil: 'domcontentloaded' });

  await expect(page.getByText('Hai già in casa')).toBeVisible();
  await expect(page.getByText('In dispensa: 5 pz')).toBeVisible();
  // Only the farina is left to buy: the zucchine are not a row to check off.
  await expect(page.getByText('0 di 1 articoli')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /zucchine/ })).toHaveCount(0);
});

test('should deduct the pantry and write one history entry when cooking ends', async ({ page }) => {
  await signIn(page, user);
  await page.goto(`/ricette/${recipeId}/cooking`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Avvia modalità cottura' }).click();

  const sessions = () => db.collection('cooking_sessions').where('userId', '==', user.uid).get();
  await expect.poll(async () => (await sessions()).size).toBe(1);
  const sessionId = (await sessions()).docs[0].id;

  for (const box of await page.getByRole('checkbox').all()) {
    await box.check();
  }
  await expect(page.getByText('Ricetta completata!')).toBeVisible();
  await page.getByRole('button', { name: 'Termina cottura' }).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('5 pz → 3 pz')).toBeVisible();
  await dialog.getByRole('button', { name: 'Aggiorna e termina' }).click();

  // The stock went down by what the recipe used, the session is gone, and the history
  // holds exactly one entry whose id is the session's (the write is retry-safe).
  await expect.poll(async () => (await db.doc(`pantry_items/${zucchineId}`).get()).get('qty')).toBe(3);
  await expect.poll(async () => (await sessions()).size).toBe(0);
  const history = await db.collection('cooking_history').where('userId', '==', user.uid).get();
  expect(history.docs.map((doc) => doc.id)).toEqual([sessionId]);
  expect(history.docs[0].get('recipeId')).toBe(recipeId);
});
