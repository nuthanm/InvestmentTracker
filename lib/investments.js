import {
  buildChitSchedule,
  chitPaymentsThroughMonth,
  chitPrizeHeld,
  isChitInvestment,
  totalChitPayments,
} from '@/lib/chit';

export const MARKET_TYPE_CODES = ['MF', 'ST', 'ETF'];

export const METAL_TYPE_CODES = ['GOLD', 'SILV'];

export { isChitInvestment };

export const METAL_TRANSACTION_TYPES = [
  { value: 'buy',  label: 'Purchase' },
  { value: 'sell', label: 'Sell' },
];

export const MARKET_TRANSACTION_TYPES = [
  { value: 'buy', label: 'Buy' },
  { value: 'redeem', label: 'Redeem / Sell' },
  { value: 'dividend', label: 'Dividend' },
  { value: 'bonus', label: 'Bonus units' },
  { value: 'split', label: 'Split adjustment' },
  { value: 'switch_in', label: 'Switch in' },
  { value: 'switch_out', label: 'Switch out' },
];

const BUY_TYPES = new Set(['buy', 'switch_in']);
const SELL_TYPES = new Set(['redeem', 'sell', 'switch_out']);
const ZERO_COST_UNIT_TYPES = new Set(['bonus', 'split']);

const roundMoney = (n) => Math.round((Number(n) || 0) * 100) / 100;
const roundUnits = (n) => Math.round((Number(n) || 0) * 1000000) / 1000000;

export function isMarketInvestment(typeCode) {
  return MARKET_TYPE_CODES.includes(typeCode);
}

export function isMetalInvestment(typeCode) {
  return METAL_TYPE_CODES.includes(typeCode);
}

export function isTransactionBased(typeCode) {
  return isMarketInvestment(typeCode) || isMetalInvestment(typeCode);
}

/** Gold or silver paid in monthly instalments, the same way a recurring deposit is paid. */
export function isMetalScheme(investment) {
  return isMetalInvestment(investment?.type_code)
    && isRecurringFrequency(investment?.payment_frequency)
    && Number(investment?.tenure_months || 0) > 0
    && Number(investment?.amount || 0) > 0;
}

/** Cash parked so it stays available, rather than a holding meant to grow. */
export function isLiquiditySaving(investment) {
  const value = investment?.for_liquidity;
  return value === true || value === 't' || value === 'true' || value === 1 || value === '1';
}

export function missingLiquidityColumn(err) {
  const msg = String(err?.message || '').toLowerCase();
  return msg.includes('for_liquidity') && (msg.includes('does not exist') || err?.code === '42703');
}

export function getTransactionTypeLabel(type) {
  return MARKET_TRANSACTION_TYPES.find((item) => item.value === type)?.label
    || METAL_TRANSACTION_TYPES.find((item) => item.value === type)?.label
    || type;
}

export function computeTransactionGross(tx) {
  const totalAmount = Number(tx?.total_amount);
  if (Number.isFinite(totalAmount) && totalAmount > 0) return roundMoney(totalAmount);
  return roundMoney((Number(tx?.units) || 0) * (Number(tx?.price_per_unit) || 0));
}

export function computeTransactionNetAmount(tx) {
  const gross = computeTransactionGross(tx);
  const charges = Number(tx?.charges) || 0;
  const taxes = Number(tx?.taxes) || 0;
  const type = String(tx?.transaction_type || '').toLowerCase();

  if (BUY_TYPES.has(type)) return roundMoney(gross + charges + taxes);
  if (SELL_TYPES.has(type)) return roundMoney(gross - charges - taxes);
  return roundMoney(gross);
}

function dateKey(value) {
  if (value instanceof Date) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  return String(value || '').slice(0, 10);
}

function timestampKey(value) {
  if (value instanceof Date) return value.toISOString();
  return String(value || '');
}

function compareTransactionsChronologically(a, b) {
  const dateDiff = dateKey(a.trade_date).localeCompare(dateKey(b.trade_date));
  if (dateDiff !== 0) return dateDiff;
  return timestampKey(a.created_at || a.id).localeCompare(timestampKey(b.created_at || b.id));
}

