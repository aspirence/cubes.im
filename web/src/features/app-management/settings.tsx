"use client";

/**
 * Settings.
 *
 * The source page is a list of setting groups on the left and, on the right,
 * the templates belonging to whichever group is open — each a row with the
 * employees it covers, when it last changed, and a menu to open its values.
 *
 * There is one template per group here and it is the built-in one, because
 * the team has exactly one settings row and every employee is covered by it.
 * Rather than invent a template store nothing reads, each row stands for the
 * real columns behind that group, and "View / edit values" edits them. When a
 * group has no columns behind it yet — Salary Slip — the row is not faked;
 * the pane says there is nothing there.
 */

import { useMemo, useState } from "react";
import {
  App,
  Button,
  Drawer,
  Dropdown,
  Form,
  Input,
  InputNumber,
  Select,
  Switch,
  Table,
  Tooltip,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs from "dayjs";
import {
  MANAGEMENT_SETTING_DEFAULTS,
  useManagementSettings,
  useSaveManagementSettings,
} from "./use-management-settings";
import { useManagementEmployees } from "./use-management-employees";
import type { ManagementSettings } from "./types";
import {
  MANAGEMENT_PAGINATION,
  MIcon,
  ManagementCard,
  ManagementChip,
  NoDataFound,
  errorText,
  useManagementColors,
} from "./ui";

/* ------------------------------------------------------------------ */
/* What each group is made of                                          */
/* ------------------------------------------------------------------ */

type SettingKey = keyof Omit<ManagementSettings, "team_id" | "updated_at">;

type FieldSpec =
  | {
      kind: "number";
      key: SettingKey;
      label: string;
      help?: string;
      min?: number;
      max?: number;
      step?: number;
      suffix?: string;
    }
  | { kind: "switch"; key: SettingKey; label: string; help?: string }
  | {
      kind: "text";
      key: SettingKey;
      label: string;
      help?: string;
      placeholder?: string;
    }
  | {
      kind: "select";
      key: SettingKey;
      label: string;
      help?: string;
      options: { value: string | number; label: string }[];
    }
  | {
      kind: "multi";
      key: SettingKey;
      label: string;
      help?: string;
      options: { value: string; label: string }[];
    };

type Leaf = {
  key: string;
  label: string;
  /** The template's name, as the row shows it. */
  template: string;
  fields: FieldSpec[];
};

type Group = { key: string; label: string; icon: string; leaves: Leaf[] };

const WEEK_DAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
].map((label, value) => ({ value, label }));

