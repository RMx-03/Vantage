import { useEffect, useRef, useState, type ReactNode } from 'react';
import { animate, motion, useInView, useMotionValue, useReducedMotion } from 'framer-motion';
import { SignedValue, StatusChip } from '../../components/ui';
import { exampleRun, FAULTS, type Fault, type Figures } from './exampleRun';
import { CHANGE, EASE } from './motion';
import PriceLine from './PriceLine';

const STEPS = [
  {
    id: 'prices',
    name: 'Prices',
    title: 'Start with 21 closing prices.',
    text: 'Vantage reads each US trading day after it closes, and can check the prices against a second source.',
  },
  {
    id: 'figures',
    name: 'Figures',
    title: 'Work out the figures in code.',
    text: 'Returns, volatility and the deepest fall come from fixed calculations. The AI has no part in them.',
  },
  {
    id: 'ai-reading',
    name: 'AI reading',
    title: 'Let the AI read the news.',
    text: 'It summarises what was published and links each point to its source. Select a phrase to see which.',
  },
  {
    id: 'checks',
    name: 'Checks',
    title: 'Let five checks set the status.',
    text: 'The status describes the data behind the report. It is not a view on the company.',
  },
  {
    id: 'lost-price',
    name: 'A lost price',
    title: 'Now take one price away.',
    text: 'The 20-day figures go blank instead of being guessed, and the status changes. Try the other faults too.',
  },
  {
    id: 'receipt',
    name: 'Receipt',
    title: 'Keep the receipt.',
    text: 'The data and the version of every rule are stored with the run. Open it later and nothing has moved.',
  },
] as const;
/** Above the first step: the opening, beside the whole report. */
const OPENING = -1;
const [PRICES, FIGURES, AI_READING, CHECKS, LOST_PRICE, RECEIPT] = STEPS.map((_, i) => i);

const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

/** The step being read, and the input broken at the lost-price step. */
function useStory() {
  const [step, setStep] = useState(OPENING);
  const [fault, setFault] = useState<Fault>('gap');
  const current = useRef(OPENING);

  useEffect(() => {
    const follow = () => {
      const tops = STEPS.map(({ id }) => document.getElementById(id)!.getBoundingClientRect().top);
      // A step starts once its heading is well into view; on a phone the report covers the top half.
      const line = window.innerHeight * (window.innerWidth >= 1024 ? 0.62 : 0.8);
      const next = tops.findLastIndex((top) => top < line);
      // Each visit to the step starts with the lost price it talks about.
      if (current.current === LOST_PRICE && next !== LOST_PRICE) setFault('gap');
      current.current = next;
      setStep(next);
    };
    follow();
    window.addEventListener('scroll', follow, { passive: true });
    window.addEventListener('resize', follow);
    return () => {
      window.removeEventListener('scroll', follow);
      window.removeEventListener('resize', follow);
    };
  }, []);

  return { step, fault, setFault };
}

/** One view of the report. Only the current one can be seen or reached. */
function Scene({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <div
      data-scene
      inert={!on}
      className={`absolute inset-0 flex flex-col transition-[opacity,translate,visibility] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
        on ? 'delay-100 duration-[450ms]' : 'invisible translate-y-[18px] opacity-0 duration-[250ms]'
      }`}
    >
      {children}
    </div>
  );
}

/** A figure that rolls to its new value. A lost one is replaced, not rolled. */
function Figure({ name, value, signed, still }: { name: string; value: number | null; signed?: boolean; still: boolean }) {
  const [shown, setShown] = useState(value ?? 0);
  const last = useRef(shown);
  useEffect(() => {
    if (value === null) return;
    const roll = animate(last.current, value, {
      ...(still ? { duration: 0 } : CHANGE),
      onUpdate: (v) => {
        last.current = v;
        setShown(v);
      },
    });
    return () => roll.stop();
  }, [value, still]);

  return (
    <div className="border-l border-outline-variant/35 px-2 py-2.5 first:border-l-0 sm:px-3 lg:px-4 lg:py-[18px] xl:px-5 xl:first:pl-7">
      <dt className="text-[11px] whitespace-nowrap text-on-surface-variant sm:text-sm">{name}</dt>
      <dd className="mt-1 font-label text-[13px] leading-tight font-bold tracking-tight whitespace-nowrap tabular-nums sm:text-xl xl:text-2xl [&_[aria-hidden]]:align-[0.14em] [&_[aria-hidden]]:text-[0.62em]">
        {value === null ? (
          <span className="text-xs font-normal tracking-normal text-on-surface-variant sm:text-base">Unavailable</span>
        ) : signed ? (
          <SignedValue value={shown} formatted={pct(shown)} />
        ) : (
          pct(shown)
        )}
      </dd>
    </div>
  );
}

