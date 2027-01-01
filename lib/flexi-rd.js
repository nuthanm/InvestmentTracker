import { computeMaturity } from './format';

/** Stored as custom_type on an RD. Any amount goes in on any day, so it has deposits instead of instalments. */
export const FLEXI_RD = 'Flexi RD';

export function isFlexiRd(investment) {
  return investment?.type_code === 'RD' && investment?.custom_type === FLEXI_RD;
}

const dateParts = (value) => String(value).slice(0, 10).split('-').map(Number);

/** Months from one 'YYYY-MM-DD' date to a later one, with spare days as a part of a month. */
export function monthsBetween(from, to) {
  const [y1, m1, d1] = dateParts(from);
  const [y2, m2, d2] = dateParts(to);
  const lastDay = new Date(Date.UTC(y2, m2, 0)).getUTCDate();
  // 31 Jan to 28 Feb is one full month, not a month short of three days.
  const startDay = Math.min(d1, lastDay);
  return Math.max(0, (y2 - y1) * 12 + (m2 - m1) + (d2 - startDay) / 30);
}

export function depositTotal(deposits) {
  return deposits.reduce((sum, row) => sum + Math.round(Number(row.amount) * 100), 0) / 100;
}

/** What the deposits are worth on a date. Each earns interest only from the day it went in. */
export function depositsValueOn(deposits, { ratePct, on, compounding = 'quarterly' }) {
  const value = deposits
    .filter((row) => String(row.deposited_on).slice(0, 10) <= on)
    .reduce((sum, row) => sum + computeMaturity({
      amount: Number(row.amount),
      ratePct: Number(ratePct),
      months: monthsBetween(row.deposited_on, on),
      compounding,
    }), 0);
  return Math.round(value * 100) / 100;
}
