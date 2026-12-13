import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { forgetLastRun } from '../../lib/tabState';

/**
 * New research: forget the open run (so Terminal opens the blank search too) and push a blank,
 * focused search, so Back returns to the run. Shared by the research bar and the sidebar.
 */
export function useNewResearch() {
  const ownerId = useAuth().user?.id ?? null;
  const navigate = useNavigate();
  return () => {
    forgetLastRun(ownerId);
    navigate('/app/research', { state: { focusSearch: true } });
  };
}
