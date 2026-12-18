"use client";

/**
 * Departments and Designations — the two lookup lists behind every role cell.
 *
 * Both are the same screen with a different noun: a name, how many people
 * carry it, and a way to add one. They share a file because they share every
 * decision, and because the day one of them grows a column the other should
 * grow it too.
 */

import { useMemo, useState } from "react";
import { App, Button, Dropdown, Form, Input, Modal, Select, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useManagementEmployees } from "./use-management-employees";
import {
  useCreateManagementDepartment,
  useCreateManagementDesignation,
  useDeleteManagementDepartment,
  useDeleteManagementDesignation,
  useManagementDepartments,
  useManagementDesignations,
  useUpdateManagementDepartment,
  useUpdateManagementDesignation,
} from "./use-management-org";
import type { ManagementDepartment, ManagementDesignation } from "./types";
import {
  MANAGEMENT_PAGINATION,
  MIcon,
  ManagementCard,
  NoDataFound,
  errorText,
  useManagementColors,
} from "./ui";

/** How a screen in this module hands the reader to another one. */
export type OpenSection = (key: string, params?: Record<string, string>) => void;

/** Why a delete is refused, counted in people rather than in rows. */
export function inUseBy(count: number): string {
  return `In use by ${count} ${count === 1 ? "person" : "people"}`;
}

/* ------------------------------------------------------------------ */
/* Shared pieces                                                       */
/* ------------------------------------------------------------------ */

/**
 * The count cell.
 *
 * A zero is grey and inert on purpose: a link that opens an empty list is a
 * link that wasted the click. Anything above zero opens the register already
 * narrowed to those people, which is the only question this number raises.
 */
