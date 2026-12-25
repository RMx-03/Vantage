import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { createExperiment } from '../../api/experiments';
import { ApiError } from '../../api/researchRuns';
import { useAuth } from '../../context/AuthContext';
import { readSession, writeSession } from '../../lib/sessionState';
import { WORKBENCH_DRAFT as DRAFT } from '../../lib/tabState';
import type { ExperimentSpec, Template } from '../../types/experiments';
import { isEmptyForm, readDraft } from './draft';
import ExperimentForm from './ExperimentForm';
import PlanPanel from './PlanPanel';
import WorkbenchShell from './WorkbenchShell';
import { EMPTY_FORM, buildSpec, type ExperimentForm as Form } from './specBuilder';
import { useExperimentPlan } from './useExperimentPlan';

/** One page per owner, so an account change under an open page starts from that owner's draft. */
export default function NewExperimentPage() {
  const ownerId = useAuth().user?.id ?? null;
  return <OwnerForm key={ownerId ?? 'signed-out'} ownerId={ownerId} />;
}

function OwnerForm({ ownerId }: { ownerId: string | null }) {
  // The draft outlives the page in this tab, so leaving and coming back keeps the user's input.
  const [form, setForm] = useState(() => readDraft(ownerId));
  // Failed tries to run since the form was last cleared. From the first one on, the fields show what is wrong.
  const [attempt, setAttempt] = useState(0);
  const [cleared, setCleared] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const navigate = useNavigate();
  const { state } = useLocation();
  const queryClient = useQueryClient();

  const start = useMutation({
    mutationFn: (spec: ExperimentSpec) => createExperiment(spec),
    onSuccess: () => {
      // Only this owner's draft: the result may land after another account signed in.
      if (readSession(DRAFT, ownerId) !== undefined) writeSession(DRAFT, ownerId, undefined);
      void queryClient.invalidateQueries({ queryKey: ['experiments', ownerId] });
    },
  });
  const plan = useExperimentPlan(ownerId, form);
  const built = buildSpec(form);
  const missing = built.ok ? {} : built.errors;
  const pristine = isEmptyForm(form);

  const change = (changes: Partial<Form>) => {
    setForm((prev) => ({ ...prev, ...changes }));
    setCleared(false);
    if (start.isError) start.reset();
  };
  // Each template has its own candidates: trying another one must not lose or mix them.
  const candidatesOf = useRef<Partial<Record<Template, string>>>({});
  const changeTemplate = (template: Template) => {
    candidatesOf.current[form.template] = form.candidates;
    change({ template, candidates: candidatesOf.current[template] ?? '' });
  };
  const clear = () => {
    setForm(EMPTY_FORM);
    candidatesOf.current = {};
    setAttempt(0);
    setCleared(true);
    start.reset();
    // The button disables itself; hand focus to the first field rather than lose it.
    formRef.current?.querySelector('textarea')?.focus();
  };
  // An empty form is no draft; only this owner's entry is removed.
  useEffect(() => {
    if (!pristine) writeSession(DRAFT, ownerId, form);
    else if (readSession(DRAFT, ownerId) !== undefined) writeSession(DRAFT, ownerId, undefined);
  }, [form, ownerId, pristine]);
  // A failed try takes the user to the first problem.
  useEffect(() => {
    if (attempt > 0) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [attempt]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (start.isPending) return;
    if (!built.ok) {
      setAttempt((n) => n + 1);
      return;
    }
    // Navigate from here, not from the hook's onSuccess: it is skipped once the user has left the
    // page. Replaced, so Back goes to the list and not to a spent form.
    start.mutate(built.spec, {
      onSuccess: (experiment) => navigate(`/app/workbench/${experiment.id}`, { replace: true, state }),
    });
  };

  const spoken = () => {
    if (cleared) return 'Form cleared';
    if (plan.error) return plan.error instanceof ApiError ? plan.error.error.message : 'The plan could not be made.';
    if (plan.plan && !plan.updating) return `Plan ready: ${plan.plan.sessions.toLocaleString('en-US')} sessions`;
    return '';
  };

  return (
    <WorkbenchShell current="New experiment">
      <h1 className="sr-only">New experiment</h1>
      <div className="@container">
        <form
          ref={formRef}
          onSubmit={submit}
          noValidate
          className="grid gap-3 @4xl:grid-cols-[minmax(0,1fr)_20rem] @6xl:grid-cols-[minmax(0,1fr)_22.5rem]"
        >
          <ExperimentForm
            value={form}
            errors={attempt > 0 ? missing : {}}
            onChange={change}
            onTemplate={changeTemplate}
            ownerId={ownerId}
          />
          <PlanPanel
            state={plan}
            missing={missing}
            attempt={attempt}
            startError={start.error}
            submitting={start.isPending || start.isSuccess}
            onClear={clear}
            canClear={!pristine || attempt > 0 || start.isError}
          />
        </form>
      </div>
      <p role="status" className="sr-only">
        {spoken()}
      </p>
    </WorkbenchShell>
  );
}
