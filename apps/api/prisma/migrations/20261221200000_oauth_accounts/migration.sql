-- Sign-in providers (Google, GitHub, LinkedIn) in one table instead of a column per provider.
-- A user may have several; the provider's stable account id (`sub`, GitHub's numeric id) is the
-- key, never the email, which can change on the provider's side.
--
-- Hand-edited: the existing Google links move over before the column is dropped.

CREATE TABLE "oauth_accounts" (
    "provider" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oauth_accounts_pkey" PRIMARY KEY ("provider", "subject"),
    CONSTRAINT "oauth_accounts_provider_check" CHECK ("provider" IN ('google', 'github', 'linkedin'))
);
CREATE INDEX "oauth_accounts_user_id_idx" ON "oauth_accounts"("user_id");
ALTER TABLE "oauth_accounts" ADD CONSTRAINT "oauth_accounts_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "oauth_accounts" ("provider", "subject", "user_id")
SELECT 'google', "google_sub", "id" FROM "users" WHERE "google_sub" IS NOT NULL;

DROP INDEX "users_google_sub_key";
ALTER TABLE "users" DROP COLUMN "google_sub";
