import { expect, test } from '@playwright/test';
import { mockApi, signIn } from './support/mock-api';

// Synthetic statement: the mock API answers with a fixed preview, the browser only uploads it.
const statement = {
  name: 'statement.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(
    '"Date and time","Description"\n"14.11.2026 19:42:10","Warung"\n',
  ),
};

test.describe('statement import', () => {
  test.beforeEach(async ({ page }) => {
    await mockApi(page);
    await signIn(page);
  });

  test('previews a statement, imports the new rows, then opens the feed', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Import' }).click();
    await expect(page.locator('h1')).toHaveText('Import a statement');

    await page.getByLabel('Statement (CSV)').setInputFiles(statement);
    await page.getByRole('button', { name: 'Preview' }).click();

    await expect(
      page.getByText(/1 new · 1 already imported · 0 errors/),
    ).toBeVisible();
    await expect(
      page.getByRole('row', { name: /Warung Makan Sari/ }),
    ).toBeVisible();
    await expect(
      page.getByRole('row', { name: /already imported/ }),
    ).toHaveCount(1);

    await page.getByRole('button', { name: 'Import 1 new row' }).click();
    await expect(page.getByRole('status')).toContainText('Imported 1 row.');

    await page.getByRole('link', { name: 'View transactions' }).click();
    await expect(page).toHaveURL(/\/transactions$/);
  });
});

test.describe('original amount', () => {
  test.beforeEach(async ({ page }) => {
    await mockApi(page);
    await signIn(page);
  });

  test('appears as a tooltip on keyboard focus', async ({ page }) => {
    await page.goto('/transactions');
    // Spotify is charged in EUR on the Wise card in the demo data.
    const row = page
      .getByRole('listitem')
      .filter({ hasText: 'Spotify' })
      .first();
    const amount = row.locator('.has-original');
    const tooltip = row.getByRole('tooltip');

    await expect(tooltip).toHaveCSS('opacity', '0');
    await amount.focus();
    await expect(tooltip).toHaveCSS('opacity', '1');
    await expect(amount).toHaveAccessibleDescription(/€|EUR/);
  });
});
