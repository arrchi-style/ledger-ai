import { expect, test } from '@playwright/test';
import { DEMO_EMAIL, DEMO_PASSWORD, mockApi, signIn } from './support/mock-api';

test('sends a guest to sign in and back to the page they asked for', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/transactions');
  await expect(page).toHaveURL(/\/login\?returnUrl=%2Ftransactions$/);

  await page.getByLabel('Email').fill(DEMO_EMAIL);
  await page.getByLabel('Password').fill('wrong-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Wrong email or password.');

  await page.getByLabel('Password').fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(page.getByText('Silpo').first()).toBeVisible();
});

test('an expired session returns the user to sign in with a note', async ({
  page,
}) => {
  await mockApi(page, { sessionExpired: true });
  await signIn(page);
  await page.goto('/transactions');

  await expect(page).toHaveURL(/\/login\?.*expired=true/);
  await expect(page.getByText('Your session has expired')).toBeVisible();
});
