-- Official NBU exchange rates (UAH per 1 unit), cached per Kyiv calendar day and currency.
-- Wise and Binance statements have no UAH amount: it is computed at the booking day's rate.
CREATE TABLE "exchange_rates" (
    "date" DATE NOT NULL,
    "currency" TEXT NOT NULL,
    "rate" DECIMAL(20,10) NOT NULL,
    "fetched_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exchange_rates_pkey" PRIMARY KEY ("date","currency"),
    -- Hand-written (Prisma has no CHECK): a zero or negative rate would silently zero amounts.
    CONSTRAINT "exchange_rates_rate_positive" CHECK ("rate" > 0)
);
