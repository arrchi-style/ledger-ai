-- Cash withdrawals (MCC 6010/6011) get their own category instead of `transfers`.
-- A migration of its own: a new enum value cannot be used in the transaction that adds it,
-- and the next migration moves existing rows into it.
ALTER TYPE "Category" ADD VALUE 'atm';
