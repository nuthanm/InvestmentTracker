-- Why a goal was not reached, shown with the goal under Past years.
-- The app adds this by itself the first time a reason is saved; running it here is optional.

ALTER TABLE goals
  ADD COLUMN IF NOT EXISTS missed_reason TEXT;
