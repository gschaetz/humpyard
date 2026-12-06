/**
 * Ordering the Flow table's rows. It orders the table only: the drawing keeps its own order and its own choice of which tracks
 * are drawn, both made before any sort. A row without a figure (the "answered by no target" row has no attempts) goes last
 * whichever way the column runs, and ties are broken by name so the order is the same every time.
 */
export const SORT_KEYS = ["name", "answered", "share", "attempts", "failures", "rate", "p90"] as const;
export type SortKey = (typeof SORT_KEYS)[number];

export interface Sort {
  by: SortKey;
  descending: boolean;
}

/** A row's figures by column; null where the row has none. */
export interface Figures {
  name: string;
  answered: number | null;
  share: number | null;
  attempts: number | null;
  failures: number | null;
  rate: number | null;
  p90: number | null;
}

/** A column's first click runs the way a reader wants it: names A to Z, figures largest first. */
export function firstClick(by: SortKey): Sort {
  return { by, descending: by !== "name" };
}

/** The sort after a column's header is pressed: a new column starts its first way round, the same column reverses. */
export function pressed(current: Sort | null, by: SortKey): Sort {
  return current?.by === by ? { by, descending: !current.descending } : firstClick(by);
}

/** `rows` in the order of `sort`, or as given when there is none. The input is not changed. */
export function sortRows<T>(rows: readonly T[], figures: (row: T) => Figures, sort: Sort | null): T[] {
  const copy = [...rows];
  if (sort === null) return copy;
  const direction = sort.descending ? -1 : 1;
  return copy.sort((a, b) => {
    const x = figures(a);
    const y = figures(b);
    if (sort.by === "name") return direction * x.name.localeCompare(y.name);
    const p = x[sort.by];
    const q = y[sort.by];
    if (p === null || q === null) return Number(p === null) - Number(q === null) || x.name.localeCompare(y.name);
    return direction * (p - q) || x.name.localeCompare(y.name);
  });
}
