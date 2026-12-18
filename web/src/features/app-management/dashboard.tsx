"use client";

/**
 * Management — Dashboard.
 *
 * Answers one question first: who is here right now. Everything above the
 * fold is a count of people, and every count opens the list behind it,
 * because "7 working" is only useful when you can see which seven.
 */

import { useMemo, useState } from "react";
import { DatePicker, Drawer, Spin, Switch, Tooltip } from "antd";
import dayjs from "dayjs";
import {
  MIcon,
  NoDataFound,
  clockTime,
  hoursMinutes,
  useManagementColors,
} from "./ui";
import { overtimeMinutes } from "./attendance";
import { useManagementEmployees } from "./use-management-employees";
import {
  useManagementAttendance,
  useManagementWhoIsIn,
} from "./use-management-attendance";
import { useManagementPunchesRealtime } from "./use-management-punches";
import type { ManagementEmployeeWithRefs, ManagementPunch } from "./types";

/* ------------------------------------------------------------------ */
/* Pieces                                                              */
/* ------------------------------------------------------------------ */

type TileKey =
  | "total"
  | "working"
  | "break"
  | "timeoff"
  | "fingerprint";

function KpiTile({
  icon,
  tint,
  tintSoft,
  label,
  hint,
  value,
  onClick,
}: {
  icon: string;
  tint: string;
  tintSoft: string;
  label: string;
  hint?: string;
  value: number | string;
  onClick?: () => void;
}) {
  const c = useManagementColors();
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      style={{
        all: "unset",
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        gap: 16,
        padding: "18px 20px",
        background: c.panel,
        border: `1px solid ${c.hair}`,
        borderRadius: 12,
        cursor: onClick ? "pointer" : "default",
        minWidth: 0,
      }}
    >
      <span
        style={{
          width: 48,
          height: 48,
          borderRadius: 12,
          background: tintSoft,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flex: "0 0 auto",
        }}
      >
        <MIcon name={icon} size={24} color={tint} />
      </span>
      <span style={{ minWidth: 0 }}>
        <span
          style={{
            display: "flex",
            alignItems: "center",
            gap: 5,
            color: c.textSecondary,
            fontSize: 13,
          }}
        >
          {label}
          {hint ? (
            <Tooltip title={hint}>
              <span style={{ display: "inline-flex" }}>
                <MIcon name="info" size={14} color={c.textTertiary} />
              </span>
            </Tooltip>
          ) : null}
        </span>
        <span
          style={{
            display: "block",
            fontSize: 26,
            fontWeight: 600,
            lineHeight: 1.25,
            color: c.text,
          }}
        >
          {value}
        </span>
      </span>
    </button>
  );
}

