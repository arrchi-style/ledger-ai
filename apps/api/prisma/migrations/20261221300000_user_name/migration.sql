-- The name to show in the header, from the first sign-in provider (Google, GitHub, LinkedIn) that
-- gave one. Null: none yet (password accounts, and provider accounts until their next sign-in).
ALTER TABLE "users" ADD COLUMN "name" TEXT;
ALTER TABLE "users" ADD CONSTRAINT "users_name_length" CHECK (char_length("name") BETWEEN 1 AND 100);
