"use client";

/**
 * Shift Assignment — who works which pattern, and which days they rest.
 *
 * Standing assignment only: one shift and one set of week offs per person,
 * in force until someone changes it. A single different Tuesday belongs on
 * the Roster, not here.
 */

import { useMemo, useState } from "react";
import { App, Button, Checkbox, Modal, Radio, Select, Table, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  useManagementEmployees,
  useUpdateManagementEmployee,
} from "./use-management-employees";
import { useManagementShifts } from "./use-management-org";
import {
  managementSetting,
  useManagementSettings,
} from "./use-management-settings";
import type { ManagementEmployeeWithRefs, ManagementShift } from "./types";
import type { OpenSection } from "./org-lists";
import { ShiftChip, WEEKDAYS } from "./shifts";
import {
  MANAGEMENT_PAGINATION,
  ManagementCard,
  NoDataFound,
  errorText,
  useManagementColors,
} from "./ui";

/** The single letters the pills show, Sunday first. */
const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/**
 * 7 is the "works every day" marker, not a day.
 *
 * An empty array has to mean "nobody has set this person's week offs, so the
 * team's day applies" — otherwise there is no way to say "this person has no
 * week off at all" without it looking like the question was never asked.
 */
const WORKS_EVERY_DAY = 7;

/** Which days this person rests, after the team default is applied. */
export function weekOffsOf(
  employee: { week_offs: number[] | null },
  teamDay: number,
): number[] {
  const own = employee.week_offs ?? [];
  if (own.includes(WORKS_EVERY_DAY)) return [];
  if (!own.length) return [teamDay];
  return own;
}

