import { bankKey } from './bank-dues';
import { isLiquiditySaving, isMarketInvestment, isMetalInvestment } from './investments';

/** A bank balance that can pay for a purchase. Liquid funds and metal are sold instead. */
export function isCashAccount(investment) {
  return isLiquiditySaving(investment)
    && !isMarketInvestment(investment.type_code)
    && !isMetalInvestment(investment.type_code);
}

/** Choice that pools every savings balance, whatever the account. */
export const ALL_SAVINGS = 'all';

const paise = (value) => Math.round((Number(value) || 0) * 100);
const sumPaise = (rows, field) => rows.reduce((sum, row) => sum + paise(row[field]), 0);

/** One bank account is often saved as several entries, so they match on name, bank and holder. */
function accountKey(account) {
  const name = String(account.name || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const holder = String(account.holder || 'Self').trim().toLowerCase();
  return `${name}|${bankKey(account.bank)}|${holder}`;
}

/** Adds what each entry can pay. Money it already gave to the same purchase counts as available. */
function withAvailable(accounts, uses) {
  return accounts.map((account) => ({
    ...account,
    available: (paise(account.balance) + sumPaise(uses.filter((use) => use.savings_id === account.id), 'amount')) / 100,
  }));
}

/** Entries of the same account shown as one balance. */
export function groupCashAccounts(accounts, uses = []) {
  const groups = new Map();
  for (const account of withAvailable(accounts, uses)) {
    const key = accountKey(account);
    if (!groups.has(key)) groups.set(key, { key, label: `${account.name} · ${account.bank}`, entries: [] });
    groups.get(key).entries.push(account);
  }
  return [...groups.values()]
    .map((group) => ({ ...group, available: sumPaise(group.entries, 'available') / 100 }))
    .filter((group) => group.available > 0 || group.entries.some((entry) => uses.some((use) => use.savings_id === entry.id)));
}

/** The choice that matches what a purchase already uses. Empty when it uses no saved money. */
export function cashChoiceFor(accounts, uses = []) {
  if (uses.length === 0) return '';
  const group = groupCashAccounts(accounts, uses)
    .find(({ entries }) => uses.every((use) => entries.some((entry) => entry.id === use.savings_id)));
  return group ? group.key : ALL_SAVINGS;
}

/** First choice offered: the account opened from, else one that covers the amount, else everything together. */
export function defaultCashChoice(accounts, { amount = 0, uses = [], firstId = null } = {}) {
  const groups = groupCashAccounts(accounts, uses);
  const opened = groups.find((group) => group.entries.some((entry) => entry.id === firstId));
  const covers = groups.find((group) => paise(group.available) >= paise(amount));
  return (opened || covers)?.key || (groups.length === 1 ? groups[0].key : ALL_SAVINGS);
}

/** Entries behind a choice, in the order they pay: those already used, the one opened from, then the oldest. */
export function cashEntriesFor(accounts, choice, { uses = [], firstId = null } = {}) {
  if (!choice) return [];
  const rank = (entry) => (uses.some((use) => use.savings_id === entry.id) ? 0 : entry.id === firstId ? 1 : 2);
  return groupCashAccounts(accounts, uses)
    .filter((group) => choice === ALL_SAVINGS || group.key === choice)
    .flatMap((group) => group.entries)
    .sort((a, b) => rank(a) - rank(b) || String(a.as_of || '').localeCompare(String(b.as_of || '')));
}

/** What to send as `cash_from`: the entries in paying order, or null when saved money is not used. */
export function cashFromFor(accounts, choice, { uses = [], firstId = null } = {}) {
  if (!choice) return null;
  // An entry that stopped being a savings balance still paid for this purchase, so it is kept.
  const gone = uses.map((use) => use.savings_id).filter((id) => !accounts.some((account) => account.id === id));
  return [...gone, ...cashEntriesFor(accounts, choice, { uses, firstId }).map((entry) => entry.id)];
}

/** Takes an amount from entries in order. `short` is what they could not cover. */
export function splitCash(entries, amount) {
  let left = paise(amount);
  const parts = [];
  for (const entry of entries) {
    const take = Math.min(left, paise(entry.available));
    if (take <= 0) continue;
    parts.push({ id: entry.id, amount: take / 100 });
    left -= take;
  }
  return { parts, short: Math.max(0, left) / 100 };
}
