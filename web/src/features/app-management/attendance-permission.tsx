"use client";

/**
 * Attendance Permission — what each person is allowed to do when punching.
 *
 * Four switches per employee over one row in a satellite table. No row at all
 * means "the team default", which is why every write here sends the complete
 * record: PostgREST's upsert replaces the row rather than patching it, so a
 * partial payload would quietly reset the three switches it left out.
 */

import { useMemo, useState } from "react";
import { App, Button, Dropdown, Select, Switch, Table, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  useManagementAttendancePermissions,
  useManagementEmployees,
  useClearManagementAttendancePermission,
  useSaveManagementAttendancePermission,
} from "./use-management-employees";
import {
  useManagementDevices,
  useManagementEnrollments,
} from "./use-management-devices";
import {
  useManagementBranches,
  useScopedBranchId,
} from "./use-management-org";
import {
  useManagementSettings,
  useSaveManagementSettings,
} from "./use-management-settings";
import type {
  ManagementAttendancePermission,
  ManagementEmployeeWithRefs,
} from "./types";
import type { OpenSection } from "./org-lists";
import {
  MANAGEMENT_PAGINATION,
  MIcon,
  ManagementCard,
  NoDataFound,
  errorText,
  useManagementColors,
} from "./ui";

/** The four switches, and what a person gets before anyone sets them. */
type Perms = {
  mobile_punch: boolean;
  geo_punch: boolean;
  auto_punch_out: boolean;
  manual_entry: boolean;
  overtime: boolean;
};

/**
 * Matches the column defaults in the migration.
 *
 * A phone is how most people punch, so that one starts on; the other three
 * each loosen a rule someone set on purpose, so they start off.
 */
const DEFAULT_PERMS: Perms = {
  mobile_punch: true,
  geo_punch: false,
  auto_punch_out: false,
  manual_entry: false,
  overtime: false,
};

/** The three switches the header can set for everyone at once. */
const BULK: { key: keyof Perms; label: string }[] = [
  { key: "mobile_punch", label: "Mobile Attendance" },
  { key: "geo_punch", label: "Geo Fencing" },
  { key: "auto_punch_out", label: "Auto Punch Out" },
];

