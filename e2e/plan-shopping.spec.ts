import { expect, test } from '@playwright/test';
import {
  createTestUser,
  db,
  seedPlanWithMondayLunch,
  seedRecipe,
  signIn,
  type TestUser,
} from './support/backend';

/**
 * The weekly plan and the shopping list derived from it: quantities follow the people
 * planned, a check mark is a write on the plan, and a new meal reaches the list.
 */
let user: TestUser;
let recipeId: string;
let planId: string;

test.beforeAll(async () => {
  user = await createTestUser('pianificatrice');
  // Written for 2 and planned for 4: every quantity on the list must double.
  recipeId = await seedRecipe(user, {
    title: 'Sformato fenicottero',
    servings: 2,
    ingredients: [
      { id: 'i1', name: 'farina', quantity: '500 g' },
      { id: 'i2', name: 'ornitorinco', quantity: '30 g' },
    ],
  });
  planId = await seedPlanWithMondayLunch(user, {
    recipeId,
    recipeTitle: 'Sformato fenicottero',
    servingsPlanned: 4,
  });
});

test('should scale the shopping list to the people planned on the meal', async ({ page }) => {
  await signIn(page, user);
  await page.goto('/lista-spesa', { waitUntil: 'domcontentloaded' });

  await expect(page.getByText('1000 g')).toBeVisible();
  await expect(page.getByText('60 g')).toBeVisible();
  await expect(page.getByText('0 di 2 articoli')).toBeVisible();
});

test('should persist a check mark on the plan and keep it after a reload', async ({ page }) => {
  await signIn(page, user);
  await page.goto('/lista-spesa', { waitUntil: 'domcontentloaded' });

  await page.getByRole('checkbox', { name: /farina/ }).click();

  // The write is debounced: poll the document, a single read right after the click
  // would be a false negative.
  await expect
    .poll(async () => (await db.doc(`meal_plans/${planId}`).get()).get('shoppingCheckedIds')?.length ?? 0)
    .toBe(1);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('checkbox', { name: /farina/ })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('checkbox', { name: /ornitorinco/ })).toHaveAttribute('aria-checked', 'false');
});

test('should plan a new meal for the plan\'s people and add it to the shopping list', async ({ page }) => {
  await signIn(page, user);
  await page.goto('/pianificatore', { waitUntil: 'domcontentloaded' });

  // Both layouts are rendered and one is hidden by CSS: act on the visible copy.
  await page.getByRole('button', { name: 'Aggiungi ricetta' }).locator('visible=true').first().click();
  const editor = page.getByRole('dialog');
  await editor.getByRole('button', { name: 'Scegli la ricetta base' }).click();
  await editor.getByText('Sformato fenicottero').first().click();

  await expect
    .poll(async () => (await db.doc(`meal_plans/${planId}`).get()).get('slots').length)
    .toBe(2);
  const slots = (await db.doc(`meal_plans/${planId}`).get()).get('slots') as Array<Record<string, unknown>>;
  const added = slots.find((slot) => !(slot.dayIndex === 0 && slot.mealType === 'pranzo'))!;
  expect(added.existingRecipeId).toBe(recipeId);
  expect(added.servingsPlanned).toBe(4);
  expect(added.variants ?? null).toBeNull();

  // Two meals for 4 of a recipe written for 2: four times the written quantity
  // (the list reformats 2000 g as 2 kg).
  await page.goto('/lista-spesa', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('120 g')).toBeVisible();
  await expect(page.getByText('2 kg')).toBeVisible();
});
