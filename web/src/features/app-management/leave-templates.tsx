"use client";

/**
 * Leave Template — the named bundles of leave a person can be put on.
 *
 * Two levels, and keeping them apart is the whole design:
 *
 *   * A *leave type* is a kind of leave — Casual, Sick, Earned. It carries the
 *     rules that do not vary by grade: paid or not, whether it carries forward
 *     at year end, whether it can be encashed. Edited behind the gear.
 *   * A *template* says how many days of each type a grade gets. A trainee and
 *     a head both take Earned Leave; they do not get the same number of days.
 *
 * Carry forward lives on the type and not on the template because it is a
 * property of the leave itself. Earned Leave is money the company owes, so it
 * rolls over; Casual and Sick lapse on 31 December. Moving someone to a richer
 * template must not change which of their leave survives the year.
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
  Tooltip,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs from "dayjs";
import {
  useCreateManagementLeaveType,
  useDeleteManagementLeaveType,
  useManagementLeaveTypes,
  useUpdateManagementLeaveType,
} from "./use-management-leave";
import {
  useDeleteManagementLeaveTemplate,
  useManagementLeaveAssignments,
  useManagementLeaveTemplates,
  useSaveManagementLeaveTemplate,
  type LeaveTemplateLine,
} from "./use-management-leave-templates";
import type {
  ManagementLeaveTemplateWithItems,
  ManagementLeaveType,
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

/** `12`, `12.5` — never `12.00`, which reads as money rather than days. */
export function days(n: number | string): string {
  const v = Number(n);
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

/* ------------------------------------------------------------------ */
/* The list                                                            */
/* ------------------------------------------------------------------ */

export function ManagementLeaveTemplateScreen({
  onOpenSection,
}: {
  onOpenSection: OpenSection;
}) {
  const c = useManagementColors();
  const { modal, message } = App.useApp();
  const { data: templates = [], isLoading } = useManagementLeaveTemplates();
  const { data: types = [] } = useManagementLeaveTypes();
  const { data: assignments = [] } = useManagementLeaveAssignments();
  const save = useSaveManagementLeaveTemplate();
  const remove = useDeleteManagementLeaveTemplate();

  const [editing, setEditing] = useState<
    ManagementLeaveTemplateWithItems | "new" | null
  >(null);
  const [configOpen, setConfigOpen] = useState(false);

  /** How many people each template is on. Drives the delete guard. */
  const followers = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of assignments) {
      m.set(a.template_id, (m.get(a.template_id) ?? 0) + 1);
    }
    return m;
  }, [assignments]);

  const confirmDelete = (t: ManagementLeaveTemplateWithItems) => {
    modal.confirm({
      title: `Delete ${t.name}?`,
      content:
        "The template goes; leave people have already been granted under it stays on their card.",
      okText: "Delete",
      okButtonProps: { danger: true },
      onOk: () =>
        remove
          .mutateAsync(t.id)
          .then(() => message.success(`${t.name} deleted.`))
          .catch((e: unknown) => message.error(errorText(e))),
    });
  };

  const duplicate = (t: ManagementLeaveTemplateWithItems) =>
    save
      .mutateAsync({
        id: null,
        name: `${t.name} (copy)`,
        note: t.note,
        lines: t.items.map((i) => ({
          leave_type_id: i.leave_type_id,
          annual_days: Number(i.annual_days),
        })),
      })
      .then(() => message.success(`${t.name} duplicated.`))
      .catch((e: unknown) => message.error(errorText(e)));

  const columns: ColumnsType<ManagementLeaveTemplateWithItems> = [
    {
      title: "Template Name",
      dataIndex: "name",
      width: 260,
      fixed: "left",
      sorter: (a, b) => a.name.localeCompare(b.name),
      render: (_, r) => (
        <div>
          <div style={{ fontWeight: 500, color: c.text }}>{r.name}</div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              fontSize: 12,
              color: c.textTertiary,
              marginTop: 2,
            }}
          >
            <span>Created: {dayjs(r.created_at).format("DD-MM-YYYY")}</span>
            {r.is_system ? <ManagementChip>By System</ManagementChip> : null}
          </div>
        </div>
      ),
    },
    {
      title: "Total Leaves",
      key: "total",
      width: 240,
      align: "right",
      sorter: (a, b) => a.items.length - b.items.length,
      render: (_, r) => {
        const total = r.items.reduce((s, i) => s + Number(i.annual_days), 0);
        return (
          <div>
            <div style={{ color: c.text, fontWeight: 500 }}>
              {r.items.length} {r.items.length === 1 ? "Leave" : "Leaves"}
            </div>
            <div style={{ fontSize: 12, color: c.textTertiary }}>
              {r.items.length
                ? `${r.items.map((i) => i.leave_type?.name ?? "—").join(", ")} · ${days(total)} days`
                : "Nothing in it yet"}
            </div>
          </div>
        );
      },
    },
    {
      title: "Assigned Employees",
      key: "assigned",
      width: 170,
      align: "right",
      sorter: (a, b) => (followers.get(a.id) ?? 0) - (followers.get(b.id) ?? 0),
      render: (_, r) => {
        const n = followers.get(r.id) ?? 0;
        return n === 0 ? (
          <span style={{ color: c.textTertiary }}>0</span>
        ) : (
          <Button
            type="link"
            style={{ padding: 0 }}
            onClick={() => onOpenSection("assign-leave-template")}
          >
            {n}
          </Button>
        );
      },
    },
    {
      title: "Last Modified",
      dataIndex: "updated_at",
      width: 150,
      align: "right",
      render: (_, r) =>
        r.updated_at ? (
          dayjs(r.updated_at).format("DD-MM-YYYY")
        ) : (
          <span style={{ color: c.textTertiary }}>—</span>
        ),
    },
    {
      title: "Actions",
      key: "action",
      width: 190,
      align: "right",
      fixed: "right",
      render: (_, r) => {
        const used = followers.get(r.id) ?? 0;
        return (
          <div
            style={{
              display: "flex",
              gap: 6,
              justifyContent: "flex-end",
              alignItems: "center",
            }}
          >
            <Button size="small" onClick={() => setEditing(r)}>
              View Template
            </Button>
            <Dropdown
              trigger={["click"]}
              menu={{
                items: [
                  {
                    key: "edit",
                    label: "Edit Details",
                    onClick: () => setEditing(r),
                  },
                  {
                    key: "duplicate",
                    label: "Duplicate",
                    onClick: () => duplicate(r),
                  },
                  { type: "divider" },
                  {
                    key: "delete",
                    label: r.is_system
                      ? "Built in — cannot delete"
                      : used
                        ? `In use by ${used} ${used === 1 ? "person" : "people"}`
                        : "Delete",
                    danger: !r.is_system && !used,
                    disabled: r.is_system || used > 0,
                    onClick: () => confirmDelete(r),
                  },
                ],
              }}
            >
              <Button type="text" icon={<MIcon name="more_vert" size={18} />} />
            </Dropdown>
          </div>
        );
      },
    },
  ];

  return (
    <>
      <ManagementCard
        title="Leave Template"
        subtitle="Group your Leaves into Templates & Assign one Template to each Employee"
        count={templates.length}
        actions={
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Button
              type="link"
              style={{ paddingInline: 0 }}
              onClick={() => onOpenSection("assign-leave-template")}
            >
              Assign Template
              <MIcon name="north_east" size={14} style={{ marginLeft: 2 }} />
            </Button>
            <span style={{ width: 1, height: 20, background: c.hair }} />
            <Tooltip title="Leave Configuration">
              <Button
                icon={<MIcon name="settings" size={16} />}
                aria-label="Leave Configuration"
                onClick={() => setConfigOpen(true)}
              />
            </Tooltip>
            <Button
              type="primary"
              icon={<MIcon name="add" size={16} />}
              onClick={() => setEditing("new")}
              disabled={types.length === 0}
            >
              Create Template
            </Button>
          </div>
        }
      >
        <Table<ManagementLeaveTemplateWithItems>
          rowKey="id"
          size="middle"
          loading={isLoading}
          dataSource={templates}
          columns={columns}
          locale={{
            emptyText: (
              <NoDataFound
                label={
                  types.length
                    ? "No templates yet"
                    : "Add a leave type first — the gear, top right"
                }
              />
            ),
          }}
          pagination={MANAGEMENT_PAGINATION}
          scroll={{ x: 1010 }}
        />
      </ManagementCard>

      {editing !== null && (
        <TemplateModal
          key={editing === "new" ? "new" : editing.id}
          template={editing === "new" ? null : editing}
          types={types}
          busy={save.isPending}
          onSubmit={(v) =>
            save
              .mutateAsync({
                id: editing === "new" ? null : editing.id,
                ...v,
              })
              .then(() => {
                message.success(`${v.name} saved.`);
                setEditing(null);
              })
              .catch((e: unknown) => message.error(errorText(e)))
          }
          onClose={() => setEditing(null)}
        />
      )}

      {configOpen && <LeaveConfigModal onClose={() => setConfigOpen(false)} />}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Create / edit a template                                            */
/* ------------------------------------------------------------------ */

function TemplateModal({
  template,
  types,
  busy,
  onSubmit,
  onClose,
}: {
  template: ManagementLeaveTemplateWithItems | null;
  types: ManagementLeaveType[];
  busy: boolean;
  onSubmit: (v: {
    name: string;
    note: string;
    lines: LeaveTemplateLine[];
  }) => void;
  onClose: () => void;
}) {
  const c = useManagementColors();
  const [form] = Form.useForm<{ name: string; note: string }>();

  /**
   * Days per type, keyed by type id. A type with no entry is not in the
   * template — which is different from being in it with zero days, and the
   * checkbox column is what tells the two apart.
   */
  const [lines, setLines] = useState<Record<string, number | null>>(() => {
    const seed: Record<string, number | null> = {};
    for (const i of template?.items ?? []) {
      seed[i.leave_type_id] = Number(i.annual_days);
    }
    return seed;
  });

  const chosen = Object.entries(lines).filter(([, v]) => v !== null);
  const total = chosen.reduce((s, [, v]) => s + Number(v ?? 0), 0);

  const submit = async () => {
    const v = await form.validateFields();
    onSubmit({
      name: v.name.trim(),
      note: (v.note ?? "").trim(),
      lines: chosen.map(([leave_type_id, annual_days]) => ({
        leave_type_id,
        annual_days: Number(annual_days ?? 0),
      })),
    });
  };

  return (
    <Modal
      open
      title={template ? `Edit ${template.name}` : "Create Template"}
      okText="Save"
      onOk={submit}
      confirmLoading={busy}
      onCancel={onClose}
      width={620}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={{ name: template?.name ?? "", note: template?.note ?? "" }}
      >
        <Form.Item
          name="name"
          label="Template name"
          rules={[{ required: true, message: "Give the template a name" }]}
        >
          <Input placeholder="e.g. Executive, Trainee" autoFocus />
        </Form.Item>
        <Form.Item name="note" label="Note">
          <Input placeholder="Who this is for (optional)" />
        </Form.Item>
      </Form>

      <div style={{ fontWeight: 500, color: c.text, marginBottom: 8 }}>
        Leaves in this template
      </div>
      <div
        style={{
          border: `1px solid ${c.hair}`,
          borderRadius: 8,
          overflow: "hidden",
        }}
      >
        {types.map((t, idx) => {
          const on = lines[t.id] !== undefined && lines[t.id] !== null;
          return (
            <div
              key={t.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "10px 12px",
                borderTop: idx ? `1px solid ${c.hair}` : undefined,
                background: on ? c.blueSoft : undefined,
              }}
            >
              <Switch
                size="small"
                checked={on}
                onChange={(v) =>
                  setLines((prev) => ({
                    ...prev,
                    [t.id]: v ? Number(t.annual_days) : null,
                  }))
                }
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ color: c.text }}>
                  {t.name}{" "}
                  <span style={{ color: c.textTertiary }}>({t.code})</span>
                </div>
                <div
                  style={{ display: "flex", gap: 6, marginTop: 3, flexWrap: "wrap" }}
                >
                  <ManagementChip tone={t.paid ? "green" : "grey"}>
                    {t.paid ? "Paid" : "Unpaid"}
                  </ManagementChip>
                  {t.carry_forward ? (
                    <ManagementChip tone="blue">
                      Carries forward
                      {t.carry_max === null ? "" : ` · max ${days(t.carry_max)}`}
                    </ManagementChip>
                  ) : (
                    <ManagementChip>Lapses at year end</ManagementChip>
                  )}
                </div>
              </div>
              <InputNumber
                min={0}
                max={365}
                step={0.5}
                value={lines[t.id] ?? undefined}
                disabled={!on}
                onChange={(v) =>
                  setLines((prev) => ({ ...prev, [t.id]: v ?? 0 }))
                }
                suffix="days"
                style={{ width: 130 }}
              />
            </div>
          );
        })}
      </div>
      <div
        style={{
          marginTop: 8,
          fontSize: 12.5,
          color: c.textSecondary,
          textAlign: "right",
        }}
      >
        {chosen.length} {chosen.length === 1 ? "leave" : "leaves"} ·{" "}
        {days(total)} days a year
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Leave Configuration — the types, and their carry-forward rules      */
/* ------------------------------------------------------------------ */

