import { fmtDate, inr, inrShort } from '@/lib/format';
import { formatGrams } from '@/lib/metal-goals';
import { ASSETS, percent } from '@/lib/portfolio-report';
import { CashFlowChart, GrowthChart, RateChart, monthYear } from './ReportCharts';

const colorOf = (key) => ASSETS.find((asset) => asset.key === key).color;
const share = (part, whole) => (part > 0 && percent(part, whole) === 0 ? '<1%' : `${percent(part, whole)}%`);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const none = '–';

const Dot = ({ color }) => <i className="dot" style={{ background: color }} />;
const Legend = ({ items }) => <p className="legend">{items.map((item) => <span key={item.label}><Dot color={item.color} />{item.label}</span>)}</p>;
const Track = ({ pct, color }) => <div className="track"><i style={{ width: `${pct}%`, background: color }} /></div>;

function Sheet({ title, lead, className = '', children }) {
  return (
    <section className={`sheet ${className}`}>
      {title && <header><h1>{title}</h1>{lead && <p>{lead}</p>}</header>}
      {children}
    </section>
  );
}

/** `right` lists the columns that hold numbers. */
function Table({ heads, rows, total, right = [], className = '' }) {
  const cls = (i) => (right.includes(i) ? 'r' : undefined);
  const cells = (row) => row.map((cell, i) => <td key={i} className={cls(i)}>{cell}</td>);
  return (
    <table className={className}>
      <thead><tr>{heads.map((head, i) => <th key={head} className={cls(i)}>{head}</th>)}</tr></thead>
      <tbody>{rows.map((row, i) => <tr key={i}>{cells(row)}</tr>)}</tbody>
      {total && <tfoot><tr>{cells(total)}</tr></tfoot>}
    </table>
  );
}

function Stack({ parts, tall = false, width = 100 }) {
  const total = parts.reduce((sum, part) => sum + part.held, 0);
  return (
    <div className={tall ? 'stack tall' : 'stack'} style={{ width: `${width}%` }}>
      {parts.filter((part) => part.held > 0).map((part) => (
        <i key={part.key} className={part.key === 'gold' ? 'dark' : undefined} style={{ flexGrow: part.held, background: part.color }}>
          {tall && part.held / total > 0.07 ? `${percent(part.held, total)}%` : ''}
        </i>
      ))}
    </div>
  );
}

function Bars({ groups, total, colorFor }) {
  const max = groups.reduce((most, group) => Math.max(most, group.held), 0);
  return (
    <div className="bars">
      {groups.map((group, i) => (
        <div key={i}>
          <span>{group.label}</span>
          <b><i style={{ width: `${(group.held / max) * 72}%`, background: colorFor(group) }} />{inr(group.held)}</b>
          <em>{share(group.held, total)}</em>
        </div>
      ))}
    </div>
  );
}

