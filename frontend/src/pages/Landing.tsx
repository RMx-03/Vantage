import { useState } from 'react';
import { useMotionValueEvent, useScroll } from 'framer-motion';
import { Link } from 'react-router-dom';
import { Logo, StatusChip } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import DraftCheck from '../features/landing/DraftCheck';
import ReportStory from '../features/landing/ReportStory';
import type { ResearchStatus } from '../types/research';

const REPOSITORY = 'https://github.com/RMx-03/Vantage';
const WALKTHROUGH = `${REPOSITORY}/blob/main/docs/media/vantage-product-walkthrough.mp4`;

const FOCUS = 'focus-visible:outline focus-visible:outline-offset-3 focus-visible:outline-primary';
const WIDTH = 'mx-auto max-w-[1264px] px-4 sm:px-8';
const SECTION = `${WIDTH} pt-[clamp(104px,13vw,184px)]`;
const SPLIT = `${SECTION} grid items-start gap-x-[88px] gap-y-10 lg:grid-cols-[5fr_7fr]`;
const H2 = 'font-headline font-extrabold tracking-[-0.042em] text-balance text-primary';
const SECTION_H2 = `${H2} text-[clamp(29px,3.3vw,46px)] leading-[1.08]`;
const COPY = 'mt-[18px] max-w-[46ch] text-[17px] leading-relaxed text-on-surface-variant';
const NAV_LINK = `py-4 whitespace-nowrap font-label text-xs tracking-[0.06em] uppercase text-on-surface-variant transition-colors duration-150 hover:text-on-surface ${FOCUS}`;

const SOURCES: { input: string; from: string; status?: ResearchStatus; result: string }[] = [
  {
    input: 'Daily closing prices',
    from: 'Alpaca',
    status: 'insufficient_data',
    result: 'Without all 21 prices the 20-day figures stay empty and the AI is not called.',
  },
  {
    input: 'News',
    from: 'Alpaca, Finnhub',
    status: 'review',
    result: 'Every figure stays. The AI is not called, as it has nothing to read.',
  },
  {
    input: 'Filings and annual figures',
    from: 'SEC EDGAR',
    status: 'review',
    result: 'Those figures stay empty. The rest of the report is unchanged.',
  },
  {
    input: 'Interest rates and the VIX',
    from: 'FRED',
    result: 'The status stays as it is, and the gap is listed in the report.',
  },
  {
    input: 'A second set of prices',
    from: 'Tiingo',
    result: 'The status stays as it is. If both sets arrive and differ by more than 1%, it becomes Review.',
  },
];

const LIMITS = [
  'tell you what to do with a stock',
  'predict a price',
  'place a trade',
  'show live prices',
  'cover markets outside the US',
];

/** The page's one action: an account for a visitor, the app for someone signed in. */
function MainButton({ small = false }: { small?: boolean }) {
  const { user } = useAuth();
  return (
    <Link
      to={user ? '/app' : '/auth'}
      state={user ? undefined : { mode: 'register' }}
      className={`inline-flex items-center justify-center bg-primary font-label font-bold tracking-widest whitespace-nowrap uppercase text-background transition-[background-color,scale] duration-150 hover:bg-on-surface active:scale-[0.98] ${FOCUS} ${
        small ? 'min-h-9 px-3.5 text-[11px]' : 'min-h-12 px-[22px] text-xs max-sm:w-full'
      }`}
    >
      {user ? 'Open Vantage' : 'Create account'}
    </Link>
  );
}

function Actions() {
  return (
    <div className="mt-[30px] flex flex-wrap items-center gap-x-6 gap-y-3">
      <MainButton />
      <a
        href={WALKTHROUGH}
        className={`inline-flex min-h-12 items-center gap-2 font-label text-[15px] text-on-surface-variant transition-colors duration-150 hover:text-on-surface max-sm:w-full max-sm:justify-center ${FOCUS}`}
      >
        <span aria-hidden="true" className="material-symbols-outlined text-[22px] text-primary">play_arrow</span>
        <span className="border-b border-outline-variant pb-[3px]">Watch the walkthrough</span>
      </a>
    </div>
  );
}

function Header() {
  const { user } = useAuth();
  const { scrollY } = useScroll();
  const [moved, setMoved] = useState(false);
  useMotionValueEvent(scrollY, 'change', (y) => setMoved(y > 8));
  return (
    <header
      className={`sticky top-0 z-20 border-b bg-background transition-colors duration-200 ${
        moved ? 'border-outline-variant/35' : 'border-transparent'
      }`}
    >
      <div className={`${WIDTH} flex h-[60px] items-center gap-4 sm:gap-7 lg:h-16`}>
        <a href="#top" aria-label="Vantage, top of page" className={FOCUS}>
          <Logo className="text-[17px]" />
        </a>
        <nav aria-label="Page" className="flex gap-6 max-md:hidden">
          <a href="#prices" className={NAV_LINK}>How it works</a>
          <a href="#limits" className={NAV_LINK}>Limits</a>
        </nav>
        <span className="ml-auto" />
        {!user && <Link to="/auth" className={NAV_LINK}>Sign in</Link>}
        <MainButton small />
      </div>
    </header>
  );
}

