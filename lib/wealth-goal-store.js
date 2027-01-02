import { sql } from './db';
import { ensureMetalGoalTables } from './metal-goal-store';

let columnReady = null;

/** Adds wealth_goal_on_share when it is missing. Looks first, so normal requests never lock the table. */
async function ensureWealthShareColumn() {
  if (!columnReady) {
    columnReady = (async () => {
      const rows = await sql`
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'user_settings'
          AND column_name = 'wealth_goal_on_share'
      `;
      if (rows.length > 0) return;
      await ensureMetalGoalTables();
      await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS wealth_goal_on_share BOOLEAN NOT NULL DEFAULT FALSE`;
    })().catch((err) => {
      columnReady = null;
      throw err;
    });
  }
  await columnReady;
}

/** The overall wealth goal, or null when none is set. */
export async function loadWealthGoal(userId) {
  await ensureWealthShareColumn();
  const rows = await sql`
    SELECT overall_goal_amount, overall_goal_date, wealth_goal_on_share
    FROM user_settings WHERE user_id = ${userId}
  `;
  // The row also holds the gold and silver targets, so it can exist without a wealth goal.
  if (!rows[0]?.overall_goal_amount) return null;
  return {
    amount: Number(rows[0].overall_goal_amount),
    date: rows[0].overall_goal_date || null,
    show_on_share: !!rows[0].wealth_goal_on_share,
  };
}

/** `shown` undefined keeps what is stored. */
export async function saveWealthGoal(userId, { amount, date, shown }) {
  await ensureWealthShareColumn();
  await sql`
    INSERT INTO user_settings (user_id, overall_goal_amount, overall_goal_date, wealth_goal_on_share, updated_at)
    VALUES (${userId}, ${amount}, ${date}, ${shown === true}, now())
    ON CONFLICT (user_id) DO UPDATE
      SET overall_goal_amount  = EXCLUDED.overall_goal_amount,
          overall_goal_date    = EXCLUDED.overall_goal_date,
          wealth_goal_on_share = COALESCE(${shown ?? null}::boolean, user_settings.wealth_goal_on_share),
          updated_at           = now()
  `;
}

export async function setWealthGoalShare(userId, shown) {
  await ensureWealthShareColumn();
  const rows = await sql`
    UPDATE user_settings SET wealth_goal_on_share = ${shown}
    WHERE user_id = ${userId} AND overall_goal_amount IS NOT NULL
    RETURNING user_id
  `;
  return rows.length > 0;
}

/** A goal set again later starts hidden, the same as a new one. */
export async function removeWealthGoal(userId) {
  await ensureWealthShareColumn();
  await sql`
    UPDATE user_settings
    SET overall_goal_amount = NULL, overall_goal_date = NULL, wealth_goal_on_share = FALSE, updated_at = now()
    WHERE user_id = ${userId}
  `;
}
