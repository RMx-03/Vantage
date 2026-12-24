import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { hasWorkbenchDraft } from '../features/workbench/draft';
import { startFresh } from '../lib/tabState';

const BUTTON =
  'py-2.5 px-6 font-label text-xs tracking-widest uppercase border transition-colors shrink-0';

/**
 * Forgets what this tab remembers (open run, report mode, Workbench draft) and opens a blank,
 * focused search. Asks first, inline, only when a Workbench draft would be lost.
 */
export default function StartFresh() {
  const ownerId = useAuth().user?.id ?? null;
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  // The confirmation that held focus is gone; return focus to the button that opened it.
  useEffect(() => {
    if (!confirming && returnFocus.current) {
      returnFocus.current = false;
      trigger.current?.focus();
    }
  }, [confirming]);

  const go = () => {
    startFresh(ownerId);
    navigate('/app/research', { state: { focusSearch: true } });
  };
  const cancel = () => {
    returnFocus.current = true;
    setConfirming(false);
  };

  if (!confirming) {
    return (
      <button
        ref={trigger}
        type="button"
        onClick={() => (hasWorkbenchDraft(ownerId) ? setConfirming(true) : go())}
        className={`${BUTTON} border-outline-variant bg-surface-container-low text-on-surface hover:border-outline`}
      >
        Start fresh
      </button>
    );
  }
  return (
    <div
      role="group"
      aria-label="Start fresh"
      className="flex flex-col gap-3"
      onKeyDown={(e) => e.key === 'Escape' && cancel()}
    >
      <p className="font-body text-xs text-on-surface">Your Workbench draft will be discarded.</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          autoFocus
          onClick={go}
          className={`${BUTTON} border-error-container text-error hover:bg-error-container/20 hover:border-error`}
        >
          Discard draft and start fresh
        </button>
        <button
          type="button"
          onClick={cancel}
          className={`${BUTTON} border-outline-variant text-on-surface-variant hover:text-on-surface hover:border-outline`}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
