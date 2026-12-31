import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { attachPartialWithdrawals, chitPrizeWithdrawnAsOf, partialWithdrawnAsOf } from '@/lib/investments';

function missingPaymentRecordsTable(err) {
  const msg = String(err?.message || '').toLowerCase();
  return msg.includes('payment_records') && msg.includes('does not exist');
}

function missingNotesColumn(err) {
  const msg = String(err?.message || '').toLowerCase();
  return msg.includes('column') && msg.includes('notes') && msg.includes('does not exist');
}

function missingGramColumns(err) {
  const msg = String(err?.message || '').toLowerCase();
  return msg.includes('rate_per_gram') || (msg.includes('grams') && msg.includes('does not exist'));
}

// GET /api/investments/[id]/payments — list all payment records for this investment
export async function GET(req, { params }) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });

  // Verify ownership
  const inv = await sql`
    SELECT id FROM investments WHERE id = ${params.id} AND user_id = ${me.id} LIMIT 1
  `;
  if (inv.length === 0) return NextResponse.json({ error: 'Not found.' }, { status: 404 });

  try {
    let records;
    try {
      records = await sql`
        SELECT id, period_label, due_date, amount, rate_per_gram, grams, grams_manual, paid, paid_at, notes
        FROM payment_records
        WHERE investment_id = ${params.id}
        ORDER BY due_date ASC
      `;
    } catch (err) {
      if (missingGramColumns(err)) {
        records = await sql`
          SELECT id, period_label, due_date, amount, NULL::numeric AS rate_per_gram, NULL::numeric AS grams, FALSE AS grams_manual, paid, paid_at, notes
          FROM payment_records
          WHERE investment_id = ${params.id}
          ORDER BY due_date ASC
        `;
      } else if (!missingNotesColumn(err)) throw err;
      else records = await sql`
        SELECT id, period_label, due_date, amount, paid, paid_at, NULL::text AS notes
        FROM payment_records
        WHERE investment_id = ${params.id}
        ORDER BY due_date ASC
      `;
    }
    return NextResponse.json({ records, writable: true });
  } catch (err) {
    if (missingPaymentRecordsTable(err)) {
      return NextResponse.json({
        records: [],
        writable: false,
        warning: 'Payment records are not available yet. Run db/migrations/2026-06-18-add-account-holder-payment-records.sql in Neon SQL Editor.',
      });
    }
    console.error('payment records list error', err);
    return NextResponse.json({ error: 'Could not load payment records.' }, { status: 500 });
  }
}

