-- Monthly spending budgets, "from this month on": the budget of a month is the row with the
-- latest from_month on or before it. One row per user and starting month.

-- CreateTable
CREATE TABLE "budgets" (
    "user_id" UUID NOT NULL,
    "from_month" CHAR(7) NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "budgets_pkey" PRIMARY KEY ("user_id","from_month"),
    -- Hand-written (Prisma has no CHECK).
    CONSTRAINT "budgets_from_month_format" CHECK ("from_month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    CONSTRAINT "budgets_amount_positive" CHECK ("amount_minor" > 0),
    CONSTRAINT "budgets_currency" CHECK ("currency" IN ('UAH', 'USD'))
);

-- AddForeignKey: deleting an account deletes its budgets.
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
