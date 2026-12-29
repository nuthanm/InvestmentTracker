import { sql } from './db';

let columnsReady = null;

/** Adds hide_from_share when it is missing. Looks first, so normal requests never lock the tables. */
export async function ensureShareColumns() {
  if (!columnsReady) {
    columnsReady = (async () => {
      const rows = await sql`
        SELECT table_name
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name IN ('investments', 'goals')
          AND column_name = 'hide_from_share'
      `;
      const present = new Set(rows.map((row) => row.table_name));
      if (!present.has('investments')) {
        await sql`ALTER TABLE investments ADD COLUMN IF NOT EXISTS hide_from_share BOOLEAN NOT NULL DEFAULT FALSE`;
      }
      if (!present.has('goals')) {
        await sql`ALTER TABLE goals ADD COLUMN IF NOT EXISTS hide_from_share BOOLEAN NOT NULL DEFAULT FALSE`;
      }
    })().catch((err) => {
      columnsReady = null;
      throw err;
    });
  }
  await columnsReady;
}
