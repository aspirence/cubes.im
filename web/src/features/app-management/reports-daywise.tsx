"use client";

/**
 * Employee Day Wise Master — one card per person, one column per day.
 *
 * The only report in the set that turns the grid on its side, and it is the
 * right way up for the question it answers: not "who was absent on the 4th"
 * but "what happened to this person all month". Nine lines down the side —
 * what the day came to, how late it started, when it started, how long it
 * ran, how often they went out — are read as one shape, and a person whose
 * month is going wrong is visible before anybody adds anything up.
 */

import { useMemo, useState } from "react";
import { Button, Popover, Select, Tooltip } from "antd";
import dayjs from "dayjs";
import {
  DASH,
  ReportExports,
  ReportFoot,
  ReportLegend,
  ReportScopeBar,
  ReportShell,
  WORKED_HINT,
  clock12,
  exportCsv,
  hm,
  statusLabel,
  useReportDays,
  useReportScope,
} from "./reports-shared";
import { downloadReportPdf } from "./report-pdf";
import { earlyMinutesFor, punchWindow } from "./attendance";
import { useManagementPunches } from "./use-management-punches";
import { useManagementShifts } from "./use-management-org";
import {
  managementSetting,
  useManagementSettings,
} from "./use-management-settings";
import { useActiveTeam } from "@/features/teams/use-teams";
import { MIcon, NoDataFound, useManagementColors } from "./ui";
import type {
  AttendanceStatus,
  ManagementAttendanceDay,
  ManagementEmployeeWithRefs,
  ManagementPunchWithRefs,
  ManagementShift,
} from "./types";

/** How many cards fit on a page before the browser starts to feel it. */
const PAGE_SIZE = 10;

const STATUS_CHOICES: { value: AttendanceStatus | "all"; label: string }[] = [
  { value: "all", label: "All days" },
  { value: "present", label: "Full days" },
  { value: "half-day", label: "Half days" },
  { value: "absent", label: "Absent days" },
  { value: "leave", label: "Leave" },
  { value: "leave-unpaid", label: "Leave without pay" },
  { value: "week-off", label: "Week offs" },
  { value: "holiday", label: "Holidays" },
];

