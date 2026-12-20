-- The language the user picked in the web app ('en' or 'uk'); null until they pick one, and the
-- browser's language decides.
ALTER TABLE "users" ADD COLUMN "locale" TEXT;
ALTER TABLE "users" ADD CONSTRAINT "users_locale_check" CHECK ("locale" IN ('en', 'uk'));
