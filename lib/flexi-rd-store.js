import { sql } from './db';

export async function loadDeposits(userId, investmentId) {
  return sql`
    SELECT id, trade_date AS deposited_on, total_amount AS amount, notes
    FROM investment_transactions
    WHERE investment_id = ${investmentId} AND user_id = ${userId} AND transaction_type = 'deposit'
    ORDER BY trade_date DESC, created_at DESC
  `;
}

export function insertDepositQuery({ id, investmentId, userId, amount, depositedOn, ip = null, userAgent = null }) {
  return sql`
    WITH inserted AS (
      INSERT INTO investment_transactions (id, investment_id, user_id, transaction_type, trade_date, total_amount)
      VALUES (${id}, ${investmentId}, ${userId}, 'deposit', ${depositedOn}, ${amount})
      RETURNING *
    )
    INSERT INTO investment_transaction_audit (investment_id, user_id, transaction_id, action, after_data, ip_address, user_agent)
    SELECT investment_id, user_id, id, 'create', to_jsonb(inserted), ${ip}::text, ${userAgent}::text FROM inserted
  `;
}

export function deleteDepositQuery({ id, investmentId, userId, ip = null, userAgent = null }) {
  return sql`
    WITH deleted AS (
      DELETE FROM investment_transactions
      WHERE id = ${id} AND investment_id = ${investmentId} AND user_id = ${userId} AND transaction_type = 'deposit'
      RETURNING *
    )
    INSERT INTO investment_transaction_audit (investment_id, user_id, transaction_id, action, before_data, ip_address, user_agent)
    SELECT investment_id, user_id, id, 'delete', to_jsonb(deleted), ${ip}::text, ${userAgent}::text FROM deleted
  `;
}

/** Drops the deposit list once the plan stops being a flexi RD, such as when it becomes a bank balance. */
export function clearDepositsQuery({ investmentId, userId }) {
  return sql`
    DELETE FROM investment_transactions
    WHERE investment_id = ${investmentId} AND user_id = ${userId} AND transaction_type = 'deposit'
  `;
}

export function saveDepositTotalsQuery({ investmentId, userId, amount, maturityValue }) {
  return sql`
    UPDATE investments SET amount = ${amount}, maturity_value = ${maturityValue}
    WHERE id = ${investmentId} AND user_id = ${userId}
  `;
}