export function summarizeMarketTransactions(transactions = []) {
  const ordered = [...transactions].sort(compareTransactionsChronologically);

  let totalUnits = 0;
  let remainingCostBasis = 0;
  let investedAmount = 0;
  let redeemedAmount = 0;
  let dividendAmount = 0;
  let realizedGainLoss = 0;

  for (const tx of ordered) {
    const type = String(tx.transaction_type || '').toLowerCase();
    const units = Number(tx.units) || 0;
    const netAmount = computeTransactionNetAmount(tx);

    if (BUY_TYPES.has(type)) {
      investedAmount += netAmount;
      totalUnits += units;
      remainingCostBasis += netAmount;
      continue;
    }

    if (SELL_TYPES.has(type)) {
      const avgCost = totalUnits > 0 ? remainingCostBasis / totalUnits : 0;
      const costSold = avgCost * units;
      totalUnits -= units;
      remainingCostBasis -= costSold;
      if (Math.abs(totalUnits) < 0.000001) totalUnits = 0;
      if (Math.abs(remainingCostBasis) < 0.01) remainingCostBasis = 0;
      redeemedAmount += netAmount;
      realizedGainLoss += netAmount - costSold;
      continue;
    }

    if (type === 'dividend') {
      dividendAmount += netAmount;
      continue;
    }

    if (ZERO_COST_UNIT_TYPES.has(type)) {
      totalUnits += units;
    }
  }

  if (totalUnits < 0) totalUnits = 0;
  if (remainingCostBasis < 0) remainingCostBasis = 0;

  const averageBuyPrice = totalUnits > 0 ? remainingCostBasis / totalUnits : 0;
  const currentValue = remainingCostBasis + redeemedAmount + dividendAmount;

  return {
    total_units: roundUnits(totalUnits),
    invested_amount: roundMoney(investedAmount),
    redeemed_amount: roundMoney(redeemedAmount),
    dividend_amount: roundMoney(dividendAmount),
    realized_gain_loss: roundMoney(realizedGainLoss),
    remaining_cost_basis: roundMoney(remainingCostBasis),
    average_buy_price: roundMoney(averageBuyPrice),
    current_value: roundMoney(currentValue),
    has_open_units: totalUnits > 0,
    is_closed: totalUnits === 0 && ordered.length > 0,
    market_transaction_count: ordered.length,
  };
}

// Replays transactions in date order and returns the first sell/redeem that
// exceeds the units held at that point, or null when the history is consistent.
export function findHoldingShortfall(transactions = []) {
  const ordered = [...transactions].sort(compareTransactionsChronologically);

  let totalUnits = 0;
  for (const tx of ordered) {
    const type = String(tx.transaction_type || '').toLowerCase();
    const units = Number(tx.units) || 0;
    if (BUY_TYPES.has(type) || ZERO_COST_UNIT_TYPES.has(type)) {
      totalUnits += units;
    } else if (SELL_TYPES.has(type)) {
      if (units - totalUnits > 0.000001) return tx;
      totalUnits -= units;
    }
  }
  return null;
}

function startOfDay(value) {
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return null;
  dt.setHours(0, 0, 0, 0);
  return dt;
}

const DAY_MS = 1000 * 60 * 60 * 24;

export function parseScheduleDate(value) {
  const match = String(value).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
}

function addCalendarMonths(date, months) {
  const day = date.getDate();
  const due = new Date(date.getFullYear(), date.getMonth() + months, 1);
  const lastDay = new Date(due.getFullYear(), due.getMonth() + 1, 0).getDate();
  due.setDate(Math.min(day, lastDay));
  return due;
}

