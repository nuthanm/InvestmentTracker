import { addMonths } from '@/lib/format';
import { isActiveInvestment } from '@/lib/investment-lifecycle';
import {
  buildRecurringPaymentSchedule,
  isChitInvestment,
  isLiquiditySaving,
  isMarketInvestment,
  isMetalInvestment,
  parseScheduleDate,
} from '@/lib/investments';

const FULL_NAMES = {
  'state bank of india': 'sbi',
  'south indian bank': 'sib',
};

/** Bank names are typed by hand, so "Axis", "Axis bank" and "AXIS Bank Ltd." must land together. */
export function bankKey(name) {
  const clean = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\b(the|ltd|limited)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (FULL_NAMES[clean]) return FULL_NAMES[clean];
  return clean.replace(/\bbank$/, '').trim() || clean;
}

/** Chit and metal plans store an organiser or jeweller where other plans store a bank. */
const paysSomeoneElse = (inv) => isChitInvestment(inv.type_code) || isMetalInvestment(inv.type_code);

/** Banks already used on plans, one spelling each, to suggest while typing. */
export function listBanks(investments = []) {
  const banks = new Map();
  for (const inv of investments || []) {
    const names = [inv.paid_from, paysSomeoneElse(inv) || isMarketInvestment(inv.type_code) ? null : inv.bank];
    for (const name of names) {
      const key = bankKey(name);
      if (key && !banks.has(key)) banks.set(key, name.trim());
    }
  }
  return [...banks.values()].sort((a, b) => a.localeCompare(b));
}

function openSlots(inv, today) {
  const tracked = Array.isArray(inv.payment_installments);
  const slots = tracked ? inv.payment_installments : buildRecurringPaymentSchedule(inv);
  return slots
    .filter((slot) => !slot.paid && Number(slot.amount) > 0)
    .map((slot) => ({ date: parseScheduleDate(slot.due_date), amount: Number(slot.amount) }))
    // Without payment records there is no telling whether a past instalment was paid.
    .filter((slot) => tracked || slot.date >= today);
}

const sumOf = (rows) => rows.reduce((sum, row) => sum + row.amount, 0);

/**
 * Money to keep ready in each bank: overdue instalments plus those due in the month from today.
 * The month stops a day short, so a monthly plan never counts twice. A plan with nothing due by then
 * still shows its next payment: it counts in its bank's total, but in `laterTotal` rather than the
 * overall `total`. A plan counts under the bank it is paid from, else its own bank. Chit and metal
 * plans without a paying bank go in a group of their own.
 */
export function summarizeBankDues(investments = [], now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const until = addMonths(today, 1);
  until.setDate(until.getDate() - 1);
  const groups = new Map();

  for (const inv of investments) {
    if (!isActiveInvestment(inv) || isMarketInvestment(inv.type_code) || isLiquiditySaving(inv)) continue;
    const slots = openSlots(inv, today);
    if (!slots.length) continue;

    const paidFrom = String(inv.paid_from || '').trim();
    const other = !paidFrom && paysSomeoneElse(inv);
    const bank = paidFrom || inv.bank.trim();
    const key = other ? 'other' : `bank:${bankKey(bank)}`;
    const payee = other || bankKey(bank) !== bankKey(inv.bank);
    if (!groups.has(key)) groups.set(key, { key, other, label: other ? 'Chit, gold and silver' : bank, rows: [] });
    const group = groups.get(key);
    const byDate = slots.sort((a, b) => a.date - b.date);
    const due = byDate.filter((slot) => slot.date <= until);
    (due.length ? due : byDate.slice(0, 1)).forEach((slot, index) => {
      group.rows.push({
        ...slot,
        key: `${inv.id}-${index}`,
        id: inv.id,
        name: payee ? `${inv.bank} · ${inv.plan_name}` : inv.plan_name,
        overdue: slot.date < today,
      });
    });
  }

  const banks = [...groups.values()].map((group) => {
    const rows = group.rows.sort((a, b) => a.date - b.date);
    const upcoming = rows.filter((row) => !row.overdue);
    const firstDate = upcoming[0]?.date || null;
    return {
      ...group,
      rows,
      total: sumOf(rows),
      later: sumOf(rows.filter((row) => row.date > until)),
      overdue: sumOf(rows.filter((row) => row.overdue)),
      firstDate,
      lastDate: upcoming[upcoming.length - 1]?.date || null,
      firstAmount: sumOf(upcoming.filter((row) => row.date.getTime() === firstDate?.getTime())),
      upcoming: sumOf(upcoming),
    };
  });

  banks.sort((a, b) => Number(a.other) - Number(b.other) || a.rows[0].date - b.rows[0].date);
  const laterTotal = banks.reduce((sum, bank) => sum + bank.later, 0);
  const total = banks.reduce((sum, bank) => sum + bank.total, 0) - laterTotal;
  return { banks, total, laterTotal, until };
}
