"use client";

/**
 * Payroll Group and Assign Payroll Group.
 *
 * A group is a *kind* of payroll — monthly, monthly with compliance, hourly —
 * carrying the rates everyone inside it is paid on. The two screens are the
 * two halves of one question: what structures exist, and who sits in each.
 * They share a file because the second is useless without the first and
 * neither makes sense read alone.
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
  Select,
  Switch,
  Table,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs from "dayjs";
import {
  useAssignManagementPayrollGroupBulk,
  useCreateManagementPayrollGroup,
  useDeleteManagementPayrollGroup,
  useManagementPayrollAssignments,
  useManagementPayrollGroups,
  useUpdateManagementPayrollGroup,
} from "./use-management-payroll";
import { useManagementEmployees } from "./use-management-employees";
import {
  PAYROLL_TYPES,
  payrollTypeLabel,
  type ManagementEmployeeWithRefs,
  type ManagementPayrollGroup,
} from "./types";
import type { OpenSection } from "./org-lists";
import {
  MANAGEMENT_PAGINATION,
  MIcon,
  ManagementCard,
  ManagementChip,
  NoDataFound,
  errorText,
  useManagementColors,
} from "./ui";

/** `13 Feb 2026`, the way every date in this module reads. */
function onDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = dayjs(iso);
  return d.isValid() ? d.format("DD MMM YYYY") : "-";
}

/* ------------------------------------------------------------------ */
/* Payroll Group                                                       */
/* ------------------------------------------------------------------ */

type GroupForm = {
  name: string;
  payroll_type: string;
  cycle: string;
  pay_day: number;
  basic_pct: number;
  hourly_rate: number | null;
  pf_applicable: boolean;
  pt_applicable: boolean;
};

