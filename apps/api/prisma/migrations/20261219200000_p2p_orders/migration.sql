-- Completed Binance P2P trades (fiat side only), matched with the payment they came with.
CREATE TABLE "p2p_orders" (
    "user_id" UUID NOT NULL,
    "order_no" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "coin_amount_minor" BIGINT NOT NULL,
    "coin_currency" TEXT NOT NULL,
    "fiat_amount_minor" BIGINT NOT NULL,
    "fiat_currency" TEXT NOT NULL,
    "ordered_at" TIMESTAMPTZ(3) NOT NULL,
    "transaction_id" UUID,
    "imported_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "p2p_orders_pkey" PRIMARY KEY ("user_id","order_no"),
    -- Hand-written (Prisma has no CHECK).
    CONSTRAINT "p2p_orders_side" CHECK ("side" IN ('buy', 'sell')),
    CONSTRAINT "p2p_orders_amounts_positive" CHECK ("coin_amount_minor" > 0 AND "fiat_amount_minor" > 0)
);

-- One payment settles one trade.
CREATE UNIQUE INDEX "p2p_orders_transaction_id_key" ON "p2p_orders"("transaction_id");

ALTER TABLE "p2p_orders" ADD CONSTRAINT "p2p_orders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "p2p_orders" ADD CONSTRAINT "p2p_orders_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
