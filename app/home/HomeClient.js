'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import Shell from '@/components/Shell';
import { CoinGlyph, GoalWaterFill, TypeThumbnail, WaterTank, investmentThumbKind } from '@/components/GrowthVisual';
import Icon from '@/components/Icon';
import KpiTile from '@/components/KpiTile';
import { inr, inrShort, fmtDate, TYPE_META, toneFor, labelFor, frequencySuffix, toDateInput } from '@/lib/format';
import { effectiveCurrentValue, effectiveInvestedAmount, effectiveInvestedSoFar, isLiquiditySaving, isMarketInvestment, isMetalInvestment, isLumpSumInvestment, tenureProgress } from '@/lib/investments';
import { summarizeTags } from '@/lib/tags';
import TagList from '@/components/TagList';
import {
  getLifecycleLabel,
  isActiveInvestment,
  isClosedInvestment,
  resolveLifecycleStatus,
} from '@/lib/investment-lifecycle';
import PortfolioChart from './PortfolioChart';

const TONE_BG = { mint:'bg-mint-50 text-mint-700', sky:'bg-sky-50 text-sky-600', ember:'bg-ember-50 text-ember-600', honey:'bg-honey-50 text-honey-600', plum:'bg-plum-50 text-plum-600', rose:'bg-rose-50 text-rose-600' };

function formatUnits(value) {
  const n = Number(value || 0);
  return n.toFixed(n % 1 === 0 ? 0 : 3);
}

function startOfDay(value) {
  const dt = new Date(value);
  dt.setHours(0, 0, 0, 0);
  return dt;
}

function daysUntil(date, baseDate) {
  return Math.round((startOfDay(date) - startOfDay(baseDate)) / (1000 * 60 * 60 * 24));
}

function eventWhenLabel(date, today) {
  const diff = daysUntil(date, today);
  if (diff === 0) return 'Due today';
  if (diff === 1) return 'Due tomorrow';
  if (diff > 1 && diff <= 30) return `Due in ${diff} days`;
  if (diff < 0) return `Overdue by ${Math.abs(diff)} days`;
  return fmtDate(date);
}

function eventIsSoon(date, today) {
  return daysUntil(date, today) <= 3;
}

function dateKey(date) {
  return startOfDay(date).toISOString().slice(0, 10);
}

function nextRecurringDueDate(inv, today) {
  if (!inv.start_date) return null;

  const frequency = inv.payment_frequency;
  const start = startOfDay(inv.start_date);
  const now = startOfDay(today);
  const tenureMonths = Number(inv.tenure_months || 0);

  if (frequency === 'monthly') {
    const installments = tenureMonths;
    if (installments <= 0) return null;

    const monthsDiff = (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth());
    const dueThisMonth = new Date(start);
    dueThisMonth.setMonth(dueThisMonth.getMonth() + monthsDiff);
    const nextIndex = now < start ? 0 : (dueThisMonth <= now ? monthsDiff + 1 : monthsDiff);
    if (nextIndex < 0 || nextIndex >= installments) return null;

    const nextDate = new Date(start);
    nextDate.setMonth(nextDate.getMonth() + nextIndex);
    return nextDate;
  }

  if (frequency === 'yearly') {
    const installments = Math.floor(tenureMonths / 12);
    if (installments <= 0) return null;

    const yearsDiff = now.getFullYear() - start.getFullYear();
    const dueThisYear = new Date(start);
    dueThisYear.setFullYear(dueThisYear.getFullYear() + yearsDiff);
    const nextIndex = now < start ? 0 : (dueThisYear <= now ? yearsDiff + 1 : yearsDiff);
    if (nextIndex < 0 || nextIndex >= installments) return null;

    const nextDate = new Date(start);
    nextDate.setFullYear(nextDate.getFullYear() + nextIndex);
    return nextDate;
  }

  return null;
}

/** Contribution dues + maturities for active plans (same source as Upcoming Events). */
function collectUpcomingEvents(investments, { withinDays = null } = {}) {
  const today = new Date();
  const events = [];

  for (const inv of investments) {
    if (isMarketInvestment(inv.type_code) || isLiquiditySaving(inv) || !isActiveInvestment(inv)) continue;

    const typeLabel = labelFor(inv);
    const shortType = TYPE_META[inv.type_code]?.short || 'OT';
    const dueDate = inv.next_due_date ? startOfDay(inv.next_due_date) : nextRecurringDueDate(inv, today);

    if (dueDate) {
      const overdue = Boolean(inv.next_due_is_overdue) || daysUntil(dueDate, today) < 0;
      events.push({
        key: `${inv.id}-due-${dateKey(dueDate)}`,
        date: dueDate,
        tag: `${shortType} ${inv.payment_frequency === 'yearly' ? 'yearly' : 'monthly'}`,
        title: overdue ? `${typeLabel} contribution overdue` : `${typeLabel} contribution due`,
        detail: `${inv.bank} · ${inv.plan_name}`,
        amountLine: `${inrShort(inv.amount)} contribution`,
        when: eventWhenLabel(dueDate, today),
        soon: eventIsSoon(dueDate, today),
        href: `/investments/${inv.id}`,
        cta: 'View plan',
      });
    }

    if (inv.maturity_date) {
      const maturityDate = startOfDay(inv.maturity_date);
      if (maturityDate >= startOfDay(today)) {
        events.push({
          key: `${inv.id}-maturity-${dateKey(maturityDate)}`,
          date: maturityDate,
          tag: `${shortType} maturity`,
          title: `${typeLabel} matures`,
          detail: `${inv.bank} · ${inv.plan_name}`,
          amountLine: `${inrShort(inv.maturity_value || inv.amount)} projected`,
          when: eventWhenLabel(maturityDate, today),
          soon: eventIsSoon(maturityDate, today),
          href: `/investments/${inv.id}`,
          cta: 'Open details',
        });
      }
    }
  }

  const sorted = events.sort((a, b) => a.date - b.date);
  if (withinDays == null) return sorted;

  return sorted.filter((event) => daysUntil(event.date, today) <= withinDays);
}

