"use client";

/**
 * Reports — the parts all nine screens share.
 *
 * Every report in this module asks the same three questions before it shows
 * anything: which days, which branch, and whose. Written once, because nine
 * copies of a filter bar is nine chances for one of them to quietly mean
 * something different — and a report that filters differently from the one
 * beside it is worse than no report at all.
 *
 * Nothing here stores a figure. Reports are derived from punches, overrides,
 * approvals and the leave ledger every time they are opened, so a punch that
 * arrives late corrects the report instead of contradicting it.
 */

import { useMemo, useState } from "react";
import { Button, DatePicker, Select, Switch, Tooltip } from "antd";
import dayjs from "dayjs";
import { useManagementEmployees } from "./use-management-employees";
import { useScopedBranchId } from "./use-management-org";
import { useManagementAttendance } from "./use-management-attendance";
import type {
  AttendanceStatus,
  ManagementAttendanceDay,
  ManagementEmployeeWithRefs,
} from "./types";
import { MIcon, useManagementColors } from "./ui";

/* ------------------------------------------------------------------ */
/* Scope                                                               */
/* ------------------------------------------------------------------ */

/** Past this a day-column report is unreadable and the query pointless. */
const MAX_REPORT_DAYS = 62;

export type ReportScope = {
  /** The committed span — what the table on screen is showing. */
  range: [dayjs.Dayjs, dayjs.Dayjs];
  /** The span being typed. Search commits it. */
  draftRange: [dayjs.Dayjs, dayjs.Dayjs];
  setDraftRange: (v: [dayjs.Dayjs, dayjs.Dayjs]) => void;
  branchId: string | null;
  draftBranch: string | null;
  setDraftBranch: (v: string | null) => void;
  masterOnly: boolean;
  setMasterOnly: (v: boolean) => void;
  /** Local `YYYY-MM-DD`, inclusive both ends. The span as asked for. */
  from: string;
  to: string;
  /** Every day in the committed span, capped at MAX_REPORT_DAYS. */
  dates: dayjs.Dayjs[];
  /**
   * The span the day-by-day reports actually read, which is `dates`.
   *
   * A day-column report asked for a year would fetch a year of punches to
   * draw three hundred columns nobody can read, so it is cut — and `clipped`
   * says so on screen rather than silently showing two months of a year.
   */
  dayFrom: string;
  dayTo: string;
  clipped: boolean;
  /** The branches that actually have people in them. */
  branches: { value: string; label: string }[];
  /** The people this report covers, after branch and master-branch. */
  people: ManagementEmployeeWithRefs[];
  employeesLoading: boolean;
  /** Applies the draft filters. Reports hang their own resets off this. */
  search: (then?: () => void) => void;
};

/**
 * The filters, and who they leave.
 *
 * Only active people are reported on, the same rule the attendance grid
 * follows. A report of last March that included this year's leavers would
 * disagree with the payslips that month actually produced.
 */
export function useReportScope(options?: {
  /** Months rather than days — the leave balance report counts in months. */
  month?: boolean;
}): ReportScope {
  const unit = options?.month ? "month" : "day";
  // This month so far, both ways round: a report opened cold should answer
  // "how are we doing" without anybody touching the dates.
  const [range, setRange] = useState<[dayjs.Dayjs, dayjs.Dayjs]>(() => [
    dayjs().startOf("month"),
    dayjs(),
  ]);
  const [draftRange, setDraftRange] =
    useState<[dayjs.Dayjs, dayjs.Dayjs]>(range);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [draftBranch, setDraftBranch] = useState<string | null>(null);
  const [masterOnly, setMasterOnly] = useState(false);

  const { data: employees, isLoading: employeesLoading } =
    useManagementEmployees();

  const from = range[0].startOf(unit).format("YYYY-MM-DD");
  const to = range[1].endOf(unit).format("YYYY-MM-DD");

  const dates = useMemo(() => {
    const start = range[0].startOf("day");
    const end = range[1].endOf(unit).startOf("day");
    const span = Math.min(end.diff(start, "day") + 1, MAX_REPORT_DAYS);
    return Array.from({ length: Math.max(span, 1) }, (_, i) =>
      start.add(i, "day"),
    );
  }, [range, unit]);

  const branches = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of employees ?? []) {
      if (e.branch) map.set(e.branch.id, e.branch.name);
    }
    return [...map].map(([value, label]) => ({ value, label }));
  }, [employees]);

  const scopedBranch = useScopedBranchId(
    useMemo(
      () => branches.map((b) => ({ id: b.value, name: b.label })),
      [branches],
    ),
  );
  const [seenScope, setSeenScope] = useState(scopedBranch);
  if (scopedBranch !== seenScope) {
    /*
      Header ka branch scope yahan utar aata hai.

      Render-time reset, effect nahi: scope badla to filter wahin badal jata
      hai, aur reader ne khud koi doosri branch chun li ho to scope wahi rehne
      tak uski pasand nahi chhini jaati.
    */
    setSeenScope(scopedBranch);
    setBranchId(scopedBranch);
    setDraftBranch(scopedBranch);
  }

  const people = useMemo(
    () =>
      (employees ?? []).filter(
        (e) =>
          e.active &&
          (!branchId || e.branch?.id === branchId) &&
          (!masterOnly || e.branch?.is_master),
      ),
    [employees, branchId, masterOnly],
  );

  const search = (then?: () => void) => {
    setRange(draftRange);
    setBranchId(draftBranch);
    then?.();
  };

  return {
    range,
    draftRange,
    setDraftRange,
    branchId,
    draftBranch,
    setDraftBranch,
    masterOnly,
    setMasterOnly,
    from,
    to,
    dates,
    dayFrom: dates[0].format("YYYY-MM-DD"),
    dayTo: dates[dates.length - 1].format("YYYY-MM-DD"),
    clipped: dates[dates.length - 1].format("YYYY-MM-DD") < to,
    branches,
    people,
    employeesLoading,
    search,
  };
}

