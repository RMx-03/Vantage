import { useCallback, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/**
 * A side panel that the browser's Back closes: opening it adds a history entry for the same page
 * whose state names the panel, and closing it steps back off that entry.
 */
export function usePanel(name: string) {
  const { pathname, search, state, key } = useLocation();
  const navigate = useNavigate();
  const open = (state as { panel?: string } | null)?.panel === name;
  // The entry on screen now, and whether show or close already left it. Read by both instead of
  // their own render's values: a drawer sliding away still holds the close it was drawn with, and
  // a second click can come before the first one's navigation renders.
  const entry = useRef({ open, left: false });
  useLayoutEffect(() => {
    entry.current = { open, left: false };
  }, [open, key]);
  const show = useCallback(() => {
    if (entry.current.open || entry.current.left) return;
    entry.current.left = true;
    navigate(`${pathname}${search}`, { state: { ...(state as object | null), panel: name } });
  }, [navigate, pathname, search, state, name]);
  const close = useCallback(() => {
    if (!entry.current.open || entry.current.left) return;
    entry.current.left = true;
    navigate(-1);
  }, [navigate]);
  return { open, show, close };
}
