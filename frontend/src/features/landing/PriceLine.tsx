import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { motion, useTransform, type MotionValue } from 'framer-motion';
import { SignedValue } from '../../components/ui';
import { DATES, LOST_DAY, SPY_CLOSES } from './exampleRun';
import { CHANGE, INSTANT } from './motion';

const LAST = DATES.length - 1;
const TICKS = [-0.04, 0, 0.04, 0.08];
/** Everything that moves with the line uses its timing. */
const MOVES = 'transition-[top,opacity] duration-[620ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none';

const change = (closes: number[]) => closes.map((c) => c / closes[0] - 1);
const spy = change(SPY_CLOSES);
const tickLabel = (t: number) => `${t > 0 ? '+' : '−'}${Math.abs(t * 100).toFixed(0)}%`;

/** The example's price against SPY. Hover, touch or the arrow keys read one day. */
export default function PriceLine({
  closes,
  drawn,
  still,
}: {
  closes: (number | null)[];
  /** How much of the line shows, 0 to 1. */
  drawn: MotionValue<number>;
  still: boolean;
}) {
  const [at, setAt] = useState<number | null>(null);
  const lost = closes[LOST_DAY] === null;
  // The lost day keeps a place on the path, so the line can part there instead of jumping.
  const placed = closes.map((c, i) => c ?? (closes[i - 1]! + closes[i + 1]!) / 2);
  const main = change(placed);

  const lo = Math.min(...main, ...spy) - 0.008;
  const hi = Math.max(...main, ...spy) + 0.008;
  const x = (i: number) => (i / LAST) * 100;
  const y = (v: number) => ((hi - v) / (hi - lo)) * 100;
  const point = (values: number[], i: number) => `${x(i).toFixed(2)} ${y(values[i]).toFixed(2)}`;
  const points = (values: number[], from: number, to: number) =>
    values.slice(from, to + 1).map((_, i) => point(values, from + i)).join('L');
  // Two halves that meet on the lost day, or stop a day short of it. Always the same number of
  // points, so one state can bend into another.
  const line =
    `M${points(main, 0, LOST_DAY - 1)}L${point(main, lost ? LOST_DAY - 1 : LOST_DAY)}` +
    `M${point(main, lost ? LOST_DAY + 1 : LOST_DAY)}L${points(main, LOST_DAY + 1, LAST)}`;

  const clipPath = useTransform(drawn, (p) => `inset(-10% ${(1 - p) * 100}% -10% 0)`);
  const ends = useTransform(drawn, (p) => (p > 0.98 ? 1 : 0));

  const day = at ?? LAST;
  const close = closes[day];
  const price = close === null ? null : `$${close.toFixed(2)}`;

  const readPointer = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - box.left) / box.width) * LAST);
    setAt(Math.max(0, Math.min(LAST, i)));
  };
  const readKey = (e: KeyboardEvent) => {
    const to = { ArrowLeft: day - 1, ArrowRight: day + 1, Home: 0, End: LAST }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setAt(Math.max(0, Math.min(LAST, to)));
  };

  return (
    <>
      <p className="flex items-baseline gap-3.5 px-4 pt-3.5 font-label text-[15px] text-on-surface-variant tabular-nums lg:px-7 lg:pt-[22px]">
        <span>{DATES[day]}</span>
        <b className="text-[22px] tracking-tight text-on-surface">{price ?? 'No price'}</b>
        {day === 0 && <span>Start</span>}
        {day > 0 && close !== null && (
          <SignedValue value={main[day]} formatted={`${(main[day] * 100).toFixed(2)}%`} />
        )}
      </p>
      <div className="mx-4 mt-2 mb-2.5 flex min-h-0 flex-1 flex-col pr-12 font-label text-xs text-on-surface-variant lg:mx-7 lg:mt-3.5 lg:mb-[18px] lg:pr-14">
        <div
          role="slider"
          tabIndex={0}
          aria-label="Price on each day"
          aria-valuemin={0}
          aria-valuemax={LAST}
          aria-valuenow={day}
          aria-valuetext={`${DATES[day]}, ${price ?? 'no price'}`}
          onPointerMove={readPointer}
          onPointerDown={readPointer}
          onPointerLeave={() => setAt(null)}
          onBlur={() => setAt(null)}
          onKeyDown={readKey}
          className="relative min-h-0 flex-1 cursor-crosshair touch-pan-y outline-offset-[6px] focus-visible:outline focus-visible:outline-primary"
        >
          {TICKS.map((t) => (
            <div
              key={t}
              aria-hidden="true"
              style={{ top: `${y(t)}%`, opacity: t > lo && t < hi ? 1 : 0 }}
              className={`absolute inset-x-0 border-t ${t === 0 ? 'border-outline-variant' : 'border-surface-container-highest'} ${MOVES}`}
            >
              {t !== 0 && <span className="absolute bottom-0.5 left-0">{tickLabel(t)}</span>}
            </div>
          ))}
          <motion.svg
            aria-hidden="true"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            style={{ clipPath }}
            className="absolute inset-0 size-full overflow-visible"
          >
            <motion.path
              initial={false}
              animate={{ d: `M${points(spy, 0, LAST)}` }}
              transition={still ? INSTANT : CHANGE}
              vectorEffect="non-scaling-stroke"
              strokeWidth="1.25"
              strokeDasharray="5 5"
              className="fill-none stroke-outline"
            />
            <motion.path
              initial={false}
              animate={{ d: line }}
              transition={still ? INSTANT : CHANGE}
              vectorEffect="non-scaling-stroke"
              strokeWidth="2.25"
              strokeLinejoin="round"
              className="fill-none stroke-on-surface"
            />
          </motion.svg>

          <div
            aria-hidden="true"
            style={{ left: `${x(LOST_DAY)}%` }}
            className={`absolute inset-y-0 border-l border-dashed border-sev-block ${MOVES} ${lost ? 'opacity-100' : 'opacity-0'}`}
          >
            <span className="absolute -top-1 left-0 -translate-x-1/2 bg-surface-container-low px-1.5 leading-4 whitespace-nowrap text-sev-block">
              Dec 18 never arrived
            </span>
          </div>

          <motion.div aria-hidden="true" style={{ opacity: ends }}>
            <i style={{ top: `${y(main[LAST])}%` }} className={`absolute -right-1 size-[7px] -translate-y-1/2 bg-on-surface ${MOVES}`} />
            <b style={{ top: `${y(main[LAST])}%` }} className={`absolute left-full ml-3 -translate-y-1/2 text-on-surface ${MOVES}`}>
              HLDN
            </b>
            <span style={{ top: `${y(spy[LAST])}%` }} className={`absolute left-full ml-3 -translate-y-1/2 ${MOVES}`}>
              SPY
            </span>
          </motion.div>

          {at !== null && (
            <div aria-hidden="true" style={{ left: `${x(at)}%` }} className="pointer-events-none absolute inset-y-0 border-l border-outline">
              {close !== null && (
                <i
                  style={{ top: `${y(main[at])}%` }}
                  className="absolute -left-px size-2.5 -translate-1/2 border-2 border-on-surface bg-background"
                />
              )}
            </div>
          )}
        </div>
        <div aria-hidden="true" className="flex justify-between pt-2">
          <span>{DATES[0]}</span>
          <span>{DATES[LAST]}</span>
        </div>
      </div>
    </>
  );
}
