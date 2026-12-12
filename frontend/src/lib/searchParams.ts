import { useCallback, useContext } from 'react';
import { UNSAFE_NavigationContext, useNavigate } from 'react-router-dom';

/**
 * Updates the current URL's search params in place (replace, so no Back step).
 *
 * React Router's setSearchParams starts from the params of the caller's last render and
 * applies the navigation in a transition, so two writes before the next render (the report
 * selection and the chart, or two clicks in quick succession) would undo each other. This
 * starts from the history's live location, which every navigation updates at once.
 */
export function useUpdateSearch() {
  const { navigator } = useContext(UNSAFE_NavigationContext);
  const navigate = useNavigate();
  return useCallback(
    (update: (params: URLSearchParams) => void) => {
      // shortcut: the router's history exposes a live `location` (browser and memory history
      // both do); recheck on a React Router major upgrade.
      const live = (navigator as unknown as { location: { pathname: string; search: string; hash: string } })
        .location;
      const params = new URLSearchParams(live.search);
      update(params);
      const search = params.toString();
      navigate({ pathname: live.pathname, search: search ? `?${search}` : '', hash: live.hash }, { replace: true });
    },
    [navigator, navigate],
  );
}
