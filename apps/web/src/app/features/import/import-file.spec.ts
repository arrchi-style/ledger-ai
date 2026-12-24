import type {
  ImportPreview,
  ImportResult,
  ImportWallet,
  Wallet,
} from '@ledger-ai/shared/models';
import {
  fileKey,
  fillWallets,
  hasWorkToDo,
  importErrorOf,
  missingWallet,
  needsTimeZone,
  previewOf,
  resultOf,
  unreadableMessageOf,
  type FileItem,
  type FileState,
} from './import-file';

const preview = (source: ImportPreview['source']): ImportPreview => ({
  source,
  rows: [],
  errors: [],
  newCount: 1,
  duplicateCount: 0,
});
const result: ImportResult = { inserted: 1, duplicates: 0, errors: [] };
const item = (state: FileState): FileItem => ({
  id: 1,
  file: new File(['csv'], 'a.csv'),
  utcOffset: 480,
  state,
  walletId: null,
  walletChosen: false,
});

describe('fileKey', () => {
  it('is the same for the same file picked twice and differs for another', () => {
    const a = new File(['csv'], 'a.csv', { lastModified: 1 });
    expect(fileKey(a)).toBe(
      fileKey(new File(['csv'], 'a.csv', { lastModified: 1 })),
    );
    expect(fileKey(a)).not.toBe(
      fileKey(new File(['csv'], 'a.csv', { lastModified: 2 })),
    );
  });
});

describe('file state readers', () => {
  it('give nothing while the file is being read', () => {
    const reading = item({ kind: 'reading' });
    expect(previewOf(reading)).toBeNull();
    expect(resultOf(reading)).toBeNull();
    expect(importErrorOf(reading)).toBeNull();
    expect(unreadableMessageOf(reading)).toBeNull();
    expect(needsTimeZone(reading)).toBe(false);
  });

  it('give the reason a file could not be read', () => {
    const unreadable = item({ kind: 'unreadable', message: 'Not a CSV' });
    expect(unreadableMessageOf(unreadable)).toBe('Not a CSV');
    expect(previewOf(unreadable)).toBeNull();
  });

  it('give the preview from every state that has one', () => {
    const p = preview('wise');
    expect(previewOf(item({ kind: 'ready', preview: p }))).toBe(p);
    expect(previewOf(item({ kind: 'importing', preview: p }))).toBe(p);
    expect(previewOf(item({ kind: 'imported', preview: p, result }))).toBe(p);
  });

  it('give the result only once imported, and the error only of a failed import', () => {
    const p = preview('wise');
    expect(resultOf(item({ kind: 'imported', preview: p, result }))).toBe(
      result,
    );
    expect(resultOf(item({ kind: 'ready', preview: p }))).toBeNull();
    expect(importErrorOf(item({ kind: 'ready', preview: p }))).toBeNull();
    expect(
      importErrorOf(item({ kind: 'ready', preview: p, error: 'Offline' })),
    ).toBe('Offline');
  });

  it('ask for a time zone only for statements that give local times', () => {
    const ready = (source: ImportPreview['source']) =>
      item({ kind: 'ready', preview: preview(source) });
    expect(needsTimeZone(ready('wise'))).toBe(true);
    expect(needsTimeZone(ready('binance'))).toBe(true);
    expect(needsTimeZone(ready('binance-p2p'))).toBe(true);
    expect(needsTimeZone(ready('monobank'))).toBe(false);
  });
});

describe('wallets of card statements', () => {
  const black: Wallet = {
    id: 'black',
    source: 'monobank',
    currency: 'UAH',
    name: 'Mono Black',
  };
  const white: Wallet = { ...black, id: 'white', name: 'Mono White' };
  const usd: Wallet = {
    ...black,
    id: 'usd',
    currency: 'USD',
    name: 'Mono USD',
  };
  const wallets = [black, white, usd];

  const card = (
    id: number,
    asked: Partial<ImportWallet> = {},
    extra: Partial<FileItem> & {
      newCount?: number;
      duplicateCount?: number;
    } = {},
  ): FileItem => {
    const { newCount = 1, duplicateCount = 0, ...rest } = extra;
    return {
      ...item({
        kind: 'ready',
        preview: {
          ...preview('monobank'),
          newCount,
          duplicateCount,
          wallet: {
            suggestedId: null,
            reason: null,
            source: 'monobank',
            currency: 'UAH',
            ...asked,
          },
        },
      }),
      id,
      ...rest,
    };
  };

  it('takes the server’s suggestion', () => {
    const [a] = fillWallets(
      [card(1, { suggestedId: 'white', reason: 'balance' })],
      wallets,
    );
    expect(a.walletId).toBe('white');
  });

  it('gives the second of two UAH statements the other UAH card', () => {
    const [a, b] = fillWallets(
      [card(1, { suggestedId: 'black', reason: 'balance' }), card(2)],
      wallets,
    );
    expect([a.walletId, b.walletId]).toEqual(['black', 'white']);
  });

  it('follows the user’s pick of the other file, wherever it is', () => {
    const [a, b] = fillWallets(
      [card(1), card(2, {}, { walletId: 'white', walletChosen: true })],
      wallets,
    );
    expect([a.walletId, b.walletId]).toEqual(['black', 'white']);
  });

  it('never replaces a wallet the user picked, and leaves a file it cannot tell', () => {
    const chosen = card(
      1,
      { suggestedId: 'white' },
      {
        walletId: 'black',
        walletChosen: true,
      },
    );
    expect(fillWallets([chosen], wallets)[0].walletId).toBe('black');
    expect(
      fillWallets([card(1), card(2)], wallets).map((i) => i.walletId),
    ).toEqual([null, null]);
  });

  it('holds a card statement back until it has a wallet', () => {
    expect(missingWallet(card(1))).toBe(true);
    expect(missingWallet(card(1, {}, { walletId: 'black' }))).toBe(false);
    expect(
      missingWallet(item({ kind: 'ready', preview: preview('wise') })),
    ).toBe(false);
  });

  it('imports a file with nothing new only to move its rows to another wallet', () => {
    const stored = { newCount: 0, duplicateCount: 3 };
    expect(hasWorkToDo(card(1, {}, stored))).toBe(false);
    expect(
      hasWorkToDo(
        card(
          1,
          { suggestedId: 'black', reason: 'overlap' },
          { ...stored, walletId: 'black' },
        ),
      ),
    ).toBe(false);
    expect(
      hasWorkToDo(
        card(
          1,
          { suggestedId: 'black', reason: 'overlap' },
          { ...stored, walletId: 'white' },
        ),
      ),
    ).toBe(true);
    // Rows imported before wallets: the server suggests by balance, they are not in it yet.
    expect(
      hasWorkToDo(
        card(
          1,
          { suggestedId: 'black', reason: 'balance' },
          { ...stored, walletId: 'black' },
        ),
      ),
    ).toBe(true);
  });
});
