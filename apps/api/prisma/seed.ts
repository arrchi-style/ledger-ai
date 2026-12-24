// The showcase account for people trying the app (interviewers): the demo user and fake data.
// Run: npm run db:seed. Safe to re-run: it never touches anyone else, and only fills the demo
// user's feed when it is empty.
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { buildDemoTransactions, SOURCES } from '@ledger-ai/shared/models';
import { PrismaClient } from '../src/generated/prisma/client';

// Same id as the migration and DEMO_USER_ID in the API.
const DEMO_USER_ID = '00000000-0000-4000-8000-0000000de300';

/** 16 000 ₴ a month from the first demo month. */
const DEMO_BUDGET_FROM = '2026-11';
const DEMO_BUDGET_UAH_MINOR = 16_000_00;

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env['DATABASE_URL'] }),
});

async function main(): Promise<void> {
  // No password: the demo signs in through POST /auth/demo and is read-only.
  await prisma.user.upsert({
    where: { id: DEMO_USER_ID },
    update: { isDemo: true },
    create: { id: DEMO_USER_ID, email: 'demo@ledger.local', isDemo: true },
  });

  // A budget the demo months compare with: November ends over it, December within. Upserted
  // on every run (the feed below is not), so an existing demo account gets it too.
  const budget = {
    amountMinor: BigInt(DEMO_BUDGET_UAH_MINOR),
    currency: 'UAH',
  };
  await prisma.budget.upsert({
    where: {
      userId_fromMonth: { userId: DEMO_USER_ID, fromMonth: DEMO_BUDGET_FROM },
    },
    update: budget,
    create: { userId: DEMO_USER_ID, fromMonth: DEMO_BUDGET_FROM, ...budget },
  });

  const existing = await prisma.transaction.count({
    where: { userId: DEMO_USER_ID },
  });
  if (existing > 0) {
    console.log(`Skipped: the demo user already has ${existing} transactions.`);
  } else {
    await seedTransactions();
  }
  await seedWallets();
}

async function seedTransactions(): Promise<void> {
  // Demo ids ('demo-1') are not UUIDs: let the database generate them.
  const { count } = await prisma.transaction.createMany({
    data: buildDemoTransactions().map((t) => ({
      userId: DEMO_USER_ID,
      source: t.source,
      bookedAt: new Date(t.bookedAt),
      description: t.description,
      amountMinor: t.amount.amountMinor,
      currency: t.amount.currency,
      amountUahMinor: t.amountUahMinor,
      category: t.category,
      isTransfer: t.isTransfer,
      mcc: t.mcc,
    })),
  });
  console.log(`Seeded ${count} demo transactions.`);
}

/**
 * The demo's wallets, and the rows in them. Two UAH cards, as most Monobank users have: rows
 * booked on even days (Kyiv) are on the black one, odd days on the white one, so both have
 * rows in any month. Wise and Binance get one wallet per currency, cash one. Only rows without
 * a wallet are touched: safe on every run, and an existing demo account gets them too.
 */
async function seedWallets(): Promise<void> {
  const wallet = async (
    source: 'monobank' | 'wise' | 'binance' | 'cash',
    currency: string | null,
    name: string,
  ) =>
    (
      await prisma.wallet.upsert({
        where: { userId_name: { userId: DEMO_USER_ID, name } },
        update: {},
        create: { userId: DEMO_USER_ID, source, currency, name },
      })
    ).id;

  const black = await wallet('monobank', 'UAH', 'Mono Black');
  const white = await wallet('monobank', 'UAH', 'Mono White');
  const cash = await wallet('cash', null, 'Cash');
  await prisma.$executeRaw`
    UPDATE transactions
    SET wallet_id = CASE
      WHEN extract(day FROM booked_at AT TIME ZONE 'Europe/Kyiv')::int % 2 = 0
      THEN ${black}::uuid ELSE ${white}::uuid END
    WHERE user_id = ${DEMO_USER_ID}::uuid AND source = 'monobank' AND wallet_id IS NULL`;
  await prisma.transaction.updateMany({
    where: { userId: DEMO_USER_ID, source: 'cash', walletId: null },
    data: { walletId: cash },
  });
  const balances = await prisma.transaction.findMany({
    where: { userId: DEMO_USER_ID, source: { in: ['wise', 'binance'] } },
    distinct: ['source', 'currency'],
    select: { source: true, currency: true },
  });
  for (const { source, currency } of balances) {
    const id = await wallet(
      source,
      currency,
      `${SOURCES[source].label} · ${currency}`,
    );
    await prisma.transaction.updateMany({
      where: { userId: DEMO_USER_ID, source, currency, walletId: null },
      data: { walletId: id },
    });
  }
  console.log('Demo wallets in place.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
