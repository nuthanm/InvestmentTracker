'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import CashSourceField from '@/components/CashSourceField';
import { cashFromFor, defaultCashChoice } from '@/lib/cash-accounts';
import { fmtDate, inrPaise, toDateInput } from '@/lib/format';

/** Deposits of a flexi RD, and a form to add one. `fromId` is the savings entry the page was opened from. */
export default function FlexiDeposits({ investment, deposits, cashAccounts, cashUses, writable, fromId = null }) {
  const router = useRouter();
  const from = cashAccounts.find((account) => account.id === fromId);
  const [amount, setAmount] = useState(from ? String(from.balance) : '');
  const [date, setDate] = useState(() => toDateInput(new Date()));
  const [cashChoice, setCashChoice] = useState(from ? defaultCashChoice(cashAccounts, { firstId: fromId }) : '');
  const [confirmId, setConfirmId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const send = async (url, options, fallback) => {
    setError('');
    setBusy(true);
    try {
      const res = await fetch(url, options);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || fallback);
      router.refresh();
      return true;
    } catch (err) {
      setError(err.message || fallback);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async (e) => {
    e.preventDefault();
    const saved = await send(`/api/investments/${investment.id}/deposits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: Number(amount),
        deposited_on: date,
        cash_from: cashFromFor(cashAccounts, cashChoice, { firstId: fromId }),
      }),
    }, 'Could not save the deposit.');
    if (!saved) return;
    setAmount('');
    setCashChoice('');
    if (fromId) router.replace(`/investments/${investment.id}`);
  };

  const remove = async (id) => {
    if (await send(`/api/investments/${investment.id}/deposits?depositId=${id}`, { method: 'DELETE' }, 'Could not delete the deposit.')) setConfirmId(null);
  };

  return (
    <section id="deposits" className="mb-5">
      <div className="flex items-center justify-between mb-2">
        <p className="text-xs tracking-wider text-ink-mute uppercase">Deposits</p>
        <span className="text-xs text-ink-soft">{deposits.length} {deposits.length === 1 ? 'deposit' : 'deposits'} · {inrPaise(investment.amount)}</span>
      </div>
      {error && <p role="alert" className="text-xs text-danger mb-2">{error}</p>}

      {writable && (
        <form onSubmit={add} className="bg-paper-card border border-edge rounded-2xl p-3.5 mb-3 space-y-3">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="deposit-amount" className="block text-xs text-ink-soft mb-1.5">Add a deposit (₹)</label>
              <input id="deposit-amount" type="number" min="0.01" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} className="field-input" placeholder="10000" />
            </div>
            <div>
              <label htmlFor="deposit-date" className="block text-xs text-ink-soft mb-1.5">Deposited on</label>
              <input id="deposit-date" type="date" required min={investment.start_date} value={date} onChange={(e) => setDate(e.target.value)} className="field-input" />
            </div>
          </div>
          <CashSourceField accounts={cashAccounts} value={cashChoice} onChange={setCashChoice} amount={Number(amount) || 0} date={date} firstId={fromId} amountLabel="Goes into this RD" />
          <div className="flex justify-end">
            <button type="submit" disabled={busy} className="btn-primary py-2 px-4 rounded-lg text-sm font-medium">{busy ? 'Saving…' : 'Save deposit'}</button>
          </div>
        </form>
      )}

      <div className="bg-paper-card border border-edge rounded-2xl overflow-hidden">
        {deposits.length === 0 && <p className="px-4 py-6 text-sm text-ink-soft text-center">No deposits yet.</p>}
        {deposits.map((row, idx) => {
          const uses = cashUses.filter((use) => use.transaction_id === row.id);
          return (
            <div key={row.id} className={`flex items-center gap-3 px-3.5 py-2.5 ${idx > 0 ? 'border-t border-edge' : ''}`}>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium">{fmtDate(row.deposited_on)}</p>
                <PaidFromSavings uses={uses} />
              </div>
              <p className="text-sm font-medium">{inrPaise(row.amount)}</p>
              {writable && (confirmId === row.id ? (
                <span className="flex items-center gap-3 text-xs">
                  {uses.length > 0 && <span className="text-ink-soft">Money goes back to savings.</span>}
                  <button type="button" onClick={() => setConfirmId(null)} disabled={busy} className="text-ink-soft hover:underline">Keep</button>
                  <button type="button" onClick={() => remove(row.id)} disabled={busy} className="text-danger font-medium hover:underline">Yes, delete</button>
                </span>
              ) : (
                <button type="button" onClick={() => setConfirmId(row.id)} className="text-xs text-ink-soft hover:text-danger">Delete</button>
              ))}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** "Paid from" line for one purchase, which may have used several savings entries. */
export function PaidFromSavings({ uses, className = 'mt-0.5' }) {
  if (uses.length === 0) return null;
  return (
    <p className={`text-xs text-ink-soft ${className}`}>
      Paid from {uses.map((use, idx) => (
        <span key={use.id}>
          {idx > 0 && ', '}
          <Link href={`/investments/${use.savings_id}`} className="text-sky-700 hover:underline">{use.savings_name}</Link>
          {uses.length > 1 && ` ${inrPaise(use.amount)}`}
        </span>
      ))}
    </p>
  );
}