export function ManagementDayWiseMasterReport() {
  const c = useManagementColors();
  const scope = useReportScope();
  const { data: activeTeam } = useActiveTeam();
  const { dayBy, isLoading } = useReportDays(scope);
  const { data: settings } = useManagementSettings();
  const { data: shifts } = useManagementShifts();

  const span = useMemo(
    () => punchWindow(scope.dayFrom, scope.dayTo),
    [scope.dayFrom, scope.dayTo],
  );
  const { data: punches } = useManagementPunches(span);

  const [page, setPage] = useState(1);
  const [people, setPeople] = useState<string[]>([]);
  const [roles, setRoles] = useState<string[]>([]);
  const [onlyStatus, setOnlyStatus] = useState<AttendanceStatus | "all">("all");

  const fullDayMins = managementSetting(settings, "full_day_mins");

  const shiftById = useMemo(
    () => new Map((shifts ?? []).map((s) => [s.id, s])),
    [shifts],
  );

  const punchesByDay = useMemo(() => {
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

  const departments = useMemo(
    () =>
      [
        ...new Set(scope.people.map((p) => p.department?.name).filter(Boolean)),
      ] as string[],
    [scope.people],
  );

  const shown = useMemo(
    () =>
      scope.people.filter(
        (p) =>
          (people.length === 0 || people.includes(p.id)) &&
          (roles.length === 0 ||
            (p.department?.name ? roles.includes(p.department.name) : false)),
      ),
    [scope.people, people, roles],
  );

  /**
   * Which days a card shows.
   *
   * Narrowing to one kind of day keeps the card's shape — the same nine
   * lines — and drops the columns that are not the question. Showing a
   * filtered month as a fresh grid of three columns would lose the one thing
   * the card has, which is that a month is read at a glance.
   */
  const datesFor = (employeeId: string) =>
    onlyStatus === "all"
      ? scope.dates
      : scope.dates.filter(
          (d) =>
            dayBy.get(`${employeeId}|${d.format("YYYY-MM-DD")}`)?.status ===
            onlyStatus,
        );

  const pageRows = shown.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const sheet = () => {
    const head = [
      "Employee",
      "Employee ID",
      "Designation",
      "Department",
      "Line",
      ...scope.dates.map((d) => d.format("DD-MM-YYYY")),
    ];
    const body: (string | number)[][] = [];
    for (const person of shown) {
      const lines: [string, (d: dayjs.Dayjs) => string][] = [
        ["Status", (d) => cellStatus(person.id, d)],
        ["Late In", (d) => cellLate(person.id, d)],
        ["Early Out", (d) => cellEarly(person.id, d)],
        ["First Punch", (d) => clock12(dayOf(person.id, d)?.firstIn)],
        ["Last Punch", (d) => clock12(dayOf(person.id, d)?.lastOut)],
        ["Working Hours", (d) => cellWorked(person.id, d)],
        ["Excess Hours", (d) => cellExcess(person.id, d)],
        ["Break Hours", (d) => cellBreak(person.id, d)],
        ["Punches", (d) => String(dayOf(person.id, d)?.punchCount ?? 0)],
      ];
      for (const [label, value] of lines) {
        body.push([
          person.name,
          person.emp_code,
          person.designation,
          person.department?.name ?? "",
          label,
          ...scope.dates.map(value),
        ]);
      }
    }
    return { head, body };
  };

  const dayOf = (employeeId: string, d: dayjs.Dayjs) =>
    dayBy.get(`${employeeId}|${d.format("YYYY-MM-DD")}`);

  const shiftOf = (employee: ManagementEmployeeWithRefs): ManagementShift | null =>
    employee.shift_id ? (shiftById.get(employee.shift_id) ?? null) : null;

  const cellStatus = (employeeId: string, d: dayjs.Dayjs) => {
    const day = dayOf(employeeId, d);
    return day ? statusLabel(day.status) : DASH;
  };
  const cellLate = (employeeId: string, d: dayjs.Dayjs) => {
    const day = dayOf(employeeId, d);
    return day?.lateMinutes ? hm(day.lateMinutes) : DASH;
  };
  const cellEarly = (employeeId: string, d: dayjs.Dayjs) => {
    const person = scope.people.find((p) => p.id === employeeId);
    const day = dayOf(employeeId, d);
    if (!person || !day?.lastOut) return DASH;
    const m = earlyMinutesFor(day.lastOut, shiftOf(person));
    return m ? hm(m) : DASH;
  };
  const cellWorked = (employeeId: string, d: dayjs.Dayjs) => {
    const day = dayOf(employeeId, d);
    return day?.workedMinutes ? hm(day.netMinutes) : DASH;
  };
  const cellExcess = (employeeId: string, d: dayjs.Dayjs) => {
    const day = dayOf(employeeId, d);
    const over = (day?.netMinutes ?? 0) - fullDayMins;
    return over > 0 ? hm(over) : DASH;
  };
  const cellBreak = (employeeId: string, d: dayjs.Dayjs) => {
    const day = dayOf(employeeId, d);
    return day?.breakMinutes ? hm(day.breakMinutes) : DASH;
  };

  return (
    <ReportShell
      title="Employee Day Wise Master"
      note={
        <span style={{ fontSize: 12.5, color: c.textTertiary }}>
          {scope.dates[0].format("D MMM")} –{" "}
          {scope.dates[scope.dates.length - 1].format("D MMM YYYY")}
        </span>
      }
    >
      <ReportScopeBar
        scope={scope}
        masterSwitch={false}
        onSearch={() => setPage(1)}
        actions={
          <ReportExports
            onExcel={() => {
              const { head, body } = sheet();
              exportCsv(`day-wise-master-${scope.dayFrom}.csv`, head, body);
            }}
            onPdf={() => {
              const { head, body } = sheet();
              void downloadReportPdf({
                title: "Employee Day Wise Master",
                subtitle: `${scope.dayFrom} to ${scope.dayTo}`,
                teamName: activeTeam?.name,
                head,
                body,
              });
            }}
            disabled={shown.length === 0}
          />
        }
      />

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          flexWrap: "wrap",
          padding: "10px 16px",
          borderBottom: `1px solid ${c.hair}`,
          background: c.bg,
        }}
      >
        <Select
          mode="multiple"
          allowClear
          maxTagCount={1}
          style={{ minWidth: 200 }}
          placeholder="Employees"
          value={people}
          onChange={(v) => {
            setPeople(v);
            setPage(1);
          }}
          options={scope.people.map((p) => ({ value: p.id, label: p.name }))}
          filterOption={(input, option) =>
            String(option?.label ?? "").toLowerCase().includes(input.toLowerCase())
          }
        />
        <Select
          mode="multiple"
          allowClear
          maxTagCount={1}
          style={{ minWidth: 190 }}
          placeholder="Roles"
          value={roles}
          onChange={(v) => {
            setRoles(v);
            setPage(1);
          }}
          options={departments.map((d) => ({ value: d, label: d }))}
        />
        <Select
          style={{ width: 180 }}
          value={onlyStatus}
          onChange={setOnlyStatus}
          options={STATUS_CHOICES}
        />
        <span style={{ flex: 1 }} />
        {scope.clipped ? (
          <span style={{ fontSize: 12.5, color: c.amber }}>
            Showing the first {scope.dates.length} days of the range
          </span>
        ) : null}
      </div>

      <div style={{ padding: "14px 16px", display: "grid", gap: 14 }}>
        {isLoading || scope.employeesLoading ? null : pageRows.length === 0 ? (
          <NoDataFound label="Nobody matches these filters" />
        ) : (
          pageRows.map((person) => (
            <EmployeeCard
              key={person.id}
              employee={person}
              dates={datesFor(person.id)}
              dayOf={(d) => dayOf(person.id, d)}
              punchesOf={(d) =>
                punchesByDay.get(`${person.id}|${d.format("YYYY-MM-DD")}`) ?? []
              }
              shift={shiftOf(person)}
              fullDayMins={fullDayMins}
            />
          ))
        )}
      </div>

      <ReportFoot showing={pageRows.length} total={shown.length} unit="employees">
        <ReportLegend
          items={[
            { swatch: c.blueSoft, label: "Half day" },
            { swatch: c.redSoft, label: "Absent / missing punch" },
            { swatch: c.bg, label: "Leave · week off · holiday" },
            { swatch: c.amberSoft, label: "Late in / early out" },
          ]}
        />
        <span style={{ display: "inline-flex", gap: 6 }}>
          <Button
            size="small"
            disabled={page === 1}
            onClick={() => setPage((p) => p - 1)}
          >
            Previous
          </Button>
          <Button
            size="small"
            disabled={page * PAGE_SIZE >= shown.length}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </span>
      </ReportFoot>
    </ReportShell>
  );
}

