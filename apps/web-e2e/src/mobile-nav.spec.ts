import { expect, test, type Page } from '@playwright/test';
import { fakeJwt, mockApi } from './support/mock-api';

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };
const NAME = 'Ann Lee';
const EMAIL = 'ann@example.com';

/** The page scroll lock. Released on the dialog's close event, a task after it hides: polled. */
const bodyOverflow = (page: Page) =>
  page.evaluate(() => document.body.style.overflow);

/** Signed in before the app boots, as an account with a name from a sign-in provider. */
async function signInAs(page: Page, claims: Record<string, unknown>) {
  await page.addInitScript(
    (token) => sessionStorage.setItem('la.accessToken', token),
    fakeJwt(900, claims),
  );
}

test.describe('on a phone', () => {
  test.use({ viewport: PHONE });

  test.beforeEach(async ({ page }) => {
    await mockApi(page);
  });

  test('the navigation is behind the menu button, and Esc brings the focus back to it', async ({
    page,
  }) => {
    await signInAs(page, { email: EMAIL, name: NAME });
    await page.goto('/transactions');

    const menu = page.getByRole('button', { name: 'Menu', exact: true });
    await expect(menu).toBeVisible();
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();

    await menu.click();
    const drawer = page.getByRole('dialog', { name: 'Menu' });
    await expect(drawer).toBeVisible();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    const nav = drawer.getByRole('navigation', { name: 'Main' });
    for (const name of ['Transactions', 'Import', 'Rules'])
      await expect(nav.getByRole('link', { name })).toBeVisible();
    await expect(nav.getByText(NAME)).toBeVisible();
    await expect(nav.getByText(EMAIL)).toBeVisible();
    await expect(nav.getByRole('button', { name: 'Sign out' })).toBeVisible();
    await expect.poll(() => bodyOverflow(page)).toBe('hidden');

    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(menu).toBeFocused();
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(() => bodyOverflow(page)).toBe('');
  });

  test('a section link navigates and closes the drawer', async ({ page }) => {
    await signInAs(page, { email: EMAIL });
    await page.goto('/transactions');
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: 'Menu' });
    await drawer.getByRole('link', { name: 'Rules' }).click();

    await expect(page).toHaveURL(/\/rules$/);
    await expect(drawer).toBeHidden();
    await expect.poll(() => bodyOverflow(page)).toBe('');
  });

  test('a click on the backdrop closes it, a click inside does not', async ({
    page,
  }) => {
    await signInAs(page, { email: EMAIL, name: NAME });
    await page.goto('/transactions');
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: 'Menu' });

    await drawer.getByText(EMAIL).click();
    await expect(drawer).toBeVisible();

    // the drawer is on the right: the left edge of the screen is backdrop
    await page.mouse.click(10, PHONE.height / 2);
    await expect(drawer).toBeHidden();
  });

  test('the demo account gets no Import or Rules in the drawer', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: /demo/i }).click();
    await expect(page).toHaveURL(/\/transactions$/);

    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    const nav = page
      .getByRole('dialog', { name: 'Menu' })
      .getByRole('navigation', { name: 'Main' });
    await expect(nav.getByRole('link', { name: 'Transactions' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Import' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Rules' })).toHaveCount(0);
  });

  test('growing past the breakpoint closes it and puts the focus in the header navigation', async ({
    page,
  }) => {
    await signInAs(page, { email: EMAIL });
    await page.goto('/transactions');
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: 'Menu' });
    await expect(drawer).toBeVisible();

    await page.setViewportSize(DESKTOP);
    await expect(drawer).toBeHidden();
    const nav = page.getByRole('navigation', { name: 'Main' });
    await expect(nav).toBeVisible();
    // the menu button is hidden now: the focus goes to the current section, not to <body>
    await expect(nav.getByRole('link', { name: 'Transactions' })).toBeFocused();
    await expect.poll(() => bodyOverflow(page)).toBe('');
  });

  test('slides in only without reduced motion', async ({ page }) => {
    await signInAs(page, { email: EMAIL });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/transactions');
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    const animation = await page
      .getByRole('dialog', { name: 'Menu' })
      .evaluate((d) => getComputedStyle(d).animationName);
    expect(animation).toBe('none');
  });

  test('a guest gets no menu button', async ({ page }) => {
    await page.goto('/login');
    await expect(
      page.getByRole('button', { name: 'Menu', exact: true }),
    ).toHaveCount(0);
  });
});

test.describe('on a desktop', () => {
  test.use({ viewport: DESKTOP });

  test('the header keeps the whole navigation and has no menu button', async ({
    page,
  }) => {
    await mockApi(page);
    await signInAs(page, { email: EMAIL, name: NAME });
    await page.goto('/transactions');

    const nav = page.getByRole('navigation', { name: 'Main' });
    for (const name of ['Transactions', 'Import', 'Rules'])
      await expect(nav.getByRole('link', { name })).toBeVisible();
    await expect(nav.getByText(NAME)).toHaveAttribute('title', EMAIL);
    await expect(nav.getByRole('button', { name: 'Sign out' })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Menu', exact: true }),
    ).toBeHidden();
    await expect(page.getByRole('dialog')).toBeHidden();
  });
});
