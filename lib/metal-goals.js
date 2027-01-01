export const METALS = {
  GOLD: { label: 'Gold', thumb: 'gold', tone: 'honey' },
  SILV: { label: 'Silver', thumb: 'silver', tone: 'sky' },
};
export const PERSON_SUGGESTIONS = ['Myself', 'Wife', 'Amma', 'Baby'];
export const MAX_PERSON_LENGTH = 40;
export const MAX_TARGET_G = 9999999.999;

const SELF_NAMES = new Set(['', 'self', 'me', 'myself']);

/** "Self", "Myself" and a blank account holder are all the owner; other names ignore case and extra spaces. */
export function personKey(name) {
  const key = String(name || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('en-IN');
  return SELF_NAMES.has(key) ? 'self' : key;
}

export function personLabel(name) {
  return personKey(name) === 'self' ? 'Myself' : String(name).replace(/\s+/g, ' ').trim();
}

/** One entry per person, keeping the first spelling seen. */
export function uniquePeople(names) {
  const seen = new Map();
  names.forEach((name) => {
    const key = personKey(name);
    if (!seen.has(key)) seen.set(key, personLabel(name));
  });
  return [...seen.values()];
}

/**
 * Held grams of one metal, including matured schemes while the weight is still held.
 * With a person, only plans whose account holder is that person; without one, every plan.
 */
export function metalGrams(investments, metal, person = null) {
  return investments
    .filter((inv) => inv.type_code === metal && Number(inv.total_units || 0) > 0)
    .filter((inv) => person == null || personKey(inv.account_holder) === personKey(person))
    .reduce((sum, inv) => sum + Number(inv.total_units || 0), 0);
}

/** Held grams across gold and silver plans. Other plans weigh nothing. */
export function totalGrams(investments) {
  const grams = investments.reduce((sum, inv) => sum + (METALS[inv.type_code] ? Number(inv.total_units || 0) : 0), 0);
  return Math.round(grams * 1000) / 1000;
}

export function metalGoalPct(grams, targetG) {
  return targetG > 0 ? Math.min(100, Math.round((grams / targetG) * 100)) : 0;
}

export function formatGrams(value) {
  const n = Number(value || 0);
  return `${n.toFixed(n % 1 === 0 ? 0 : 3)} g`;
}