function buildUpcomingEvents(investments) {
  return collectUpcomingEvents(investments).slice(0, 4);
}

const DEPOSIT_TYPES = 'Fixed and recurring deposits, PPF, chit funds and other fixed-return plans';

/** Splits active holdings into deposits, equity, gold/silver and cash by current amount. */
function allocationOf(activeInvestments, amountOf) {
  const buckets = { deposits: 0, market: 0, metal: 0, cash: 0 };
  for (const inv of activeInvestments) {
    const amount = Math.max(0, amountOf(inv));
    if (isLiquiditySaving(inv)) buckets.cash += amount;
    else if (isMetalInvestment(inv.type_code) || inv.type_code === 'GD') buckets.metal += amount;
    else if (isMarketInvestment(inv.type_code)) buckets.market += amount;
    else buckets.deposits += amount;
  }
  const total = buckets.deposits + buckets.market + buckets.metal + buckets.cash;
  const pct = (v) => (total > 0 ? (v / total) * 100 : 0);
  return [
    { key: 'deposits', label: 'Deposits', hint: DEPOSIT_TYPES, tone: 'mint', amount: buckets.deposits, pct: pct(buckets.deposits) },
    { key: 'market', label: 'Equity', hint: 'Mutual funds, ETFs and shares', tone: 'sky', amount: buckets.market, pct: pct(buckets.market) },
    { key: 'metal', label: 'Metals', hint: 'Physical gold and silver, gold schemes and SGBs', tone: 'honey', amount: buckets.metal, pct: pct(buckets.metal) },
    { key: 'cash', label: 'Cash', hint: 'Savings kept aside for liquidity', tone: 'plum', amount: buckets.cash, pct: pct(buckets.cash) },
  ];
}

