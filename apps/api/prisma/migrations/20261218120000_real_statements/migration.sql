-- Real statements: any currency, amounts past 2^31 minor units, MCC, and a row hash for deduplication.
--
-- Hand-edited. Prisma generated `DROP COLUMN "currency"` + `ADD COLUMN "currency" TEXT NOT NULL`
-- (it knows no cast from an enum), which would lose every row's currency. An enum value casts
-- to text directly, so the column is converted in place with USING.

-- AlterTable
ALTER TABLE "transactions"
  ALTER COLUMN "currency" SET DATA TYPE TEXT USING "currency"::TEXT,
  ALTER COLUMN "amount_minor" SET DATA TYPE BIGINT,
  ADD COLUMN "mcc" INTEGER,
  ADD COLUMN "import_hash" TEXT;

-- DropEnum: nothing references it after the cast above.
DROP TYPE "Currency";

-- CreateIndex
CREATE UNIQUE INDEX "transactions_import_hash_key" ON "transactions"("import_hash");
