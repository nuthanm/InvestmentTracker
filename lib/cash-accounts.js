import { isLiquiditySaving, isMarketInvestment, isMetalInvestment } from './investments';

/** A bank balance that can pay for a purchase. Liquid funds and metal are sold instead. */
export function isCashAccount(investment) {
  return isLiquiditySaving(investment)
    && !isMarketInvestment(investment.type_code)
    && !isMetalInvestment(investment.type_code);
}

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

/** What an account can pay for this purchase. Money it already gave to the same purchase counts as available. */
export function cashAvailable(account, current) {
  const alreadyUsed = current?.savings_id === account.id ? Number(current.amount) : 0;
  return round2(Number(account.balance) + alreadyUsed);
}

export function cashAfterPurchase(account, amount, current) {
  return round2(cashAvailable(account, current) - round2(amount));
}
