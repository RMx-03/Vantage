import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useInView, useReducedMotion } from 'framer-motion';

// Each discarded draft breaks a rule the real check has (backend/app/providers/llm.py).
const DRAFTS: { kept?: boolean; text: (mark: (words: string) => ReactNode) => ReactNode; why: string }[] = [
  {
    kept: true,
    text: () => 'Coverage centred on a new sorting yard and a change in the head of operations.',
    why: 'It describes what was published and cites it.',
  },
  {
    text: (mark) => <>Revenue rose {mark('12 percent')} after the yard opened.</>,
    why: 'Figures come from the calculations, never from the AI.',
  },
  {
    text: (mark) => <>The shares are {mark('set to recover')} next quarter.</>,
    why: 'It predicts a price.',
  },
  {
    text: (mark) => <>{mark('A union statement')} suggests the delays are ending.</>,
    why: 'That source is not in the run.',
  },
];

/** Four AI drafts, checked one after another once they are in view. */
export default function DraftCheck() {
  const list = useRef<HTMLUListElement>(null);
  const seen = useInView(list, { once: true, amount: 0.35 });
  const still = useReducedMotion();
  const [checked, setChecked] = useState(0);
  const done = still ? DRAFTS.length : checked;

  useEffect(() => {
    if (!seen || done === DRAFTS.length) return;
    const timer = window.setTimeout(() => setChecked(done + 1), 500);
    return () => window.clearTimeout(timer);
  }, [seen, done]);

  return (
    <ul ref={list} className="border-b border-outline-variant">
      {DRAFTS.map(({ kept, text, why }, i) => {
        const judged = i < done;
        const discarded = judged && !kept;
        const tone = !judged ? 'bg-outline' : kept ? 'bg-q-fresh' : 'bg-sev-block';
        return (
          <li key={why} className="grid gap-x-7 gap-y-1.5 border-t border-outline-variant py-5 sm:grid-cols-[132px_1fr] sm:py-[26px]">
            <span className="flex items-center gap-2.5 font-label text-sm leading-[30px] text-on-surface-variant">
              <i
                aria-hidden="true"
                className={`size-2 transition-colors duration-[250ms] ${tone} ${seen && i === done ? 'animate-pulse' : ''}`}
              />
              {!judged ? 'Checking' : kept ? 'Kept' : 'Discarded'}
            </span>
            <p
              className={`text-[clamp(18px,1.6vw,21px)] leading-[1.45] tracking-tight transition-colors duration-[350ms] ${
                discarded ? 'text-on-surface-variant' : ''
              }`}
            >
              {text((words) => (
                <mark
                  className={`border-b-2 bg-transparent transition-colors duration-[350ms] ${
                    discarded ? 'border-sev-block text-on-surface' : 'border-transparent text-inherit'
                  }`}
                >
                  {words}
                </mark>
              ))}
            </p>
            <small
              className={`text-[15px] text-on-surface-variant transition-opacity duration-[350ms] sm:col-start-2 ${judged ? '' : 'opacity-0'}`}
            >
              {why}
            </small>
          </li>
        );
      })}
    </ul>
  );
}
