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
    await expect(page.locator('h1')).toHaveText('Import statements');

    // Read as soon as it is picked: no Preview button.
    await page.getByLabel('Statements (CSV)').setInputFiles(statement);

    await expect(
      page.getByText(/New: 1 · already imported: 1 · errors: 0/),
    ).toBeVisible();
    await page.getByText('Show 2 rows').click();
    await expect(
      page.getByRole('row', { name: /Warung Makan Sari/ }),
    ).toBeVisible();
    await expect(
      page.getByRole('row', { name: /already imported/ }),
    ).toHaveCount(1);

    await page.getByRole('button', { name: 'Import 1 new row' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Imported 1 row.' }),
    ).toBeVisible();

    await page.getByRole('link', { name: 'View transactions' }).click();
    await expect(page).toHaveURL(/\/transactions$/);
  });

  test('imports several statements picked at once', async ({ page }) => {
    await page.goto('/import');
    await page.getByLabel('Statements (CSV)').setInputFiles([
      { ...statement, name: 'monobank.csv' },
      { ...statement, name: 'wise-usd.csv' },
    ]);

    await expect(
      page.getByRole('listitem', { name: 'monobank.csv' }),
    ).toContainText('Monobank statement');
    await expect(
      page.getByRole('listitem', { name: 'wise-usd.csv' }),
    ).toContainText('New: 1');

    await page
      .getByRole('button', { name: 'Import 2 new rows from 2 files' })
      .click();
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: /Imported 2 rows\s*from\s*2 files/ }),
    ).toBeVisible();
    await expect(page.getByText('✓ Imported 1 row')).toHaveCount(2);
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
