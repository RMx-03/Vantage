import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { createExperiment, planExperiment } from '../../api/experiments';
import { ApiError } from '../../api/researchRuns';
import { useAuth } from '../../context/AuthContext';
import { readSession, writeSession } from '../../lib/sessionState';
import { WORKBENCH_DRAFT as DRAFT } from '../../lib/tabState';
import { SURVIVORSHIP_LABEL, TEMPLATE_LABELS, type ExperimentSpec } from '../../types/experiments';
import ExperimentForm from './ExperimentForm';
import ExperimentHistory from './ExperimentHistory';
import PlanPreview from './PlanPreview';
import { EMPTY_FORM, buildSpec, type ExperimentForm as Form, type FormErrors, type FormField } from './specBuilder';


/** Values a select can show; a draft from an older build may hold one it no longer has. */
const CHOICES: Partial<Record<FormField, readonly string[]>> = {
  template: Object.keys(TEMPLATE_LABELS),
  lookback: ['126', '252'],
};

/** The tab's saved draft over the empty form, keeping only values the form can show. */
function readDraft(ownerId: string | null): Form {
  const saved = readSession<Record<string, unknown>>(DRAFT, ownerId) ?? {};
  const form = { ...EMPTY_FORM };
  for (const k of Object.keys(EMPTY_FORM) as FormField[]) {
    const v = saved[k];
    if (typeof v === 'string' && (CHOICES[k]?.includes(v) ?? true)) (form as Record<FormField, string>)[k] = v;
  }
  return form;
}

/** One page per owner, so an account change under an open page starts from that owner's draft. */
export default function WorkbenchPage() {
  const ownerId = useAuth().user?.id ?? null;
  return <OwnerWorkbench key={ownerId ?? 'signed-out'} ownerId={ownerId} />;
}

function OwnerWorkbench({ ownerId }: { ownerId: string | null }) {
  // The draft outlives the page in this tab, so leaving and coming back keeps the user's input.
  const [form, setForm] = useState(() => readDraft(ownerId));
  const [errors, setErrors] = useState<FormErrors>({});
  const [attempt, setAttempt] = useState(0);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const preview = useMutation({ mutationFn: (spec: ExperimentSpec) => planExperiment(spec) });
  const start = useMutation({
    mutationFn: (spec: ExperimentSpec) => createExperiment(spec),
    onSuccess: (experiment) => {
      // Only this owner's draft: the result may land after another account signed in.
      if (readSession(DRAFT, ownerId) !== undefined) writeSession(DRAFT, ownerId, undefined);
      void queryClient.invalidateQueries({ queryKey: ['experiments', ownerId] });
      navigate(`/app/workbench/${experiment.id}`);
    },
  });

  const [cleared, setCleared] = useState(false);
  const pristine = (Object.keys(EMPTY_FORM) as FormField[]).every((k) => form[k] === EMPTY_FORM[k]);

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
    if (spec) start.mutate(spec);
  };

  const error = start.error ?? preview.error;

  return (
    <div className="w-full max-w-5xl mx-auto px-4 md:px-6 flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-extrabold tracking-tighter text-primary">
          Research workbench
        </h1>
        <p className="text-sm text-on-surface-variant font-body">
          Simulate a fixed template on daily history to study how it behaved. Results describe
          the past only.
        </p>
        <p className="text-xs font-label uppercase tracking-widest text-outline">
          {SURVIVORSHIP_LABEL}
        </p>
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
        canClear={!pristine}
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

      <ExperimentHistory />
    </div>
  );
}
