import { ALL_SAVINGS, cashEntriesFor, defaultCashChoice, groupCashAccounts, splitCash } from '@/lib/cash-accounts';
import { fmtDate, inrPaise, toDateInput } from '@/lib/format';

/**
 * Asks whether saved money pays for a purchase, and shows what that leaves. `value` is a choice from
 * lib/cash-accounts, empty for no. `uses` is what this purchase already takes, when editing. `firstId` is
 * the entry to empty first, when the form was opened from one.
 */
export default function CashSourceField({ accounts, value, onChange, amount, date, uses = [], firstId = null, amountLabel = 'Amount to pay' }) {
  const groups = groupCashAccounts(accounts, uses);
  if (groups.length === 0 && !value) return null;

  const entries = cashEntriesFor(accounts, value, { uses, firstId });
  const available = splitCash(entries, Infinity).parts.reduce((sum, part) => sum + Math.round(part.amount * 100), 0) / 100;
  const everything = groups.reduce((sum, group) => sum + Math.round(group.available * 100), 0) / 100;
  const { parts, short } = splitCash(entries, amount);
  const paying = parts.map((part) => ({ ...part, ...entries.find((entry) => entry.id === part.id), amount: part.amount }));
  const enteredLater = uses.length === 0 && date ? paying.filter((entry) => toDateInput(entry.as_of) > date) : [];
  const option = (on) => `text-left rounded-xl border px-3 py-2.5 transition ${on ? 'border-mint-600 bg-mint-50' : 'border-edge bg-paper-card hover:border-mint-600'}`;

  return (
    <fieldset>
      <legend className="block text-xs text-ink-soft mb-1.5">Where is the money coming from?</legend>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <button type="button" aria-pressed={!value} onClick={() => onChange('')} className={option(!value)}>
          <span className="block text-sm font-medium">Not from saved money</span>
          <span className="block text-xs text-ink-soft mt-0.5">Savings balances stay the same.</span>
        </button>
        <button type="button" aria-pressed={!!value} onClick={() => { if (!value) onChange(defaultCashChoice(accounts, { amount, uses, firstId })); }} className={option(!!value)}>
          <span className="block text-sm font-medium">From saved money</span>
          <span className="block text-xs text-ink-soft mt-0.5">{inrPaise(everything)} available</span>
        </button>
      </div>

      {value && (
        <div className="mt-2 rounded-xl bg-paper-tint px-3.5 py-3 text-sm">
          {groups.length > 1 && (
            <select aria-label="Savings account" value={value} onChange={(e) => onChange(e.target.value)} className="field-input mb-3">
              {groups.map((group) => <option key={group.key} value={group.key}>{group.label} · {inrPaise(group.available)}</option>)}
              <option value={ALL_SAVINGS}>All savings together · {inrPaise(everything)}</option>
            </select>
          )}
          <div aria-live="polite" className="space-y-1.5">
            <div className="flex justify-between gap-3">
              <span className="text-ink-soft">{groups.length === 1 ? groups[0].label : 'Savings balance'} now</span>
              <span className="font-medium">{inrPaise(available)}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-ink-soft">{amountLabel}</span>
              <span className="font-medium">− {inrPaise(amount)}</span>
            </div>
            <div className="flex justify-between gap-3 pt-1.5 border-t border-edge">
              <span className="text-ink-soft">{short > 0 ? 'Short by' : 'Balance after saving'}</span>
              <span className={`font-medium ${short > 0 ? 'text-danger' : 'text-mint-600'}`}>
                {inrPaise(short > 0 ? short : available - (Number(amount) || 0))}
              </span>
            </div>
          </div>
          {short > 0 && (
            <p className="text-xs text-danger mt-2">
              {everything >= Number(amount) ? 'Pick “All savings together” to cover this.' : 'There is not enough saved money to cover this.'}
            </p>
          )}
          {short === 0 && paying.length > 1 && (
            <details className="mt-2 text-xs text-ink-soft">
              <summary className="cursor-pointer">Taken from {paying.length} saved entries</summary>
              <ul className="mt-1.5 space-y-1">
                {paying.map((entry) => (
                  <li key={entry.id} className="flex justify-between gap-3"><span>{entry.name} · {fmtDate(entry.as_of)}</span><span>{inrPaise(entry.amount)}</span></li>
                ))}
              </ul>
            </details>
          )}
          {enteredLater.length > 0 && (
            <p className="text-xs text-honey-600 mt-2">
              {enteredLater.length === 1 ? `A balance used here was entered as of ${fmtDate(enteredLater[0].as_of)}` : `${enteredLater.length} balances used here were entered`}, after this date. If they already leave out this money, choose “Not from saved money”.
            </p>
          )}
        </div>
      )}
    </fieldset>
  );
}
