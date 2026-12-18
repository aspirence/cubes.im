"use client";

/**
 * Bulk Attendance Adjustments — a month of corrections on one sheet.
 *
 * Every cell starts as what the readers and the shift rules already decided,
 * shown muted. Setting a cell is a human overruling that, and it is kept
 * beside the punches rather than instead of them: the punches say what the
 * gate saw, the correction says what an admin decided, and both survive.
 *
 * Edits are held until Save because a month is corrected in twenty moves, and
 * twenty round trips is twenty chances to leave it half-fixed.
 */

import { useMemo, useState } from "react";
import { App, Button, DatePicker, Dropdown, Popover, Select, Tooltip } from "antd";
import dayjs from "dayjs";
import {
  useManagementAttendance,
  useManagementAttendanceOverrides,
  useSaveManagementAttendanceOverrides,
  type AttendanceEdit,
} from "./use-management-attendance";
import { useManagementEmployees } from "./use-management-employees";
import { useScopedBranchId } from "./use-management-org";
import {
  ATTENDANCE_CODES,
  codeForStatus,
  statusFromStoredCode,
  storedCodeFor,
} from "./attendance";
import type {
  ManagementAttendanceDay,
  ManagementEmployeeWithRefs,
} from "./types";
import { MIcon, NoDataFound, errorText, useManagementColors } from "./ui";

const keyOf = (employeeId: string, date: string) => `${employeeId}|${date}`;

/** Past this the sheet is unreadable and the query pointless. */
const MAX_DAYS = 31;
/** How many people fit on one page without the grid becoming a scroll maze. */
const PAGE_SIZE = 25;