/* ------------------------------------------------------------------ */
/* One person's card                                                   */
/* ------------------------------------------------------------------ */

function EmployeeCard({
  employee,
  dates,
  dayOf,
  punchesOf,
  shift,
  fullDayMins,
}: {
  employee: ManagementEmployeeWithRefs;
  dates: dayjs.Dayjs[];
  dayOf: (d: dayjs.Dayjs) => ManagementAttendanceDay | undefined;
  punchesOf: (d: dayjs.Dayjs) => ManagementPunchWithRefs[];
  shift: ManagementShift | null;
  fullDayMins: number;
}) {
  const c = useManagementColors();

  /** The month in one line, for the Summary button. */
  const summary = useMemo(() => {
    let worked = 0;
    let broke = 0;
    let late = 0;
    let lateDays = 0;
    let punches = 0;
    const counts: Partial<Record<AttendanceStatus, number>> = {};
    for (const d of dates) {
      const day = dayOf(d);
      if (!day) continue;
      worked += day.netMinutes;
      broke += day.breakMinutes;
      late += day.lateMinutes;
      if (day.lateMinutes > 0) lateDays += 1;
      punches += day.punchCount;
      counts[day.status] = (counts[day.status] ?? 0) + 1;
    }
    return { worked, broke, late, lateDays, punches, counts };
  }, [dates, dayOf]);

  const head: React.CSSProperties = {
    position: "sticky",
    left: 0,
    zIndex: 2,
    background: c.panel,
    textAlign: "left",
    fontWeight: 500,
    fontSize: 12.5,
    color: c.textSecondary,
    padding: "5px 10px",
    borderRight: `1px solid ${c.hair}`,
    borderBottom: `1px solid ${c.hair}`,
    minWidth: 120,
    whiteSpace: "nowrap",
  };
  const cell: React.CSSProperties = {
    padding: "5px 8px",
    borderBottom: `1px solid ${c.hair}`,
    borderRight: `1px solid ${c.hair}`,
    fontSize: 12,
    textAlign: "center",
    whiteSpace: "nowrap",
    minWidth: 92,
    color: c.textSecondary,
  };

  const row = (
    label: React.ReactNode,
    render: (d: dayjs.Dayjs) => React.ReactNode,
    tint?: (d: dayjs.Dayjs) => string | undefined,
  ) => (
    <tr>
      <th scope="row" style={head}>
        {label}
      </th>
      {dates.map((d) => (
        <td
          key={d.format("YYYY-MM-DD")}
          style={{ ...cell, background: tint?.(d) }}
        >
          {render(d)}
        </td>
      ))}
    </tr>
  );

  const dash = <span style={{ color: c.textTertiary }}>{DASH}</span>;

  /** The soft wash a status gives its whole column, as the source does. */
  const statusWash = (d: dayjs.Dayjs): string | undefined => {
    const day = dayOf(d);
    switch (day?.status) {
      case "half-day":
        return c.blueSoft;
      case "absent":
      case "leave-unpaid":
        return c.redSoft;
      case "leave":
      case "week-off":
      case "holiday":
        return c.bg;
      default:
        return undefined;
    }
  };

  return (
    <section
      style={{
        border: `1px solid ${c.hair}`,
        borderRadius: 10,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 20,
          flexWrap: "wrap",
          padding: "10px 14px",
          background: c.bg,
          borderBottom: `1px solid ${c.hair}`,
        }}
      >
        <span style={{ display: "inline-flex", flexDirection: "column" }}>
          <b style={{ color: c.text, fontSize: 13.5 }}>{employee.name}</b>
          <span style={{ color: c.textTertiary, fontSize: 11.5 }}>
            {employee.emp_code}
          </span>
        </span>
        <span style={{ display: "inline-flex", flexDirection: "column" }}>
          <span style={{ color: c.text, fontSize: 13 }}>
            {employee.designation || DASH}
          </span>
          <span style={{ color: c.textTertiary, fontSize: 11.5 }}>
            {employee.department?.name ?? DASH}
          </span>
        </span>
        <span style={{ flex: 1 }} />
        <Popover
          trigger="click"
          placement="bottomRight"
          title={`${employee.name} — this range`}
          content={
            <div style={{ fontSize: 12.5, display: "grid", gap: 4, minWidth: 220 }}>
              <Line label="Days shown" value={String(dates.length)} />
              <Line label="Full days" value={String(summary.counts.present ?? 0)} />
              <Line label="Half days" value={String(summary.counts["half-day"] ?? 0)} />
              <Line label="Absent" value={String(summary.counts.absent ?? 0)} />
              <Line label="Leave" value={String(summary.counts.leave ?? 0)} />
              <Line
                label="Week off / holiday"
                value={String(
                  (summary.counts["week-off"] ?? 0) +
                    (summary.counts.holiday ?? 0),
                )}
              />
              <Line label="Worked" value={hm(summary.worked)} />
              <Line label="Breaks" value={hm(summary.broke)} />
              <Line
                label="Late"
                value={`${summary.lateDays} ${summary.lateDays === 1 ? "day" : "days"} · ${hm(summary.late)}`}
              />
              <Line label="Punches" value={String(summary.punches)} />
            </div>
          }
        >
          <Button size="small" icon={<MIcon name="summarize" size={15} />}>
            Summary
          </Button>
        </Popover>
      </div>

      <div style={{ overflowX: "auto" }}>
        {dates.length === 0 ? (
          <div
            style={{
              padding: "18px 14px",
              fontSize: 12.5,
              color: c.textTertiary,
            }}
          >
            No day in this range matches the filter.
          </div>
        ) : (
          <table style={{ borderCollapse: "separate", borderSpacing: 0 }}>
            <thead>
              <tr>
                <th style={{ ...head, background: c.bg, zIndex: 3 }}>Date</th>
                {dates.map((d) => (
                  <th
                    key={d.format("YYYY-MM-DD")}
                    style={{
                      ...cell,
                      background: c.bg,
                      fontWeight: 600,
                      color: c.text,
                    }}
                  >
                    <span style={{ display: "inline-flex", flexDirection: "column", lineHeight: 1.25 }}>
                      <span style={{ fontSize: 11, color: c.textTertiary, fontWeight: 500 }}>
                        {d.format("ddd")}
                      </span>
                      <span>{d.format("DD")}</span>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {row(
                "Status",
                (d) => {
                  const day = dayOf(d);
                  if (!day) return dash;
                  return (
                    <span style={{ color: c.text }}>
                      {statusLongLabel(day.status)}
                    </span>
                  );
                },
                statusWash,
              )}
              {row(
                "Late In",
                (d) => {
                  const day = dayOf(d);
                  return day?.lateMinutes ? (
                    <span style={{ color: c.amber, fontWeight: 600 }}>
                      {hm(day.lateMinutes)}
                    </span>
                  ) : (
                    dash
                  );
                },
                (d) => (dayOf(d)?.lateMinutes ? c.amberSoft : undefined),
              )}
              {row(
                "Early Out",
                (d) => {
                  const day = dayOf(d);
                  const m = day?.lastOut ? earlyMinutesFor(day.lastOut, shift) : 0;
                  return m ? (
                    <span style={{ color: c.amber, fontWeight: 600 }}>{hm(m)}</span>
                  ) : (
                    dash
                  );
                },
                (d) => {
                  const day = dayOf(d);
                  const m = day?.lastOut ? earlyMinutesFor(day.lastOut, shift) : 0;
                  return m ? c.amberSoft : undefined;
                },
              )}
              {row("First Punch", (d) => {
                const day = dayOf(d);
                if (!day?.firstIn) return dash;
                return (
                  <span style={{ color: day.lateMinutes ? c.red : c.text }}>
                    {clock12(day.firstIn)}
                  </span>
                );
              })}
              {row("Last Punch", (d) => {
                const day = dayOf(d);
                return day?.lastOut ? clock12(day.lastOut) : dash;
              })}
              {row(
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  Working Hours
                  <Tooltip title={WORKED_HINT}>
                    <span style={{ display: "inline-flex", color: c.textTertiary }}>
                      <MIcon name="help" size={13} />
                    </span>
                  </Tooltip>
                </span>,
                (d) => {
                  const day = dayOf(d);
                  return day?.workedMinutes ? (
                    <span style={{ color: c.text }}>{hm(day.netMinutes)}</span>
                  ) : (
                    dash
                  );
                },
              )}
              {row("Excess Hours", (d) => {
                const day = dayOf(d);
                const over = (day?.netMinutes ?? 0) - fullDayMins;
                return over > 0 ? (
                  <span style={{ color: c.green, fontWeight: 600 }}>{hm(over)}</span>
                ) : (
                  dash
                );
              })}
              {row("Break Hours", (d) => {
                const day = dayOf(d);
                return day?.breakMinutes ? hm(day.breakMinutes) : dash;
              })}
              {row("Punches", (d) => {
                const list = punchesOf(d);
                if (list.length === 0) return dash;
                return (
                  <Popover
                    trigger="click"
                    title={`${employee.name} · ${d.format("DD MMM YYYY")}`}
                    content={
                      <div style={{ display: "grid", gap: 3, fontSize: 12.5, minWidth: 170 }}>
                        {list.map((p, i) => (
                          <span
                            key={p.id}
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              gap: 14,
                            }}
                          >
                            <span style={{ color: c.text }}>
                              {dayjs(p.punched_at).format("hh:mm A")}
                            </span>
                            <span style={{ color: c.textTertiary }}>
                              {i % 2 === 0 ? "in" : "out"} ·{" "}
                              {p.device?.name ?? p.source}
                            </span>
                          </span>
                        ))}
                      </div>
                    }
                  >
                    <button
                      type="button"
                      style={{
                        all: "unset",
                        cursor: "pointer",
                        color: c.blue,
                        fontWeight: 600,
                      }}
                    >
                      {list.length}
                    </button>
                  </Popover>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  const c = useManagementColors();
  return (
    <span style={{ display: "flex", justifyContent: "space-between", gap: 18 }}>
      <span style={{ color: c.textTertiary }}>{label}</span>
      <b style={{ color: c.text }}>{value}</b>
    </span>
  );
}

/** The card has room for words, so it uses them. */
function statusLongLabel(status: AttendanceStatus): string {
  switch (status) {
    case "present":
      return "Full Day";
    case "half-day":
      return "Half Day";
    case "absent":
      return "Absent";
    case "leave":
      return "Paid Leave";
    case "leave-unpaid":
      return "LWP";
    case "week-off":
      return "Week Off";
    case "holiday":
      return "Holiday";
    default:
      return DASH;
  }
}