function FigureRow({ figures, open, still }: { figures: Figures; open: boolean; still: boolean }) {
  return (
    <div
      className={`grid transition-[grid-template-rows,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
        open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr] opacity-0'
      }`}
    >
      <dl aria-hidden={!open} className="grid min-h-0 grid-cols-4 overflow-hidden border-t border-outline-variant/35">
        <Figure name="1 day" value={figures.day} signed still={still} />
        <Figure name="20 days" value={figures.twentyDays} signed still={still} />
        <Figure name="Volatility" value={figures.volatility} still={still} />
        <Figure name="Deepest fall" value={figures.deepestFall} signed still={still} />
      </dl>
    </div>
  );
}

const SOURCES = [
  { icon: 'newspaper', colour: 'text-ev-news', title: 'Halden Freight opens a second sorting yard in Ohio', date: 'Dec 31' },
  { icon: 'newspaper', colour: 'text-ev-news', title: 'Halden Freight names a new head of operations', date: 'Dec 31' },
  { icon: 'description', colour: 'text-ev-filing', title: 'Form 8-K confirms the appointment', date: 'Dec 29' },
];

function AiReading() {
  const [cited, setCited] = useState<number | null>(null);
  const light = (i: number) => ({ onPointerEnter: () => setCited(i), onPointerLeave: () => setCited(null) });
  // A span, not a button: a button cannot break across two lines.
  const cite = (i: number, phrase: string) => (
    <span
      role="button"
      tabIndex={0}
      aria-describedby={`source-${i}`}
      onFocus={() => setCited(i)}
      onBlur={() => setCited(null)}
      {...light(i)}
      className={`cursor-pointer border-b transition-colors duration-150 focus-visible:outline focus-visible:outline-offset-2 focus-visible:outline-primary ${
        cited === i ? 'border-on-surface bg-surface-bright' : 'border-outline'
      }`}
    >
      {phrase}
    </span>
  );
  return (
    <div className="grid grid-cols-1 gap-4 px-4 py-[18px] lg:gap-8 lg:px-7 lg:py-9">
      <blockquote className="max-w-[42ch] text-[17px] leading-normal tracking-tight sm:text-[23px]">
        Coverage centred on operations: {cite(0, 'a new sorting yard')} and{' '}
        {cite(1, 'a change in the head of operations')}. {cite(2, 'A current report')} confirms the appointment.
      </blockquote>
      <ul className="grid gap-1.5 lg:gap-2">
        {SOURCES.map(({ icon, colour, title, date }, i) => (
          <li
            key={title}
            id={`source-${i}`}
            {...light(i)}
            className={`flex items-center gap-3 border px-2.5 py-[7px] text-[13px] transition-colors duration-150 lg:px-3.5 lg:py-[13px] lg:text-[15px] ${
              cited === i ? 'border-outline bg-surface-container-highest' : 'border-outline-variant/35'
            }`}
          >
            <span aria-hidden="true" className={`material-symbols-outlined text-[18px] ${colour}`}>{icon}</span>
            <span className="min-w-0 flex-1 leading-snug">{title}</span>
            <time className="font-label text-[13px] text-on-surface-variant">{date}</time>
          </li>
        ))}
      </ul>
    </div>
  );
}

