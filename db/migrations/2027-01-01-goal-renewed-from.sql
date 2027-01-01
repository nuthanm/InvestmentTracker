-- Which past goal a new year's goal was continued from. A goal can be continued once.
-- The app adds this by itself the first time a goal is continued; running it here is optional.

ALTER TABLE goals
  ADD COLUMN IF NOT EXISTS renewed_from UUID REFERENCES goals(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_goals_renewed_from ON goals(renewed_from);
