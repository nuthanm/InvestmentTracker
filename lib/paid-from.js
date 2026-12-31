import { sql } from './db';

const MAX_LENGTH = 80;
let columnReady = null;

/** Adds paid_from when it is missing. Looks first, so normal requests never lock the table. */
export async function ensurePaidFromColumn() {
  if (!columnReady) {
    columnReady = (async () => {
      const rows = await sql`
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'investments'
          AND column_name = 'paid_from'
      `;
      if (rows.length === 0) await sql`ALTER TABLE investments ADD COLUMN IF NOT EXISTS paid_from TEXT`;
    })().catch((err) => {
      columnReady = null;
      throw err;
    });
  }
  await columnReady;
}

/** Undefined when the request does not mention it, so older callers keep what is stored. Null clears it. */
export function readPaidFrom(body) {
  if (!body || body.paid_from === undefined) return undefined;
  const value = String(body.paid_from ?? '').trim();
  if (value.length > MAX_LENGTH) throw new Error(`Paid from must be ${MAX_LENGTH} characters or fewer.`);
  return value || null;
}

export async function savePaidFrom({ investmentId, userId, paidFrom }) {
  await sql`
    UPDATE investments SET paid_from = ${paidFrom}
    WHERE id = ${investmentId} AND user_id = ${userId}
  `;
}
