-- =====================================================================
-- Investment Tracker · Postgres schema for Neon
-- Run this once in your Neon SQL editor (https://console.neon.tech).
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------- Users ----------
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mobile TEXT UNIQUE,
  email TEXT UNIQUE,
  name TEXT NOT NULL,
  pin_hash TEXT,
  password_hash TEXT,
  recovery_key_hash TEXT,
  failed_login_attempts INT DEFAULT 0,
  locked_until TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  mfa_enabled BOOLEAN DEFAULT FALSE,
  mfa_skip_until TIMESTAMPTZ,
  mfa_secret TEXT,
  mfa_pending_secret TEXT,
  legal_accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_users_mobile ON users(mobile);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- ---------- Sessions ----------
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- ---------- Security Events ----------
CREATE TABLE IF NOT EXISTS security_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  status TEXT NOT NULL,
  meta JSONB,
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_security_events_user ON security_events(user_id, created_at DESC);

-- ---------- Login Challenges (MFA step-up) ----------
CREATE TABLE IF NOT EXISTS login_challenges (
  token_hash TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_login_challenges_user ON login_challenges(user_id);

-- ---------- Password Reset Tokens ----------
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user ON password_reset_tokens(user_id);

-- ---------- User settings ----------
CREATE TABLE IF NOT EXISTS user_settings (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  overall_goal_amount NUMERIC(14,2),
  overall_goal_date DATE,
  gold_target_g NUMERIC(10,3),
  silver_target_g NUMERIC(10,3),
  gold_goal_on_share BOOLEAN NOT NULL DEFAULT FALSE,
  silver_goal_on_share BOOLEAN NOT NULL DEFAULT FALSE,
  wealth_goal_on_share BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- ---------- Gold and silver goals per person ----------
-- Progress comes from each plan's account_holder. The overall target stays in user_settings.
CREATE TABLE IF NOT EXISTS metal_goals (
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  metal         TEXT NOT NULL CHECK (metal IN ('GOLD', 'SILV')),
  person_key    TEXT NOT NULL,
  person        TEXT NOT NULL,
  target_g      NUMERIC(10,3) NOT NULL CHECK (target_g > 0),
  show_on_share BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (user_id, metal, person_key)
);

-- ---------- Goals ----------
CREATE TABLE IF NOT EXISTS goals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  target_amount NUMERIC(14,2) NOT NULL,
  target_date DATE,                      -- null for a liquidity buffer, which has no deadline
  inflation_pct NUMERIC(6,3) DEFAULT 0,
  for_liquidity BOOLEAN NOT NULL DEFAULT FALSE,
  amount_as_of DATE,                     -- day the liquidity amount was set, for inflation growth
  icon TEXT DEFAULT 'house',
  goal_year INT,                          -- null = common/ongoing; otherwise calendar year
  recurring_yearly BOOLEAN NOT NULL DEFAULT FALSE, -- year goals that repeat each year
  hide_from_share BOOLEAN NOT NULL DEFAULT FALSE, -- kept off the private view link
  missed_reason TEXT,                     -- why the goal was not reached, shown under Past years
  renewed_from UUID REFERENCES goals(id) ON DELETE SET NULL, -- past goal this one was continued from
  sort_order INT,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_goals_user ON goals(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_goals_renewed_from ON goals(renewed_from);

-- ---------- Investments ----------
-- type_code values: FD, MF, ST, GD, PPF, RD, GOLD, SILV, CHIT, OT
-- payment_frequency values: lump_sum (one-time), monthly (e.g. RD / CHIT), yearly (e.g. PPF)
CREATE TABLE IF NOT EXISTS investments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  goal_id UUID REFERENCES goals(id) ON DELETE SET NULL,
  type_code TEXT NOT NULL,
  custom_type TEXT,                      -- name for OT; 'Flexi RD' for an RD whose deposits are investment_transactions rows of type 'deposit'
  bank TEXT NOT NULL,
  plan_name TEXT NOT NULL,
  amount NUMERIC(14,2) NOT NULL,          -- per-period contribution for monthly/yearly types; chit face value for CHIT
  rate_pct NUMERIC(6,3) NOT NULL,         -- annual % for FD/RD/PPF; monthly IRR % for CHIT
  tenure_months INT NOT NULL,
  tenure_days INT DEFAULT 0,
  compounding TEXT DEFAULT 'quarterly',
  payment_frequency TEXT DEFAULT 'lump_sum', -- lump_sum | monthly | yearly
  start_date DATE NOT NULL DEFAULT CURRENT_DATE,
  maturity_date DATE,
  maturity_value NUMERIC(14,2),
  nominee TEXT NOT NULL,
  auto_renew BOOLEAN DEFAULT FALSE,
  account_holder TEXT DEFAULT 'Self',    -- who owns this investment (e.g. Self, Wife, Father)
  for_liquidity BOOLEAN NOT NULL DEFAULT FALSE, -- cash kept available, not a growth investment
  hide_from_share BOOLEAN NOT NULL DEFAULT FALSE, -- kept off the private view link; the owner still sees it
  paid_from TEXT,                        -- bank the contributions are paid from; NULL = the plan's own bank
  debit_day SMALLINT,                    -- day of month later payments are deducted; NULL = same day as start_date
  tax_slab_pct NUMERIC(5,2),             -- income-tax slab % before cess; 0 = not taxed; NULL = not set
  inflation_pct NUMERIC(5,2),            -- expected inflation % p.a. for real-return view
  lifecycle_status TEXT NOT NULL DEFAULT 'active', -- active | matured | closed | premature_withdrawal
  closure_date DATE,
  closure_amount NUMERIC(14,2),
  applied_rate_pct NUMERIC(6,3),
  penalty_pct NUMERIC(6,3),
  penalty_amount NUMERIC(14,2),
  interest_loss NUMERIC(14,2),
  closure_notes TEXT,
  chit_details JSONB,                    -- CHIT schedule, pick month, dual-rate / custom months
  sort_order INT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- If you are upgrading an older database, run:
-- db/migrations/2026-06-15-safe-upgrade-investments.sql

CREATE INDEX IF NOT EXISTS idx_investments_user ON investments(user_id);
CREATE INDEX IF NOT EXISTS idx_investments_goal ON investments(goal_id);

-- Labels such as Marriage or Engagement. One tag can mark many investments, including liquidity.
CREATE TABLE IF NOT EXISTS tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (user_id, name_key)
);

CREATE TABLE IF NOT EXISTS investment_tags (
  investment_id UUID NOT NULL REFERENCES investments(id) ON DELETE CASCADE,
  tag_id UUID NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (investment_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_investment_tags_tag ON investment_tags(tag_id);

CREATE TABLE IF NOT EXISTS goal_tags (
  goal_id UUID NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  tag_id UUID NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (goal_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_goal_tags_tag ON goal_tags(tag_id);

-- ---------- Market Transactions ----------
-- Tracks buys, redemptions, dividends, bonuses, and switches for market-linked holdings.
CREATE TABLE IF NOT EXISTS investment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  investment_id UUID NOT NULL REFERENCES investments(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  transaction_type TEXT NOT NULL,
  trade_date DATE NOT NULL,
  units NUMERIC(18,6) NOT NULL DEFAULT 0,
  price_per_unit NUMERIC(14,4) NOT NULL DEFAULT 0,
  total_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  charges NUMERIC(14,2) NOT NULL DEFAULT 0,
  taxes NUMERIC(14,2) NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_investment_transactions_investment ON investment_transactions(investment_id, trade_date DESC);
CREATE INDEX IF NOT EXISTS idx_investment_transactions_user ON investment_transactions(user_id, trade_date DESC);

-- Audit trail of every transaction create, update and delete.
-- transaction_id has no foreign key so audit rows survive the transaction being deleted.
CREATE TABLE IF NOT EXISTS investment_transaction_audit (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  investment_id   UUID NOT NULL REFERENCES investments(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  transaction_id  UUID NOT NULL,
  action          TEXT NOT NULL,            -- create | update | delete
  before_data     JSONB,
  after_data      JSONB,
  ip_address      TEXT,
  user_agent      TEXT,
  created_at      TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_transaction_audit_investment ON investment_transaction_audit(investment_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transaction_audit_transaction ON investment_transaction_audit(transaction_id, created_at DESC);

-- ---------- Payment Records ----------
-- Tracks whether each periodic instalment (monthly/yearly) was paid.
-- period_label: 'Jun 2026' for monthly, '2026-27' for yearly.
CREATE TABLE IF NOT EXISTS payment_records (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  investment_id  UUID NOT NULL REFERENCES investments(id) ON DELETE CASCADE,
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period_label   TEXT NOT NULL,
  due_date       DATE NOT NULL,
  amount         NUMERIC(14,2) NOT NULL,
  rate_per_gram  NUMERIC(14,4),
  grams          NUMERIC(18,6),
  grams_manual   BOOLEAN NOT NULL DEFAULT FALSE,
  paid           BOOLEAN DEFAULT FALSE,
  paid_at        TIMESTAMPTZ,
  notes          TEXT,
  created_at     TIMESTAMPTZ DEFAULT now(),
  UNIQUE(investment_id, period_label)
);

CREATE INDEX IF NOT EXISTS idx_payment_records_investment ON payment_records(investment_id);
CREATE INDEX IF NOT EXISTS idx_payment_records_user ON payment_records(user_id);

-- ---------- Partial withdrawals ----------
-- Cash taken out of an open recurring plan. The plan stays active.
CREATE TABLE IF NOT EXISTS partial_withdrawals (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  investment_id  UUID NOT NULL REFERENCES investments(id) ON DELETE CASCADE,
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount         NUMERIC(14,2) NOT NULL,
  withdrawn_on   DATE NOT NULL,
  notes          TEXT,
  created_at     TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_partial_withdrawals_investment ON partial_withdrawals(investment_id, withdrawn_on);
CREATE INDEX IF NOT EXISTS idx_partial_withdrawals_user ON partial_withdrawals(user_id);

-- ---------- Cash uses ----------
-- Which savings balances paid for a purchase, one row for each balance used. transaction_id is NULL when the plan itself is the purchase (e.g. an FD).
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
CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_uses_transaction_savings ON cash_uses(transaction_id, savings_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_uses_plan_savings ON cash_uses(investment_id, savings_id) WHERE transaction_id IS NULL;

-- ---------- Documents (PDF metadata; files stored separately) ----------
CREATE TABLE IF NOT EXISTS documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  investment_id UUID NOT NULL REFERENCES investments(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  size_bytes INT NOT NULL,
  page_count INT DEFAULT 1,
  data_url TEXT,                    -- v1: base64 stored here so the app stays free
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_documents_investment ON documents(investment_id);

-- ---------- Notifications ----------
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, read);

-- ---------- Private portfolio view links ----------
-- The URL token and password are stored only as hashes. One active link per user.
CREATE TABLE IF NOT EXISTS portfolio_view_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  failed_attempts INT NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  last_viewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_portfolio_view_links_active_user
  ON portfolio_view_links (user_id)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS portfolio_view_sessions (
  token_hash TEXT PRIMARY KEY,
  link_id UUID NOT NULL REFERENCES portfolio_view_links(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_portfolio_view_sessions_link ON portfolio_view_sessions(link_id);