/**
 * The attendance behind a report, narrowed to the people it covers.
 *
 * Every day-by-day report reads the same derivation the grid and payroll
 * read — `useManagementAttendance` — rather than a second opinion of its own.
 * Two answers to "was she here on the 4th" is how a report ends up being used
 * to argue with a payslip.
 */
export function useReportDays(scope: ReportScope) {
  const { days, isLoading } = useManagementAttendance({
    from: scope.dayFrom,
    to: scope.dayTo,
  });

  const covered = useMemo(
    () => new Set(scope.people.map((p) => p.id)),
    [scope.people],
  );

  const mine = useMemo(
    () => days.filter((d) => covered.has(d.employeeId)),
    [days, covered],
  );

  const dayBy = useMemo(() => {
    const map = new Map<string, ManagementAttendanceDay>();
    for (const d of mine) map.set(`${d.employeeId}|${d.date}`, d);
    return map;
  }, [mine]);

  return { days: mine, dayBy, isLoading };
}

/* ------------------------------------------------------------------ */
/* Chrome                                                              */
/* ------------------------------------------------------------------ */

/** The card every report sits in: a title, the filter bar, then the table. */
export function ReportShell({
  title,
  badge,
  note,
  children,
}: {
  title: string;
  /** The small pill the source app puts beside a report still settling. */
  badge?: string;
  note?: React.ReactNode;
  children: React.ReactNode;
}) {
  const c = useManagementColors();
  return (
    <div
      style={{
        border: `1px solid ${c.hair}`,
        borderRadius: 12,
        background: c.panel,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "14px 16px",
          borderBottom: `1px solid ${c.hair}`,
        }}
      >
        <span style={{ fontWeight: 600, fontSize: 15, color: c.text }}>
          {title}
        </span>
        {badge ? (
          <span
            style={{
              fontSize: 10.5,
              fontWeight: 600,
              lineHeight: 1,
              padding: "3px 7px",
              borderRadius: 999,
              color: c.blue,
              background: c.blueSoft,
            }}
          >
            {badge}
          </span>
        ) : null}
        <span style={{ flex: 1 }} />
        {note}
      </div>
      {children}
    </div>
  );
}

/**
 * The filter bar.
 *
 * Nothing moves until Search. A report that re-queried on every keystroke of
 * a date would spend a month of punches answering a question nobody finished
 * asking, and the half-typed answers look like data.
 */
