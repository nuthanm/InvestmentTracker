import Icon from './Icon';

/** Form switch: whether people with the private view link can see this item. */
export function ShareToggle({ hidden, onChange, hiddenNote, disabled = false }) {
  const shown = !hidden;
  return (
    <div className="flex items-center justify-between gap-3 p-3 bg-paper-tint rounded-xl">
      <div className="min-w-0">
        <div id="share-toggle-label" className="text-sm font-medium">Show on share link</div>
        <div id="share-toggle-note" className="text-xs text-ink-soft mt-0.5">
          {shown ? 'Anyone with your private view link can see this.' : hiddenNote}
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={shown}
        aria-labelledby="share-toggle-label"
        aria-describedby="share-toggle-note"
        disabled={disabled}
        onClick={() => onChange(shown)}
        className={`w-9 h-5 rounded-full relative transition flex-shrink-0 disabled:opacity-50 ${shown ? 'bg-mint-600' : 'bg-ink-mute'}`}
      >
        <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${shown ? 'right-0.5' : 'left-0.5'}`}></span>
      </button>
    </div>
  );
}

/** Only the signed-in owner ever sees this: hidden items are not sent to the link at all. */
export function HiddenFromLinkBadge({ className = '' }) {
  return (
    <span className={`inline-flex items-center gap-1 align-middle text-2xs px-1.5 py-0.5 rounded-full bg-paper-tint text-ink-soft border border-edge font-medium normal-case tracking-normal whitespace-nowrap ${className}`}>
      <Icon name="eyeOff" size={11} />Hidden from link
    </span>
  );
}
