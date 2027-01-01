import { sql } from './db';
import { isCashAccount, splitCash } from './cash-accounts';
import { isActiveInvestment } from './investment-lifecycle';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let tableReady = null;

/** Adds cash_uses when it is missing, and lets one purchase use several balances. Looks first, so normal requests never lock the tables. */
export async function ensureCashUsesTable() {
  if (!tableReady) {
    tableReady = (async () => {
      const [row] = await sql`SELECT to_regclass('idx_cash_uses_transaction_savings') IS NOT NULL AS present`;
      if (row.present) return;
      await sql.transaction([
        sql`
          CREATE TABLE IF NOT EXISTS cash_uses (
            id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            savings_id     UUID NOT NULL REFERENCES investments(id) ON DELETE CASCADE,
            investment_id  UUID NOT NULL REFERENCES investments(id) ON DELETE CASCADE,
            transaction_id UUID REFERENCES investment_transactions(id) ON DELETE CASCADE,
            amount         NUMERIC(14,2) NOT NULL CHECK (amount > 0),
            balance_after  NUMERIC(14,2) NOT NULL CONSTRAINT cash_uses_enough_balance CHECK (balance_after >= 0),
            used_on        DATE NOT NULL,
            created_at     TIMESTAMPTZ DEFAULT now()
          )
        `,
        sql`CREATE INDEX IF NOT EXISTS idx_cash_uses_savings ON cash_uses(savings_id, used_on DESC)`,
        sql`DROP INDEX IF EXISTS idx_cash_uses_transaction`,
        sql`DROP INDEX IF EXISTS idx_cash_uses_plan`,
        sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_uses_plan_savings ON cash_uses(investment_id, savings_id) WHERE transaction_id IS NULL`,
        sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_uses_transaction_savings ON cash_uses(transaction_id, savings_id)`,
      ]);
    })().catch((err) => {
      tableReady = null;
      throw err;
    });
  }
  await tableReady;
}

/**
 * Savings entries that pay, in order. Undefined when the request does not mention it, so older callers
 * keep what is stored. Null means not from a saved balance.
 */
export function readCashFrom(body) {
  if (!body || body.cash_from === undefined) return undefined;
  if (body.cash_from === null || body.cash_from === '') return null;
  const ids = [...new Set([].concat(body.cash_from).map(String))];
  if (ids.length > 500 || !ids.every((id) => UUID.test(id))) throw new Error('Pick a valid savings account.');
  return ids.length ? ids : null;
}

/** A message to show when the balance could not cover the purchase, else null. */
export function cashUseError(err) {
  const msg = String(err?.message || '');
  if (msg.includes('cash_uses_enough_balance')) return 'There is not enough saved money for this. Nothing was changed.';
  if (msg.includes('balance_after') && err?.code === '23502') return 'That savings account is no longer available. Pick another one.';
  return null;
}

/** Puts back what one purchase used, to each balance it came from. Leave transactionId null for a plan that is itself the purchase, such as an FD. */
export function refundCashQuery({ userId, investmentId, transactionId = null }) {
  return sql`
    WITH removed AS (
      DELETE FROM cash_uses c
      USING investments p
      WHERE p.id = c.investment_id AND p.user_id = ${userId}
        AND c.investment_id = ${investmentId}
        AND c.transaction_id IS NOT DISTINCT FROM ${transactionId}::uuid
      RETURNING c.savings_id, c.amount
    )
    UPDATE investments s
    SET amount = s.amount + r.amount, maturity_value = s.amount + r.amount
    FROM removed r
    WHERE s.id = r.savings_id AND s.user_id = ${userId} AND s.for_liquidity
  `;
}

/** Puts back everything a plan and all its purchases used. */
export function refundAllCashQuery({ userId, investmentId }) {
  return sql`
    WITH removed AS (
      DELETE FROM cash_uses c
      USING investments p
      WHERE p.id = c.investment_id AND p.user_id = ${userId} AND c.investment_id = ${investmentId}
      RETURNING c.savings_id, c.amount
    ), totals AS (
      SELECT savings_id, SUM(amount) AS amount FROM removed GROUP BY savings_id
    )
    UPDATE investments s
    SET amount = s.amount + t.amount, maturity_value = s.amount + t.amount
    FROM totals t
    WHERE s.id = t.savings_id AND s.user_id = ${userId} AND s.for_liquidity
  `;
}

/** Forgets which balances paid for a plan and its purchases without changing those balances. */
export function forgetCashUseQuery({ userId, investmentId }) {
  return sql`
    DELETE FROM cash_uses c
    USING investments p
    WHERE p.id = c.investment_id AND p.user_id = ${userId} AND c.investment_id = ${investmentId}
  `;
}

/**
 * Lowers a balance for a purchase. Run it in the same transaction as the purchase: when the account is
 * gone or short of money, balance_after breaks its rule and everything rolls back.
 */
