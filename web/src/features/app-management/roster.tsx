"use client";

/**
 * Roster — the week, as a spreadsheet.
 *
 * Every cell starts as what the person's standing assignment already says,
 * shown muted. Typing over a cell is how a day is made different; clearing it
 * puts the day back under the standing assignment rather than writing the
 * same answer down twice. Edits are held until Save, because a roster is laid
 * out in a dozen moves and a dozen round trips would be a dozen chances to
 * leave it half-changed.
 */

import { useMemo, useRef, useState } from "react";
import { App, Button, DatePicker, Dropdown, Tooltip } from "antd";
import dayjs from "dayjs";
import {
  useManagementRoster,
  useSaveManagementRoster,
  type RosterEdit,
} from "./use-management-roster";
import { useManagementEmployees } from "./use-management-employees";
import { useManagementShifts } from "./use-management-org";
import {
  managementSetting,
  useManagementSettings,
} from "./use-management-settings";
import type { ManagementEmployeeWithRefs, ManagementShift } from "./types";
import type { OpenSection } from "./org-lists";
import { ShiftChip } from "./shifts";
import { weekOffsOf } from "./shift-assignment";
import { MIcon, NoDataFound, errorText, useManagementColors } from "./ui";

/** What a single day holds for a single person. */
type Cell = { shift_id: string | null; week_off: boolean };

const keyOf = (employeeId: string, date: string) => `${employeeId}|${date}`;
const same = (a: Cell, b: Cell) =>
  a.shift_id === b.shift_id && a.week_off === b.week_off;

/** A week is the span that fits on a screen and the span people plan in. */
const DEFAULT_DAYS = 7;
/** Past this, the grid is unreadable and the query is pointless. */
const MAX_DAYS = 31;

