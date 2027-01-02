'use client';

import { useEffect, useRef, useState } from 'react';
import { CoinGlyph } from '@/components/GrowthVisual';
import { MAX_PERSON_LENGTH, METALS, PERSON_SUGGESTIONS, formatGrams, metalGrams, personKey, personLabel, uniquePeople } from '@/lib/metal-goals';

const OVERALL = 'overall';
const rowKey = (person) => (person == null ? OVERALL : `person:${personKey(person)}`);

/** Sets the overall goal and a separate goal for each chosen person, all for one metal. */
export default function MetalGoalForm({ metal, goals, investments, onSaved, onCancel }) {
  const meta = METALS[metal];
  const saved = goals.filter((goal) => goal.metal === metal);
  const [rows, setRows] = useState(() => (saved.length
    ? saved.map((goal) => ({ person: goal.person, target: String(goal.target_g), shown: goal.show_on_share }))
    : [{ person: null, target: '', shown: false }]));
  const [added, setAdded] = useState([]);
  const [newName, setNewName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // The form can be opened from a person's tile further down the page.
  const formRef = useRef(null);
  useEffect(() => { formRef.current?.scrollIntoView({ block: 'nearest' }); }, []);

  const people = uniquePeople([
    ...saved.filter((goal) => goal.person != null).map((goal) => goal.person),
    ...PERSON_SUGGESTIONS,
    ...investments.filter((inv) => inv.type_code === metal).map((inv) => inv.account_holder),
    ...added,
  ]);
  const chosen = (person) => rows.some((row) => rowKey(row.person) === rowKey(person));
  const toggle = (person) => setRows((prev) => (chosen(person)
    ? prev.filter((row) => rowKey(row.person) !== rowKey(person))
    : [...prev, { person, target: '', shown: false }]));
  const update = (person, patch) => setRows((prev) => prev.map((row) => (rowKey(row.person) === rowKey(person) ? { ...row, ...patch } : row)));

  const addPerson = () => {
    if (!newName.trim()) return;
    const name = personLabel(newName);
    setAdded((prev) => [...prev, name]);
    if (!chosen(name)) toggle(name);
    setNewName('');
  };

  const save = async () => {
    setError('');
    const bad = rows.find((row) => !(Number(row.target) > 0));
    if (bad) { setError(`Enter a target weight for ${bad.person || 'Overall'}.`); return; }
    setSaving(true);
    try {
      const res = await fetch('/api/metal-goals', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          metal,
          goals: rows.map((row) => ({ person: row.person, target_g: Number(row.target), show_on_share: row.shown })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save.');
      onSaved(data.goals);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  const chip = (person) => (
    <button key={rowKey(person)} type="button" aria-pressed={chosen(person)} disabled={saving} onClick={() => toggle(person)} className={`chip text-xs py-1 ${chosen(person) ? 'on' : ''}`}>
      {person ?? 'Overall'}
    </button>
  );
  const removed = saved.filter((goal) => !chosen(goal.person));

  return (
    <div ref={formRef} className={`scroll-mt-20 bg-paper-card border ${metal === 'GOLD' ? 'border-honey-600' : 'border-sky-500'} rounded-2xl p-4 col-span-full`}>
      <p className="text-xs font-medium text-ink-soft uppercase tracking-wider mb-3 flex items-center gap-1.5">
        <span className="inline-flex h-5 w-5"><CoinGlyph metal={meta.thumb} /></span>{meta.label} goals
      </p>
      <p id="metal-goal-who" className="text-xs text-ink-soft mb-2">Who is this goal for? Pick as many as you like. Each gets its own target and tile.</p>
      <div role="group" aria-labelledby="metal-goal-who" className="flex flex-wrap items-center gap-2">
        {chip(null)}
        {people.map(chip)}
        <span className="flex items-center gap-1.5">
          <input
            type="text"
            value={newName}
            maxLength={MAX_PERSON_LENGTH}
            aria-label="Someone else"
            placeholder="Someone else"
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addPerson(); } }}
            className="field-input text-xs !w-32 !py-1"
          />
          <button type="button" onClick={addPerson} disabled={!newName.trim()} className="link-more text-xs disabled:opacity-50">Add</button>
        </span>
      </div>

      <div className="mt-4 space-y-2">
        {rows.map((row) => {
          const id = `metal-goal-${rowKey(row.person)}`;
          return (
            <div key={id} className="rounded-xl bg-paper-tint p-3 flex flex-wrap gap-x-4 gap-y-2 items-center">
              <div className="grow basis-48 min-w-0">
                <p className="text-sm font-medium truncate">{row.person ?? 'Overall'}</p>
                <p className="text-xs text-ink-mute">
                  {formatGrams(metalGrams(investments, metal, row.person))} held now · {row.person == null
                    ? `all your ${meta.label.toLowerCase()} plans`
                    : `plans with account holder ${personKey(row.person) === 'self' ? 'Self' : row.person}`}
                </p>
              </div>
              <div className="grow basis-32 sm:max-w-[12rem]">
                <label htmlFor={id} className="block text-2xs text-ink-mute mb-1">Target (grams)</label>
                <input id={id} type="number" min="0" step="0.001" inputMode="decimal" value={row.target} onChange={(e) => update(row.person, { target: e.target.value })} className="field-input text-sm" />
              </div>
              <label className="flex items-center gap-2 text-xs cursor-pointer whitespace-nowrap">
                <input type="checkbox" checked={row.shown} onChange={(e) => update(row.person, { shown: e.target.checked })} />
                Show on share link and exports
              </label>
            </div>
          );
        })}
        {rows.length === 0 && <p className="text-xs text-ink-mute">No one is selected.</p>}
      </div>

      {removed.length > 0 && (
        <p className="text-xs text-danger mt-3">Saving removes the goal for {removed.map((goal) => goal.person ?? 'Overall').join(', ')}. Your plans are not affected.</p>
      )}
      {error && <p role="alert" className="text-xs text-danger mt-3">{error}</p>}
      <div className="flex gap-2 mt-4">
        <button type="button" onClick={onCancel} disabled={saving} className="btn-ghost py-1.5 px-3 rounded-lg text-xs">Cancel</button>
        <button type="button" onClick={save} disabled={saving || (!rows.length && !saved.length)} className="btn-primary flex-1 sm:flex-none sm:px-6 py-1.5 rounded-lg text-xs font-medium">
          {saving ? 'Saving…' : rows.length ? 'Save goals' : 'Remove goals'}
        </button>
      </div>
    </div>
  );
}