const SETTING_GROUPS: Group[] = [
  {
    key: "templates",
    label: "Templates",
    icon: "description",
    leaves: [
      {
        key: "attendance-settings",
        label: "Attendance Settings",
        template: "Attendance Rules",
        fields: [
          {
            kind: "number",
            key: "late_grace_mins",
            label: "Late grace",
            help: "Arriving within this many minutes of the shift start is still on time.",
            min: 0,
            max: 240,
            suffix: "min",
          },
          {
            kind: "switch",
            key: "mark_late",
            label: "Mark late arrivals",
            help: "Off means a late arrival is simply present, with no Late mark on the day.",
          },
          {
            kind: "number",
            key: "half_day_after_mins",
            label: "Half day after",
            help: "Net working minutes — breaks already deducted — that earn half a day.",
            min: 0,
            max: 720,
            suffix: "min",
          },
          {
            kind: "number",
            key: "full_day_mins",
            label: "Full day after",
            help: "Net working minutes that earn a full day.",
            min: 0,
            max: 1440,
            suffix: "min",
          },
          {
            kind: "number",
            key: "standard_shift_hours",
            label: "Standard shift",
            help: "Used where a shift has no hours of its own, and by the hourly payroll.",
            min: 1,
            max: 24,
            step: 0.5,
            suffix: "hrs",
          },
          {
            kind: "select",
            key: "week_off_day",
            label: "Weekly off",
            help: "The day an employee with no week-offs of their own gets off.",
            options: WEEK_DAYS,
          },
        ],
      },
      {
        key: "automation-rules",
        label: "Automation Rules",
        template: "Punch Automation",
        fields: [
          {
            kind: "select",
            key: "direction_mode",
            label: "Punch direction",
            help: "Auto alternates in and out through the day; Device trusts what the machine sent.",
            options: [
              { value: "auto", label: "Auto — alternate in / out" },
              { value: "device", label: "Device — trust the machine" },
            ],
          },
          {
            kind: "number",
            key: "duplicate_window_secs",
            label: "Duplicate window",
            help: "A second punch inside this window is the same finger read twice, and is dropped.",
            min: 0,
            max: 3600,
            suffix: "sec",
          },
          {
            kind: "number",
            key: "auto_checkout_hours",
            label: "Auto check-out after",
            help: "Someone who never punched out is closed off this many hours after punching in.",
            min: 1,
            max: 24,
            suffix: "hrs",
          },
        ],
      },
    ],
  },
  {
    key: "attendance-employees",
    label: "Attendance & Employees",
    icon: "groups",
    leaves: [
      {
        key: "attendance-management",
        label: "Attendance Management",
        template: "Punch Methods",
        fields: [
          {
            kind: "multi",
            key: "allowed_methods",
            label: "Allowed punch methods",
            help: "A punch arriving by any other method is refused.",
            options: [
              { value: "finger", label: "Fingerprint device" },
              { value: "mobile", label: "Mobile app" },
              { value: "manual", label: "Manual entry" },
              { value: "face", label: "Face device" },
              { value: "card", label: "Card / RFID" },
            ],
          },
          {
            kind: "number",
            key: "mobile_attempt_limit",
            label: "Mobile attempts a day",
            help: "How many times one employee may punch from the app in a day.",
            min: 1,
            max: 10,
          },
        ],
      },
      {
        key: "employee-management",
        label: "Employee Management",
        template: "Organisation Details",
        fields: [
          {
            kind: "text",
            key: "org_name",
            label: "Organisation name",
            help: "Printed at the head of every report and payslip.",
            placeholder: "As it should read on a report",
          },
          {
            kind: "text",
            key: "org_code",
            label: "Organisation code",
            help: "Short code that prefixes employee codes.",
            placeholder: "AW",
          },
          {
            kind: "text",
            key: "support_phone",
            label: "Support phone",
            help: "Shown to employees in the app when a punch will not go through.",
            placeholder: "Who an employee should ring",
          },
        ],
      },
    ],
  },
  {
    key: "payroll-payslips",
    label: "Payroll & Payslips",
    icon: "payments",
    leaves: [
      {
        key: "payroll-management",
        label: "Payroll Management",
        template: "Payroll Rules",
        fields: [
          {
            kind: "number",
            key: "basic_pct",
            label: "Basic",
            help: "Percentage of CTC taken as basic pay.",
            min: 0,
            max: 100,
            suffix: "%",
          },
          {
            kind: "number",
            key: "hra_pct",
            label: "HRA",
            help: "Percentage of basic paid as house rent allowance.",
            min: 0,
            max: 100,
            suffix: "%",
          },
          {
            kind: "number",
            key: "pf_pct",
            label: "Provident fund",
            help: "Percentage of the PF wage deducted.",
            min: 0,
            max: 100,
            suffix: "%",
          },
          {
            kind: "number",
            key: "pf_wage_ceiling",
            label: "PF wage ceiling",
            help: "PF is taken on basic up to this much, and no more.",
            min: 0,
            suffix: "₹",
          },
          {
            kind: "number",
            key: "pt_amount",
            label: "Professional tax",
            help: "Flat monthly deduction.",
            min: 0,
            suffix: "₹",
          },
          {
            kind: "number",
            key: "pt_exempt_below",
            label: "PT exempt below",
            help: "Earn less than this in a month and no professional tax is taken.",
            min: 0,
            suffix: "₹",
          },
        ],
      },
      {
        key: "salary-slip",
        label: "Salary Slip",
        template: "",
        fields: [],
      },
    ],
  },
  {
    key: "devices-apps",
    label: "Devices & Apps",
    icon: "memory",
    leaves: [
      {
        key: "configurations",
        label: "Configurations",
        template: "Device Configuration",
        fields: [
          {
            kind: "switch",
            key: "auto_sync",
            label: "Auto sync devices",
            help: "Pull punches from every device on a timer instead of only when asked.",
          },
          {
            kind: "number",
            key: "sync_interval_mins",
            label: "Sync every",
            help: "How often the pull runs while auto sync is on.",
            min: 1,
            max: 1440,
            suffix: "min",
          },
          {
            kind: "switch",
            key: "offline_buffer",
            label: "Offline buffer",
            help: "Keep punches on the device while the network is down and send them later.",
          },
          {
            kind: "text",
            key: "push_url",
            label: "Push URL",
            help: "Where devices post punches. Leave empty for pull-only devices.",
            placeholder: "https://…",
          },
          {
            kind: "switch",
            key: "seed_demo_punches",
            label: "Seed demo punches",
            help: "Writes made-up punches so the screens have something to show. For demos only.",
          },
        ],
      },
    ],
  },
];

