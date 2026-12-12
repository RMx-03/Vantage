import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { createExperiment, planExperiment } from '../../api/experiments';
import { ApiError } from '../../api/researchRuns';
import { useAuth } from '../../context/AuthContext';
import { readSession, writeSession } from '../../lib/sessionState';
import { SURVIVORSHIP_LABEL, type ExperimentSpec } from '../../types/experiments';
import ExperimentForm from './ExperimentForm';
import ExperimentHistory from './ExperimentHistory';
import PlanPreview from './PlanPreview';
import { EMPTY_FORM, buildSpec, type ExperimentForm as Form, type FormErrors, type FormField } from './specBuilder';

const DRAFT = 'workbench-draft';

/** The tab's saved draft over the empty form; anything but a string field is ignored. */
function readDraft(ownerId: string | null): Form {
  const saved = readSession<Record<string, unknown>>(DRAFT, ownerId) ?? {};
  const form = { ...EMPTY_FORM };
  for (const k of Object.keys(EMPTY_FORM) as FormField[]) {
    if (typeof saved[k] === 'string') (form as Record<FormField, string>)[k] = saved[k];
  }
  return form;
}

export default function WorkbenchPage() {
  const ownerId = useAuth().user?.id ?? null;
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
      writeSession(DRAFT, ownerId, undefined);
      void queryClient.invalidateQueries({ queryKey: ['experiments', ownerId] });
      navigate(`/app/workbench/${experiment.id}`);
    },
  });

  const change = (field: FormField, value: string) => {
    const next = { ...form, [field]: value };
    setForm(next);
    writeSession(DRAFT, ownerId, next);
    preview.reset();
  };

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
      />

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
