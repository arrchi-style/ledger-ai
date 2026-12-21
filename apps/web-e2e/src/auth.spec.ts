import { expect, test } from '@playwright/test';
import {
  USER_EMAIL,
  USER_PASSWORD,
  VERIFY_TOKEN,
  fakeJwt,
  mockApi,
  signIn,
} from './support/mock-api';

test('sends a guest to sign in and back to the page they asked for', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/transactions');
  await expect(page).toHaveURL(/\/login\?returnUrl=%2Ftransactions$/);

  await page.getByLabel('Email').fill(USER_EMAIL);
  await page.getByLabel('Password').fill('wrong-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Wrong email or password.');

  await page.getByLabel('Password').fill(USER_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(page.getByText('Silpo').first()).toBeVisible();
});

test('stays signed in when the app is closed and opened again', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/login');
  await page.getByLabel('Email').fill(USER_EMAIL);
  await page.getByLabel('Password').fill(USER_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/transactions$/);

  // A new load drops everything in memory, as an iPhone does to a closed home screen app.
  await page.goto('/rules');

  await expect(page).toHaveURL(/\/rules$/);
  expect(await page.evaluate(() => Object.keys(sessionStorage).length)).toBe(0);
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

test('the demo opens with one click, read-only, without Import', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/login');

  await page.getByRole('button', { name: 'Try the demo' }).click();

  await expect(page).toHaveURL(/\/transactions$/);
  await expect(page.getByRole('note')).toContainText('read-only');
  await expect(page.getByRole('link', { name: 'Import' })).toHaveCount(0);

  // Typing the address does not help either: the guard sends the demo back to the feed.
  await page.goto('/import');
  await expect(page).toHaveURL(/\/transactions$/);
});

test('a new user signs up, confirms the email from the link, and starts at Import', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/login');
  await page.getByRole('link', { name: 'Create one' }).click();
  // The register page is lazy: until it renders, the login form (with its own Email) is still on screen.
  await expect(
    page.getByRole('heading', { name: 'Create an account' }),
  ).toBeVisible();

  await page.getByLabel('Email').fill(USER_EMAIL);
  await page.getByLabel('Password (at least').fill(USER_PASSWORD);
  await page.getByLabel('Repeat password').fill(USER_PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(
    page.getByRole('heading', { name: 'Check your email' }),
  ).toBeVisible();
  await expect(page.getByText(USER_EMAIL)).toBeVisible();

  // The link from the mail.
  await page.goto(`/verify-email#token=${VERIFY_TOKEN}`);
  await expect(page).toHaveURL(/\/import$/);
  await expect(page.getByRole('link', { name: 'Import' })).toBeVisible();
});

test('an expired confirmation link offers a new one', async ({ page }) => {
  await mockApi(page);
  await page.goto('/verify-email#token=expired');

  await expect(page.getByRole('alert')).toContainText('invalid or has expired');
  await expect(page).toHaveURL(/\/verify-email$/); // the token is gone from the address bar
  await page.getByLabel('Email').fill(USER_EMAIL);
  await page.getByRole('button', { name: 'Send the link again' }).click();
  await expect(page.getByRole('status')).toContainText('Sent.');
});

test('GitHub: the button starts the redirect, and the way back signs in or explains', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/login');
  await expect(
    page.getByRole('link', { name: 'Continue with GitHub' }),
  ).toHaveAttribute('href', '/api/auth/github/start?locale=en');

  // What the API sends the browser back to when GitHub refused.
  await page.goto('/login/callback#error=cancelled');
  await expect(page.getByRole('alert')).toHaveText('Sign-in was cancelled.');
  await expect(page).toHaveURL(/\/login\/callback$/);

  // ...and when it worked. A real return is a full page load: a hash-only change would not be.
  await page.goto('about:blank');
  await page.goto(`/login/callback#token=${fakeJwt()}`);
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(page.getByText('Silpo').first()).toBeVisible();
});