function SummaryPage({ report }) {
  const { yearAhead } = report;
  const topGoals = report.goals.slice(0, 4);
  return (
    <Sheet className="summary">
      <div className="hero">
        <div className="brand"><b>₹</b>InvestmentTracker<span>Portfolio report</span></div>
        <p className="when">Total held on {fmtDate(report.today)}</p>
        <p className="big">{inr(report.total)}</p>
        <p className="next">{report.plans.length ? `Across ${plural(report.plans.length, 'active plan')}.` : 'No active plans yet.'} {report.projected > report.total ? <>Expected to reach <strong>{inr(report.projected)}</strong> once every deposit matures.</> : null}</p>
        <dl>
          <div><dt>Paid in so far</dt><dd>{inr(report.paid)}</dd></div>
          <div><dt>Interest by maturity, before tax</dt><dd>{inr(report.interest)}</dd></div>
          <div><dt>Average deposit rate</dt><dd>{report.avgRate == null ? none : `${report.avgRate.toFixed(2)}% a year`}</dd></div>
          <div><dt>Coming in over 12 months</dt><dd>{inr(yearAhead.in)}</dd></div>
        </dl>
      </div>
      {report.total > 0 && (
        <>
          <h2>What it is made of</h2>
          <Stack parts={report.assets} tall />
          <div className="parts">
            {report.assets.map((asset) => (
              <div key={asset.key}><span><Dot color={asset.color} />{asset.label}</span><b>{inr(asset.held)}</b><em>{share(asset.held, report.total)} of total</em></div>
            ))}
          </div>
        </>
      )}
      <div className="two">
        <div>
          <h2>Needs your attention</h2>
          <ul className="notes">
            {report.alerts.map((alert) => <li key={alert.title}><b>{alert.title}</b>{alert.text}</li>)}
            {!report.alerts.length && <li><b>Nothing needs action now</b>No instalments are late and nothing matures in the next 60 days.</li>}
          </ul>
        </div>
        <div>
          <h2>Goal progress</h2>
          {topGoals.map((goal) => (
            <div key={goal.id} className="mini"><span>{goal.name}</span><em>{goal.pct}%</em><Track pct={goal.pct} /><small>{inrShort(goal.saved)} of {inrShort(goal.target)}</small></div>
          ))}
          {!topGoals.length && <p className="empty">No goals set yet.</p>}
          {report.goals.length > topGoals.length && <p className="cap">{plural(report.goals.length - topGoals.length, 'more goal')} on the goals page of this report.</p>}
        </div>
      </div>
      <div className="keep">
        <h2>Coming up next</h2>
        {report.events.length > 0 ? (
          <Table
            heads={['Date', 'What happens', 'Holder', 'Amount']} right={[3]} className="wrap2"
            rows={report.events.slice(0, 5).map((e) => [fmtDate(e.date), e.what, e.plan.holder, `${{ in: '+', out: '−', renews: '' }[e.kind]}${inr(e.amount)}`])}
          />
        ) : <p className="empty">No instalments or maturities ahead.</p>}
      </div>
    </Sheet>
  );
}

function AllocationPage({ report }) {
  const { assets, total, byBank, byHolder } = report;
  const top = [...assets].sort((a, b) => b.held - a.held)[0];
  const { label } = top;
  const verb = top.key === 'deposits' ? 'hold' : 'holds';
  return (
    <Sheet
      title={`${label} ${verb} ${share(top.held, total)} of the money`}
      lead={byBank.length > 1 ? `${byBank[0].label} is the largest single place, with ${share(byBank[0].held, total)} of everything held.` : `Everything is with ${byBank[0].label}.`}
    >
      <h2>By kind of plan</h2>
      <Bars groups={report.byType} total={total} colorFor={(group) => (group.folded ? '#4d5b55' : colorOf(group.plans[0].asset))} />
      <Legend items={assets} />
      <h2>By bank or institution</h2>
      <Bars groups={byBank} total={total} colorFor={() => '#4d5b55'} />
      <h2>By account holder</h2>
      <div className="holders">
        {byHolder.map((group) => (
          <div key={group.label}>
            <span>{group.label}</span>
            <Stack
              width={(group.held / byHolder[0].held) * 100}
              parts={ASSETS.map((asset) => ({ ...asset, held: group.plans.filter((p) => p.asset === asset.key).reduce((sum, p) => sum + p.held, 0) }))}
            />
            <b>{inr(group.held)}</b>
          </div>
        ))}
      </div>
      <div className="keep">
        <h2>In numbers</h2>
        <Table
          heads={['Asset', 'Plans', 'Paid in', 'Held today', 'Share', 'At maturity']} right={[1, 2, 3, 4, 5]}
          rows={assets.map((a) => [<><Dot color={a.color} />{a.label}</>, a.plans.length, inr(a.paid), inr(a.held), share(a.held, total), inr(a.projected)])}
          total={['Total', report.plans.length, inr(report.paid), inr(total), '100%', inr(report.projected)]}
        />
      </div>
    </Sheet>
  );
}

