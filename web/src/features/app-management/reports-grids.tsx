"use client";

/**
 * The four day-column reports: Daily Punch, Working Hours, Branch Wise Punch
 * and Muster.
 *
 * All four are the same shape — a person down the side, a day across the top
 * — and differ only in what one cell says: the stamps, the hours, the hours
 * at one branch, or the letter the day came to. Kept together so the shape
 * stays one shape; a muster whose columns sit a few pixels off the punch
 * report's is a muster somebody has to re-learn.
 */

import { useMemo } from "react";
import { Popover, Table, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs from "dayjs";
import {
  DASH,
  DayHead,
  ReportExports,
  ReportFoot,
  ReportLegend,
  ReportScopeBar,
  ReportShell,
  StackHead,
  StatusTag,
  TwoLine,
  WORKED_HINT,
  clock12,
  exportCsv,
  hm,
  statusLetter,
  useReportDays,
  useReportScope,
  type ReportScope,
} from "./reports-shared";
import { downloadReportPdf } from "./report-pdf";
import { punchWindow, workedIntervals } from "./attendance";
import { useManagementPunches } from "./use-management-punches";
import { useManagementDevices } from "./use-management-devices";
import { useActiveTeam } from "@/features/teams/use-teams";
import { MANAGEMENT_PAGINATION, useManagementColors } from "./ui";
import type {
  ManagementAttendanceDay,
  ManagementEmployeeWithRefs,
  ManagementPunchWithRefs,
} from "./types";

/** One person's line in any of the four grids. */
type GridRow = {
  key: string;
  employee: ManagementEmployeeWithRefs;
};

/** The two identity columns, fixed left, that every grid opens with. */
function identityColumns<T extends GridRow>(
  people: ManagementEmployeeWithRefs[],
): ColumnsType<T> {
  const departments = [
    ...new Set(people.map((p) => p.department?.name).filter(Boolean)),
  ] as string[];
  return [
    {
      title: "Employee",
      key: "employee",
      fixed: "left",
      width: 185,
      sorter: (a, b) => a.employee.name.localeCompare(b.employee.name),
      filters: people.map((p) => ({ text: p.name, value: p.id })),
      filterSearch: true,
      onFilter: (value, row) => row.employee.id === value,
      render: (_, row) => (
        <TwoLine title={row.employee.name} sub={row.employee.emp_code} />
      ),
    },
    {
      title: "Roles",
      key: "roles",
      fixed: "left",
      width: 175,
      filters: departments.map((d) => ({ text: d, value: d })),
      filterSearch: true,
      onFilter: (value, row) => row.employee.department?.name === value,
      render: (_, row) => (
        <TwoLine
          title={row.employee.designation || DASH}
          sub={row.employee.department?.name}
        />
      ),
    },
  ];
}

/** The amber wash the source puts on a day that has not finished yet. */
function todayWash(date: string, color: string): React.CSSProperties {
  return date === dayjs().format("YYYY-MM-DD")
    ? { background: color }
    : {};
}

/** The rows of a grid: the people in scope, in the order they are listed. */
function useGridRows(people: ManagementEmployeeWithRefs[]): GridRow[] {
  return useMemo(
    () => people.map((employee) => ({ key: employee.id, employee })),
    [people],
  );
}

/** Punches in the report's window, grouped by person and local day. */
function usePunchesByDay(scope: ReportScope) {
  const span = useMemo(
    () => punchWindow(scope.dayFrom, scope.dayTo),
    [scope.dayFrom, scope.dayTo],
  );
  const { data: punches, isLoading } = useManagementPunches(span);

  const byDay = useMemo(() => {
    const map = new Map<string, ManagementPunchWithRefs[]>();
    for (const p of punches ?? []) {
      const key = `${p.employee_id}|${dayjs(p.punched_at).format("YYYY-MM-DD")}`;
      const list = map.get(key);
      if (list) list.push(p);
      else map.set(key, [p]);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.punched_at.localeCompare(b.punched_at));
    }
    return map;
  }, [punches]);

  return { punches: punches ?? [], byDay, isLoading };
}

/* ------------------------------------------------------------------ */
/* Daily Punch Report                                                  */
/* ------------------------------------------------------------------ */