export default function Landing() {
  const { user } = useAuth();
  return (
    // index.css lets the document itself scroll while this page is on screen.
    <div id="top" data-document-scroll className="dark bg-background font-body text-on-surface antialiased selection:bg-primary selection:text-on-primary">
      <Header />
      <main>
        <ReportStory>
          <h1 className="max-w-[12ch] font-headline text-[clamp(44px,7vw,68px)] lg:text-[4.6vw] xl:text-[68px] leading-none font-extrabold tracking-[-0.05em] text-balance text-primary">
            End-of-day stock research you can check.
          </h1>
          <p className="mt-7 max-w-[48ch] text-[clamp(17px,1.4vw,19px)] leading-relaxed text-on-surface-variant">
            Enter a US ticker. Vantage collects the data, works out the figures in code, and marks anything missing.
          </p>
          <Actions />
        </ReportStory>

        <section className={SPLIT}>
          <div>
            <h2 className={SECTION_H2}>The AI reads the news. It never does the sums.</h2>
            <p className={COPY}>
              Ordinary code works out every figure. Each AI draft is checked against fixed rules before you see it.
            </p>
          </div>
          <DraftCheck />
        </section>

        <section className={SPLIT}>
          <div>
            <h2 className={SECTION_H2}>When a source fails, the report says so.</h2>
            <p className={COPY}>Every missing input has a fixed result. Nothing is filled in by guesswork.</p>
          </div>
          <div className="border-b border-outline-variant [interpolate-size:allow-keywords]">
            {SOURCES.map(({ input, from, status, result }, i) => (
              <details
                key={input}
                name="source"
                open={i === 0}
                className="group border-t border-outline-variant details-content:h-0 details-content:overflow-clip details-content:transition-[height,content-visibility] details-content:transition-discrete details-content:duration-300 details-content:ease-[cubic-bezier(0.22,1,0.36,1)] open:details-content:h-auto motion-reduce:details-content:transition-none"
              >
                <summary className={`grid min-h-[72px] cursor-pointer list-none grid-cols-[1fr_auto_24px] items-center gap-3 text-[clamp(17px,1.5vw,20px)] font-bold tracking-tight sm:gap-5 [&::-webkit-details-marker]:hidden ${FOCUS}`}>
                  <span>{input}</span>
                  <span className="font-label text-sm font-normal tracking-normal text-on-surface-variant">{from}</span>
                  <span aria-hidden="true" className="material-symbols-outlined text-[22px] text-primary transition-transform duration-300 group-open:rotate-45 motion-reduce:transition-none">
                    add
                  </span>
                </summary>
                <div className="flex flex-wrap items-center gap-x-[18px] gap-y-3 pb-[26px] text-on-surface-variant">
                  {status && <StatusChip status={status} large />}
                  <span>{result}</span>
                </div>
              </details>
            ))}
          </div>
        </section>

        <section className={`${SECTION} grid items-end gap-x-[88px] gap-y-12 lg:grid-cols-[7fr_5fr]`}>
          <div>
            <h2 className={`${H2} text-[clamp(36px,5vw,68px)] leading-[1.08]`}>Run your first report.</h2>
            <p className={COPY}>
              {user ? 'Open Vantage and enter a ticker.' : 'Create an account, confirm your email address and enter a ticker.'}{' '}
              About 6,000 US-listed companies are covered.
            </p>
            <Actions />
          </div>
          <div id="limits" className="scroll-mt-[72px]">
            <p id="limits-title" className="font-bold text-on-surface-variant">Vantage does not</p>
            <ul aria-labelledby="limits-title" className="mt-3 grid gap-3">
              {LIMITS.map((limit) => (
                <li key={limit} className="flex items-center gap-3.5 text-on-surface-variant">
                  <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-primary">close</span>
                  {limit}
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <footer className="mt-[clamp(96px,11vw,150px)] border-t border-outline-variant/35">
        <div className={`${WIDTH} flex flex-wrap items-start justify-between gap-x-12 gap-y-4 py-8`}>
          <p className="max-w-[70ch] text-sm leading-relaxed text-on-surface-variant">
            Vantage is a research tool for US-listed stocks at end of day. It does not give investment advice. Halden
            Freight (HLDN) is an invented company. © 2027 Vantage
          </p>
          <nav aria-label="Footer" className="flex gap-6">
            <a href={REPOSITORY} className={NAV_LINK}>Source code</a>
            {!user && <Link to="/auth" className={NAV_LINK}>Sign in</Link>}
          </nav>
        </div>
      </footer>
    </div>
  );
}