/** Single goal card (gold, silver, or money). */
function GoalCard({ icon, thumb = null, label, tone, currentLabel, currentNote = null, breakdown = null, emphasizeCurrent = false, targetLabel, pct, remaining, remainingLabel, onEdit, editing, form, onFormChange, saving, onSave, onRemove, error, hasGoal }) {
  const barClass = { honey: 'goal-bar-gold', sky: 'goal-bar-silver', mint: 'goal-bar-wealth' }[tone] || 'goal-bar-wealth';
  const accumClass = { honey: 'goal-accum-gold', sky: 'goal-accum-silver', mint: 'goal-accum-wealth' }[tone] || 'goal-accum-wealth';
  const accentColor = { honey: 'text-honey-600', sky: 'text-sky-600', mint: 'text-mint-600' }[tone] || 'text-mint-600';
  const borderActive = { honey: 'border-honey-600', sky: 'border-sky-500', mint: 'border-mint-600' }[tone] || 'border-mint-600';

  if (editing) {
    return (
      <div className={`bg-paper-card border ${borderActive} rounded-2xl p-4 flex flex-col`}>
        <p className="text-xs font-medium text-ink-soft uppercase tracking-wider mb-3 flex items-center gap-1.5">
          {thumb ? <span className="inline-flex h-5 w-5"><CoinGlyph metal={thumb} /></span> : icon} {label} Goal
        </p>
        <div className="space-y-2 mb-3">
          {form.fields.map((f) => (
            <div key={f.key}>
              <label className="block text-xs text-ink-soft mb-1">{f.label}<span className="text-danger ml-0.5">*</span></label>
              <input type="number" step={f.step || '1'} inputMode="numeric" autoFocus={f.auto} value={form.values[f.key]}
                onChange={(e) => onFormChange(f.key, e.target.value)}
                placeholder={f.placeholder} className="field-input" />
            </div>
          ))}
          <div>
            <label className="block text-xs text-ink-soft mb-1">Target date <span className="text-2xs text-ink-mute">optional</span></label>
            <input type="date" value={form.values.date || ''} onChange={(e) => onFormChange('date', e.target.value)} className="field-input" />
          </div>
        </div>
        {error && <p className="text-xs text-danger mb-2">{error}</p>}
        <div className="flex gap-2 mt-auto">
          <button type="button" onClick={() => onEdit(false)} className="btn-ghost py-1.5 px-3 rounded-lg text-xs">Cancel</button>
          {hasGoal && <button type="button" onClick={onRemove} className="btn-ghost py-1.5 px-3 rounded-lg text-xs text-danger hover:border-danger">Remove</button>}
          <button type="button" disabled={saving} onClick={onSave} className="btn-primary flex-1 py-1.5 rounded-lg text-xs font-medium">
            {saving ? 'Saving…' : 'Save goal'}
          </button>
        </div>
      </div>
    );
  }

  if (!hasGoal) {
    return (
      <div className="border border-dashed border-edge rounded-2xl p-4 flex flex-col items-center justify-center text-center min-h-[140px]">
        {thumb ? <span className="mb-1 inline-flex h-10 w-10"><CoinGlyph metal={thumb} /></span> : <p className="text-2xl mb-1">{icon}</p>}
        <p className="text-sm font-medium">{label} goal</p>
        <p className="text-xs text-ink-mute mt-0.5 mb-3">Set a target to track progress</p>
        <button onClick={() => onEdit(true)} className="btn-primary inline-flex items-center gap-1 py-1.5 px-3 rounded-full text-xs font-medium"><Icon name="plus" size={14} strokeWidth={2.2} />Set goal</button>
      </div>
    );
  }

  return (
    <div className="relative bg-paper-card border border-edge rounded-2xl p-4 flex flex-col">
      <div className="flex flex-col flex-1">
      <div className="flex justify-between items-center gap-2 mb-1">
        <p className="min-w-0 text-2xs font-medium text-ink-mute uppercase tracking-wider flex items-center gap-1.5 whitespace-nowrap">
          {thumb ? <span className="inline-flex h-5 w-5 flex-shrink-0"><CoinGlyph metal={thumb} /></span> : icon}
          <span className="truncate">{label} goal</span>
        </p>
        <p className={`text-lg font-semibold tabular-nums ${accentColor}`}>{pct}%</p>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 mb-2">
        <p className="text-xl font-semibold tabular-nums tracking-tight whitespace-nowrap">{targetLabel}</p>
        <p className="text-2xs text-ink-mute text-right whitespace-nowrap">{remainingLabel}</p>
      </div>
      <div className="h-2 bg-paper-tint rounded-full overflow-hidden mb-2">
        <div className={`fill-bar h-full ${barClass} rounded-full`} style={{ width: `${pct}%` }} />
      </div>
      <p className="text-xs flex-1 leading-snug">
        <span className={emphasizeCurrent ? accumClass : 'text-ink-mute'}>{currentLabel}</span>
        {currentNote ? <span className="goal-accum-note"> · {currentNote}</span> : null}
      </p>
      {breakdown ? (
        <div className="mt-2 pt-2 border-t border-edge space-y-1">
          {breakdown.map((row) => (
            <p key={row.label} className="flex items-center justify-between gap-2 text-2xs text-ink-mute">
              <span className="flex items-center gap-1.5">
                {row.thumb ? <span className="inline-flex h-4 w-4 flex-shrink-0"><CoinGlyph metal={row.thumb} /></span> : null}
                {row.label}
              </span>
              <span className="tabular-nums text-ink-soft">{row.value}</span>
            </p>
          ))}
        </div>
      ) : null}
      <button onClick={() => onEdit(true)} className={`text-xs ${accentColor} hover:underline text-left mt-2`}>Edit goal</button>
      </div>
    </div>
  );
}

