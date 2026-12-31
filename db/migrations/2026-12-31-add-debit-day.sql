-- The day of the month a monthly plan is deducted on, when it differs from the opening date.
-- The first payment stays on the opening date; later ones fall on this day of each following month.
-- Empty means the same day as the opening date.
-- The app also adds this column on first use. Run this in Neon if you apply migrations by hand.

ALTER TABLE investments
  ADD COLUMN IF NOT EXISTS debit_day SMALLINT;
