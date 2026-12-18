-- Per-user rules: "rows with this exact description get this category / are own transfers".
CREATE TABLE "transaction_rules" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "category" "Category",
    "is_transfer" BOOLEAN,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transaction_rules_pkey" PRIMARY KEY ("id"),
    -- Hand-written (Prisma has no CHECK): a rule that changes nothing is a bug, not data.
    CONSTRAINT "transaction_rules_changes_something"
        CHECK ("category" IS NOT NULL OR "is_transfer" IS NOT NULL)
);

CREATE UNIQUE INDEX "transaction_rules_user_id_description_key" ON "transaction_rules"("user_id", "description");

ALTER TABLE "transaction_rules" ADD CONSTRAINT "transaction_rules_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Already-imported cash withdrawals were filed under `transfers`: move them, unless the user
-- has re-categorized the row since (then the category is no longer `transfers`).
UPDATE "transactions" SET "category" = 'atm'
WHERE "mcc" IN (6010, 6011) AND "category" = 'transfers';
