import { expect, test } from '@playwright/test';
import { buildDemoTransactions, toMonthKey } from '@ledger-ai/shared/models';
import { mockApi, signIn } from './support/mock-api';

/** The month the page opens on: the newest one with data. */
const newestMonth = buildDemoTransactions()
  .map((t) => toMonthKey(t.bookedAt))
  .sort()
  .at(-1);

test.describe('cash entries', () => {
  test.beforeEach(async ({ page }) => {
    await mockApi(page);
  });

  test('adds a cash entry to the feed and deletes it again', async ({
    page,
  }) => {
    await signIn(page);
    await page.goto('/transactions');

    await page.getByRole('button', { name: '+ Add cash' }).click();
    const form = page.locator('la-cash-form');
    await expect(form.getByLabel('Amount')).toBeFocused();
    await form.getByLabel('Amount').fill('123,45');
    await form.getByLabel('Day').fill(`${newestMonth}-10`);
    await form.getByLabel('Description').fill('Flower market');
    await form.getByLabel('Category').selectOption('shopping');
    await form.getByRole('button', { name: 'Add' }).click();

    await expect(
      page.getByRole('status').filter({ hasText: 'Cash entry added.' }),
    ).toBeVisible();
    await expect(form).toHaveCount(0);
    const row = page.getByRole('listitem').filter({ hasText: 'Flower market' });
    await expect(row).toContainText('Shopping');

    await page.getByRole('button', { name: 'Edit Flower market' }).click();
    const editor = page.locator('la-transaction-editor');
    await editor.getByRole('button', { name: 'Delete' }).click();
    await editor.getByRole('button', { name: 'Yes, delete' }).click();

    await expect(
      page.getByRole('status').filter({ hasText: 'Entry deleted.' }),
    ).toBeVisible();
    await expect(row).toHaveCount(0);
  });

  test('a bank row has no delete button', async ({ page }) => {
    await signIn(page);
    await page.goto('/transactions');
    await page
      .getByRole('listitem')
      .filter({ hasText: 'Monobank' })
      .first()
      .getByRole('button', { name: /^Edit / })
      .click();
    await expect(
      page.locator('la-transaction-editor').getByRole('button', {
        name: 'Delete',
      }),
    ).toHaveCount(0);
  });

  test('the demo cannot add cash', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: /demo/i }).click();
    await expect(page.getByRole('listitem').first()).toBeVisible();
    await expect(page.getByRole('button', { name: '+ Add cash' })).toHaveCount(
      0,
    );
  });
});
