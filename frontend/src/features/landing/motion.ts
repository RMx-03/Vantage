import type { Transition } from 'framer-motion';

/** The app's easing curve. `CHANGE` is how long the report takes to become a different one. */
export const EASE = [0.22, 1, 0.36, 1] as const;
export const CHANGE: Transition = { duration: 0.62, ease: EASE };
export const INSTANT: Transition = { duration: 0 };