export function ReportScopeBar({
  scope,
  month = false,
  branch = true,
  masterSwitch = true,
  children,
  actions,
  onSearch,
}: {
  scope: ReportScope;
  /** Pick whole months, for the reports that count in months. */
  month?: boolean;
  branch?: boolean;
  masterSwitch?: boolean;
  /** Extra filters, shown between the dates and Search. */
  children?: React.ReactNode;
  /** Export buttons and anything else the report puts on the right. */
  actions?: React.ReactNode;
  onSearch?: () => void;
}) {
  const c = useManagementColors();
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        flexWrap: "wrap",
        padding: "12px 16px",
        borderBottom: `1px solid ${c.hair}`,
      }}
    >
      <DatePicker.RangePicker
        value={scope.draftRange}
        picker={month ? "month" : "date"}
        format={month ? "MMM YYYY" : "DD MMM YYYY"}
        allowClear={false}
        placeholder={month ? ["Start month", "End month"] : ["Start date", "End date"]}
        onChange={(v) => v && v[0] && v[1] && scope.setDraftRange([v[0], v[1]])}
      />
      {children}
      {branch ? (
        <Select
          style={{ width: 210 }}
          placeholder="Choose Branch"
          allowClear
          value={scope.draftBranch}
          onChange={(v) => scope.setDraftBranch(v ?? null)}
          options={scope.branches}
        />
      ) : null}
      <Button type="primary" onClick={() => scope.search(onSearch)}>
        Search
      </Button>

      <span style={{ flex: 1 }} />

      {masterSwitch ? (
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            paddingRight: 12,
            marginRight: 2,
            borderRight: `1px solid ${c.hair}`,
            fontSize: 13,
            color: c.textSecondary,
          }}
        >
          Master branch employees only
          <Switch
            size="small"
            checked={scope.masterOnly}
            onChange={scope.setMasterOnly}
          />
        </span>
      ) : null}
      {actions}
    </div>
  );
}

/** Export Excel / Export PDF, worded and ordered the same on every report. */
export function ReportExports({
  onExcel,
  onPdf,
  busy,
  disabled,
}: {
  onExcel: () => void;
  onPdf?: () => void;
  busy?: boolean;
  disabled?: boolean;
}) {
  return (
    <>
      <Button onClick={onExcel} disabled={disabled}>
        Export Excel
      </Button>
      {onPdf ? (
        <Button onClick={onPdf} loading={busy} disabled={disabled}>
          Export PDF
        </Button>
      ) : null}
    </>
  );
}

/**
 * A two-line cell: the thing, and what it belongs to.
 *
 * Employee over code, designation over department. The reports are read
 * across thirty columns, so the identity has to fit in one column width and
 * still say which of the two Ankits this is.
 */
export function TwoLine({
  title,
  sub,
}: {
  title: string;
  sub?: string | null;
}) {
  const c = useManagementColors();
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", lineHeight: 1.35 }}>
      <span style={{ color: c.text, fontSize: 13 }} title={title}>
        {title}
      </span>
      {sub ? (
        <span style={{ color: c.textTertiary, fontSize: 11.5 }} title={sub}>
          {sub}
        </span>
      ) : null}
    </span>
  );
}

/** The two-line column head the day columns use: `01-12-2026` over `Tuesday`. */
export function DayHead({ date }: { date: dayjs.Dayjs }) {
  const c = useManagementColors();
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", lineHeight: 1.3 }}>
      <span style={{ color: c.text, fontSize: 12 }}>
        {date.format("DD-MM-YYYY")}
      </span>
      <span style={{ color: c.textTertiary, fontSize: 11, fontWeight: 400 }}>
        {date.format("dddd")}
      </span>
    </span>
  );
}

/** `Total` over `Working Hours` — the stacked head the source uses. */
export function StackHead({
  main,
  sub,
  hint,
}: {
  main: string;
  sub: string;
  /** What the figure counts, where the heading alone could be read two ways. */
  hint?: string;
}) {
  const c = useManagementColors();
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", lineHeight: 1.3 }}>
      <span style={{ color: c.text, fontSize: 12, display: "inline-flex", alignItems: "center", gap: 3 }}>
        {main}
        {hint ? (
          <Tooltip title={hint}>
            <span style={{ display: "inline-flex", color: c.textTertiary }}>
              <MIcon name="help" size={13} />
            </span>
          </Tooltip>
        ) : null}
      </span>
      <span style={{ color: c.textTertiary, fontSize: 11, fontWeight: 400 }}>
        {sub}
      </span>
    </span>
  );
}

/**
 * What "working hours" counts here, said wherever the figure is printed.
 *
 * The time between the first and last punch, with the break shown beside it
 * rather than taken off. Two numbers that add up to the time on site can be
 * checked by hand; one number that quietly deducts something cannot, and the
 * day's verdict — full, half, absent — is decided on the same span, so a
 * deducted figure would also stop explaining the status next to it.
 */
export const WORKED_HINT =
  "Time between the first and last punch, with the break beside it already taken off. Add the two together for the time on site.";

/* ------------------------------------------------------------------ */
/* Figures                                                             */
/* ------------------------------------------------------------------ */

/** `7h 46m`, and `0h` for a day with nothing on it — the source's wording. */
export function hm(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m === 0) return "0h";
  const h = Math.floor(m / 60);
  return h === 0 ? `${m}m` : `${h}h ${m % 60}m`;
}