/** The drawers' table. Plain markup: four columns at most, no sorting. */
function DrawerTable({
  columns,
  rows,
}: {
  columns: string[];
  rows: React.ReactNode[][];
}) {
  const c = useManagementColors();
  if (rows.length === 0) {
    return (
      <div
        style={{
          border: `1px solid ${c.hair}`,
          borderRadius: 10,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(${columns.length}, 1fr)`,
            background: c.blueSoft,
            padding: "14px 18px",
            fontWeight: 600,
            fontSize: 14,
            color: c.text,
          }}
        >
          {columns.map((col) => (
            <span key={col}>{col}</span>
          ))}
        </div>
        <NoDataFound />
      </div>
    );
  }
  return (
    <div
      style={{
        border: `1px solid ${c.hair}`,
        borderRadius: 10,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(${columns.length}, 1fr)`,
          background: c.blueSoft,
          padding: "14px 18px",
          fontWeight: 600,
          fontSize: 14,
          color: c.text,
        }}
      >
        {columns.map((col) => (
          <span key={col}>{col}</span>
        ))}
      </div>
      {rows.map((row, i) => (
        <div
          key={i}
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(${columns.length}, 1fr)`,
            padding: "14px 18px",
            fontSize: 14,
            color: c.text,
            borderTop: `1px solid ${c.hair}`,
          }}
        >
          {row.map((cell, j) => (
            <span key={j}>{cell}</span>
          ))}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */

type ShiftTab = "all" | "default" | "open";

/**
 * The four states the summary splits the day into.
 *
 * On time and late are both "turned up" — kept apart because the useful
 * question at nine in the morning is not how many came in, it is how many
 * came in late. Not-in-yet excludes anyone on approved leave, who is not
 * missing, and time off is that group.
 */
type StatusChip = "ontime" | "late" | "notin" | "off";

export function ManagementDashboard() {
  const c = useManagementColors();

  const { data: employees, isLoading: loadingEmployees } =
    useManagementEmployees();
  const { inside, punchesToday } = useManagementWhoIsIn();
  /**
   * The summary's own date and branch filter.
   *
   * Scoped to the panel, not the page: the tiles above say who is here right
   * now, and a date picker over them would make "Currently Working" a
   * question nobody can answer about last Tuesday.
   */
  const [onDate, setOnDate] = useState(() => dayjs());
  const [masterOnly, setMasterOnly] = useState(false);

  const picked = onDate.format("YYYY-MM-DD");
  const {
    days,
    fullDayMins,
    isLoading: loadingDays,
  } = useManagementAttendance({
    from: picked,
    to: picked,
  });

  // The point of the top row is that it is current, so it listens.
  useManagementPunchesRealtime();

  const [openTile, setOpenTile] = useState<TileKey | null>(null);
  const [shiftTab, setShiftTab] = useState<ShiftTab>("all");
  const [chip, setChip] = useState<StatusChip>("ontime");

  const roster = useMemo(
    () => (employees ?? []).filter((e) => e.active),
    [employees],
  );

  const dayByEmployee = useMemo(
    () => new Map(days.map((d) => [d.employeeId, d])),
    [days],
  );

  const punchesByEmployee = useMemo(() => {
    const m = new Map<string, ManagementPunch[]>();
    for (const p of punchesToday) {
      const list = m.get(p.employee_id);
      if (list) list.push(p);
      else m.set(p.employee_id, [p]);
    }
    return m;
  }, [punchesToday]);

  const working = useMemo(
    () => roster.filter((e) => inside.has(e.id)),
    [roster, inside],
  );

  /**
   * On break: punched in at some point today, currently outside, and the
   * working day has not ended.
   *
   * Derived rather than stored, because a reader reports arrivals and
   * departures — it has no idea whether a departure is lunch or the end of
   * the day. The shift end is what separates them: step out at two and you
   * are on a break, leave at six and you have gone home. Someone with no
   * shift (an open shift) can never be shown as on a break, because there is
   * nothing to say their day is still running.
   */
  const onBreak = useMemo(() => {
    const now = new Date();
    return roster.filter((e) => {
      const punches = punchesByEmployee.get(e.id) ?? [];
      if (punches.length < 2 || inside.has(e.id)) return false;
      const end = e.shift?.end_time;
      if (!end) return false;
      const [h, m] = end.split(":").map(Number);
      if (!Number.isFinite(h) || !Number.isFinite(m)) return false;
      const endsAt = new Date(now);
      endsAt.setHours(h, m, 0, 0);
      return now < endsAt;
    });
  }, [roster, punchesByEmployee, inside]);

  const timeOff = useMemo(
    () =>
      roster.filter((e) => dayByEmployee.get(e.id)?.status === "leave"),
    [roster, dayByEmployee],
  );

  const pendingFingerprint = useMemo(
    () => roster.filter((e) => !e.fingerprint),
    [roster],
  );

  /**
   * The summary's own roster: the active people, optionally narrowed to the
   * master branch, which is the toggle beside the date.
   */
  const summaryRoster = useMemo(
    () =>
      masterOnly
        ? roster.filter((e) => e.branch?.is_master)
        : roster,
    [roster, masterOnly],
  );

  /**
   * Who turned up, split by whether they were late.
   *
   * Read from the derived day rather than from today's punch list, so the
   * date picker works: ask for last Tuesday and these four groups are last
   * Tuesday's, not a filtered view of this morning.
   */
  const attended = useMemo(
    () =>
      summaryRoster.filter(
        (e) => (dayByEmployee.get(e.id)?.punchCount ?? 0) > 0,
      ),
    [summaryRoster, dayByEmployee],
  );
  const onTime = useMemo(
    () => attended.filter((e) => (dayByEmployee.get(e.id)?.lateMinutes ?? 0) === 0),
    [attended, dayByEmployee],
  );
  const late = useMemo(
    () => attended.filter((e) => (dayByEmployee.get(e.id)?.lateMinutes ?? 0) > 0),
    [attended, dayByEmployee],
  );
  const summaryTimeOff = useMemo(
    () =>
      summaryRoster.filter((e) => dayByEmployee.get(e.id)?.status === "leave"),
    [summaryRoster, dayByEmployee],
  );
  const notInYet = useMemo(() => {
    const off = new Set(summaryTimeOff.map((e) => e.id));
    return summaryRoster.filter(
      (e) => (dayByEmployee.get(e.id)?.punchCount ?? 0) === 0 && !off.has(e.id),
    );
  }, [summaryRoster, summaryTimeOff, dayByEmployee]);

  /**
   * The shift tabs. "Default Shift" is anyone on a named shift, "Open Shift"
   * anyone without one — which is exactly the distinction the schema makes
   * (a shift with no start and end time is open), so the tab is reading the
   * data rather than guessing at it.
   */
  const byShift = (list: ManagementEmployeeWithRefs[]) =>
    shiftTab === "all"
      ? list
      : shiftTab === "default"
        ? list.filter((e) => Boolean(e.shift_id))
        : list.filter((e) => !e.shift_id);

  const summaryRows = byShift(
    chip === "ontime"
      ? onTime
      : chip === "late"
        ? late
        : chip === "notin"
          ? notInYet
          : summaryTimeOff,
  );

  const nameCell = (e: ManagementEmployeeWithRefs) => (
    <>
      <span style={{ display: "block", fontWeight: 500 }}>{e.name}</span>
      <span style={{ display: "block", fontSize: 12, color: c.textTertiary }}>
        {e.emp_code}
      </span>
    </>
  );

  const loading = loadingEmployees || loadingDays;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* ---------------- KPI tiles ---------------- */}
      <div
        style={{
          display: "grid",
          // 230px par paanchwa tile agli line me gir jata tha; source me
          // paanchon ek hi line me hain. 200px par 1168px ki jagah me paanchon
          // aa jate hain, aur chhoti screen par auto-fit khud wrap kar dega.
          gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
          gap: 16,
        }}
      >
        <KpiTile
          icon="group"
          tint={c.blue}
          tintSoft={c.blueSoft}
          label="Total Employees"
          hint="Everyone currently on the active roster."
          value={roster.length}
          onClick={() => setOpenTile("total")}
        />
        <KpiTile
          icon="how_to_reg"
          tint={c.green}
          tintSoft={c.greenSoft}
          label="Currently Working"
          value={working.length}
          onClick={() => setOpenTile("working")}
        />
        <KpiTile
          icon="schedule"
          tint={c.amber}
          tintSoft={c.amberSoft}
          label="On Break"
          value={onBreak.length}
          onClick={() => setOpenTile("break")}
        />
        <KpiTile
          icon="holiday_village"
          tint={c.purple}
          tintSoft={c.purpleSoft}
          label="Time Off"
          value={timeOff.length}
          onClick={() => setOpenTile("timeoff")}
        />
        <KpiTile
          icon="fingerprint"
          tint={c.indigo}
          tintSoft={c.indigoSoft}
          label="Pending Fingerprint"
          hint="On the roster but with no finger enrolled on any device yet, so they cannot punch."
          value={pendingFingerprint.length}
          onClick={() => setOpenTile("fingerprint")}
        />
      </div>

      {/* ---------------- Quick Attendance Summary ---------------- */}
      <section
        style={{
          background: c.panel,
          border: `1px solid ${c.hair}`,
          borderRadius: 12,
          padding: "20px 22px 24px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            flexWrap: "wrap",
          }}
        >
          <h2
            style={{
              margin: 0,
              fontSize: 16,
              fontWeight: 600,
              color: c.text,
            }}
          >
            Quick Attendance Summary{" "}
            {/* Which shift the figures below are about, said once rather
                than repeated on every count. */}
            <span style={{ color: c.blue, fontWeight: 500 }}>
              ({shiftTab === "open"
                ? "Open Shift"
                : shiftTab === "default"
                  ? "Default Shift"
                  : "All Shifts"}
              )
            </span>
          </h2>
          <span style={{ flex: 1 }} />
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              fontSize: 13,
              color: c.textSecondary,
              cursor: "pointer",
            }}
          >
            Master branch employees only
            <Switch
              size="small"
              checked={masterOnly}
              onChange={setMasterOnly}
            />
          </label>
          <DatePicker
            value={onDate}
            onChange={(d) => d && setOnDate(d)}
            allowClear={false}
            format="DD MMM, YYYY"
            // Nobody has punched tomorrow, so an empty table for a future
            // date would read as a fault rather than as a date with no data.
            maxDate={dayjs()}
            suffixIcon={<MIcon name="calendar_month" size={16} />}
          />
        </div>

        <div
          style={{
            display: "flex",
            gap: 40,
            borderBottom: `1px solid ${c.hair}`,
            margin: "16px 0 20px",
          }}
        >
          {(
            [
              ["all", "All", summaryRoster.length],
              [
                "default",
                "Default Shift",
                summaryRoster.filter((e) => e.shift_id).length,
              ],
              [
                "open",
                "Open Shift",
                summaryRoster.filter((e) => !e.shift_id).length,
              ],
            ] as [ShiftTab, string, number][]
          ).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              onClick={() => setShiftTab(key)}
              style={{
                all: "unset",
                cursor: "pointer",
                padding: "0 2px 12px",
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                fontSize: 14,
                fontWeight: shiftTab === key ? 600 : 400,
                color: shiftTab === key ? c.blue : c.textSecondary,
                borderBottom:
                  shiftTab === key
                    ? `2px solid ${c.blue}`
                    : "2px solid transparent",
                marginBottom: -1,
              }}
            >
              {label}
              <span
                style={{
                  fontSize: 12,
                  color: shiftTab === key ? c.blue : c.textTertiary,
                }}
              >
                {count}
              </span>
            </button>
          ))}
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
            gap: 16,
            marginBottom: 22,
          }}
        >
          {(
            [
              ["ontime", "On Time", byShift(onTime).length, c.blue],
              ["late", "Late", byShift(late).length, c.red],
              ["notin", "Not in Yet", byShift(notInYet).length, c.amber],
              ["off", "Time Off", byShift(summaryTimeOff).length, c.purple],
            ] as [StatusChip, string, number, string][]
          ).map(([key, label, count, dot]) => (
            <button
              key={key}
              type="button"
              onClick={() => setChip(key)}
              style={{
                all: "unset",
                boxSizing: "border-box",
                cursor: "pointer",
                padding: "14px 18px",
                borderRadius: 10,
                border: `1px solid ${chip === key ? c.blue : c.hair}`,
                background: c.panel,
              }}
            >
              <span
                style={{ display: "flex", alignItems: "center", gap: 8 }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: "50%",
                    background: dot,
                  }}
                />
                <span style={{ fontSize: 18, fontWeight: 600, color: c.text }}>
                  {count}
                </span>
              </span>
              <span
                style={{
                  display: "block",
                  marginTop: 4,
                  marginLeft: 16,
                  fontSize: 13,
                  color: c.textSecondary,
                }}
              >
                {label}
              </span>
            </button>
          ))}
        </div>

        {loading ? (
          <div style={{ padding: "40px 0", textAlign: "center" }}>
            <Spin />
          </div>
        ) : summaryRows.length === 0 ? (
          <NoDataFound />
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                fontSize: 14,
                minWidth: 960,
              }}
            >
              <thead>
                <tr style={{ color: c.textSecondary, textAlign: "left" }}>
                  {[
                    "Employee",
                    "Roles",
                    "First Punch",
                    "Last Punch",
                    "Total Working Hours",
                    "Total Break Hours",
                    "Overtime Hour",
                  ].map((h) => (
                    <th
                      key={h}
                      style={{
                        padding: "10px 12px",
                        fontWeight: 500,
                        borderBottom: `1px solid ${c.hair}`,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {summaryRows.map((e) => {
                  const day = dayByEmployee.get(e.id);
                  const overtime = overtimeMinutes(
                    day?.netMinutes ?? 0,
                    fullDayMins,
                  );
                  /*
                    The warning is the useful part of this column: a day that
                    has not been closed keeps counting, so the figure beside it
                    is "so far", not a total. Saying so stops someone reading a
                    short number as a short day.

                    Odd punch count is what "still inside" means — in, out, in
                    leaves them in the building. Checking `lastOut` instead
                    would only catch a day with a single punch, which is why
                    this warning never appeared on a day with a break in it.
                  */
                  const stillOpen = (day?.punchCount ?? 0) % 2 === 1;
                  return (
                    <tr key={e.id}>
                      <td
                        style={{
                          padding: "12px",
                          borderBottom: `1px solid ${c.hair}`,
                        }}
                      >
                        {nameCell(e)}
                      </td>
                      <td
                        style={{
                          padding: "12px",
                          borderBottom: `1px solid ${c.hair}`,
                        }}
                      >
                        <span style={{ display: "block" }}>
                          {e.designation || "-"}
                        </span>
                        <span
                          style={{
                            display: "block",
                            fontSize: 12,
                            color: c.textTertiary,
                          }}
                        >
                          {e.department?.name ?? ""}
                        </span>
                      </td>
                      <td
                        style={{
                          padding: "12px",
                          borderBottom: `1px solid ${c.hair}`,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {clockTime(day?.firstIn)}
                      </td>
                      <td
                        style={{
                          padding: "12px",
                          borderBottom: `1px solid ${c.hair}`,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {clockTime(day?.lastOut)}
                      </td>
                      <td
                        style={{
                          padding: "12px",
                          borderBottom: `1px solid ${c.hair}`,
                          whiteSpace: "nowrap",
                        }}
                      >
                        <span
                          style={{
                            color: c.blue,
                            textDecoration: "underline",
                          }}
                        >
                          {hoursMinutes(day?.netMinutes ?? 0)}
                        </span>
                        {stillOpen ? (
                          <Tooltip title="Still checked in — no punch out yet, so this is the time so far.">
                            <span
                              style={{
                                marginLeft: 6,
                                display: "inline-flex",
                                verticalAlign: "middle",
                              }}
                            >
                              <MIcon name="warning" size={15} color={c.amber} />
                            </span>
                          </Tooltip>
                        ) : null}
                      </td>
                      <td
                        style={{
                          padding: "12px",
                          borderBottom: `1px solid ${c.hair}`,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {hoursMinutes(day?.breakMinutes ?? 0)}
                      </td>
                      <td
                        style={{
                          padding: "12px",
                          borderBottom: `1px solid ${c.hair}`,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {/*
                          Dash, zero nahi. "00h 00m" padhne me lagta hai jaise
                          naapa gaya aur shunya nikla; dash saaf kehta hai ki
                          poore din se upar kuch hua hi nahi.
                        */}
                        {overtime > 0 ? (
                          <span style={{ color: c.green, fontWeight: 500 }}>
                            {hoursMinutes(overtime)}
                          </span>
                        ) : (
                          "-"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ---------------- Drawers ---------------- */}
      <Drawer
        open={openTile === "total"}
        onClose={() => setOpenTile(null)}
        title="Total Employees"
        width={520}
      >
        <DrawerTable
          columns={["Employee ID", "Employee Name"]}
          rows={roster.map((e) => [e.emp_code, e.name])}
        />
      </Drawer>

      <Drawer
        open={openTile === "working"}
        onClose={() => setOpenTile(null)}
        title="Currently Working"
        width={520}
      >
        <DrawerTable
          columns={["Employee ID", "Employee Name"]}
          rows={working.map((e) => [e.emp_code, e.name])}
        />
      </Drawer>

      <Drawer
        open={openTile === "break"}
        onClose={() => setOpenTile(null)}
        title="Employees On Break"
        width={520}
      >
        <DrawerTable
          columns={["Employee Name", "Time"]}
          rows={onBreak.map((e) => [
            e.name,
            clockTime(dayByEmployee.get(e.id)?.lastOut),
          ])}
        />
      </Drawer>

      <Drawer
        open={openTile === "timeoff"}
        onClose={() => setOpenTile(null)}
        title="Time Off"
        width={520}
      >
        <DrawerTable
          columns={["Employee ID", "Employee Name", "Status"]}
          rows={timeOff.map((e) => [e.emp_code, e.name, "Leave"])}
        />
      </Drawer>

      <Drawer
        open={openTile === "fingerprint"}
        onClose={() => setOpenTile(null)}
        title="Pending Fingerprint"
        width={520}
      >
        <DrawerTable
          columns={["Employee ID", "Employee Name"]}
          rows={pendingFingerprint.map((e) => [e.emp_code, e.name])}
        />
      </Drawer>
    </div>
  );
}