function formatDateOnly(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Due date of a monthly plan's nth payment (0 = first). The first is paid on opening. Later ones fall
 * on the deduction day of each following month when one is set, else on the opening day.
 */
export function monthlyDueDate(investment, index) {
  const start = parseScheduleDate(investment.start_date);
  const debitDay = Number(investment.debit_day || 0);
  if (index === 0 || !(debitDay >= 1 && debitDay <= 31)) return addCalendarMonths(start, index);
  const lastDay = new Date(start.getFullYear(), start.getMonth() + index + 1, 0).getDate();
  return new Date(start.getFullYear(), start.getMonth() + index, Math.min(debitDay, lastDay));
}

export function buildRecurringPaymentSchedule(investment) {
  const frequency = investment?.payment_frequency;
  if (frequency !== 'monthly' && frequency !== 'yearly') return [];
  if (!investment?.start_date) return [];

  const start = parseScheduleDate(investment.start_date);
  const tenureMonths = Number(investment.tenure_months || 0);
  const amount = Number(investment.amount || 0);
  const schedule = [];

  if (frequency === 'monthly') {
    const chitRows = isChitInvestment(investment.type_code) && investment.chit_details
      ? buildChitSchedule(investment.chit_details, tenureMonths, investment.chit_details?.pick_month)
      : null;

    for (let monthIndex = 0; monthIndex < tenureMonths; monthIndex += 1) {
      const due = monthlyDueDate(investment, monthIndex);
      schedule.push({
        period_label: due.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }),
        due_date: formatDateOnly(due),
        amount: chitRows ? Number(chitRows[monthIndex]?.payment || 0) : amount,
        chit_month: monthIndex + 1,
      });
    }
    return schedule;
  }

  const years = Math.floor(tenureMonths / 12);
  for (let yearIndex = 0; yearIndex < years; yearIndex += 1) {
    const due = new Date(start);
    due.setFullYear(due.getFullYear() + yearIndex);
    const startYear = due.getFullYear();
    schedule.push({
      period_label: `${startYear}-${String(startYear + 1).slice(2)}`,
      due_date: formatDateOnly(due),
      amount,
    });
  }

  return schedule;
}

function dateOnly(value) {
  if (!value) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString().slice(0, 10);
}

function recordedInstallmentAmount(record, slot) {
  const recorded = Number(record?.amount);
  if (Number.isFinite(recorded) && recorded > 0) return recorded;
  return Number(slot?.amount || 0);
}

export function summarizeRecurringPaymentProgress(investment, paymentRecords = [], asOfDate = new Date()) {
  const schedule = buildRecurringPaymentSchedule(investment);
  if (!schedule.length) return null;

  const today = startOfDay(asOfDate);
  const recordsByPeriod = new Map(paymentRecords.map((record) => [String(record.period_label), record]));

  let paidCount = 0;
  let paidAmount = 0;
  let overdueCount = 0;
  let nextDue = null;
  const installments = [];

  for (const slot of schedule) {
    const record = recordsByPeriod.get(String(slot.period_label));
    const paid = Boolean(record?.paid);
    const amount = recordedInstallmentAmount(record, slot);
    installments.push({
      due_date: slot.due_date,
      amount,
      paid,
      paid_at: paid ? (dateOnly(record?.paid_at) || slot.due_date) : null,
      rate_per_gram: Number(record?.rate_per_gram || 0),
      grams: Number(record?.grams || 0),
    });

    if (paid) {
      paidCount += 1;
      paidAmount += amount;
      continue;
    }

    const dueDate = startOfDay(slot.due_date);
    if (dueDate && today && dueDate < today) overdueCount += 1;
    if (!nextDue) nextDue = { ...slot, dueDate };
  }

  const nextDueDays = nextDue?.dueDate && today ? Math.round((nextDue.dueDate - today) / DAY_MS) : null;

  return {
    payment_schedule_length: schedule.length,
    payment_paid_count: paidCount,
    payment_paid_amount: roundMoney(paidAmount),
    payment_overdue_count: overdueCount,
    payment_installments: installments,
    next_due_date: nextDue?.due_date || null,
    next_due_period_label: nextDue?.period_label || null,
    next_due_days: nextDue ? nextDueDays : null,
    next_due_is_due_today: nextDueDays === 0,
    next_due_is_overdue: nextDueDays != null && nextDueDays < 0,
    scheme_grams: roundUnits(installments.reduce((sum, slot) => sum + (slot.paid ? Number(slot.grams || 0) : 0), 0)),
  };
}

