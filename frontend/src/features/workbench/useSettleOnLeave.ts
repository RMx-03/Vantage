import { useEffect, useRef, type FocusEvent } from 'react';

/**
 * An `onBlur` that settles the text left in a box. When a press takes the focus away it waits for
 * the release: what settles can grow the page, and would move the pressed button from under the
 * pointer before its click.
 */
export function useSettleOnLeave(settle: () => void) {
  const pressed = useRef(false);
  useEffect(() => {
    const track = (e: MouseEvent) => {
      pressed.current = e.type === 'mousedown';
    };
    window.addEventListener('mousedown', track, true);
    window.addEventListener('mouseup', track, true);
    return () => {
      window.removeEventListener('mousedown', track, true);
      window.removeEventListener('mouseup', track, true);
    };
  }, []);
  return (e: FocusEvent) => {
    // The window lost the focus, not the box: the user is coming back to it.
    if (document.activeElement === e.currentTarget) return;
    if (pressed.current) window.addEventListener('mouseup', settle, { once: true, capture: true });
    else settle();
  };
}