/** `10:53 AM`, or an en dash where there is nothing to show. */
export function clock12(iso: string | null | undefined): string {
  if (!iso) return "–";
  const d = dayjs(iso);
  return d.isValid() ? d.format("hh:mm A") : "–";
}

/** The dash a report prints for "nothing happened", not "zero". */
export const DASH = "–";

/**
 * What a day's verdict is called in a report.
 *
 * The letters are the vendor's and the team reads them every month, so they
 * are kept: `FD` for a full day, `HD` for half. `Absent` is spelled out for
 * the same reason the source spells it out — it is the one state somebody
 * scans a column looking for.
 */
export function statusLabel(status: AttendanceStatus): string {
  switch (status) {
    case "present":
      return "FD";
    case "half-day":
      return "HD";
    case "absent":
      return "Absent";
    case "leave":
      return "PL";
    case "leave-unpaid":
      return "LWP";
    case "week-off":
      return "WO";
    case "holiday":
      return "H";
    default:
      return DASH;
  }
}

/** The single letter the muster sheet prints, where a column is 36px wide. */
export function statusLetter(status: AttendanceStatus): string {
  return status === "absent" ? "A" : statusLabel(status);
}

type Tone = "green" | "amber" | "red" | "grey" | "blue" | "none";

/** Which colour a day's verdict reads as across a room. */
function statusTone(status: AttendanceStatus): Tone {
  switch (status) {
    case "present":
      return "green";
    case "half-day":
      return "amber";
    case "absent":
      return "red";
    case "leave":
      return "blue";
    case "leave-unpaid":
      return "red";
    case "week-off":
    case "holiday":
      return "grey";
    default:
      return "none";
  }
}

/** The square tag a status cell is drawn as. Flat, because there are 900. */
export function StatusTag({
  status,
  children,
  title,
}: {
  status: AttendanceStatus;
  children?: React.ReactNode;
  title?: string;
}) {
  const c = useManagementColors();
  const tone = statusTone(status);
  const palette: Record<Tone, [string, string]> = {
    green: [c.green, c.greenSoft],
    amber: [c.amber, c.amberSoft],
    red: [c.red, c.redSoft],
    blue: [c.blue, c.blueSoft],
    grey: [c.textSecondary, c.bg],
    none: [c.textTertiary, "transparent"],
  };
  const [fg, bg] = palette[tone];
  return (
    <span
      title={title}
      style={{
        display: "inline-block",
        minWidth: 34,
        textAlign: "center",
        padding: "2px 7px",
        borderRadius: 5,
        fontSize: 12,
        fontWeight: 600,
        color: fg,
        background: bg,
      }}
    >
      {children ?? statusLabel(status)}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Export                                                              */
/* ------------------------------------------------------------------ */

/**
 * The table as a CSV, which is what "Export Excel" means here.
 *
 * A real .xlsx would need a writer in the bundle to say nothing a CSV does
 * not; Excel opens this on a double-click. Every field is quoted so a
 * designation with a comma in it cannot shift a row by one column.
 */
export function exportCsv(
  filename: string,
  head: string[],
  body: (string | number)[][],
) {
  const csv = [head, ...body]
    .map((line) =>
      line.map((v) => `"${String(v ?? "").replaceAll('"', '""')}"`).join(","),
    )
    .join("\r\n");
  const url = URL.createObjectURL(
    new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** The footer line under a report that pages itself by hand. */
export function ReportFoot({
  showing,
  total,
  unit = "entries",
  children,
}: {
  showing: number;
  total: number;
  unit?: string;
  children?: React.ReactNode;
}) {
  const c = useManagementColors();
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        flexWrap: "wrap",
        padding: "10px 16px",
        borderTop: `1px solid ${c.hair}`,
        color: c.textSecondary,
        fontSize: 13,
      }}
    >
      <span>
        Showing <b>{showing}</b> of <b>{total}</b> {unit}
      </span>
      <span style={{ flex: 1 }} />
      {children}
    </div>
  );
}

/** A key to the colours, for the reports that print nothing but colours. */
export function ReportLegend({
  items,
}: {
  items: { swatch: string; label: string; border?: string }[];
}) {
  const c = useManagementColors();
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 14,
        flexWrap: "wrap",
        fontSize: 12.5,
        color: c.textTertiary,
      }}
    >
      {items.map((i) => (
        <span
          key={i.label}
          style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
        >
          <i
            style={{
              width: 12,
              height: 12,
              borderRadius: 3,
              background: i.swatch,
              border: `1px solid ${i.border ?? c.hair}`,
              display: "inline-block",
            }}
          />
          {i.label}
        </span>
      ))}
    </span>
  );
}
