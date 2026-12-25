import type { ReactNode } from 'react';

/** A compact table: the first `text` columns read from the left, the figures after them line up on the right. */
export default function FigureTable({
  caption,
  head,
  rows,
  text = 1,
}: {
  caption: string;
  head: string[];
  rows: ReactNode[][];
  text?: number;
}) {
  const side = (i: number) => (i < text ? 'text-left' : 'text-right tabular-nums');
  return (
    <table className="w-full border-collapse font-label text-xs">
      <caption className="sr-only">{caption}</caption>
      <thead className="sticky top-0 z-10 bg-surface-container-low">
        <tr className="text-[10px] uppercase tracking-widest text-outline">
          {head.map((name, i) => (
            <th key={name} scope="col" className={`h-7 px-2 first:pl-0 last:pr-0 font-medium ${side(i)}`}>
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((cells, r) => (
          <tr key={r} className="h-8 border-t border-outline-variant/30">
            {cells.map((cell, i) => {
              const Cell = i ? 'td' : 'th';
              return (
                <Cell
                  key={head[i]}
                  scope={i ? undefined : 'row'}
                  className={`py-1.5 px-2 first:pl-0 last:pr-0 ${side(i)} ${
                    i ? 'font-medium text-on-surface' : 'font-normal text-on-surface-variant'
                  }`}
                >
                  {cell}
                </Cell>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
