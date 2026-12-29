import { CoinGlyph, WaterTank } from '@/components/GrowthVisual';
import Icon from '@/components/Icon';
import { inr, inrShort } from '@/lib/format';

const fmtGrams = (value) => {
  const n = Number(value || 0);
  return `${n.toFixed(n % 1 === 0 ? 0 : 3)} g`;
};

function CashSection({ cash, avgRate, title, note }) {
  const pct = (amount) => (cash.held > 0 ? (Math.max(0, amount) / cash.held) * 100 : 0);
  const parts = [
    { key: 'available', label: 'Available', tone: 'plum', amount: cash.available, hint: 'Savings kept aside, ready to use' },
    { key: 'deposits', label: 'Deposits', tone: 'mint', amount: cash.deposits, hint: 'Fixed and recurring deposits, PPF, chit funds and other fixed-return plans' },
    { key: 'equity', label: 'Equity', tone: 'sky', amount: cash.equity, hint: 'Mutual funds, ETFs and shares' },
  ];

  return (
    <section className="home-hero" aria-labelledby="home-cash-title">
      <div className="min-w-0">
        <h2 id="home-cash-title" className="home-hero-label flex items-center gap-1.5"><Icon name="wallet" size={15} />{title}</h2>
        <p className="text-3xl md:text-[2.6rem] font-bold leading-tight tracking-tight mt-1 tabular-nums">{inr(cash.held)}</p>
        <p className="text-xs text-ink-mute mt-0.5">{note}</p>
        <div className="mt-3 pt-3 border-t border-edge">
          <p className="text-xs text-ink-soft">Projected at maturity</p>
          <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-0.5">
            <span className="text-xl font-semibold tabular-nums text-mint-600">{inr(cash.projected)}</span>
            {avgRate != null && <span className="home-chip">Avg rate <b>{avgRate.toFixed(2)}% p.a.</b></span>}
          </p>
          {cash.projectionNeedsInstalments && <p className="text-xs text-ink-mute mt-1">Counts instalments you have yet to pay</p>}
        </div>
      </div>
      {cash.held > 0 && (
        <div className="water-tanks" role="group" aria-label="Where your cash is">
          {parts.map((part) => (
            <WaterTank key={part.key} pct={pct(part.amount)} tone={part.tone} label={part.label} valueLabel={inrShort(part.amount)} amountLabel={inr(part.amount)} hint={part.hint} />
          ))}
        </div>
      )}
    </section>
  );
}

function MetalSection({ metal, label, data }) {
  const id = `home-${metal}-title`;
  return (
    <section className={`metal-section metal-section-${metal}`} aria-labelledby={id}>
      <h2 id={id} className="home-hero-label flex items-center gap-1.5">
        <span className="inline-flex h-5 w-5 flex-shrink-0"><CoinGlyph metal={metal} /></span>{label}
      </h2>
      <p className="metal-section-value">{inr(data.held)}</p>
      <p className="text-xs text-ink-mute">{data.held > 0 ? 'at purchase cost' : 'Nothing invested yet'}</p>
      <p className="metal-section-foot">
        <span><b>{fmtGrams(data.grams)}</b> held</span>
        <span>{data.planCount} active {data.planCount === 1 ? 'plan' : 'plans'}</span>
      </p>
      {data.closedGrams > 0.0005 && (
        <p className="text-xs text-ink-mute mt-1">{fmtGrams(data.closedGrams)} is from closed plans, not counted in the amount</p>
      )}
    </section>
  );
}

function OverallSection({ cash, gold, silver, overall, shared }) {
  const parts = [
    { key: 'cash', label: 'Cash', amount: cash.held },
    { key: 'gold', label: 'Gold', amount: gold.held },
    { key: 'silver', label: 'Silver', amount: silver.held },
  ].filter((part) => !shared || part.amount > 0).map((part) => ({ ...part, pct: overall.held > 0 ? (part.amount / overall.held) * 100 : 0 }));
  // Gold bonds can carry a maturity value; physical metal has no projection, so it stays at cost.
  const metalHeld = gold.held + silver.held;
  const metalsAtCost = metalHeld > 0 && Math.round(gold.projected + silver.projected) === Math.round(metalHeld);

  return (
    <section className="overall-section" aria-labelledby="home-overall-title">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <h2 id="home-overall-title" className="home-hero-label flex items-center gap-1.5"><Icon name="layers" size={15} />Overall</h2>
          <p className="text-2xl font-bold tracking-tight tabular-nums mt-1">{inr(overall.held)}</p>
          <p className="text-xs text-ink-mute">{shared ? 'Everything in this view' : 'Cash, gold and silver together'}</p>
        </div>
        <div className="sm:text-right">
          <p className="text-xs text-ink-soft">Projected at maturity</p>
          <p className="text-lg font-semibold tabular-nums">{inr(overall.projected)}</p>
          {metalsAtCost && <p className="text-xs text-ink-mute">Gold and silver at purchase cost</p>}
        </div>
      </div>
      <div className="overall-bar" aria-hidden="true">
        {parts.filter((part) => part.amount > 0).map((part) => (
          <span key={part.key} className={`overall-fill-${part.key}`} style={{ flexGrow: part.pct }} />
        ))}
      </div>
      <dl className="overall-parts">
        {parts.map((part) => (
          <div key={part.key}>
            <dt><span className={`overall-dot overall-fill-${part.key}`} aria-hidden="true" />{part.label} · {Math.round(part.pct)}%</dt>
            <dd>{inr(part.amount)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * Home and view link summary: cash first and on its own, then gold, then silver, then everything together.
 * On the view link (`shared`) an empty metal is left out: "nothing invested" could be untrue when it is only hidden.
 */
export default function PortfolioSections({ summary, avgRate = null, shared = false }) {
  const metals = [
    { metal: 'gold', label: 'Gold', data: summary.gold },
    { metal: 'silver', label: 'Silver', data: summary.silver },
  ].filter(({ data }) => !shared || data.held > 0 || data.grams > 0);

  return (
    <>
      <CashSection
        cash={summary.cash}
        avgRate={avgRate}
        title={shared ? 'Cash' : 'My cash'}
        note={shared ? 'Counted apart from any gold or silver' : 'Gold and silver not included'}
      />
      {metals.length > 0 && (
        <div className="metal-sections">
          {metals.map((item) => <MetalSection key={item.metal} {...item} />)}
        </div>
      )}
      <OverallSection {...summary} shared={shared} />
    </>
  );
}
