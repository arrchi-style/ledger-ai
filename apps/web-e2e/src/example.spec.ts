import { expect, test } from '@playwright/test';

test('shows the transactions page with demo data', async ({ page }) => {
  await page.goto('/');

  await expect(page).toHaveURL(/\/transactions$/);
  await expect(page.locator('h1')).toHaveText('Transactions');
  await expect(page.getByText('Silpo').first()).toBeVisible();
});

test('filters by source', async ({ page }) => {
  await page.goto('/transactions');

  await page.getByRole('button', { name: 'Wise' }).click();

  await expect(page.getByText('Spotify')).toBeVisible();
  await expect(page.getByText('Silpo')).toHaveCount(0);
});

test('suggests merchants while typing in search', async ({ page }) => {
  await page.goto('/transactions');

  // with a datalist attached, the search input's role is combobox, not searchbox
  await page.getByRole('combobox', { name: 'Search' }).pressSequentially('sil');

  await expect(page.locator('#merchant-suggestions option[value="Silpo"]')).toHaveCount(1);
  await expect(page.locator('#merchant-suggestions option')).toHaveCount(1);
});
