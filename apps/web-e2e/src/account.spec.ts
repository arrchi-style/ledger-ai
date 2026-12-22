import { expect, test } from '@playwright/test';
import { mockApi, signIn, USER_EMAIL, USER_PASSWORD } from './support/mock-api';

test.describe('privacy and account deletion', () => {
  test.beforeEach(async ({ page }) => {
    await mockApi(page);
  });

  test('the privacy notice opens without signing in, linked from sign-in', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.getByRole('link', { name: 'Privacy' }).click();
    await expect(
      page.getByRole('heading', { name: 'Privacy notice' }),
    ).toBeVisible();
    await expect(page.getByText('Vercel')).toBeVisible();
  });

  test('deletes the account after the password, then says so on sign-in', async ({
    page,
  }) => {
    await signIn(page);
    await page.goto('/account');

    await page.getByRole('button', { name: 'Delete account…' }).click();
    const password = page.getByLabel('Your password, to confirm');
    await password.fill('not the one');
    await page
      .getByRole('button', { name: 'Delete my account and data' })
      .click();
    await expect(page.getByRole('alert')).toHaveText(
      'The password does not match.',
    );

    await password.fill(USER_PASSWORD);
    await page
      .getByRole('button', { name: 'Delete my account and data' })
      .click();
    await expect(page).toHaveURL(/\/login\?deleted=true/);
    await expect(page.getByRole('status')).toContainText(
      'Your account and all its data have been deleted.',
    );
  });

  test('an account with Google linked confirms with the email instead of a forgotten password', async ({
    page,
  }) => {
    await page.route('**/api/auth/account', (route) =>
      route.fulfill({
        json: { email: USER_EMAIL, hasPassword: true, hasProvider: true },
      }),
    );
    let sent: unknown;
    await page.route('**/api/auth/me', (route) => {
      if (route.request().method() !== 'DELETE') return route.fallback();
      sent = route.request().postDataJSON();
      return route.fulfill({ status: 204 });
    });
    await signIn(page);
    await page.goto('/account');

    await page.getByRole('button', { name: 'Delete account…' }).click();
    await page.getByLabel(/Your password, or your email/).fill(USER_EMAIL);
    await page
      .getByRole('button', { name: 'Delete my account and data' })
      .click();

    await expect(page).toHaveURL(/\/login\?deleted=true/);
    expect(sent).toEqual({ password: USER_EMAIL, email: USER_EMAIL });
  });

  test('the demo has no Account page', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: /demo/i }).click();
    await expect(page.getByRole('listitem').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Account' })).toHaveCount(0);
  });
});
