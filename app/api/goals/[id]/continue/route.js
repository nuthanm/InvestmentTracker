import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { goalScopeYear, isLiquidityGoal, parseGoalYear } from '@/lib/goals';
import { continueGoal, findGoal } from '@/lib/goal-continue-store';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function isRealDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Opens a past year's goal again under a later year. The past goal stays as it is. */
export async function POST(req, { params }) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
  try {
    const body = await req.json();
    const source = UUID.test(params.id) ? await findGoal(me.id, params.id) : null;
    if (!source) return NextResponse.json({ error: 'Goal not found.' }, { status: 404 });

    const sourceYear = goalScopeYear(source);
    const year = parseGoalYear(body?.goal_year, { allowNull: false });
    if (sourceYear == null) {
      return NextResponse.json({ error: 'Only a year goal can be continued in another year.' }, { status: 400 });
    }
    if (year === undefined || year <= sourceYear) {
      return NextResponse.json({ error: `Choose a year after ${sourceYear}.` }, { status: 400 });
    }
    const amount = Number(body.target_amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ error: 'Target amount must be greater than zero.' }, { status: 400 });
    }
    const liquidity = isLiquidityGoal(source);
    if (!liquidity && !isRealDate(body.target_date)) {
      return NextResponse.json({ error: 'Target date is required.' }, { status: 400 });
    }
    const planIds = body.plan_ids ?? [];
    if (!Array.isArray(planIds) || !planIds.every((id) => UUID.test(id))) {
      return NextResponse.json({ error: 'Could not read the plans to move.' }, { status: 400 });
    }

    const goal = await continueGoal(me.id, source, {
      year,
      amount,
      date: liquidity ? null : body.target_date,
      planIds,
    });
    if (!goal) {
      return NextResponse.json({ error: 'This goal was already continued. Refresh the page to see it.' }, { status: 409 });
    }
    return NextResponse.json({ goal });
  } catch (err) {
    console.error('continue goal error', err);
    return NextResponse.json({ error: 'Could not continue this goal.' }, { status: 500 });
  }
}
