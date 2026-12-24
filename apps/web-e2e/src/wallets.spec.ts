import { expect, test } from '@playwright/test';
import { type MockApi, mockApi, signIn } from './support/mock-api';

// Synthetic statements: the mock answers with a fixed preview, whatever the file holds.
const statement = (name: string) => ({
  name,
  mimeType: 'text/csv',
  buffer: Buffer.from(
    '"Date and time","Description"\n"14.11.2026 19:42:10","Warung"\n',
  ),
});

const BLACK = { id: 'wallet-black', name: 'Mono Black' };
const WHITE = { id: 'wallet-white', name: 'Mono White' };

test.describe('wallets', () => {
  let api: MockApi;

  test.beforeEach(async ({ page }) => {
    api = await mockApi(page, { wallets: [BLACK, WHITE] });
    await signIn(page);
  });

  test('two UAH statements at once: the second gets the other card', async ({
    page,
  }) => {
    await page.goto('/import');
    await page
      .getByLabel('Statements (CSV)')
      .setInputFiles([statement('black-nov.csv'), statement('white-nov.csv')]);

    const black = page.getByRole('listitem', { name: 'black-nov.csv' });
    const white = page.getByRole('listitem', { name: 'white-nov.csv' });
    await expect(black.getByLabel('Wallet')).toHaveValue(BLACK.id);
    await expect(black).toContainText("Its balances continue this wallet's.");
    await expect(white.getByLabel('Wallet')).toHaveValue(WHITE.id);

    // Picking white for the first moves the second to black.
    await black.getByLabel('Wallet').selectOption({ label: 'Mono White' });
    await expect(white.getByLabel('Wallet')).toHaveValue(BLACK.id);

    await page
      .getByRole('button', { name: 'Import 2 new rows from 2 files' })
      .click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Imported 2 rows' }),
    ).toBeVisible();
    expect(api.committedWallets).toEqual([WHITE.id, BLACK.id]);
  });

  test('a statement nobody can tell waits for a wallet, a new one included', async ({
    page,
  }) => {
    await page.goto('/import');
    await page
      .getByLabel('Statements (CSV)')
      .setInputFiles(statement('statement.csv'));
    await page
      .getByLabel('Statements (CSV)')
      .setInputFiles(statement('second.csv'));

    const importButton = page.getByRole('button', { name: /^Import/ });
    await expect(importButton).toBeDisabled();
    await expect(
      page.getByText('Pick a wallet for each Monobank statement'),
    ).toBeVisible();

    const first = page.getByRole('listitem', { name: 'statement.csv' });
    await first.getByLabel('Wallet').selectOption({ label: '+ New wallet…' });
    await first.getByLabel('Wallet').fill('Mono Black');
    await first.getByRole('button', { name: 'Create' }).click();
    await expect(first).toContainText(
      'You already have a wallet with this name.',
    );

    await first.getByLabel('Wallet').selectOption({ label: '+ New wallet…' });
    await first.getByLabel('Wallet').fill('Mono Iron');
    await first.getByRole('button', { name: 'Create' }).click();
    await expect(first.getByLabel('Wallet')).toHaveValue('wallet-3');

    const second = page.getByRole('listitem', { name: 'second.csv' });
    await second.getByLabel('Wallet').selectOption({ label: 'Mono White' });
    await expect(importButton).toBeEnabled();
  });

  test('shows the wallet of each row and narrows the feed to one', async ({
    page,
  }) => {
    await page.goto('/transactions');
    const list = page.locator('la-transaction-list');
    await expect(list.getByText('Mono Black ·').first()).toBeVisible();

    const chips = page.getByRole('group', { name: 'Wallets' });
    await chips.getByRole('button', { name: 'Mono White' }).click();
    await expect(
      chips.getByRole('button', { name: 'Mono White' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(
      page.getByText('No transactions match the filter.'),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Reset' }).click();
    await expect(list.getByText('Mono Black ·').first()).toBeVisible();
  });
});
