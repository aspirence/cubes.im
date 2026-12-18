"use client";

/**
 * Attendance Master and Shift Wise Report — a line per person per day.
 *
 * The two answer different questions off the same days: the master says what
 * the day came to, the shift report says what it was supposed to be. Kept
 * side by side in one file because the second is the first with the roster
 * resolved, and splitting them invites the two to drift.
 */

import { useMemo } from "react";
import { Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs from "dayjs";
import {
  DASH,
  ReportExports,
  ReportScopeBar,
  ReportShell,
  StackHead,
  StatusTag,
  TwoLine,
  WORKED_HINT,
  clock12,
  exportCsv,
  hm,
  statusLabel,
  useReportDays,
  useReportScope,
} from "./reports-shared";
import { downloadReportPdf } from "./report-pdf";
import { useManagementShifts } from "./use-management-org";
import { useManagementRoster } from "./use-management-roster";
import { useActiveTeam } from "@/features/teams/use-teams";
import { MANAGEMENT_PAGINATION, useManagementColors } from "./ui";
import type {
  AttendanceStatus,
  ManagementAttendanceDay,
  ManagementEmployeeWithRefs,
  ManagementShift,
} from "./types";

/** One line of either report: a person, a day, and what became of it. */
type DayRow = {
  key: string;
  employee: ManagementEmployeeWithRefs;
  date: string;
  day: ManagementAttendanceDay;
};

/** `11:00 AM` from a `HH:MM:SS` column, or a dash for an open shift. */
function shiftClock(time: string | null | undefined): string {
  if (!time) return DASH;
  const d = dayjs(`2000-01-01T${time}`);
  return d.isValid() ? d.format("hh:mm A") : DASH;
}

/** The lines, newest day first, which is the order somebody checks them in. */
function useDayRows(
  people: ManagementEmployeeWithRefs[],
  days: ManagementAttendanceDay[],
): DayRow[] {
  return useMemo(() => {
    const byId = new Map(people.map((p) => [p.id, p]));
    const rows: DayRow[] = [];
    for (const day of days) {
      const employee = byId.get(day.employeeId);
      if (!employee) continue;
      rows.push({
        key: `${day.employeeId}|${day.date}`,
        employee,
        date: day.date,
        day,
      });
    }
    rows.sort(
      (a, b) =>
        b.date.localeCompare(a.date) || a.employee.name.localeCompare(b.employee.name),
    );
    return rows;
  }, [people, days]);
}

/** The two identity columns every report opens with, fixed to the left. */
function identityColumns(
  people: ManagementEmployeeWithRefs[],
): ColumnsType<DayRow> {
  const departments = [
    ...new Set(people.map((p) => p.department?.name).filter(Boolean)),
  ] as string[];
  return [
    {
      title: "Employee",
      key: "employee",
      fixed: "left",
      width: 190,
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
      width: 180,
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

/** The date and weekday pair, which both reports carry in the same place. */
function dateColumns(): ColumnsType<DayRow> {
  return [
    {
      title: "Date",
      key: "date",
      width: 120,
      sorter: (a, b) => a.date.localeCompare(b.date),
      render: (_, row) => dayjs(row.date).format("DD-MM-YYYY"),
    },
    {
      title: "Day",
      key: "day",
      width: 110,
      render: (_, row) => dayjs(row.date).format("dddd"),
    },
  ];
}

const STATUS_FILTERS: { text: string; value: AttendanceStatus }[] = [
  { text: "Full Day", value: "present" },
  { text: "Half Day", value: "half-day" },
  { text: "Absent", value: "absent" },
  { text: "Paid Leave", value: "leave" },
  { text: "Leave Without Pay", value: "leave-unpaid" },
  { text: "Week Off", value: "week-off" },
  { text: "Holiday", value: "holiday" },
  { text: "Not marked", value: "not-marked" },
];

/* ------------------------------------------------------------------ */
/* Attendance Master                                                   */
/* ------------------------------------------------------------------ */

export function ManagementAttendanceMasterReport() {
  const c = useManagementColors();
  const scope = useReportScope();
  const { data: activeTeam } = useActiveTeam();
  const { days, isLoading } = useReportDays(scope);
  const rows = useDayRows(scope.people, days);

  const columns: ColumnsType<DayRow> = [
    ...identityColumns(scope.people),
    ...dateColumns(),
    {
      title: "First Punch",
      key: "in",
      width: 120,
      render: (_, row) => clock12(row.day.firstIn),
    },
    {
      title: "Last Punch",
      key: "out",
      width: 120,
      render: (_, row) => clock12(row.day.lastOut),
    },
    {
      title: <StackHead main="Total" sub="Working Hours" hint={WORKED_HINT} />,
      key: "work",
      width: 130,
      align: "right",
      sorter: (a, b) => a.day.netMinutes - b.day.netMinutes,
      render: (_, row) =>
        row.day.workedMinutes ? hm(row.day.netMinutes) : DASH,
    },
    {
      title: <StackHead main="Total" sub="Break Hours" />,
      key: "break",
      width: 125,
      align: "right",
      render: (_, row) =>
        row.day.breakMinutes ? hm(row.day.breakMinutes) : DASH,
    },
    {
      title: "Status",
      key: "status",
      width: 120,
      filters: STATUS_FILTERS,
      onFilter: (value, row) => row.day.status === value,
      render: (_, row) => (
        <span
          style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          title={row.day.overridden ? "Set by hand" : undefined}
        >
          <StatusTag status={row.day.status} />
          {row.day.overridden ? (
            <span style={{ color: "#c52031", fontSize: 11, fontWeight: 700 }}>
              •
            </span>
          ) : null}
        </span>
      ),
    },
  ];

  const sheet = () => ({
    head: [
      "Employee",
      "Employee ID",
      "Designation",
      "Department",
      "Date",
      "Day",
      "First Punch",
      "Last Punch",
      "Total Working Hours",
      "Total Break Hours",
      "Status",
    ],
    body: rows.map((r) => [
      r.employee.name,
      r.employee.emp_code,
      r.employee.designation,
      r.employee.department?.name ?? "",
      dayjs(r.date).format("DD-MM-YYYY"),
      dayjs(r.date).format("dddd"),
      clock12(r.day.firstIn),
      clock12(r.day.lastOut),
      r.day.workedMinutes ? hm(r.day.netMinutes) : DASH,
      r.day.breakMinutes ? hm(r.day.breakMinutes) : DASH,
      statusLabel(r.day.status),
    ]),
  });

  const label = `${scope.dayFrom} to ${scope.dayTo}`;

  return (
    <ReportShell
      title="Attendance Master"
      note={
        scope.clipped ? (
          <span style={{ fontSize: 12.5, color: c.amber }}>
            Showing the first {scope.dates.length} days of the range
          </span>
        ) : null
      }
    >
      <ReportScopeBar
        scope={scope}
        actions={
          <ReportExports
            onExcel={() => {
              const { head, body } = sheet();
              exportCsv(`attendance-master-${scope.dayFrom}.csv`, head, body);
            }}
            onPdf={() => {
              const { head, body } = sheet();
              void downloadReportPdf({
                title: "Attendance Master",
                subtitle: label,
                teamName: activeTeam?.name,
                head,
                body,
                numeric: [8, 9],
              });
            }}
            disabled={rows.length === 0}
          />
        }
      />
      <Table<DayRow>
        size="small"
        rowKey="key"
        loading={isLoading || scope.employeesLoading}
        columns={columns}
        dataSource={rows}
        scroll={{ x: 1200 }}
        pagination={MANAGEMENT_PAGINATION}
      />
    </ReportShell>
  );
}

/* ------------------------------------------------------------------ */
/* Shift Wise Report                                                   */
/* ------------------------------------------------------------------ */

/** What a person was rostered on for a day, and what that shift says. */
type ShiftOfDay = { label: string; shift: ManagementShift | null; weekOff: boolean };

export function ManagementShiftWiseReport() {
  const c = useManagementColors();
  const scope = useReportScope();
  const { data: activeTeam } = useActiveTeam();
  const { days, isLoading } = useReportDays(scope);
  const rows = useDayRows(scope.people, days);

  const { data: shifts } = useManagementShifts();
  const { data: roster } = useManagementRoster(scope.dayFrom, scope.dayTo);

  const shiftById = useMemo(
    () => new Map((shifts ?? []).map((s) => [s.id, s])),
    [shifts],
  );
  const rosterBy = useMemo(
    () =>
      new Map((roster ?? []).map((r) => [`${r.employee_id}|${r.on_date}`, r])),
    [roster],
  );

  /**
   * The shift a day was meant to run to.
   *
   * The roster wins where it has an opinion, because that is the whole of
   * what a roster is; otherwise the person's standing assignment. A rostered
   * week off is not a shift at all, and saying "Default Shift" against a day
   * somebody was told not to come in would be a lie with a time on it.
   */
  const shiftFor = (row: DayRow): ShiftOfDay => {
    const rostered = rosterBy.get(`${row.employee.id}|${row.date}`);
    if (rostered?.week_off) return { label: "Week Off", shift: null, weekOff: true };
    const id = rostered?.shift_id ?? row.employee.shift_id;
    const shift = id ? (shiftById.get(id) ?? null) : null;
    return { label: shift?.name ?? DASH, shift, weekOff: false };
  };

  const columns: ColumnsType<DayRow> = [
    ...identityColumns(scope.people),
    ...dateColumns(),
    {
      title: "Shift",
      key: "shift",
      width: 150,
      filters: [
        ...(shifts ?? []).map((s) => ({ text: s.name, value: s.id })),
        { text: "Week Off", value: "week-off" },
      ],
      onFilter: (value, row) => {
        const of = shiftFor(row);
        return value === "week-off" ? of.weekOff : of.shift?.id === value;
      },
      render: (_, row) => {
        const of = shiftFor(row);
        return (
          <span style={{ color: of.weekOff ? c.textTertiary : c.text }}>
            {of.label}
          </span>
        );
      },
    },
    {
      title: "From",
      key: "from",
      width: 110,
      render: (_, row) => shiftClock(shiftFor(row).shift?.start_time),
    },
    {
      title: "To",
      key: "to",
      width: 110,
      render: (_, row) => shiftClock(shiftFor(row).shift?.end_time),
    },
    {
      title: "Break From",
      key: "breakFrom",
      width: 115,
      render: (_, row) => shiftClock(shiftFor(row).shift?.break_start),
    },
    {
      title: "Break To",
      key: "breakTo",
      width: 110,
      render: (_, row) => shiftClock(shiftFor(row).shift?.break_end),
    },
    {
      title: "First Punch",
      key: "in",
      width: 115,
      render: (_, row) => clock12(row.day.firstIn),
    },
    {
      title: "Last Punch",
      key: "out",
      width: 115,
      render: (_, row) => clock12(row.day.lastOut),
    },
    {
      title: <StackHead main="Total" sub="Working Hours" hint={WORKED_HINT} />,
      key: "work",
      width: 130,
      align: "right",
      sorter: (a, b) => a.day.netMinutes - b.day.netMinutes,
      render: (_, row) =>
        row.day.workedMinutes ? hm(row.day.netMinutes) : DASH,
    },
    {
      title: <StackHead main="Total" sub="Break Hours" />,
      key: "break",
      width: 125,
      align: "right",
      render: (_, row) =>
        row.day.breakMinutes ? hm(row.day.breakMinutes) : DASH,
    },
  ];

  const sheet = () => ({
    head: [
      "Employee",
      "Employee ID",
      "Designation",
      "Department",
      "Date",
      "Day",
      "Shift",
      "From",
      "To",
      "Break From",
      "Break To",
      "First Punch",
      "Last Punch",
      "Total Working Hours",
      "Total Break Hours",
    ],
    body: rows.map((r) => {
      const of = shiftFor(r);
      return [
        r.employee.name,
        r.employee.emp_code,
        r.employee.designation,
        r.employee.department?.name ?? "",
        dayjs(r.date).format("DD-MM-YYYY"),
        dayjs(r.date).format("dddd"),
        of.label,
        shiftClock(of.shift?.start_time),
        shiftClock(of.shift?.end_time),
        shiftClock(of.shift?.break_start),
        shiftClock(of.shift?.break_end),
        clock12(r.day.firstIn),
        clock12(r.day.lastOut),
        r.day.workedMinutes ? hm(r.day.netMinutes) : DASH,
        r.day.breakMinutes ? hm(r.day.breakMinutes) : DASH,
      ];
    }),
  });

  return (
    <ReportShell
      title="Shift Wise Report"
      note={
        scope.clipped ? (
          <span style={{ fontSize: 12.5, color: c.amber }}>
            Showing the first {scope.dates.length} days of the range
          </span>
        ) : null
      }
    >
      <ReportScopeBar
        scope={scope}
        actions={
          <ReportExports
            onExcel={() => {
              const { head, body } = sheet();
              exportCsv(`shift-wise-${scope.dayFrom}.csv`, head, body);
            }}
            onPdf={() => {
              const { head, body } = sheet();
              void downloadReportPdf({
                title: "Shift Wise Report",
                subtitle: `${scope.dayFrom} to ${scope.dayTo}`,
                teamName: activeTeam?.name,
                head,
                body,
                numeric: [13, 14],
              });
            }}
            disabled={rows.length === 0}
          />
        }
      />
      <Table<DayRow>
        size="small"
        rowKey="key"
        loading={isLoading || scope.employeesLoading}
        columns={columns}
        dataSource={rows}
        scroll={{ x: 1700 }}
        pagination={MANAGEMENT_PAGINATION}
      />
    </ReportShell>
  );
}
