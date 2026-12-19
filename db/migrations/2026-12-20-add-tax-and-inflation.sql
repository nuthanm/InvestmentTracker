-- Per-investment tax slab and inflation, used to show post-tax and real (inflation-adjusted) returns.
-- tax_slab_pct: slab % before 4% cess (0, 5, 10, 15, 20, 25, 30). 0 = interest not taxed (e.g. PPF). NULL = not set; the app uses the user's default.
-- Run this in your Neon SQL editor (https://console.neon.tech).

BEGIN;

ALTER TABLE investments
  ADD COLUMN IF NOT EXISTS tax_slab_pct NUMERIC(5,2),
  ADD COLUMN IF NOT EXISTS inflation_pct NUMERIC(5,2);

COMMIT;
