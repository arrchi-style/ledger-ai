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
});
