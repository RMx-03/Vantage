import { useCallback, useContext } from 'react';
import { UNSAFE_NavigationContext, useNavigate } from 'react-router-dom';

/**
 * Updates the current URL's search params in place (replace, so no Back step), unless `update`
 * returns true, which makes the change a Back step.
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
    (update: (params: URLSearchParams) => boolean | void) => {
      // shortcut: the router's history exposes a live `location` (browser and memory history
      // both do); recheck on a React Router major upgrade.
      const live = (navigator as unknown as { location: { pathname: string; search: string; hash: string } })
        .location;
      const params = new URLSearchParams(live.search);
      const push = update(params) === true;
      const search = params.toString();
      navigate({ pathname: live.pathname, search: search ? `?${search}` : '', hash: live.hash }, { replace: !push });
    },
    [navigator, navigate],
  );
}
