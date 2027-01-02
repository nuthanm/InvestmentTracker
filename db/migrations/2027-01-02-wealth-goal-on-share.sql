-- Lets the overall wealth goal be shown on the private view link, the PDF and the CSV. It starts hidden.
-- The app also adds this column on first use. Run this in Neon if you apply migrations by hand.

ALTER TABLE user_settings
  ADD COLUMN IF NOT EXISTS wealth_goal_on_share BOOLEAN NOT NULL DEFAULT FALSE;
