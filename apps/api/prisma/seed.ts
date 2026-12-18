// Fills an empty database with the same demo data the web app shows. Run: npm run db:seed
// Never touches a database that already has rows, so it is safe to re-run.
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { buildDemoTransactions } from '@ledger-ai/shared/models';
import { PrismaClient } from '../src/generated/prisma/client';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env['DATABASE_URL'] }),
});

async function main(): Promise<void> {
  const existing = await prisma.transaction.count();
  if (existing > 0) {
    console.log(`Skipped: ${existing} transactions already in the database.`);
    return;
  }
  // Demo ids ('demo-1') are not UUIDs: let the database generate them.
  const { count } = await prisma.transaction.createMany({
    data: buildDemoTransactions().map((t) => ({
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

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
