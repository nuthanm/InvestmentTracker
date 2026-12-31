import Link from 'next/link';
import Icon from '@/components/Icon';
import { inr, fmtDate } from '@/lib/format';

function BankCard({ bank, until }) {
  const inParts = bank.firstAmount < bank.upcoming;
  return (
    <div className="min-w-0 rounded-xl border border-edge bg-paper-tint/60 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold min-w-0 break-words">{bank.label}</h3>
        <p className="text-lg font-semibold tabular-nums whitespace-nowrap">{inr(bank.total)}</p>
      </div>
      {bank.other && <p className="text-xs text-ink-soft mt-0.5">Edit these plans and fill in “Paid from” to count them under a bank.</p>}
      {bank.overdue > 0 && <p className="text-xs text-danger font-medium mt-0.5">{inr(bank.overdue)} overdue, pay now</p>}
      {bank.firstDate && (
        <p className="text-xs text-ember-600 font-medium mt-0.5">
          {inParts ? `First ${inr(bank.firstAmount)}` : inr(bank.upcoming)} on or before {fmtDate(bank.firstDate)}
        </p>
      )}
      {inParts && <p className="text-xs text-ember-600 font-medium mt-0.5">All {inr(bank.total)} on or before {fmtDate(bank.lastDate)}</p>}
      {bank.later > 0 && <p className="text-xs text-ink-soft mt-0.5">{bank.later < bank.total ? `${inr(bank.later)} of this is due` : 'Due'} after {fmtDate(until)}, so not in the total above</p>}
      <ul className="mt-2 pt-1.5 border-t border-edge">
        {bank.rows.map((row) => (
          <li key={row.key}>
            <Link href={`/investments/${row.id}`} className="flex items-baseline justify-between gap-3 py-1 text-xs hover:underline">
              <span className="min-w-0">
                <span className="block break-words">{row.name}</span>
                <span className={row.overdue ? 'text-danger' : 'text-ink-mute'}>{row.overdue ? 'Was due' : 'By'} {fmtDate(row.date)}</span>
              </span>
              <span className="tabular-nums font-medium whitespace-nowrap">{inr(row.amount)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** How much to keep in each bank for the coming month's contributions, and by when. */
export default function BankDues({ dues }) {
  if (!dues.banks.length) return null;
  return (
    <section className="bg-paper-card border border-edge rounded-2xl p-4 md:p-5 mb-5" aria-labelledby="bank-dues-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-3">
        <div>
          <h2 id="bank-dues-title" className="section-title"><Icon name="wallet" />Keep ready in each bank</h2>
          <p className="text-xs text-ink-mute mt-0.5">Unpaid contributions due up to {fmtDate(dues.until)}</p>
        </div>
        <div className="text-sm text-ink-soft sm:text-right">
          <p>Total <b className="text-lg text-ink font-semibold tabular-nums">{inr(dues.total)}</b></p>
          {dues.laterTotal > 0 && <p className="text-xs">+ {inr(dues.laterTotal)} due later</p>}
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-2.5 items-start">
        {dues.banks.map((bank) => <BankCard key={bank.key} bank={bank} until={dues.until} />)}
      </div>
    </section>
  );
}
