"use client";

/**
 * Shifts — the working-hour patterns everything else is measured against.
 *
 * A shift is a window, a colour and a break. The window decides who is late
 * and how long a day was; the colour is how a roster of five shifts is read
 * at a glance; the break is what comes off the total. A shift with no window
 * is an open shift: nobody can be late against it.
 */

import { useMemo, useState } from "react";
import {
  App,
  Button,
  Dropdown,
  Form,
  Input,
  InputNumber,
  Modal,
  Switch,
  Table,
  TimePicker,
  Tooltip,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs from "dayjs";
import { useManagementEmployees } from "./use-management-employees";
import {
  useCreateManagementShift,
  useDeleteManagementShift,
  useManagementShifts,
  useUpdateManagementShift,
} from "./use-management-org";
import type { ManagementShift } from "./types";
import type { OpenSection } from "./org-lists";
import {
  MANAGEMENT_PAGINATION,
  MIcon,
  ManagementCard,
  NoDataFound,
  errorText,
  hoursMinutes,
  useManagementColors,
} from "./ui";

/** Sunday first, the way every attendance sheet in the country is laid out. */
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The palette the picker offers. Pale on purpose: these sit behind text. */
const SHIFT_COLORS = [
  "#d3e2f2",
  "#fbeedf",
  "#e0f0e4",
  "#f3e3f6",
  "#fde2e1",
  "#e4e7fb",
  "#e8f4f6",
  "#f6f0d9",
];

/**
 * A readable ink for a given chip colour.
 *
 * Darkening towards black alone goes muddy, so the hue is kept and only the
 * lightness is driven down — which is what makes a pale blue chip read as a
 * blue chip rather than a grey one.
 */
export function chipInk(bg: string): string {
  const hex = /^#[0-9a-fA-F]{6}$/.test(bg) ? bg : "#d3e2f2";
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return `hsl(${Math.round(h * 360)} ${Math.round(Math.min(s * 1.6, 0.55) * 100)}% 32%)`;
}

/** `11:00 AM`. */
function clock(t: string | null): string {
  if (!t) return "";
  const d = dayjs(`2000-01-01T${t}`);
  return d.isValid() ? d.format("hh:mm A") : t;
}

/** What a shift's day reads as: a window, or flexible when it has none. */
export function shiftWindow(shift: ManagementShift): string | null {
  if (!shift.start_time || !shift.end_time) return null;
  return `${clock(shift.start_time)} - ${clock(shift.end_time)}`;
}

/** The coloured pill a shift is shown as everywhere it is referenced. */
export function ShiftChip({
  shift,
  title,
}: {
  shift: Pick<ManagementShift, "name" | "color">;
  title?: string;
}) {
  return (
    <span
      title={title ?? shift.name}
      style={{
        display: "inline-flex",
        alignItems: "center",
        maxWidth: "100%",
        padding: "2px 9px",
        borderRadius: 6,
        fontSize: 12.5,
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
        background: shift.color,
        color: chipInk(shift.color),
      }}
    >
      {shift.name}
    </span>
  );
}

type ShiftForm = {
  name: string;
  color: string;
  open_shift: boolean;
  window: [dayjs.Dayjs, dayjs.Dayjs] | null;
  /** A fixed break window, or null when the break floats through the day. */
  break_window: [dayjs.Dayjs, dayjs.Dayjs] | null;
  break_minutes: number;
  grace_mins: number;
  is_default: boolean;
};

export function ManagementShiftsScreen({
  onOpenSection,
}: {
  onOpenSection: OpenSection;
}) {
  const c = useManagementColors();
  const { message, modal } = App.useApp();

  const { data: shifts, isLoading } = useManagementShifts();
  const { data: employees } = useManagementEmployees();
  const create = useCreateManagementShift();
  const update = useUpdateManagementShift();
  const remove = useDeleteManagementShift();

  const [editing, setEditing] = useState<ManagementShift | "new" | null>(null);

  const rows = useMemo(() => shifts ?? [], [shifts]);

  const countOf = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of employees ?? []) {
      if (!e.active || !e.shift_id) continue;
      map.set(e.shift_id, (map.get(e.shift_id) ?? 0) + 1);
    }
    return map;
  }, [employees]);

  /**
   * Saves, keeping "the default" to one shift.
   *
   * The database has a unique index that refuses a second default, so without
   * demoting the old one first the save would fail with a constraint error
   * that means nothing to the person who ticked a box.
   */
  const save = async (values: ShiftForm) => {
    const open = !!values.open_shift;
    const patch = {
      name: values.name.trim(),
      color: values.color,
      start_time: open || !values.window ? null : values.window[0].format("HH:mm:ss"),
      end_time: open || !values.window ? null : values.window[1].format("HH:mm:ss"),
      break_start: values.break_window?.[0].format("HH:mm:ss") ?? null,
      break_end: values.break_window?.[1].format("HH:mm:ss") ?? null,
      // A fixed window is also a length, and the two must not be able to
      // disagree: the window wins and the minutes are read off it.
      break_minutes: values.break_window
        ? Math.max(
            0,
            values.break_window[1].diff(values.break_window[0], "minute"),
          )
        : (values.break_minutes ?? 0),
      grace_mins: values.grace_mins ?? 15,
      is_default: !!values.is_default,
      updated_at: new Date().toISOString(),
    };
    const id = editing && editing !== "new" ? editing.id : null;
    try {
      if (patch.is_default) {
        for (const other of rows) {
          if (other.id !== id && other.is_default) {
            await update.mutateAsync({
              id: other.id,
              patch: { is_default: false },
            });
          }
        }
      }
      if (id) await update.mutateAsync({ id, patch });
      else await create.mutateAsync(patch);
      message.success(`${patch.name} saved.`);
      setEditing(null);
    } catch (e) {
      message.error(errorText(e));
    }
  };

  const confirmDelete = (row: ManagementShift) => {
    modal.confirm({
      title: `Delete ${row.name}?`,
      content:
        "Nobody is on this shift. Attendance already recorded against it keeps the hours it was given, so past months still add up. This cannot be undone.",
      okText: "Delete",
      okButtonProps: { danger: true },
      onOk: () =>
        remove
          .mutateAsync(row.id)
          .then(() => message.success(`${row.name} deleted.`))
          .catch((e: unknown) => message.error(errorText(e))),
    });
  };

  /**
   * Promotes one shift and demotes whoever held it.
   *
   * Demotion first, because the database has a unique index on "the default"
   * and would otherwise refuse the second one with a constraint error that
   * means nothing to the person who clicked a menu item.
   */
  const makeDefault = async (row: ManagementShift) => {
    try {
      for (const other of rows) {
        if (other.id !== row.id && other.is_default) {
          await update.mutateAsync({
            id: other.id,
            patch: { is_default: false },
          });
        }
      }
      await update.mutateAsync({
        id: row.id,
        patch: { is_default: true, updated_at: new Date().toISOString() },
      });
      message.success(`${row.name} is now the default shift.`);
    } catch (e) {
      message.error(errorText(e));
    }
  };

  const dayCell = (text: string | null): React.ReactNode => (
    <div style={{ display: "flex", justifyContent: "space-between" }}>
      {WEEKDAYS.map((d) => (
        <div
          key={d}
          style={{
            flex: 1,
            minWidth: 128,
            paddingRight: 10,
            whiteSpace: "nowrap",
            color: text ? c.textSecondary : c.textTertiary,
          }}
        >
          {text ?? "Flexible timing"}
        </div>
      ))}
    </div>
  );

  const columns: ColumnsType<ManagementShift> = [
    {
      title: "Shift Name",
      dataIndex: "name",
      width: 260,
      fixed: "left",
      sorter: (a, b) => a.name.localeCompare(b.name),
      render: (_, r) => (
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span
            style={{
              width: 12,
              height: 12,
              borderRadius: 3,
              flexShrink: 0,
              background: r.color,
            }}
          />
          <span style={{ color: c.text, whiteSpace: "nowrap" }}>{r.name}</span>
          {r.is_default ? <Badge>Default</Badge> : null}
          {r.is_system ? <Badge>System Defined</Badge> : null}
        </div>
      ),
    },
    {
      /*
        One column holding seven, the way the source screen does it: the days
        are a single run of times, not seven sortable columns.
      */
      title: (
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          {WEEKDAYS.map((d) => (
            <div
              key={d}
              style={{ flex: 1, minWidth: 128, fontWeight: 500, whiteSpace: "nowrap" }}
            >
              {d}
            </div>
          ))}
        </div>
      ),
      key: "week",
      width: 920,
      render: (_, r) => dayCell(shiftWindow(r)),
    },
    {
      title: "Break Time",
      dataIndex: "break_minutes",
      width: 140,
      align: "right",
      sorter: (a, b) => a.break_minutes - b.break_minutes,
      render: (_, r) =>
        r.break_minutes > 0 ? (
          <span style={{ color: c.text }}>{hoursMinutes(r.break_minutes)}</span>
        ) : (
          <Tooltip title="Nothing is deducted from this shift's hours.">
            <span style={{ color: c.textTertiary }}>Not Assigned</span>
          </Tooltip>
        ),
    },
    {
      title: "Assigned Employees",
      key: "count",
      width: 170,
      align: "right",
      sorter: (a, b) => (countOf.get(a.id) ?? 0) - (countOf.get(b.id) ?? 0),
      render: (_, r) => {
        const count = countOf.get(r.id) ?? 0;
        if (!count) return <span style={{ color: c.textTertiary }}>0</span>;
        return (
          <button
            type="button"
            onClick={() => onOpenSection("shift-assignment")}
            style={{
              all: "unset",
              cursor: "pointer",
              color: c.blue,
              textDecoration: "underline",
            }}
          >
            {count}
          </button>
        );
      },
    },
    {
      title: "Last Modified",
      dataIndex: "updated_at",
      width: 140,
      sorter: (a, b) => (a.updated_at ?? "").localeCompare(b.updated_at ?? ""),
      render: (_, r) => (
        <span style={{ color: c.text }}>
          {r.updated_at ? dayjs(r.updated_at).format("DD-MM-YYYY") : "—"}
        </span>
      ),
    },
    {
      title: "Action",
      key: "action",
      width: 80,
      fixed: "right",
      render: (_, r) => {
        const used = (countOf.get(r.id) ?? 0) > 0;
        return (
          <Dropdown
            trigger={["click"]}
            menu={{
              items: [
                { key: "edit", label: "Edit", onClick: () => setEditing(r) },
                {
                  key: "default",
                  label: r.is_default ? "Already the default" : "Set as default",
                  disabled: r.is_default,
                  onClick: () => makeDefault(r),
                },
                { type: "divider" },
                {
                  key: "delete",
                  label: r.is_system
                    ? "Built in — cannot delete"
                    : used
                      ? `In use by ${countOf.get(r.id)} ${used && countOf.get(r.id) === 1 ? "person" : "people"}`
                      : "Delete",
                  danger: !r.is_system && !used,
                  disabled: r.is_system || used,
                  onClick: () => confirmDelete(r),
                },
              ],
            }}
          >
            <Button type="text" icon={<MIcon name="more_vert" size={18} />} />
          </Dropdown>
        );
      },
    },
  ];

  return (
    <>
      <ManagementCard
        title="Shifts"
        count={rows.length}
        actions={
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <Button
              type="link"
              style={{ paddingInline: 0 }}
              onClick={() => onOpenSection("shift-assignment")}
            >
              Assign Shift
              <MIcon name="north_east" size={14} style={{ marginLeft: 2 }} />
            </Button>
            <span style={{ width: 1, height: 20, background: c.hair }} />
            <Button
              type="primary"
              icon={<MIcon name="add" size={16} />}
              onClick={() => setEditing("new")}
            >
              Create Shift
            </Button>
          </div>
        }
      >
        <Table<ManagementShift>
          rowKey="id"
          size="middle"
          loading={isLoading}
          dataSource={rows}
          columns={columns}
          locale={{ emptyText: <NoDataFound label="No shifts yet" /> }}
          pagination={MANAGEMENT_PAGINATION}
          scroll={{ x: 1700 }}
        />
      </ManagementCard>

      {editing !== null && (
        <ShiftModal
          key={editing === "new" ? "new" : editing.id}
          shift={editing === "new" ? null : editing}
          busy={create.isPending || update.isPending}
          onSubmit={save}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

/** The small grey pill beside a shift's name. */
function Badge({ children }: { children: React.ReactNode }) {
  const c = useManagementColors();
  return (
    <span
      style={{
        fontSize: 10.5,
        fontWeight: 600,
        lineHeight: 1,
        padding: "3px 7px",
        borderRadius: 999,
        whiteSpace: "nowrap",
        color: c.textSecondary,
        background: c.bg,
        border: `1px solid ${c.hair}`,
      }}
    >
      {children}
    </span>
  );
}

function ShiftModal({
  shift,
  busy,
  onSubmit,
  onClose,
}: {
  shift: ManagementShift | null;
  busy: boolean;
  onSubmit: (values: ShiftForm) => void;
  onClose: () => void;
}) {
  const c = useManagementColors();
  const [form] = Form.useForm<ShiftForm>();
  const open = Form.useWatch("open_shift", form);
  const color = Form.useWatch("color", form) ?? SHIFT_COLORS[0];
  const breakWindow = Form.useWatch("break_window", form);

  return (
    <Modal
      open
      title={shift ? "Edit Shift" : "Create Shift"}
      okText="Save"
      confirmLoading={busy}
      onCancel={onClose}
      onOk={() => form.submit()}
      width={520}
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={
          shift
            ? {
                name: shift.name,
                color: shift.color,
                open_shift: !shift.start_time,
                window:
                  shift.start_time && shift.end_time
                    ? [
                        dayjs(`2000-01-01T${shift.start_time}`),
                        dayjs(`2000-01-01T${shift.end_time}`),
                      ]
                    : null,
                break_window:
                  shift.break_start && shift.break_end
                    ? [
                        dayjs(`2000-01-01T${shift.break_start}`),
                        dayjs(`2000-01-01T${shift.break_end}`),
                      ]
                    : null,
                break_minutes: shift.break_minutes,
                grace_mins: shift.grace_mins,
                is_default: shift.is_default,
              }
            : {
                name: "",
                color: SHIFT_COLORS[0],
                open_shift: false,
                window: [
                  dayjs("2000-01-01T10:00:00"),
                  dayjs("2000-01-01T19:00:00"),
                ],
                break_window: null,
                break_minutes: 0,
                grace_mins: 15,
                is_default: false,
              }
        }
        onFinish={onSubmit}
        style={{ paddingTop: 8 }}
      >
        <Form.Item
          label="Shift name"
          name="name"
          rules={[{ required: true, message: "A shift needs a name." }]}
        >
          <Input
            placeholder="Morning Shift"
            autoFocus
            disabled={!!shift?.is_system}
          />
        </Form.Item>

        <Form.Item label="Colour" name="color">
          <ColorRow />
        </Form.Item>
        <div style={{ marginTop: -14, marginBottom: 16 }}>
          <span
            style={{
              display: "inline-flex",
              padding: "2px 9px",
              borderRadius: 6,
              fontSize: 12.5,
              background: color,
              color: chipInk(color),
            }}
          >
            {Form.useWatch("name", form) || "Preview"}
          </span>
        </div>

        <Form.Item
          label="Open shift"
          name="open_shift"
          valuePropName="checked"
          tooltip="No fixed start, so nobody can be late against it. Hours are still counted."
        >
          <Switch />
        </Form.Item>

        {!open ? (
          <Form.Item
            label="Working window"
            name="window"
            rules={[{ required: true, message: "Pick a start and an end." }]}
          >
            <TimePicker.RangePicker
              format="hh:mm A"
              use12Hours
              minuteStep={5}
              style={{ width: "100%" }}
            />
          </Form.Item>
        ) : null}

        <Form.Item
          label="Break window"
          name="break_window"
          tooltip="When the break is at a fixed time. Leave it empty for a break the team takes whenever it suits, and give the length below instead."
        >
          <TimePicker.RangePicker
            format="hh:mm A"
            use12Hours
            minuteStep={5}
            allowClear
            style={{ width: "100%" }}
            onChange={(v) =>
              form.setFieldValue(
                "break_minutes",
                v?.[0] && v[1] ? Math.max(0, v[1].diff(v[0], "minute")) : 0,
              )
            }
          />
        </Form.Item>

        <div style={{ display: "flex", gap: 12 }}>
          <Form.Item
            label="Break (minutes)"
            name="break_minutes"
            style={{ flex: 1 }}
            tooltip="Deducted from the day's hours. 0 deducts nothing."
          >
            <InputNumber
              style={{ width: "100%" }}
              min={0}
              max={480}
              disabled={!!breakWindow}
            />
          </Form.Item>
          <Form.Item
            label="Late grace (minutes)"
            name="grace_mins"
            style={{ flex: 1 }}
            tooltip="Arriving inside this window is not late."
          >
            <InputNumber
              style={{ width: "100%" }}
              min={0}
              max={120}
              disabled={!!open}
            />
          </Form.Item>
          <Form.Item
            label="Default"
            name="is_default"
            valuePropName="checked"
            tooltip="What a new employee is put on. Only one shift can hold this."
          >
            <Switch />
          </Form.Item>
        </div>

        {shift?.is_system ? (
          <div style={{ fontSize: 12.5, color: c.textTertiary }}>
            This shift ships with the module, so its name is fixed. Its colour
            and break are yours to change.
          </div>
        ) : null}
      </Form>
    </Modal>
  );
}

/** The swatch row. A plain control so antd's Form can own the value. */
function ColorRow({
  value,
  onChange,
}: {
  value?: string;
  onChange?: (v: string) => void;
}) {
  const c = useManagementColors();
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      {SHIFT_COLORS.map((hex) => (
        <button
          key={hex}
          type="button"
          aria-label={hex}
          onClick={() => onChange?.(hex)}
          style={{
            all: "unset",
            cursor: "pointer",
            width: 28,
            height: 28,
            borderRadius: 7,
            background: hex,
            boxSizing: "border-box",
            border:
              value === hex ? `2px solid ${c.indigo}` : `1px solid ${c.hair}`,
          }}
        />
      ))}
    </div>
  );
}
