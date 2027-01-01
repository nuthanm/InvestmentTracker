'use client';

import { useState } from 'react';
import { MAX_MISSED_REASON_LENGTH } from '@/lib/goals';

/** Why a past goal was not reached. A saved reason is always visible; it can be added, changed or removed. */
export default function GoalReason({ goal, completed, onSaved }) {
  const saved = goal.missed_reason || '';
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const fieldId = `goal-reason-${goal.id}`;

  // A reached goal needs no reason, but one written earlier is still shown.
  if (completed && !saved) return null;

  const open = () => {
    setText(saved);
    setError('');
    setEditing(true);
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`/api/goals/${goal.id}/reason`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: text }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save the reason.');
      onSaved(goal.id, data.goal.missed_reason);
      setEditing(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <form onSubmit={save} className="rounded-xl border border-edge bg-paper-card p-3">
        <label htmlFor={fieldId} className="block text-xs text-ink-soft mb-1">Why was “{goal.name}” not reached?</label>
        <textarea
          id={fieldId}
          rows={3}
          autoFocus
          value={text}
          maxLength={MAX_MISSED_REASON_LENGTH}
          onChange={(e) => setText(e.target.value)}
          placeholder="For example: a medical expense came up, so we paused saving from June."
          className="field-input resize-none"
        />
        {saved && <p className="text-xs text-ink-mute mt-1">Clear the text and save to remove the reason.</p>}
        {error && <p role="alert" className="text-xs text-danger mt-1">{error}</p>}
        <div className="flex gap-2 mt-2">
          <button type="button" onClick={() => setEditing(false)} disabled={saving} className="btn-ghost py-1.5 px-4 rounded-lg text-xs">Cancel</button>
          <button type="submit" disabled={saving || (!saved && !text.trim())} className="btn-primary py-1.5 px-4 rounded-lg text-xs font-medium">
            {saving ? 'Saving…' : 'Save reason'}
          </button>
        </div>
      </form>
    );
  }

  if (!saved) {
    return (
      <button type="button" onClick={open} className="link-more text-xs">+ Add why it was not reached</button>
    );
  }

  return (
    <div className="rounded-xl border border-edge bg-paper-tint px-3 py-2 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs text-ink-mute">Why it was not reached</p>
        <p className="text-sm text-ink mt-0.5 whitespace-pre-wrap break-words">{saved}</p>
      </div>
      <button type="button" onClick={open} aria-label={`Edit the reason for ${goal.name}`} className="link-more text-xs flex-shrink-0">Edit</button>
    </div>
  );
}
