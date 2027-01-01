'use client';

import { useState } from 'react';
import { inr } from '@/lib/format';
import { continuedTargetDate, goalScopeYear, goalTargetAmount, isLiquidityGoal } from '@/lib/goals';

/** Opens a past goal again under the current year. The past one stays under its own year. */
export default function ContinueGoal({ goal, year, continuedAs, movablePlans, onContinued }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState('');
  const [movePlans, setMovePlans] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pastYear = goalScopeYear(goal);
  const liquidity = isLiquidityGoal(goal);
  const planCount = movablePlans.length;

  if (continuedAs) {
    const nextYear = goalScopeYear(continuedAs);
    return (
      <p className="text-xs text-ink-mute">
        Closed. Continued {nextYear ? `in ${nextYear}` : 'as a life goal'}{continuedAs.name !== goal.name ? ` as “${continuedAs.name}”` : ''}.
      </p>
    );
  }

  const start = () => {
    setAmount(String(goalTargetAmount(goal)));
    setDate(liquidity ? '' : continuedTargetDate(goal, year));
    setMovePlans(false);
    setError('');
    setOpen(true);
  };

  const save = async (e) => {
    e.preventDefault();
    if (!(Number(amount) > 0)) { setError('Enter a target greater than zero.'); return; }
    if (!liquidity && !date) { setError('Target date is required.'); return; }
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`/api/goals/${goal.id}/continue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          goal_year: year,
          target_amount: Number(amount),
          target_date: liquidity ? null : date,
          plan_ids: movePlans ? movablePlans.map((plan) => plan.id) : [],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not continue this goal.');
      setOpen(false);
      onContinued(data.goal);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (!open) {
    return (
      <div>
        <button type="button" onClick={start} aria-label={`Continue ${goal.name} in ${year}`} className="link-more text-xs">
          Continue in {year}
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={save} noValidate className="rounded-xl border border-edge bg-paper-card p-3 space-y-3">
      <div>
        <p className="text-sm font-medium">Continue “{goal.name}” in {year}</p>
        <p className="text-xs text-ink-soft mt-0.5">The {pastYear} goal stays closed under Past years. The new one keeps its name, details and tags.</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label htmlFor={`continue-amount-${goal.id}`} className="block text-xs text-ink-soft mb-1">{liquidity ? 'Amount to keep available (₹)' : 'Target amount (₹)'}</label>
          <input id={`continue-amount-${goal.id}`} type="number" inputMode="numeric" min="0" step="any" autoFocus
            value={amount} onChange={(e) => setAmount(e.target.value)} className="field-input" />
        </div>
        {!liquidity && (
          <div>
            <label htmlFor={`continue-date-${goal.id}`} className="block text-xs text-ink-soft mb-1">Target date</label>
            <input id={`continue-date-${goal.id}`} type="date" value={date} onChange={(e) => setDate(e.target.value)} className="field-input" />
          </div>
        )}
      </div>
      {planCount > 0 && (
        <label className="flex items-start gap-2 cursor-pointer">
          <input type="checkbox" className="mt-0.5" checked={movePlans} onChange={(e) => setMovePlans(e.target.checked)} />
          <span>
            <span className="block text-sm">Move {planCount === 1 ? 'its active plan' : `its ${planCount} active plans`} to the new goal</span>
            <span className="block text-xs text-ink-soft mt-0.5">
              {movePlans
                ? `Their money will count toward ${year} and no longer toward ${pastYear}.`
                : `Left off, the ${pastYear} goal keeps its ${inr(goal.current_amount)} and the new one starts at zero.`}
            </span>
          </span>
        </label>
      )}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={() => setOpen(false)} disabled={saving} className="btn-ghost py-1.5 px-4 rounded-lg text-xs">Cancel</button>
        <button type="submit" disabled={saving} className="btn-primary py-1.5 px-4 rounded-lg text-xs font-medium">
          {saving ? 'Opening…' : `Open for ${year}`}
        </button>
      </div>
    </form>
  );
}
