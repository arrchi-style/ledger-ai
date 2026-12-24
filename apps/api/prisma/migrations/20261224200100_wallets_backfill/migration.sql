-- Wallets for rows imported before wallets existed, where the row itself says which one:
-- Wise and Binance keep one balance per currency ("Wise · EUR"), and cash is one wallet in any
-- currency. Monobank rows stay without a wallet: two UAH cards look the same, so they get one
-- when the user imports the card's statement again.

INSERT INTO "wallets" ("id", "user_id", "source", "currency", "name")
SELECT gen_random_uuid(), "user_id", "source", "currency",
       CASE "source" WHEN 'wise' THEN 'Wise' ELSE 'Binance' END || ' · ' || "currency"
FROM "transactions"
WHERE "source" IN ('wise', 'binance')
GROUP BY "user_id", "source", "currency";

INSERT INTO "wallets" ("id", "user_id", "source", "currency", "name")
SELECT DISTINCT ON ("user_id") gen_random_uuid(), "user_id", 'cash'::"Source", NULL, 'Cash'
FROM "transactions"
WHERE "source" = 'cash';

UPDATE "transactions" t SET "wallet_id" = w."id"
FROM "wallets" w
WHERE w."user_id" = t."user_id"
  AND w."source" = t."source"
  AND (w."currency" = t."currency" OR (w."source" = 'cash' AND w."currency" IS NULL))
  AND t."wallet_id" IS NULL;