export function ManagementShiftAssignmentScreen({
  onOpenSection,
}: {
  onOpenSection: OpenSection;
}) {
  const c = useManagementColors();
  const { message } = App.useApp();

  const { data: employees, isLoading } = useManagementEmployees();
  const { data: shifts } = useManagementShifts();
  const { data: settings } = useManagementSettings();
  const updateEmployee = useUpdateManagementEmployee();

  const [selected, setSelected] = useState<string[]>([]);
  const [view, setView] = useState<"standard" | "weekly">("standard");
  const [dialog, setDialog] = useState<"shift" | "weekoff" | null>(null);

  const teamDay = managementSetting(settings, "week_off_day");
  const rows = useMemo(
    () => (employees ?? []).filter((e) => e.active),
    [employees],
  );

  const shiftOf = useMemo(() => {
    const map = new Map<string, ManagementShift>();
    for (const s of shifts ?? []) map.set(s.id, s);
    return map;
  }, [shifts]);

  const chosen = rows.filter((r) => selected.includes(r.id));

  /** Writes the same value to every ticked row, one request each. */
  const applyToSelected = async (
    patch: Record<string, unknown>,
    said: string,
  ) => {
    try {
      for (const r of chosen) {
        await updateEmployee.mutateAsync({ id: r.id, patch });
      }
      message.success(
        `${said} for ${chosen.length} ${chosen.length === 1 ? "person" : "people"}.`,
      );
      setDialog(null);
      setSelected([]);
    } catch (e) {
      message.error(errorText(e));
    }
  };

  const weekOffPills = (r: ManagementEmployeeWithRefs) => {
    const offs = weekOffsOf(r, teamDay);
    const inherited = !(r.week_offs ?? []).length;
    return (
      <div style={{ display: "flex", gap: 4 }}>
        {DAY_LETTERS.map((letter, day) => {
          const off = offs.includes(day);
          return (
            <Tooltip
              key={day}
              title={
                off
                  ? `${DAY_NAMES[day]} — week off${inherited ? " (team default)" : ""}`
                  : `${DAY_NAMES[day]} — working day`
              }
            >
              <span
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 6,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 11.5,
                  fontWeight: 600,
                  border: `1px solid ${off ? "transparent" : c.hair}`,
                  background: off ? c.amberSoft : "transparent",
                  color: off ? c.amber : c.textTertiary,
                  // An inherited day is the team's answer, not this person's.
                  opacity: off && inherited ? 0.7 : 1,
                }}
              >
                {letter}
              </span>
            </Tooltip>
          );
        })}
      </div>
    );
  };

  const employeeCol: ColumnsType<ManagementEmployeeWithRefs>[number] = {
    title: "Employee",
    dataIndex: "name",
    width: 200,
    fixed: "left",
    sorter: (a, b) => a.name.localeCompare(b.name),
    render: (_, r) => (
      <div>
        <div style={{ fontWeight: 500, color: c.text }}>{r.name}</div>
        <div style={{ fontSize: 12, color: c.textTertiary }}>{r.emp_code}</div>
      </div>
    ),
  };

  const rolesCol: ColumnsType<ManagementEmployeeWithRefs>[number] = {
    title: "Roles",
    dataIndex: "designation",
    width: 180,
    sorter: (a, b) => (a.designation ?? "").localeCompare(b.designation ?? ""),
    render: (_, r) => (
      <div>
        <div style={{ color: c.text }}>
          {r.designation || <span style={{ color: c.textTertiary }}>—</span>}
        </div>
        <div style={{ fontSize: 12, color: c.textTertiary }}>
          {r.department?.name ?? ""}
        </div>
      </div>
    ),
  };

  const standard: ColumnsType<ManagementEmployeeWithRefs> = [
    employeeCol,
    rolesCol,
    {
      title: "Punch In Branch",
      dataIndex: ["branch", "name"],
      width: 200,
      sorter: (a, b) =>
        (a.branch?.name ?? "").localeCompare(b.branch?.name ?? ""),
      render: (_, r) =>
        r.branch?.name ?? <span style={{ color: c.textTertiary }}>—</span>,
    },
    {
      title: "Week offs",
      key: "weekoffs",
      width: 230,
      render: (_, r) => weekOffPills(r),
    },
    {
      title: "Shifts",
      key: "shift",
      width: 240,
      sorter: (a, b) =>
        (shiftOf.get(a.shift_id ?? "")?.name ?? "").localeCompare(
          shiftOf.get(b.shift_id ?? "")?.name ?? "",
        ),
      render: (_, r) => {
        const s = r.shift_id ? shiftOf.get(r.shift_id) : undefined;
        if (!s)
          return (
            <Tooltip title="No shift assigned, so this person's hours are counted against nothing.">
              <span style={{ color: c.amber }}>Not assigned</span>
            </Tooltip>
          );
        return <ShiftChip shift={s} />;
      },
    },
  ];

  /**
   * The week at a glance.
   *
   * Same rows, one column per day: either the shift they are on or the rest
   * day. It answers "who is in on Sunday" without reading seven pills and a
   * chip and joining them in your head.
   */
  const weekly: ColumnsType<ManagementEmployeeWithRefs> = [
    employeeCol,
    rolesCol,
    ...WEEKDAYS.map((label, day) => ({
      title: label,
      key: `d${day}`,
      width: 150,
      render: (_: unknown, r: ManagementEmployeeWithRefs) => {
        if (weekOffsOf(r, teamDay).includes(day)) {
          return (
            <span
              style={{
                display: "inline-flex",
                padding: "2px 9px",
                borderRadius: 6,
                fontSize: 12.5,
                background: c.amberSoft,
                color: c.amber,
              }}
            >
              Week off
            </span>
          );
        }
        const s = r.shift_id ? shiftOf.get(r.shift_id) : undefined;
        return s ? (
          <ShiftChip shift={s} />
        ) : (
          <span style={{ color: c.textTertiary }}>—</span>
        );
      },
    })),
  ];

  return (
    <>
      <ManagementCard
        title="Shift Assignment"
        count={rows.length}
        actions={
          <Radio.Group
            value={view}
            onChange={(e) => setView(e.target.value)}
            optionType="button"
            buttonStyle="solid"
            options={[
              { value: "standard", label: "Standard View" },
              { value: "weekly", label: "Weekly View" },
            ]}
          />
        }
      >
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
          <span style={{ color: c.textSecondary, fontSize: 13.5 }}>
            {selected.length
              ? `${selected.length} selected`
              : "Select Employee to Assign Shift"}
          </span>
          <span style={{ flex: 1 }} />
          <Button
            type="link"
            disabled={!selected.length}
            onClick={() => setDialog("weekoff")}
          >
            Modify Week Off
          </Button>
          <Button
            type="primary"
            disabled={!selected.length}
            onClick={() => setDialog("shift")}
          >
            Assign Shift
          </Button>
        </div>

        <Table<ManagementEmployeeWithRefs>
          rowKey="id"
          size="middle"
          loading={isLoading}
          dataSource={rows}
          columns={view === "standard" ? standard : weekly}
          rowSelection={{
            selectedRowKeys: selected,
            onChange: (keys) => setSelected(keys as string[]),
          }}
          locale={{ emptyText: <NoDataFound label="No employees yet" /> }}
          pagination={MANAGEMENT_PAGINATION}
          scroll={{ x: view === "standard" ? 1180 : 1430 }}
        />
      </ManagementCard>

      {dialog === "shift" && (
        <AssignShiftModal
          people={chosen.map((r) => r.name)}
          shifts={shifts ?? []}
          busy={updateEmployee.isPending}
          onClose={() => setDialog(null)}
          onNoShifts={() => onOpenSection("shifts")}
          onSubmit={(shiftId) =>
            applyToSelected(
              { shift_id: shiftId },
              shiftId
                ? `Shift set to ${shiftOf.get(shiftId)?.name ?? "the chosen shift"}`
                : "Shift cleared",
            )
          }
        />
      )}

      {dialog === "weekoff" && (
        <WeekOffModal
          people={chosen.map((r) => r.name)}
          teamDay={teamDay}
          busy={updateEmployee.isPending}
          onClose={() => setDialog(null)}
          onSubmit={(days) =>
            applyToSelected({ week_offs: days }, "Week offs updated")
          }
        />
      )}
    </>
  );
}