// POST /api/investments/[id]/payments — upsert a payment record (toggle paid/unpaid)
// Body: { period_label, due_date, amount, paid, paid_at? }
// A paid_at in the request replaces the stored date; without one, an already paid record keeps its date.
export async function POST(req, { params }) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });

  // Verify ownership
  const inv = await sql`
    SELECT * FROM investments WHERE id = ${params.id} AND user_id = ${me.id} LIMIT 1
  `;
  if (inv.length === 0) return NextResponse.json({ error: 'Not found.' }, { status: 404 });

  try {
    const body = await req.json();
    const { period_label, due_date, amount, paid, notes, paid_at, rate_per_gram, grams, grams_manual } = body;
    if (!period_label || !due_date || amount === undefined) {
      return NextResponse.json({ error: 'period_label, due_date, and amount are required.' }, { status: 400 });
    }

    const paidBool = !!paid;
    if (!paidBool) {
      try {
        const [paidRows, withdrawnRows] = await Promise.all([
          sql`
            SELECT period_label, amount, paid
            FROM payment_records
            WHERE investment_id = ${params.id} AND user_id = ${me.id}
          `,
          sql`
            SELECT id, investment_id, amount, withdrawn_on, notes
            FROM partial_withdrawals
            WHERE investment_id = ${params.id} AND user_id = ${me.id}
          `,
        ]);
        // Money taken from a chit's prize does not rely on which instalments are checked.
        const [plan] = attachPartialWithdrawals(inv, withdrawnRows);
        const withdrawn = partialWithdrawnAsOf(plan) - chitPrizeWithdrawnAsOf(plan);
        if (withdrawn > 0) {
          const paidAfter = paidRows.reduce((sum, row) => {
            const staysPaid = String(row.period_label) === String(period_label) ? false : !!row.paid;
            return staysPaid ? sum + Number(row.amount || 0) : sum;
          }, 0);
          if (withdrawn > paidAfter + 0.001) {
            return NextResponse.json({
              error: 'This instalment is already counted in a partial withdrawal. Remove or reduce that withdrawal before marking it unpaid.',
            }, { status: 400 });
          }
        }
      } catch (err) {
        const msg = String(err?.message || '').toLowerCase();
        if (!(msg.includes('partial_withdrawals') && msg.includes('does not exist'))) throw err;
      }
    }
    const paidAtInput = typeof paid_at === 'string' ? paid_at.trim() : '';
    let paidAt = null;
    let paidAtGiven = false;
    if (paidBool) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(paidAtInput)) {
        // Pin to noon UTC to avoid accidental date shifts when rendered in local time.
        paidAt = `${paidAtInput}T12:00:00.000Z`;
      } else if (paidAtInput) {
        const parsed = new Date(paidAtInput);
        if (!Number.isNaN(parsed.getTime())) paidAt = parsed.toISOString();
      }
      paidAtGiven = !!paidAt;
      if (!paidAt) paidAt = new Date().toISOString();
    }

    const rateValue = Number(rate_per_gram);
    const gramsValue = Number(grams);
    const ratePerGram = Number.isFinite(rateValue) && rateValue > 0 ? rateValue : null;
    const gramsHeld = Number.isFinite(gramsValue) && gramsValue > 0 ? gramsValue : null;
    const gramsManual = grams_manual === true || grams_manual === 'true';

    let rows;
    try {
      rows = await sql`
        INSERT INTO payment_records (investment_id, user_id, period_label, due_date, amount, rate_per_gram, grams, grams_manual, paid, paid_at, notes)
        VALUES (
          ${params.id}, ${me.id}, ${period_label}, ${due_date},
          ${Number(amount)}, ${ratePerGram}, ${gramsHeld}, ${gramsManual}, ${paidBool}, ${paidAt}, ${notes || null}
        )
        ON CONFLICT (investment_id, period_label)
        DO UPDATE SET
          amount = EXCLUDED.amount,
          rate_per_gram = EXCLUDED.rate_per_gram,
          grams = EXCLUDED.grams,
          grams_manual = EXCLUDED.grams_manual,
          paid = EXCLUDED.paid,
          paid_at = CASE
            WHEN NOT EXCLUDED.paid THEN NULL
            WHEN ${paidAtGiven}::boolean THEN EXCLUDED.paid_at
            ELSE COALESCE(payment_records.paid_at, EXCLUDED.paid_at)
          END,
          notes = COALESCE(EXCLUDED.notes, payment_records.notes)
        RETURNING *
      `;
    } catch (err) {
      if (missingGramColumns(err)) {
        return NextResponse.json(
          { error: 'Gold scheme grams are not available yet. Run db/migrations/2026-11-01-payment-scheme-grams.sql in Neon SQL Editor.' },
          { status: 409 }
        );
      }
      if (!missingNotesColumn(err)) throw err;
      rows = await sql`
        INSERT INTO payment_records (investment_id, user_id, period_label, due_date, amount, paid, paid_at)
        VALUES (
          ${params.id}, ${me.id}, ${period_label}, ${due_date},
          ${Number(amount)}, ${paidBool}, ${paidAt}
        )
        ON CONFLICT (investment_id, period_label)
        DO UPDATE SET
          paid = EXCLUDED.paid,
          paid_at = CASE
            WHEN NOT EXCLUDED.paid THEN NULL
            WHEN ${paidAtGiven}::boolean THEN EXCLUDED.paid_at
            ELSE COALESCE(payment_records.paid_at, EXCLUDED.paid_at)
          END
        RETURNING *, NULL::text AS notes
      `;
    }
    return NextResponse.json({ record: rows[0] });
  } catch (err) {
    if (missingPaymentRecordsTable(err)) {
      return NextResponse.json(
        { error: 'Payment records are not available yet. Run db/migrations/2026-06-18-add-account-holder-payment-records.sql in Neon SQL Editor.' },
        { status: 409 }
      );
    }
    console.error('payment record error', err);
    return NextResponse.json({ error: 'Could not save payment record.' }, { status: 500 });
  }
}
