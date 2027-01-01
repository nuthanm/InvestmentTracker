-- Lets one purchase be paid from several savings entries, such as a bill of 50,800 across five entries.
-- Each purchase can still use the same entry only once. Existing rows are not touched.
-- The app also makes this change on first use. Run this in Neon if you apply migrations by hand.

DROP INDEX IF EXISTS idx_cash_uses_transaction;
DROP INDEX IF EXISTS idx_cash_uses_plan;
CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_uses_plan_savings ON cash_uses(investment_id, savings_id) WHERE transaction_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_uses_transaction_savings ON cash_uses(transaction_id, savings_id);
