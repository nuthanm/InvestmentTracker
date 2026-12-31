// Everything the PDF report shows, worked out in one place from the same rules as the Home and Goals pages.
import { addMonths, fmtDate, inr, labelFor } from '@/lib/format';
import { goalOutcomeStatus, goalScopeYear, goalTargetAmount, isLiquidityGoal } from '@/lib/goals';
import { isActiveInvestment } from '@/lib/investment-lifecycle';
import {
  buildRecurringPaymentSchedule,
  chitPrizeReachedOn,
  effectiveCurrentValue,
  effectiveInvestedAmount,
  effectiveInvestedSoFar,
  isChitInvestment,
  isLiquiditySaving,
  isMarketInvestment,
  isMetalInvestment,
  isRecurringFrequency,
  lumpSumLeftAsOf,
  maturityAfterWithdrawals,
  partialWithdrawnAsOf,
} from '@/lib/investments';
import { metalGoalPct, metalGrams, personKey, personLabel } from '@/lib/metal-goals';
import { heldAmount, isGoldHolding, isSilverHolding, summarizePortfolio } from '@/lib/portfolio-summary';
import { investedAtDate, valueAtDate } from '@/lib/projected-value';
import { computeRealReturns, defaultSlabFor } from '@/lib/real-returns';

/** Fixed order and colour per asset, so a colour means the same thing on every page. */
export const ASSETS = [
  { key: 'deposits', label: 'Deposits', color: '#148a6b' },
  { key: 'available', label: 'Available cash', color: '#7b62d0' },
  { key: 'gold', label: 'Gold', color: '#d9891a' },
  { key: 'equity', label: 'Equity', color: '#2c79c4' },
  { key: 'silver', label: 'Silver', color: '#8c96a3' },
];

const DAY_MS = 86400000;
const MATURING_SOON_DAYS = 60;
const MAX_ALERTS = 4;

const sumOf = (list, amountOf) => list.reduce((sum, item) => sum + amountOf(item), 0);
export const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Local midnight. A plain 'YYYY-MM-DD' must not be read as UTC, or it can land on the wrong day. */
function day(value) {
  if (!value) return null;
  const match = typeof value === 'string' && value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const date = match ? new Date(+match[1], +match[2] - 1, +match[3]) : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  date.setHours(0, 0, 0, 0);
  return date;
}

const daysBetween = (from, to) => Math.round((to - from) / DAY_MS);
const planTitle = (inv) => `${inv.bank} ${inv.plan_name}`;

function assetOf(inv) {
  if (isGoldHolding(inv)) return 'gold';
  if (isSilverHolding(inv)) return 'silver';
  if (isLiquiditySaving(inv)) return 'available';
  return isMarketInvestment(inv.type_code) ? 'equity' : 'deposits';
}

/** Plans that pay a known amount on a known date. Chits are kept apart: they pay out when picked, not at the end. */
function hasFixedMaturity(inv) {
  return !isMarketInvestment(inv.type_code) && !isMetalInvestment(inv.type_code)
    && !isChitInvestment(inv.type_code) && !isLiquiditySaving(inv)
    && Boolean(inv.maturity_date) && Number(inv.maturity_value) > 0;
}

function realReturnsOf(inv, defaults) {
  if (!(Number(inv.rate_pct) > 0)) return null;
  const recurring = isRecurringFrequency(inv.payment_frequency);
  const inflationPct = inv.inflation_pct != null ? Number(inv.inflation_pct) : defaults.inflationPct;
  const months = Number(inv.tenure_months || 0) + Number(inv.tenure_days || 0) / 30;
  const result = computeRealReturns({
    // A lump sum that was partly withdrawn earns only on what is left.
    amount: recurring ? Number(inv.amount) : lumpSumLeftAsOf(inv),
    frequency: inv.payment_frequency || 'lump_sum',
    months,
    ratePct: Number(inv.rate_pct),
    maturityValue: recurring ? Number(inv.maturity_value) : maturityAfterWithdrawals(inv),
    taxSlabPct: inv.tax_slab_pct != null ? Number(inv.tax_slab_pct) : defaultSlabFor(inv.type_code, defaults.taxSlabPct),
    inflationPct,
  });
  if (!result) return null;
  // Money already withdrawn from a recurring plan will not be there at maturity.
  const receive = Math.max(0, result.netMaturity - (recurring ? partialWithdrawnAsOf(inv) : 0));
  return { ...result, receive, receiveInStartMoney: receive / (1 + inflationPct / 100) ** (months / 12) };
}

