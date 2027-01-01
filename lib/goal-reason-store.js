import { sql } from './db';

let columnReady = null;

/** Adds missed_reason when it is missing. Looks first, so normal requests never lock the table. */
async function ensureReasonColumn() {
  if (!columnReady) {
    columnReady = (async () => {
      const rows = await sql`
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'goals' AND column_name = 'missed_reason'
      `;
      if (!rows.length) await sql`ALTER TABLE goals ADD COLUMN IF NOT EXISTS missed_reason TEXT`;
    })().catch((err) => {
      columnReady = null;
      throw err;
    });
  }
  await columnReady;
}

/** Saves why a goal was not reached; null removes it. Returns null when the goal is not this user's. */
export async function saveMissedReason(userId, goalId, reason) {
  await ensureReasonColumn();
  const rows = await sql`
    UPDATE goals SET missed_reason = ${reason}
    WHERE id = ${goalId} AND user_id = ${userId}
    RETURNING id, missed_reason
  `;
  return rows[0] || null;
}