export function ManagementDailyPunchReport() {
  const c = useManagementColors();
  const scope = useReportScope();
  const { data: activeTeam } = useActiveTeam();
  const { byDay, isLoading } = usePunchesByDay(scope);
  const rows = useGridRows(scope.people);

  const times = (employeeId: string, date: string): string[] =>
    (byDay.get(`${employeeId}|${date}`) ?? []).map((p) =>
      dayjs(p.punched_at).format("hh:mm A"),
    );

  const columns: ColumnsType<GridRow> = [
    ...identityColumns<GridRow>(scope.people),
    ...scope.dates.map((d) => {
      const date = d.format("YYYY-MM-DD");
      return {
        title: <DayHead date={d} />,
        key: date,
        width: 118,
        align: "center" as const,
        onCell: () => ({ style: todayWash(date, c.amberSoft) }),
        render: (_: unknown, row: GridRow) => {
          const list = times(row.employee.id, date);
          if (list.length === 0)
            return <span style={{ color: c.textTertiary }}>{DASH}</span>;
          return (
            <span
              style={{
                display: "inline-flex",
                flexDirection: "column",
                gap: 1,
                fontSize: 12,
                color: c.textSecondary,
                lineHeight: 1.4,
              }}
            >
              {list.map((t, i) => (
                <span key={`${t}-${i}`}>{t}</span>
              ))}
            </span>
          );
        },
      };
    }),
  ];

  const sheet = () => ({
    head: [
      "Employee",
      "Employee ID",
      "Designation",
      "Department",
      ...scope.dates.map((d) => d.format("DD-MM-YYYY")),
    ],
    body: rows.map((r) => [
      r.employee.name,
      r.employee.emp_code,
      r.employee.designation,
      r.employee.department?.name ?? "",
      ...scope.dates.map((d) => {
        const list = times(r.employee.id, d.format("YYYY-MM-DD"));
        return list.length ? list.join(" | ") : DASH;
      }),
    ]),
  });

  return (
    <ReportShell title="Daily Punch Report" note={<Clipped scope={scope} />}>
      <ReportScopeBar
        scope={scope}
        actions={
          <ReportExports
            onExcel={() => {
              const { head, body } = sheet();
              exportCsv(`daily-punch-${scope.dayFrom}.csv`, head, body);
            }}
            onPdf={() => {
              const { head, body } = sheet();
              void downloadReportPdf({
                title: "Daily Punch Report",
                subtitle: `${scope.dayFrom} to ${scope.dayTo}`,
                teamName: activeTeam?.name,
                head,
                body,
              });
            }}
            disabled={rows.length === 0}
          />
        }
      />
      <Table<GridRow>
        size="small"
        rowKey="key"
        loading={isLoading || scope.employeesLoading}
        columns={columns}
        dataSource={rows}
        scroll={{ x: 360 + scope.dates.length * 118 }}
        pagination={MANAGEMENT_PAGINATION}
      />
    </ReportShell>
  );
}

/* ------------------------------------------------------------------ */
/* Working Hours Report                                                */
/* ------------------------------------------------------------------ */

