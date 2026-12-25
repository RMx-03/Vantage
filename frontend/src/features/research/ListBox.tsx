import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { keepListPlace, readListPlace, type HomeList, type TabList } from '../../lib/tabState';

/** Rows drawn at first, and added each time the end comes near: thousands at once are slow. */
const PAGE = 100;

/** A home list shares the page with the other one, fills it, or is only its title bar while the other fills it. */
export type ListSize = 'half' | 'full' | 'bar';

const placeLeft = (list: TabList, ownerId: string | null, view: string) => {
  const left = readListPlace(list);
  return left?.ownerId === ownerId && left.view === view ? left : null;
};

/**
 * The scroll box of a list, which draws `children(rows)` of its rows and comes back where it was
 * left. A new `view`, the list's filter and order, starts at its first rows.
 */
export function ScrollRows({
  list,
  ownerId,
  view,
  total,
  children,
}: {
  list: TabList;
  ownerId: string | null;
  view: string;
  total: number;
  children: (rows: number) => ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState(() => placeLeft(list, ownerId, view)?.rows ?? PAGE);
  // Reset here, not by a key: a heading that sorts keeps the focus.
  const [drawnView, setDrawnView] = useState(view);
  if (drawnView !== view) {
    setDrawnView(view);
    setRows(PAGE);
  }
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = placeLeft(list, ownerId, view)?.top ?? 0;
  }, [list, ownerId, view]);

  const keep = (el: HTMLElement, drawn: number) => keepListPlace(list, { ownerId, view, top: el.scrollTop, rows: drawn });
  return (
    <div
      ref={scroller}
      // Before a click can leave the page: the browser reports a scroll a moment after it happens.
      onClickCapture={(e) => keep(e.currentTarget, rows)}
      onScroll={({ currentTarget: el }) => {
        const nearEnd = el.scrollTop + el.clientHeight > el.scrollHeight - 1000;
        const next = nearEnd && rows < total ? rows + PAGE : rows;
        keep(el, next);
        setRows(next);
      }}
      className="@container grow min-h-0 overflow-y-auto"
    >
      {children(rows)}
    </div>
  );
}

// Half of the space the lists share, less half the gap between them: the symbols never outgrow the companies.
const HEIGHT: Record<HomeList, Record<ListSize, string>> = {
  symbols: { half: 'shrink-0 max-h-[calc(50%-0.375rem)]', full: 'flex-1 min-h-0', bar: 'shrink-0' },
  companies: { half: 'flex-1 min-h-0', full: 'flex-1 min-h-0', bar: 'shrink-0' },
};

/** One of the research home's two lists: its title bar, with the filter and the button that changes its size, and its body. */
export default function ListBox({
  list,
  size,
  title,
  heading: Heading,
  count,
  countClassName = '',
  note,
  filter,
  children,
}: {
  list: HomeList;
  size: ListSize;
  title: string;
  heading: 'h1' | 'h2';
  count?: string;
  countClassName?: string;
  note?: string;
  /** Left out while there is nothing to filter. */
  filter?: { label: string; placeholder: string; value: string; onChange: (text: string) => void };
  children: ReactNode;
}) {
  const full = size === 'full';
  const resize = full ? 'Show both lists' : `Expand ${title}`;
  const Icon = full ? Minimize2 : Maximize2;
  // A phone has no room for the note and the filter side by side in half a page.
  const filterFirst = full || Boolean(filter?.value) || !note;
  return (
    <section
      aria-labelledby={`${list}-list-title`}
      className={`min-w-0 flex flex-col bg-surface-container-low border border-outline-variant ${HEIGHT[list][size]}`}
    >
      <div className={`flex items-center gap-3 pl-3 pr-1 h-9 shrink-0 ${size === 'bar' ? '' : 'border-b border-outline-variant/40'}`}>
        <Heading
          id={`${list}-list-title`}
          className="font-headline text-[11px] font-bold uppercase tracking-widest text-primary whitespace-nowrap"
        >
          {title}
        </Heading>
        <p role="status" className={`text-[10px] font-label text-outline whitespace-nowrap ${countClassName}`}>
          {count}
        </p>
        {note && (
          <p className={`text-[10px] font-label text-outline truncate ${filterFirst && size !== 'bar' ? 'max-sm:hidden' : ''}`}>
            {note}
          </p>
        )}
        <div className="ml-auto flex items-center justify-end gap-1 min-w-0">
          {filter && size !== 'bar' && (
            <input
              type="search"
              aria-label={filter.label}
              placeholder={filter.placeholder}
              value={filter.value}
              onChange={(e) => filter.onChange(e.target.value)}
              className={`w-72 min-w-0 h-7 px-2 bg-surface-container border border-outline-variant focus:border-primary focus:outline-none font-label text-xs text-on-surface placeholder:text-outline transition-colors ${filterFirst ? '' : 'max-sm:hidden'}`}
            />
          )}
          <Link
            to={full ? '/app/research' : `/app/research/${list}`}
            // From one list to the other is still one step away from both.
            replace={size === 'bar'}
            aria-label={resize}
            title={resize}
            className="flex items-center justify-center size-7 shrink-0 text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-primary"
          >
            <Icon aria-hidden="true" className="w-4 h-4" />
          </Link>
        </div>
      </div>
      {size !== 'bar' && children}
    </section>
  );
}
