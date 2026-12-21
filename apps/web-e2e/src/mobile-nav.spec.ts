import { expect, test, type Page } from '@playwright/test';
import { fakeJwt, mockApi } from './support/mock-api';

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };
const NAME = 'Ann Lee';
const EMAIL = 'ann@example.com';

/** The page scroll lock. Released on the dialog's close event, a task after it hides: polled. */
const bodyOverflow = (page: Page) =>
  page.evaluate(() => document.body.style.overflow);

/**
 * A finger dragged along `xs` at height `y`, 16 ms per step: real touch events (Chromium's
 * DevTools protocol), so the browser's own touch-action and pointer events are in play.
 */
async function drag(page: Page, y: number, xs: readonly number[]) {
  const cdp = await page.context().newCDPSession(page);
  const at = (x: number) => [{ x, y, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: at(xs[0]),
  });
  for (const x of xs.slice(1)) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: at(x),
    });
    // the pace of a real finger: without it every drag would be a flick
    // eslint-disable-next-line playwright/no-wait-for-timeout
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
}

const steps = (from: number, to: number, n = 12) =>
  Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);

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

  test.describe('with a touch screen', () => {
    test.use({ hasTouch: true });

    test('a tap on the backdrop closes it and goes no further', async ({
      page,
    }) => {
      await signInAs(page, { email: EMAIL });
      await page.goto('/transactions');
      await page.getByRole('button', { name: 'Menu', exact: true }).tap();
      const drawer = page.getByRole('dialog', { name: 'Menu' });
      await expect(drawer).toBeVisible();

      await page.touchscreen.tap(10, PHONE.height / 2);
      await expect(drawer).toBeHidden();
      await expect(page).toHaveURL(/\/transactions$/);
      await expect.poll(() => bodyOverflow(page)).toBe('');
    });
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

  test('a swipe to the left along the header opens it, one to the right closes it', async ({
    page,
    browserName,
  }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- the touch input is Chromium's protocol
    test.skip(
      browserName !== 'chromium',
      'touch input through the Chromium DevTools protocol',
    );
    await signInAs(page, { email: EMAIL });
    await page.goto('/transactions');
    const menu = page.getByRole('button', { name: 'Menu', exact: true });
    const drawer = page.getByRole('dialog', { name: 'Menu' });
    await expect(menu).toBeVisible();

    // a short drag is not enough
    await drag(page, 30, steps(300, 270, 3));
    await expect(drawer).toBeHidden();

    await drag(page, 30, steps(320, 160));
    await expect(drawer).toBeVisible();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');

    // a short drag to the right: the panel slides back and stays
    await drag(page, 400, steps(200, 240, 4));
    await expect(drawer).toBeVisible();
    await expect(drawer).not.toHaveClass(/dragging/);

    // over a link: closes, and the link is not followed
    const link = drawer.getByRole('link', { name: 'Rules' });
    const box = (await link.boundingBox()) as NonNullable<
      Awaited<ReturnType<typeof link.boundingBox>>
    >;
    const y = box.y + box.height / 2;
    await drag(page, y, steps(box.x + 10, box.x + 200));
    await expect(drawer).toBeHidden();
    await expect(page).toHaveURL(/\/transactions$/);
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
