-- CreateEnum
CREATE TYPE "Source" AS ENUM ('monobank', 'wise', 'binance', 'cash');

-- CreateEnum
CREATE TYPE "Currency" AS ENUM ('UAH', 'USD', 'EUR', 'USDT');

-- CreateEnum
CREATE TYPE "Category" AS ENUM ('groceries', 'restaurants', 'transport', 'subscriptions', 'utilities', 'health', 'shopping', 'travel', 'income', 'transfers', 'other');

-- CreateTable
CREATE TABLE "transactions" (
    "id" UUID NOT NULL,
    "source" "Source" NOT NULL,
    "booked_at" TIMESTAMPTZ(3) NOT NULL,
    "description" TEXT NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "currency" "Currency" NOT NULL,
    "amount_uah_minor" INTEGER NOT NULL,
    "category" "Category" NOT NULL,
    "is_transfer" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "transactions_booked_at_idx" ON "transactions"("booked_at" DESC);

-- CreateIndex
CREATE INDEX "transactions_source_booked_at_idx" ON "transactions"("source", "booked_at" DESC);
