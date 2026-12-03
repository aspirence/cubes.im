/**
 * Dashboard time-range filter. Scopes the task universe fed to every dashboard
 * card to a period (Today / This week / … / All time) so the analytics can be
 * viewed through a time lens without touching individual card definitions.
 *
 * A task "belongs" to a period if it was created, is due (end_date), starts, or
 * was completed within it — an activity-overlap model that keeps a weekly view
 * about this week's work while "All time" shows everything.
 */

export type RangeKey =
  | "today"
  | "yesterday"
  | "week"
  | "last-week"
  | "month"
  | "quarter"
  | "year"
  | "all";

export interface RangeOption {
  key: RangeKey;
  label: string;
}

/**
 * Offered newest-first, each closed period directly under the open one it
 * follows: a finished day under today, a finished week under this week. That
 * pairing is the point of the two closed periods — "Today" answers what is
 * happening, "Yesterday" answers what was done, and the same for the week.
 */
export const RANGE_OPTIONS: RangeOption[] = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "week", label: "This week" },
  { key: "last-week", label: "Last week" },
  { key: "month", label: "This month" },
  { key: "quarter", label: "This quarter" },
  { key: "year", label: "This year" },
  { key: "all", label: "All time" },
];

/** Half-open [start, end) epoch-ms bounds. */
export interface Bounds {
  start: number;
  end: number;
}

/** Local-time boundaries for a range; null = unbounded ("All time"). */
export function rangeBounds(key: RangeKey, now: Date = new Date()): Bounds | null {
  if (key === "all") return null;
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  let start: Date;
  let end: Date;
  switch (key) {
    case "today":
      start = new Date(y, m, d);
      end = new Date(y, m, d + 1);
      break;
    case "yesterday":
      // Ends where "today" begins, so the two never overlap and nothing
      // between them is lost. Date() normalises d - 1 across month and year
      // boundaries, so the 1st of a month resolves to the last of the previous.
      start = new Date(y, m, d - 1);
      end = new Date(y, m, d);
      break;
    case "week": {
      // Week starts Monday (getDay(): 0 = Sunday → shift to Monday-indexed).
      const dow = (now.getDay() + 6) % 7;
      start = new Date(y, m, d - dow);
      end = new Date(y, m, d - dow + 7);
      break;
    }
    case "last-week": {
      // The seven days before this week's Monday, ending where it begins.
      const dow = (now.getDay() + 6) % 7;
      start = new Date(y, m, d - dow - 7);
      end = new Date(y, m, d - dow);
      break;
    }
    case "month":
      start = new Date(y, m, 1);
      end = new Date(y, m + 1, 1);
      break;
    case "quarter": {
      const q = Math.floor(m / 3) * 3;
      start = new Date(y, q, 1);
      end = new Date(y, q + 3, 1);
      break;
    }
    case "year":
      start = new Date(y, 0, 1);
      end = new Date(y + 1, 0, 1);
      break;
    default:
      return null;
  }
  return { start: start.getTime(), end: end.getTime() };
}

const inBounds = (iso: string | null | undefined, b: Bounds): boolean => {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return !Number.isNaN(t) && t >= b.start && t < b.end;
};

/** The task date fields the range filter inspects. */
export interface DatedTask {
  created_at?: string | null;
  completed_at?: string | null;
  end_date?: string | null;
  start_date?: string | null;
  done?: boolean | null;
}

/** True when a task was created, is due, starts, or was completed in the range. */
export function taskInRange(task: DatedTask, b: Bounds): boolean {
  return (
    inBounds(task.created_at, b) ||
    inBounds(task.completed_at, b) ||
    inBounds(task.end_date, b) ||
    inBounds(task.start_date, b)
  );
}
