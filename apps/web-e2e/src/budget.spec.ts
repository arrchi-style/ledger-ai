import { expect, test } from '@playwright/test';
import { mockApi, signIn } from './support/mock-api';

test.describe('monthly budget', () => {
  test.beforeEach(async ({ page }) => {
    await mockApi(page);
  });

  test('sets a budget, sees what is left, and a warning once over it', async ({
    page,
  }) => {
    await signIn(page);
    await page.goto('/transactions');
    const card = page.locator('la-budget-card');
    await expect(card).toContainText('No budget for');

    await card.getByRole('button', { name: 'Set a budget' }).click();
    await card.getByLabel('Budget per month').fill('1000000');
    await card.getByRole('button', { name: /^Save from/ }).click();
    await expect(card).toContainText('left');
    await expect(card.getByRole('status')).toHaveText('');

    await card.getByRole('button', { name: 'Change' }).click();
    await card.getByLabel('Budget per month').fill('1');
    await card.getByRole('button', { name: /^Save from/ }).click();
    await expect(card).toContainText('over budget');
    await expect(card.getByRole('status')).toContainText(
      'Over the budget for this month.',
    );

    // A category filter: the sums are only part of the month.
    await page
      .locator('la-spending-summary')
      .getByRole('button')
      .first()
      .click();
    await expect(card).toContainText('The budget is for all spending');

    await card.getByRole('button', { name: 'Change' }).click();
    await card.getByRole('button', { name: /^Remove the budget/ }).click();
    await expect(card).toContainText('No budget for');
  });

  test('the demo sees the card but cannot set a budget', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: /demo/i }).click();
    const card = page.locator('la-budget-card');
    await expect(card).toContainText('No budget for');
    await expect(card.getByRole('button')).toHaveCount(0);
  });
});