/** Says who a bulk change is about, so nobody changes thirty people blind. */
function Who({ people }: { people: string[] }) {
  const c = useManagementColors();
  const shown = people.slice(0, 4).join(", ");
  return (
    <div style={{ fontSize: 13, color: c.textSecondary, marginBottom: 14 }}>
      {people.length === 1
        ? shown
        : `${shown}${people.length > 4 ? ` and ${people.length - 4} more` : ""} — ${people.length} people`}
    </div>
  );
}

function AssignShiftModal({
  people,
  shifts,
  busy,
  onSubmit,
  onClose,
  onNoShifts,
}: {
  people: string[];
  shifts: ManagementShift[];
  busy: boolean;
  onSubmit: (shiftId: string | null) => void;
  onClose: () => void;
  onNoShifts: () => void;
}) {
  const [value, setValue] = useState<string | null>(
    shifts.find((s) => s.is_default)?.id ?? shifts[0]?.id ?? null,
  );
  return (
    <Modal
      open
      title="Assign Shift"
      okText="Assign"
      confirmLoading={busy}
      onCancel={onClose}
      onOk={() => onSubmit(value)}
      width={440}
    >
      <Who people={people} />
      {shifts.length ? (
        <Select
          style={{ width: "100%" }}
          value={value}
          onChange={setValue}
          allowClear
          placeholder="No shift"
          options={shifts.map((s) => ({
            value: s.id,
            label: s.is_default ? `${s.name} (default)` : s.name,
          }))}
        />
      ) : (
        <Button type="link" style={{ paddingInline: 0 }} onClick={onNoShifts}>
          No shifts exist yet — create one first
        </Button>
      )}
    </Modal>
  );
}

function WeekOffModal({
  people,
  teamDay,
  busy,
  onSubmit,
  onClose,
}: {
  people: string[];
  teamDay: number;
  busy: boolean;
  onSubmit: (days: number[]) => void;
  onClose: () => void;
}) {
  const c = useManagementColors();
  const [mode, setMode] = useState<"team" | "pick" | "none">("pick");
  const [days, setDays] = useState<number[]>([teamDay]);

  return (
    <Modal
      open
      title="Modify Week Off"
      okText="Save"
      confirmLoading={busy}
      onCancel={onClose}
      onOk={() =>
        onSubmit(
          mode === "team" ? [] : mode === "none" ? [WORKS_EVERY_DAY] : days,
        )
      }
      width={460}
    >
      <Who people={people} />
      <Radio.Group
        value={mode}
        onChange={(e) => setMode(e.target.value)}
        style={{ display: "flex", flexDirection: "column", gap: 10 }}
      >
        <Radio value="team">
          Follow the team&apos;s day ({DAY_NAMES[teamDay]})
        </Radio>
        <Radio value="pick">Pick days</Radio>
        <Radio value="none">No week off — works every day</Radio>
      </Radio.Group>

      {mode === "pick" ? (
        <div style={{ marginTop: 14, paddingLeft: 24 }}>
          <Checkbox.Group
            value={days}
            onChange={(v) => setDays(v as number[])}
            options={DAY_NAMES.map((label, value) => ({ label, value }))}
            style={{ display: "flex", flexWrap: "wrap", gap: 8 }}
          />
          {!days.length ? (
            <div style={{ marginTop: 10, fontSize: 12.5, color: c.amber }}>
              Nothing ticked is the same as working every day.
            </div>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}
