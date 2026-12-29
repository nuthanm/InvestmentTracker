-- Keeps chosen investments and goals out of the private view link.
-- The owner still sees everything when signed in. Existing rows stay visible on the link.
-- The app also adds these columns on first use. Run this in Neon if you apply migrations by hand.

ALTER TABLE investments
  ADD COLUMN IF NOT EXISTS hide_from_share BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE goals
  ADD COLUMN IF NOT EXISTS hide_from_share BOOLEAN NOT NULL DEFAULT FALSE;