function CountCell({ count, onOpen }: { count: number; onOpen: () => void }) {
  const c = useManagementColors();
  if (count === 0) {
    return <span style={{ color: c.textTertiary, cursor: "default" }}>0</span>;
  }
  return (
    <button
      type="button"
      onClick={onOpen}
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
}

/**
 * The add/edit dialog.
 *
 * Mounted only while open, and keyed by whoever is being edited. antd keeps a
 * form's store alive for the life of its `useForm` instance, so a dialog
 * reused across rows shows the previous row's values behind the new title;
 * a fresh instance each time is the fix.
 */
function OrgModal<T>({
  title,
  initialValues,
  busy,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  initialValues: Partial<T>;
  busy: boolean;
  onSubmit: (values: T) => void;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const [form] = Form.useForm<T>();
  return (
    <Modal
      open
      title={title}
      okText="Save"
      confirmLoading={busy}
      onCancel={onClose}
      onOk={() => form.submit()}
      width={460}
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={initialValues}
        onFinish={onSubmit}
        style={{ paddingTop: 8 }}
      >
        {children}
      </Form>
    </Modal>
  );
}

/** The ⋮ menu both lists carry, so the two read identically. */
function RowMenu({
  onEdit,
  onDelete,
  deleteDisabled,
  deleteTitle,
}: {
  onEdit: () => void;
  onDelete: () => void;
  deleteDisabled: boolean;
  deleteTitle: string;
}) {
  return (
    <Dropdown
      trigger={["click"]}
      menu={{
        items: [
          { key: "edit", label: "Edit", onClick: onEdit },
          {
            key: "delete",
            label: deleteDisabled ? deleteTitle : "Delete",
            danger: !deleteDisabled,
            disabled: deleteDisabled,
            onClick: onDelete,
          },
        ],
      }}
    >
      <Button type="text" icon={<MIcon name="more_vert" size={18} />} />
    </Dropdown>
  );
}

/* ------------------------------------------------------------------ */
/* Departments                                                         */
/* ------------------------------------------------------------------ */

type DeptForm = { name: string; code: string; head: string };

export function ManagementDepartmentsScreen({
  onOpenSection,
}: {
  onOpenSection: OpenSection;
}) {
  const c = useManagementColors();
  const { message, modal } = App.useApp();

  const { data: departments, isLoading } = useManagementDepartments();
  const { data: employees } = useManagementEmployees();
  const create = useCreateManagementDepartment();
  const update = useUpdateManagementDepartment();
  const remove = useDeleteManagementDepartment();

  const [editing, setEditing] = useState<ManagementDepartment | "new" | null>(
    null,
  );

  const rows = useMemo(() => departments ?? [], [departments]);

  /**
   * Headcount per department, counting only the people who count today.
   *
   * Someone who left last month still has a department on their record and
   * still belongs in last month's reports, but a list of departments is read
   * as "who is here", so the leavers are left out of this number.
   */
  const countOf = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of employees ?? []) {
      if (!e.active || !e.department_id) continue;
      map.set(e.department_id, (map.get(e.department_id) ?? 0) + 1);
    }
    return map;
  }, [employees]);

  const save = (values: DeptForm) => {
    const patch = {
      name: values.name.trim(),
      code: (values.code ?? "").trim(),
      head: (values.head ?? "").trim(),
    };
    const run =
      editing === "new"
        ? create.mutateAsync(patch)
        : update.mutateAsync({ id: (editing as ManagementDepartment).id, patch });
    void run
      .then(() => {
        message.success(`${patch.name} saved.`);
        setEditing(null);
      })
      .catch((e: unknown) => message.error(errorText(e)));
  };

  /**
   * Deleting is refused while anyone is in it.
   *
   * The foreign key is `on delete set null`, so the delete would succeed and
   * quietly leave a dozen people with no department at all — the kind of
   * damage nobody notices until a report comes out wrong. Refusing and saying
   * why is the kinder failure.
   */
  const confirmDelete = (row: ManagementDepartment) => {
    modal.confirm({
      title: `Delete ${row.name}?`,
      content:
        "Nobody is in this department, so nothing else changes. This cannot be undone.",
      okText: "Delete",
      okButtonProps: { danger: true },
      onOk: () =>
        remove
          .mutateAsync(row.id)
          .then(() => message.success(`${row.name} deleted.`))
          .catch((e: unknown) => message.error(errorText(e))),
    });
  };

  const columns: ColumnsType<ManagementDepartment> = [
    {
      title: "Department Name",
      dataIndex: "name",
      sorter: (a, b) => a.name.localeCompare(b.name),
      filters: rows.map((r) => ({ text: r.name, value: r.name })),
      filterSearch: true,
      onFilter: (v, r) => r.name === v,
      render: (_, r) => (
        <div>
          <div style={{ color: c.text }}>{r.name}</div>
          {r.head ? (
            <div style={{ fontSize: 12, color: c.textTertiary }}>{r.head}</div>
          ) : null}
        </div>
      ),
    },
    {
      title: "Employee Count",
      key: "count",
      width: 200,
      sorter: (a, b) => (countOf.get(a.id) ?? 0) - (countOf.get(b.id) ?? 0),
      render: (_, r) => (
        <CountCell
          count={countOf.get(r.id) ?? 0}
          onOpen={() => onOpenSection("employees", { department: r.name })}
        />
      ),
    },
    {
      title: "Action",
      key: "action",
      width: 80,
      render: (_, r) => (
        <RowMenu
          onEdit={() => setEditing(r)}
          onDelete={() => confirmDelete(r)}
          deleteDisabled={(countOf.get(r.id) ?? 0) > 0}
          deleteTitle={inUseBy(countOf.get(r.id) ?? 0)}
        />
      ),
    },
  ];

  return (
    <>
      <ManagementCard
        title="Departments"
        count={rows.length}
        actions={
          <Button type="primary" onClick={() => setEditing("new")}>
            Add New
          </Button>
        }
      >
        <Table<ManagementDepartment>
          rowKey="id"
          size="middle"
          loading={isLoading}
          dataSource={rows}
          columns={columns}
          locale={{ emptyText: <NoDataFound label="No departments yet" /> }}
          pagination={MANAGEMENT_PAGINATION}
        />
      </ManagementCard>

      {editing !== null && (
        <OrgModal<DeptForm>
          key={editing === "new" ? "new" : editing.id}
          title={editing === "new" ? "Add Department" : "Edit Department"}
          busy={create.isPending || update.isPending}
          initialValues={
            editing === "new"
              ? { name: "", code: "", head: "" }
              : { name: editing.name, code: editing.code, head: editing.head }
          }
          onSubmit={save}
          onClose={() => setEditing(null)}
        >
          <Form.Item
            label="Department name"
            name="name"
            rules={[{ required: true, message: "A department needs a name." }]}
          >
            <Input placeholder="Creative Team" autoFocus />
          </Form.Item>
          <Form.Item label="Short code" name="code">
            <Input placeholder="CRT" />
          </Form.Item>
          <Form.Item label="Head of department" name="head">
            <Input placeholder="Who runs it" />
          </Form.Item>
        </OrgModal>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Designations                                                        */
/* ------------------------------------------------------------------ */

type DesigForm = { name: string; department_id: string | null; level: string };

const LEVELS = ["Lead", "Senior", "Associate"] as const;

export function ManagementDesignationsScreen({
  onOpenSection,
}: {
  onOpenSection: OpenSection;
}) {
  const c = useManagementColors();
  const { message, modal } = App.useApp();

  const { data: designations, isLoading } = useManagementDesignations();
  const { data: departments } = useManagementDepartments();
  const { data: employees } = useManagementEmployees();
  const create = useCreateManagementDesignation();
  const update = useUpdateManagementDesignation();
  const remove = useDeleteManagementDesignation();

  const [editing, setEditing] = useState<ManagementDesignation | "new" | null>(
    null,
  );

  const rows = useMemo(() => designations ?? [], [designations]);

  /**
   * Counted by name, not by id.
   *
   * An employee's designation is free text on their own row rather than a
   * foreign key — the register has to be able to hold a job title nobody has
   * added to this list yet. So the join is on the word, case-folded, which is
   * also why renaming one here does not silently re-tag anybody.
   */
  const countOf = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of employees ?? []) {
      if (!e.active) continue;
      const key = (e.designation ?? "").trim().toLowerCase();
      if (!key) continue;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [employees]);

  const countFor = (name: string) =>
    countOf.get(name.trim().toLowerCase()) ?? 0;

  const deptName = (id: string | null) =>
    departments?.find((d) => d.id === id)?.name ?? "";

  const save = (values: DesigForm) => {
    const patch = {
      name: values.name.trim(),
      department_id: values.department_id ?? null,
      level: values.level,
    };
    const run =
      editing === "new"
        ? create.mutateAsync(patch)
        : update.mutateAsync({
            id: (editing as ManagementDesignation).id,
            patch,
          });
    void run
      .then(() => {
        message.success(`${patch.name} saved.`);
        setEditing(null);
      })
      .catch((e: unknown) => message.error(errorText(e)));
  };

  const confirmDelete = (row: ManagementDesignation) => {
    modal.confirm({
      title: `Delete ${row.name}?`,
      content:
        "Nobody carries this title, so nothing else changes. This cannot be undone.",
      okText: "Delete",
      okButtonProps: { danger: true },
      onOk: () =>
        remove
          .mutateAsync(row.id)
          .then(() => message.success(`${row.name} deleted.`))
          .catch((e: unknown) => message.error(errorText(e))),
    });
  };

  const columns: ColumnsType<ManagementDesignation> = [
    {
      title: "Designation Name",
      dataIndex: "name",
      sorter: (a, b) => a.name.localeCompare(b.name),
      filters: rows.map((r) => ({ text: r.name, value: r.name })),
      filterSearch: true,
      onFilter: (v, r) => r.name === v,
      render: (_, r) => (
        <div>
          <div style={{ color: c.text }}>{r.name}</div>
          <div style={{ fontSize: 12, color: c.textTertiary }}>
            {[deptName(r.department_id), r.level].filter(Boolean).join(" · ")}
          </div>
        </div>
      ),
    },
    {
      title: "Employee Count",
      key: "count",
      width: 200,
      sorter: (a, b) => countFor(a.name) - countFor(b.name),
      render: (_, r) => (
        <CountCell
          count={countFor(r.name)}
          onOpen={() => onOpenSection("employees", { designation: r.name })}
        />
      ),
    },
    {
      title: "Action",
      key: "action",
      width: 80,
      render: (_, r) => (
        <RowMenu
          onEdit={() => setEditing(r)}
          onDelete={() => confirmDelete(r)}
          deleteDisabled={countFor(r.name) > 0}
          deleteTitle={inUseBy(countFor(r.name))}
        />
      ),
    },
  ];

  return (
    <>
      <ManagementCard
        title="Designations"
        count={rows.length}
        actions={
          <Button type="primary" onClick={() => setEditing("new")}>
            Add New
          </Button>
        }
      >
        <Table<ManagementDesignation>
          rowKey="id"
          size="middle"
          loading={isLoading}
          dataSource={rows}
          columns={columns}
          locale={{ emptyText: <NoDataFound label="No designations yet" /> }}
          pagination={MANAGEMENT_PAGINATION}
        />
      </ManagementCard>

      {editing !== null && (
        <OrgModal<DesigForm>
          key={editing === "new" ? "new" : editing.id}
          title={editing === "new" ? "Add Designation" : "Edit Designation"}
          busy={create.isPending || update.isPending}
          initialValues={
            editing === "new"
              ? { name: "", department_id: null, level: "Associate" }
              : {
                  name: editing.name,
                  department_id: editing.department_id,
                  level: editing.level,
                }
          }
          onSubmit={save}
          onClose={() => setEditing(null)}
        >
          <Form.Item
            label="Designation name"
            name="name"
            rules={[{ required: true, message: "A designation needs a name." }]}
          >
            <Input placeholder="Senior Video Editor" autoFocus />
          </Form.Item>
          <Form.Item label="Department" name="department_id">
            <Select
              allowClear
              placeholder="Not tied to one"
              options={(departments ?? []).map((d) => ({
                value: d.id,
                label: d.name,
              }))}
            />
          </Form.Item>
          <Form.Item
            label="Level"
            name="level"
            tooltip="Decides who sits above whom on the org chart."
          >
            <Select options={LEVELS.map((v) => ({ value: v, label: v }))} />
          </Form.Item>
        </OrgModal>
      )}
    </>
  );
}
