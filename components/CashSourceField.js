import { cashAfterPurchase, cashAvailable } from '@/lib/cash-accounts';
import { fmtDate, inrPaise, toDateInput } from '@/lib/format';

/** Picks the savings balance that pays for a purchase. `current` is what this purchase already uses, when editing. */
export default function CashSourceField({ accounts, value, onChange, amount, date, current = null }) {
  if (accounts.length === 0 && !value) return null;
  const account = accounts.find((item) => item.id === value);
  const left = account ? cashAfterPurchase(account, amount, current) : 0;
  const alreadyCounted = account && !current && date && toDateInput(account.as_of) > date;

  return (
    <div>
      <label htmlFor="cash-from" className="block text-xs text-ink-soft mb-1.5">Use money from <span className="text-2xs text-ink-mute">optional</span></label>
      <select id="cash-from" value={value} onChange={(e) => onChange(e.target.value)} className="field-input" aria-describedby="cash-from-note">
        <option value="">Not from my saved balances</option>
        {value && !account && <option value={value}>{current?.savings_name || 'Previous account'} (no longer a savings balance)</option>}
        {accounts.map((item) => (
          <option key={item.id} value={item.id}>{item.name} · {item.bank} · {inrPaise(cashAvailable(item, current))}</option>
        ))}
      </select>
      <p id="cash-from-note" aria-live="polite" className={`text-xs mt-1 ${account && left < 0 ? 'text-danger' : 'text-ink-mute'}`}>
        {!account && 'Pick a savings account to lower its balance by the full amount paid.'}
        {account && left < 0 && `Not enough money. This account has ${inrPaise(cashAvailable(account, current))}.`}
        {account && left >= 0 && (Number(amount) > 0
          ? `Balance goes from ${inrPaise(cashAvailable(account, current))} to ${inrPaise(left)}.`
          : 'The balance goes down by the full amount paid.')}
      </p>
      {alreadyCounted && (
        <p className="text-xs text-honey-600 mt-1">This balance was entered as of {fmtDate(account.as_of)}, after this purchase. If it already leaves out this money, don’t pick it here.</p>
      )}
    </div>
  );
}
