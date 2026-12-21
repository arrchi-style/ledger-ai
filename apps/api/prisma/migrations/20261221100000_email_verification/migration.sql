-- When the user proved they own the email (a link from the confirmation mail, or a sign-in through
-- a provider that verified it). Null: a password sign-up that has not confirmed yet, which cannot
-- sign in. Every account so far was invited by hand, so they count as confirmed.
ALTER TABLE "users" ADD COLUMN "email_verified_at" TIMESTAMPTZ(3);
UPDATE "users" SET "email_verified_at" = now();
