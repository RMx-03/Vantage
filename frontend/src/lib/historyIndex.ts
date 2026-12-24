/**
 * How many entries this tab's history holds before the one on screen.
 *
 * shortcut: React Router keeps the count in `history.state.idx`; recheck on a major upgrade.
 */
export const historyIndex = (): number => (window.history.state as { idx?: number } | null)?.idx ?? 0;
