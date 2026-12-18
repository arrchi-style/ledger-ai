-- New categories from the first real statement: gyms/yoga/surf (MCC 7997, 7941) and
-- spa/massage/barbers (7298, 7230). ADD VALUE appends to the enum: no table rewrite, no lock
-- on the rows. (It may run in a transaction since Postgres 12, as long as the new value is
-- not used in the same transaction.)
ALTER TYPE "Category" ADD VALUE 'sport';
ALTER TYPE "Category" ADD VALUE 'beauty';