function toPlan(inv, defaults) {
  const fixed = hasFixedMaturity(inv);
  const real = fixed ? realReturnsOf(inv, defaults) : null;
  const maturity = fixed ? maturityAfterWithdrawals(inv) : null;
  const chit = isChitInvestment(inv.type_code);
  return {
    id: inv.id,
    inv,
    asset: assetOf(inv),
    type: isLiquiditySaving(inv) ? 'Kept available' : labelFor(inv),
    bank: inv.bank || 'Not named',
    name: inv.plan_name,
    title: planTitle(inv),
    holder: personLabel(inv.account_holder),
    start: day(inv.start_date),
    ends: isLiquiditySaving(inv) ? null : day(inv.maturity_date),
    // A chit stores a monthly rate, which would be misread beside yearly ones.
    ratePct: !chit && !isLiquiditySaving(inv) && Number(inv.rate_pct) > 0 ? Number(inv.rate_pct) : null,
    instalment: isRecurringFrequency(inv.payment_frequency) && !chit && !isMarketInvestment(inv.type_code)
      ? { amount: Number(inv.amount || 0), per: inv.payment_frequency === 'yearly' ? 'yr' : 'mo' } : null,
    grams: isMetalInvestment(inv.type_code) ? Number(inv.total_units || 0) : 0,
    paid: effectiveInvestedSoFar(inv),
    held: heldAmount(inv),
    projected: effectiveCurrentValue(inv),
    fixed,
    maturity,
    interest: real ? real.grossInterest : fixed ? Math.max(0, Number(inv.maturity_value) - effectiveInvestedAmount(inv)) : 0,
    renews: fixed && Boolean(inv.auto_renew),
    real,
  };
}

function groupPlans(plans, keyOf, labelOf = keyOf) {
  const groups = new Map();
  for (const plan of plans) {
    const key = keyOf(plan);
    const group = groups.get(key) || { label: labelOf(plan), plans: [], held: 0 };
    group.plans.push(plan);
    group.held += plan.held;
    groups.set(key, group);
  }
  return [...groups.values()].filter((group) => group.held > 0).sort((a, b) => b.held - a.held);
}

/** Keeps the biggest groups and folds the rest into one row, so the chart stays readable. */
function foldSmall(groups, limit) {
  if (groups.length <= limit) return groups;
  const rest = groups.slice(limit - 1);
  return [...groups.slice(0, limit - 1), { label: `${rest.length} others`, plans: rest.flatMap((g) => g.plans), held: sumOf(rest, (g) => g.held), folded: true }];
}

/** Unpaid instalments of one plan. Paid-ahead ones are left out. */
function openInstalments(inv) {
  if (isMarketInvestment(inv.type_code) || isLiquiditySaving(inv)) return [];
  const slots = Array.isArray(inv.payment_installments) ? inv.payment_installments : buildRecurringPaymentSchedule(inv);
  return slots.filter((slot) => !slot.paid).map((slot) => ({ date: day(slot.due_date), amount: Number(slot.amount || 0) })).filter((slot) => slot.date);
}

function collectEvents(plans, today) {
  const events = [];
  for (const plan of plans) {
    for (const slot of openInstalments(plan.inv)) {
      if (slot.date >= today && slot.amount > 0) events.push({ ...slot, plan, kind: 'out', what: `${plan.title} instalment` });
    }
    if (plan.fixed && plan.ends >= today) {
      events.push({ date: plan.ends, amount: plan.maturity, plan, kind: plan.renews ? 'renews' : 'in', what: `${plan.title} ${plan.renews ? 'renews automatically' : 'matures'}` });
    }
    if (isChitInvestment(plan.inv.type_code) && plan.start) {
      const details = plan.inv.chit_details || {};
      const pickMonth = Number(details.pick_month || 0);
      const prize = Number(plan.inv.maturity_value || details.summary?.prize || 0);
      if (pickMonth > 0 && prize > 0 && !chitPrizeReachedOn(plan.inv, today)) {
        events.push({ date: day(addMonths(plan.start, pickMonth - 1)), amount: prize, plan, kind: 'in', what: `${plan.title} chit payout` });
      }
    }
  }
  return events.sort((a, b) => a.date - b.date);
}

