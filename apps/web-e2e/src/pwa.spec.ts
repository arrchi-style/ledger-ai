import { expect, test } from '@playwright/test';

// Installable app (PWA): what a phone needs to put Ledger AI on the home screen.
test.describe('Install to the home screen', () => {
  test('the page links a manifest and an iOS icon', async ({ page }) => {
    await page.goto('/login');
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
      'href',
      '/manifest.webmanifest',
    );
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
      'href',
      '/icons/apple-touch-icon.png',
    );
  });

  test('the manifest makes the app installable, with icons that load', async ({
    request,
  }) => {
    const response = await request.get('/manifest.webmanifest');
    expect(response.ok()).toBe(true);
    const manifest = await response.json();

    expect(manifest).toMatchObject({
      name: 'Ledger AI',
      start_url: '/',
      display: 'standalone',
    });
    const sizes = manifest.icons.map((icon: { sizes: string }) => icon.sizes);
    expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
    expect(
      manifest.icons.some(
        (icon: { purpose?: string }) => icon.purpose === 'maskable',
      ),
    ).toBe(true);

    for (const src of [
      ...manifest.icons.map((icon: { src: string }) => icon.src),
      '/icons/apple-touch-icon.png',
    ]) {
      const icon = await request.get(src);
      expect(icon.ok(), src).toBe(true);
      expect(icon.headers()['content-type']).toBe('image/png');
    }
  });

  test.describe('the Install app button', () => {
    test('opens the browser install dialog where the browser offers one', async ({
      page,
    }) => {
      await page.goto('/login');
      const button = page.getByRole('button', { name: 'Install app' });
      await expect(button).toBeHidden();

      // what Chrome fires once the app is installable (a dev server has no service worker)
      await page.evaluate(() => {
        const event = new Event('beforeinstallprompt', { cancelable: true });
        Object.assign(event, {
          prompt: async () => {
            (window as unknown as { prompted: boolean }).prompted = true;
          },
          userChoice: Promise.resolve({ outcome: 'accepted' }),
        });
        window.dispatchEvent(event);
      });
      await button.click();
      await expect
        .poll(() =>
          page.evaluate(
            () => (window as unknown as { prompted?: boolean }).prompted,
          ),
        )
        .toBe(true);
      await expect(button).toBeHidden();
    });

    test('explains Share → Add to Home Screen in iPhone Safari', async ({
      page,
    }) => {
      await page.addInitScript(() =>
        Object.defineProperty(navigator, 'standalone', { value: false }),
      );
      await page.goto('/login');
      await page.getByRole('button', { name: 'Install app' }).click();
      const help = page.getByRole('dialog', { name: 'Install Ledger AI' });
      await expect(help).toBeVisible();
      await expect(help).toContainText('Add to Home Screen');
      await help.getByRole('button', { name: 'OK' }).click();
      await expect(help).toBeHidden();
    });
  });
});
