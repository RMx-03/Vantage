import type { ResearchRun } from '../../../types/research';

/** The title of the reasons: the status they are behind, so "result" is not read as the price move. */
export function whyTitle({ research_status: status }: ResearchRun): string {
  if (!status) return 'Why this status?';
  const words = status.replace(/_/g, ' ');
  return `Why “${words[0].toUpperCase()}${words.slice(1)}”?`;
}
