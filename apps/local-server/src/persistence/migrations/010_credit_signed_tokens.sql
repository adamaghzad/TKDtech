-- Revalidate the signed grant when calculating a balance, not just on import.
-- Unsigned experimental rows are deliberately unusable and require re-import.
ALTER TABLE match_credit_grants ADD COLUMN signed_token TEXT;
