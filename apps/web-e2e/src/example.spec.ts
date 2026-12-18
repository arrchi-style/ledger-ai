import { expect, test } from '@playwright/test';
import { mockApi, signIn } from './support/mock-api';

test.describe('signed in', () => {
  test.beforeEach(async ({ page }) => {
    await mockApi(page);
    await signIn(page);
  });

  test('shows the transactions page with data from the API', async ({
    page,
  }) => {
    await page.goto('/');

    await expect(page).toHaveURL(/\/transactions$/);
    await expect(page.locator('h1')).toHaveText('Transactions');
    await expect(page.getByText('Silpo').first()).toBeVisible();
  });

  test('filters by source', async ({ page }) => {
    await page.goto('/transactions');

    await page.getByRole('button', { name: 'Wise', exact: true }).click();

    await expect(page.getByText('Spotify')).toBeVisible();
    await expect(page.getByText('Silpo')).toHaveCount(0);
  });

  test('suggests merchants while typing in search', async ({ page }) => {
    await page.goto('/transactions');

    // with a datalist attached, the search input's role is combobox, not searchbox
    await page
      .getByRole('combobox', { name: 'Search' })
      .pressSequentially('sil');

    await expect(
      page.locator('#merchant-suggestions option[value="Silpo"]'),
    ).toHaveCount(1);
    await expect(page.locator('#merchant-suggestions option')).toHaveCount(1);
  });

  test('signs out', async ({ page }) => {
    await page.goto('/transactions');
    await page.getByRole('button', { name: 'Sign out' }).click();

    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
    // Not another page.goto here: signIn()'s init script would put the token back on load.
    expect(
      await page.evaluate(() => sessionStorage.getItem('la.accessToken')),
    ).toBeNull();
  });
});
