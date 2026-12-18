-- Users: every transaction gets an owner.
--
-- Hand-edited. Prisma generated `ADD COLUMN "user_id" UUID NOT NULL`, which fails on a table
-- that already has rows. The safe order is: create the owner, add the column as nullable,
-- backfill it, then make it NOT NULL. Existing rows (the seeded demo data) go to the demo user.

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT,
    "google_sub" TEXT,
    "is_demo" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
CREATE UNIQUE INDEX "users_google_sub_key" ON "users"("google_sub");

-- The demo user has a fixed id (DEMO_USER_ID in the API), so the seed can find it.
INSERT INTO "users" ("id", "email", "is_demo")
VALUES ('00000000-0000-4000-8000-0000000de300', 'demo@ledger.local', true);

-- Add the owner column: nullable → backfill → NOT NULL.
ALTER TABLE "transactions" ADD COLUMN "user_id" UUID;
UPDATE "transactions" SET "user_id" = '00000000-0000-4000-8000-0000000de300';
ALTER TABLE "transactions" ALTER COLUMN "user_id" SET NOT NULL;
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Indexes: user_id leads, because every query filters by it.
DROP INDEX "transactions_booked_at_idx";
DROP INDEX "transactions_source_booked_at_idx";
DROP INDEX "transactions_import_hash_key";
CREATE INDEX "transactions_user_id_booked_at_idx" ON "transactions"("user_id", "booked_at" DESC);
CREATE INDEX "transactions_user_id_source_booked_at_idx" ON "transactions"("user_id", "source", "booked_at" DESC);
CREATE UNIQUE INDEX "transactions_user_id_import_hash_key" ON "transactions"("user_id", "import_hash");
