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

  test('shows amounts in dollars and keeps the choice after a reload', async ({
    page,
  }) => {
    await page.goto('/transactions');
    const currency = page.getByRole('group', { name: 'Currency' });
    const dollars = currency.getByRole('button', { name: '$ USD' });

    await expect(page.getByText(/^\$[\d,]+\.\d\d$/)).toHaveCount(0);
    await dollars.click();
    await expect(dollars).toHaveAttribute('aria-pressed', 'true');
    // The total and the category sums are in dollars now.
    await expect(page.getByText(/^\$[\d,]+\.\d\d$/).first()).toBeVisible();

    await page.reload();
    await expect(dollars).toHaveAttribute('aria-pressed', 'true');
    await currency.getByRole('button', { name: '₴ UAH' }).click();
    await expect(page.getByText(/^\$[\d,]+\.\d\d$/)).toHaveCount(0);
  });

  test('a category in the spending summary filters by it, a second click clears it', async ({
    page,
  }) => {
    await page.goto('/transactions');
    const groceries = page
      .getByRole('list', { name: 'Spending by category' })
      .getByRole('button', { name: /Groceries/ });
    const select = page.getByRole('combobox', { name: 'Category' });

    await groceries.click();
    await expect(groceries).toHaveAttribute('aria-pressed', 'true');
    await expect(select).toHaveValue('groceries');
    await expect(page.getByText('Silpo').first()).toBeVisible();
    await expect(page.getByText('Spotify')).toHaveCount(0);

    await groceries.click();
    await expect(select).toHaveValue('all');
    await expect(page.getByText('Spotify')).toBeVisible();
  });

  test('switches the period from a month to the whole year, with spending per month', async ({
    page,
  }) => {
    await page.goto('/transactions');
    const perMonth = page.getByRole('region', { name: 'Spending per month' });
    await expect(page.getByText('Silpo').first()).toBeVisible();
    await expect(perMonth).toHaveCount(0); // one month: no breakdown

    await page
      .getByRole('combobox', { name: 'Period', exact: true })
      .selectOption('year');

    await expect(
      page.getByRole('combobox', { name: 'Year', exact: true }),
    ).toBeVisible();
    await expect(perMonth.getByRole('listitem')).toHaveCount(12);
    await expect(perMonth.getByText(/^average/)).toBeVisible();
  });

  test('takes a custom range of months', async ({ page }) => {
    await page.goto('/transactions');
    await page
      .getByRole('combobox', { name: 'Period', exact: true })
      .selectOption('custom');

    // Months of the year picked next to them; the seed data covers one year.
    const from = page.getByRole('combobox', {
      name: 'From month',
      exact: true,
    });
    const to = page.getByRole('combobox', { name: 'To month', exact: true });
    const months = await from
      .locator('option')
      .evaluateAll((options) =>
        options.map((o) => (o as HTMLOptionElement).value),
      );
    await from.selectOption(months[0]);
    await to.selectOption(months[1]);

    const perMonth = page.getByRole('region', { name: 'Spending per month' });
    await expect(perMonth.getByRole('listitem')).toHaveCount(2);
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
    // The session is over on the server too: reopening the app does not sign back in.
    await page.goto('/transactions');
    await expect(page).toHaveURL(/\/login\?returnUrl=%2Ftransactions$/);
  });
});