export function ManagementWorkingHoursReport() {
  const c = useManagementColors();
  const scope = useReportScope();
  const { data: activeTeam } = useActiveTeam();
  const { dayBy, isLoading } = useReportDays(scope);
  const rows = useGridRows(scope.people);

  const dayOf = (employeeId: string, date: string) =>
    dayBy.get(`${employeeId}|${date}`);

  const totals = useMemo(() => {
    const map = new Map<string, { worked: number; broke: number }>();
    for (const r of rows) {
      let worked = 0;
      let broke = 0;
      for (const d of scope.dates) {
        const day = dayOf(r.employee.id, d.format("YYYY-MM-DD"));
        worked += day?.netMinutes ?? 0;
        broke += day?.breakMinutes ?? 0;
      }
      map.set(r.employee.id, { worked, broke });
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, scope.dates, dayBy]);

  const columns: ColumnsType<GridRow> = [
    ...identityColumns<GridRow>(scope.people),
    {
      title: <StackHead main="Total" sub="Working Hour" hint={WORKED_HINT} />,
      key: "total-work",
      width: 125,
      align: "right",
      sorter: (a, b) =>
        (totals.get(a.employee.id)?.worked ?? 0) -
        (totals.get(b.employee.id)?.worked ?? 0),
      render: (_, row) => (
        <b style={{ color: c.text }}>
          {hm(totals.get(row.employee.id)?.worked ?? 0)}
        </b>
      ),
    },
    {
      title: <StackHead main="Total" sub="Break Hour" />,
      key: "total-break",
      width: 120,
      align: "right",
      render: (_, row) => hm(totals.get(row.employee.id)?.broke ?? 0),
    },
    ...scope.dates.map((d) => {
      const date = d.format("YYYY-MM-DD");
      return {
        title: <DayHead date={d} />,
        key: date,
        width: 104,
        align: "center" as const,
        onCell: () => ({ style: todayWash(date, c.amberSoft) }),
        render: (_: unknown, row: GridRow) => {
          const day = dayOf(row.employee.id, date);
          return (
            <DayHours day={day} date={date} />
          );
        },
      };
    }),
  ];

  const sheet = () => ({
    head: [
      "Employee",
      "Employee ID",
      "Designation",
      "Department",
      "Total Working Hour",
      "Total Break Hour",
      ...scope.dates.map((d) => d.format("DD-MM-YYYY")),
    ],
    body: rows.map((r) => [
      r.employee.name,
      r.employee.emp_code,
      r.employee.designation,
      r.employee.department?.name ?? "",
      hm(totals.get(r.employee.id)?.worked ?? 0),
      hm(totals.get(r.employee.id)?.broke ?? 0),
      ...scope.dates.map((d) =>
        hm(dayOf(r.employee.id, d.format("YYYY-MM-DD"))?.netMinutes ?? 0),
      ),
    ]),
  });

  return (
    <ReportShell title="Working Hours Report" note={<Clipped scope={scope} />}>
      <ReportScopeBar
        scope={scope}
        actions={
          <ReportExports
            onExcel={() => {
              const { head, body } = sheet();
              exportCsv(`working-hours-${scope.dayFrom}.csv`, head, body);
            }}
            onPdf={() => {
              const { head, body } = sheet();
              void downloadReportPdf({
                title: "Working Hours Report",
                subtitle: `${scope.dayFrom} to ${scope.dayTo}`,
                teamName: activeTeam?.name,
                head,
                body,
              });
            }}
            disabled={rows.length === 0}
          />
        }
      />
      <Table<GridRow>
        size="small"
        rowKey="key"
        loading={isLoading || scope.employeesLoading}
        columns={columns}
        dataSource={rows}
        scroll={{ x: 600 + scope.dates.length * 104 }}
        pagination={MANAGEMENT_PAGINATION}
      />
    </ReportShell>
  );
}

/**
 * One day's hours, with the day's verdict behind it.
 *
 * The number alone cannot tell "nobody came" from "nobody was expected", and
 * the difference is the whole of whether anybody needs to do something about
 * it — so a zero carries its reason.
 */
function DayHours({
  day,
  date,
}: {
  day: ManagementAttendanceDay | undefined;
  date: string;
}) {
  const c = useManagementColors();
  if (!day) return <span style={{ color: c.textTertiary }}>{DASH}</span>;
  if (day.workedMinutes === 0) {
    return (
      <Tooltip title={`${dayjs(date).format("DD MMM")} — ${day.status.replace("-", " ")}`}>
        <span style={{ color: c.textTertiary }}>0h</span>
      </Tooltip>
    );
  }
  return (
    <Tooltip
      title={`${clock12(day.firstIn)} – ${clock12(day.lastOut)}${
        day.breakMinutes ? ` · ${hm(day.breakMinutes)} break` : ""
      }`}
    >
      <span style={{ color: c.text }}>{hm(day.netMinutes)}</span>
    </Tooltip>
  );
}

/* ------------------------------------------------------------------ */
/* Branch Wise Punch Report                                            */
/* ------------------------------------------------------------------ */

/** A person at one branch: the same person can hold two of these in a week. */
type BranchRow = GridRow & { branchId: string; branchName: string };

export function ManagementBranchPunchReport() {
  const c = useManagementColors();
  const scope = useReportScope();
  const { data: activeTeam } = useActiveTeam();
  const { punches, isLoading } = usePunchesByDay(scope);
  const { data: devices } = useManagementDevices();

  /** Which branch a reader stands in, so a punch can say where it happened. */
  const branchOfDevice = useMemo(
    () => new Map((devices ?? []).map((d) => [d.id, d.branch_id])),
    [devices],
  );

  const branchNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of scope.branches) map.set(b.value, b.label);
    return map;
  }, [scope.branches]);

  /**
   * Minutes worked at one branch on one day.
   *
   * The day is paired into working intervals first — in, out, in, out — and
   * each interval is credited to the branch of the reader that opened it.
   * Someone who starts at the warehouse and finishes at the shop shows up on
   * both lines, which is the question this report exists to answer, and the
   * two lines still add up to the working hours the other reports print for
   * that day: the break between the intervals belongs to no branch.
   *
   * A punch from a reader with no branch, or typed in by hand, is counted at
   * the person's own branch: it happened somewhere, and their own branch is
   * the only honest guess.
   */
  const minutes = useMemo(() => {
    const dayPunches = new Map<string, typeof punches>();
    const homeOf = new Map(scope.people.map((p) => [p.id, p.branch?.id ?? ""]));
    for (const p of punches) {
      if (!homeOf.has(p.employee_id)) continue;
      const key = `${p.employee_id}|${dayjs(p.punched_at).format("YYYY-MM-DD")}`;
      const list = dayPunches.get(key);
      if (list) list.push(p);
      else dayPunches.set(key, [p]);
    }
    const out = new Map<string, number>();
    for (const [key, list] of dayPunches) {
      const [employeeId, date] = key.split("|");
      const home = homeOf.get(employeeId) ?? "";
      for (const span of workedIntervals(list)) {
        const reader = span.openedBy.device_id;
        const branch = (reader ? branchOfDevice.get(reader) : null) || home || "";
        const cell = `${employeeId}|${branch}|${date}`;
        const mins = Math.max(
          0,
          Math.round(
            (new Date(span.to).getTime() - new Date(span.from).getTime()) /
              60000,
          ),
        );
        out.set(cell, (out.get(cell) ?? 0) + mins);
      }
    }
    return out;
  }, [punches, branchOfDevice, scope.people]);

  /** One line per person per branch they actually punched at. */
  const rows = useMemo((): BranchRow[] => {
    const seen = new Set<string>();
    for (const key of minutes.keys()) {
      const [employeeId, branchId] = key.split("|");
      seen.add(`${employeeId}|${branchId}`);
    }
    const out: BranchRow[] = [];
    for (const person of scope.people) {
      const mine = [...seen]
        .filter((k) => k.startsWith(`${person.id}|`))
        .map((k) => k.split("|")[1]);
      // Somebody with no punches at all still gets their own line, at their
      // own branch: a report of who was where cannot answer by omission.
      const list = mine.length ? mine : [person.branch?.id ?? ""];
      for (const branchId of list) {
        out.push({
          key: `${person.id}|${branchId}`,
          employee: person,
          branchId,
          branchName: branchNames.get(branchId) ?? "Unassigned",
        });
      }
    }
    return out;
  }, [minutes, scope.people, branchNames]);

  const at = (row: BranchRow, date: string) =>
    minutes.get(`${row.employee.id}|${row.branchId}|${date}`) ?? 0;

  const totals = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of rows) {
      let sum = 0;
      for (const d of scope.dates) sum += at(r, d.format("YYYY-MM-DD"));
      map.set(r.key, sum);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, scope.dates, minutes]);

  const columns: ColumnsType<BranchRow> = [
    ...identityColumns<BranchRow>(scope.people),
    {
      title: "Branch",
      key: "branch",
      fixed: "left",
      width: 190,
      filters: [
        ...scope.branches.map((b) => ({ text: b.label, value: b.value })),
        { text: "Unassigned", value: "" },
      ],
      onFilter: (value, row) => row.branchId === value,
      render: (_, row) => (
        <span style={{ color: c.text }}>{row.branchName}</span>
      ),
    },
    {
      title: <StackHead main="Total" sub="Working Hours" hint={WORKED_HINT} />,
      key: "total",
      width: 130,
      align: "right",
      sorter: (a, b) => (totals.get(a.key) ?? 0) - (totals.get(b.key) ?? 0),
      render: (_, row) => (
        <b style={{ color: c.text }}>{hm(totals.get(row.key) ?? 0)}</b>
      ),
    },
    ...scope.dates.map((d) => {
      const date = d.format("YYYY-MM-DD");
      return {
        title: <DayHead date={d} />,
        key: date,
        width: 104,
        align: "center" as const,
        onCell: () => ({ style: todayWash(date, c.amberSoft) }),
        render: (_: unknown, row: BranchRow) => {
          const m = at(row, date);
          return m ? (
            <span style={{ color: c.text }}>{hm(m)}</span>
          ) : (
            <span style={{ color: c.textTertiary }}>{DASH}</span>
          );
        },
      };
    }),
  ];

  const sheet = () => ({
    head: [
      "Employee",
      "Employee ID",
      "Designation",
      "Department",
      "Branch",
      "Total Working Hours",
      ...scope.dates.map((d) => d.format("DD-MM-YYYY")),
    ],
    body: rows.map((r) => [
      r.employee.name,
      r.employee.emp_code,
      r.employee.designation,
      r.employee.department?.name ?? "",
      r.branchName,
      hm(totals.get(r.key) ?? 0),
      ...scope.dates.map((d) => {
        const m = at(r, d.format("YYYY-MM-DD"));
        return m ? hm(m) : DASH;
      }),
    ]),
  });

  return (
    <ReportShell
      title="Branch Wise Punch Report"
      badge="Beta"
      note={<Clipped scope={scope} />}
    >
      <ReportScopeBar
        scope={scope}
        masterSwitch={false}
        actions={
          <ReportExports
            onExcel={() => {
              const { head, body } = sheet();
              exportCsv(`branch-wise-punch-${scope.dayFrom}.csv`, head, body);
            }}
            onPdf={() => {
              const { head, body } = sheet();
              void downloadReportPdf({
                title: "Branch Wise Punch Report",
                subtitle: `${scope.dayFrom} to ${scope.dayTo}`,
                teamName: activeTeam?.name,
                head,
                body,
              });
            }}
            disabled={rows.length === 0}
          />
        }
      />
      <Table<BranchRow>
        size="small"
        rowKey="key"
        loading={isLoading || scope.employeesLoading}
        columns={columns}
        dataSource={rows}
        scroll={{ x: 790 + scope.dates.length * 104 }}
        pagination={MANAGEMENT_PAGINATION}
      />
      <ReportFoot showing={rows.length} total={rows.length} unit="lines">
        <span style={{ fontSize: 12.5 }}>
          A person who punched at two branches holds a line for each.
        </span>
      </ReportFoot>
    </ReportShell>
  );
}