function GrowthPage({ report }) {
  const { growth } = report;
  if (!growth) return <Sheet title="Growth and real returns" lead="You have no active deposits with a fixed maturity value, so there is no growth to project." />;
  const rated = report.plans.filter((plan) => plan.real).sort((a, b) => a.ends - b.ends);
  const sum = (pick) => rated.reduce((total, plan) => total + pick(plan.real), 0);
  const inflations = [...new Set(rated.map((plan) => plan.real.inflationPct.toFixed(1).replace(/\.0$/, '')))];
  return (
    <Sheet
      title={`Deposits should grow to ${inrShort(growth.end.value)} by ${growth.end.date.getFullYear()}`}
      lead={`Interest over their full terms comes to ${inrShort(growth.interest)} before tax. This assumes every instalment is paid.`}
    >
      <h2>Deposit value against money paid in</h2>
      <GrowthChart growth={growth} />
      <p className="cap">
        Covers plans with a fixed maturity value. Matured plans stay at that value. Equity, physical gold and silver, chits and available cash are left out because they have no fixed future value.
        {growth.overdue > 0 && ` ${plural(growth.overdue, 'overdue instalment is', 'overdue instalments are')} not counted as paid in.`}
      </p>
      {rated.length > 0 && (
        <>
          <div className="keep">
            <h2>What each deposit really earns</h2>
            <p className="sub">Yearly rate, from the stated rate down to what is left after income tax and {inflations.length === 1 ? `${inflations[0]}% inflation` : 'inflation'}</p>
            <Legend items={[{ label: 'Stated rate', color: '#7d8983' }, { label: 'After tax', color: '#2c79c4' }, { label: 'After tax and inflation', color: '#148a6b' }]} />
          </div>
          <RateChart plans={rated} />
          <Table
            className="gap wrap1" heads={['Deposit', 'Interest', 'Tax on it', 'You receive', 'Worth in start-date money']} right={[1, 2, 3, 4]}
            rows={rated.map((plan) => [plan.title, inr(plan.real.grossInterest), plan.real.taxFree ? 'None' : inr(plan.real.tax), inr(plan.real.receive), inr(plan.real.receiveInStartMoney)])}
            total={['Total', inr(sum((r) => r.grossInterest)), inr(sum((r) => r.tax)), inr(sum((r) => r.receive)), '']}
          />
        </>
      )}
    </Sheet>
  );
}

function GoalCard({ name, tag, pct, saved, target, when, need, note }) {
  return (
    <article>
      <div className="head"><h3>{name}{tag && <small>{tag}</small>}</h3><b>{pct}%</b></div>
      <Track pct={pct} />
      <dl>
        <div><dt>Paid in</dt><dd>{inr(saved)}</dd></div>
        <div><dt>Goal</dt><dd>{inr(target)}</dd></div>
        <div><dt>Still needed</dt><dd>{inr(Math.max(0, target - saved))}</dd></div>
        <div><dt>Target date</dt><dd>{when}</dd></div>
        <div><dt>To set aside</dt><dd>{need}</dd></div>
      </dl>
      {note && <p className="from">{note}</p>}
    </article>
  );
}

function fundingNote(funding) {
  if (!funding.length) return 'No plans are linked to this goal yet.';
  const shown = funding.slice(0, 4).map((item) => `${item.title} (${inrShort(item.amount)})`).join(', ');
  return `Funded by ${shown}${funding.length > 4 ? ` and ${funding.length - 4} more` : ''}`;
}

function setAside(goal) {
  if (goal.status === 'completed') return 'Reached';
  if (goal.status === 'not_yet') return 'Date has passed';
  return goal.perMonth ? `${inr(goal.perMonth)} a month` : 'No deadline';
}