function spendCashQuery({ userId, savingsId, investmentId, transactionId = null, amount, usedOn }) {
  return sql`
    WITH debited AS (
      UPDATE investments
      SET amount = amount - ${amount}::numeric, maturity_value = amount - ${amount}::numeric
      WHERE id = ${savingsId} AND user_id = ${userId} AND for_liquidity AND type_code = 'OT'
      RETURNING amount
    )
    INSERT INTO cash_uses (savings_id, investment_id, transaction_id, amount, balance_after, used_on)
    VALUES (
      ${savingsId}, ${investmentId}, ${transactionId}::uuid, ${amount}::numeric,
      (SELECT amount FROM debited), ${usedOn}::date
    )
  `;
}

/**
 * Queries that take a purchase out of one or more balances, in the order given. `uses` is what the same
 * transaction puts back first, so it can be spent again.
 */
export async function spendCashQueries({ userId, savingsIds, investmentId, transactionId = null, amount, usedOn, uses = [] }) {
  const rows = await sql`
    SELECT id, amount FROM investments
    WHERE user_id = ${userId} AND for_liquidity AND type_code = 'OT' AND id = ANY(${savingsIds}::uuid[])
  `;
  const entries = savingsIds.flatMap((id) => {
    const row = rows.find((item) => item.id === id);
    if (!row) return [];
    const back = uses.filter((use) => use.savings_id === id).reduce((sum, use) => sum + Number(use.amount), 0);
    return [{ id, available: Number(row.amount) + back }];
  });
  const { parts, short } = splitCash(entries, amount);
  // Same wording as the database rule, so cashUseError explains both.
  if (short > 0) throw new Error('cash_uses_enough_balance');
  return parts.map((part) => spendCashQuery({
    userId, savingsId: part.id, investmentId, transactionId, amount: part.amount, usedOn,
  }));
}

/** Queries that bring a purchase's cash in line after an edit. `cashFrom` undefined keeps the accounts it had. */
export async function changeCashQueries({ userId, investmentId, transactionId = null, cashFrom, amount, usedOn }) {
  const uses = await sql`
    SELECT c.savings_id, c.amount, c.used_on
    FROM cash_uses c
    JOIN investments p ON p.id = c.investment_id
    WHERE p.user_id = ${userId} AND c.investment_id = ${investmentId}
      AND c.transaction_id IS NOT DISTINCT FROM ${transactionId}::uuid
  `;
  const usedIds = uses.map((use) => use.savings_id);
  const savingsIds = (cashFrom === undefined ? usedIds : cashFrom) || [];
  if (uses.length === 0 && savingsIds.length === 0) return [];
  const used = uses.reduce((sum, use) => sum + Math.round(Number(use.amount) * 100), 0);
  if (uses.length > 0 && used === Math.round(Number(amount) * 100) && usedIds.every((id) => savingsIds.includes(id))) {
    if (uses.every((use) => use.used_on === usedOn)) return [];
    return [sql`
      UPDATE cash_uses SET used_on = ${usedOn}::date
      WHERE investment_id = ${investmentId} AND transaction_id IS NOT DISTINCT FROM ${transactionId}::uuid
    `];
  }
  const refund = refundCashQuery({ userId, investmentId, transactionId });
  if (savingsIds.length === 0) return [refund];
  return [refund, ...await spendCashQueries({ userId, savingsIds, investmentId, transactionId, amount, usedOn, uses })];
}

/** Balances a purchase can be paid from. */
export async function loadCashAccounts(userId) {
  const rows = await sql`SELECT * FROM investments WHERE user_id = ${userId} ORDER BY sort_order ASC NULLS LAST, created_at DESC`;
  return rows
    .filter((row) => isCashAccount(row) && isActiveInvestment(row))
    .map((row) => ({
      id: row.id,
      name: row.plan_name,
      bank: row.bank,
      balance: Number(row.amount),
      as_of: row.start_date,
      holder: row.account_holder,
      nominee: row.nominee,
      goal_id: row.goal_id,
    }));
}

function missingTable(err) {
  return err?.code === '42P01' && String(err.message).includes('cash_uses');
}

/** Which balances paid for this plan and its purchases. */
export async function loadCashUsedBy(userId, investmentId) {
  try {
    return await sql`
      SELECT c.id, c.transaction_id, c.savings_id, c.amount, s.plan_name AS savings_name
      FROM cash_uses c
      JOIN investments s ON s.id = c.savings_id
      WHERE c.investment_id = ${investmentId} AND s.user_id = ${userId}
    `;
  } catch (err) {
    if (missingTable(err)) return [];
    throw err;
  }
}

/** Where the money from this balance went. */
export async function loadCashSpentFrom(userId, savingsId) {
  try {
    return await sql`
      SELECT c.id, c.amount, c.used_on, c.investment_id, p.plan_name, p.type_code, p.custom_type
      FROM cash_uses c
      JOIN investments p ON p.id = c.investment_id
      WHERE c.savings_id = ${savingsId} AND p.user_id = ${userId}
      ORDER BY c.used_on DESC, c.created_at DESC
    `;
  } catch (err) {
    if (missingTable(err)) return [];
    throw err;
  }
}
