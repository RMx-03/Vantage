import NewLink from '../../components/nav/NewLink';
import { useAuth } from '../../context/AuthContext';
import { hasWorkbenchDraft } from './draft';

/** To the form, which leads back to the list with these picks. */
export default function NewExperimentLink({ pick }: { pick?: string | null }) {
  const ownerId = useAuth().user?.id ?? null;
  return (
    <NewLink
      label={hasWorkbenchDraft(ownerId) ? 'Continue draft' : 'New experiment'}
      to="/app/workbench/new"
      state={{ pick }}
    />
  );
}
