import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { createExperiment, planExperiment } from '../../api/experiments';
import { ApiError } from '../../api/researchRuns';
import { useAuth } from '../../context/AuthContext';
import { readSession, writeSession } from '../../lib/sessionState';
import { WORKBENCH_DRAFT as DRAFT } from '../../lib/tabState';
import { SURVIVORSHIP_LABEL, type ExperimentSpec } from '../../types/experiments';
import { isEmptyForm, readDraft } from './draft';
import ExperimentForm from './ExperimentForm';
import PlanPreview from './PlanPreview';
import WorkbenchShell from './WorkbenchShell';
import { EMPTY_FORM, buildSpec, type FormErrors, type FormField } from './specBuilder';

/** One page per owner, so an account change under an open page starts from that owner's draft. */
export default function NewExperimentPage() {
  const ownerId = useAuth().user?.id ?? null;
  return <OwnerForm key={ownerId ?? 'signed-out'} ownerId={ownerId} />;
}

function OwnerForm({ ownerId }: { ownerId: string | null }) {
  // The draft outlives the page in this tab, so leaving and coming back keeps the user's input.
  const [form, setForm] = useState(() => readDraft(ownerId));
  const [errors, setErrors] = useState<FormErrors>({});
  const [attempt, setAttempt] = useState(0);
  const navigate = useNavigate();
  const { state } = useLocation();
  const queryClient = useQueryClient();

  const preview = useMutation({ mutationFn: (spec: ExperimentSpec) => planExperiment(spec) });
  const start = useMutation({
    mutationFn: (spec: ExperimentSpec) => createExperiment(spec),
    onSuccess: () => {
      // Only this owner's draft: the result may land after another account signed in.
      if (readSession(DRAFT, ownerId) !== undefined) writeSession(DRAFT, ownerId, undefined);
      void queryClient.invalidateQueries({ queryKey: ['experiments', ownerId] });
    },
  });

  const [cleared, setCleared] = useState(false);
  const pristine = isEmptyForm(form);

  const change = (field: FormField, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setCleared(false);
    preview.reset();
  };
  const clear = () => {
    setForm(EMPTY_FORM);
    setErrors({});
    setCleared(true);
    preview.reset();
    start.reset();
  };
  // An empty form is no draft; only this owner's entry is removed.
  useEffect(() => {
    if (!pristine) writeSession(DRAFT, ownerId, form);
    else if (readSession(DRAFT, ownerId) !== undefined) writeSession(DRAFT, ownerId, undefined);
  }, [form, ownerId, pristine]);

  const validSpec = (): ExperimentSpec | null => {
    const built = buildSpec(form);
    setErrors(built.ok ? {} : built.errors);
    setAttempt((n) => n + 1);
    return built.ok ? built.spec : null;
  };

  const onPreview = () => {
    const spec = validSpec();
    if (spec) preview.mutate(spec);
  };

  const onSubmit = () => {
    if (start.isPending) return;
    const spec = validSpec();
    if (!spec) return;
    // Navigate from here, not from the hook's onSuccess: it is skipped once the user has left the
    // page. Replaced, so Back goes to the list and not to a spent form.
    start.mutate(spec, {
      onSuccess: (experiment) => navigate(`/app/workbench/${experiment.id}`, { replace: true, state }),
    });
  };

  const error = start.error ?? preview.error;

  return (
    <WorkbenchShell current="New experiment">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-extrabold tracking-tight text-primary">New experiment</h1>
        <p className="text-sm text-on-surface-variant font-body">
          Simulate a fixed template on daily history to study how it behaved. Results describe
          the past only.
        </p>
        <p className="text-xs font-label text-outline">{SURVIVORSHIP_LABEL}</p>
      </header>

      <ExperimentForm
        value={form}
        errors={errors}
        attempt={attempt}
        onChange={change}
        onPreview={onPreview}
        onSubmit={onSubmit}
        previewing={preview.isPending}
        submitting={start.isPending || start.isSuccess}
        onClear={clear}
        canClear={!pristine || Object.keys(errors).length > 0 || Boolean(error)}
      />
      <p role="status" className="sr-only">
        {cleared ? 'Form cleared' : ''}
      </p>

      {error && (
        <div role="alert" className="border border-error-container bg-error-container/30 p-4 text-error">
          <p className="text-sm font-body">
            {error instanceof ApiError ? error.error.message : 'The request failed.'}
          </p>
          {error instanceof ApiError && (
            <p className="mt-1 text-[10px] font-label uppercase tracking-widest">{error.error.code}</p>
          )}
        </div>
      )}

      {preview.data && <PlanPreview plan={preview.data} />}
    </WorkbenchShell>
  );
}