/** Monthly scheme grams count as held metal until a purchase weight is recorded. */
export function applyMetalSchemeGrams(investments = []) {
  return investments.map((investment) => {
    if (!isMetalScheme(investment)) return investment;
    const schemeGrams = Number(investment.scheme_grams || 0);
    if (!(schemeGrams > 0)) return investment;
    const purchaseUnits = Number(investment.total_units || 0);
    return {
      ...investment,
      total_units: roundUnits(purchaseUnits + schemeGrams),
    };
  });
}

/**
 * Sum of recurring installments that count as invested on asOfDate.
 * A due date alone does not count. Only installments marked paid are included.
 * Future chart points may assume still-upcoming installments will be paid.
 * Returns null when payment tracking was not attached.
 */
export function recurringContributionsAsOf(investment, asOfDate = new Date(), { projectFuture = false } = {}) {
  const installments = investment?.payment_installments;
  if (!Array.isArray(installments)) return null;

  const asOf = startOfDay(asOfDate);
  const today = startOfDay(new Date());
  if (!asOf) return 0;

  let total = 0;
  for (const slot of installments) {
    const amount = Number(slot.amount || 0);
    if (slot.paid) {
      const paidOn = startOfDay(slot.paid_at || slot.due_date);
      if (paidOn && paidOn <= asOf) total += amount;
      continue;
    }

    if (!projectFuture || !today) continue;
    const due = startOfDay(slot.due_date);
    if (due && due > today && due <= asOf) total += amount;
  }

  return roundMoney(total);
}

export function partialWithdrawnAsOf(investment, asOfDate = new Date()) {
  const rows = investment?.partial_withdrawals;
  if (!Array.isArray(rows) || rows.length === 0) return 0;

  const asOf = startOfDay(asOfDate);
  if (!asOf) return 0;

  let total = 0;
  for (const row of rows) {
    const when = startOfDay(row.withdrawn_on || row.withdrawn_at || row.created_at);
    if (when && when <= asOf) total += Number(row.amount || 0);
  }
  return roundMoney(total);
}

/** Withdrawals can be recorded on any plan held as cash. Units and metal are sold instead, and a bank balance is edited. */
export function supportsWithdrawals(investment) {
  return !!investment && !isTransactionBased(investment.type_code) && !isLiquiditySaving(investment);
}

/** True once the calendar month the chit is taken in has begun. */
export function chitPrizeReachedOn(investment, date = new Date()) {
  if (!isChitInvestment(investment?.type_code) || !investment?.chit_details || !investment.start_date) return false;
  const pickMonth = Number(investment.chit_details.pick_month || 0);
  const start = startOfDay(investment.start_date);
  const on = startOfDay(date);
  if (!(pickMonth > 0) || !start || !on) return false;
  return on >= new Date(start.getFullYear(), start.getMonth() + pickMonth - 1, 1);
}

function chitPrizeAmount(investment) {
  const details = investment.chit_details;
  return chitPrizeHeld(details, Number(investment.maturity_value || details.summary?.prize || 0));
}

/** Withdrawals made after the chit was taken. They come out of the prize, not the instalments. */
export function chitPrizeWithdrawnAsOf(investment, asOfDate = new Date()) {
  const rows = (investment?.partial_withdrawals || []).filter((row) => chitPrizeReachedOn(investment, row.withdrawn_on));
  return partialWithdrawnAsOf({ partial_withdrawals: rows }, asOfDate);
}

/**
 * What a withdrawal dated `withdrawnOn` can draw on, counting every withdrawal already recorded:
 * the prize for a chit already taken, the paid instalments for other recurring plans, else the amount.
 */
export function withdrawalLimit(investment, { paidTotal = 0, withdrawnOn = new Date() } = {}) {
  const everything = new Date(8.64e15);
  let source = 'amount';
  let total = Number(investment?.amount || 0);
  let withdrawn = partialWithdrawnAsOf(investment, everything);
  if (chitPrizeReachedOn(investment, withdrawnOn)) {
    source = 'prize';
    total = chitPrizeAmount(investment);
    withdrawn = chitPrizeWithdrawnAsOf(investment, everything);
  } else if (isRecurringFrequency(investment?.payment_frequency)) {
    source = 'paid';
    total = Number(paidTotal || 0);
  }
  return { source, total: roundMoney(total), left: roundMoney(Math.max(0, total - withdrawn)) };
}

