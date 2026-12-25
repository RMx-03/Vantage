import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { hasWorkbenchDraft } from '../features/workbench/draft';
import { startFresh } from '../lib/tabState';
import { SettingButton } from './SettingRow';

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
      <SettingButton ref={trigger} onClick={() => (hasWorkbenchDraft(ownerId) ? setConfirming(true) : go())}>
        Start fresh
      </SettingButton>
    );
  }
  return (
    <div
      role="group"
      aria-label="Start fresh"
      className="basis-full flex flex-col gap-2"
      onKeyDown={(e) => e.key === 'Escape' && cancel()}
    >
      <p className="font-body text-xs text-on-surface">Your Workbench draft will be discarded.</p>
      <div className="flex flex-wrap gap-2">
        <SettingButton autoFocus onClick={go}>
          Discard draft and start fresh
        </SettingButton>
        <SettingButton onClick={cancel}>Cancel</SettingButton>
      </div>
    </div>
  );
}
