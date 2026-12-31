-- The bank a recurring contribution is paid from, used by "Keep ready in each bank" on Home.
-- Empty means the plan's own bank. Chit and gold plans store an organiser or jeweller there instead.
-- The app also adds this column on first use. Run this in Neon if you apply migrations by hand.

ALTER TABLE investments
  ADD COLUMN IF NOT EXISTS paid_from TEXT;