/** Maturity value once withdrawn money is left out. A lump sum loses the interest on that part too. */
export function maturityAfterWithdrawals(investment, asOfDate = new Date()) {
  const value = Number(investment.maturity_value || investment.amount || 0);
  const withdrawn = partialWithdrawnAsOf(investment, asOfDate);
  if (withdrawn <= 0) return value;
  if (isRecurringFrequency(investment.payment_frequency)) return roundMoney(Math.max(0, value - withdrawn));
  const amount = Number(investment.amount || 0);
  return amount > 0 ? roundMoney(value * Math.max(0, 1 - withdrawn / amount)) : 0;
}

/** Lump sum still in the plan. */
export function lumpSumLeftAsOf(investment, asOfDate = new Date()) {
  return roundMoney(Math.max(0, Number(investment.amount || 0) - partialWithdrawnAsOf(investment, asOfDate)));
}

/** Checked contributions minus partial withdrawals. The plan itself stays open. */
export function netRecurringInvestedAsOf(investment, asOfDate = new Date(), options = {}) {
  const gross = recurringContributionsAsOf(investment, asOfDate, options);
  if (gross == null) return null;
  return roundMoney(Math.max(0, gross - partialWithdrawnAsOf(investment, asOfDate)));
}

export function attachPartialWithdrawals(investments = [], withdrawals = []) {
  const grouped = new Map();
  for (const row of withdrawals) {
    const key = String(row.investment_id);
    const entry = {
      id: row.id,
      amount: roundMoney(row.amount),
      withdrawn_on: row.withdrawn_on ? dateKey(row.withdrawn_on) : dateOnly(row.created_at),
      notes: row.notes || '',
    };
    const bucket = grouped.get(key);
    if (bucket) bucket.push(entry);
    else grouped.set(key, [entry]);
  }

  return investments.map((investment) => {
    const rows = grouped.get(String(investment.id));
    if (!rows) return investment;
    return { ...investment, partial_withdrawals: rows };
  });
}

export function attachRecurringPaymentSummaries(investments = [], paymentRecords = []) {
  const grouped = new Map();
  for (const record of paymentRecords) {
    const key = String(record.investment_id);
    const bucket = grouped.get(key);
    if (bucket) bucket.push(record);
    else grouped.set(key, [record]);
  }

  return investments.map((investment) => {
    if (investment.payment_frequency !== 'monthly' && investment.payment_frequency !== 'yearly') return investment;
    const summary = summarizeRecurringPaymentProgress(investment, grouped.get(String(investment.id)) || []);
    return summary ? { ...investment, ...summary } : investment;
  });
}

export function attachInvestmentSummaries(investments = [], transactions = []) {
  const grouped = new Map();
  for (const tx of transactions) {
    const key = String(tx.investment_id);
    const bucket = grouped.get(key);
    if (bucket) bucket.push(tx);
    else grouped.set(key, [tx]);
  }

  return investments.map((investment) => {
    if (!isMarketInvestment(investment.type_code) && !isMetalInvestment(investment.type_code)) return investment;
    return {
      ...investment,
      ...summarizeMarketTransactions(grouped.get(String(investment.id)) || []),
    };
  });
}

export function isRecurringFrequency(frequency) {
  return frequency === 'monthly' || frequency === 'yearly';
}

export function isLumpSumInvestment(investment) {
  if (!investment) return false;
  if (isMarketInvestment(investment.type_code) || isMetalInvestment(investment.type_code)) return false;
  return !isRecurringFrequency(investment.payment_frequency || 'lump_sum');
}

export function monthsElapsedOnSchedule(investment, asOfDate = new Date()) {
  if (!investment?.start_date) return 0;
  const start = new Date(investment.start_date);
  if (Number.isNaN(start.getTime())) return 0;
  start.setHours(0, 0, 0, 0);
  const today = new Date(asOfDate);
  today.setHours(0, 0, 0, 0);
  if (today < start) return 0;

  const tenureMonths = Number(investment.tenure_months || 0);
  const monthsDiff = (today.getFullYear() - start.getFullYear()) * 12 + (today.getMonth() - start.getMonth());
  const dueThisMonth = investment.payment_frequency === 'monthly'
    ? monthlyDueDate(investment, monthsDiff)
    : addCalendarMonths(start, monthsDiff);
  return Math.max(0, Math.min(monthsDiff + (dueThisMonth <= today ? 1 : 0), tenureMonths));
}

