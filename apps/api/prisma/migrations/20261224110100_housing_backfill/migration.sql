-- Card payments with MCC 6513 (real estate agents and managers, rentals) imported before the
-- housing category existed landed in `other`. Only rows still in `other` move: a category the
-- user picked stays. A separate migration: a new enum value cannot be used in the transaction
-- that added it.
UPDATE "transactions" SET "category" = 'housing' WHERE "mcc" = 6513 AND "category" = 'other';
