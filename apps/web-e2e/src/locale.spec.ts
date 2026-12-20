import { expect, test, type Page } from '@playwright/test';
import { mockApi, signIn } from './support/mock-api';

// Ukrainian is a bundle of its own under /uk/, built only by the production build (CI serves it);
// `nx serve` runs one unlocalized bundle, so there these tests have nothing to open.
async function skipWithoutLocalizedBuild(page: Page) {
  await page.goto('/uk/');
  const lang = await page.locator('html').getAttribute('lang');
  // eslint-disable-next-line playwright/no-skipped-test -- a dev server has no /uk/ bundle
  test.skip(lang !== 'uk', 'needs the localized production build');
}

test.describe('Ukrainian and English', () => {
  test.beforeEach(async ({ page }) => {
    await mockApi(page);
    await signIn(page);
  });

  test('shows the feed in Ukrainian and switches to English, saving the choice', async ({
    page,
  }) => {
    await skipWithoutLocalizedBuild(page);

    await expect(page).toHaveURL(/\/uk\/transactions$/);
    await expect(page.locator('h1')).toHaveText('Транзакції');
    await expect(page.getByText('Витрачено')).toBeVisible();
    await expect(page.getByRole('button', { name: /Продукти/ })).toBeVisible();

    const saved = page.waitForRequest(
      (r) => r.url().endsWith('/api/auth/me') && r.method() === 'PATCH',
    );
    await page.getByRole('link', { name: 'English' }).click();

    expect((await saved).postDataJSON()).toEqual({ locale: 'en' });
    await expect(page).toHaveURL(/\/transactions$/);
    await expect(page).not.toHaveURL(/\/uk\//);
    await expect(page.locator('h1')).toHaveText('Transactions');
  });
});

test.describe('first visit from a Ukrainian browser', () => {
  test.use({ locale: 'uk-UA' });

  test('opens the Ukrainian bundle', async ({ page }) => {
    await mockApi(page);
    await signIn(page);
    await skipWithoutLocalizedBuild(page);

    await page.goto('/');

    await expect(page).toHaveURL(/\/uk\//);
    await expect(page.locator('h1')).toHaveText('Транзакції');
  });
});
