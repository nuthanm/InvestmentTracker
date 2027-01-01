import { personKey, personLabel } from './metal-goals';
import { groupInvestmentsByTag } from './tags';

export const GROUP_OPTIONS = [
  { value: 'holder', label: 'Account holder' },
  { value: 'nominee', label: 'Nominee' },
  { value: 'tag', label: 'Tag' },
  { value: 'goal', label: 'Goal' },
  { value: 'bank', label: 'Bank' },
  { value: 'type', label: 'Type' },
  { value: 'none', label: 'No grouping (my own order)' },
];
export const DEFAULT_GROUP = 'holder';

export function isGroupOption(value) {
  return GROUP_OPTIONS.some((option) => option.value === value);
}

/** Groups by a typed-in name, ignoring case and extra spaces; plans without one go last. */
function byName(value, emptyName) {
  const name = String(value || '').replace(/\s+/g, ' ').trim();
  return name ? { key: name.toLocaleLowerCase('en-IN'), name } : { key: '__none', name: emptyName, last: true };
}

const GROUP_OF = {
  holder: (plan) => {
    const key = personKey(plan.account_holder);
    return { key, name: personLabel(plan.account_holder), first: key === 'self' };
  },
  nominee: (plan) => byName(plan.nominee, 'No nominee'),
  bank: (plan) => byName(plan.bank, 'No bank'),
  goal: (plan) => (plan.goal_id && plan.goal_name
    ? { key: plan.goal_id, name: plan.goal_name }
    : { key: '__none', name: 'No goal', last: true }),
};

/** Sections for the plan list. `typeOf` gives a plan's type as { key, name }. Plans keep their order inside each one. */
export function groupPlans(plans, groupBy, typeOf) {
  if (groupBy === 'tag') return groupInvestmentsByTag(plans);
  const groupOf = groupBy === 'type' ? typeOf : GROUP_OF[groupBy];
  if (!groupOf) return [];
  const groups = new Map();
  for (const plan of plans) {
    const group = groupOf(plan);
    if (!groups.has(group.key)) groups.set(group.key, { ...group, items: [] });
    groups.get(group.key).items.push(plan);
  }
  const rank = (group) => (group.first ? 0 : group.last ? 2 : 1);
  return [...groups.values()].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'en'));
}
