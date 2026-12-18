import {
  BadRequestException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { InMemoryTransactionsRepository } from '../transactions/in-memory-transactions.repository';
import { ImportsService } from './imports.service';

// Synthetic statement, never real data.
const fixture = readFileSync(
  join(__dirname, 'parsers/fixtures/monobank-en.csv'),
);
const header = fixture.toString('utf8').split('\n')[0];

const USER = 'alice';

describe('ImportsService', () => {
  let repository: InMemoryTransactionsRepository;
  let service: ImportsService;

  beforeEach(() => {
    repository = new InMemoryTransactionsRepository();
    service = new ImportsService(repository);
  });

  const all = {
    userId: USER,
    sources: [],
    category: 'all',
    query: '',
    skip: 0,
    take: 100,
  } as const;

  it('previews without writing anything', async () => {
    const preview = await service.preview(USER, 'monobank', fixture);
    expect(preview).toMatchObject({
      source: 'monobank',
      newCount: 9,
      duplicateCount: 0,
      errors: [],
    });
    expect(preview.rows[0]).toEqual({
      line: 2,
      bookedAt: '2026-11-14T17:42:10.000Z',
      description: 'Warung Makan Sari',
      amount: { amountMinor: -16_500_000, currency: 'IDR' },
      amountUahMinor: -41_250,
      category: 'restaurants',
      isTransfer: false,
      duplicate: false,
    });
    expect((await repository.search(all)).total).toBe(0);
  });

  it('imports new rows with source, MCC and no transfer flag', async () => {
    await expect(service.commit(USER, 'monobank', fixture)).resolves.toEqual({
      inserted: 9,
      duplicates: 0,
      errors: [],
    });
    const { items } = await repository.search({ ...all, query: 'Villa' });
    expect(items[0]).toMatchObject({
      source: 'monobank',
      mcc: 7011,
      category: 'travel',
      isTransfer: false,
      amount: { amountMinor: -3_000_000_000, currency: 'IDR' },
    });
  });

  it("applies the user's rules in the preview and on import", async () => {
    await repository.saveRule(USER, 'Top-up from Wise', { isTransfer: true });
    await repository.saveRule('someone-else', 'Warung Makan Sari', {
      category: 'other',
    });

    const preview = await service.preview(USER, 'monobank', fixture);
    const topUp = preview.rows.find(
      (r) => r.description === 'Top-up from Wise',
    );
    expect(topUp).toMatchObject({ isTransfer: true, category: 'transfers' });
    // Another user's rule does not apply.
    expect(preview.rows[0]).toMatchObject({ category: 'restaurants' });

    await service.commit(USER, 'monobank', fixture);
    const { items } = await repository.search({ ...all, query: 'Top-up' });
    expect(items).toEqual([expect.objectContaining({ isTransfer: true })]);
  });

  it('makes a second import of the same file a no-op and the preview says so', async () => {
    await service.commit(USER, 'monobank', fixture);
    await expect(
      service.preview(USER, 'monobank', fixture),
    ).resolves.toMatchObject({
      newCount: 0,
      duplicateCount: 9,
    });
    await expect(
      service.commit(USER, 'monobank', fixture),
    ).resolves.toMatchObject({
      inserted: 0,
      duplicates: 9,
    });
    expect((await repository.search(all)).total).toBe(9);
  });

  it('imports only the new tail of an overlapping statement', async () => {
    const lines = fixture.toString('utf8').trim().split('\n');
    // First import: the older half. Second: the whole month.
    await service.commit(
      USER,
      'monobank',
      Buffer.from([header, ...lines.slice(5)].join('\n')),
    );
    const preview = await service.preview(USER, 'monobank', fixture);
    expect(preview).toMatchObject({ newCount: 4, duplicateCount: 5 });
    expect(preview.rows.filter((r) => !r.duplicate).map((r) => r.line)).toEqual(
      [2, 3, 4, 5],
    );
  });

  it('marks a repeated line inside one file as a duplicate', async () => {
    const line = fixture.toString('utf8').split('\n')[1];
    const preview = await service.preview(
      USER,
      'monobank',
      Buffer.from([header, line, line].join('\n')),
    );
    expect(preview.rows.map((r) => r.duplicate)).toEqual([false, true]);
  });

  it('passes line errors through and still imports the good rows', async () => {
    const text = `${header}\n"31.02.2026 10:00:00","X","5411","-1.00","-1.00","UAH","—","—","—","1.00"\n${fixture.toString('utf8').split('\n')[1]}`;
    await expect(
      service.commit(USER, 'monobank', Buffer.from(text)),
    ).resolves.toEqual({
      inserted: 1,
      duplicates: 0,
      errors: [{ line: 2, reason: 'invalid date' }],
    });
  });

  it('refuses a commit with nothing to import', async () => {
    await expect(
      service.commit(USER, 'monobank', Buffer.from('a,b\n1,2')),
    ).rejects.toThrow(UnprocessableEntityException);
  });

  it('rejects a file that is not UTF-8 text', async () => {
    const latin1 = Buffer.from([0x63, 0x61, 0x66, 0xe9]); // "café" in Windows-1252
    await expect(service.preview(USER, 'monobank', latin1)).rejects.toThrow(
      BadRequestException,
    );
  });
});
