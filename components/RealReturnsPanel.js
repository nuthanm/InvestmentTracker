'use client';

import { inr } from '@/lib/format';
import { CESS_PCT } from '@/lib/real-returns';

const pct = (n) => `${n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)}%`;

function Row({ label, hint, value, tone, strong = false, divider = false }) {
  return (
    <div className={`flex items-start justify-between gap-3 ${divider ? 'pt-2 mt-1 border-t border-edge' : ''}`}>
      <div className="min-w-0">
        <div className={strong ? 'text-sm font-medium' : 'text-sm text-ink-soft'}>{label}</div>
        {hint && <div className="text-2xs text-ink-mute mt-0.5">{hint}</div>}
      </div>
      <div className={`whitespace-nowrap ${strong ? 'text-base font-semibold' : 'text-sm font-medium'} ${tone || ''}`}>{value}</div>
    </div>
  );
}

function RateStep({ label, value, tone, last = false }) {
  return (
    <>
      <div className="flex-1 min-w-0 rounded-lg bg-paper-card border border-edge px-2.5 py-2 text-center">
        <div className="text-2xs text-ink-mute uppercase tracking-wider">{label}</div>
        <div className={`text-base font-semibold mt-0.5 ${tone}`}>{value}</div>
      </div>
      {!last && <span aria-hidden className="text-ink-mute self-center">→</span>}
    </>
  );
}

/**
 * Pre-tax → post-tax → after-inflation view of a deposit's returns.
 * `result` comes from computeRealReturns().
 */
export default function RealReturnsPanel({ result, holder, title = 'What you really earn' }) {
  if (!result) return null;
  const r = result;
  const realTone = r.beatsInflation ? 'text-mint-600' : 'text-danger';
  const taxLabel = r.taxFree
    ? 'Income tax on interest'
    : `Income tax on interest (${r.taxSlabPct}% slab + ${CESS_PCT}% cess)`;
  const who = holder && holder.toLowerCase() !== 'self' ? `${holder}'s` : 'your';

  return (
    <div className="rounded-xl border border-edge bg-paper-tint p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs tracking-wider text-ink-mute uppercase">{title}</p>
        <span className={`text-2xs font-medium px-2 py-1 rounded-full ${r.beatsInflation ? 'bg-mint-50 text-mint-700' : 'bg-danger-soft text-danger'}`}>
          {r.beatsInflation ? 'Beats inflation' : 'Loses to inflation'}
        </span>
      </div>

      <div className="flex items-stretch gap-1.5">
        <RateStep label="Bank rate" value={pct(r.nominalRatePct)} tone="text-ink" />
        <RateStep label="After tax" value={pct(r.postTaxRatePct)} tone="text-ink" />
        <RateStep label="Real return" value={pct(r.realRatePct)} tone={realTone} last />
      </div>

      <div className="space-y-1.5">
        <Row label="Maturity value" hint={`${inr(r.invested)} paid in + ${inr(r.grossInterest)} interest`} value={inr(r.maturity)} />
        <Row
          label={taxLabel}
          hint={r.taxFree ? 'Interest is tax-free' : `Interest is added to ${who} income. TDS the bank deducts counts towards this.`}
          value={r.taxFree ? inr(0) : `− ${inr(r.tax)}`}
          tone={r.taxFree ? 'text-ink-soft' : 'text-danger'}
        />
        <Row label="In hand at maturity" value={inr(r.netMaturity)} strong divider />
        <Row
          label={`Lost to inflation (${r.inflationPct.toFixed(1)}% a year)`}
          hint={`Prices rise over ${r.years % 1 === 0 ? r.years : r.years.toFixed(1)} ${r.years === 1 ? 'year' : 'years'}, so the same rupees buy less`}
          value={`− ${inr(r.inflationLoss)}`}
          tone="text-danger"
        />
        <Row label="Worth in today's money" value={inr(r.maturityToday)} strong divider />
        <Row
          label="Real gain"
          hint={`What you paid in is worth ${inr(r.investedToday)} in today's money`}
          value={`${r.realGain < 0 ? '− ' : '+ '}${inr(Math.abs(r.realGain))}`}
          tone={realTone}
          strong
        />
      </div>

      <p className={`text-xs rounded-lg px-2.5 py-2 ${r.beatsInflation ? 'bg-mint-50 text-mint-700' : 'bg-danger-soft text-danger'}`}>
        {r.beatsInflation
          ? `Your money grows ${pct(r.realRatePct)} a year faster than prices.`
          : `After tax this earns ${pct(r.postTaxRatePct)} a year, below ${r.inflationPct.toFixed(1)}% inflation, so your buying power shrinks.`}
        {r.breakEvenRatePct != null && ` To beat inflation you need a bank rate above ${pct(r.breakEvenRatePct)}.`}
      </p>
    </div>
  );
}