const CHECK_ROWS = [
  ['Price data', 'Needs all 21 closing prices', '21 of 21'],
  ['Volatility', 'Must stay under 40%', '21.58%'],
  ['Price sources', 'Two sources must agree within 1%', '0.02% apart'],
  ['News tone', 'Must not read as negative', 'Neutral'],
  ['Other data', 'News and filings must load', 'All loaded'],
];

const RECEIPT_ROWS = [
  ['Prices stored', 'Dec 2 to Dec 31, 2026'],
  ['Content hash', '7a1109c1bbf569bef9b976a1fe2312140d20166a171ded5b2397e50dd81911fe'],
  ['Calculations', 'eod-metrics-v5'],
  ['Status rules', 'research-policy-v4'],
];

/** The report stands beside the page's opening, then stays in view while six steps scroll past and change it. */
export default function ReportStory({ children }: { children?: ReactNode }) {
  const still = useReducedMotion() ?? false;
  const { step, fault, setFault } = useStory();
  const pinned = useRef<HTMLDivElement>(null);
  const seen = useInView(pinned, { once: true, amount: 0.35 });
  const drawn = useMotionValue(still ? 1 : 0);
  useEffect(() => {
    if (!seen) return;
    const draw = animate(drawn, 1, { duration: still ? 0 : 1.4, ease: 'easeInOut' });
    return () => draw.stop();
  }, [seen, still, drawn]);
  const run = exampleRun(step === LOST_PRICE ? fault : 'none');
  const chosen = exampleRun(fault);

  const breakInput = (id: Fault) => {
    setFault(id);
    // The buttons can still be on screen a little before or after their own step.
    if (step !== LOST_PRICE) document.getElementById(STEPS[LOST_PRICE].id)?.scrollIntoView();
  };

  return (
    <div className="mx-auto max-w-[1264px] px-4 sm:px-8 lg:grid lg:grid-cols-[4.4fr_7.6fr] lg:gap-x-[72px] lg:pt-8 xl:grid-cols-[5fr_7fr]">
      <section className="pt-14 pb-12 lg:min-h-[78vh] lg:pt-[11vh] lg:pb-0">{children}</section>

      {/* On a phone the report sticks under the header, unless the screen is too short to show both. */}
      <div
        ref={pinned}
        className="bg-background max-lg:-mx-4 max-lg:border-b max-lg:border-outline-variant/35 max-lg:px-4 max-lg:pb-3 max-lg:[@media(min-height:620px)]:sticky max-lg:[@media(min-height:620px)]:top-[61px] max-lg:[@media(min-height:620px)]:z-10 lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start"
      >
        <div role="group" aria-label="Example report" className="border border-outline-variant bg-surface-container-low">
          <div className="flex min-h-[50px] items-center gap-3 border-b border-outline-variant/35 px-4 py-2 lg:min-h-[68px] lg:px-7">
            <span className="sm:flex sm:items-center sm:gap-[18px]">
              <b className="block font-label text-xl leading-none tracking-tight sm:text-[26px]">HLDN</b>
              <span className="text-[11px] whitespace-nowrap text-on-surface-variant sm:hidden">An invented company</span>
              <span className="text-sm text-on-surface-variant max-sm:hidden">Halden Freight, an invented company</span>
            </span>
            <span className="ml-auto overflow-hidden">
              <motion.span
                key={run.status}
                initial={still ? false : { y: '70%', opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ duration: 0.26, ease: EASE }}
                className="block"
              >
                <StatusChip status={run.status} large />
              </motion.span>
            </span>
          </div>
          <div className="relative h-[330px] overflow-hidden lg:h-[min(520px,calc(100vh-260px))] lg:min-h-[360px]">
            <Scene on={step <= FIGURES || step === LOST_PRICE}>
              <PriceLine closes={run.closes} drawn={drawn} still={still} />
              <FigureRow figures={run.figures} open={step !== PRICES} still={still} />
            </Scene>
            <Scene on={step === AI_READING}>
              <AiReading />
            </Scene>
            <Scene on={step === CHECKS}>
              <ul className="grid h-full grid-rows-5">
                {CHECK_ROWS.map(([name, rule, found]) => (
                  <li key={name} className="flex items-center gap-4 border-t border-outline-variant/35 px-4 first:border-t-0 lg:px-7">
                    <i aria-hidden="true" className="size-2.5 shrink-0 bg-q-fresh" />
                    <span className="min-w-0 flex-1">
                      <strong className="block leading-snug">{name}</strong>
                      <span className="block text-[12.5px] text-on-surface-variant sm:text-sm">{rule}</span>
                    </span>
                    <span className="text-right font-label text-sm text-on-surface-variant sm:text-[15px]">
                      <span className="sr-only">Clear: </span>
                      {found}
                    </span>
                  </li>
                ))}
              </ul>
            </Scene>
            <Scene on={step === RECEIPT}>
              <dl className="grid gap-3.5 px-4 py-[18px] lg:gap-[26px] lg:px-7 lg:py-9">
                {RECEIPT_ROWS.map(([name, value]) => (
                  <div key={name}>
                    <dt className="text-sm text-on-surface-variant">{name}</dt>
                    <dd className="mt-1 font-label text-sm leading-snug break-all lg:text-lg">{value}</dd>
                  </div>
                ))}
              </dl>
            </Scene>
          </div>
        </div>
        <ol aria-label="Steps" className="mt-2.5 flex gap-1.5 lg:mt-4">
          {STEPS.map(({ id, name }, i) => (
            <li key={id} className="flex-1">
              <a
                href={`#${id}`}
                aria-current={i === step ? 'step' : undefined}
                className={`block border-t-2 font-label text-[13px] transition-colors duration-[250ms] hover:text-on-surface focus-visible:outline focus-visible:outline-offset-4 focus-visible:outline-primary max-lg:pb-1.5 lg:pt-2.5 ${
                  i === step ? 'border-primary text-on-surface' : 'border-surface-container-highest text-on-surface-variant'
                }`}
              >
                <span className="max-lg:sr-only">{name}</span>
              </a>
            </li>
          ))}
        </ol>
      </div>

      <div>
        {STEPS.map(({ id, title, text }, i) => (
          <article
            key={id}
            id={id}
            className="pt-9 max-lg:scroll-mt-5 max-lg:[@media(min-height:620px)]:min-h-[74vh] max-lg:[@media(min-height:620px)]:scroll-mt-[380px] max-lg:[@media(min-height:620px)]:last:min-h-[30vh] lg:min-h-[78vh] lg:scroll-mt-0 lg:pt-[13vh] lg:last:min-h-[86vh]"
          >
            <h2 className="max-w-[13ch] font-headline text-[clamp(29px,3.3vw,46px)] leading-[1.08] font-extrabold tracking-[-0.042em] text-balance text-primary">
              {title}
            </h2>
            <p className="mt-5 max-w-[46ch] text-lg leading-relaxed text-on-surface-variant">{text}</p>
            {i === LOST_PRICE && (
              <>
                <div role="group" aria-label="Break an input" className="mt-7 flex flex-wrap border border-outline-variant">
                  {FAULTS.map(({ id: f, name }) => (
                    <button
                      key={f}
                      type="button"
                      aria-pressed={f === fault}
                      onClick={() => breakInput(f)}
                      className="relative min-h-11 flex-[1_1_45%] cursor-pointer px-3 font-label text-sm whitespace-nowrap text-on-surface-variant transition-colors duration-150 hover:text-on-surface focus-visible:outline focus-visible:-outline-offset-4 focus-visible:outline-primary aria-pressed:text-on-surface"
                    >
                      {f === fault && (
                        <motion.span
                          layoutId="fault-mark"
                          transition={{ duration: still ? 0 : 0.32, ease: EASE }}
                          className="absolute inset-0 bg-surface-bright"
                        />
                      )}
                      <span className="relative">{name}</span>
                    </button>
                  ))}
                </div>
                <p role="status" className="mt-4 min-h-[52px] text-[17px] leading-normal text-on-surface-variant">
                  <span className="sr-only">{chosen.status.replace('_', ' ')}. </span>
                  {chosen.why}
                </p>
              </>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
