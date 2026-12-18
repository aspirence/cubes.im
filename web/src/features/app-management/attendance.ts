import type {
  AttendanceStatus,
  ManagementAttendanceDay,
  ManagementPunch,
  ManagementShift,
} from "./types";

/**
 * Turning punches into days.
 *
 * Kept as plain functions, apart from any hook, so the rules that decide
 * whether someone is paid for a day can be read, reasoned about and tested
 * without a database or a React tree in the way.
 */

/** Local `YYYY-MM-DD` for a Date. Never UTC: a day here is a local day. */
export function localDay(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** `MM-DD` for a local date string, to match a holiday row. */
export function monthDayOf(date: string): string {
  return date.slice(5, 10);
}

/* ------------------------------------------------------------------ */
/* Attendance codes                                                    */
/* ------------------------------------------------------------------ */

/**
 * The one place a day's three names are tied together.
 *
 * A day has a short code in the database (`P`, `HD`, …), a status the rest of
 * the module reasons in (`present`, `half-day`, …), and the letters the sheet
 * shows (`FD`, `HD`, …) — which are the vendor's, because the team reads them
 * every month and renaming them would help nobody. Three vocabularies for one
 * fact is already one too many; three vocabularies translated in three places
 * is how `P` ends up being paid as if it were absent.
 */
export const ATTENDANCE_CODES = [
  { code: "FD", stored: "P", status: "present", label: "Full Day" },
  { code: "HD", stored: "HD", status: "half-day", label: "Half Day" },
  { code: "A", stored: "A", status: "absent", label: "Absent" },
  { code: "PL", stored: "L", status: "leave", label: "Paid Leave" },
  { code: "LWP", stored: "LWP", status: "leave-unpaid", label: "Leave Without Pay" },
  { code: "WO", stored: "WO", status: "week-off", label: "Week Off" },
  { code: "H", stored: "H", status: "holiday", label: "Holiday" },
] as const satisfies readonly {
  code: string;
  stored: string;
  status: AttendanceStatus;
  label: string;
}[];

/** The letter the sheet shows for a day an admin may set. */
export type AttendanceCode = (typeof ATTENDANCE_CODES)[number]["code"];

const BY_STORED = new Map<string, AttendanceStatus>(
  ATTENDANCE_CODES.map((c) => [c.stored, c.status]),
);
const BY_STATUS = new Map<AttendanceStatus, AttendanceCode>(
  ATTENDANCE_CODES.map((c) => [c.status, c.code]),
);
const BY_CODE = new Map<string, string>(
  ATTENDANCE_CODES.map((c) => [c.code, c.stored]),
);

/**
 * The status an override row means.
 *
 * Unknown codes fall back to `not-marked` rather than being cast through.
 * A row written by a future version of this module, or by hand in SQL, should
 * leave a day visibly unanswered — not silently paid.
 */
export function statusFromStoredCode(stored: string): AttendanceStatus {
  return BY_STORED.get(stored) ?? "not-marked";
}

/** The letter for a day, or a dash for one nothing has decided yet. */
export function codeForStatus(status: AttendanceStatus): string {
  return BY_STATUS.get(status) ?? "-";
}

/** What to write to `app_management_attendance_overrides.status`. */
export function storedCodeFor(code: string): string {
  const stored = BY_CODE.get(code);
  if (!stored) throw new Error(`Unknown attendance code: ${code}`);
  return stored;
}

export type DayRules = {
  /** Minutes on site for a full day. */
  fullDayMins: number;
  /** Minutes on site for a half day. Below this the day does not count. */
  halfDayAfterMins: number;
  /** Minutes past the shift start that are forgiven. */
  graceMins: number;
  /** 0 = Sunday, 6 = Saturday. */
  weekOffDay: number;
};

export type DayContext = {
  employeeId: string;
  /** Local `YYYY-MM-DD`. */
  date: string;
  /** This employee's punches for this day, any order. */
  punches: ManagementPunch[];
  /** The employee's shift, or null for an open one. */
  shift: ManagementShift | null;
  /** An admin's verdict for this day, which wins over everything below. */
  override?: { status: string } | null;
  /** True when a holiday template puts a holiday on this date. */
  holiday?: boolean;
  /** True when an approved leave covers this date. */
  onLeave?: boolean;
  rules: DayRules;
  /** Today's local date, so a day still in progress is not called absent. */
  today: string;
};

/**
 * Which punch opened the day and which closed it.
 *
 * Decided by time, never by each punch's own `direction`. A reader that lost
 * its network buffers punches and delivers them later, out of order and often
 * all marked "auto"; trusting the field would call the first arrival of the
 * batch the check-in whatever hour it actually happened. The earliest stamp
 * of the day opened it and the latest closed it, and that holds however the
 * rows arrived.
 */
export function derivePunchDirection(punches: ManagementPunch[]): {
  firstIn: string | null;
  lastOut: string | null;
} {
  if (punches.length === 0) return { firstIn: null, lastOut: null };
  const sorted = [...punches].sort(
    (a, b) =>
      new Date(a.punched_at).getTime() - new Date(b.punched_at).getTime(),
  );
  const firstIn = sorted[0].punched_at;
  const lastOut = sorted[sorted.length - 1].punched_at;
  return { firstIn, lastOut };
}

/**
 * Har punch IN hai ya OUT — chain se, uske apne `direction` se nahi.
 *
 * Ek din me kisi employee ka pehla punch andar aana hai, doosra bahar jaana,
 * teesra phir andar. Device ka bheja hua field bharosemand nahi hai (buffered
 * punches sab "auto" marked aate hain), isliye time ke hisaab se ginti hoti
 * hai. Punch Log yahi dikhata hai, taaki log me IN/OUT wahi padhe jo
 * attendance ka hisaab maanta hai.
 */
export function resolvedPunchDirections(
  punches: { id: string; employee_id: string; punched_at: string }[],
): Map<string, "in" | "out"> {
  const byEmployee = new Map<string, { id: string; punched_at: string }[]>();
  for (const p of punches) {
    const list = byEmployee.get(p.employee_id);
    if (list) list.push(p);
    else byEmployee.set(p.employee_id, [p]);
  }
  const out = new Map<string, "in" | "out">();
  for (const list of byEmployee.values()) {
    list
      .sort(
        (a, b) =>
          new Date(a.punched_at).getTime() - new Date(b.punched_at).getTime() ||
          a.id.localeCompare(b.id),
      )
      .forEach((p, i) => out.set(p.id, i % 2 === 0 ? "in" : "out"));
  }
  return out;
}

/** Minutes between two stamps, never negative. */
function minutesBetween(a: string, b: string): number {
  const ms = new Date(b).getTime() - new Date(a).getTime();
  return ms > 0 ? Math.round(ms / 60000) : 0;
}

/**
 * Time spent outside between the first and last punch.
 *
 * Punches are paired in time order rather than by their own `direction`, for
 * the same reason the first and last are: a reader that buffered its punches
 * delivers them marked "auto" and the field cannot be trusted. Index 0 is an
 * arrival, 1 a departure, and every 1→2, 3→4 gap is time away. A trailing odd
 * punch means the person is still inside, which starts no gap.
 */
export function breakMinutesFor(punches: ManagementPunch[]): number {
  if (punches.length < 3) return 0;
  const sorted = [...punches].sort(
    (a, b) =>
      new Date(a.punched_at).getTime() - new Date(b.punched_at).getTime(),
  );
  let total = 0;
  for (let i = 1; i + 1 < sorted.length; i += 2) {
    total += minutesBetween(sorted[i].punched_at, sorted[i + 1].punched_at);
  }
  return total;
}

/**
 * The day's working intervals — punch 0 to 1, 2 to 3, and so on.
 *
 * The same pairing `breakMinutesFor` reads from the other side: that adds up
 * the gaps between these intervals, this returns the intervals themselves,
 * so the two can never disagree about which part of a day was worked. Their
 * minutes add up to `netMinutes`.
 *
 * A trailing odd punch opened an interval the reader never closed and is left
 * out, for the same reason a single punch is not a full day.
 */
export function workedIntervals(
  punches: ManagementPunch[],
): { from: string; to: string; openedBy: ManagementPunch }[] {
  const sorted = [...punches].sort(
    (a, b) =>
      new Date(a.punched_at).getTime() - new Date(b.punched_at).getTime(),
  );
  const out: { from: string; to: string; openedBy: ManagementPunch }[] = [];
  for (let i = 0; i + 1 < sorted.length; i += 2) {
    out.push({
      from: sorted[i].punched_at,
      to: sorted[i + 1].punched_at,
      openedBy: sorted[i],
    });
  }
  return out;
}

/**
 * How late the day started, in minutes, after the shift's grace.
 *
 * Zero for an open shift (nothing to be late against) and zero when inside
 * the grace, so "late" on screen always means late enough to matter.
 */
export function lateMinutesFor(
  firstIn: string | null,
  shift: ManagementShift | null,
  graceMins: number,
): number {
  if (!firstIn || !shift?.start_time) return 0;
  const arrived = new Date(firstIn);
  const [h, m] = shift.start_time.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  const due = new Date(arrived);
  due.setHours(h, m, 0, 0);
  const late = Math.round((arrived.getTime() - due.getTime()) / 60000);
  const allowed = shift.grace_mins ?? graceMins;
  return late > allowed ? late - allowed : 0;
}

/**
 * How early the day ended, in minutes, against the shift's end.
 *
 * No grace is applied, unlike lateness: arriving inside a grace window is a
 * courtesy every roster here grants, leaving before the end is not, and an
 * early-out column that forgave fifteen minutes would hide exactly the
 * pattern it exists to show.
 *
 * A shift whose end is earlier in the clock than its start runs past
 * midnight, so its end belongs to the next day — otherwise a night shift
 * would report its whole length as "left early".
 */
export function earlyMinutesFor(
  lastOut: string | null,
  shift: ManagementShift | null,
): number {
  if (!lastOut || !shift?.end_time || !shift.start_time) return 0;
  const left = new Date(lastOut);
  const [h, m] = shift.end_time.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  const due = new Date(left);
  due.setHours(h, m, 0, 0);
  if (shift.end_time < shift.start_time) due.setDate(due.getDate() + 1);
  const early = Math.round((due.getTime() - left.getTime()) / 60000);
  return early > 0 ? early : 0;
}

/**
 * The punch window for a span of local days.
 *
 * `to` is inclusive to every caller and exclusive to the filter, and the two
 * reports that need the punches themselves have to ask for exactly the window
 * the attendance grid asked for or React Query fetches the same month twice.
 */
export function punchWindow(from: string, to: string): { from: string; to: string } {
  const end = new Date(`${to}T00:00:00`);
  end.setDate(end.getDate() + 1);
  return { from: new Date(`${from}T00:00:00`).toISOString(), to: end.toISOString() };
}

/**
 * Poore din se upar kitne minute kaam hua.
 *
 * Line wahi hai jo status ke liye "full day" maanta hai, isliye overtime ka
 * matlab theek wahi hai: jise hum pehle se poora din keh chuke hain, usse
 * zyada. Shift ki ghadi se naapte to der se aaya hua aadmi der tak ruk kar
 * overtime "kama" leta, jo overtime hai hi nahi.
 *
 * Rina kabhi nahi: chhota din chhota hai, negative overtime nahi.
 */
export function overtimeMinutes(
  netMinutes: number,
  fullDayMins: number,
): number {
  if (!Number.isFinite(netMinutes) || !Number.isFinite(fullDayMins)) return 0;
  if (fullDayMins <= 0) return 0;
  return Math.max(0, Math.round(netMinutes) - Math.round(fullDayMins));
}

/**
 * The day's verdict.
 *
 * Order matters, and it is this: an admin's override wins, then a holiday,
 * then approved leave, then the weekly off, then the punches. An override
 * sitting under a week-off rule would mean an admin marking someone present
 * for Sunday overtime and the grid overruling them.
 *
 * A day with no punches is "absent" once it is past, but "not marked" while
 * it is today — calling the current day absent at nine in the morning is
 * simply wrong, and it is what makes a live dashboard untrustworthy.
 */
export function deriveAttendanceDay(ctx: DayContext): ManagementAttendanceDay {
  const { firstIn, lastOut } = derivePunchDirection(ctx.punches);
  const workedMinutes =
    firstIn && lastOut && firstIn !== lastOut
      ? minutesBetween(firstIn, lastOut)
      : 0;
  const lateMinutes = lateMinutesFor(firstIn, ctx.shift, ctx.rules.graceMins);
  const breakMinutes = breakMinutesFor(ctx.punches);
  // The figure every report and payslip calls "working hours". Subtracted
  // once, here, so no two screens can reach a different answer for the same
  // day — and so the hours on a payslip are the hours on the report.
  const netMinutes = Math.max(0, workedMinutes - breakMinutes);

  const base = {
    employeeId: ctx.employeeId,
    date: ctx.date,
    firstIn,
    lastOut: firstIn && lastOut && firstIn !== lastOut ? lastOut : null,
    workedMinutes,
    breakMinutes,
    netMinutes,
    lateMinutes,
    punchCount: ctx.punches.length,
    overridden: Boolean(ctx.override),
  };

  // Translated, never cast: the column holds `P`, the module reasons in
  // `present`, and asserting that one is the other made an admin's "they were
  // here" worth zero paid days.
  if (ctx.override) {
    return { ...base, status: statusFromStoredCode(ctx.override.status) };
  }
  if (ctx.holiday) return { ...base, status: "holiday" };
  if (ctx.onLeave) return { ...base, status: "leave" };

  const weekday = new Date(`${ctx.date}T00:00:00`).getDay();
  if (weekday === ctx.rules.weekOffDay && ctx.punches.length === 0) {
    return { ...base, status: "week-off" };
  }

  if (ctx.punches.length === 0) {
    return {
      ...base,
      status: ctx.date >= ctx.today ? "not-marked" : "absent",
    };
  }

  // A single punch means someone arrived and the reader never saw them leave.
  // Treated as a half day rather than a full one: paying a full day on one
  // punch is what makes "forgot to punch out" the most popular day of the week.
  const halfAfter = ctx.shift?.half_day_after_mins ?? ctx.rules.halfDayAfterMins;
  if (ctx.punches.length === 1) return { ...base, status: "half-day" };
  // Decided on the time on site, not on the net hours. A full day is a day
  // the person was here for, and lunch has never made it a half one; the
  // reports print net hours beside a status reached this way, exactly as the
  // system this module was built from does.
  if (workedMinutes >= ctx.rules.fullDayMins) {
    return { ...base, status: "present" };
  }
  if (workedMinutes >= halfAfter) return { ...base, status: "half-day" };
  return { ...base, status: "absent" };
}

/** Groups punches by employee and local day, the shape the grid wants. */
export function groupPunchesByDay(
  punches: ManagementPunch[],
): Map<string, ManagementPunch[]> {
  const byKey = new Map<string, ManagementPunch[]>();
  for (const p of punches) {
    const key = `${p.employee_id}|${localDay(new Date(p.punched_at))}`;
    const list = byKey.get(key);
    if (list) list.push(p);
    else byKey.set(key, [p]);
  }
  return byKey;
}

/** Every local date from `from` to `to`, inclusive. */
export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  while (d <= end) {
    out.push(localDay(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

/**
 * What one day is worth in a payslip.
 *
 * Paid leave counts as a full day — that is the whole of what makes it paid,
 * and it is why it is a separate code from leave without pay rather than a
 * note on the same one. Absent, LWP and a day nobody has marked are worth
 * nothing; a half day is worth half.
 */
export function paidDayValue(status: AttendanceStatus): number {
  if (
    status === "present" ||
    status === "holiday" ||
    status === "week-off" ||
    status === "leave"
  ) {
    return 1;
  }
  if (status === "half-day") return 0.5;
  return 0;
}

/** Sums paid days over a set of days, which is what a payslip is built on. */
export function paidDaysOf(days: ManagementAttendanceDay[]): number {
  return days.reduce((sum, d) => sum + paidDayValue(d.status), 0);
}