/**
 * For a chit whose prize was taken and spent (fully or partly), either marked on
 * the plan or recorded as withdrawals, the amount still held as savings. Null when the prize is kept or not yet taken, so
 * callers fall back to the normal paid-so-far / prize logic.
 */
export function chitSpentPrizeHeld(investment, asOfDate = new Date()) {
  if (!isChitInvestment(investment?.type_code) || !investment?.chit_details) return null;
  const details = investment.chit_details;
  const withdrawn = chitPrizeWithdrawnAsOf(investment, asOfDate);
  if (withdrawn > 0) return roundMoney(Math.max(0, chitPrizeAmount(investment) - withdrawn));
  const mode = details.prize_use?.mode;
  if (!mode || mode === 'kept') return null;
  const pickMonth = Number(details.pick_month || 0);
  if (!(pickMonth > 0) || !investment.start_date) return null;
  if (monthsElapsedOnSchedule(investment, asOfDate) < pickMonth) return null;
  return roundMoney(chitPrizeAmount(investment));
}

export function yearsElapsedOnSchedule(investment, asOfDate = new Date()) {
  if (!investment?.start_date) return 0;
  const start = new Date(investment.start_date);
  if (Number.isNaN(start.getTime())) return 0;
  start.setHours(0, 0, 0, 0);
  const today = new Date(asOfDate);
  today.setHours(0, 0, 0, 0);
  if (today < start) return 0;

  const years = Math.floor(Number(investment.tenure_months || 0) / 12);
  const yearsDiff = today.getFullYear() - start.getFullYear();
  const dueThisYear = new Date(start);
  dueThisYear.setFullYear(dueThisYear.getFullYear() + yearsDiff);
  return Math.max(0, Math.min(yearsDiff + (dueThisYear <= today ? 1 : 0), years));
}

export function tenurePeriodTotal(investment) {
  const tenureMonths = Number(investment?.tenure_months || 0);
  if (tenureMonths <= 0) return 0;
  if ((investment.payment_frequency || 'lump_sum') === 'yearly') {
    return Math.max(0, Math.floor(tenureMonths / 12));
  }
  return tenureMonths;
}

export function tenurePeriodsElapsed(investment, asOfDate = new Date()) {
  if ((investment?.payment_frequency || 'lump_sum') === 'yearly') {
    return yearsElapsedOnSchedule(investment, asOfDate);
  }
  return monthsElapsedOnSchedule(investment, asOfDate);
}

/** Term leftover as done/total, e.g. 2/12. Null when the plan has no tenure. */
export function tenureProgress(investment, asOfDate = new Date()) {
  if (isLiquiditySaving(investment)) return null;
  const trackedTotal = Number(investment?.payment_schedule_length || 0);
  const calendarTotal = tenurePeriodTotal(investment);
  const total = trackedTotal > 0 ? trackedTotal : calendarTotal;
  if (total <= 0) return null;

  const elapsed = tenurePeriodsElapsed(investment, asOfDate);
  const paidRaw = investment?.payment_paid_count;
  const paid = Number(paidRaw);
  const overdue = Number(investment?.payment_overdue_count || 0);
  const usingTracking = trackedTotal > 0 && paidRaw != null && Number.isFinite(paid);
  const done = Math.max(0, Math.min(total, usingTracking ? paid : elapsed));
  const leftover = Math.max(0, total - done);

  return {
    done,
    total,
    leftover,
    label: `${done}/${total}`,
    ratio: done / total,
    complete: done >= total,
    overdue,
    deducted: usingTracking && (overdue > 0 || paid < elapsed),
  };
}

export function hasGrowthDeduction(investment) {
  const progress = tenureProgress(investment);
  return Boolean(progress?.deducted);
}

