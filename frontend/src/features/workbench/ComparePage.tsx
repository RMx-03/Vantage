import { useQueries } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getExperiment } from '../../api/experiments';
import { FigureTable, LineChart, MicroLabel } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { SURVIVORSHIP_LABEL, type Experiment } from '../../types/experiments';
import { formatUtcDate } from '../research/dateFormatters';
import ReportPanel from '../research/report/ReportPanel';
import { useFitsViewport } from '../research/report/useFitsViewport';
import MetricsTable from './MetricsTable';
import WorkbenchShell from './WorkbenchShell';
import { describeStrategy, num } from './format';

/** The heading row brings its own space above. */
const TABLE_BODY = 'px-3 pb-2';

const ASSUMPTIONS: [string, (e: Experiment) => string][] = [
  ['Research status', (e) => e.research_status ?? e.status],
  [
    'Findings',
    (e) =>
      !e.result ? '—' : e.result.findings.map((f) => f.message).join(' ') || 'None',
  ],
  ['Template', (e) => describeStrategy(e.spec.strategy)],
  ['Symbols', (e) => e.spec.symbols.join(', ')],
  ['Benchmark', (e) => e.spec.benchmark ?? 'SPY'],
  ['Period', (e) => `${formatUtcDate(e.spec.start)} → ${e.spec.end ? formatUtcDate(e.spec.end) : 'latest'}`],
  ['Cost per side', (e) => `${e.spec.cost_bps ?? 10} bps`],
  ['Candidates', (e) => String(e.spec.candidates?.length ?? 0)],
  ['Engine', (e) => e.result?.engine_version ?? e.versions.engine ?? '—'],
];

/** Each experiment's net value rebased to 100, aligned on the union of dates. */
function rebased(experiments: Experiment[]) {
  const dates = [...new Set(experiments.flatMap((e) => e.result?.series?.dates ?? []))].sort();
  const series = experiments.map((e, i) => {
    const s = e.result?.series;
    const byDate = new Map<string, number>();
    if (s && s.nav.length > 0) s.dates.forEach((d, j) => byDate.set(d, (s.nav[j] / s.nav[0]) * 100));
    return { name: `Experiment ${i + 1}`, values: dates.map((d) => byDate.get(d) ?? null) };
  });
  return { dates, series };
}

export default function ComparePage() {
  const [params] = useSearchParams();
  const ownerId = useAuth().user?.id ?? null;
  const ids = [...new Set((params.get('ids') ?? '').split(',').filter(Boolean))];
  const valid = ids.length >= 2 && ids.length <= 4;
  const queries = useQueries({
    queries: (valid ? ids : []).map((id) => ({
      queryKey: ['experiment', ownerId, id],
      queryFn: () => getExperiment(id),
    })),
  });

  const fits = useFitsViewport();
  const shell = (body: ReactNode, fit = false) => (
    // The picks go back with it, ready to change.
    <WorkbenchShell current="Compare" pick={ids.join(',')} fit={fit}>
      <h1 className="sr-only">Compare experiments</h1>
      <p className="shrink-0 font-label text-[11px] text-on-surface-variant">{SURVIVORSHIP_LABEL}</p>
      {body}
    </WorkbenchShell>
  );

  if (!valid) return shell(<p className="text-sm font-body">Choose 2 to 4 experiments to compare.</p>);
  if (queries.some((q) => q.isError))
    return shell(<p role="alert" className="text-sm text-error font-body">One of the experiments could not be loaded.</p>);
  const experiments = queries.map((q) => q.data).filter((e): e is Experiment => Boolean(e));
  if (experiments.length < ids.length) return shell(<MicroLabel>Loading…</MicroLabel>);

  const names = experiments.map((_, i) => `Experiment ${i + 1}`);
  const chart = rebased(experiments);
  const question = (e: Experiment) => e.spec.question;
  const compared = [['Question', question] as const, ...ASSUMPTIONS].map(([label, value]) => ({
    label,
    value,
    differs: new Set(experiments.map(value)).size > 1,
  }));
  // The question names each column, so it leads; then whatever sets the experiments apart.
  const rank = (row: (typeof compared)[number]) => (row.value === question ? 0 : row.differs ? 1 : 2);
  const rows = compared.sort((a, b) => rank(a) - rank(b));
  const box = (table: ReactNode) => (fits ? table : <div className="overflow-x-auto">{table}</div>);

  return shell(
    <>
      <div className={fits ? 'flex-1 min-h-0 grid grid-cols-2 grid-rows-[minmax(0,1fr)] gap-3' : 'flex flex-col gap-3'}>
        <ReportPanel title="Value rebased to 100" fit={fits}>
          <LineChart title="Value rebased to 100" dates={chart.dates} series={chart.series} format={(n) => num(n, 1)} fill={fits} />
        </ReportPanel>
        <ReportPanel title="Metrics" fit={fits} bodyClassName={TABLE_BODY}>
          {box(<MetricsTable columns={experiments.map((e, i) => ({ name: names[i], metrics: e.result?.metrics }))} />)}
        </ReportPanel>
      </div>
      <ReportPanel title="Assumptions" aux="Differences first" fit={fits} bodyClassName={TABLE_BODY} className={fits ? 'shrink-0 max-h-[45%]' : ''}>
        {box(
          <FigureTable
            caption="Assumptions"
            head={['Assumption', ...names]}
            text={names.length + 1}
            rows={rows.map(({ label, value, differs }) => [
              <>
                {label}
                {differs && <MicroLabel className="ml-2 text-primary">differs</MicroLabel>}
              </>,
              ...experiments.map((e) =>
                value === question ? (
                  <Link to={`/app/workbench/${e.id}`} className="font-body underline [overflow-wrap:anywhere]">
                    {e.spec.question}
                  </Link>
                ) : (
                  value(e)
                ),
              ),
            ])}
          />,
        )}
      </ReportPanel>
    </>,
    fits,
  );
}
