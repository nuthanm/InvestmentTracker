import { effectiveInvestedSoFar, isMetalInvestment } from '@/lib/investments';
import { isActiveInvestment } from '@/lib/investment-lifecycle';
import { personKey } from '@/lib/metal-goals';
import { isGoldHolding, isSilverHolding } from '@/lib/portfolio-summary';

/** Hidden from the private view link, the PDF and the CSV. The signed-in owner still sees it everywhere. */
export function isHiddenFromShare(item) {
  const value = item?.hide_from_share;
  return value === true || value === 't' || value === 'true';
}

/** Undefined when the request does not mention the setting, so older callers keep what is stored. */
export function readHideFromShare(body) {
  if (!body || body.hide_from_share === undefined) return undefined;
  return isHiddenFromShare(body);
}

/** A goal also drops off the link when every plan in it is hidden, because its name would give them away. */
export function goalHiddenByPlans(goal, investments = []) {
  const plans = investments.filter((investment) => investment.goal_id === goal.id);
  return plans.length > 0 && plans.every(isHiddenFromShare);
}

const allHidden = (plans) => plans.length > 0 && plans.every(isHiddenFromShare);

/** Left out when all of its plans are hidden too: its name and a false zero would give them away. */
export function metalGoalIsShared(goal, investments = []) {
  return goal.show_on_share === true && !allHidden(investments.filter((plan) => plan.type_code === goal.metal
    && (goal.person == null || personKey(plan.account_holder) === personKey(goal.person))));
}

/** The wealth goal counts active plans other than gold and silver. */
export function wealthGoalIsShared(goal, investments = []) {
  return goal?.show_on_share === true && !allHidden(investments.filter((plan) => (
    isActiveInvestment(plan) && !isGoldHolding(plan) && !isSilverHolding(plan))));
}

/**
 * Drops everything the owner hid, for the PDF report. Goal progress is worked out again from the plans
 * left, and a visible plan in a hidden goal no longer points to it.
 */
export function onlyShared({ investments = [], goals = [], metalGoals = [], wealthGoal = null }) {
  const sharedGoals = goals.filter((goal) => !isHiddenFromShare(goal) && !goalHiddenByPlans(goal, investments));
  const goalIds = new Set(sharedGoals.map((goal) => goal.id));
  const plans = investments.filter((plan) => !isHiddenFromShare(plan))
    .map((plan) => (goalIds.has(plan.goal_id) ? plan : { ...plan, goal_id: null, goal_name: null }));
  const savedFor = (goal) => plans
    .filter((plan) => plan.goal_id === goal.id && (isActiveInvestment(plan) || isMetalInvestment(plan.type_code)))
    .reduce((sum, plan) => sum + effectiveInvestedSoFar(plan), 0);
  const sharedMetals = metalGoals.filter((goal) => metalGoalIsShared(goal, investments));
  const sharedWealth = wealthGoalIsShared(wealthGoal, investments) ? wealthGoal : null;
  return {
    investments: plans,
    goals: sharedGoals.map((goal) => ({ ...goal, current_amount: savedFor(goal) })),
    metalGoals: sharedMetals,
    wealthGoal: sharedWealth,
    hiddenCount: {
      plans: investments.length - plans.length,
      goals: goals.length - sharedGoals.length + metalGoals.length - sharedMetals.length + (wealthGoal && !sharedWealth ? 1 : 0),
    },
  };
}

export async function saveShareVisibility({ kind, ids, hidden }) {
  const res = await fetch('/api/share-visibility', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, ids, hidden }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Could not change what the link shows.');
  return data;
}
