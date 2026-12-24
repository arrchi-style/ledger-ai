-- Rent and housing: its own spending category instead of `other`. BEFORE keeps the enum in the
-- same order as the app's category list. No table rewrite, no lock on the rows.
ALTER TYPE "Category" ADD VALUE 'housing' BEFORE 'utilities';
