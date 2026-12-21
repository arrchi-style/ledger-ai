import { expect, test } from '@playwright/test';
import { mockApi, signIn } from './support/mock-api';

test.describe('editing transactions', () => {
  test.beforeEach(async ({ page }) => {
    await mockApi(page);
  });

  test('re-categorizes every row with one description through a rule', async ({
    page,
  }) => {
    await signIn(page);
    await page.goto('/transactions');

    const uklon = page.getByRole('listitem').filter({ hasText: 'Uklon' });
    await page.getByRole('button', { name: 'Edit Uklon' }).first().click();

    // The editor opens focused on the category.
    const editor = page.locator('la-transaction-editor');
    const category = editor.getByLabel('Category');
    await expect(category).toBeFocused();
    await category.selectOption('travel');
    await editor.getByLabel(/Apply to all 2 with this description/).check();
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect(
      page
        .getByRole('status')
        .filter({ hasText: 'Rule saved. Transactions updated: 2.' }),
    ).toBeVisible();
    await expect(uklon.first()).toContainText('Travel');
    await expect(editor).toHaveCount(0);
  });

  test('the demo has no edit buttons', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: /demo/i }).click();
    await expect(page.getByRole('listitem').first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^Edit / })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Rules' })).toHaveCount(0);
  });
});