const ALL_LEAVES = SETTING_GROUPS.flatMap((g) => g.leaves);
const GROUP_OF = new Map<string, string>(
  SETTING_GROUPS.flatMap((g) => g.leaves.map((l) => [l.key, g.key] as const)),
);

/**
 * What a field shows before the team has ever saved Settings.
 *
 * The numeric half defers to MANAGEMENT_SETTING_DEFAULTS, because that is what
 * the attendance and payroll code actually computes with when the row is
 * missing — a screen that showed the table's own defaults instead would be
 * telling the reader something the rest of the module does not believe.
 */
const FALLBACKS: Record<string, unknown> = {
  ...MANAGEMENT_SETTING_DEFAULTS,
  mark_late: true,
  direction_mode: "auto",
  auto_checkout_hours: 14,
  allowed_methods: ["finger", "mobile", "manual"],
  mobile_attempt_limit: 7,
  org_name: "",
  org_code: "",
  support_phone: "",
  auto_sync: true,
  sync_interval_mins: 5,
  offline_buffer: true,
  push_url: "",
  seed_demo_punches: false,
};

function valueOf(
  settings: ManagementSettings | null | undefined,
  key: SettingKey,
): unknown {
  const v = settings?.[key];
  return v === undefined || v === null ? FALLBACKS[key] : v;
}

/** `15 min`, `On`, `Sunday`, `Fingerprint device, Mobile app` — the read-only line. */
function describe(field: FieldSpec, value: unknown): string {
  switch (field.kind) {
    case "switch":
      return value ? "On" : "Off";
    case "select": {
      const hit = field.options.find((o) => String(o.value) === String(value));
      return hit ? hit.label : String(value ?? "-");
    }
    case "multi": {
      const list = Array.isArray(value) ? (value as string[]) : [];
      if (!list.length) return "None";
      return list
        .map((v) => field.options.find((o) => o.value === v)?.label ?? v)
        .join(", ");
    }
    case "text":
      return String(value ?? "") || "Not set";
    case "number": {
      const n = Number(value ?? 0);
      const shown = Number.isFinite(n) ? n.toLocaleString("en-IN") : "-";
      if (field.suffix === "₹") return `₹ ${shown}`;
      return field.suffix ? `${shown} ${field.suffix}` : shown;
    }
  }
}

/* ------------------------------------------------------------------ */
/* The screen                                                          */
/* ------------------------------------------------------------------ */

type TemplateRow = {
  key: string;
  name: string;
  assigned: number;
  modified: string | null;
};

