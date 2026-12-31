-- Records which savings balance paid for a purchase, so the balance goes down with it.
-- transaction_id is empty when the plan itself is the purchase, such as a one-time FD.
-- balance_after can never be empty or below zero, which stops a purchase larger than the balance.
-- Existing purchases are not touched.
-- The app also adds this table on first use. Run this in Neon if you apply migrations by hand.

CREATE TABLE IF NOT EXISTS cash_uses (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  savings_id     UUID NOT NULL REFERENCES investments(id) ON DELETE CASCADE,
  investment_id  UUID NOT NULL REFERENCES investments(id) ON DELETE CASCADE,
  transaction_id UUID REFERENCES investment_transactions(id) ON DELETE CASCADE,
  amount         NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  balance_after  NUMERIC(14,2) NOT NULL CONSTRAINT cash_uses_enough_balance CHECK (balance_after >= 0),
  used_on        DATE NOT NULL,
  created_at     TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cash_uses_savings ON cash_uses(savings_id, used_on DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_uses_transaction ON cash_uses(transaction_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_uses_plan ON cash_uses(investment_id) WHERE transaction_id IS NULL;
