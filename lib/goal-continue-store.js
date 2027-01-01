import { sql } from './db';
import { ensureShareColumns } from './share-store';
import { ensureTagTables } from './tag-store';

let columnReady = null;

/** Adds renewed_from when it is missing. Looks first, so normal requests never lock the table. */
async function ensureRenewedColumn() {
  if (!columnReady) {
    columnReady = (async () => {
      const rows = await sql`
        SELECT 1
        FROM pg_indexes
        WHERE schemaname = current_schema() AND indexname = 'idx_goals_renewed_from'
      `;
      if (rows.length) return;
      await sql`ALTER TABLE goals ADD COLUMN IF NOT EXISTS renewed_from UUID REFERENCES goals(id) ON DELETE SET NULL`;
      await sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_goals_renewed_from ON goals(renewed_from)`;
    })().catch((err) => {
      columnReady = null;
      throw err;
    });
  }
  await columnReady;
}

export async function findGoal(userId, goalId) {
  const rows = await sql`SELECT * FROM goals WHERE id = ${goalId} AND user_id = ${userId}`;
  return rows[0] || null;
}

/**
 * Opens a copy of a past goal under a later year, in one statement: the goal, its tags and any
 * plans moved to it are saved together or not at all. Returns null when it was already continued.
 * A goal kept off the view link only because all its plans are hidden stays off it, on both sides.
 */
export async function continueGoal(userId, source, { year, amount, date, planIds }) {
  await Promise.all([ensureRenewedColumn(), ensureShareColumns(), ensureTagTables()]);
  const rows = await sql`
    WITH plans AS (
      SELECT COALESCE(bool_and(hide_from_share), FALSE) AS all_hidden
      FROM investments
      WHERE goal_id = ${source.id} AND user_id = ${userId}
    ),
    opened AS (
      INSERT INTO goals (user_id, name, description, target_amount, target_date, inflation_pct, icon,
        for_liquidity, amount_as_of, goal_year, recurring_yearly, hide_from_share, renewed_from)
      SELECT g.user_id, g.name, g.description, ${amount}::numeric, ${date}::date, g.inflation_pct, g.icon,
        g.for_liquidity, CASE WHEN g.for_liquidity THEN CURRENT_DATE END, ${year}::int, g.recurring_yearly,
        g.hide_from_share OR plans.all_hidden, g.id
      FROM goals g CROSS JOIN plans
      WHERE g.id = ${source.id} AND g.user_id = ${userId}
      ON CONFLICT (renewed_from) DO NOTHING
      RETURNING *
    ),
    copied_tags AS (
      INSERT INTO goal_tags (goal_id, tag_id)
      SELECT opened.id, t.tag_id
      FROM opened JOIN goal_tags t ON t.goal_id = opened.renewed_from
    ),
    moved_plans AS (
      UPDATE investments i
      SET goal_id = opened.id
      FROM opened
      WHERE i.goal_id = opened.renewed_from AND i.user_id = ${userId} AND i.id = ANY(${planIds}::uuid[])
    ),
    kept_hidden AS (
      UPDATE goals g
      SET hide_from_share = TRUE
      FROM opened, plans
      WHERE g.id = opened.renewed_from AND plans.all_hidden
    )
    SELECT * FROM opened
  `;
  return rows[0] || null;
}
