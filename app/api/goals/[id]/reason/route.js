import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { MAX_MISSED_REASON_LENGTH } from '@/lib/goals';
import { saveMissedReason } from '@/lib/goal-reason-store';

export async function PATCH(req, { params }) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
  try {
    const body = await req.json();
    if (typeof body?.reason !== 'string') {
      return NextResponse.json({ error: 'Enter a reason.' }, { status: 400 });
    }
    const reason = body.reason.trim();
    if (reason.length > MAX_MISSED_REASON_LENGTH) {
      return NextResponse.json({ error: `The reason can be at most ${MAX_MISSED_REASON_LENGTH} characters.` }, { status: 400 });
    }
    const goal = await saveMissedReason(me.id, params.id, reason || null);
    if (!goal) return NextResponse.json({ error: 'Goal not found.' }, { status: 404 });
    return NextResponse.json({ goal });
  } catch (err) {
    console.error('save goal reason error', err);
    return NextResponse.json({ error: 'Could not save the reason.' }, { status: 500 });
  }
}