export function effectiveInvestedAmount(investment) {
  if (isMarketInvestment(investment.type_code) || isMetalInvestment(investment.type_code)) {
    return Number(investment.invested_amount || 0);
  }

  if (isChitInvestment(investment.type_code) && investment.chit_details) {
    const fromSummary = Number(investment.chit_details?.summary?.total_paid);
    if (Number.isFinite(fromSummary) && fromSummary > 0) return fromSummary;
    return totalChitPayments(investment.chit_details, investment.tenure_months, investment.chit_details?.pick_month);
  }

  const amount = Number(investment.amount || 0);
  const frequency = investment.payment_frequency || 'lump_sum';
  const tenureMonths = Number(investment.tenure_months || 0);

  if (frequency === 'monthly') return amount * tenureMonths;
  if (frequency === 'yearly') return amount * Math.floor(tenureMonths / 12);
  return amount;
}

export function effectiveInvestedSoFar(investment) {
  if (isLiquiditySaving(investment)) return roundMoney(Number(investment.amount || 0));
  if ((isMarketInvestment(investment.type_code) || isMetalInvestment(investment.type_code)) && !isMetalScheme(investment)) {
    return Number(investment.invested_amount || 0);
  }
  const spentHeld = chitSpentPrizeHeld(investment);
  if (spentHeld != null) return spentHeld;

  const amount = Number(investment.amount || 0);
  const frequency = investment.payment_frequency || 'lump_sum';
  const tenureMonths = Number(investment.tenure_months || 0);
  const recurring = isRecurringFrequency(frequency) || isChitInvestment(investment.type_code);

  if (recurring) {
    const confirmed = netRecurringInvestedAsOf(investment);
    if (confirmed != null) return confirmed;
    if (investment?.payment_paid_count != null && Number.isFinite(Number(investment.payment_paid_amount))) {
      return roundMoney(Math.max(0, Number(investment.payment_paid_amount) - partialWithdrawnAsOf(investment)));
    }
  }

  if (isChitInvestment(investment.type_code) && investment.chit_details) {
    if (!investment.start_date) {
      return totalChitPayments(investment.chit_details, tenureMonths, investment.chit_details?.pick_month);
    }
    const elapsed = monthsElapsedOnSchedule(investment);
    return chitPaymentsThroughMonth(
      investment.chit_details,
      tenureMonths,
      elapsed,
      investment.chit_details?.pick_month
    );
  }

  if (frequency !== 'monthly' && frequency !== 'yearly') {
    return lumpSumLeftAsOf(investment);
  }

  if (!investment.start_date) {
    return frequency === 'monthly' ? amount * tenureMonths : amount * Math.floor(tenureMonths / 12);
  }

  const start = new Date(investment.start_date);
  start.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  if (today < start) return 0;

  if (frequency === 'monthly') {
    return amount * monthsElapsedOnSchedule(investment);
  }

  return amount * yearsElapsedOnSchedule(investment);
}

export function effectiveCurrentValue(investment) {
  if (Number(investment.closure_amount) > 0 && investment.lifecycle_status && investment.lifecycle_status !== 'active') {
    return Number(investment.closure_amount);
  }

  if (isLiquiditySaving(investment)) return roundMoney(Number(investment.amount || 0));

  if (isMetalScheme(investment)) {
    const held = Number(investment.current_value || 0);
    if (held > 0) return held;
    return effectiveInvestedSoFar(investment);
  }

  if (isMarketInvestment(investment.type_code) || isMetalInvestment(investment.type_code)) {
    return Number(investment.current_value || 0);
  }

  if (isChitInvestment(investment.type_code) && investment.chit_details) {
    const spentHeld = chitSpentPrizeHeld(investment);
    if (spentHeld != null) return spentHeld;
    const pickMonth = Number(investment.chit_details?.pick_month || 0);
    const elapsed = investment.start_date ? monthsElapsedOnSchedule(investment) : 0;
    if (pickMonth > 0 && elapsed >= pickMonth) {
      return Number(investment.maturity_value || investment.chit_details?.summary?.prize || 0);
    }
    return effectiveInvestedSoFar(investment);
  }

  return maturityAfterWithdrawals(investment);
}

export function effectiveReturnsValue(investment) {
  return effectiveCurrentValue(investment) - effectiveInvestedAmount(investment);
}
