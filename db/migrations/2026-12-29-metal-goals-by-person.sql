-- Gold and silver goals for each person, next to the overall target kept in user_settings.
-- Progress is worked out from each plan's account holder. show_on_share puts a goal on the private view link.
-- The app also creates these on first use. Run this in Neon if you apply migrations by hand.

CREATE TABLE IF NOT EXISTS user_settings (
  user_id             UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  overall_goal_amount NUMERIC(14,2),
  overall_goal_date   DATE,
  updated_at          TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE user_settings
  ADD COLUMN IF NOT EXISTS gold_target_g NUMERIC(10,3),
  ADD COLUMN IF NOT EXISTS silver_target_g NUMERIC(10,3),
  ADD COLUMN IF NOT EXISTS gold_goal_on_share BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS silver_goal_on_share BOOLEAN NOT NULL DEFAULT FALSE;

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