export function ManagementBulkAttendanceScreen() {
  const c = useManagementColors();
  const { message } = App.useApp();

  /** The span being shown, and the one being typed. Search commits it. */
  const [range, setRange] = useState<[dayjs.Dayjs, dayjs.Dayjs]>(() => [
    dayjs().startOf("month"),
    dayjs(),
  ]);
  const [draftRange, setDraftRange] =
    useState<[dayjs.Dayjs, dayjs.Dayjs]>(range);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [draftBranch, setDraftBranch] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const from = range[0].format("YYYY-MM-DD");
  const to = range[1].format("YYYY-MM-DD");

  const { data: employees, isLoading } = useManagementEmployees();
  const { days, isLoading: loadingDays } = useManagementAttendance({ from, to });
  const { data: overrides } = useManagementAttendanceOverrides(from, to);
  const saveEdits = useSaveManagementAttendanceOverrides();

  /** Cell key → the code to set, or null meaning "hand the day back". */
  const [edits, setEdits] = useState<Map<string, string | null>>(new Map());
  const [picked, setPicked] = useState<string | null>(null);
  /** Which cell has its menu open. antd has no double-click trigger. */
  const [editing, setEditing] = useState<string | null>(null);

  const dates = useMemo(() => {
    const out: dayjs.Dayjs[] = [];
    const span = Math.min(range[1].diff(range[0], "day") + 1, MAX_DAYS);
    for (let i = 0; i < Math.max(span, 1); i += 1) {
      out.push(range[0].add(i, "day"));
    }
    return out;
  }, [range]);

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
  }

  const rows = useMemo(
    () =>
      (employees ?? []).filter(
        (e) => e.active && (!branchId || e.branch?.id === branchId),
      ),
    [employees, branchId],
  );

  const pageRows = useMemo(
    () => rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [rows, page],
  );

  /** What the readers and the rules say, before anybody overruled them. */
  const dayBy = useMemo(() => {
    const map = new Map<string, ManagementAttendanceDay>();
    for (const d of days) map.set(keyOf(d.employeeId, d.date), d);
    return map;
  }, [days]);

  /** Which cells a human has already decided, and what they decided. */
  const savedCode = useMemo(() => {
    const map = new Map<string, string>();
    for (const o of overrides ?? []) {
      map.set(
        keyOf(o.employee_id, o.on_date),
        codeForStatus(statusFromStoredCode(o.status)),
      );
    }
    return map;
  }, [overrides]);

  /** What the cell says now: edit, else override, else what was derived. */
  const codeAt = (employeeId: string, date: string): string => {
    const k = keyOf(employeeId, date);
    if (edits.has(k)) {
      const v = edits.get(k);
      if (v !== null && v !== undefined) return v;
      // Cleared: fall through to whatever the punches make of the day.
      const derived = dayBy.get(k);
      return derived ? codeForStatus(derived.status) : "-";
    }
    const saved = savedCode.get(k);
    if (saved) return saved;
    const derived = dayBy.get(k);
    return derived ? codeForStatus(derived.status) : "-";
  };

  /** True when a human decided this cell, saved or not. The red marker. */
  const isAdjusted = (employeeId: string, date: string): boolean => {
    const k = keyOf(employeeId, date);
    if (edits.has(k)) return edits.get(k) !== null;
    return savedCode.has(k);
  };

  /** True when this cell is changed but not yet written down. */
  const isDirty = (employeeId: string, date: string): boolean =>
    edits.has(keyOf(employeeId, date));

  /**
   * Records one cell.
   *
   * Setting a cell back to exactly what is already saved is not an edit, and
   * clearing a cell that was never overridden is not one either — otherwise
   * the Save button lights up for having changed nothing, and the count on it
   * stops meaning anything.
   */
  const setCell = (employeeId: string, date: string, code: string | null) => {
    const k = keyOf(employeeId, date);
    const saved = savedCode.get(k) ?? null;
    setEdits((prev) => {
      const next = new Map(prev);
      if ((code ?? null) === saved) next.delete(k);
      else next.set(k, code);
      return next;
    });
  };

  const dirty = edits.size;

  const onSave = async () => {
    const payload: AttendanceEdit[] = [...edits].map(([k, code]) => {
      const [employee_id, on_date] = k.split("|");
      return {
        employee_id,
        on_date,
        status: code === null ? null : storedCodeFor(code),
      };
    });
    try {
      const n = await saveEdits.mutateAsync(payload);
      setEdits(new Map());
      message.success(`${n} ${n === 1 ? "day" : "days"} saved.`);
    } catch (err) {
      message.error(errorText(err));
    }
  };

  /** Puts a whole column back — the "reset selected columns" button. */
  const [resetDates, setResetDates] = useState<string[]>([]);
  const onResetColumns = () => {
    if (resetDates.length === 0) return;
    setEdits((prev) => {
      const next = new Map(prev);
      for (const r of rows) {
        for (const d of resetDates) {
          const k = keyOf(r.id, d);
          // Only a cell a human had decided needs handing back; one the
          // readers already own is where it should be.
          if (savedCode.has(k)) next.set(k, null);
          else next.delete(k);
        }
      }
      return next;
    });
    message.info(
      `${resetDates.length} ${resetDates.length === 1 ? "column" : "columns"} queued to go back to the punches. Save to apply.`,
    );
  };

  const onExport = () => {
    const head = [
      "Employee ID",
      "Employee Name",
      "Department",
      "Designation",
      ...dates.map((d) => d.format("DD-MMM")),
    ];
    const body = rows.map((r) => [
      r.emp_code,
      r.name,
      r.department?.name ?? "",
      r.designation ?? "",
      ...dates.map((d) => codeAt(r.id, d.format("YYYY-MM-DD"))),
    ]);
    const csv = [head, ...body]
      .map((line) =>
        line.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(","),
      )
      .join("\r\n");
    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `attendance-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const headStyle: React.CSSProperties = {
    position: "sticky",
    padding: "6px 10px",
    fontSize: 12.5,
    fontWeight: 600,
    textAlign: "center",
    whiteSpace: "nowrap",
    background: c.bg,
    borderBottom: `1px solid ${c.hair}`,
    borderRight: `1px solid ${c.hair}`,
    color: c.textSecondary,
  };

  const sticky = (left: number, width: number): React.CSSProperties => ({
    position: "sticky",
    left,
    width,
    minWidth: width,
    maxWidth: width,
    background: c.panel,
    zIndex: 2,
  });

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
          padding: "14px 16px",
          borderBottom: `1px solid ${c.hair}`,
        }}
      >
        <div style={{ fontWeight: 600, fontSize: 15, color: c.text }}>
          Bulk Attendance Adjustments
        </div>
        <div style={{ fontSize: 13, color: c.textTertiary }}>
          Correct a month of days without opening each one
        </div>
      </div>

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
          value={draftRange}
          format="DD MMM YYYY"
          allowClear={false}
          onChange={(v) => v && v[0] && v[1] && setDraftRange([v[0], v[1]])}
        />
        <Select
          style={{ width: 200 }}
          placeholder="Choose Branch"
          allowClear
          value={draftBranch}
          onChange={(v) => setDraftBranch(v ?? null)}
          options={branches}
        />
        <Button
          type="primary"
          onClick={() => {
            if (draftRange[1].diff(draftRange[0], "day") + 1 > MAX_DAYS) {
              message.info(`The sheet shows at most ${MAX_DAYS} days at a time.`);
            }
            if (dirty > 0) {
              message.warning(
                `${dirty} unsaved ${dirty === 1 ? "change" : "changes"} were dropped by the new search.`,
              );
            }
            setEdits(new Map());
            setRange(draftRange);
            setBranchId(draftBranch);
            setResetDates([]);
            setPage(1);
            setPicked(null);
          }}
        >
          Search
        </Button>

        <span style={{ flex: 1 }} />

        <Popover
          trigger="click"
          placement="bottomRight"
          content={<Legend />}
          title="What the letters mean"
        >
          <Button icon={<MIcon name="help" size={16} />} />
        </Popover>
        <Select
          mode="multiple"
          allowClear
          maxTagCount={1}
          style={{ minWidth: 190 }}
          placeholder="Reset Columns"
          value={resetDates}
          onChange={setResetDates}
          options={dates.map((d) => ({
            value: d.format("YYYY-MM-DD"),
            label: d.format("DD MMM"),
          }))}
        />
        <Tooltip title="Hand the chosen days back to the punches">
          <Button
            disabled={resetDates.length === 0}
            icon={<MIcon name="restart_alt" size={16} />}
            onClick={onResetColumns}
          />
        </Tooltip>
        <Button onClick={onExport}>Export Excel</Button>
        <Tooltip title={dirty ? `${dirty} unsaved` : "No changes yet"}>
          <Button
            type="primary"
            disabled={!dirty}
            loading={saveEdits.isPending}
            onClick={onSave}
          >
            Save Changes{dirty ? ` (${dirty})` : ""}
          </Button>
        </Tooltip>
      </div>

      {rows.length === 0 && !isLoading ? (
        <NoDataFound label="No employees in this branch" />
      ) : (
        <>
          <div
            role="grid"
            style={{ overflow: "auto", maxHeight: "60vh" }}
          >
            <table style={{ borderCollapse: "separate", borderSpacing: 0 }}>
              <thead>
                <tr>
                  <th
                    colSpan={2}
                    style={{ ...headStyle, ...sticky(0, 300), top: 0, zIndex: 5, background: c.bg }}
                  >
                    Employees
                  </th>
                  <th colSpan={2} style={{ ...headStyle, top: 0, zIndex: 3 }}>
                    Hierarchy
                  </th>
                  {dates.map((d) => (
                    <th
                      key={d.format("YYYY-MM-DD")}
                      style={{ ...headStyle, top: 0, zIndex: 3, color: c.text }}
                    >
                      {d.format("DD-MMM")}
                    </th>
                  ))}
                </tr>
                <tr>
                  <th style={{ ...headStyle, ...sticky(0, 110), top: 29, zIndex: 5, background: c.bg }}>
                    Employee ID
                  </th>
                  <th style={{ ...headStyle, ...sticky(110, 190), top: 29, zIndex: 5, background: c.bg }}>
                    Employee Name
                  </th>
                  <th style={{ ...headStyle, top: 29, zIndex: 3, minWidth: 170 }}>
                    Department
                  </th>
                  <th style={{ ...headStyle, top: 29, zIndex: 3, minWidth: 170 }}>
                    Designation
                  </th>
                  {dates.map((d) => (
                    <th
                      key={d.format("YYYY-MM-DD")}
                      style={{
                        ...headStyle,
                        top: 29,
                        zIndex: 3,
                        minWidth: 74,
                        fontWeight: 400,
                        color: c.textTertiary,
                      }}
                    >
                      {d.format("ddd")}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pageRows.map((r) => (
                  <Row
                    key={r.id}
                    employee={r}
                    dates={dates}
                    codeAt={codeAt}
                    isAdjusted={isAdjusted}
                    isDirty={isDirty}
                    picked={picked}
                    editing={editing}
                    onPick={setPicked}
                    onEdit={setEditing}
                    onSet={setCell}
                    sticky={sticky}
                  />
                ))}
              </tbody>
            </table>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "10px 16px",
              borderTop: `1px solid ${c.hair}`,
              color: c.textSecondary,
              fontSize: 13,
            }}
          >
            <span>
              Showing {rows.length === 0 ? 0 : (page - 1) * PAGE_SIZE + 1} to{" "}
              {Math.min(page * PAGE_SIZE, rows.length)} of {rows.length} entries
              {loadingDays ? " · loading attendance…" : ""}
            </span>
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
                disabled={page * PAGE_SIZE >= rows.length}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </span>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * One person's row.
 *
 * Split out so that typing in one cell re-renders one row rather than the
 * whole sheet — thirty days by twenty-five people is seven hundred cells, and
 * re-rendering all of them per keystroke is felt.
 */
function Row({
  employee,
  dates,
  codeAt,
  isAdjusted,
  isDirty,
  picked,
  editing,
  onPick,
  onEdit,
  onSet,
  sticky,
}: {
  employee: ManagementEmployeeWithRefs;
  dates: dayjs.Dayjs[];
  codeAt: (employeeId: string, date: string) => string;
  isAdjusted: (employeeId: string, date: string) => boolean;
  isDirty: (employeeId: string, date: string) => boolean;
  picked: string | null;
  editing: string | null;
  onPick: (key: string) => void;
  onEdit: (key: string | null) => void;
  onSet: (employeeId: string, date: string, code: string | null) => void;
  sticky: (left: number, width: number) => React.CSSProperties;
}) {
  const c = useManagementColors();
  const cellBase: React.CSSProperties = {
    padding: "6px 8px",
    borderBottom: `1px solid ${c.hair}`,
    borderRight: `1px solid ${c.hair}`,
    fontSize: 13,
  };

  return (
    <tr>
      <td style={{ ...cellBase, ...sticky(0, 110), color: c.textSecondary }}>
        {employee.emp_code}
      </td>
      <td style={{ ...cellBase, ...sticky(110, 190), color: c.text }}>
        {employee.name}
      </td>
      <td style={{ ...cellBase, color: c.textSecondary }}>
        {employee.department?.name ?? "—"}
      </td>
      <td style={{ ...cellBase, color: c.textSecondary }}>
        {employee.designation || "—"}
      </td>

      {dates.map((d) => {
        const date = d.format("YYYY-MM-DD");
        const k = keyOf(employee.id, date);
        const code = codeAt(employee.id, date);
        const adjusted = isAdjusted(employee.id, date);
        const dirty = isDirty(employee.id, date);
        return (
          <td
            key={k}
            style={{
              ...cellBase,
              textAlign: "center",
              cursor: "pointer",
              background: dirty
                ? c.amberSoft
                : picked === k
                  ? c.blueSoft
                  : undefined,
              outline: picked === k ? `1px solid ${c.blue}` : undefined,
            }}
            onClick={() => onPick(k)}
            onDoubleClick={() => {
              onPick(k);
              onEdit(k);
            }}
          >
            <Dropdown
              trigger={["contextMenu"]}
              open={editing === k}
              onOpenChange={(o) => onEdit(o ? k : null)}
              menu={{
                items: [
                  ...ATTENDANCE_CODES.map((a) => ({
                    key: a.code,
                    label: `${a.code} — ${a.label}`,
                    onClick: () => onSet(employee.id, date, a.code),
                  })),
                  { type: "divider" as const },
                  {
                    key: "reset",
                    label: "Back to the punches",
                    disabled: !adjusted,
                    onClick: () => onSet(employee.id, date, null),
                  },
                ],
              }}
            >
              <span
                style={{
                  display: "inline-block",
                  minWidth: 34,
                  fontWeight: adjusted ? 600 : 500,
                  // The vendor's own marker, and the right one: red is "a
                  // human decided this", not "this is bad".
                  color: adjusted ? "#c52031" : c.textSecondary,
                  opacity: adjusted ? 1 : 0.85,
                }}
              >
                {code}
              </span>
            </Dropdown>
          </td>
        );
      })}
    </tr>
  );
}

/** What the letters mean, since the sheet shows nothing but letters. */
function Legend() {
  const c = useManagementColors();
  return (
    <div style={{ display: "grid", gap: 6, minWidth: 230 }}>
      {ATTENDANCE_CODES.map((a) => (
        <div
          key={a.code}
          style={{ display: "flex", gap: 10, alignItems: "baseline" }}
        >
          <span
            style={{
              fontWeight: 600,
              color: c.text,
              minWidth: 34,
              fontSize: 13,
            }}
          >
            {a.code}
          </span>
          <span style={{ color: c.textSecondary, fontSize: 13 }}>
            {a.label}
          </span>
        </div>
      ))}
      <div
        style={{
          marginTop: 6,
          paddingTop: 8,
          borderTop: `1px solid ${c.hair}`,
          color: c.textTertiary,
          fontSize: 12.5,
          lineHeight: 1.5,
        }}
      >
        <div>
          <span style={{ color: "#c52031", fontWeight: 600 }}>Red</span> — a
          person decided this day, not the readers.
        </div>
        <div>Double-click or right-click a cell to change it.</div>
      </div>
    </div>
  );
}