/* ------------------------------------------------------------------ */
/* Muster Report                                                       */
/* ------------------------------------------------------------------ */

export function ManagementMusterReport() {
  const c = useManagementColors();
  const scope = useReportScope();
  const { data: activeTeam } = useActiveTeam();
  const { dayBy, isLoading } = useReportDays(scope);
  const { byDay } = usePunchesByDay(scope);
  const rows = useGridRows(scope.people);

  const dayOf = (employeeId: string, date: string) =>
    dayBy.get(`${employeeId}|${date}`);

  /** The six counts down the left of a muster sheet, per person. */
  const tally = useMemo(() => {
    const map = new Map<
      string,
      {
        full: number;
        half: number;
        absent: number;
        weekOff: number;
        leave: number;
        holiday: number;
      }
    >();
    for (const r of rows) {
      const t = { full: 0, half: 0, absent: 0, weekOff: 0, leave: 0, holiday: 0 };
      for (const d of scope.dates) {
        const day = dayOf(r.employee.id, d.format("YYYY-MM-DD"));
        switch (day?.status) {
          case "present":
            t.full += 1;
            break;
          case "half-day":
            t.half += 1;
            break;
          case "absent":
          case "leave-unpaid":
            t.absent += 1;
            break;
          case "week-off":
            t.weekOff += 1;
            break;
          case "leave":
            t.leave += 1;
            break;
          case "holiday":
            t.holiday += 1;
            break;
          default:
            break;
        }
      }
      map.set(r.employee.id, t);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, scope.dates, dayBy]);

  const count = (
    key: "full" | "half" | "absent" | "weekOff" | "leave" | "holiday",
  ) => ({
    width: 92,
    align: "center" as const,
    render: (_: unknown, row: GridRow) => tally.get(row.employee.id)?.[key] ?? 0,
  });

  const columns: ColumnsType<GridRow> = [
    ...identityColumns<GridRow>(scope.people),
    { title: <StackHead main="Full" sub="Days" />, key: "full", ...count("full") },
    { title: <StackHead main="Half" sub="Days" />, key: "half", ...count("half") },
    {
      title: <StackHead main="Absent" sub="Days" />,
      key: "absent",
      ...count("absent"),
    },
    { title: "Week Off", key: "wo", ...count("weekOff") },
    { title: "Leaves", key: "leave", ...count("leave") },
    { title: "Holidays", key: "holiday", ...count("holiday") },
    ...scope.dates.map((d) => {
      const date = d.format("YYYY-MM-DD");
      return {
        title: <DayHead date={d} />,
        key: date,
        width: 78,
        align: "center" as const,
        onCell: () => ({ style: todayWash(date, c.amberSoft) }),
        render: (_: unknown, row: GridRow) => {
          const day = dayOf(row.employee.id, date);
          if (!day) return <span style={{ color: c.textTertiary }}>{DASH}</span>;
          const punches = byDay.get(`${row.employee.id}|${date}`) ?? [];
          return (
            <Popover
              trigger="hover"
              content={
                <div style={{ fontSize: 12.5, maxWidth: 240 }}>
                  <div style={{ fontWeight: 600, marginBottom: 4 }}>
                    {row.employee.name} · {d.format("DD MMM YYYY")}
                  </div>
                  <div>
                    {clock12(day.firstIn)} – {clock12(day.lastOut)} ·{" "}
                    {hm(day.netMinutes)} worked
                  </div>
                  <div style={{ color: c.textTertiary }}>
                    {punches.length} {punches.length === 1 ? "punch" : "punches"}
                    {day.overridden ? " · set by hand" : ""}
                  </div>
                </div>
              }
            >
              <span>
                <StatusTag status={day.status}>
                  {statusLetter(day.status)}
                </StatusTag>
              </span>
            </Popover>
          );
        },
      };
    }),
  ];

  const sheet = () => ({
    head: [
      "Employee",
      "Employee ID",
      "Designation",
      "Department",
      "Full Days",
      "Half Days",
      "Absent Days",
      "Week Off",
      "Leaves",
      "Holidays",
      ...scope.dates.map((d) => d.format("DD-MM-YYYY")),
    ],
    body: rows.map((r) => {
      const t = tally.get(r.employee.id);
      return [
        r.employee.name,
        r.employee.emp_code,
        r.employee.designation,
        r.employee.department?.name ?? "",
        t?.full ?? 0,
        t?.half ?? 0,
        t?.absent ?? 0,
        t?.weekOff ?? 0,
        t?.leave ?? 0,
        t?.holiday ?? 0,
        ...scope.dates.map((d) => {
          const day = dayOf(r.employee.id, d.format("YYYY-MM-DD"));
          return day ? statusLetter(day.status) : DASH;
        }),
      ];
    }),
  });

  return (
    <ReportShell title="Muster Report" note={<Clipped scope={scope} />}>
      <ReportScopeBar
        scope={scope}
        actions={
          <ReportExports
            onExcel={() => {
              const { head, body } = sheet();
              exportCsv(`muster-${scope.dayFrom}.csv`, head, body);
            }}
            onPdf={() => {
              const { head, body } = sheet();
              void downloadReportPdf({
                title: "Muster Report",
                subtitle: `${scope.dayFrom} to ${scope.dayTo}`,
                teamName: activeTeam?.name,
                head,
                body,
                numeric: [4, 5, 6, 7, 8, 9],
              });
            }}
            disabled={rows.length === 0}
          />
        }
      />
      <Table<GridRow>
        size="small"
        rowKey="key"
        loading={isLoading || scope.employeesLoading}
        columns={columns}
        dataSource={rows}
        scroll={{ x: 920 + scope.dates.length * 78 }}
        pagination={MANAGEMENT_PAGINATION}
      />
      <ReportFoot showing={rows.length} total={scope.people.length} unit="employees">
        <ReportLegend
          items={[
            { swatch: c.greenSoft, label: "FD — full day" },
            { swatch: c.amberSoft, label: "HD — half day" },
            { swatch: c.redSoft, label: "A — absent · LWP" },
            { swatch: c.blueSoft, label: "PL — paid leave" },
            { swatch: c.bg, label: "WO / H — off" },
          ]}
        />
      </ReportFoot>
    </ReportShell>
  );
}

/** Says so, when a long range was cut to what a grid can show. */
function Clipped({ scope }: { scope: ReportScope }) {
  const c = useManagementColors();
  if (!scope.clipped) return null;
  return (
    <span style={{ fontSize: 12.5, color: c.amber }}>
      Showing the first {scope.dates.length} days of the range
    </span>
  );
}