type TypeForm = {
  name: string;
  code: string;
  annual_days: number;
  paid: boolean;
  carry_forward: boolean;
  carry_max: number | null;
  carry_expiry_months: number;
  encashable: boolean;
};

export function LeaveConfigModal({ onClose }: { onClose: () => void }) {
  const c = useManagementColors();
  const { modal, message } = App.useApp();
  const { data: types = [], isLoading } = useManagementLeaveTypes();
  const create = useCreateManagementLeaveType();
  const update = useUpdateManagementLeaveType();
  const remove = useDeleteManagementLeaveType();
  const [editing, setEditing] = useState<ManagementLeaveType | "new" | null>(
    null,
  );

  const save = (v: TypeForm) => {
    const patch = {
      ...v,
      code: v.code.trim().toUpperCase(),
      name: v.name.trim(),
      // Null is "all of it", which is what an empty box means here.
      carry_max: v.carry_forward ? (v.carry_max ?? null) : null,
      carry_expiry_months: v.carry_forward ? v.carry_expiry_months : 0,
      updated_at: new Date().toISOString(),
    };
    const done = () => {
      message.success(`${patch.name} saved.`);
      setEditing(null);
    };
    const fail = (e: unknown) => message.error(errorText(e));
    if (editing && editing !== "new") {
      void update.mutateAsync({ id: editing.id, patch }).then(done).catch(fail);
    } else {
      void create.mutateAsync(patch).then(done).catch(fail);
    }
  };

  const confirmDelete = (t: ManagementLeaveType) =>
    modal.confirm({
      title: `Delete ${t.name}?`,
      content:
        "Templates lose this leave, and every balance and history entry for it goes with it.",
      okText: "Delete",
      okButtonProps: { danger: true },
      onOk: () =>
        remove
          .mutateAsync(t.id)
          .then(() => message.success(`${t.name} deleted.`))
          .catch((e: unknown) => message.error(errorText(e))),
    });

  return (
    <>
      <Modal
        open
        title="Leave Configuration"
        onCancel={onClose}
        footer={
          <Button type="primary" onClick={onClose}>
            Done
          </Button>
        }
        width={760}
        destroyOnHidden
      >
        <p style={{ color: c.textSecondary, marginTop: 0 }}>
          The kinds of leave your team has, and what happens to the days nobody
          uses. How <em>many</em> days each person gets is set per template.
        </p>
        <Table<ManagementLeaveType>
          rowKey="id"
          size="small"
          loading={isLoading}
          dataSource={types}
          pagination={false}
          locale={{ emptyText: <NoDataFound label="No leave types yet" /> }}
          columns={[
            {
              title: "Leave",
              dataIndex: "name",
              render: (_, r) => (
                <div>
                  <div style={{ color: c.text }}>{r.name}</div>
                  <div style={{ fontSize: 12, color: c.textTertiary }}>
                    {r.code} · {days(r.annual_days)} days default
                  </div>
                </div>
              ),
            },
            {
              title: "Paid",
              dataIndex: "paid",
              width: 90,
              render: (_, r) => (
                <ManagementChip tone={r.paid ? "green" : "grey"}>
                  {r.paid ? "Paid" : "Unpaid"}
                </ManagementChip>
              ),
            },
            {
              title: "Carry Forward",
              key: "carry",
              width: 280,
              render: (_, r) =>
                r.carry_forward ? (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <ManagementChip tone="blue">
                      {r.carry_max === null
                        ? "All unused days"
                        : `Up to ${days(r.carry_max)} days`}
                    </ManagementChip>
                    {r.carry_expiry_months ? (
                      <ManagementChip tone="amber">
                        Use within {r.carry_expiry_months} months
                      </ManagementChip>
                    ) : null}
                    {r.encashable ? (
                      <ManagementChip tone="green">Encashable</ManagementChip>
                    ) : null}
                  </div>
                ) : (
                  <span style={{ color: c.textTertiary }}>
                    Lapses on 31 December
                  </span>
                ),
            },
            {
              title: "",
              key: "action",
              width: 60,
              align: "right",
              render: (_, r) => (
                <Dropdown
                  trigger={["click"]}
                  menu={{
                    items: [
                      {
                        key: "edit",
                        label: "Edit",
                        onClick: () => setEditing(r),
                      },
                      {
                        key: "delete",
                        label: "Delete",
                        danger: true,
                        onClick: () => confirmDelete(r),
                      },
                    ],
                  }}
                >
                  <Button
                    type="text"
                    size="small"
                    icon={<MIcon name="more_vert" size={16} />}
                  />
                </Dropdown>
              ),
            },
          ]}
        />
        <Button
          icon={<MIcon name="add" size={16} />}
          onClick={() => setEditing("new")}
          style={{ marginTop: 12 }}
        >
          Add Leave Type
        </Button>
      </Modal>

      {editing !== null && (
        <LeaveTypeModal
          key={editing === "new" ? "new" : editing.id}
          type={editing === "new" ? null : editing}
          busy={create.isPending || update.isPending}
          onSubmit={save}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

function LeaveTypeModal({
  type,
  busy,
  onSubmit,
  onClose,
}: {
  type: ManagementLeaveType | null;
  busy: boolean;
  onSubmit: (v: TypeForm) => void;
  onClose: () => void;
}) {
  const c = useManagementColors();
  const [form] = Form.useForm<TypeForm>();
  const carry = Form.useWatch("carry_forward", form);

  return (
    <Modal
      open
      title={type ? `Edit ${type.name}` : "Add Leave Type"}
      okText="Save"
      confirmLoading={busy}
      onOk={() => form.validateFields().then(onSubmit)}
      onCancel={onClose}
      width={520}
      destroyOnHidden
    >
      <Form<TypeForm>
        form={form}
        layout="vertical"
        initialValues={{
          name: type?.name ?? "",
          code: type?.code ?? "",
          annual_days: Number(type?.annual_days ?? 12),
          paid: type?.paid ?? true,
          carry_forward: type?.carry_forward ?? false,
          carry_max: type?.carry_max === null ? null : Number(type?.carry_max),
          carry_expiry_months: type?.carry_expiry_months ?? 0,
          encashable: type?.encashable ?? false,
        }}
      >
        <div style={{ display: "flex", gap: 12 }}>
          <Form.Item
            name="name"
            label="Name"
            style={{ flex: 1 }}
            rules={[{ required: true, message: "Name the leave" }]}
          >
            <Input placeholder="e.g. Earned Leave" autoFocus />
          </Form.Item>
          <Form.Item
            name="code"
            label="Short code"
            style={{ width: 130 }}
            rules={[{ required: true, message: "e.g. EL" }]}
          >
            <Input placeholder="EL" maxLength={6} />
          </Form.Item>
        </div>

        <div style={{ display: "flex", gap: 12, alignItems: "flex-end" }}>
          <Form.Item
            name="annual_days"
            label="Default days a year"
            style={{ flex: 1 }}
            tooltip="What a new template starts this leave at. Each template can change it."
          >
            <InputNumber min={0} max={365} step={0.5} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="paid" label="Paid" valuePropName="checked">
            <Switch />
          </Form.Item>
        </div>

        <div
          style={{
            border: `1px solid ${c.hair}`,
            borderRadius: 8,
            padding: "12px 14px",
            background: carry ? c.blueSoft : c.bg,
          }}
        >
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              cursor: "pointer",
            }}
          >
            <Form.Item name="carry_forward" valuePropName="checked" noStyle>
              <Switch checkedChildren="On" unCheckedChildren="Off" />
            </Form.Item>
            <span style={{ fontWeight: 500, color: c.text }}>
              Carry forward to next year
            </span>
          </label>
          <div
            style={{ fontSize: 12.5, color: c.textTertiary, marginTop: 6 }}
          >
            {carry
              ? "Unused days move to next year's card when the year is rolled over."
              : "Unused days lapse on 31 December."}
          </div>

          {carry ? (
            <>
              <div style={{ display: "flex", gap: 12, marginTop: 12 }}>
                <Form.Item
                  name="carry_max"
                  label="Most days that may carry"
                  style={{ flex: 1, marginBottom: 8 }}
                  tooltip="Leave it empty to carry everything that is left."
                >
                  <InputNumber
                    min={0}
                    max={365}
                    step={0.5}
                    placeholder="All of it"
                    style={{ width: "100%" }}
                  />
                </Form.Item>
                <Form.Item
                  name="carry_expiry_months"
                  label="Carried days expire after"
                  style={{ flex: 1, marginBottom: 8 }}
                  tooltip="0 keeps them until the end of the year they land in."
                >
                  <InputNumber
                    min={0}
                    max={24}
                    suffix="months"
                    style={{ width: "100%" }}
                  />
                </Form.Item>
              </div>
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  cursor: "pointer",
                }}
              >
                <Form.Item name="encashable" valuePropName="checked" noStyle>
                  <Switch size="small" />
                </Form.Item>
                <span style={{ color: c.text }}>Can be encashed</span>
              </label>
              <div
                style={{ fontSize: 12.5, color: c.textTertiary, marginTop: 6 }}
              >
                Leftover days can be paid out instead of taken.
              </div>
            </>
          ) : null}
        </div>
      </Form>
    </Modal>
  );
}
