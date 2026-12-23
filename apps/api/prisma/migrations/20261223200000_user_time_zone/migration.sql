-- The IANA time zone whose calendar months the user's summaries use ('Europe/Kyiv'); null until
-- the web app saves one (the browser's, on the first sign-in). Checked against the IANA list by
-- the API; the CHECK only keeps the column from holding anything long.
ALTER TABLE "users" ADD COLUMN "time_zone" TEXT;
ALTER TABLE "users" ADD CONSTRAINT "users_time_zone_length" CHECK (char_length("time_zone") BETWEEN 1 AND 64);
