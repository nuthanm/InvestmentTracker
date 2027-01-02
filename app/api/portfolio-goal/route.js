import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { loadWealthGoal, removeWealthGoal, saveWealthGoal, setWealthGoalShare } from '@/lib/wealth-goal-store';

const fail = (error, status = 400) => NextResponse.json({ error }, { status });

export async function GET() {
  const me = await getCurrentUser();
  if (!me) return fail('Not signed in.', 401);
  try {
    return NextResponse.json({ goal: await loadWealthGoal(me.id) });
  } catch (err) {
    console.error('portfolio-goal GET error', err);
    return fail('Could not load goal.', 500);
  }
}

export async function PUT(req) {
  const me = await getCurrentUser();
  if (!me) return fail('Not signed in.', 401);
  try {
    const { amount, date, show_on_share: shown } = await req.json();
    if (!amount || !(Number(amount) > 0)) return fail('Goal amount must be greater than zero.');
    if (shown !== undefined && typeof shown !== 'boolean') return fail('Choose show or hide.');
    await saveWealthGoal(me.id, { amount: Number(amount), date: date || null, shown });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('portfolio-goal PUT error', err);
    return fail('Could not save goal.', 500);
  }
}

/** Shows or hides the wealth goal on the view link and exports. Body: { show_on_share } */
export async function PATCH(req) {
  const me = await getCurrentUser();
  if (!me) return fail('Not signed in.', 401);
  try {
    const { show_on_share: shown } = await req.json();
    if (typeof shown !== 'boolean') return fail('Choose show or hide.');
    if (!(await setWealthGoalShare(me.id, shown))) return fail('Goal not found.', 404);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('portfolio-goal PATCH error', err);
    return fail('Could not change what is shared.', 500);
  }
}

export async function DELETE() {
  const me = await getCurrentUser();
  if (!me) return fail('Not signed in.', 401);
  try {
    await removeWealthGoal(me.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('portfolio-goal DELETE error', err);
    return fail('Could not remove goal.', 500);
  }
}