function buildYearAhead(events, today) {
  const sameMonth = (date, month) => date.getFullYear() === month.getFullYear() && date.getMonth() === month.getMonth();
  const thisMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  // Late in a month with nothing left to happen, start from the next one.
  const first = events.some((event) => sameMonth(event.date, thisMonth)) ? thisMonth : addMonths(thisMonth, 1);
  const months = Array.from({ length: 12 }, (_, i) => {
    const date = addMonths(first, i);
    const list = events.filter((event) => sameMonth(event.date, date));
    const outs = list.filter((event) => event.kind === 'out');
    const ins = list.filter((event) => event.kind === 'in');
    return { date, outs, ins, renewals: list.filter((event) => event.kind === 'renews'), out: sumOf(outs, (e) => e.amount), in: sumOf(ins, (e) => e.amount) };
  });
  return { months, out: sumOf(months, (m) => m.out), in: sumOf(months, (m) => m.in), first, last: months[11].date };
}

function buildGrowth(plans, today) {
  const fixed = plans.filter((plan) => plan.fixed && plan.start && plan.ends);
  if (!fixed.length) return null;
  const from = new Date(Math.min(today, ...fixed.map((plan) => plan.start)));
  const last = new Date(Math.max(today, ...fixed.map((plan) => plan.ends)));
  const at = (date) => ({
    date,
    value: sumOf(fixed, (plan) => valueAtDate(plan.inv, date)),
    paid: sumOf(fixed, (plan) => investedAtDate(plan.inv, date)),
  });
  const points = [];
  for (let i = 0; ; i += 1) {
    const date = addMonths(new Date(from.getFullYear(), from.getMonth(), 1), i);
    if (date >= last) break;
    points.push(at(date));
  }
  // End just after the last maturity, so that plan counts at its full value.
  points.push(at(new Date(last.getTime() + DAY_MS)));
  return {
    points,
    today,
    end: points[points.length - 1],
    interest: sumOf(fixed, (plan) => plan.interest),
    overdue: sumOf(fixed, (plan) => Number(plan.inv.payment_overdue_count || 0)),
  };
}

const monthsUntil = (date, today) => Math.max(1, (date.getFullYear() - today.getFullYear()) * 12 + date.getMonth() - today.getMonth());

function buildWealth(goal, saved, today) {
  if (!(goal?.amount > 0)) return null;
  const by = day(goal.date);
  const gap = Math.max(0, goal.amount - saved);
  return {
    target: goal.amount, saved, by,
    pct: gap > 0 ? Math.min(99, percent(saved, goal.amount)) : 100,
    status: gap === 0 ? 'completed' : by && by < today ? 'not_yet' : 'pending',
    perMonth: gap > 0 && by && by >= today ? gap / monthsUntil(by, today) : null,
  };
}

function buildGoals(goals, investments, today) {
  return goals.map((goal) => {
    const target = Number(goal.required_amount ?? goalTargetAmount(goal, today)) || 0;
    const saved = Number(goal.current_amount || 0);
    const gap = Math.max(0, target - saved);
    const by = isLiquidityGoal(goal) ? null : day(goal.target_date);
    const monthsLeft = by ? monthsUntil(by, today) : null;
    const status = goalOutcomeStatus({ ...goal, required_amount: target }, today);
    const funding = investments
      .filter((inv) => inv.goal_id === goal.id && (isActiveInvestment(inv) || isMetalInvestment(inv.type_code)))
      .map((inv) => ({ title: planTitle(inv), amount: effectiveInvestedSoFar(inv) }))
      .filter((item) => item.amount > 0)
      .sort((a, b) => b.amount - a.amount);
    return {
      id: goal.id,
      name: goal.name,
      year: goalScopeYear(goal),
      liquidity: isLiquidityGoal(goal),
      target, saved, gap, by, status, funding,
      // Never round an unfinished goal up to 100%.
      pct: status === 'completed' ? 100 : Math.min(99, percent(saved, target)),
      perMonth: status === 'pending' && monthsLeft ? gap / monthsLeft : null,
    };
  });
}

