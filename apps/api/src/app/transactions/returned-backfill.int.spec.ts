// Integration test: the backfill in the returned_payments migration, run again on synthetic rows.
// The migration has already run on this (empty) database; its UPDATE statements are idempotent.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaService } from '../prisma/prisma.service';

const prisma = new PrismaService();
afterAll(() => prisma.$disconnect());

const MIGRATION = join(
  __dirname,
  '../../../prisma/migrations/20261220200000_returned_payments/migration.sql',
);

/** The migration's UPDATE statements, without comments. */
function backfillStatements(): string[] {
  return readFileSync(MIGRATION, 'utf8')
    .replace(/--.*$/gm, '')
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.startsWith('UPDATE'));
}

describe('returned payments backfill', () => {
  it('marks the Wise pairs the parser had made neutral, and nothing else', async () => {
    await prisma.$executeRaw`TRUNCATE users, transactions, transaction_rules CASCADE`;
    const { id: userId } = await prisma.user.create({
      data: { email: 'backfill@test.local' },
    });
    const sentAt = new Date('2026-11-22T12:13:48.357Z');
    const row = (
      description: string,
      amountMinor: number,
      bookedAt: Date,
      isTransfer: boolean,
      source: 'wise' | 'monobank' = 'wise',
    ) =>
      prisma.transaction.create({
        data: {
          userId,
          source,
          bookedAt,
          description,
          amountMinor: BigInt(amountMinor),
          currency: 'IDR',
          amountUahMinor: Math.round(amountMinor / 400),
          category: 'groceries',
          isTransfer,
        },
      });
    const later = (hours: number) =>
      new Date(sentAt.getTime() + hours * 3_600_000);

    // A payment that came back the next day (the rule had set its category).
    const out = await row('Sent money to Shop', -84_245_800, sentAt, true);
    const back = await row('Sent money to Shop', 84_245_800, later(21), true);
    // One that came back with its fee: the money in is bigger by the fee.
    const out2 = await row('Sent money to Villa', -75_000_000, later(48), true);
    const fee2 = await row('Wise fee', -950_000, later(48), true);
    const back2 = await row('Sent money to Villa', 75_950_000, later(50), true);
    // Not returned: a normal payment, a conversion, a pair too far apart, a Monobank pair.
    const paid = await row('Sent money to Shop', -10_000_000, later(1), false);
    const converted = await row(
      'Converted IDR to USD',
      -5_000_000,
      later(2),
      true,
    );
    const old = await row('Sent money to Cafe', -2_000_000, sentAt, true);
    const tooLate = await row(
      'Sent money to Cafe',
      2_000_000,
      later(24 * 40),
      true,
    );
    const mono = await row('To my jar', -1_000_000, sentAt, true, 'monobank');
    const monoBack = await row(
      'To my jar',
      1_000_000,
      later(1),
      true,
      'monobank',
    );

    for (const sql of backfillStatements()) await prisma.$executeRawUnsafe(sql);

    const returned = new Set(
      (
        await prisma.transaction.findMany({
          where: { userId, returned: true },
          select: { id: true },
        })
      ).map((r) => r.id),
    );
    expect(returned).toEqual(
      new Set([out.id, back.id, out2.id, fee2.id, back2.id]),
    );
    for (const t of [paid, converted, old, tooLate, mono, monoBack])
      expect(returned.has(t.id)).toBe(false);
  });

  it('refuses a returned row that is not neutral', async () => {
    const { id: userId } = await prisma.user.create({
      data: { email: 'check@test.local' },
    });
    await expect(
      prisma.transaction.create({
        data: {
          userId,
          source: 'wise',
          bookedAt: new Date(),
          description: 'Sent money to Shop',
          amountMinor: BigInt(-100),
          currency: 'IDR',
          amountUahMinor: -1,
          category: 'groceries',
          isTransfer: false,
          returned: true,
        },
      }),
    ).rejects.toThrow();
  });
});