export function ManagementRosterScreen({
  onOpenSection,
}: {
  onOpenSection: OpenSection;
}) {
  const c = useManagementColors();
  const { message } = App.useApp();

  /** The range being shown, and the one being typed. Search commits it. */
  const [range, setRange] = useState<[dayjs.Dayjs, dayjs.Dayjs]>(() => [
    dayjs(),
    dayjs().add(DEFAULT_DAYS - 1, "day"),
  ]);
  const [draftRange, setDraftRange] = useState<[dayjs.Dayjs, dayjs.Dayjs]>(range);

  const from = range[0].format("YYYY-MM-DD");
  const to = range[1].format("YYYY-MM-DD");

  const { data: employees, isLoading } = useManagementEmployees();
  const { data: shifts } = useManagementShifts();
  const { data: settings } = useManagementSettings();
  const { data: rosterRows } = useManagementRoster(from, to);
  const saveRoster = useSaveManagementRoster();

  /** Cell key → the edit, or null meaning "put this day back to standing". */
  const [edits, setEdits] = useState<Map<string, Cell | null>>(new Map());
  const [picked, setPicked] = useState<string | null>(null);
  /** Which cell has its picker open. antd has no double-click trigger. */
  const [editing, setEditing] = useState<string | null>(null);
  const [clipboard, setClipboard] = useState<Cell | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const teamDay = managementSetting(settings, "week_off_day");

  const rows = useMemo(
    () => (employees ?? []).filter((e) => e.active),
    [employees],
  );

  const dates = useMemo(() => {
    const out: dayjs.Dayjs[] = [];
    const span = Math.min(range[1].diff(range[0], "day") + 1, MAX_DAYS);
    for (let i = 0; i < Math.max(span, 1); i += 1) out.push(range[0].add(i, "day"));
    return out;
  }, [range]);

  const shiftOf = useMemo(() => {
    const map = new Map<string, ManagementShift>();
    for (const s of shifts ?? []) map.set(s.id, s);
    return map;
  }, [shifts]);

  /** The saved overrides, keyed the same way the edits are. */
  const saved = useMemo(() => {
    const map = new Map<string, Cell>();
    for (const r of rosterRows ?? []) {
      map.set(keyOf(r.employee_id, r.on_date), {
        shift_id: r.shift_id,
        week_off: r.week_off,
      });
    }
    return map;
  }, [rosterRows]);

  /** What the day would say with nobody having touched it. */
  const standing = (r: ManagementEmployeeWithRefs, d: dayjs.Dayjs): Cell => ({
    shift_id: r.shift_id,
    week_off: weekOffsOf(r, teamDay).includes(d.day()),
  });

  /** What the day says now: edit, else saved override, else standing. */
  const cellOf = (r: ManagementEmployeeWithRefs, d: dayjs.Dayjs): Cell => {
    const k = keyOf(r.id, d.format("YYYY-MM-DD"));
    if (edits.has(k)) return edits.get(k) ?? standing(r, d);
    return saved.get(k) ?? standing(r, d);
  };

  /** True when this day is the person's own decision rather than the default. */
  const isOverride = (r: ManagementEmployeeWithRefs, d: dayjs.Dayjs): boolean => {
    const k = keyOf(r.id, d.format("YYYY-MM-DD"));
    if (edits.has(k)) return edits.get(k) !== null;
    return saved.has(k);
  };

  /**
   * Records one cell.
   *
   * A value that matches the standing assignment is stored as a clear, not as
   * a row that repeats it — so dragging a shift back to normal really does
   * undo it rather than pinning today's answer against tomorrow's change.
   */
  const setCell = (
    r: ManagementEmployeeWithRefs,
    d: dayjs.Dayjs,
    next: Cell | null,
  ) => {
    const k = keyOf(r.id, d.format("YYYY-MM-DD"));
    const value = next && same(next, standing(r, d)) ? null : next;
    setEdits((prev) => {
      const map = new Map(prev);
      // Back to exactly what is already saved? Then it is not an edit at all.
      const savedCell = saved.get(k) ?? null;
      const agrees =
        (value === null && savedCell === null) ||
        (value !== null && savedCell !== null && same(value, savedCell));
      if (agrees) map.delete(k);
      else map.set(k, value);
      return map;
    });
  };

  const dirty = edits.size;

  const onSave = () => {
    const upserts: RosterEdit[] = [];
    const clears: { employee_id: string; on_date: string }[] = [];
    for (const [k, v] of edits) {
      const [employee_id, on_date] = k.split("|");
      if (v) upserts.push({ employee_id, on_date, ...v });
      else clears.push({ employee_id, on_date });
    }
    saveRoster
      .mutateAsync({ upserts, clears })
      .then(() => {
        setEdits(new Map());
        message.success(
          `${dirty} ${dirty === 1 ? "day" : "days"} saved.`,
        );
      })
      .catch((e: unknown) => message.error(errorText(e)));
  };

  /** Copy and paste, on the selected cell. */
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!picked) return;
    const [employeeId, date] = picked.split("|");
    const row = rows.find((r) => r.id === employeeId);
    const day = dates.find((d) => d.format("YYYY-MM-DD") === date);
    if (!row || !day) return;

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
      e.preventDefault();
      setClipboard(cellOf(row, day));
      message.success("Cell copied.");
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
      e.preventDefault();
      if (!clipboard) return message.info("Nothing copied yet.");
      setCell(row, day, clipboard);
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      setCell(row, day, null);
    }
  };

  const exportCsv = () => {
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const head = [
      "Employee",
      "Employee Code",
      "Roles",
      "Punch In Branch",
      ...dates.map((d) => d.format("DD MMM YYYY")),
    ];
    const body = rows.map((r) =>
      [
        r.name,
        r.emp_code,
        r.designation ?? "",
        r.branch?.name ?? "",
        ...dates.map((d) => {
          const cell = cellOf(r, d);
          if (cell.week_off) return "Week off";
          const s = cell.shift_id ? shiftOf.get(cell.shift_id) : undefined;
          return s?.name ?? "";
        }),
      ]
        .map((v) => esc(String(v)))
        .join(","),
    );
    const blob = new Blob([[head.map(esc).join(","), ...body].join("\r\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `roster-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    message.success(`${rows.length} rows exported.`);
  };

  const sticky = (left: number, width: number): React.CSSProperties => ({
    position: "sticky",
    left,
    width,
    minWidth: width,
    maxWidth: width,
    zIndex: 2,
    background: c.panel,
  });

  const cellStyle = (on: boolean, override: boolean): React.CSSProperties => ({
    width: 160,
    minWidth: 160,
    padding: "7px 10px",
    borderBottom: `1px solid ${c.hair}`,
    borderRight: `1px solid ${c.hair}`,
    cursor: "pointer",
    verticalAlign: "middle",
    // The selected cell gets a ring, the way a spreadsheet marks the caret.
    boxShadow: on ? `inset 0 0 0 2px ${c.indigo}` : undefined,
    background: override ? c.blueSoft : undefined,
  });

  const headStyle: React.CSSProperties = {
    padding: "9px 10px",
    textAlign: "left",
    fontWeight: 600,
    fontSize: 12.5,
    color: c.textSecondary,
    borderBottom: `1px solid ${c.hair}`,
    borderRight: `1px solid ${c.hair}`,
    background: c.bg,
    position: "sticky",
    top: 0,
    zIndex: 3,
  };

  const hint = (keys: string, what: string) => (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        fontSize: 12,
        color: c.textTertiary,
      }}
    >
      <span
        style={{
          padding: "1px 6px",
          borderRadius: 5,
          border: `1px solid ${c.hair}`,
          background: c.bg,
          color: c.textSecondary,
          fontWeight: 600,
        }}
      >
        {keys}
      </span>
      {what}
    </span>
  );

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
          gap: 12,
          flexWrap: "wrap",
          padding: "14px 16px",
          borderBottom: `1px solid ${c.hair}`,
        }}
      >
        <div>
          <div style={{ fontWeight: 600, fontSize: 15, color: c.text }}>
            Roster Spreadsheet
          </div>
          <div style={{ fontSize: 13, color: c.textTertiary }}>
            Plan shifts across specific dates
          </div>
        </div>
        <span style={{ flex: 1 }} />
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          {hint("Click", "Select cell")}
          {hint("Double click", "Edit")}
          {hint("Ctrl + C", "Copy")}
          {hint("Del", "Reset")}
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
          onChange={(v) =>
            v && v[0] && v[1] && setDraftRange([v[0], v[1]])
          }
        />
        <Button
          type="primary"
          onClick={() => {
            if (draftRange[1].diff(draftRange[0], "day") + 1 > MAX_DAYS) {
              message.info(`The grid shows at most ${MAX_DAYS} days at a time.`);
            }
            setRange(draftRange);
            setPicked(null);
          }}
        >
          Search
        </Button>
        <span style={{ flex: 1 }} />
        <Button icon={<MIcon name="download" size={16} />} onClick={exportCsv}>
          Export CSV
        </Button>
        <Tooltip title={dirty ? `${dirty} unsaved` : "No changes yet"}>
          <Button
            type="primary"
            disabled={!dirty}
            loading={saveRoster.isPending}
            onClick={onSave}
          >
            Save{dirty ? ` (${dirty})` : ""}
          </Button>
        </Tooltip>
      </div>

      {rows.length === 0 && !isLoading ? (
        <NoDataFound label="No employees yet" />
      ) : (
        <div
          ref={gridRef}
          tabIndex={0}
          onKeyDown={onKeyDown}
          role="grid"
          style={{ overflow: "auto", maxHeight: "62vh", outline: "none" }}
        >
          <table style={{ borderCollapse: "separate", borderSpacing: 0 }}>
            <thead>
              <tr>
                <th style={{ ...headStyle, ...sticky(0, 200), zIndex: 4, background: c.bg }}>
                  Employee
                </th>
                <th style={{ ...headStyle, ...sticky(200, 180), zIndex: 4, background: c.bg }}>
                  Roles
                </th>
                <th style={{ ...headStyle, ...sticky(380, 200), zIndex: 4, background: c.bg }}>
                  Punch In Branch
                </th>
                {dates.map((d) => (
                  <th key={d.format("YYYY-MM-DD")} style={{ ...headStyle, width: 160 }}>
                    <div style={{ color: c.text }}>{d.format("DD-MMM")}</div>
                    <div style={{ fontWeight: 400, color: c.textTertiary }}>
                      {d.format("ddd")}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td
                    style={{
                      ...sticky(0, 200),
                      padding: "7px 10px",
                      borderBottom: `1px solid ${c.hair}`,
                      borderRight: `1px solid ${c.hair}`,
                    }}
                  >
                    <div style={{ fontWeight: 500, color: c.text }}>{r.name}</div>
                    <div style={{ fontSize: 12, color: c.textTertiary }}>
                      {r.emp_code}
                    </div>
                  </td>
                  <td
                    style={{
                      ...sticky(200, 180),
                      padding: "7px 10px",
                      borderBottom: `1px solid ${c.hair}`,
                      borderRight: `1px solid ${c.hair}`,
                    }}
                  >
                    <div style={{ color: c.text }}>{r.designation || "—"}</div>
                    <div style={{ fontSize: 12, color: c.textTertiary }}>
                      {r.department?.name ?? ""}
                    </div>
                  </td>
                  <td
                    style={{
                      ...sticky(380, 200),
                      padding: "7px 10px",
                      borderBottom: `1px solid ${c.hair}`,
                      borderRight: `1px solid ${c.hair}`,
                      color: c.textSecondary,
                    }}
                  >
                    {r.branch?.name ?? "—"}
                  </td>

                  {dates.map((d) => {
                    const k = keyOf(r.id, d.format("YYYY-MM-DD"));
                    const cell = cellOf(r, d);
                    const override = isOverride(r, d);
                    const shift = cell.shift_id
                      ? shiftOf.get(cell.shift_id)
                      : undefined;
                    return (
                      <td
                        key={k}
                        style={cellStyle(picked === k, override)}
                        onClick={() => {
                          setPicked(k);
                          gridRef.current?.focus();
                        }}
                        onDoubleClick={() => {
                          setPicked(k);
                          setEditing(k);
                        }}
                      >
                        <Dropdown
                          trigger={["contextMenu"]}
                          open={editing === k}
                          onOpenChange={(o) => setEditing(o ? k : null)}
                          menu={{
                            items: [
                              ...(shifts ?? []).map((s) => ({
                                key: s.id,
                                label: s.name,
                                onClick: () =>
                                  setCell(r, d, {
                                    shift_id: s.id,
                                    week_off: false,
                                  }),
                              })),
                              { type: "divider" as const },
                              {
                                key: "off",
                                label: "Week off",
                                onClick: () =>
                                  setCell(r, d, {
                                    shift_id: null,
                                    week_off: true,
                                  }),
                              },
                              {
                                key: "none",
                                label: "No shift",
                                onClick: () =>
                                  setCell(r, d, {
                                    shift_id: null,
                                    week_off: false,
                                  }),
                              },
                              {
                                key: "reset",
                                label: "Back to usual",
                                disabled: !override,
                                onClick: () => setCell(r, d, null),
                              },
                            ],
                          }}
                        >
                          <div style={{ minHeight: 26 }}>
                            {cell.week_off ? (
                              <span
                                style={{
                                  display: "inline-flex",
                                  padding: "2px 9px",
                                  borderRadius: 6,
                                  fontSize: 12.5,
                                  background: c.amberSoft,
                                  color: c.amber,
                                  // Muted while it is only the usual pattern.
                                  opacity: override ? 1 : 0.65,
                                }}
                              >
                                Week off
                              </span>
                            ) : shift ? (
                              <span style={{ opacity: override ? 1 : 0.65 }}>
                                <ShiftChip
                                  shift={shift}
                                  title={
                                    override
                                      ? `${shift.name} — set for this day`
                                      : `${shift.name} — usual shift`
                                  }
                                />
                              </span>
                            ) : (
                              <span
                                style={{ color: c.textTertiary, fontSize: 12.5 }}
                              >
                                No shift
                              </span>
                            )}
                          </div>
                        </Dropdown>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "10px 16px",
          borderTop: `1px solid ${c.hair}`,
          fontSize: 13,
          color: c.textSecondary,
        }}
      >
        Showing <b>{rows.length}</b> of <b>{rows.length}</b> Results
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 12.5, color: c.textTertiary }}>
          Faded cells follow the standing assignment.
        </span>
        <Button
          type="link"
          style={{ paddingInline: 0 }}
          onClick={() => onOpenSection("shift-assignment")}
        >
          Change that
        </Button>
      </div>
    </div>
  );
}
