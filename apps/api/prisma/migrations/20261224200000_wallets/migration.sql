-- Wallets: the card or balance a row belongs to. Monobank's black and white cards are both UAH
-- and their rows carry nothing that tells them apart, so the user names them.

-- CreateTable
CREATE TABLE "wallets" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "source" "Source" NOT NULL,
    "currency" TEXT,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallets_pkey" PRIMARY KEY ("id"),
    -- Hand-written (Prisma has no CHECK). Matches MAX_WALLET_NAME_LENGTH.
    CONSTRAINT "wallets_name_length" CHECK (char_length("name") BETWEEN 1 AND 40)
);

-- AlterTable: the balance is already part of the row hash, so existing hashes stay valid.
ALTER TABLE "transactions" ADD COLUMN "balance_minor" BIGINT,
ADD COLUMN "wallet_id" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "wallets_user_id_name_key" ON "wallets"("user_id", "name");

-- CreateIndex: the feed narrowed by wallet, as the one by source.
CREATE INDEX "transactions_user_id_wallet_id_booked_at_idx" ON "transactions"("user_id", "wallet_id", "booked_at" DESC);

-- AddForeignKey: deleting an account deletes its wallets.
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey: deleting a wallet keeps its rows, without a wallet.
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "wallets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
