import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { forgetLastRun } from '../../lib/tabState';

/**
 * New research: forget the open run (so Terminal opens the blank search too) and open a blank,
 * focused search. A new history entry, so Back returns to the run, unless home is already open.
 */
export function useNewResearch() {
  const ownerId = useAuth().user?.id ?? null;
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return () => {
    forgetLastRun(ownerId);
    navigate('/app/research', { state: { focusSearch: true }, replace: pathname === '/app/research' });
  };
}