export function ManagementSettingsScreen({
  onOpenSection,
}: {
  onOpenSection?: (key: string, params?: Record<string, string>) => void;
}) {
  const c = useManagementColors();
  const { message } = App.useApp();

  const { data: settings, isLoading } = useManagementSettings();
  const { data: employees } = useManagementEmployees();
  const save = useSaveManagementSettings();

  const [leafKey, setLeafKey] = useState(ALL_LEAVES[0].key);
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState(false);

  const leaf = useMemo(
    () => ALL_LEAVES.find((l) => l.key === leafKey) ?? ALL_LEAVES[0],
    [leafKey],
  );

  /** Everyone on the books is covered: there is one settings row per team. */
  const assigned = useMemo(
    () => (employees ?? []).filter((e) => e.active && !e.is_placeholder).length,
    [employees],
  );

  const activeGroup = GROUP_OF.get(leaf.key);
  const isOpenRow = (key: string) => toggled[key] ?? key === activeGroup;

  const rows: TemplateRow[] = leaf.fields.length
    ? [
        {
          key: leaf.key,
          name: leaf.template,
          assigned,
          modified: settings?.updated_at ?? null,
        },
      ]
    : [];

  const columns: ColumnsType<TemplateRow> = [
    {
      title: "Template Name",
      dataIndex: "name",
      width: 240,
      sorter: (a, b) => a.name.localeCompare(b.name),
      filters: rows.map((r) => ({ text: r.name, value: r.name })),
      filterSearch: true,
      onFilter: (value, row) => row.name === value,
      render: (_v, row) => (
        <div
          style={{ display: "flex", flexDirection: "column", gap: 4, lineHeight: 1.3 }}
        >
          <span style={{ color: c.text }}>{row.name}</span>
          <span>
            <ManagementChip>Default</ManagementChip>
          </span>
        </div>
      ),
    },
    {
      title: "Assigned Employees",
      dataIndex: "assigned",
      width: 170,
      sorter: (a, b) => a.assigned - b.assigned,
      filters: rows.map((r) => ({
        text: String(r.assigned),
        value: r.assigned,
      })),
      onFilter: (value, row) => row.assigned === value,
      render: (v: number) => (
        <Tooltip title="Every employee on the books — this team has one set of settings, and it applies to all of them.">
          <Button
            type="link"
            style={{ padding: 0, textDecoration: "underline" }}
            onClick={() => onOpenSection?.("employees")}
          >
            {v}
          </Button>
        </Tooltip>
      ),
    },
    {
      title: "Last Modified",
      dataIndex: "modified",
      width: 180,
      sorter: (a, b) => (a.modified ?? "").localeCompare(b.modified ?? ""),
      render: (v: string | null) =>
        v ? (
          dayjs(v).format("DD MMM YYYY")
        ) : (
          <span style={{ color: c.textTertiary }}>Never edited</span>
        ),
    },
    {
      title: "Action",
      key: "action",
      width: 80,
      render: () => (
        <Dropdown
          trigger={["click"]}
          menu={{
            items: [{ key: "edit", label: "View / edit values" }],
            onClick: () => setEditing(true),
          }}
        >
          <Button type="text" icon={<MIcon name="more_vert" size={18} />} />
        </Dropdown>
      ),
    },
  ];

  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 18 }}>
      <nav
        style={{
          flex: "0 0 240px",
          border: `1px solid ${c.hair}`,
          borderRadius: 12,
          background: c.panel,
          padding: 10,
        }}
      >
        {SETTING_GROUPS.map((group) => {
          const open = isOpenRow(group.key);
          const holdsActive = group.leaves.some((l) => l.key === leaf.key);
          return (
            <div key={group.key}>
              <button
                type="button"
                aria-expanded={open}
                onClick={() =>
                  setToggled((prev) => ({ ...prev, [group.key]: !open }))
                }
                style={{
                  all: "unset",
                  boxSizing: "border-box",
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  width: "100%",
                  padding: "9px 10px",
                  borderRadius: 8,
                  cursor: "pointer",
                  fontSize: 13.5,
                  color: holdsActive && !open ? c.indigo : c.textSecondary,
                  background: holdsActive && !open ? c.indigoSoft : "transparent",
                  fontWeight: holdsActive ? 600 : 400,
                }}
              >
                <MIcon
                  name={group.icon}
                  size={18}
                  color={holdsActive ? c.indigo : c.textTertiary}
                />
                <span style={{ flex: 1 }}>{group.label}</span>
                <MIcon
                  name={open ? "expand_more" : "chevron_right"}
                  size={18}
                  color={c.textTertiary}
                />
              </button>

              {open ? (
                <div style={{ paddingLeft: 22, paddingBottom: 4 }}>
                  {group.leaves.map((child) => {
                    const active = child.key === leaf.key;
                    return (
                      <button
                        key={child.key}
                        type="button"
                        onClick={() => setLeafKey(child.key)}
                        style={{
                          all: "unset",
                          boxSizing: "border-box",
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          width: "100%",
                          padding: "7px 10px",
                          borderRadius: 8,
                          cursor: "pointer",
                          fontSize: 13,
                          color: active ? c.indigo : c.textSecondary,
                          background: active ? c.indigoSoft : "transparent",
                          fontWeight: active ? 600 : 400,
                        }}
                      >
                        <span
                          style={{
                            width: 5,
                            height: 5,
                            borderRadius: "50%",
                            background: active ? c.indigo : c.textTertiary,
                            opacity: active ? 1 : 0.5,
                          }}
                        />
                        <span style={{ flex: 1 }}>{child.label}</span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
      </nav>

      <div style={{ flex: 1, minWidth: 0 }}>
        <ManagementCard
          title={`${leaf.label} templates`}
          subtitle={
            leaf.fields.length
              ? "The built-in template behind this section, and the values it holds"
              : "Nothing is configurable here yet"
          }
          count={rows.length}
        >
          <Table
            rowKey="key"
            size="middle"
            loading={isLoading}
            columns={columns}
            dataSource={rows}
            scroll={{ x: 680 }}
            pagination={MANAGEMENT_PAGINATION}
            locale={{
              emptyText: (
                <NoDataFound label="No template behind this section yet" />
              ),
            }}
          />
        </ManagementCard>
      </div>

      {editing ? (
        <SettingsDrawer
          key={leaf.key}
          leaf={leaf}
          settings={settings}
          busy={save.isPending}
          onClose={() => setEditing(false)}
          onSave={async (patch) => {
            try {
              await save.mutateAsync({
                ...patch,
                updated_at: new Date().toISOString(),
              });
              message.success(`${leaf.template} saved.`);
              setEditing(false);
            } catch (err) {
              message.error(errorText(err));
            }
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * The values behind one section.
 *
 * Mounted only while open and keyed to the section, because antd keeps a form
 * store alive for the life of its `useForm` instance — reusing one across
 * sections would carry the last section's values into the next.
 */
function SettingsDrawer({
  leaf,
  settings,
  busy,
  onSave,
  onClose,
}: {
  leaf: Leaf;
  settings: ManagementSettings | null | undefined;
  busy: boolean;
  onSave: (patch: Partial<Omit<ManagementSettings, "team_id">>) => void;
  onClose: () => void;
}) {
  const c = useManagementColors();
  const [form] = Form.useForm();

  const initial = useMemo(() => {
    const out: Record<string, unknown> = {};
    for (const f of leaf.fields) out[f.key] = valueOf(settings, f.key);
    return out;
  }, [leaf, settings]);

  return (
    <Drawer
      open
      width={520}
      title={leaf.template || leaf.label}
      onClose={onClose}
      destroyOnHidden
      extra={
        <div style={{ display: "flex", gap: 8 }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="primary" loading={busy} onClick={() => form.submit()}>
            Save
          </Button>
        </div>
      }
    >
      <p style={{ color: c.textTertiary, marginTop: 0 }}>
        These are the live values. Saving them changes what every screen in
        Management computes with, for everyone on the team.
      </p>

      <Form
        form={form}
        layout="vertical"
        initialValues={initial}
        onFinish={(values) => {
          const patch: Record<string, unknown> = {};
          for (const f of leaf.fields) patch[f.key] = values[f.key];
          onSave(patch as Partial<Omit<ManagementSettings, "team_id">>);
        }}
      >
        {leaf.fields.map((field) => {
          const common = {
            name: field.key,
            label: field.label,
            extra: field.help,
          };
          if (field.kind === "switch") {
            return (
              <Form.Item key={field.key} {...common} valuePropName="checked">
                <Switch />
              </Form.Item>
            );
          }
          if (field.kind === "text") {
            return (
              <Form.Item key={field.key} {...common}>
                <Input placeholder={field.placeholder} allowClear />
              </Form.Item>
            );
          }
          if (field.kind === "select") {
            return (
              <Form.Item key={field.key} {...common} rules={[{ required: true }]}>
                <Select options={field.options} />
              </Form.Item>
            );
          }
          if (field.kind === "multi") {
            return (
              <Form.Item
                key={field.key}
                {...common}
                rules={[
                  {
                    validator: (_r, v: string[] | undefined) =>
                      v?.length
                        ? Promise.resolve()
                        : Promise.reject(
                            new Error(
                              "Allow at least one method, or nobody can punch at all.",
                            ),
                          ),
                  },
                ]}
              >
                <Select mode="multiple" options={field.options} />
              </Form.Item>
            );
          }
          return (
            <Form.Item
              key={field.key}
              {...common}
              rules={[{ required: true, message: `${field.label} is needed.` }]}
            >
              <InputNumber
                min={field.min}
                max={field.max}
                step={field.step}
                suffix={field.suffix === "₹" ? undefined : field.suffix}
                prefix={field.suffix === "₹" ? "₹" : undefined}
                style={{ width: "100%" }}
              />
            </Form.Item>
          );
        })}
      </Form>

      <div
        style={{
          borderTop: `1px solid ${c.hair}`,
          marginTop: 8,
          paddingTop: 14,
        }}
      >
        <span style={{ color: c.textTertiary, fontSize: 12.5 }}>
          Currently saved
        </span>
        <div style={{ marginTop: 8, display: "grid", gap: 6 }}>
          {leaf.fields.map((field) => (
            <div
              key={field.key}
              style={{ display: "flex", justifyContent: "space-between", gap: 12 }}
            >
              <span style={{ color: c.textSecondary, fontSize: 12.5 }}>
                {field.label}
              </span>
              <span style={{ color: c.text, fontSize: 12.5 }}>
                {describe(field, valueOf(settings, field.key))}
              </span>
            </div>
          ))}
        </div>
      </div>
    </Drawer>
  );
}