export function ManagementAttendancePermissionScreen({
  onOpenSection,
}: {
  onOpenSection: OpenSection;
}) {
  const c = useManagementColors();
  const { message, modal } = App.useApp();

  const { data: employees, isLoading } = useManagementEmployees();
  const { data: permissionRows } = useManagementAttendancePermissions();
  const { data: enrollments } = useManagementEnrollments();
  const { data: devices } = useManagementDevices();
  const { data: branches } = useManagementBranches();
  const { data: settings } = useManagementSettings();

  const savePermission = useSaveManagementAttendancePermission();
  const clearPermission = useClearManagementAttendancePermission();
  const saveSettings = useSaveManagementSettings();

  const [selected, setSelected] = useState<string[]>([]);
  const [branchId, setBranchId] = useState<string>("all");
  /*
    Header ka branch scope yahan utar aata hai.

    Render-time reset, effect nahi: scope badla to filter wahin badal jata
    hai, aur reader ne khud koi doosri branch chun li ho to scope wahi rehne
    tak uski pasand nahi chhini jaati.
  */
  const scopedBranch = useScopedBranchId(branches);
  const [seenScope, setSeenScope] = useState(scopedBranch);
  if (scopedBranch !== seenScope) {
    setSeenScope(scopedBranch);
    setBranchId(scopedBranch ?? "all");
  }
  const [deviceId, setDeviceId] = useState<string>("any");

  /** Only people who are here; a leaver has nothing left to be allowed. */
  const rows = useMemo(
    () => (employees ?? []).filter((e) => e.active),
    [employees],
  );

  const shown = useMemo(
    () =>
      branchId === "all" ? rows : rows.filter((r) => r.branch_id === branchId),
    [rows, branchId],
  );

  const permOf = useMemo(() => {
    const map = new Map<string, Perms>();
    for (const row of (permissionRows ??
      []) as ManagementAttendancePermission[]) {
      map.set(row.employee_id, {
        mobile_punch: row.mobile_punch,
        geo_punch: row.geo_punch,
        auto_punch_out: row.auto_punch_out,
        manual_entry: row.manual_entry,
        overtime: row.overtime,
      });
    }
    return map;
  }, [permissionRows]);

  const permsFor = (id: string): Perms => permOf.get(id) ?? DEFAULT_PERMS;

  /**
   * Who is enrolled on a reader, and on which one.
   *
   * Only rows with `enrolled` true count: a mapping with no finger on the
   * machine behind it is an intention, not a registered biometric, and the
   * column would otherwise claim someone can punch when the reader will not
   * know them.
   */
  const enrolledOn = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const e of enrollments ?? []) {
      if (!e.enrolled) continue;
      const set = map.get(e.employee_id) ?? new Set<string>();
      set.add(e.device_id);
      map.set(e.employee_id, set);
    }
    return map;
  }, [enrollments]);

  const isEnrolled = (employeeId: string): boolean => {
    const set = enrolledOn.get(employeeId);
    if (!set) return false;
    return deviceId === "any" ? set.size > 0 : set.has(deviceId);
  };

  /** A branch with no pin cannot fence anything, so the switch stays off. */
  const branchHasFence = (id: string | null): boolean => {
    if (!id) return false;
    const b = branches?.find((x) => x.id === id);
    return !!b && b.latitude !== null && b.longitude !== null;
  };

  /** Writes the whole record, because an upsert replaces rather than patches. */
  const setOne = (employeeId: string, patch: Partial<Perms>) =>
    savePermission
      .mutateAsync({ employee_id: employeeId, ...permsFor(employeeId), ...patch })
      .catch((e: unknown) => message.error(errorText(e)));

  /**
   * The header's Enable/Disable pairs.
   *
   * They act on the ticked rows, and on everything currently listed when
   * nothing is ticked — which is the dangerous one, so that case asks first
   * and says how many people it is about to change.
   */
  const setMany = async (key: keyof Perms, value: boolean) => {
    const targets = selected.length
      ? shown.filter((r) => selected.includes(r.id))
      : shown;
    if (!targets.length) {
      message.info("Nobody to change.");
      return;
    }
    const label = BULK.find((b) => b.key === key)?.label ?? key;
    const run = async () => {
      try {
        for (const r of targets) {
          if (key === "geo_punch" && value && !branchHasFence(r.branch_id)) {
            continue;
          }
          await savePermission.mutateAsync({
            employee_id: r.id,
            ...permsFor(r.id),
            [key]: value,
          });
        }
        message.success(
          `${label} ${value ? "enabled" : "disabled"} for ${targets.length} ${
            targets.length === 1 ? "person" : "people"
          }.`,
        );
      } catch (e) {
        message.error(errorText(e));
      }
    };

    if (selected.length) return run();
    modal.confirm({
      title: `${value ? "Enable" : "Disable"} ${label} for everyone listed?`,
      content: `This changes ${targets.length} ${
        targets.length === 1 ? "person" : "people"
      }. Tick rows first to change only some of them.`,
      okText: value ? "Enable" : "Disable",
      onOk: run,
    });
  };

  const columns: ColumnsType<ManagementEmployeeWithRefs> = [
    {
      title: "Employee",
      dataIndex: "name",
      width: 180,
      sorter: (a, b) => a.name.localeCompare(b.name),
      render: (_, r) => (
        <div>
          <div style={{ fontWeight: 500, color: c.text }}>{r.name}</div>
          <div style={{ fontSize: 12, color: c.textTertiary }}>{r.emp_code}</div>
        </div>
      ),
    },
    {
      title: "Roles",
      dataIndex: "designation",
      width: 180,
      sorter: (a, b) =>
        (a.designation ?? "").localeCompare(b.designation ?? ""),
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
    },
    {
      title: "Biometrics Registered",
      key: "biometrics",
      width: 170,
      filters: [
        { text: "Fingerprint", value: "yes" },
        { text: "Not registered", value: "no" },
      ],
      onFilter: (v, r) => (isEnrolled(r.id) ? "yes" : "no") === v,
      render: (_, r) =>
        isEnrolled(r.id) ? (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              color: c.text,
            }}
          >
            <MIcon name="fingerprint" size={16} color={c.textTertiary} />
            Fingerprint
          </span>
        ) : (
          <Tooltip
            title={
              deviceId === "any"
                ? "No finger enrolled on any reader."
                : "Not enrolled on the selected reader."
            }
          >
            <span style={{ color: c.textTertiary }}>—</span>
          </Tooltip>
        ),
    },
    {
      title: "Attendance Method",
      key: "method",
      width: 170,
      render: (_, r) => {
        const ways: string[] = [];
        if (isEnrolled(r.id)) ways.push("Hardware Device");
        if (permsFor(r.id).mobile_punch) ways.push("Mobile");
        if (permsFor(r.id).manual_entry) ways.push("Manual");
        if (!ways.length)
          return (
            <Tooltip title="Nothing is switched on, so this person cannot punch at all.">
              <span style={{ color: c.amber }}>No way to punch</span>
            </Tooltip>
          );
        return (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              color: c.text,
            }}
          >
            <MIcon
              name={isEnrolled(r.id) ? "memory" : "smartphone"}
              size={16}
              color={c.textTertiary}
            />
            {ways.join(" + ")}
          </span>
        );
      },
    },
    {
      title: "Mobile Attendance",
      key: "mobile",
      width: 150,
      align: "center",
      render: (_, r) => (
        <Switch
          size="small"
          checked={permsFor(r.id).mobile_punch}
          onChange={(v) => setOne(r.id, { mobile_punch: v })}
        />
      ),
    },
    {
      title: "Geofencing",
      key: "geo",
      width: 130,
      align: "center",
      render: (_, r) => {
        const fenced = branchHasFence(r.branch_id);
        const sw = (
          <Switch
            size="small"
            disabled={!fenced}
            checked={fenced && permsFor(r.id).geo_punch}
            onChange={(v) => setOne(r.id, { geo_punch: v })}
          />
        );
        if (fenced) return sw;
        return (
          <Tooltip
            title={
              r.branch_id
                ? "This branch has no pin yet. Set one in Manage Branch to fence it."
                : "This person is not assigned to a branch."
            }
          >
            <span>{sw}</span>
          </Tooltip>
        );
      },
    },
    {
      title: (
        <span
          style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
        >
          Auto Punch Out
          <Tooltip
            title={`Closes a day the person forgot to close, ${
              settings?.auto_checkout_hours ?? 14
            } hours after their first punch. The out-punch is marked as written by the system.`}
          >
            <span style={{ display: "inline-flex" }}>
              <MIcon name="info" size={15} color={c.textTertiary} />
            </span>
          </Tooltip>
        </span>
      ),
      key: "auto",
      width: 160,
      align: "center",
      render: (_, r) => (
        <Switch
          size="small"
          checked={permsFor(r.id).auto_punch_out}
          onChange={(v) => setOne(r.id, { auto_punch_out: v })}
        />
      ),
    },
    {
      title: "Action",
      key: "action",
      width: 70,
      fixed: "right",
      render: (_, r) => (
        <Dropdown
          trigger={["click"]}
          menu={{
            items: [
              {
                key: "enroll",
                label: "Edit biometrics",
                onClick: () => onOpenSection("enrollment"),
              },
              {
                key: "manual",
                label: permsFor(r.id).manual_entry
                  ? "Stop allowing manual entry"
                  : "Allow manual entry",
                onClick: () =>
                  setOne(r.id, { manual_entry: !permsFor(r.id).manual_entry }),
              },
              { type: "divider" },
              {
                key: "reset",
                label: "Reset to team default",
                disabled: !permOf.has(r.id),
                onClick: () =>
                  clearPermission
                    .mutateAsync(r.id)
                    .then(() => message.success(`${r.name} reset to default.`))
                    .catch((e: unknown) => message.error(errorText(e))),
              },
            ],
          }}
        >
          <Button type="text" icon={<MIcon name="more_vert" size={18} />} />
        </Dropdown>
      ),
    },
  ];

  const labelStyle: React.CSSProperties = {
    fontSize: 12.5,
    color: c.textSecondary,
    marginBottom: 4,
    display: "block",
  };

  return (
    <ManagementCard
      title="Attendance Permission"
      count={shown.length}
      actions={
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          {BULK.map((b, i) => (
            <div
              key={b.key}
              style={{ display: "flex", alignItems: "center", gap: 6 }}
            >
              {i > 0 ? (
                <span
                  style={{
                    width: 1,
                    height: 20,
                    background: c.hair,
                    marginRight: 4,
                  }}
                />
              ) : null}
              <span style={{ fontSize: 13, color: c.textSecondary }}>
                {b.label}
              </span>
              <Button size="small" onClick={() => setMany(b.key, true)}>
                Enable
              </Button>
              <Button size="small" onClick={() => setMany(b.key, false)}>
                Disable
              </Button>
            </div>
          ))}
        </div>
      }
    >
      {/*
        The three choosers. Branch narrows who is listed, the reader decides
        what "registered" means in the biometrics column, and the attempt
        limit is a team rule rather than a filter, so it saves as it changes.
      */}
      <div
        style={{
          display: "flex",
          gap: 16,
          flexWrap: "wrap",
          padding: "14px 16px",
          borderBottom: `1px solid ${c.hair}`,
        }}
      >
        <div style={{ minWidth: 220 }}>
          <span style={labelStyle}>Choose Branch</span>
          <Select
            style={{ width: "100%" }}
            value={branchId}
            onChange={setBranchId}
            options={[
              { value: "all", label: "All branches" },
              ...(branches ?? []).map((b) => ({ value: b.id, label: b.name })),
            ]}
          />
        </div>
        <div style={{ minWidth: 220 }}>
          <span style={labelStyle}>Choose Device</span>
          <Select
            style={{ width: "100%" }}
            value={deviceId}
            onChange={setDeviceId}
            options={[
              { value: "any", label: "Any reader" },
              ...(devices ?? []).map((d) => ({
                value: d.id,
                label: `${d.name} (${d.serial})`,
              })),
            ]}
          />
        </div>
        <div style={{ minWidth: 200 }}>
          <span style={labelStyle}>Choose No Of Attempt</span>
          <Select
            style={{ width: "100%" }}
            value={settings?.mobile_attempt_limit ?? 7}
            onChange={(v) =>
              saveSettings
                .mutateAsync({ mobile_attempt_limit: v })
                .then(() =>
                  message.success(
                    `Mobile punch locks after ${v} failed ${
                      v === 1 ? "attempt" : "attempts"
                    }.`,
                  ),
                )
                .catch((e: unknown) => message.error(errorText(e)))
            }
            options={Array.from({ length: 10 }, (_, i) => ({
              value: i + 1,
              label: `${i + 1} Attempt${i ? "s" : ""}`,
            }))}
          />
        </div>
      </div>

      <Table<ManagementEmployeeWithRefs>
        rowKey="id"
        size="middle"
        loading={isLoading}
        dataSource={shown}
        columns={columns}
        rowSelection={{
          selectedRowKeys: selected,
          onChange: (keys) => setSelected(keys as string[]),
        }}
        locale={{ emptyText: <NoDataFound label="No employees here" /> }}
        pagination={MANAGEMENT_PAGINATION}
        scroll={{ x: 1300 }}
      />
    </ManagementCard>
  );
}
