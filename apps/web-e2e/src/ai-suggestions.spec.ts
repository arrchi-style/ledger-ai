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

    // December has no "Other" spending: the button gets a row of its own.
    const summary = page.locator('la-spending-summary');
    await expect(summary).toContainText('not in this period');
    const button = summary.getByRole('button', {
      name: 'Suggest categories for “Other” with AI',
    });
    await expect(button).toHaveAttribute('title', /Only the names go to Groq/);
    await button.click();

    const panel = page.locator('la-category-suggestions');
    await expect(panel.getByRole('listitem')).toHaveCount(2);
    await panel
      .getByLabel('Category for Haircut', { exact: true })
      .selectOption('health'); // the user knows better than the model
    await panel
      .getByRole('button', { name: 'Accept the category for Haircut' })
      .click();
    await expect(
      panel.getByRole('status').filter({
        hasText: 'Rule saved for “Haircut”. Transactions updated: 1.',
      }),
    ).toBeVisible();

    await panel.getByRole('button', { name: 'Skip Christmas market' }).click();
    await expect(panel).toContainText('Nothing new to check in “Other”.');
    await panel
      .getByRole('button', { name: 'Close the AI suggestions' })
      .click();
    // Nothing left to do: the button gives its place back.
    await expect(summary.locator('button.ai')).toHaveCount(0);
  });

  test('keeps the suggestions over a reload as a badge, without asking again', async ({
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

    const button = page.getByRole('button', {
      name: 'AI suggestions for “Other”: 2 to review',
    });
    await expect(button).toBeVisible();
    await expect(page.locator('la-category-suggestions section')).toHaveCount(
      0,
    );
    await button.click();
    await expect(
      page.locator('la-category-suggestions').getByRole('listitem'),
    ).toHaveCount(2);

    await page.reload();
    await expect(
      page.getByRole('button', {
        name: 'AI suggestions for “Other”: 2 to review',
      }),
    ).toBeVisible();
    expect(asked).toBe(0);
  });

  test('accepts every suggestion at once after a confirmation', async ({
    page,
  }) => {
    await mockApi(page, { ai: 'stored' });
    await signIn(page);
    await page.goto('/transactions');
    await page
      .getByRole('button', { name: 'AI suggestions for “Other”: 2 to review' })
      .click();

    const panel = page.locator('la-category-suggestions');
    await panel.getByRole('button', { name: 'Accept all (2)' }).click();
    await expect(panel).toContainText('Save 2 rules?');
    await panel.getByRole('button', { name: 'Yes, save' }).click();

    await expect(panel.getByRole('status')).toHaveText(
      /Rules saved: 2\. Transactions updated: \d+\./,
    );
    await expect(panel.getByRole('listitem')).toHaveCount(0);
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

      await page
        .getByRole('button', { name: 'Suggest categories for “Other” with AI' })
        .click();
      await expect(
        page.locator('la-category-suggestions').getByRole('status'),
      ).toHaveText(text);
    });
  }

  test('the privacy notice names the provider before anyone signs in', async ({
    page,
  }) => {
    await mockApi(page, { ai: 'ok' });
    await page.goto('/privacy');
    await expect(page.locator('article')).toContainText('sent to Groq (USA)');
  });

  test('is not shown when the feature is off', async ({ page }) => {
    await mockApi(page);
    await signIn(page);
    await page.goto('/transactions');
    await expect(page.locator('la-spending-summary')).toContainText('Spent');
    await expect(page.locator('button.ai')).toHaveCount(0);
  });
});