function GoalsPage({ report }) {
  const { goals, wealth, metalGoals } = report;
  const gap = goals.reduce((sum, goal) => sum + goal.gap, 0);
  const reached = goals.filter((goal) => goal.status === 'completed').length;
  const closest = goals.filter((goal) => goal.status !== 'completed').sort((a, b) => b.pct - a.pct)[0];
  const title = !goals.length ? 'Goals' : gap > 0 ? `${inrShort(gap)} still to go across ${plural(goals.length - reached, 'goal')}` : 'Every money goal is reached';
  return (
    <Sheet title={title} lead={goals.length ? `${reached ? `${reached} of ${goals.length} reached.` : 'None reached yet.'}${closest ? ` The closest is ${closest.name}, at ${closest.pct}%.` : ''}` : null}>
      {(goals.length > 0 || wealth) && (
        <div className="goals">
          <h2>Money goals</h2>
          {wealth && (
            <GoalCard name="Overall wealth" pct={wealth.pct} saved={wealth.saved} target={wealth.target} when={wealth.by ? fmtDate(wealth.by) : 'Not set'} need={setAside(wealth)} note="Counts money paid into every active plan except gold and silver." />
          )}
          {goals.map((goal) => (
            <GoalCard
              key={goal.id} name={goal.name} tag={goal.year} pct={goal.pct} saved={goal.saved} target={goal.target}
              when={goal.liquidity ? 'Always available' : goal.by ? fmtDate(goal.by) : 'Not set'}
              need={setAside(goal)}
              note={fundingNote(goal.funding)}
            />
          ))}
          <p className="cap">“To set aside” divides what is still needed by the months left, and instalments you already pay count towards it. Goals count money paid in, the same as on the Goals page, so interest and gains are not included.</p>
        </div>
      )}
      {metalGoals.length > 0 && (
        <div className="keep">
          <h2>Gold and silver goals</h2>
          <div className="metals">
            {metalGoals.map((goal) => (
              <div key={`${goal.metal}-${goal.person}`}>
                <span><Dot color={colorOf(goal.asset)} />{goal.asset === 'gold' ? 'Gold' : 'Silver'} · {goal.person || 'Overall'}</span>
                <Track pct={goal.pct} color={colorOf(goal.asset)} />
                <b>{formatGrams(goal.grams)} of {formatGrams(goal.target_g)}</b><em>{goal.pct}%</em>
              </div>
            ))}
          </div>
        </div>
      )}
    </Sheet>
  );
}

function YearAheadPage({ report }) {
  const { yearAhead, maturities } = report;
  const span = `${monthYear(yearAhead.first)} to ${monthYear(yearAhead.last)}`;
  const quiet = !yearAhead.in && !yearAhead.out;
  const list = (events, show) => {
    if (!events.length) return none;
    return `${events.slice(0, 3).map(show).join(', ')}${events.length > 3 ? ` and ${events.length - 3} more` : ''}`;
  };
  return (
    <Sheet title={quiet ? 'Nothing due in the next 12 months' : `${inrShort(yearAhead.in)} comes in, ${inrShort(yearAhead.out)} goes out`} lead={quiet ? span : `Maturities and chit payouts against the instalments still to pay, ${span}.`}>
      {!quiet && (
        <>
          <h2>Month by month</h2>
          <Legend items={[{ label: 'Coming in', color: '#148a6b' }, { label: 'Instalments to pay', color: '#d9891a' }]} />
          <CashFlowChart yearAhead={yearAhead} />
          <h2>What is due when</h2>
          <Table
            className="wrap1 wrap3 tight" heads={['Month', 'Instalments to pay', 'Out', 'Coming in', 'In']} right={[2, 4]}
            rows={yearAhead.months.map((m) => [
              monthYear(m.date),
              list(m.outs, (e) => e.plan.name),
              m.out ? inr(m.out) : none,
              list([...m.ins, ...m.renewals], (e) => `${e.plan.title}, ${e.date.getDate()} ${monthYear(e.date).slice(0, 3)}${e.kind === 'renews' ? ' (renews)' : ''}`),
              m.in ? inr(m.in) : none,
            ])}
            total={['12 months', '', inr(yearAhead.out), '', inr(yearAhead.in)]}
          />
        </>
      )}
      {maturities.length > 0 && (
        <>
          <h2>Deposit maturities, soonest first</h2>
          {maturities.some((p) => p.renews) && <p className="sub">Plans marked “renews” renew automatically, so they are not counted as money coming in.</p>}
          <Table
            className="wrap2 tight" heads={['Date', 'Plan', 'Holder', 'Paid in so far', 'At maturity']} right={[3, 4]}
            rows={maturities.map((p) => [fmtDate(p.ends), `${p.title}${p.renews ? ' (renews)' : ''}`, p.holder, inr(p.paid), inr(p.maturity)])}
          />
        </>
      )}
    </Sheet>
  );
}

