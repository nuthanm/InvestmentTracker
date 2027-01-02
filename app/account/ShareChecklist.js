'use client';

import { useEffect, useMemo, useState } from 'react';
import Icon from '@/components/Icon';
import { inr, labelFor } from '@/lib/format';
import { summarizePortfolio } from '@/lib/portfolio-summary';
import { effectiveInvestedSoFar } from '@/lib/investments';
import { isClosedInvestment } from '@/lib/investment-lifecycle';
import { goalHiddenByPlans, isHiddenFromShare, saveShareVisibility } from '@/lib/share-visibility';
import { METALS, formatGrams } from '@/lib/metal-goals';
import { hasTag, investmentTags, tagKey } from '@/lib/tags';

const holderOf = (investment) => String(investment.account_holder || '').trim() || 'Self';

function uniqueBy(values, keyOf) {
  const seen = new Map();
  values.forEach((value) => { if (!seen.has(keyOf(value))) seen.set(keyOf(value), value); });
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

function matchesFilter(investment, filter) {
  if (filter === 'all') return true;
  const split = filter.indexOf(':');
  const kind = filter.slice(0, split);
  const value = filter.slice(split + 1);
  if (kind === 'holder') return holderOf(investment).toLowerCase() === value.toLowerCase();
  if (kind === 'type') return labelFor(investment) === value;
  return hasTag(investment, value);
}

/** Pick what the private view link, PDF and CSV show, with the totals the viewer will see. */
export default function ShareChecklist() {
  const [open, setOpen] = useState(false);
  const [investments, setInvestments] = useState(null);
  const [goals, setGoals] = useState([]);
  const [metalGoals, setMetalGoals] = useState([]);
  const [wealthGoal, setWealthGoal] = useState(null);
  const [filter, setFilter] = useState('all');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const read = async (url) => {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(url);
      return res.json();
    };
    Promise.all([read('/api/investments'), read('/api/goals'), read('/api/metal-goals'), read('/api/portfolio-goal')])
      .then(([i, g, m, w]) => {
        if (cancelled) return;
        setInvestments(i.investments || []);
        setGoals(g.goals || []);
        setMetalGoals(m.goals || []);
        setWealthGoal(w.goal);
      })
      .catch(() => { if (!cancelled) setLoadError('Could not load what the link shows. Refresh to try again.'); });
    return () => { cancelled = true; };
  }, []);

  const plans = useMemo(() => investments || [], [investments]);
  const visible = useMemo(() => plans.filter((plan) => !isHiddenFromShare(plan)), [plans]);
  const summary = useMemo(() => summarizePortfolio(visible), [visible]);
  const options = useMemo(() => ({
    holders: uniqueBy(plans.map(holderOf), (name) => name.toLowerCase()),
    types: uniqueBy(plans.map(labelFor), (name) => name),
    tags: uniqueBy(plans.flatMap((plan) => investmentTags(plan).map((tag) => tag.name)), tagKey),
  }), [plans]);

  const listed = plans.filter((plan) => matchesFilter(plan, filter));
  const listedShown = listed.filter((plan) => !isHiddenFromShare(plan));
  const listedHidden = listed.filter(isHiddenFromShare);

  const change = async (kind, items, hidden) => {
    if (!items.length) return;
    setSaving(true);
    setError('');
    try {
      const saved = await saveShareVisibility({ kind, ids: items.map((item) => item.id), hidden });
      const ids = new Set(saved.ids);
      const apply = (list) => list.map((item) => (ids.has(item.id) ? { ...item, hide_from_share: hidden } : item));
      if (kind === 'goal') setGoals(apply);
      else setInvestments(apply);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleMetalGoal = async (goal) => {
    setSaving(true);
    setError('');
    try {
      const shown = !goal.show_on_share;
      const res = await fetch('/api/metal-goals', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ metal: goal.metal, person: goal.person, show_on_share: shown }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not change what the link shows.');
      setMetalGoals((list) => list.map((item) => (item === goal ? { ...item, show_on_share: shown } : item)));
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleWealthGoal = async () => {
    setSaving(true);
    setError('');
    try {
      const shown = !wealthGoal.show_on_share;
      const res = await fetch('/api/portfolio-goal', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ show_on_share: shown }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not change what is shared.');
      setWealthGoal({ ...wealthGoal, show_on_share: shown });
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (loadError) return <p className="text-xs text-danger mt-3">{loadError}</p>;
  if (!investments) return <div className="skel h-14 rounded-xl mt-4" aria-hidden="true" />;
  if (!plans.length && !goals.length && !metalGoals.length && !wealthGoal) return null;

  const totals = [
    ['Cash', summary.cash.held],
    ['Gold', summary.gold.held],
    ['Silver', summary.silver.held],
    ['Overall', summary.overall.held],
  ];

  return (
    <div className="mt-4 pt-4 border-t border-edge">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm">What the link and exports show</p>
          <p className="text-xs text-ink-soft mt-1">
            {visible.length} of {plans.length} {plans.length === 1 ? 'plan' : 'plans'} shown. The link, PDF and CSV include only these. You always see everything when signed in.
          </p>
        </div>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="share-checklist" className="text-xs px-3 py-2 rounded-lg border border-edge whitespace-nowrap">
          {open ? 'Done' : 'Choose what to show'}
        </button>
      </div>

      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3" aria-live="polite">
        {totals.map(([label, amount]) => (
          <div key={label} className="rounded-lg bg-paper-tint px-2.5 py-2 min-w-0">
            <dt className="text-2xs text-ink-mute">{label} on link</dt>
            <dd className="text-sm font-medium tabular-nums break-words">{inr(amount)}</dd>
          </div>
        ))}
      </dl>

      {open && (
        <div id="share-checklist" className="mt-4">
          {error && <p role="alert" className="text-xs text-danger mb-2">{error}</p>}

          {plans.length > 0 && (
            <>
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <label htmlFor="share-filter" className="sr-only">Show plans for</label>
                <select id="share-filter" value={filter} onChange={(e) => setFilter(e.target.value)} className="field-input text-xs !w-auto max-w-full">
                  <option value="all">All plans</option>
                  <optgroup label="Account holder">
                    {options.holders.map((name) => <option key={name} value={`holder:${name}`}>{name}</option>)}
                  </optgroup>
                  <optgroup label="Type">
                    {options.types.map((name) => <option key={name} value={`type:${name}`}>{name}</option>)}
                  </optgroup>
                  {options.tags.length > 0 && (
                    <optgroup label="Tag">
                      {options.tags.map((name) => <option key={name} value={`tag:${name}`}>{name}</option>)}
                    </optgroup>
                  )}
                </select>
                <button type="button" onClick={() => change('investment', listedShown, true)} disabled={saving || !listedShown.length} className="text-xs px-3 py-2 rounded-lg border border-edge disabled:opacity-50">
                  Hide {filter === 'all' ? 'all' : 'these'}
                </button>
                <button type="button" onClick={() => change('investment', listedHidden, false)} disabled={saving || !listedHidden.length} className="text-xs px-3 py-2 rounded-lg border border-edge disabled:opacity-50">
                  Show {filter === 'all' ? 'all' : 'these'}
                </button>
              </div>

              <ul className="border border-edge rounded-xl divide-y divide-edge max-h-96 overflow-y-auto">
                {listed.map((plan) => {
                  const hidden = isHiddenFromShare(plan);
                  const details = [
                    labelFor(plan),
                    holderOf(plan),
                    isClosedInvestment(plan) ? 'Closed' : null,
                    ...investmentTags(plan).map((tag) => tag.name),
                  ].filter(Boolean).join(' · ');
                  return (
                    <li key={plan.id}>
                      <label className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-paper-tint/50">
                        <input type="checkbox" checked={!hidden} disabled={saving} onChange={() => change('investment', [plan], !hidden)} className="flex-shrink-0" />
                        <span className={`min-w-0 flex-1 ${hidden ? 'text-ink-mute' : ''}`}>
                          <span className="block text-sm font-medium truncate">{plan.bank} · {plan.plan_name}</span>
                          <span className="block text-xs text-ink-mute truncate">{details}</span>
                        </span>
                        <span className={`text-sm tabular-nums ${hidden ? 'text-ink-mute' : ''}`}>{inr(effectiveInvestedSoFar(plan))}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
              <p className="text-xs text-ink-mute mt-1.5">Ticked plans show on the link, PDF and CSV. Changes save as you tick.</p>
            </>
          )}

          {(metalGoals.length > 0 || wealthGoal) && (
            <div className="mt-4">
              <p className="text-xs text-ink-soft mb-2">Overall goals on the link and exports</p>
              <ul className="border border-edge rounded-xl divide-y divide-edge">
                {metalGoals.map((goal) => (
                  <li key={`${goal.metal}-${goal.person ?? ''}`}>
                    <label className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-paper-tint/50">
                      <input type="checkbox" checked={goal.show_on_share} disabled={saving} onChange={() => toggleMetalGoal(goal)} className="flex-shrink-0" />
                      <span className={`min-w-0 flex-1 text-sm font-medium truncate ${goal.show_on_share ? '' : 'text-ink-mute'}`}>{goal.person ?? 'Overall'} · {METALS[goal.metal].label}</span>
                      <span className="text-sm tabular-nums text-ink-mute">{formatGrams(goal.target_g)}</span>
                    </label>
                  </li>
                ))}
                {wealthGoal && (
                  <li>
                    <label className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-paper-tint/50">
                      <input type="checkbox" checked={wealthGoal.show_on_share} disabled={saving} onChange={toggleWealthGoal} className="flex-shrink-0" />
                      <span className={`min-w-0 flex-1 text-sm font-medium truncate ${wealthGoal.show_on_share ? '' : 'text-ink-mute'}`}>Overall · Wealth</span>
                      <span className="text-sm tabular-nums text-ink-mute">{inr(wealthGoal.amount)}</span>
                    </label>
                  </li>
                )}
              </ul>
              <p className="text-xs text-ink-mute mt-1.5">These start hidden. They count only the plans shown, and a goal whose plans are all hidden is left out.</p>
            </div>
          )}

          {goals.length > 0 && (
            <div className="mt-4">
              <p className="text-xs text-ink-soft mb-2">Goals on the link and exports</p>
              <ul className="border border-edge rounded-xl divide-y divide-edge max-h-72 overflow-y-auto">
                {goals.map((goal) => {
                  const hidden = isHiddenFromShare(goal);
                  const byPlans = !hidden && goalHiddenByPlans(goal, plans);
                  return (
                    <li key={goal.id}>
                      <label className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-paper-tint/50">
                        <input type="checkbox" checked={!hidden && !byPlans} disabled={saving || byPlans} onChange={() => change('goal', [goal], !hidden)} className="flex-shrink-0" />
                        <span className={`min-w-0 flex-1 ${hidden || byPlans ? 'text-ink-mute' : ''}`}>
                          <span className="block text-sm font-medium truncate">{goal.name}</span>
                          {byPlans && <span className="flex items-center gap-1 text-xs"><Icon name="eyeOff" size={12} />Hidden because all its plans are hidden</span>}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
              <p className="text-xs text-ink-mute mt-1.5">Hiding a goal does not hide its plans. They still show, without the goal name.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
