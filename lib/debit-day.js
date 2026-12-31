import { sql } from './db';

let columnReady = null;

/** Adds debit_day when it is missing. Looks first, so normal requests never lock the table. */
export async function ensureDebitDayColumn() {
  if (!columnReady) {
    columnReady = (async () => {
      const rows = await sql`
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'investments'
          AND column_name = 'debit_day'
      `;
      if (rows.length === 0) await sql`ALTER TABLE investments ADD COLUMN IF NOT EXISTS debit_day SMALLINT`;
    })().catch((err) => {
      columnReady = null;
      throw err;
    });
  }
  await columnReady;
}

/** Undefined when the request does not mention it, so older callers keep what is stored. Null clears it. */
export function readDebitDay(body) {
  if (!body || body.debit_day === undefined) return undefined;
  if (body.debit_day === null || body.debit_day === '') return null;
  const day = Number(body.debit_day);
  if (!Number.isInteger(day) || day < 1 || day > 31) throw new Error('Deduction day must be between 1 and 31.');
  return day;
}

export async function saveDebitDay({ investmentId, userId, debitDay }) {
  await sql`
    UPDATE investments SET debit_day = ${debitDay}
    WHERE id = ${investmentId} AND user_id = ${userId}
  `;
}