function buildAlerts({ plans, goals, events, today }) {
  const alerts = [];
  const late = plans.map((plan) => ({ plan, slots: openInstalments(plan.inv).filter((slot) => slot.date < today) })).filter((item) => item.slots.length);
  if (late.length) {
    const slots = late.flatMap((item) => item.slots);
    alerts.push({
      title: `${plural(slots.length, 'instalment')} not marked as paid`,
      text: `${inr(sumOf(slots, (s) => s.amount))} was due on ${late.length === 1 ? late[0].plan.title : plural(late.length, 'plan')}.`,
    });
  }
  for (const event of events.filter((e) => e.kind !== 'out' && daysBetween(today, e.date) <= MATURING_SOON_DAYS).slice(0, 2)) {
    const days = daysBetween(today, event.date);
    alerts.push({
      title: `${event.what} ${days === 0 ? 'today' : `in ${plural(days, 'day')}`}`,
      text: `${inr(event.amount)} on ${fmtDate(event.date)}.`,
    });
  }
  const short = goals.find((goal) => goal.liquidity && goal.gap > 0);
  if (short) alerts.push({ title: `${short.name} is ${inr(short.gap)} short`, text: `${inr(short.saved)} is kept available against a goal of ${inr(short.target)}.` });
  const missed = goals.filter((goal) => goal.status === 'not_yet');
  if (missed.length) {
    alerts.push({
      title: missed.length === 1 ? `${missed[0].name} is past its target date` : `${missed.length} goals are past their target dates`,
      text: `${inr(sumOf(missed, (g) => g.gap))} is still needed.`,
    });
  }
  const rated = plans.filter((plan) => plan.real);
  const behind = rated.filter((plan) => !plan.real.beatsInflation);
  if (behind.length) alerts.push({ title: `${behind.length} of ${plural(rated.length, 'deposit')} will not beat inflation`, text: 'This is after income tax. See “What each deposit really earns”.' });
  return alerts.slice(0, MAX_ALERTS);
}

export function buildPortfolioReport({ investments = [], goals = [], metalGoals = [], wealthGoal = null, taxDefaults, now = new Date() }) {
  const today = day(now);
  const active = investments.filter(isActiveInvestment);
  // "wife" and "Wife" are one person: keep the first spelling seen.
  const holders = new Map();
  const plans = active.map((inv) => toPlan(inv, taxDefaults)).map((plan) => {
    const key = personKey(plan.holder);
    if (!holders.has(key)) holders.set(key, plan.holder);
    return { ...plan, holder: holders.get(key) };
  });
  const summary = summarizePortfolio(investments);
  const total = summary.overall.held;

  const assets = ASSETS.map((asset) => {
    const list = plans.filter((plan) => plan.asset === asset.key);
    return { ...asset, plans: list, held: sumOf(list, (p) => p.held), paid: sumOf(list, (p) => p.paid), projected: sumOf(list, (p) => p.projected) };
  }).filter((asset) => asset.plans.length);

  const events = collectEvents(plans, today);
  const goalRows = buildGoals(goals, investments, today);
  const rated = plans.filter((plan) => plan.ratePct && plan.asset === 'deposits' && plan.paid > 0);
  const ratedPaid = sumOf(rated, (plan) => plan.paid);

  return {
    today,
    plans,
    assets,
    total,
    paid: sumOf(plans, (plan) => plan.paid),
    projected: summary.overall.projected,
    interest: sumOf(plans, (plan) => plan.interest),
    avgRate: ratedPaid > 0 ? sumOf(rated, (plan) => plan.ratePct * plan.paid) / ratedPaid : null,
    byType: foldSmall(groupPlans(plans, (plan) => `${plan.asset}:${plan.type}`, (plan) => plan.type), 10),
    byBank: foldSmall(groupPlans(plans, (plan) => plan.bank.trim().toLowerCase(), (plan) => plan.bank), 8),
    byHolder: groupPlans(plans, (plan) => personKey(plan.holder), (plan) => plan.holder),
    growth: buildGrowth(plans, today),
    maturities: plans.filter((plan) => plan.fixed && plan.ends >= today).sort((a, b) => a.ends - b.ends),
    goals: goalRows,
    wealth: buildWealth(wealthGoal, summary.cash.invested, today),
    metalGoals: metalGoals.map((goal) => {
      const grams = metalGrams(investments, goal.metal, goal.person);
      return { ...goal, asset: goal.metal === 'GOLD' ? 'gold' : 'silver', grams, pct: metalGoalPct(grams, goal.target_g) };
    }),
    events,
    yearAhead: buildYearAhead(events, today),
    alerts: buildAlerts({ plans, goals: goalRows, events, today }),
    assumed: {
      taxSlabPct: taxDefaults.taxSlabPct,
      inflationPct: taxDefaults.inflationPct,
      used: plans.some((plan) => plan.real && (plan.inv.tax_slab_pct == null || plan.inv.inflation_pct == null)),
    },
  };
}

