import { inrShort } from '@/lib/format';

// Charts are plain SVG so they print as sharp vectors. All share one drawing width: the A4 text column.
const W = 698;
const GREEN = '#148a6b';
const GREY = '#7d8983';
const BLUE = '#2c79c4';
const AMBER = '#d9891a';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthYear = (date) => `${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
export const signedRate = (n) => `${n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)}%`;

/** A round step (1, 2 or 5 times a power of ten) giving about `count` gridlines. */
function niceStep(max, count) {
  const raw = Math.max(max, 1) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((n) => n * power).find((step) => step >= raw);
}

function axisMoney(value) {
  const n = Math.abs(value);
  const text = n >= 1e7 ? `${+(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `${+(n / 1e5).toFixed(2)} L` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}K` : `${Math.round(n)}`;
  return `${value < 0 ? '−' : ''}₹${text}`;
}

export function GrowthChart({ growth }) {
  const { points, today, end } = growth;
  const H = 256, L = 54, R = 92, top = 12, base = 226;
  const from = points[0].date, to = end.date;
  const max = Math.max(...points.map((p) => Math.max(p.value, p.paid)), 1);
  const step = niceStep(max, 4);
  const ceiling = Math.ceil(max / step) * step;
  const x = (date) => L + ((date - from) / Math.max(1, to - from)) * (W - L - R);
  const y = (value) => base - (value / ceiling) * (base - top);
  const line = (field) => points.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)} ${y(p[field]).toFixed(1)}`).join('');
  const ticks = Array.from({ length: Math.round(ceiling / step) + 1 }, (_, i) => i * step);

  const years = to.getFullYear() - from.getFullYear();
  const everyYears = Math.max(1, Math.ceil(years / 8));
  const xTicks = [];
  if (years >= 3) {
    for (let year = from.getFullYear() + 1; year <= to.getFullYear(); year += everyYears) xTicks.push({ date: new Date(year, 0, 1), label: year });
  } else {
    const every = Math.max(1, Math.ceil(points.length / 7));
    points.slice(0, -1).forEach((p, i) => { if (i % every === 0) xTicks.push({ date: p.date, label: monthYear(p.date) }); });
  }

  const xToday = x(today), xEnd = x(to);
  // Keep the two end labels apart when the lines finish close together.
  const middle = (y(end.value) + y(end.paid)) / 2;
  const apart = Math.max(Math.abs(y(end.value) - y(end.paid)), 32) / 2;
  const valueOnTop = end.value >= end.paid;
  const lift = Math.max(0, middle + apart + 14 - base);
  const labels = [
    { key: 'Value', amount: end.value, at: middle + (valueOnTop ? -apart : apart) - lift },
    { key: 'Paid in', amount: end.paid, at: middle + (valueOnTop ? apart : -apart) - lift },
  ];

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Value of deposits against money paid in, ${from.getFullYear()} to ${to.getFullYear()}`}>
      {ticks.map((v) => (
        <g key={v}>
          <path d={`M${L} ${y(v)}H${W - R}`} className={v ? 'grid' : 'axis'} />
          <text x={L - 8} y={y(v) + 4} textAnchor="end">{axisMoney(v)}</text>
        </g>
      ))}
      {xTicks.filter((t) => x(t.date) < xEnd + 1).map((t) => <text key={t.label} x={x(t.date)} y={base + 18} textAnchor="middle">{t.label}</text>)}
      <rect x={xToday} y={top} width={Math.max(0, xEnd - xToday)} height={base - top} fill={GREEN} opacity=".05" />
      <path d={`${line('value')}L${xEnd} ${base}L${x(from)} ${base}Z`} fill={GREEN} opacity=".1" />
      <path d={`M${xToday} ${top}V${base}`} stroke="#5e6a64" strokeWidth="1.5" strokeDasharray="6 4" />
      {xToday - L > 45 && <text x={xToday - 7} y={top + 11} textAnchor="end" className="strong">Today</text>}
      {xEnd - xToday > 65 && <text x={xToday + 7} y={top + 11}>Projected</text>}
      <path d={line('paid')} className="line" stroke={GREY} />
      <path d={line('value')} className="line" stroke={GREEN} />
      <circle cx={xEnd} cy={y(end.paid)} r="4.5" fill={GREY} stroke="#fff" strokeWidth="2" />
      <circle cx={xEnd} cy={y(end.value)} r="4.5" fill={GREEN} stroke="#fff" strokeWidth="2" />
      {labels.map((l) => (
        <g key={l.key}>
          <text x={xEnd + 11} y={l.at} className="strong">{inrShort(l.amount)}</text>
          <text x={xEnd + 11} y={l.at + 13}>{l.key}</text>
        </g>
      ))}
    </svg>
  );
}

/** One strip per deposit, so a long list can run onto the next page. */
export function RateChart({ plans }) {
  const rows = [...plans].sort((a, b) => b.real.realRatePct - a.real.realRatePct);
  const low = Math.min(-2, Math.floor(rows[rows.length - 1].real.realRatePct / 2) * 2 - 2);
  const high = Math.max(2, Math.ceil(Math.max(...rows.map((p) => p.real.nominalRatePct)) / 2) * 2);
  const L = 214, R = 20;
  const x = (v) => L + ((v - low) / (high - low)) * (W - L - R);
  const step = high - low > 16 ? 4 : 2;
  const ticks = [];
  for (let v = low; v <= high; v += step) ticks.push(v);
  if (!ticks.includes(0)) ticks.push(0);
  const lines = (h) => ticks.map((v) => <path key={v} d={`M${x(v)} 0V${h}`} className={v ? 'grid' : 'axis'} />);
  const cut = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

  return (
    <div className="strips">
      <svg viewBox={`0 0 ${W} 18`} aria-hidden="true"><text x={x(0)} y="11" textAnchor="middle" className="strong">Keeps pace with prices</text></svg>
      {rows.map((plan) => {
        const r = plan.real;
        return (
          <svg key={plan.id} viewBox={`0 0 ${W} 34`} role="img" aria-label={`${plan.title}: stated ${signedRate(r.nominalRatePct)}, after tax ${signedRate(r.postTaxRatePct)}, after tax and inflation ${signedRate(r.realRatePct)}`}>
            {lines(34)}
            <text x="0" y="14" className="strong">{cut(plan.title, 32)}</text>
            <text x="0" y="28">{cut(plan.holder, 18)} · {r.taxFree ? 'no tax' : `${r.taxSlabPct}% tax slab`}</text>
            <path d={`M${x(r.realRatePct)} 17H${x(r.nominalRatePct)}`} stroke="#d5dad7" strokeWidth="3" />
            <circle cx={x(r.nominalRatePct)} cy="17" r="6" fill={GREY} stroke="#fff" strokeWidth="2" />
            {!r.taxFree && <circle cx={x(r.postTaxRatePct)} cy="17" r="6" fill={BLUE} stroke="#fff" strokeWidth="2" />}
            <circle cx={x(r.realRatePct)} cy="17" r="6" fill={GREEN} stroke="#fff" strokeWidth="2" />
            <text x={x(r.realRatePct) - 11} y="21" textAnchor="end" className="strong">{signedRate(r.realRatePct)}</text>
          </svg>
        );
      })}
      <svg viewBox={`0 0 ${W} 18`} aria-hidden="true">{ticks.map((v) => <text key={v} x={x(v)} y="14" textAnchor="middle">{v < 0 ? `−${-v}` : v}%</text>)}</svg>
    </div>
  );
}

function columnPath(cx, base, tip) {
  const h = Math.abs(tip - base), r = Math.min(4, h), dir = tip < base ? -1 : 1, start = base + dir;
  return `M${cx - 11} ${start}v${dir * (h - r)}q0 ${dir * r} ${r} ${dir * r}h${22 - 2 * r}q${r} 0 ${r} ${-dir * r}v${-dir * (h - r)}z`;
}

export function CashFlowChart({ yearAhead }) {
  const { months } = yearAhead;
  const maxIn = Math.max(...months.map((m) => m.in)), maxOut = Math.max(...months.map((m) => m.out));
  const L = 54, top = 20, plot = 140, H = top + plot + 26;
  const step = niceStep(maxIn + maxOut, 4);
  const up = Math.ceil(maxIn / step) * step, down = Math.ceil(maxOut / step) * step;
  const y = (v) => top + ((up - v) / Math.max(step, up + down)) * plot;
  const slot = (W - L) / 12;
  const ticks = [];
  for (let v = -down; v <= up + step / 2; v += step) ticks.push(Math.abs(v) < step / 2 ? 0 : v);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Money coming in and going out each month">
      {ticks.map((v) => (
        <g key={v}>
          <path d={`M${L} ${y(v)}H${W}`} className={v ? 'grid' : 'axis'} />
          <text x={L - 8} y={y(v) + 4} textAnchor="end">{axisMoney(v)}</text>
        </g>
      ))}
      {months.map((m, i) => {
        const cx = L + slot * (i + 0.5);
        return (
          <g key={m.date.getTime()}>
            {m.in > 0 && <path d={columnPath(cx, y(0), y(m.in))} fill={GREEN} />}
            {m.out > 0 && <path d={columnPath(cx, y(0), y(-m.out))} fill={AMBER} />}
            {m.in > 0 && <text x={cx} y={y(m.in) - 6} textAnchor="middle" className="strong">{inrShort(m.in)}</text>}
            <text x={cx} y={H - 4} textAnchor="middle">{MONTHS[m.date.getMonth()]}{i === 0 || m.date.getMonth() === 0 ? ` ’${String(m.date.getFullYear()).slice(2)}` : ''}</text>
          </g>
        );
      })}
    </svg>
  );
}
