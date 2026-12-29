import { CoinGlyph } from '@/components/GrowthVisual';
import { METALS, formatGrams, metalGoalPct } from '@/lib/metal-goals';

const TONES = {
  honey: { bar: 'goal-bar-gold', accum: 'goal-accum-gold', accent: 'text-honey-600' },
  sky: { bar: 'goal-bar-silver', accum: 'goal-accum-silver', accent: 'text-sky-600' },
};

/** Progress tile for one person's (or everyone's) gold or silver goal. Children go under the figures. */
export default function MetalGoalTile({ metal, title, grams, targetG, children = null }) {
  const meta = METALS[metal];
  const tone = TONES[meta.tone];
  const pct = metalGoalPct(grams, targetG);
  return (
    <div className="bg-paper-card border border-edge rounded-2xl p-4 flex flex-col">
      <div className="flex justify-between items-center gap-2 mb-1">
        <p className="min-w-0 text-xs font-medium text-ink-soft flex items-center gap-1.5">
          <span className="inline-flex h-5 w-5 flex-shrink-0"><CoinGlyph metal={meta.thumb} /></span>
          <span className="truncate" title={title}>{title}</span>
        </p>
        <p className={`text-lg font-semibold tabular-nums ${tone.accent}`}>{pct}%</p>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 mb-2">
        <p className="text-xl font-semibold tabular-nums tracking-tight whitespace-nowrap">{formatGrams(targetG)}</p>
        <p className="text-2xs text-ink-mute text-right whitespace-nowrap">{formatGrams(Math.max(0, targetG - grams))} to go</p>
      </div>
      <div className="h-2 bg-paper-tint rounded-full overflow-hidden mb-2">
        <div className={`fill-bar h-full ${tone.bar} rounded-full`} style={{ width: `${pct}%` }} />
      </div>
      <p className={`text-xs leading-snug ${tone.accum}`}>{formatGrams(grams)} accumulated</p>
      {children}
    </div>
  );
}
