/** Hidden from the private view link. The signed-in owner still sees it everywhere. */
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
