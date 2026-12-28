import {
  effectiveCurrentValue,
  effectiveInvestedSoFar,
  isChitInvestment,
  isLiquiditySaving,
  isMarketInvestment,
  isRecurringFrequency,
} from '@/lib/investments';
import { isActiveInvestment } from '@/lib/investment-lifecycle';

export const isGoldHolding = (inv) => inv.type_code === 'GOLD' || inv.type_code === 'GD';
export const isSilverHolding = (inv) => inv.type_code === 'SILV';

/** What a plan holds today: equity at its current value, everything else at what was paid in. */
export function heldAmount(inv) {
  return isMarketInvestment(inv.type_code) ? effectiveCurrentValue(inv) : effectiveInvestedSoFar(inv);
}

const sumOf = (list, amountOf) => list.reduce((sum, inv) => sum + amountOf(inv), 0);

function metalSummary(investments, active, isHolding, typeCode) {
  const plans = active.filter(isHolding);
  // Grams include matured plans still holding weight, the same as the gold and silver goals.
  const gramsOf = (list) => sumOf(list.filter((inv) => inv.type_code === typeCode), (inv) => Math.max(0, Number(inv.total_units || 0)));
  const grams = gramsOf(investments);
  return {
    held: sumOf(plans, heldAmount),
    projected: sumOf(plans, effectiveCurrentValue),
    planCount: plans.length,
    grams,
    // Weight in closed plans, whose cost is not part of `held`.
    closedGrams: Math.max(0, grams - gramsOf(active)),
  };
}

/** Splits the portfolio into cash (everything that is not metal), gold, silver and the overall total. */
export function summarizePortfolio(investments = []) {
  const active = investments.filter(isActiveInvestment);
  const cashPlans = active.filter((inv) => !isGoldHolding(inv) && !isSilverHolding(inv));
  const available = cashPlans.filter(isLiquiditySaving);
  const equity = cashPlans.filter((inv) => !isLiquiditySaving(inv) && isMarketInvestment(inv.type_code));
  const deposits = cashPlans.filter((inv) => !isLiquiditySaving(inv) && !isMarketInvestment(inv.type_code));

  const cash = {
    plans: cashPlans,
    held: sumOf(cashPlans, heldAmount),
    invested: sumOf(cashPlans, effectiveInvestedSoFar),
    projected: sumOf(cashPlans, effectiveCurrentValue),
    deposits: sumOf(deposits, heldAmount),
    equity: sumOf(equity, heldAmount),
    available: sumOf(available, heldAmount),
    // The maturity value of a recurring deposit assumes its remaining instalments get paid.
    // Chits are left out: they are projected at what has been paid so far.
    projectionNeedsInstalments: deposits.some((inv) => (
      isRecurringFrequency(inv.payment_frequency) && !isChitInvestment(inv.type_code)
    )),
  };
  const gold = metalSummary(investments, active, isGoldHolding, 'GOLD');
  const silver = metalSummary(investments, active, isSilverHolding, 'SILV');

  return {
    cash,
    gold,
    silver,
    overall: {
      held: cash.held + gold.held + silver.held,
      projected: cash.projected + gold.projected + silver.projected,
    },
  };
}
