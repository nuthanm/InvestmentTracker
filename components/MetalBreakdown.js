import { inr } from '@/lib/format';
import { formatGrams, personKey, personLabel, totalGrams } from '@/lib/metal-goals';
import { effectiveInvestedSoFar } from '@/lib/investments';
import { groupInvestmentsByTag, investmentTags } from '@/lib/tags';

function groupByPerson(plans) {
  const groups = new Map();
  for (const plan of plans) {
    const key = personKey(plan.account_holder);
    if (!groups.has(key)) groups.set(key, { key, name: personLabel(plan.account_holder), items: [] });
    groups.get(key).items.push(plan);
  }
  return [...groups.values()];
}

function withTotals(groups) {
  return groups
    .map((group) => ({
      ...group,
      saved: group.items.reduce((sum, plan) => sum + effectiveInvestedSoFar(plan), 0),
      grams: totalGrams(group.items),
    }))
    .sort((a, b) => b.saved - a.saved);
}

function Split({ title, groups, note = null }) {
  return (
    <div>
      <table className="w-full text-sm">
        <caption className="text-left text-xs uppercase tracking-wider text-ink-mute mb-1">{title}</caption>
        <thead className="sr-only"><tr><th>Name</th><th>Weight</th><th>Saved so far</th></tr></thead>
        <tbody>
          {withTotals(groups).map((group) => (
            <tr key={group.key} className="border-t border-edge">
              <th scope="row" className="py-2 pr-2 text-left font-medium">
                {group.name}
                <span className="block text-xs font-normal text-ink-mute">{group.items.length} {group.items.length === 1 ? 'plan' : 'plans'}</span>
              </th>
              <td className="py-2 px-2 text-right text-honey-600 tabular-nums whitespace-nowrap">{group.grams > 0 ? formatGrams(group.grams) : '—'}</td>
              <td className="py-2 pl-2 text-right font-medium tabular-nums whitespace-nowrap">{inr(group.saved)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {note && <p className="text-xs text-ink-mute mt-1">{note}</p>}
    </div>
  );
}

/** Gold or silver split by who it is for and by tag. A split with a single group says nothing new, so it is left out. */
export default function MetalBreakdown({ plans, showTags }) {
  const people = groupByPerson(plans);
  const tags = showTags ? groupInvestmentsByTag(plans) : [];
  const overlaps = plans.some((plan) => investmentTags(plan).length > 1);
  if (people.length < 2 && tags.length < 2) return null;
  return (
    <div className="mt-3 pt-3 border-t border-edge grid md:grid-cols-2 gap-x-8 gap-y-5">
      {people.length > 1 && <Split title="By person" groups={people} />}
      {tags.length > 1 && <Split title="By tag" groups={tags} note={overlaps ? 'A plan with more than one tag counts under each, so these can add up to more than the total.' : null} />}
    </div>
  );
}
