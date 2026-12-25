import { readSession } from '../../lib/sessionState';
import { WORKBENCH_DRAFT } from '../../lib/tabState';
import { TEMPLATE_LABELS } from '../../types/experiments';
import { EMPTY_FORM, type ExperimentForm, type FormField } from './specBuilder';

/** Values a select can show; a draft from an older build may hold one it no longer has. */
const CHOICES: Partial<Record<FormField, readonly string[]>> = {
  template: Object.keys(TEMPLATE_LABELS),
  lookback: ['126', '252'],
};

/** The tab's saved draft over the empty form, keeping only values the form can show. */
export function readDraft(ownerId: string | null): ExperimentForm {
  const saved = readSession<Record<string, unknown>>(WORKBENCH_DRAFT, ownerId) ?? {};
  const form = { ...EMPTY_FORM };
  for (const k of Object.keys(EMPTY_FORM) as FormField[]) {
    const v = saved[k];
    if (typeof v === 'string' && (CHOICES[k]?.includes(v) ?? true)) (form as Record<FormField, string>)[k] = v;
  }
  // A hold has no candidates to show; an older form could leave some behind.
  if (form.template === 'buy_and_hold') form.candidates = '';
  return form;
}

export const isEmptyForm = (form: ExperimentForm): boolean =>
  (Object.keys(EMPTY_FORM) as FormField[]).every((k) => form[k] === EMPTY_FORM[k]);

/** Whether forgetting the draft would discard input the Workbench would show. */
export const hasWorkbenchDraft = (ownerId: string | null): boolean => !isEmptyForm(readDraft(ownerId));