function HoldingsPage({ report }) {
  const { assets, assumed } = report;
  return (
    <Sheet title="Every active plan" lead={`${plural(report.plans.length, 'plan')}, grouped by asset. Closed and matured plans are not included.`}>
      <table className="register">
        <thead><tr>{['Plan', 'Holder', 'Started', 'Matures', 'Rate', 'Paid in', 'Held', 'At maturity'].map((head, i) => <th key={head} className={i > 3 ? 'r' : undefined}>{head}</th>)}</tr></thead>
        {assets.map((asset) => (
          <tbody key={asset.key}>
            <tr className="group"><td colSpan={5}><Dot color={asset.color} />{asset.label}</td><td className="r">{inr(asset.paid)}</td><td className="r">{inr(asset.held)}</td><td className="r">{inr(asset.projected)}</td></tr>
            {asset.plans.map((p) => (
              <tr key={p.id}>
                <td><b>{p.name}</b><small>{[p.bank, p.type, p.instalment && `${inr(p.instalment.amount)}/${p.instalment.per}`, p.grams > 0 && formatGrams(p.grams)].filter(Boolean).join(' · ')}</small></td>
                <td className="holder">{p.holder}</td><td>{p.start ? fmtDate(p.start) : none}</td><td>{p.ends ? fmtDate(p.ends) : none}</td>
                <td className="r">{p.ratePct ? `${p.ratePct.toFixed(2)}%` : none}</td><td className="r">{inr(p.paid)}</td><td className="r">{inr(p.held)}</td><td className="r">{inr(p.projected)}</td>
              </tr>
            ))}
          </tbody>
        ))}
        <tfoot><tr><td colSpan={5}>Total</td><td className="r">{inr(report.paid)}</td><td className="r">{inr(report.total)}</td><td className="r">{inr(report.projected)}</td></tr></tfoot>
      </table>
      <div className="keep">
        <h2>How the numbers are worked out</h2>
        <ul className="method">
          <li>“Held” is what has been paid in, less withdrawals, the same as on the Home page.</li>
          <li>Equity is shown at cost plus money received from sales and dividends. Live market prices are not tracked, so gains and losses you have not sold are not shown.</li>
          <li>Maturity values assume every instalment is paid. Totals at maturity keep equity, metals and cash at today’s figure, and chits at what is paid in until the payout.</li>
          <li>The average rate is weighted by the money in each deposit. Chits are left out because their rate is monthly.</li>
          <li>Tax uses the slab saved on each plan plus 4% cess, and inflation the rate saved on each plan.{assumed.used && ` Where a plan has none saved, ${assumed.taxSlabPct}% tax (none for PPF) and ${assumed.inflationPct}% inflation are assumed.`}</li>
        </ul>
      </div>
    </Sheet>
  );
}

export default function ReportPages({ report }) {
  const invested = report.plans.length > 0 && report.total > 0;
  return (
    <>
      <SummaryPage report={report} />
      {invested && <AllocationPage report={report} />}
      {invested && <GrowthPage report={report} />}
      {(report.goals.length > 0 || report.wealth || report.metalGoals.length > 0) && <GoalsPage report={report} />}
      {report.plans.length > 0 && <YearAheadPage report={report} />}
      {report.plans.length > 0 && <HoldingsPage report={report} />}
    </>
  );
}
