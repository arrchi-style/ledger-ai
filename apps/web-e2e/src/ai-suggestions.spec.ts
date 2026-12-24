import { expect, test } from '@playwright/test';
import { mockApi, signIn } from './support/mock-api';

// The API is mocked (page.route): no model is called, the answers are fixed and free.
test.describe('AI category suggestions', () => {
  test('suggests, lets the user change one, saves it as a rule and skips another', async ({
    page,
  }) => {
    await mockApi(page, { ai: 'ok' });
    await signIn(page);
    await page.goto('/transactions');

    const card = page.locator('la-category-suggestions');
    await expect(card).toContainText('Only the names go to Groq');
    await card.getByRole('button', { name: 'Suggest categories' }).click();

    await expect(card.getByRole('listitem')).toHaveCount(2);
    await card
      .getByLabel('Category for Haircut', { exact: true })
      .selectOption('health'); // the user knows better than the model
    await card
      .getByRole('button', { name: 'Accept the category for Haircut' })
      .click();
    await expect(
      card.getByRole('status').filter({
        hasText: 'Rule saved for “Haircut”. Transactions updated: 1.',
      }),
    ).toBeVisible();

    await card.getByRole('button', { name: 'Skip Christmas market' }).click();
    await expect(card.getByRole('listitem')).toHaveCount(0);
    // Every name has an answer now: nothing to ask about, no button to spend a request.
    await expect(card).toContainText('Nothing new to check in “Other”.');
  });

  test('keeps the suggestions over a reload, folded, without asking again', async ({
    page,
  }) => {
    await mockApi(page, { ai: 'stored' });
    let asked = 0;
    page.on('request', (r) => {
      if (
        r.method() === 'POST' &&
        r.url().endsWith('/categorization/suggestions')
      )
        asked++;
    });
    await signIn(page);
    await page.goto('/transactions');

    const card = page.locator('la-category-suggestions');
    const summary = card.getByText('Suggestions to review: 2');
    await expect(summary).toBeVisible();
    await expect(card.getByRole('listitem').first()).toBeHidden(); // folded
    await summary.click();
    await expect(card.getByRole('listitem')).toHaveCount(2);

    await page.reload();
    await expect(card.getByText('Suggestions to review: 2')).toBeVisible();
    expect(asked).toBe(0);
  });

  for (const [ai, text] of [
    ['limit', "Today's AI suggestions are used up. Try again tomorrow."],
    [
      'unavailable',
      'AI suggestions are temporarily unavailable. Try again later.',
    ],
  ] as const) {
    test(`explains a refusal (${ai})`, async ({ page }) => {
      await mockApi(page, { ai });
      await signIn(page);
      await page.goto('/transactions');

      const card = page.locator('la-category-suggestions');
      await card.getByRole('button', { name: 'Suggest categories' }).click();
      await expect(card.getByRole('status')).toHaveText(text);
    });
  }

  test('is not shown when the feature is off', async ({ page }) => {
    await mockApi(page);
    await signIn(page);
    await page.goto('/transactions');
    await expect(page.getByRole('listitem').first()).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Suggest categories' }),
    ).toHaveCount(0);
  });
});
