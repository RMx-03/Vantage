import { useState } from 'react';
import { readSession, writeSession } from '../../lib/sessionState';
import { LIST_FILTER, keepListPlace, type HomeList } from '../../lib/tabState';

/** A home list's filter. Kept here and only remembered in the session, so it works where storage is refused. */
export function useListFilter(list: HomeList, ownerId: string | null) {
  const [filter, setFilter] = useState(() => readSession<string>(LIST_FILTER[list], ownerId) ?? '');
  const changeFilter = (text: string) => {
    setFilter(text);
    keepListPlace(list, null);
    writeSession(LIST_FILTER[list], ownerId, text || undefined);
  };
  return [filter, changeFilter] as const;
}
