import { randomUUID } from 'crypto';
import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { ensureCashUsesTable, readCashFrom, refundCashQuery, spendCashQueries } from '@/lib/cash-use';
import { depositTotal, depositsValueOn, isFlexiRd } from '@/lib/flexi-rd';
import { deleteDepositQuery, insertDepositQuery, loadDeposits, saveDepositTotalsQuery } from '@/lib/flexi-rd-store';
import { isActiveInvestment } from '@/lib/investment-lifecycle';
import { requestMeta, transactionErrorResponse } from '@/lib/investment-transactions';

const fail = (error, status = 400) => NextResponse.json({ error }, { status });

async function loadFlexiRd(userId, investmentId) {
  const [plan] = await sql`SELECT * FROM investments WHERE id = ${investmentId} AND user_id = ${userId}`;
  if (!plan) return { error: fail('Not found.', 404) };
  if (!isFlexiRd(plan)) return { error: fail('Deposits are only for a flexi RD.') };
  if (!isActiveInvestment(plan)) return { error: fail('This RD is closed or has matured, so its deposits cannot change.') };
  return { plan };
}

function totalsQuery(userId, plan, deposits) {
  return saveDepositTotalsQuery({
    investmentId: plan.id,
    userId,
    amount: depositTotal(deposits),
    maturityValue: depositsValueOn(deposits, { ratePct: plan.rate_pct, on: plan.maturity_date, compounding: plan.compounding }),
  });
}

async function withdrawnTotal(userId, investmentId) {
  try {
    const [row] = await sql`
      SELECT COALESCE(SUM(amount), 0) AS total FROM partial_withdrawals
      WHERE investment_id = ${investmentId} AND user_id = ${userId}
    `;
    return Number(row.total);
  } catch (err) {
    if (err?.code === '42P01') return 0;
    throw err;
  }
}

export async function POST(req, { params }) {
  const me = await getCurrentUser();
  if (!me) return fail('Not signed in.', 401);

  try {
    const { plan, error } = await loadFlexiRd(me.id, params.id);
    if (error) return error;

    const body = await req.json();
    const amount = Math.round(Number(body.amount) * 100) / 100;
    const depositedOn = String(body.deposited_on || '');
    if (!(amount > 0)) return fail('Deposit must be greater than zero.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(depositedOn) || Number.isNaN(Date.parse(depositedOn))) return fail('Pick the deposit date.');
    if (depositedOn < plan.start_date) return fail('The deposit date cannot be before the RD started.');
    if (depositedOn >= plan.maturity_date) return fail('The deposit date must be before the RD matures.');
    let cashFrom;
    try {
      cashFrom = readCashFrom(body);
    } catch (err) {
      return fail(err.message);
    }

    await ensureCashUsesTable();
    const id = randomUUID();
    const deposits = [...await loadDeposits(me.id, plan.id), { id, amount, deposited_on: depositedOn }];
    const spend = cashFrom
      ? await spendCashQueries({ userId: me.id, savingsIds: cashFrom, investmentId: plan.id, transactionId: id, amount, usedOn: depositedOn })
      : [];
    await sql.transaction([
      insertDepositQuery({ id, investmentId: plan.id, userId: me.id, amount, depositedOn, ...requestMeta(req) }),
      totalsQuery(me.id, plan, deposits),
      ...spend,
    ]);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return transactionErrorResponse(err, 'Could not save the deposit.');
  }
}

export async function DELETE(req, { params }) {
  const me = await getCurrentUser();
  if (!me) return fail('Not signed in.', 401);

  try {
    const { plan, error } = await loadFlexiRd(me.id, params.id);
    if (error) return error;

    const id = new URL(req.url).searchParams.get('depositId');
    const deposits = await loadDeposits(me.id, plan.id);
    const remaining = deposits.filter((row) => row.id !== id);
    if (remaining.length === deposits.length) return fail('Deposit not found.', 404);
    if (await withdrawnTotal(me.id, plan.id) > depositTotal(remaining)) {
      return fail('Money from this deposit is already recorded as withdrawn. Remove that withdrawal first.');
    }

    await ensureCashUsesTable();
    await sql.transaction([
      refundCashQuery({ userId: me.id, investmentId: plan.id, transactionId: id }),
      deleteDepositQuery({ id, investmentId: plan.id, userId: me.id, ...requestMeta(req) }),
      totalsQuery(me.id, plan, remaining),
    ]);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return transactionErrorResponse(err, 'Could not delete the deposit.');
  }
}