/** 3-column overall goals row: Gold · Silver · Money */
function GoalTrioSection({ investments, currentValue, investedValue, goldInvested = 0, silverInvested = 0, onMoneyGoalChange }) {
  // ── Money goal state ──
  const [moneyGoal, setMoneyGoal] = useState(null);
  const [editingMoney, setEditingMoney] = useState(false);
  const [moneyForm, setMoneyForm] = useState({ amount: '', date: '' });
  const [savingMoney, setSavingMoney] = useState(false);
  const [moneyError, setMoneyError] = useState('');

  // ── Metal goal state ──
  const [goldTargetG, setGoldTargetG] = useState(null);
  const [silvTargetG, setSilvTargetG] = useState(null);
  const [editingGold, setEditingGold] = useState(false);
  const [editingSilv, setEditingSilv] = useState(false);
  const [goldForm, setGoldForm] = useState({ target: '', date: '' });
  const [silvForm, setSilvForm] = useState({ target: '', date: '' });
  const [savingMetal, setSavingMetal] = useState(false);
  const [metalError, setMetalError] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    Promise.all([
      fetch('/api/portfolio-goal').then((r) => r.json()),
      fetch('/api/metal-goals').then((r) => r.json()),
    ]).then(([pg, mg]) => {
      const g = pg.goal;
      setMoneyGoal(g);
      if (g) onMoneyGoalChange(g);
      setGoldTargetG(mg.gold_target_g ?? null);
      setSilvTargetG(mg.silver_target_g ?? null);
      setLoaded(true);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Held grams, including matured schemes. A matured gold plan still counts while the weight is held.
  const totalGoldG = investments
    .filter((inv) => inv.type_code === 'GOLD' && Number(inv.total_units || 0) > 0)
    .reduce((sum, inv) => sum + Number(inv.total_units || 0), 0);
  const totalSilvG = investments
    .filter((inv) => inv.type_code === 'SILV' && Number(inv.total_units || 0) > 0)
    .reduce((sum, inv) => sum + Number(inv.total_units || 0), 0);

  // ── Money goal handlers ──
  const saveMoney = async () => {
    if (!moneyForm.amount || Number(moneyForm.amount) <= 0) { setMoneyError('Enter a valid goal amount.'); return; }
    setSavingMoney(true);
    try {
      const res = await fetch('/api/portfolio-goal', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: Number(moneyForm.amount), date: moneyForm.date || null }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save.');
      const newGoal = { amount: Number(moneyForm.amount), date: moneyForm.date || null };
      setMoneyGoal(newGoal);
      onMoneyGoalChange(newGoal);
      setEditingMoney(false);
    } catch (err) { setMoneyError(err.message); }
    finally { setSavingMoney(false); }
  };
  const removeMoney = async () => {
    await fetch('/api/portfolio-goal', { method: 'DELETE' });
    setMoneyGoal(null); onMoneyGoalChange(null); setEditingMoney(false);
  };

  // ── Metal goal handlers ──
  const saveMetal = async (metal) => {
    const isGold = metal === 'GOLD';
    const form = isGold ? goldForm : silvForm;
    const tg = Number(form.target || 0);
    if (!tg || tg <= 0) { setMetalError('Enter a valid target weight.'); return; }
    setSavingMetal(true);
    try {
      const payload = isGold
        ? { gold_target_g: tg }
        : { silver_target_g: tg };
      const res = await fetch('/api/metal-goals', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save.');
      if (isGold) { setGoldTargetG(tg); setEditingGold(false); }
      else { setSilvTargetG(tg); setEditingSilv(false); }
      setMetalError('');
    } catch (err) { setMetalError(err.message); }
    finally { setSavingMetal(false); }
  };
  const removeMetal = async (metal) => {
    const isGold = metal === 'GOLD';
    await fetch('/api/metal-goals', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(isGold ? { gold_target_g: null } : { silver_target_g: null }),
    });
    if (isGold) { setGoldTargetG(null); setEditingGold(false); }
    else { setSilvTargetG(null); setEditingSilv(false); }
  };

  if (!loaded) return null;

  // ── Progress calculations ──
  const goldPct = goldTargetG > 0 ? Math.min(100, Math.round((totalGoldG / goldTargetG) * 100)) : 0;
  const silvPct = silvTargetG > 0 ? Math.min(100, Math.round((totalSilvG / silvTargetG) * 100)) : 0;
  // Overall wealth fill is invested amount / existing target, capped at 100.
  const moneyPct = moneyGoal?.amount > 0 ? Math.min(100, Math.round((investedValue / moneyGoal.amount) * 100)) : 0;

  const fmtG = (g) => { const n = Number(g || 0); return n.toFixed(n % 1 === 0 ? 0 : 3) + ' g'; };

  return (
    <div className="mb-5">
      <p className="text-xs tracking-wider text-ink-mute uppercase mb-3">Overall Goals</p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {/* Gold */}
        <GoalCard
          icon="🥇" thumb="gold" label="Gold" tone="honey"
          currentLabel={`${fmtG(totalGoldG)} accumulated`}
          emphasizeCurrent
          targetLabel={goldTargetG ? fmtG(goldTargetG) : '—'}
          pct={goldPct}
          remainingLabel={goldTargetG ? `${fmtG(Math.max(0, goldTargetG - totalGoldG))} to go` : ''}
          hasGoal={goldTargetG != null}
          editing={editingGold}
          onEdit={(v) => { setEditingGold(v); if (v) { setGoldForm({ target: goldTargetG ? String(goldTargetG) : '', date: '' }); setMetalError(''); } }}
          form={{ fields: [{ key: 'target', label: 'Target weight (grams)', placeholder: '100', step: '0.001', auto: true }], values: goldForm }}
          onFormChange={(k, v) => setGoldForm((f) => ({ ...f, [k]: v }))}
          saving={savingMetal} error={metalError}
          onSave={() => saveMetal('GOLD')} onRemove={() => removeMetal('GOLD')}
        />
        {/* Silver */}
        <GoalCard
          icon="🥈" thumb="silver" label="Silver" tone="sky"
          currentLabel={`${fmtG(totalSilvG)} accumulated`}
          emphasizeCurrent
          targetLabel={silvTargetG ? fmtG(silvTargetG) : '—'}
          pct={silvPct}
          remainingLabel={silvTargetG ? `${fmtG(Math.max(0, silvTargetG - totalSilvG))} to go` : ''}
          hasGoal={silvTargetG != null}
          editing={editingSilv}
          onEdit={(v) => { setEditingSilv(v); if (v) { setSilvForm({ target: silvTargetG ? String(silvTargetG) : '', date: '' }); setMetalError(''); } }}
          form={{ fields: [{ key: 'target', label: 'Target weight (grams)', placeholder: '500', step: '0.001', auto: true }], values: silvForm }}
          onFormChange={(k, v) => setSilvForm((f) => ({ ...f, [k]: v }))}
          saving={savingMetal} error={metalError}
          onSave={() => saveMetal('SILV')} onRemove={() => removeMetal('SILV')}
        />
        {/* Money */}
        <GoalCard
          icon={<Icon name="wallet" size={16} />} label="Wealth" tone="mint"
          currentLabel={`${inrShort(investedValue)} invested`}
          currentNote={`${inrShort(currentValue)} projected`}
          breakdown={[
            { label: 'Gold invested', thumb: 'gold', value: inrShort(goldInvested) },
            { label: 'Silver invested', thumb: 'silver', value: inrShort(silverInvested) },
          ]}
          emphasizeCurrent
          targetLabel={moneyGoal ? inrShort(moneyGoal.amount) : '—'}
          pct={moneyPct}
          remainingLabel={moneyGoal ? `${inrShort(Math.max(0, moneyGoal.amount - investedValue))} to go` : ''}
          hasGoal={moneyGoal != null}
          editing={editingMoney}
          onEdit={(v) => { setEditingMoney(v); if (v) { setMoneyForm({ amount: moneyGoal?.amount ? String(moneyGoal.amount) : '', date: toDateInput(moneyGoal?.date) }); setMoneyError(''); } }}
          form={{ fields: [{ key: 'amount', label: 'Target amount (₹)', placeholder: '5000000', auto: true }], values: moneyForm }}
          onFormChange={(k, v) => setMoneyForm((f) => ({ ...f, [k]: v }))}
          saving={savingMoney} error={moneyError}
          onSave={saveMoney} onRemove={removeMoney}
        />
      </div>
    </div>
  );
}

export default function HomeClient({ user }) {
  const [goals, setGoals] = useState([]);
  const [investments, setInvestments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [portfolioGoal, setPortfolioGoal] = useState(null);

  useEffect(() => {
    Promise.all([
      fetch('/api/goals').then((r) => r.json()),
      fetch('/api/investments').then((r) => r.json()),
    ]).then(([g, i]) => {
      setGoals(g.goals || []);
      setInvestments(i.investments || []);
      setLoading(false);
    });
  }, []);

  const activeInvestments = investments.filter(isActiveInvestment);
  const closedInvestments = investments.filter(isClosedInvestment);

  // totalValue = sum of maturity values for active plans (future projected value)
  const totalValue = activeInvestments.reduce((sum, inv) => sum + effectiveCurrentValue(inv), 0);
  const totalCurrentPortfolioValue = activeInvestments.reduce(
    (sum, inv) => sum + (isMarketInvestment(inv.type_code) ? effectiveCurrentValue(inv) : effectiveInvestedSoFar(inv)),
    0
  );
  const totalInvested = activeInvestments.reduce((sum, inv) => sum + effectiveInvestedSoFar(inv), 0);
  // Wealth goal tracks money (cash) only; gold and silver are shown beside it, not inside it.
  const isGoldInv = (inv) => inv.type_code === 'GOLD' || inv.type_code === 'GD';
  const isSilverInv = (inv) => inv.type_code === 'SILV';
  const goldInvested = activeInvestments.filter(isGoldInv).reduce((sum, inv) => sum + effectiveInvestedSoFar(inv), 0);
  const silverInvested = activeInvestments.filter(isSilverInv).reduce((sum, inv) => sum + effectiveInvestedSoFar(inv), 0);
  const cashActive = activeInvestments.filter((inv) => !isGoldInv(inv) && !isSilverInv(inv));
  const cashInvested = cashActive.reduce((sum, inv) => sum + effectiveInvestedSoFar(inv), 0);
  const cashProjected = cashActive.reduce((sum, inv) => sum + effectiveCurrentValue(inv), 0);
  const portfolioAmountOf = (inv) => (
    isMarketInvestment(inv.type_code) ? effectiveCurrentValue(inv) : effectiveInvestedSoFar(inv)
  );
  const allocation = allocationOf(activeInvestments, portfolioAmountOf);
  // Gain if every active plan runs to maturity, against everything you will have put in.
  const totalCommitted = activeInvestments.reduce((sum, inv) => sum + effectiveInvestedAmount(inv), 0);
  const projectedGain = Math.round(totalValue - totalCommitted);
  const projectedGainPct = totalCommitted > 0 ? (projectedGain / totalCommitted) * 100 : null;
  // Interest rate weighted by how much is in each plan that has one.
  const rated = activeInvestments
    .filter((inv) => !isLiquiditySaving(inv) && Number(inv.rate_pct) > 0)
    .map((inv) => ({ rate: Number(inv.rate_pct), weight: Math.max(0, effectiveInvestedSoFar(inv)) }));
  const ratedWeight = rated.reduce((sum, r) => sum + r.weight, 0);
  const avgRate = ratedWeight > 0 ? rated.reduce((sum, r) => sum + r.rate * r.weight, 0) / ratedWeight : null;
  const closedReceivedTotal = closedInvestments.reduce((sum, inv) => {
    if (Number(inv.closure_amount) > 0) return sum + Number(inv.closure_amount);
    return sum + effectiveCurrentValue(inv);
  }, 0);

  const planTotal = investments.length;
  const goalsPct = goals.length
    ? Math.round(goals.reduce((sum, goal) => {
      const target = Number(goal.required_amount || goal.target_amount || 0);
      const current = Number(goal.current_amount || 0);
      if (!(target > 0)) return sum;
      return sum + Math.min(100, (current / target) * 100);
    }, 0) / goals.length)
    : 0;

  const dueWithin30Days = collectUpcomingEvents(activeInvestments, { withinDays: 30 });
  const dueSoonCount = dueWithin30Days.length;
  const upcomingEvents = buildUpcomingEvents(activeInvestments);
  const tagStats = summarizeTags(activeInvestments, {
    amountOf: effectiveInvestedSoFar,
    isLiquidity: isLiquiditySaving,
  });

  const empty = !loading && goals.length === 0 && investments.length === 0;

  return (
    <Shell user={user}>
      {loading && (
        <div className="px-4 md:px-8 py-5 md:py-6 max-w-7xl mx-auto w-full" aria-busy="true" aria-label="Loading your portfolio">
          <div className="grid lg:grid-cols-[minmax(0,1fr)_360px] gap-4 md:gap-5 items-start">
            <div className="min-w-0">
              <div className="home-hero">
                <div>
                  <div className="skel h-3 w-28 mb-3" />
                  <div className="skel h-10 w-56 mb-4" />
                  <div className="flex gap-2"><div className="skel h-6 w-36 rounded-full" /><div className="skel h-6 w-28 rounded-full" /></div>
                </div>
                <div className="water-tanks">
                  {[0, 1, 2, 3].map((n) => <div key={n} className="water-tank-col"><div className="skel water-tank" /><div className="skel h-3 w-10" /></div>)}
                </div>
              </div>
              <div className="kpi-grid">
                {[0, 1, 2, 3, 4].map((n) => <div key={n} className="skel h-[6.5rem] rounded-2xl" />)}
              </div>
              <div className="skel h-64 rounded-2xl" />
            </div>
            <div className="skel h-96 rounded-2xl" />
          </div>
        </div>
      )}

      {empty && (
        <div className="flex-1 flex items-center justify-center px-4 py-20">
          <div className="text-center max-w-sm anim-fade">
            <div className="w-16 h-16 mx-auto rounded-full bg-mint-50 text-mint-600 flex items-center justify-center text-3xl font-light mb-4">+</div>
            <h2 className="text-xl font-medium mb-2">Welcome, {user.name.split(' ')[0]}!</h2>
            <p className="text-sm text-ink-soft mb-6 leading-relaxed">Start by adding what you want to save for, or add an investment you already have.</p>
            <div className="flex flex-col gap-2.5">
              <Link href="/goals/new" className="btn-primary py-2.5 px-4 rounded-lg text-sm font-medium">Add a goal</Link>
              <Link href="/investments/new" className="btn-ghost py-2.5 px-4 rounded-lg text-sm">Add an investment</Link>
            </div>
          </div>
        </div>
      )}

      {!loading && !empty && (
        <div className="px-4 md:px-8 py-5 md:py-6 max-w-7xl mx-auto w-full">
          <div className="grid lg:grid-cols-[minmax(0,1fr)_360px] gap-4 md:gap-5 items-start">
            <div className="min-w-0">
              {/* ── Portfolio summary ── */}
              <section className="home-hero" aria-label="Portfolio summary">
                <div className="min-w-0">
                  <p className="home-hero-label">Portfolio value</p>
                  <p className="portfolio-hero-value text-3xl md:text-[2.6rem] leading-tight tracking-tight mt-1 mb-3 tabular-nums">{inr(totalCurrentPortfolioValue)}</p>
                  <div className="flex flex-wrap gap-2">
                    {projectedGain !== 0 && (
                      <span className={`delta-pill ${projectedGain > 0 ? 'is-up' : 'is-down'}`} title="Projected gain when all active plans mature, against the full amount you will have put in">
                        <Icon name={projectedGain > 0 ? 'arrowUp' : 'arrowDown'} size={14} strokeWidth={2.4} />
                        {projectedGain > 0 ? '+' : '−'}{inrShort(Math.abs(projectedGain))}
                        {projectedGainPct != null && <> · {projectedGainPct.toFixed(1)}%</>}
                        <small>by maturity</small>
                      </span>
                    )}
                    {avgRate != null && <span className="home-chip">Avg rate <b>{avgRate.toFixed(2)}% p.a.</b></span>}
                    <span className="home-chip">Invested <b>{inr(totalInvested)}</b></span>
                  </div>
                </div>
                {allocation.some((slice) => slice.amount > 0) && (
                  <div className="water-tanks" role="img" aria-label={`Allocation: ${allocation.map((s) => `${s.label} ${Math.round(s.pct)} percent`).join(', ')}`}>
                    {allocation.map((slice) => (
                      <WaterTank key={slice.key} pct={slice.pct} tone={slice.tone} label={slice.label} amountLabel={inr(slice.amount)} hint={slice.hint} />
                    ))}
                  </div>
                )}
              </section>

              {/* ── Snapshot metrics ── */}
              <div className="kpi-grid">
                <KpiTile
                  href="/investments?view=active"
                  icon="layers"
                  tone="mint"
                  label="Active plans"
                  value={activeInvestments.length}
                  note={planTotal ? `of ${planTotal} plans` : 'No plans yet'}
                />
                <KpiTile
                  href="/investments?view=closed"
                  icon="archive"
                  tone="sky"
                  label="Closed"
                  value={closedInvestments.length}
                  note={closedInvestments.length > 0 ? `${inrShort(closedReceivedTotal)} received` : 'None yet'}
                />
                <KpiTile
                  href="#upcoming-events"
                  icon="clock"
                  tone="honey"
                  label="Due in 30 days"
                  value={dueSoonCount}
                  note={dueSoonCount > 0 ? 'Contributions & maturities' : 'Clear for now'}
                  alert={dueSoonCount > 0}
                  title="Same contribution dues and maturities as Upcoming events"
                />
                <KpiTile
                  href="/goals"
                  icon="target"
                  tone="plum"
                  label="Goals progress"
                  value={goals.length ? `${goalsPct}%` : '—'}
                  note={goals.length ? `avg across ${goals.length} goals` : 'No goals yet'}
                  title="100% means your savings goals are fully funded on average"
                />
                <KpiTile
                  href="/investments?view=active"
                  icon="trendUp"
                  tone="mint"
                  label="At maturity"
                  value={totalValue > 0 ? inrShort(totalValue) : '—'}
                  note={totalValue > 0 ? `${inrShort(totalCurrentPortfolioValue)} held now` : 'No active maturity'}
                  title="Projected amount when all active plans mature. Closed plans are excluded."
                />
              </div>

              {/* ── Overall Goals (Gold · Silver · Money) ── */}
              <GoalTrioSection investments={investments} currentValue={cashProjected} investedValue={cashInvested} goldInvested={goldInvested} silverInvested={silverInvested} onMoneyGoalChange={setPortfolioGoal} />

              {/* ── Portfolio projection chart ── */}
              <div className="mb-5">
                <PortfolioChart
                  investments={activeInvestments.filter((inv) => !isLiquiditySaving(inv))}
                  goalAmount={portfolioGoal?.amount ?? null}
                  goalDate={portfolioGoal?.date ?? null}
                />
              </div>

              {/* ── By tag ── */}
              {tagStats.length > 0 && (
                <section className="bg-paper-card border border-edge rounded-2xl p-4 md:p-5 mb-5">
                  <div className="flex justify-between items-baseline mb-3">
                    <h2 className="section-title"><Icon name="tag" />By tag</h2>
                    <Link href="/investments" className="link-more">Filter plans<Icon name="chevronRight" size={15} /></Link>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {tagStats.map((tag) => (
                      <Link key={tag.key} href={`/investments?tag=${encodeURIComponent(tag.name)}`} className="block rounded-xl border border-edge px-3 py-2.5 hover:border-plum-600 transition">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium truncate">{tag.name}</span>
                          <span className="text-xs text-ink-mute">{tag.count} {tag.count === 1 ? 'plan' : 'plans'}</span>
                        </div>
                        <p className="text-xs text-ink-soft mt-1">
                          {tag.invested > 0 && <span>{inrShort(tag.invested)} invested</span>}
                          {tag.invested > 0 && tag.liquidity > 0 && ' · '}
                          {tag.liquidity > 0 && <span>{inrShort(tag.liquidity)} liquidity</span>}
                        </p>
                      </Link>
                    ))}
                  </div>
                </section>
              )}

              {/* ── Recent investments ── */}
              <section className="bg-paper-card border border-edge rounded-2xl p-4 md:p-5">
                <div className="flex justify-between items-baseline mb-3">
                  <h2 className="section-title"><Icon name="wallet" />Recent investments</h2>
                  <Link href="/investments" className="link-more">View all<Icon name="chevronRight" size={15} /></Link>
                </div>
                {investments.slice(0, 4).map((investment) => {
                  const tone = toneFor(investment.type_code);
                  const marketType = isMarketInvestment(investment.type_code);
                  const metalType = isMetalInvestment(investment.type_code);
                  const lumpSum = isLumpSumInvestment(investment);
                  const closedPlan = isClosedInvestment(investment);
                  const lifecycleLabel = getLifecycleLabel(resolveLifecycleStatus(investment));
                  const progress = tenureProgress(investment);
                  const investedSoFar = effectiveInvestedSoFar(investment);
                  const suffix = frequencySuffix(investment.payment_frequency);
                  const thumbKind = investmentThumbKind(investment.type_code, investment.custom_type, investment.plan_name);
                  return (
                    <Link key={investment.id} href={`/investments/${investment.id}`} className="flex items-center justify-between py-2.5 border-b border-edge last:border-b-0 hover:bg-paper-tint/50 -mx-2 px-2 rounded transition">
                      <div className="flex gap-3 items-center min-w-0 flex-1">
                        {thumbKind ? (
                          <div className="w-10 h-10 flex-shrink-0">
                            <TypeThumbnail
                              typeCode={investment.type_code}
                              customType={investment.custom_type}
                              planName={investment.plan_name}
                              ratio={progress ? progress.ratio : null}
                              wilted={Boolean(progress?.deducted)}
                              complete={Boolean(progress?.complete)}
                            />
                          </div>
                        ) : (
                          <div className={`w-10 h-10 rounded-full flex items-center justify-center text-xs font-semibold flex-shrink-0 ${lumpSum && !closedPlan ? TONE_BG.mint : TONE_BG[tone]}`}>{TYPE_META[investment.type_code]?.short || 'OT'}</div>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">
                            {investment.bank} · {investment.plan_name}
                            {isLiquiditySaving(investment) && <span className="ml-1.5 align-middle text-2xs px-1.5 py-0.5 rounded-full bg-sky-50 text-sky-600 border border-sky-600/30 font-semibold">Liquidity</span>}
                          </p>
                          <p className="text-xs text-ink-mute mt-0.5">
                            {closedPlan && <span className="text-ink-soft font-medium">{lifecycleLabel} · </span>}
                            {labelFor(investment)}
                            {progress && <> · {progress.label}</>}
                            {isLiquiditySaving(investment) ? ' · available' : metalType ? ` · ${formatUnits(investment.total_units)} g accumulated` : marketType ? ` · ${formatUnits(investment.total_units)} units held` : closedPlan && investment.closure_date ? ` · closed ${fmtDate(investment.closure_date)}` : ` · matures ${fmtDate(investment.maturity_date)}`}
                          </p>
                          <TagList tags={investment.tags} className="mt-1" />
                        </div>
                      </div>
                      <div className="text-right ml-2 flex-shrink-0">
                        {metalType ? (
                          <>
                            <p className="text-sm font-semibold tabular-nums">{formatUnits(investment.total_units)} g</p>
                            <p className="text-2xs mt-0.5 text-honey-600">{inrShort(investment.remaining_cost_basis || 0)} cost</p>
                          </>
                        ) : marketType ? (
                          <>
                            <p className="text-sm font-semibold tabular-nums">{inrShort(investment.remaining_cost_basis)}</p>
                            <p className="text-2xs mt-0.5 text-sky-600">{inrShort(investment.invested_amount)} invested</p>
                          </>
                        ) : isLiquiditySaving(investment) ? (
                          <>
                            <p className="text-sm font-semibold tabular-nums">{inrShort(investment.amount)}</p>
                            <p className="text-2xs mt-0.5 text-sky-600">available</p>
                          </>
                        ) : lumpSum ? (
                          <>
                            <p className="text-sm font-semibold tabular-nums achieved-amount">{inrShort(investedSoFar)}</p>
                            <p className="text-2xs mt-0.5 text-mint-700">achieved{progress ? ` · ${progress.label}` : ''}</p>
                          </>
                        ) : (
                          <>
                            <p className="text-sm font-semibold tabular-nums">{inrShort(investment.amount)}{suffix}</p>
                            <p className="text-2xs mt-0.5 text-mint-700">{inrShort(investedSoFar)} invested{progress ? ` · ${progress.label}` : ''}</p>
                          </>
                        )}
                      </div>
                    </Link>
                  );
                })}
              </section>
            </div>

            <aside className="bg-paper-card border border-edge rounded-2xl p-4 md:p-5 lg:sticky lg:top-4">
              <section>
                <div className="flex justify-between items-baseline mb-3">
                  <h2 className="section-title"><Icon name="target" />Goals</h2>
                  <Link href="/goals" className="link-more">View all<Icon name="chevronRight" size={15} /></Link>
                </div>
                {goals.length === 0 ? (
                  <Link href="/goals/new" className="flex items-center justify-center gap-1.5 py-4 text-sm text-ink-soft border border-dashed border-edge rounded-xl hover:bg-paper-tint"><Icon name="plus" size={16} />Add your first goal</Link>
                ) : goals.slice(0, 3).map((g) => {
                  const cur = Number(g.current_amount || 0);
                  const tgt = Number(g.required_amount || g.target_amount || 1);
                  const pct = Math.min(100, Math.round((cur / tgt) * 100));
                  return (
                    <Link key={g.id} href="/goals" className="growth-stage goal-water-card block bg-paper-tint rounded-xl p-3 mb-2 hover:bg-paper-card hover:border hover:border-edge transition overflow-hidden">
                      <GoalWaterFill pct={pct} />
                      <div className="goal-on-water">
                        <div className="flex justify-between items-center mb-2">
                          <span className="text-sm font-medium truncate pr-2">{g.name}</span>
                          <span className={`text-xs ${pct >= 100 ? 'achieved-amount font-medium' : 'text-ink-soft'}`}>{pct}%{pct >= 100 ? ' 👏' : ''}</span>
                        </div>
                        <div className="h-1.5 bg-paper-card rounded-full overflow-hidden">
                          <div className="fill-bar h-full bg-mint-600 rounded-full" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </section>

              <section id="upcoming-events" className="mt-5 pt-4 border-t border-edge scroll-mt-4">
                <div className="mb-3">
                  <h2 className="section-title"><Icon name="calendar" />Upcoming events</h2>
                </div>
                {upcomingEvents.length === 0 ? (
                  <div className="text-xs text-ink-mute text-center py-2">No upcoming events</div>
                ) : (
                  <div className="space-y-2">
                    {upcomingEvents.slice(0, 2).map((event) => (
                      <Link key={event.key} href={event.href} className={event.soon ? 'event-due-card block rounded-lg p-2 transition text-xs' : 'block border border-edge rounded-lg p-2 bg-paper-tint/60 hover:border-mint-600 transition text-xs'}>
                        <div className="flex items-start justify-between gap-1 mb-1">
                          <span className="font-medium truncate flex-1">{event.title}</span>
                          <span className="text-2xs px-1 py-0.5 rounded bg-mint-50 text-mint-700 border border-mint-100 whitespace-nowrap flex-shrink-0">{event.tag}</span>
                        </div>
                        <p className="text-ink-mute truncate mb-1">{event.detail}</p>
                        <div className="flex items-center justify-between gap-2">
                          <span className={event.soon ? 'event-due-badge' : 'text-ember-600 font-medium text-2xs'}>{event.when}</span>
                          <span className="link-more text-xs">View<Icon name="chevronRight" size={13} /></span>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </section>

            </aside>
          </div>
        </div>
      )}
    </Shell>
  );
}
