import { computeMaturity, computeRecurringMaturity } from '@/lib/format';
import { isChitInvestment, netRecurringInvestedAsOf, chitSpentPrizeHeld, lumpSumLeftAsOf, maturityAfterWithdrawals } from '@/lib/investments';
import { chitPaymentsThroughMonth } from '@/lib/chit';

export const MS_MONTH = 30.4375 * 24 * 60 * 60 * 1000;

/** Projected value of a single non-market investment at date D. */
export function valueAtDate(inv, D) {
  const start = inv.start_date ? new Date(inv.start_date) : null;
  if (!start || D < start) return 0;

  const spentHeld = chitSpentPrizeHeld(inv, D);
  if (spentHeld != null) return spentHeld;

  const maturity = inv.maturity_date ? new Date(inv.maturity_date) : null;
  if (maturity && D >= maturity) return maturityAfterWithdrawals(inv, D);

  if (isChitInvestment(inv.type_code) && inv.chit_details) {
    const tenureMonths = Number(inv.tenure_months || 0);
    const monthsDiff = (D.getFullYear() - start.getFullYear()) * 12 + (D.getMonth() - start.getMonth());
    const due = new Date(start);
    due.setMonth(due.getMonth() + monthsDiff);
    const elapsed = Math.max(0, Math.min(monthsDiff + (due <= D ? 1 : 0), tenureMonths));
    const pickMonth = Number(inv.chit_details.pick_month || 0);
    if (pickMonth > 0 && elapsed >= pickMonth) {
      return Number(inv.maturity_value || inv.chit_details?.summary?.prize || 0);
    }
    const confirmed = netRecurringInvestedAsOf(inv, D, { projectFuture: true });
    if (confirmed != null) return confirmed;
    return chitPaymentsThroughMonth(inv.chit_details, tenureMonths, elapsed, pickMonth);
  }

  const amount = Number(inv.amount || 0);
  const ratePct = Number(inv.rate_pct || 0);
  const tenureMonths = Number(inv.tenure_months || 0) + Number(inv.tenure_days || 0) / 30;
  const frequency = inv.payment_frequency || 'lump_sum';

  if ((frequency === 'monthly' || frequency === 'yearly') && Array.isArray(inv.payment_installments)) {
    const invested = investedAtDate(inv, D);
    const periods = amount > 0 ? invested / amount : 0;
    if (periods <= 0) return 0;
    const paidMonths = Math.min(frequency === 'yearly' ? periods * 12 : periods, tenureMonths);
    return computeRecurringMaturity({ amountPerPeriod: amount, ratePct, months: paidMonths, paymentFrequency: frequency });
  }

  const monthsElapsed = Math.min((D - start) / MS_MONTH, tenureMonths);
  if (monthsElapsed <= 0) return 0;

  if (frequency === 'monthly' || frequency === 'yearly') {
    return computeRecurringMaturity({ amountPerPeriod: amount, ratePct, months: monthsElapsed, paymentFrequency: frequency });
  }
  return computeMaturity({ amount: lumpSumLeftAsOf(inv, D), ratePct, months: monthsElapsed, compounding: inv.compounding || 'quarterly' });
}

/** Amount invested in a single non-market investment at date D. */
export function investedAtDate(inv, D) {
  const start = inv.start_date ? new Date(inv.start_date) : null;
  if (!start || D < start) return 0;

  const spentHeld = chitSpentPrizeHeld(inv, D);
  if (spentHeld != null) return spentHeld;

  const frequency = inv.payment_frequency || 'lump_sum';
  if (frequency === 'monthly' || frequency === 'yearly' || isChitInvestment(inv.type_code)) {
    const confirmed = netRecurringInvestedAsOf(inv, D, { projectFuture: true });
    if (confirmed != null) return confirmed;
  }

  if (isChitInvestment(inv.type_code) && inv.chit_details) {
    const tenureMonths = Number(inv.tenure_months || 0);
    const monthsDiff = (D.getFullYear() - start.getFullYear()) * 12 + (D.getMonth() - start.getMonth());
    const due = new Date(start);
    due.setMonth(due.getMonth() + monthsDiff);
    const elapsed = Math.max(0, Math.min(monthsDiff + (due <= D ? 1 : 0), tenureMonths));
    return chitPaymentsThroughMonth(inv.chit_details, tenureMonths, elapsed, inv.chit_details.pick_month);
  }

  const amount = Number(inv.amount || 0);
  const tenureMonths = Number(inv.tenure_months || 0);

  if (frequency === 'monthly') {
    const monthsDiff = (D.getFullYear() - start.getFullYear()) * 12 + (D.getMonth() - start.getMonth());
    const due = new Date(start);
    due.setMonth(due.getMonth() + monthsDiff);
    return amount * Math.max(0, Math.min(monthsDiff + (due <= D ? 1 : 0), tenureMonths));
  }
  if (frequency === 'yearly') {
    const years = Math.floor(tenureMonths / 12);
    const yd = D.getFullYear() - start.getFullYear();
    const due = new Date(start);
    due.setFullYear(due.getFullYear() + yd);
    return amount * Math.max(0, Math.min(yd + (due <= D ? 1 : 0), years));
  }
  return lumpSumLeftAsOf(inv, D); // lump_sum
}
