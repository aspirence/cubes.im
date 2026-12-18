"use client";

/**
 * Holiday Templates, and who follows which one.
 *
 * A template is a year's list of days the office is shut. Separate templates
 * rather than one list per team because a plant in Coimbatore and a head
 * office in Lucknow genuinely close on different days, and merging them pays
 * one site for the other's festivals.
 *
 * Dates are stored as `MM-DD` and the template carries the year, so a calendar
 * is copied forward by duplicating it rather than retyping twelve rows.
 */

import { useMemo, useState } from "react";
import {
  App,
  Button,
  DatePicker,
  Dropdown,
  Form,
  Input,
  InputNumber,
  Modal,
  Table,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs from "dayjs";
import { useManagementEmployees } from "./use-management-employees";
import {
  useAssignManagementHolidayTemplate,
  useCreateManagementHoliday,
  useCreateManagementHolidayTemplate,
  useDeleteManagementHoliday,
  useDeleteManagementHolidayTemplate,
  useManagementHolidayAssignments,
  useManagementHolidays,
  useManagementHolidayTemplates,
  useUpdateManagementHolidayTemplate,
} from "./use-management-leave";
import type {
  ManagementEmployeeWithRefs,
  ManagementHoliday,
  ManagementHolidayTemplate,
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

/** `25-12` → `25 Dec`. The year lives on the template, not on the day. */
function holidayLabel(monthDay: string): string {
  const d = dayjs(`2000-${monthDay}`, "YYYY-MM-DD");
  return d.isValid() ? d.format("DD MMM") : monthDay;
}

/* ------------------------------------------------------------------ */
/* The template list                                                   */
/* ------------------------------------------------------------------ */

export function ManagementHolidayTemplateScreen({
  onOpenSection,
}: {
  onOpenSection: OpenSection;
}) {
  const c = useManagementColors();
  const { modal, message } = App.useApp();
  const { data: templates = [], isLoading } = useManagementHolidayTemplates();
  const { data: holidays = [] } = useManagementHolidays();
  const { data: assignments = [] } = useManagementHolidayAssignments();
  const createTemplate = useCreateManagementHolidayTemplate();
  const updateTemplate = useUpdateManagementHolidayTemplate();
  const removeTemplate = useDeleteManagementHolidayTemplate();

  const [editing, setEditing] = useState<
    ManagementHolidayTemplate | "new" | null
  >(null);

  const countOf = useMemo(() => {
    const m = new Map<string, number>();
    for (const h of holidays) {
      if (!h.template_id) continue;
      m.set(h.template_id, (m.get(h.template_id) ?? 0) + 1);
    }
    return m;
  }, [holidays]);

  const followers = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of assignments) {
      m.set(a.template_id, (m.get(a.template_id) ?? 0) + 1);
    }
    return m;
  }, [assignments]);

  const confirmDelete = (t: ManagementHolidayTemplate) =>
    modal.confirm({
      title: `Delete ${t.name}?`,
      content: "The calendar and every day in it go.",
      okText: "Delete",
      okButtonProps: { danger: true },
      onOk: () =>
        removeTemplate
          .mutateAsync(t.id)
          .then(() => message.success(`${t.name} deleted.`))
          .catch((e: unknown) => message.error(errorText(e))),
    });

  const columns: ColumnsType<ManagementHolidayTemplate> = [
    {
      title: "Template Name",
      dataIndex: "name",
      width: 240,
      fixed: "left",
      sorter: (a, b) => a.name.localeCompare(b.name),
      render: (_, r) => (
        <div>
          <div style={{ fontWeight: 500, color: c.text }}>{r.name}</div>
          <div style={{ fontSize: 12, color: c.textTertiary }}>
            {r.year}
            {r.note ? ` · ${r.note}` : ""}
          </div>
        </div>
      ),
    },
    {
      title: "Total Holidays",
      key: "total",
      width: 150,
      align: "right",
      sorter: (a, b) => (countOf.get(a.id) ?? 0) - (countOf.get(b.id) ?? 0),
      render: (_, r) => {
        const n = countOf.get(r.id) ?? 0;
        return n ? (
          <span style={{ color: c.text }}>{n}</span>
        ) : (
          <span style={{ color: c.textTertiary }}>No days yet</span>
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
            onClick={() => onOpenSection("assign-holiday")}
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
      title: "Action",
      key: "action",
      width: 170,
      align: "right",
      fixed: "right",
      render: (_, r) => {
        const used = followers.get(r.id) ?? 0;
        return (
          <div
            style={{
              display: "flex",
              gap: 6,
              alignItems: "center",
              justifyContent: "flex-end",
            }}
          >
            <Button size="small" onClick={() => setEditing(r)}>
              View Holidays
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
                    key: "assign",
                    label: "Assign to Employees",
                    onClick: () => onOpenSection("assign-holiday"),
                  },
                  { type: "divider" },
                  {
                    key: "delete",
                    label: used
                      ? `In use by ${used} ${used === 1 ? "person" : "people"}`
                      : "Delete",
                    danger: !used,
                    disabled: used > 0,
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

  const save = (v: { name: string; year: number; note: string }) => {
    const done = () => {
      message.success(`${v.name} saved.`);
      setEditing(null);
    };
    const fail = (e: unknown) => message.error(errorText(e));
    if (editing && editing !== "new") {
      void updateTemplate
        .mutateAsync({
          id: editing.id,
          patch: { ...v, updated_at: new Date().toISOString() },
        })
        .then(done)
        .catch(fail);
    } else {
      void createTemplate.mutateAsync(v).then(done).catch(fail);
    }
  };

  return (
    <>
      <ManagementCard
        title="Holiday Templates"
        subtitle="The days the office is shut, as a calendar you can assign"
        count={templates.length}
        actions={
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Button
              type="link"
              style={{ paddingInline: 0 }}
              onClick={() => onOpenSection("assign-holiday")}
            >
              Assign Template
              <MIcon name="north_east" size={14} style={{ marginLeft: 2 }} />
            </Button>
            <span style={{ width: 1, height: 20, background: c.hair }} />
            <Button
              type="primary"
              icon={<MIcon name="add" size={16} />}
              onClick={() => setEditing("new")}
            >
              Create Template
            </Button>
          </div>
        }
      >
        <Table<ManagementHolidayTemplate>
          rowKey="id"
          size="middle"
          loading={isLoading}
          dataSource={templates}
          columns={columns}
          locale={{
            emptyText: (
              <NoDataFound label="No Holiday Templates Yet — create your first to manage holidays across your organisation" />
            ),
          }}
          pagination={MANAGEMENT_PAGINATION}
          scroll={{ x: 880 }}
        />
      </ManagementCard>

      {editing !== null && (
        <HolidayTemplateModal
          key={editing === "new" ? "new" : editing.id}
          template={editing === "new" ? null : editing}
          busy={createTemplate.isPending || updateTemplate.isPending}
          onSubmit={save}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */

function HolidayTemplateModal({
  template,
  busy,
  onSubmit,
  onClose,
}: {
  template: ManagementHolidayTemplate | null;
  busy: boolean;
  onSubmit: (v: { name: string; year: number; note: string }) => void;
  onClose: () => void;
}) {
  const c = useManagementColors();
  const { message } = App.useApp();
  const [form] = Form.useForm<{ name: string; year: number; note: string }>();
  const { data: holidays = [] } = useManagementHolidays();
  const addDay = useCreateManagementHoliday();
  const removeDay = useDeleteManagementHoliday();

  const [dayForm] = Form.useForm<{ on: dayjs.Dayjs; name: string }>();

  const mine = useMemo(
    () =>
      holidays
        .filter((h) => h.template_id === template?.id)
        .sort((a, b) => a.month_day.localeCompare(b.month_day)),
    [holidays, template?.id],
  );

  const add = async () => {
    const v = await dayForm.validateFields();
    const monthDay = v.on.format("MM-DD");
    if (mine.some((h) => h.month_day === monthDay)) {
      message.error(`${holidayLabel(monthDay)} is already in this calendar.`);
      return;
    }
    await addDay
      .mutateAsync({
        template_id: template!.id,
        month_day: monthDay,
        name: v.name.trim(),
      })
      .then(() => dayForm.resetFields())
      .catch((e: unknown) => message.error(errorText(e)));
  };

  return (
    <Modal
      open
      title={template ? `Edit ${template.name}` : "Create Holiday Template"}
      okText="Save"
      confirmLoading={busy}
      onOk={() => form.validateFields().then(onSubmit)}
      onCancel={onClose}
      width={620}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={{
          name: template?.name ?? "",
          year: template?.year ?? new Date().getFullYear(),
          note: template?.note ?? "",
        }}
      >
        <div style={{ display: "flex", gap: 12 }}>
          <Form.Item
            name="name"
            label="Template name"
            style={{ flex: 1 }}
            rules={[{ required: true, message: "Name the calendar" }]}
          >
            <Input placeholder="e.g. Head Office 2027" autoFocus />
          </Form.Item>
          <Form.Item name="year" label="Year" style={{ width: 120 }}>
            <InputNumber min={2000} max={2100} style={{ width: "100%" }} />
          </Form.Item>
        </div>
        <Form.Item name="note" label="Note">
          <Input placeholder="Which sites follow it (optional)" />
        </Form.Item>
      </Form>

      {template ? (
        <>
          <div style={{ fontWeight: 500, color: c.text, marginBottom: 8 }}>
            Holidays ({mine.length})
          </div>
          <div
            style={{
              border: `1px solid ${c.hair}`,
              borderRadius: 8,
              maxHeight: 220,
              overflowY: "auto",
            }}
          >
            {mine.length === 0 ? (
              <div
                style={{
                  padding: "18px 12px",
                  color: c.textTertiary,
                  textAlign: "center",
                }}
              >
                No days yet
              </div>
            ) : (
              mine.map((h: ManagementHoliday, idx) => (
                <div
                  key={h.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    padding: "8px 12px",
                    borderTop: idx ? `1px solid ${c.hair}` : undefined,
                  }}
                >
                  <ManagementChip tone="blue">
                    {holidayLabel(h.month_day)}
                  </ManagementChip>
                  <span style={{ flex: 1, color: c.text }}>{h.name}</span>
                  <Button
                    type="text"
                    size="small"
                    danger
                    icon={<MIcon name="delete" size={16} />}
                    aria-label={`Remove ${h.name}`}
                    onClick={() =>
                      removeDay
                        .mutateAsync(h.id)
                        .catch((e: unknown) => message.error(errorText(e)))
                    }
                  />
                </div>
              ))
            )}
          </div>

          <Form
            form={dayForm}
            layout="inline"
            style={{ marginTop: 10, gap: 8 }}
            onFinish={add}
          >
            <Form.Item
              name="on"
              rules={[{ required: true, message: "Pick a date" }]}
            >
              <DatePicker format="DD MMM" placeholder="Date" />
            </Form.Item>
            <Form.Item
              name="name"
              style={{ flex: 1 }}
              rules={[{ required: true, message: "Name the holiday" }]}
            >
              <Input placeholder="e.g. Diwali" style={{ minWidth: 220 }} />
            </Form.Item>
            <Button
              htmlType="submit"
              icon={<MIcon name="add" size={16} />}
              loading={addDay.isPending}
            >
              Add
            </Button>
          </Form>
        </>
      ) : (
        <p style={{ color: c.textSecondary, marginBottom: 0 }}>
          Save the calendar first, then add the days to it.
        </p>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Assign a calendar to people                                         */
/* ------------------------------------------------------------------ */

export function ManagementAssignHolidayScreen({
  onOpenSection,
}: {
  onOpenSection: OpenSection;
}) {
  const c = useManagementColors();
  const { message } = App.useApp();
  const { data: employees = [], isLoading } = useManagementEmployees();
  const { data: templates = [] } = useManagementHolidayTemplates();
  const { data: assignments = [] } = useManagementHolidayAssignments();
  const { data: holidays = [] } = useManagementHolidays();
  const assign = useAssignManagementHolidayTemplate();

  const [selected, setSelected] = useState<string[]>([]);
  const [picking, setPicking] = useState<string[] | null>(null);

  const rows = useMemo(() => employees.filter((e) => e.active), [employees]);
  const templateOf = useMemo(
    () => new Map(assignments.map((a) => [a.employee_id, a.template_id])),
    [assignments],
  );
  const templateById = useMemo(
    () => new Map(templates.map((t) => [t.id, t])),
    [templates],
  );
  const countOf = useMemo(() => {
    const m = new Map<string, number>();
    for (const h of holidays) {
      if (!h.template_id) continue;
      m.set(h.template_id, (m.get(h.template_id) ?? 0) + 1);
    }
    return m;
  }, [holidays]);

  /**
   * One upsert per person.
   *
   * The assignment table is keyed by employee, so there is nothing to batch —
   * and doing them one at a time means a row that RLS refuses fails on its
   * own, instead of taking the other nineteen with it.
   */
  const apply = async (employeeIds: string[], templateId: string) => {
    let done = 0;
    for (const employee_id of employeeIds) {
      try {
        await assign.mutateAsync({ employee_id, template_id: templateId });
        done += 1;
      } catch (e) {
        message.error(errorText(e));
        break;
      }
    }
    if (done) {
      message.success(
        `Calendar assigned to ${done} ${done === 1 ? "person" : "people"}.`,
      );
      setSelected([]);
      setPicking(null);
    }
  };

  const columns: ColumnsType<ManagementEmployeeWithRefs> = [
    {
      title: "Employee",
      dataIndex: "name",
      width: 220,
      fixed: "left",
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
      width: 230,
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
    },
    {
      title: "Assigned Templates",
      key: "template",
      render: (_, r) => {
        const t = templateById.get(templateOf.get(r.id) ?? "");
        if (!t) {
          return (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ color: c.amber }}>Not Assigned</span>
              <Button
                type="link"
                size="small"
                style={{ padding: 0 }}
                onClick={() => setPicking([r.id])}
                disabled={templates.length === 0}
              >
                <MIcon name="add" size={14} /> Assign Template
              </Button>
            </div>
          );
        }
        return (
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div>
              <div style={{ color: c.text, fontWeight: 500 }}>{t.name}</div>
              <div style={{ fontSize: 12, color: c.textTertiary }}>
                {t.year} · {countOf.get(t.id) ?? 0} holidays
              </div>
            </div>
            <Button
              type="link"
              size="small"
              style={{ padding: 0 }}
              onClick={() => setPicking([r.id])}
            >
              Change
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <>
      <ManagementCard
        title="Assign Holiday"
        subtitle="Put each person on the calendar their site follows"
        count={rows.length}
        onBack={() => onOpenSection("holiday-template")}
        note={
          selected.length ? (
            <ManagementChip tone="blue">
              {selected.length} selected
            </ManagementChip>
          ) : null
        }
        actions={
          <Button
            type="primary"
            disabled={selected.length === 0 || templates.length === 0}
            onClick={() => setPicking(selected)}
          >
            Assign
          </Button>
        }
      >
        <Table<ManagementEmployeeWithRefs>
          rowKey="id"
          size="middle"
          loading={isLoading}
          dataSource={rows}
          columns={columns}
          rowSelection={{
            selectedRowKeys: selected,
            onChange: (keys) => setSelected(keys as string[]),
          }}
          locale={{ emptyText: <NoDataFound label="No employees yet" /> }}
          pagination={MANAGEMENT_PAGINATION}
          scroll={{ x: 900 }}
        />
      </ManagementCard>

      {picking && (
        <Modal
          open
          title={`Assign Holiday Template · ${picking.length} ${picking.length === 1 ? "person" : "people"}`}
          okText="Assign"
          confirmLoading={assign.isPending}
          onCancel={() => setPicking(null)}
          footer={null}
          destroyOnHidden
        >
          <div style={{ display: "grid", gap: 8 }}>
            {templates.map((t) => (
              <Button
                key={t.id}
                block
                style={{ height: "auto", padding: "10px 14px", textAlign: "left" }}
                onClick={() => apply(picking, t.id)}
              >
                <div style={{ width: "100%" }}>
                  <div style={{ fontWeight: 500, color: c.text }}>{t.name}</div>
                  <div style={{ fontSize: 12, color: c.textTertiary }}>
                    {t.year} · {countOf.get(t.id) ?? 0} holidays
                  </div>
                </div>
              </Button>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}