export function ManagementPayrollGroupScreen({
  onOpenSection,
}: {
  onOpenSection: OpenSection;
}) {
  const c = useManagementColors();
  const { message, modal } = App.useApp();

  const { data: groups, isLoading } = useManagementPayrollGroups();
  const { data: assignments } = useManagementPayrollAssignments();
  const { data: employees } = useManagementEmployees();

  const createGroup = useCreateManagementPayrollGroup();
  const updateGroup = useUpdateManagementPayrollGroup();
  const deleteGroup = useDeleteManagementPayrollGroup();

  const [editing, setEditing] = useState<ManagementPayrollGroup | "new" | null>(
    null,
  );
  /** Whose people are being listed, after clicking a count. */
  const [peopleOf, setPeopleOf] = useState<ManagementPayrollGroup | null>(null);

  /** How many people each group pays. */
  const countOf = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of assignments ?? []) {
      map.set(a.group_id, (map.get(a.group_id) ?? 0) + 1);
    }
    return map;
  }, [assignments]);

  const onSave = async (values: GroupForm) => {
    const payload = {
      ...values,
      // An hourly rate on a monthly group would read as "this job is worth
      // ₹0 an hour" rather than "hours are not how this group is paid".
      hourly_rate:
        values.payroll_type === "hourly" ? (values.hourly_rate ?? 0) : null,
      updated_at: new Date().toISOString(),
    };
    try {
      if (editing && editing !== "new") {
        await updateGroup.mutateAsync({ id: editing.id, patch: payload });
        message.success("Payroll group updated.");
      } else {
        await createGroup.mutateAsync(payload);
        message.success("Payroll group created.");
      }
      setEditing(null);
    } catch (err) {
      message.error(errorText(err));
    }
  };

  const onDelete = (row: ManagementPayrollGroup) => {
    const used = countOf.get(row.id) ?? 0;
    modal.confirm({
      title: `Delete "${row.name}"?`,
      content:
        used > 0
          ? `${used} ${used === 1 ? "person is" : "people are"} paid under this group. They will be left without one until you assign them again.`
          : "Nobody is paid under this group.",
      okText: "Delete",
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteGroup.mutateAsync(row.id);
          message.success("Payroll group deleted.");
        } catch (err) {
          message.error(errorText(err));
        }
      },
    });
  };

  const columns: ColumnsType<ManagementPayrollGroup> = [
    {
      title: "Group Name",
      dataIndex: "name",
      sorter: (a, b) => a.name.localeCompare(b.name),
      render: (_v, row) => (
        <span
          style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
        >
          <span style={{ color: c.text }}>{row.name}</span>
          {row.is_default ? <ManagementChip>Default</ManagementChip> : null}
        </span>
      ),
    },
    {
      title: "Employee Count",
      key: "count",
      width: 150,
      render: (_v, row) => {
        const n = countOf.get(row.id) ?? 0;
        if (n === 0) {
          return <span style={{ color: c.textTertiary }}>0</span>;
        }
        return (
          <button
            type="button"
            onClick={() => setPeopleOf(row)}
            style={{
              all: "unset",
              cursor: "pointer",
              color: c.blue,
              textDecoration: "underline",
            }}
          >
            {n}
          </button>
        );
      },
    },
    {
      title: "Created On",
      dataIndex: "created_at",
      width: 150,
      sorter: (a, b) => a.created_at.localeCompare(b.created_at),
      render: (v: string) => onDate(v),
    },
    {
      title: "Last Edited On",
      dataIndex: "updated_at",
      width: 150,
      sorter: (a, b) =>
        (a.updated_at ?? "").localeCompare(b.updated_at ?? ""),
      render: (v: string | null) => onDate(v),
    },
    {
      title: "Action",
      key: "action",
      width: 90,
      render: (_v, row) => (
        <Dropdown
          trigger={["click"]}
          menu={{
            items: [
              { key: "edit", label: "Edit Group" },
              {
                key: "delete",
                label: "Delete",
                danger: true,
                // A default group may be edited but never removed: payslips
                // already point at it, and a payslip that points at nothing
                // cannot be explained a year later.
                disabled: row.is_default,
              },
            ],
            onClick: ({ key }) =>
              key === "edit" ? setEditing(row) : onDelete(row),
          }}
        >
          <Button type="text" icon={<MIcon name="more_vert" size={18} />} />
        </Dropdown>
      ),
    },
  ];

  const peopleIn = useMemo(() => {
    if (!peopleOf) return [];
    const ids = new Set(
      (assignments ?? [])
        .filter((a) => a.group_id === peopleOf.id)
        .map((a) => a.employee_id),
    );
    return (employees ?? []).filter((e) => ids.has(e.id));
  }, [peopleOf, assignments, employees]);

  return (
    <>
      <ManagementCard
        title="Payroll Group"
        count={groups?.length ?? 0}
        subtitle="The salary structures people are paid under"
        actions={
          <>
            <Button onClick={() => onOpenSection("assign-payroll-group")}>
              Assign Group
            </Button>
            <Button type="primary" onClick={() => setEditing("new")}>
              Create New
            </Button>
          </>
        }
      >
        <Table
          rowKey="id"
          size="middle"
          loading={isLoading}
          columns={columns}
          dataSource={groups ?? []}
          pagination={MANAGEMENT_PAGINATION}
          locale={{ emptyText: <NoDataFound label="No payroll groups yet" /> }}
        />
      </ManagementCard>

      {editing ? (
        <GroupModal
          key={editing === "new" ? "new" : editing.id}
          group={editing === "new" ? null : editing}
          busy={createGroup.isPending || updateGroup.isPending}
          onSubmit={onSave}
          onClose={() => setEditing(null)}
        />
      ) : null}

      <Modal
        open={Boolean(peopleOf)}
        title={peopleOf ? `${peopleOf.name} — ${peopleIn.length} people` : ""}
        onCancel={() => setPeopleOf(null)}
        footer={<Button onClick={() => setPeopleOf(null)}>Close</Button>}
        destroyOnHidden
      >
        {peopleIn.length === 0 ? (
          <NoDataFound label="Nobody is paid under this group" />
        ) : (
          <div style={{ maxHeight: 360, overflow: "auto" }}>
            {peopleIn.map((e) => (
              <div
                key={e.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  padding: "8px 2px",
                  borderBottom: `1px solid ${c.hair}`,
                }}
              >
                <span style={{ color: c.text }}>{e.name}</span>
                <span style={{ color: c.textTertiary, fontSize: 12.5 }}>
                  {e.emp_code}
                </span>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </>
  );
}

/**
 * Create / edit a group.
 *
 * Mounted only while open and keyed per row, because antd keeps a form store
 * alive for the life of its `useForm` instance: a dialog reused across rows
 * shows the previous row's numbers under the new title.
 */
function GroupModal({
  group,
  busy,
  onSubmit,
  onClose,
}: {
  group: ManagementPayrollGroup | null;
  busy: boolean;
  onSubmit: (values: GroupForm) => void;
  onClose: () => void;
}) {
  const c = useManagementColors();
  const [form] = Form.useForm<GroupForm>();
  const payrollType = Form.useWatch("payroll_type", form);

  return (
    <Modal
      open
      title={group ? `Edit ${group.name}` : "Create Payroll Group"}
      onCancel={onClose}
      okText="Save"
      confirmLoading={busy}
      onOk={() => form.submit()}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        requiredMark={false}
        initialValues={{
          name: group?.name ?? "",
          payroll_type: group?.payroll_type ?? "monthly",
          cycle: group?.cycle ?? "Monthly",
          pay_day: group?.pay_day ?? 7,
          basic_pct: Number(group?.basic_pct ?? 50),
          hourly_rate:
            group?.hourly_rate === null || group?.hourly_rate === undefined
              ? null
              : Number(group.hourly_rate),
          pf_applicable: group?.pf_applicable ?? false,
          pt_applicable: group?.pt_applicable ?? false,
        }}
        onFinish={onSubmit}
      >
        <Form.Item
          name="name"
          label="Group name"
          rules={[{ required: true, message: "Give the group a name" }]}
        >
          <Input placeholder="Monthly Payroll (No Compliance)" />
        </Form.Item>

        <Form.Item name="payroll_type" label="Payroll type">
          <Select
            options={PAYROLL_TYPES.map((t) => ({
              value: t.value,
              label: t.label,
            }))}
          />
        </Form.Item>

        <div style={{ display: "flex", gap: 12 }}>
          <Form.Item name="cycle" label="Cycle" style={{ flex: 1 }}>
            <Select
              options={[
                { value: "Monthly", label: "Monthly" },
                { value: "Fortnightly", label: "Fortnightly" },
                { value: "Weekly", label: "Weekly" },
              ]}
            />
          </Form.Item>
          <Form.Item name="pay_day" label="Pay day" style={{ flex: 1 }}>
            <InputNumber min={1} max={28} style={{ width: "100%" }} />
          </Form.Item>
        </div>

        {payrollType === "hourly" ? (
          <Form.Item
            name="hourly_rate"
            label="Rate per hour"
            extra="What one worked hour pays, before deductions."
          >
            <InputNumber min={0} prefix="₹" style={{ width: "100%" }} />
          </Form.Item>
        ) : (
          <Form.Item
            name="basic_pct"
            label="Basic, as a share of gross"
            extra="HRA is worked out from basic, so this moves both."
          >
            <InputNumber min={0} max={100} suffix="%" style={{ width: "100%" }} />
          </Form.Item>
        )}

        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            marginBottom: 10,
          }}
        >
          <Form.Item name="pf_applicable" valuePropName="checked" noStyle>
            <Switch size="small" />
          </Form.Item>
          <span style={{ color: c.text }}>Withhold provident fund</span>
        </label>

        <label style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Form.Item name="pt_applicable" valuePropName="checked" noStyle>
            <Switch size="small" />
          </Form.Item>
          <span style={{ color: c.text }}>Withhold professional tax</span>
        </label>
      </Form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Assign Payroll Group                                                */
/* ------------------------------------------------------------------ */

export function ManagementAssignPayrollGroupScreen({
  onOpenSection,
}: {
  onOpenSection: OpenSection;
}) {
  const c = useManagementColors();
  const { message } = App.useApp();

  const { data: employees, isLoading } = useManagementEmployees();
  const { data: groups } = useManagementPayrollGroups();
  const { data: assignments } = useManagementPayrollAssignments();
  const assign = useAssignManagementPayrollGroupBulk();

  /**
   * The payroll type decides which groups are even offered, which is why the
   * screen asks for it before it shows anybody. Nothing is listed until it is
   * answered — a list of every employee with no structure chosen is a list
   * you cannot do anything with.
   */
  const [payrollType, setPayrollType] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [choosing, setChoosing] = useState(false);
  const [groupId, setGroupId] = useState<string | null>(null);

  const groupById = useMemo(() => {
    const map = new Map<string, ManagementPayrollGroup>();
    for (const g of groups ?? []) map.set(g.id, g);
    return map;
  }, [groups]);

  const groupOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of assignments ?? []) map.set(a.employee_id, a.group_id);
    return map;
  }, [assignments]);

  const typeGroups = useMemo(
    () => (groups ?? []).filter((g) => g.payroll_type === payrollType),
    [groups, payrollType],
  );

  const rows = useMemo(
    () => (employees ?? []).filter((e) => e.active),
    [employees],
  );

  const onAssign = async () => {
    if (!groupId) return;
    try {
      const n = await assign.mutateAsync({ employeeIds: picked, groupId });
      message.success(
        `${n} ${n === 1 ? "person" : "people"} moved to ${groupById.get(groupId)?.name ?? "the group"}.`,
      );
      setPicked([]);
      setChoosing(false);
      setGroupId(null);
    } catch (err) {
      message.error(errorText(err));
    }
  };

  const columns: ColumnsType<ManagementEmployeeWithRefs> = [
    {
      title: "Employee",
      dataIndex: "name",
      sorter: (a, b) => a.name.localeCompare(b.name),
      render: (_v, row) => (
        <span>
          <span style={{ display: "block", color: c.text }}>{row.name}</span>
          <span style={{ fontSize: 12, color: c.textTertiary }}>
            {row.emp_code}
          </span>
        </span>
      ),
    },
    {
      title: "Roles",
      key: "roles",
      render: (_v, row) => (
        <span>
          <span style={{ display: "block", color: c.text }}>
            {row.designation || "—"}
          </span>
          <span style={{ fontSize: 12, color: c.textTertiary }}>
            {row.department?.name ?? ""}
          </span>
        </span>
      ),
    },
    {
      title: "Assigned Payroll Group",
      key: "group",
      render: (_v, row) => {
        const g = groupOf.get(row.id);
        const group = g ? groupById.get(g) : undefined;
        if (!group) {
          return (
            <span
              style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
            >
              <ManagementChip tone="amber">Not Assigned</ManagementChip>
            </span>
          );
        }
        return (
          <span>
            <span style={{ display: "block", color: c.text }}>{group.name}</span>
            <span style={{ fontSize: 12, color: c.textTertiary }}>
              {payrollTypeLabel(group.payroll_type)}
            </span>
          </span>
        );
      },
    },
  ];

  return (
    <>
      <ManagementCard
        title="Assign Payroll Group"
        count={payrollType ? rows.length : 0}
        subtitle="Who is paid under which structure"
        onBack={() => onOpenSection("payroll-group")}
        actions={
          <>
            <Button onClick={() => onOpenSection("payroll-group")}>
              Payroll Group
            </Button>
            <Button
              type="primary"
              disabled={picked.length === 0}
              onClick={() => setChoosing(true)}
            >
              Select Group
              {picked.length > 0 ? ` (${picked.length})` : ""}
            </Button>
          </>
        }
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-end",
            gap: 10,
            padding: "12px 16px",
            borderBottom: `1px solid ${c.hair}`,
          }}
        >
          <label style={{ display: "block" }}>
            <span
              style={{
                display: "block",
                fontSize: 12.5,
                color: c.textSecondary,
                marginBottom: 4,
              }}
            >
              Payroll Type
            </span>
            <Select
              style={{ width: 300 }}
              placeholder="Select Payroll Type"
              allowClear
              value={payrollType}
              onChange={(v) => {
                setPayrollType(v ?? null);
                setPicked([]);
              }}
              options={PAYROLL_TYPES.map((t) => ({
                value: t.value,
                label: t.label,
              }))}
            />
          </label>
        </div>

        {!payrollType ? (
          <EmptyPrompt
            title="Please Select a Payroll Type"
            note="Choose a payroll type from the dropdown above to view and assign Employees to payroll groups"
          />
        ) : (
          <Table
            rowKey="id"
            size="middle"
            loading={isLoading}
            columns={columns}
            dataSource={rows}
            rowSelection={{
              selectedRowKeys: picked,
              onChange: (keys) => setPicked(keys as string[]),
            }}
            pagination={MANAGEMENT_PAGINATION}
            locale={{ emptyText: <NoDataFound label="No employees yet" /> }}
          />
        )}
      </ManagementCard>

      <Modal
        open={choosing}
        title={`Assign ${picked.length} ${picked.length === 1 ? "person" : "people"}`}
        onCancel={() => setChoosing(false)}
        okText="Assign"
        okButtonProps={{ disabled: !groupId }}
        confirmLoading={assign.isPending}
        onOk={onAssign}
        destroyOnHidden
      >
        {typeGroups.length === 0 ? (
          <NoDataFound
            label={`No ${payrollType ? payrollTypeLabel(payrollType) : ""} group exists yet`}
          />
        ) : (
          <>
            <span
              style={{
                display: "block",
                fontSize: 12.5,
                color: c.textSecondary,
                marginBottom: 6,
              }}
            >
              Payroll group
            </span>
            <Select
              style={{ width: "100%" }}
              placeholder="Choose a group"
              value={groupId}
              onChange={setGroupId}
              options={typeGroups.map((g) => ({ value: g.id, label: g.name }))}
            />
            <p style={{ marginTop: 12, color: c.textTertiary, fontSize: 12.5 }}>
              Anyone already in another group moves out of it. One person is
              paid under one structure.
            </p>
          </>
        )}
      </Modal>
    </>
  );
}

/**
 * The "pick something first" panel.
 *
 * Two of these five screens open with nothing chosen and therefore nothing to
 * show. An empty table with only a header reads as broken; a sentence saying
 * which control to reach for reads as waiting.
 */
export function EmptyPrompt({
  title,
  note,
}: {
  title: string;
  note: string;
}) {
  const c = useManagementColors();
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 10,
        padding: "64px 24px 72px",
        textAlign: "center",
      }}
    >
      <span
        style={{
          width: 56,
          height: 56,
          borderRadius: "50%",
          background: c.blueSoft,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <MIcon name="search" size={26} color={c.blue} />
      </span>
      <span style={{ color: c.textSecondary, fontSize: 15, fontWeight: 500 }}>
        {title}
      </span>
      <span style={{ color: c.textTertiary, fontSize: 13, maxWidth: 420 }}>
        {note}
      </span>
    </div>
  );
}
