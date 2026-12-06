import { expect, test } from '@playwright/test';
import { createTestUser, db, readStatusAs, seedRecipe, signIn, type TestUser } from './support/backend';

/**
 * Sign-in and the recipe life cycle: what is on screen is the owner's, what is saved is
 * what was typed, and another user is refused by the rules.
 */
let owner: TestUser;
let intruder: TestUser;
let ownerRecipeId: string;

test.beforeAll(async () => {
  owner = await createTestUser('cuoco');
  intruder = await createTestUser('intruso');
  ownerRecipeId = await seedRecipe(owner, {
    title: 'Risotto fenicottero',
    servings: 4,
    ingredients: [{ id: 'i1', name: 'riso', quantity: '320 g' }],
  });
  await seedRecipe(intruder, {
    title: 'Zuppa ornitorinco',
    servings: 2,
    ingredients: [{ id: 'i1', name: 'ceci', quantity: '250 g' }],
  });
});

test('should show only the signed-in user\'s recipes in the cookbook', async ({ page }) => {
  await signIn(page, owner);

  await expect(page.getByText('Risotto fenicottero').first()).toBeVisible();
  await expect(page.getByText('Zuppa ornitorinco')).toHaveCount(0);
});

test('should let the owner read a recipe and refuse another user on the same document', async () => {
  // The pair: the positive control proves the request is well formed, so the 403 below
  // is the rule refusing and not a broken call.
  expect(await readStatusAs(owner, `recipes/${ownerRecipeId}`)).toBe(200);
  expect(await readStatusAs(intruder, `recipes/${ownerRecipeId}`)).toBe(403);
});

test('should save a recipe created from the form and show it on its page', async ({ page }) => {
  await signIn(page, owner);
  await page.goto('/ricette/new', { waitUntil: 'domcontentloaded' });

  await page.getByLabel('Titolo').fill('Crostata fenicottero');
  await page.getByLabel('Porzioni').fill('6');
  await page.getByRole('button', { name: '+ Aggiungi ingrediente' }).click();
  await page.getByPlaceholder('Nome ingrediente').fill('farina');
  await page.getByPlaceholder('Quantità').fill('250 g');
  await page.getByRole('button', { name: '+ Aggiungi Step' }).click();
  await page.getByPlaceholder(/Descrivi questo passaggio/).fill('Impastare e cuocere 40 minuti.');
  await page.getByRole('button', { name: 'Crea Ricetta' }).click();

  // `new` also matches a bare `[^/]+`: without the exclusion the wait would resolve on
  // the page we are already on, before the create.
  await page.waitForURL(/\/ricette\/(?!new$)[^/]+$/);
  const recipeId = page.url().split('/').pop()!;
  await expect(page.getByRole('heading', { name: 'Crostata fenicottero' })).toBeVisible();

  const saved = (await db.doc(`recipes/${recipeId}`).get()).data()!;
  expect(saved.userId).toBe(owner.uid);
  expect(saved.title).toBe('Crostata fenicottero');
  expect(saved.servings).toBe(6);
  expect(saved.ingredients).toHaveLength(1);
  expect(saved.ingredients[0]).toMatchObject({ name: 'farina', quantity: '250 g' });
  expect(saved.steps).toHaveLength(1);
  expect(saved.steps[0].description).toBe('Impastare e cuocere 40 minuti.');
});

test('should persist a title changed in the edit form', async ({ page }) => {
  await signIn(page, owner);
  await page.goto(`/ricette/${ownerRecipeId}/edit`, { waitUntil: 'domcontentloaded' });

  const title = page.getByLabel('Titolo');
  await expect(title).toHaveValue('Risotto fenicottero');
  await title.fill('Risotto fenicottero al limone');
  await page.getByRole('button', { name: 'Salva Modifiche' }).click();

  await expect
    .poll(async () => (await db.doc(`recipes/${ownerRecipeId}`).get()).get('title'))
    .toBe('Risotto fenicottero al limone');
  // The untouched fields survive the save.
  const saved = (await db.doc(`recipes/${ownerRecipeId}`).get()).data()!;
  expect(saved.ingredients[0]).toMatchObject({ name: 'riso', quantity: '320 g' });
  expect(saved.userId).toBe(owner.uid);
});
