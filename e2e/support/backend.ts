/**
 * The one door of the suite to the backend (WORKFLOW.md § 2: no spec names the backend by
 * literal — they all go through here). The literals themselves, the demo project and the
 * emulator hosts, live in `demo-project.mjs`, which the runner reads too.
 *
 * Everything talks to the Firebase EMULATORS that `e2e/run.mjs` starts, through the Admin
 * SDK: fixtures are written and outcomes are read on Firestore itself, never inferred
 * from how a page looks. Each spec file creates its own throwaway user and only reads
 * what that user owns, so no file depends on another file's data.
 */
import { expect, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { AUTH_EMULATOR_HOST, E2E_PROJECT_ID, FIRESTORE_EMULATOR_HOST } from './demo-project.mjs';

const PROJECT_ID = E2E_PROJECT_ID;

// Set BEFORE the Admin SDK initialises: with these hosts it can only reach the
// emulators, whatever credentials or project the machine has lying around.
process.env.FIRESTORE_EMULATOR_HOST ||= FIRESTORE_EMULATOR_HOST;
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= AUTH_EMULATOR_HOST;

const app = getApps()[0] ?? initializeApp({ projectId: PROJECT_ID });

export const db: Firestore = getFirestore(app);
export { Timestamp };

/** Password of every fixture user: emulator only, never a real account's. */
const FIXTURE_PASSWORD = 'test1234';

export interface TestUser {
  uid: string;
  email: string;
  password: string;
}

/**
 * Creates a throwaway user: the Auth account and its `users/{uid}` profile.
 *
 * The profile carries `uid` because the app builds its `user` from that DOCUMENT, not
 * from Firebase Auth: without the field every `where('userId', '==', user.uid)` throws
 * and the page just looks empty.
 *
 * @param label - Readable prefix of the email; a unique suffix is added
 */
export async function createTestUser(label: string): Promise<TestUser> {
  const email = `${label}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@e2e.test`;
  const { uid } = await getAuth(app).createUser({ email, password: FIXTURE_PASSWORD, emailVerified: true });
  const now = Timestamp.now();
  await db.doc(`users/${uid}`).set({
    uid,
    email,
    displayName: label,
    photoURL: null,
    createdAt: now,
    updatedAt: now,
  });
  return { uid, email, password: FIXTURE_PASSWORD };
}

/** A real ID token for the user, to call a protected route directly (phase "below the UI"). */
export async function idTokenFor(user: TestUser): Promise<string> {
  const response = await fetch(
    `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: user.email, password: user.password, returnSecureToken: true }),
    }
  );
  const body = (await response.json()) as { idToken?: string };
  if (!body.idToken) throw new Error(`No ID token for ${user.email}`);
  return body.idToken;
}

/**
 * Signs the user in through the real login form and waits for the cookbook.
 *
 * The fill is retried until both values stick: a form filled before React hydrates is
 * reset to empty, the submit does nothing and the wait below would hang.
 */
export async function signIn(page: Page, user: TestUser): Promise<void> {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  const email = page.getByPlaceholder('Email');
  const password = page.getByPlaceholder('Password');
  await expect(async () => {
    await email.fill(user.email);
    await password.fill(user.password);
    await expect(email).toHaveValue(user.email, { timeout: 500 });
    await expect(password).toHaveValue(user.password, { timeout: 500 });
  }).toPass();
  await page.getByRole('button', { name: 'Accedi', exact: true }).click();
  await page.waitForURL(/\/ricette$/);
}

export interface SeedIngredient {
  id: string;
  name: string;
  quantity: string;
}

/**
 * Writes a recipe owned by the user, shaped like the ones the form saves.
 *
 * @returns The new document id
 */
export async function seedRecipe(
  user: TestUser,
  recipe: { title: string; servings: number; ingredients: SeedIngredient[]; steps?: string[] }
): Promise<string> {
  const now = Timestamp.now();
  const ref = await db.collection('recipes').add({
    userId: user.uid,
    title: recipe.title,
    description: '',
    servings: recipe.servings,
    prepTime: 10,
    cookTime: 20,
    categoryIds: [],
    seasons: ['tutte_stagioni'],
    ingredients: recipe.ingredients.map((ingredient) => ({ ...ingredient, section: null })),
    steps: (recipe.steps ?? ['Unire tutto e cuocere.']).map((description, index) => ({
      id: `step-${index + 1}`,
      order: index + 1,
      description,
      section: null,
      sectionOrder: null,
      duration: null,
    })),
    images: [],
    createdAt: now,
    updatedAt: now,
  });
  return ref.id;
}

/** Monday of the current week as local `YYYY-MM-DD` — the id the planner uses for a week. */
export function mondayOfThisWeek(): string {
  const date = new Date();
  const daysFromMonday = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - daysFromMonday);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Reads a document AS the user, through the Firestore REST API and therefore through
 * the security rules (the Admin SDK bypasses them).
 *
 * @param path - Document path, e.g. `recipes/abc`
 * @returns The HTTP status: 200 when the rules allow the read, 403 when they refuse it
 */
export async function readStatusAs(user: TestUser, path: string): Promise<number> {
  const token = await idTokenFor(user);
  const response = await fetch(
    `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${PROJECT_ID}/databases/(default)/documents/${path}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  return response.status;
}

/**
 * Writes this week's plan for the user with one filled slot: Monday lunch.
 *
 * @returns The plan's document id
 */
export async function seedPlanWithMondayLunch(
  user: TestUser,
  slot: { recipeId: string; recipeTitle: string; servingsPlanned: number }
): Promise<string> {
  const now = Timestamp.now();
  const ref = await db.collection('meal_plans').add({
    userId: user.uid,
    weekStartDate: mondayOfThisWeek(),
    season: 'tutte_stagioni',
    generatedByAI: false,
    activeMealTypes: ['pranzo', 'cena'],
    activeDays: null,
    defaultServingsPlanned: slot.servingsPlanned,
    slots: [
      {
        dayIndex: 0,
        mealType: 'pranzo',
        existingRecipeId: slot.recipeId,
        newRecipe: null,
        recipeTitle: slot.recipeTitle,
        servingsPlanned: slot.servingsPlanned,
        variants: null,
      },
    ],
    shoppingCheckedIds: null,
    shoppingCustomItems: null,
    shoppingPantryIncludedIds: null,
    createdAt: now,
    updatedAt: now,
  });
  return ref.id;
}

/** Writes a pantry entry owned by the user. @returns The new document id */
export async function seedPantryItem(
  user: TestUser,
  item: { name: string; qty: number; unit: string; categoryId: string }
): Promise<string> {
  const now = Timestamp.now();
  const ref = await db.collection('pantry_items').add({
    userId: user.uid,
    ...item,
    position: 'frigo',
    purchased: null,
    expires: null,
    min: 0,
    notes: null,
    createdAt: now,
    updatedAt: now,
  });
  return ref.id;
}
