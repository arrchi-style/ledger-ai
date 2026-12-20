-- A payment that came back (a Wise transfer the receiving bank rejected) and the money returned.
-- Until now the parser stored both as own transfers; they now carry their own flag, which rules
-- leave alone. A returned row is always neutral.
-- One transaction: Prisma does not wrap a migration, and a half-applied one blocks every deploy.
BEGIN;

ALTER TABLE "transactions" ADD COLUMN "is_returned" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_returned_is_transfer_check"
  CHECK (NOT "is_returned" OR "is_transfer");

-- Rows imported before: the neutral Wise pairs the parser made. The same description, the same
-- currency, the opposite amount (a refunded fee makes the money in bigger by the fee, so allow
-- for that too), within 30 days.
UPDATE "transactions" AS t
SET "is_returned" = true
WHERE t."source" = 'wise'
  AND t."is_transfer"
  AND t."description" <> 'Wise fee'
  AND EXISTS (
    SELECT 1
    FROM "transactions" AS o
    WHERE o."user_id" = t."user_id"
      AND o."id" <> t."id"
      AND o."source" = 'wise'
      AND o."is_transfer"
      AND o."description" = t."description"
      AND o."currency" = t."currency"
      AND sign(o."amount_minor") = -sign(t."amount_minor")
      AND o."booked_at" BETWEEN t."booked_at" - interval '30 days' AND t."booked_at" + interval '30 days'
      AND (
        o."amount_minor" = -t."amount_minor"
        OR EXISTS (
          -- The money in also returned the fee: in = -(out) + fee.
          SELECT 1
          FROM "transactions" AS f
          WHERE f."user_id" = t."user_id"
            AND f."source" = 'wise'
            AND f."description" = 'Wise fee'
            AND f."currency" = t."currency"
            AND f."booked_at" = (CASE WHEN t."amount_minor" < 0 THEN t."booked_at" ELSE o."booked_at" END)
            AND abs(o."amount_minor" + t."amount_minor") = -f."amount_minor"
        )
      )
  );

-- A refunded fee: a neutral Wise fee booked with a returned payment.
UPDATE "transactions" AS f
SET "is_returned" = true
WHERE f."source" = 'wise'
  AND f."is_transfer"
  AND f."description" = 'Wise fee'
  AND EXISTS (
    SELECT 1
    FROM "transactions" AS p
    WHERE p."user_id" = f."user_id"
      AND p."source" = 'wise'
      AND p."is_returned"
      AND p."amount_minor" < 0
      AND p."currency" = f."currency"
      AND p."booked_at" = f."booked_at"
  );

COMMIT;
