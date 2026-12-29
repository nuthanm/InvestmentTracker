import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { MAX_PERSON_LENGTH, MAX_TARGET_G, METALS, personKey, personLabel } from '@/lib/metal-goals';
import { loadMetalGoals, saveMetalGoals, setMetalGoalShare } from '@/lib/metal-goal-store';

const isMetal = (value) => typeof value === 'string' && Object.prototype.hasOwnProperty.call(METALS, value);
const fail = (error, status = 400) => NextResponse.json({ error }, { status });

/** Gold and silver goals. `person` is null for the overall goal. */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) return fail('Not signed in.', 401);
  try {
    return NextResponse.json({ goals: await loadMetalGoals(me.id) });
  } catch (err) {
    console.error('metal-goals GET error', err);
    return fail('Could not load gold and silver goals.', 500);
  }
}

/** Replaces every goal of one metal. Body: { metal, goals: [{ person, target_g, show_on_share }] } */
export async function PUT(req) {
  const me = await getCurrentUser();
  if (!me) return fail('Not signed in.', 401);
  try {
    const { metal, goals } = await req.json();
    if (!isMetal(metal)) return fail('Choose gold or silver.');
    if (!Array.isArray(goals) || goals.length > 20) return fail('Send up to 20 goals.');

    const seen = new Set();
    const clean = [];
    for (const goal of goals) {
      const overall = goal?.person == null;
      if (!overall && (typeof goal.person !== 'string' || !goal.person.trim())) return fail('Enter who the goal is for.');
      const person = overall ? null : personLabel(goal.person);
      const name = person || 'Overall';
      if (name.length > MAX_PERSON_LENGTH) return fail(`Names can be at most ${MAX_PERSON_LENGTH} characters.`);
      const key = overall ? null : personKey(person);
      if (seen.has(key)) return fail(`${name} is listed twice.`);
      seen.add(key);
      const target = Math.round(Number(goal.target_g) * 1000) / 1000;
      if (!(target > 0) || target > MAX_TARGET_G) return fail(`Enter a valid target weight for ${name}.`);
      clean.push({ person, person_key: key, target_g: target, show_on_share: goal.show_on_share === true });
    }

    await saveMetalGoals(me.id, metal, clean);
    return NextResponse.json({ goals: await loadMetalGoals(me.id) });
  } catch (err) {
    console.error('metal-goals PUT error', err);
    return fail('Could not save gold and silver goals.', 500);
  }
}

/** Shows or hides one goal on the private view link. Body: { metal, person, show_on_share } */
export async function PATCH(req) {
  const me = await getCurrentUser();
  if (!me) return fail('Not signed in.', 401);
  try {
    const { metal, person, show_on_share: shown } = await req.json();
    if (!isMetal(metal)) return fail('Choose gold or silver.');
    if (typeof shown !== 'boolean') return fail('Choose show or hide.');
    const saved = await setMetalGoalShare(me.id, metal, person == null ? null : personKey(person), shown);
    if (!saved) return fail('Goal not found.', 404);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('metal-goals PATCH error', err);
    return fail('Could not change what the link shows.', 500);
  }
}
