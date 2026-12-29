import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { ensureShareColumns } from '@/lib/share-store';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Hides or shows investments or goals on the private view link. */
export async function PATCH(req) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });

  try {
    const { kind, ids, hidden } = await req.json();
    if (kind !== 'investment' && kind !== 'goal') {
      return NextResponse.json({ error: 'Choose investments or goals.' }, { status: 400 });
    }
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 1000 || !ids.every((id) => UUID.test(String(id)))) {
      return NextResponse.json({ error: 'Choose at least one item.' }, { status: 400 });
    }
    if (typeof hidden !== 'boolean') {
      return NextResponse.json({ error: 'Choose hide or show.' }, { status: 400 });
    }

    await ensureShareColumns();
    const rows = kind === 'investment'
      ? await sql`
          UPDATE investments SET hide_from_share = ${hidden}
          WHERE user_id = ${me.id} AND id = ANY(${ids})
          RETURNING id
        `
      : await sql`
          UPDATE goals SET hide_from_share = ${hidden}
          WHERE user_id = ${me.id} AND id = ANY(${ids})
          RETURNING id
        `;
    if (rows.length === 0) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
    return NextResponse.json({ ids: rows.map((row) => row.id), hidden });
  } catch (err) {
    console.error('share visibility error', err);
    return NextResponse.json({ error: 'Could not change what the link shows.' }, { status: 500 });
  }
}
