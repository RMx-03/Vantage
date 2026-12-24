import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { hasWorkbenchDraft } from '../features/workbench/draft';
import { startFresh } from '../lib/tabState';

const BUTTON =
  'py-2.5 px-6 font-label text-xs tracking-widest uppercase border transition-colors shrink-0';
// The sidebar is 208 px wide: stacked, full-width buttons with smaller type.
const COMPACT_BUTTON = 'w-full py-2 px-2 font-label text-[10px] tracking-widest uppercase border transition-colors';
const CONFIRM_LAYOUT = {
  inline: { group: 'flex flex-col gap-3', buttons: 'flex flex-wrap gap-2', button: BUTTON },
  compact: { group: 'flex flex-col gap-2 px-1 py-2', buttons: 'flex flex-col gap-2', button: COMPACT_BUTTON },
  // The 56 px rail has no room: the confirmation opens beside it.
  popover: {
    group:
      'absolute left-full bottom-0 ml-2 z-50 w-56 p-3 flex flex-col gap-2 bg-surface-container border border-outline-variant',
    buttons: 'flex flex-col gap-2',
    button: COMPACT_BUTTON,
  },
};

interface StartFreshProps {
  /** The trigger's look and content; Settings' outlined button when left out. */
  className?: string;
  children?: ReactNode;
  /** Accessible name and tooltip, for an icon-only trigger. */
  title?: string;
  layout?: keyof typeof CONFIRM_LAYOUT;
}

/**
 * Forgets what this tab remembers (open run, report mode, Workbench draft) and opens a blank,
 * focused search. Asks first, inline, only when a Workbench draft would be lost.
 */
export default function StartFresh({ className, children, title, layout = 'inline' }: StartFreshProps) {
  const ownerId = useAuth().user?.id ?? null;
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const group = useRef<HTMLDivElement>(null);
  const returnFocus = useRef(false);
  // The sidebar's copy outlives pages: a page change, or a press outside, closes the question.
  const { key: locationKey, pathname } = useLocation();
  const [prevLocationKey, setPrevLocationKey] = useState(locationKey);
  if (prevLocationKey !== locationKey) {
    setPrevLocationKey(locationKey);
    setConfirming(false);
  }
  useEffect(() => {
    if (!confirming) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!group.current?.contains(target) && !trigger.current?.contains(target)) setConfirming(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [confirming]);
  // The confirmation that held focus is gone; return focus to the button that opened it.
  useEffect(() => {
    if (!confirming && returnFocus.current) {
      returnFocus.current = false;
      trigger.current?.focus();
    }
  }, [confirming]);

  const go = () => {
    setConfirming(false);
    startFresh(ownerId);
    // Already home: no second entry for the same page, which Back would seem to ignore.
    navigate('/app/research', { state: { focusSearch: true }, replace: pathname === '/app/research' });
  };
  const cancel = () => {
    returnFocus.current = true;
    setConfirming(false);
  };

  const confirmLayout = CONFIRM_LAYOUT[layout];
  const confirmation = (
    <div
      ref={group}
      role="group"
      aria-label="Start fresh"
      className={confirmLayout.group}
      onKeyDown={(e) => e.key === 'Escape' && cancel()}
    >
      <p className="font-body text-xs text-on-surface">Your Workbench draft will be discarded.</p>
      <div className={confirmLayout.buttons}>
        <button
          type="button"
          autoFocus
          onClick={go}
          className={`${confirmLayout.button} border-error-container text-error hover:bg-error-container/20 hover:border-error`}
        >
          Discard draft and start fresh
        </button>
        <button
          type="button"
          onClick={cancel}
          className={`${confirmLayout.button} border-outline-variant text-on-surface-variant hover:text-on-surface hover:border-outline`}
        >
          Cancel
        </button>
      </div>
    </div>
  );
  if (confirming && layout !== 'popover') return confirmation;
  return (
    <div className={layout === 'popover' ? 'relative' : 'contents'}>
      <button
        ref={trigger}
        type="button"
        aria-label={title}
        title={title}
        aria-expanded={confirming || undefined}
        onClick={() => (confirming ? setConfirming(false) : hasWorkbenchDraft(ownerId) ? setConfirming(true) : go())}
        className={className ?? `${BUTTON} border-outline-variant bg-surface-container-low text-on-surface hover:border-outline`}
      >
        {children ?? 'Start fresh'}
      </button>
      {confirming && confirmation}
    </div>
  );
}
