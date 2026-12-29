import { sql } from './db';

let ready = null;

export async function ensureMetalGoalTables() {
  if (!ready) {
    ready = (async () => {
      const found = await sql`
        SELECT 1 AS present
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND ((table_name = 'user_settings' AND column_name IN ('gold_target_g', 'silver_target_g', 'gold_goal_on_share', 'silver_goal_on_share'))
            OR (table_name = 'metal_goals' AND column_name = 'show_on_share'))
      `;
      if (found.length === 5) return;
      await sql`
        CREATE TABLE IF NOT EXISTS user_settings (
          user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          overall_goal_amount NUMERIC(14,2),
          overall_goal_date DATE,
          updated_at TIMESTAMPTZ DEFAULT now()
        )
      `;
      await sql`
        ALTER TABLE user_settings
          ADD COLUMN IF NOT EXISTS gold_target_g NUMERIC(10,3),
          ADD COLUMN IF NOT EXISTS silver_target_g NUMERIC(10,3),
          ADD COLUMN IF NOT EXISTS gold_goal_on_share BOOLEAN NOT NULL DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS silver_goal_on_share BOOLEAN NOT NULL DEFAULT FALSE
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS metal_goals (
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          metal TEXT NOT NULL CHECK (metal IN ('GOLD', 'SILV')),
          person_key TEXT NOT NULL,
          person TEXT NOT NULL,
          target_g NUMERIC(10,3) NOT NULL CHECK (target_g > 0),
          show_on_share BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMPTZ DEFAULT now(),
          PRIMARY KEY (user_id, metal, person_key)
        )
      `;
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  await ready;
}

/** Every gold and silver goal. `person` is null for the overall goal, which comes first for its metal. */
export async function loadMetalGoals(userId) {
  await ensureMetalGoalTables();
  const [settings, people] = await Promise.all([
    sql`
      SELECT gold_target_g, silver_target_g, gold_goal_on_share, silver_goal_on_share
      FROM user_settings WHERE user_id = ${userId}
    `,
    sql`
      SELECT metal, person, target_g, show_on_share
      FROM metal_goals WHERE user_id = ${userId}
      ORDER BY created_at ASC, person ASC
    `,
  ]);
  const row = settings[0] || {};
  return ['GOLD', 'SILV'].flatMap((metal) => {
    const target = Number(metal === 'GOLD' ? row.gold_target_g : row.silver_target_g) || 0;
    const shown = metal === 'GOLD' ? row.gold_goal_on_share : row.silver_goal_on_share;
    return [
      ...(target > 0 ? [{ metal, person: null, target_g: target, show_on_share: !!shown }] : []),
      ...people.filter((goal) => goal.metal === metal).map((goal) => ({
        metal, person: goal.person, target_g: Number(goal.target_g), show_on_share: !!goal.show_on_share,
      })),
    ];
  });
}

/** Replaces all goals of one metal in a single transaction. */
export async function saveMetalGoals(userId, metal, goals) {
  await ensureMetalGoalTables();
  const overall = goals.find((goal) => goal.person == null);
  const target = overall ? overall.target_g : null;
  const shown = !!overall?.show_on_share;
  const people = goals.filter((goal) => goal.person != null);
  const gold = metal === 'GOLD';
  await sql.transaction([
    sql`
      INSERT INTO user_settings (user_id, gold_target_g, gold_goal_on_share, silver_target_g, silver_goal_on_share, updated_at)
      VALUES (${userId}, ${gold ? target : null}, ${gold && shown}, ${gold ? null : target}, ${!gold && shown}, now())
      ON CONFLICT (user_id) DO UPDATE SET
        gold_target_g = CASE WHEN ${gold}::boolean THEN EXCLUDED.gold_target_g ELSE user_settings.gold_target_g END,
        gold_goal_on_share = CASE WHEN ${gold}::boolean THEN EXCLUDED.gold_goal_on_share ELSE user_settings.gold_goal_on_share END,
        silver_target_g = CASE WHEN ${gold}::boolean THEN user_settings.silver_target_g ELSE EXCLUDED.silver_target_g END,
        silver_goal_on_share = CASE WHEN ${gold}::boolean THEN user_settings.silver_goal_on_share ELSE EXCLUDED.silver_goal_on_share END,
        updated_at = now()
    `,
    sql`
      DELETE FROM metal_goals
      WHERE user_id = ${userId} AND metal = ${metal} AND NOT (person_key = ANY(${people.map((goal) => goal.person_key)}))
    `,
    ...people.map((goal) => sql`
      INSERT INTO metal_goals (user_id, metal, person_key, person, target_g, show_on_share)
      VALUES (${userId}, ${metal}, ${goal.person_key}, ${goal.person}, ${goal.target_g}, ${goal.show_on_share})
      ON CONFLICT (user_id, metal, person_key) DO UPDATE
      SET person = EXCLUDED.person, target_g = EXCLUDED.target_g, show_on_share = EXCLUDED.show_on_share
    `),
  ]);
}

export async function setMetalGoalShare(userId, metal, personKeyValue, shown) {
  await ensureMetalGoalTables();
  let rows;
  if (personKeyValue != null) {
    rows = await sql`
      UPDATE metal_goals SET show_on_share = ${shown}
      WHERE user_id = ${userId} AND metal = ${metal} AND person_key = ${personKeyValue}
      RETURNING person_key
    `;
  } else if (metal === 'GOLD') {
    rows = await sql`UPDATE user_settings SET gold_goal_on_share = ${shown} WHERE user_id = ${userId} RETURNING user_id`;
  } else {
    rows = await sql`UPDATE user_settings SET silver_goal_on_share = ${shown} WHERE user_id = ${userId} RETURNING user_id`;
  }
  return rows.length > 0;
}
