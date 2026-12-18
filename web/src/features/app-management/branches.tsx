"use client";

/**
 * Manage Branch — the places people punch in from.
 *
 * A branch is a name, a circle on a map and a headcount. The circle is the
 * part that matters: mobile punches are accepted or refused by whether the
 * phone was inside it, so a branch with no pin is a branch where geofencing
 * cannot be switched on, and this screen says so rather than letting someone
 * turn on a rule that silently does nothing.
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
import { useManagementEmployees } from "./use-management-employees";
import {
  useCreateManagementBranch,
  useDeleteManagementBranch,
  useManagementBranches,
  useUpdateManagementBranch,
} from "./use-management-org";
import type { ManagementBranch } from "./types";
import { inUseBy, type OpenSection } from "./org-lists";
import {
  MANAGEMENT_PAGINATION,
  MIcon,
  ManagementCard,
  NoDataFound,
  errorText,
  useManagementColors,
} from "./ui";

type BranchForm = {
  name: string;
  city: string;
  address: string;
  is_master: boolean;
  latitude: number | null;
  longitude: number | null;
  radius_m: number;
};

/** `06 Dec 2025`. */
function createdOn(iso: string | null | undefined): string {
  return iso ? dayjs(iso).format("DD MMM YYYY") : "—";
}

/** Where a pinned branch opens on a map. */
function mapUrl(b: ManagementBranch): string | null {
  if (b.latitude === null || b.longitude === null) return null;
  return `https://maps.google.com/?q=${b.latitude},${b.longitude}`;
}

export function ManagementBranchesScreen({
  onOpenSection,
}: {
  onOpenSection: OpenSection;
}) {
  const c = useManagementColors();
  const { message, modal } = App.useApp();

  const { data: branches, isLoading } = useManagementBranches();
  const { data: employees } = useManagementEmployees();
  const create = useCreateManagementBranch();
  const update = useUpdateManagementBranch();
  const remove = useDeleteManagementBranch();

  const [editing, setEditing] = useState<ManagementBranch | "new" | null>(null);

  const rows = useMemo(() => branches ?? [], [branches]);

  const countOf = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of employees ?? []) {
      if (!e.active || !e.branch_id) continue;
      map.set(e.branch_id, (map.get(e.branch_id) ?? 0) + 1);
    }
    return map;
  }, [employees]);

  /**
   * Saving, with the master branch kept to exactly one.
   *
   * "Master" is what reports mean by head office and what the register's
   * master-branch filter reads, so two of them is not a richer answer, it is
   * an ambiguous one. Promoting a branch demotes whoever held it, in the same
   * gesture, rather than leaving an admin to notice and fix it.
   */
  const save = async (values: BranchForm) => {
    const patch = {
      name: values.name.trim(),
      city: (values.city ?? "").trim(),
      address: (values.address ?? "").trim(),
      is_master: !!values.is_master,
      latitude: values.latitude ?? null,
      longitude: values.longitude ?? null,
      radius_m: values.radius_m ?? 100,
    };
    const id = editing === "new" ? null : (editing as ManagementBranch).id;
    try {
      if (patch.is_master) {
        for (const other of rows) {
          if (other.id !== id && other.is_master) {
            await update.mutateAsync({
              id: other.id,
              patch: { is_master: false },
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

  const confirmDelete = (row: ManagementBranch) => {
    modal.confirm({
      title: `Delete ${row.name}?`,
      content:
        "Nobody is assigned to this branch, so nothing else changes. Any device still pointed at it loses its location. This cannot be undone.",
      okText: "Delete",
      okButtonProps: { danger: true },
      onOk: () =>
        remove
          .mutateAsync(row.id)
          .then(() => message.success(`${row.name} deleted.`))
          .catch((e: unknown) => message.error(errorText(e))),
    });
  };

  const columns: ColumnsType<ManagementBranch> = [
    {
      title: "Location Name",
      dataIndex: "name",
      sorter: (a, b) => a.name.localeCompare(b.name),
      filters: rows.map((r) => ({ text: r.name, value: r.name })),
      filterSearch: true,
      onFilter: (v, r) => r.name === v,
      render: (_, r) => (
        <div>
          <div
            style={{
              color: c.text,
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            {r.name}
            {r.is_master ? (
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 600,
                  lineHeight: 1,
                  padding: "3px 7px",
                  borderRadius: 999,
                  color: c.blue,
                  background: c.blueSoft,
                }}
              >
                Master
              </span>
            ) : null}
          </div>
          {r.city || r.address ? (
            <div style={{ fontSize: 12, color: c.textTertiary }}>
              {[r.city, r.address].filter(Boolean).join(" · ")}
            </div>
          ) : null}
        </div>
      ),
    },
    {
      title: "Allowed Radius (meter)",
      dataIndex: "radius_m",
      width: 180,
      sorter: (a, b) => a.radius_m - b.radius_m,
      render: (_, r) =>
        mapUrl(r) ? (
          <span style={{ color: c.text }}>{r.radius_m}</span>
        ) : (
          /*
            A radius with no centre is not a boundary. Showing the number as
            if it were in force would be the misleading answer.
          */
          <Tooltip title="No pin on this branch yet, so the radius is not in force.">
            <span style={{ color: c.textTertiary }}>{r.radius_m} (no pin)</span>
          </Tooltip>
        ),
    },
    {
      title: "Assigned Employees",
      key: "count",
      width: 180,
      sorter: (a, b) => (countOf.get(a.id) ?? 0) - (countOf.get(b.id) ?? 0),
      render: (_, r) => {
        const count = countOf.get(r.id) ?? 0;
        if (count === 0)
          return <span style={{ color: c.textTertiary }}>0</span>;
        return (
          <button
            type="button"
            onClick={() => onOpenSection("employees", { branch: r.name })}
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
      title: "Created On",
      dataIndex: "created_at",
      width: 150,
      sorter: (a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""),
      render: (_, r) => (
        <span style={{ color: c.text }}>{createdOn(r.created_at)}</span>
      ),
    },
    {
      title: "Actions",
      key: "action",
      width: 90,
      render: (_, r) => {
        const url = mapUrl(r);
        return (
          <Dropdown
            trigger={["click"]}
            menu={{
              items: [
                {
                  key: "geo",
                  label: url ? "Geo Location" : "No pin set",
                  disabled: !url,
                  onClick: () =>
                    url && window.open(url, "_blank", "noopener,noreferrer"),
                },
                { key: "edit", label: "Edit", onClick: () => setEditing(r) },
                { type: "divider" },
                {
                  key: "delete",
                  label:
                    (countOf.get(r.id) ?? 0) > 0
                      ? inUseBy(countOf.get(r.id) ?? 0)
                      : "Delete",
                  danger: (countOf.get(r.id) ?? 0) === 0,
                  disabled: (countOf.get(r.id) ?? 0) > 0,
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
        title="Manage Branch"
        count={rows.length}
        actions={
          <Button type="primary" onClick={() => setEditing("new")}>
            Add Branch
          </Button>
        }
      >
        <Table<ManagementBranch>
          rowKey="id"
          size="middle"
          loading={isLoading}
          dataSource={rows}
          columns={columns}
          locale={{ emptyText: <NoDataFound label="No branches yet" /> }}
          pagination={MANAGEMENT_PAGINATION}
        />
      </ManagementCard>

      {editing !== null && (
        <BranchModal
          key={editing === "new" ? "new" : editing.id}
          branch={editing === "new" ? null : editing}
          busy={create.isPending || update.isPending}
          onSubmit={save}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

/**
 * The branch dialog, mounted fresh each time it opens.
 *
 * Same reason as everywhere else in this module: an antd form store outlives
 * its dialog, so a reused one shows the last branch's coordinates under the
 * new branch's name.
 */
function BranchModal({
  branch,
  busy,
  onSubmit,
  onClose,
}: {
  branch: ManagementBranch | null;
  busy: boolean;
  onSubmit: (values: BranchForm) => void;
  onClose: () => void;
}) {
  const c = useManagementColors();
  const [form] = Form.useForm<BranchForm>();

  return (
    <Modal
      open
      title={branch ? "Edit Branch" : "Add Branch"}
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
          branch
            ? {
                name: branch.name,
                city: branch.city,
                address: branch.address,
                is_master: branch.is_master,
                latitude: branch.latitude,
                longitude: branch.longitude,
                radius_m: branch.radius_m,
              }
            : {
                name: "",
                city: "",
                address: "",
                is_master: false,
                latitude: null,
                longitude: null,
                radius_m: 100,
              }
        }
        onFinish={onSubmit}
        style={{ paddingTop: 8 }}
      >
        <Form.Item
          label="Location name"
          name="name"
          rules={[{ required: true, message: "A branch needs a name." }]}
        >
          <Input placeholder="Head office" autoFocus />
        </Form.Item>

        <div style={{ display: "flex", gap: 12 }}>
          <Form.Item label="City" name="city" style={{ flex: 1 }}>
            <Input placeholder="Lucknow" />
          </Form.Item>
          <Form.Item
            label="Master branch"
            name="is_master"
            valuePropName="checked"
            tooltip="The head office. Reports and the register's master-branch filter read this one."
          >
            <Switch />
          </Form.Item>
        </div>

        <Form.Item label="Address" name="address">
          <Input.TextArea rows={2} placeholder="Street, area, pin code" />
        </Form.Item>

        <div
          style={{
            borderTop: `1px solid ${c.hair}`,
            paddingTop: 14,
            marginTop: 4,
          }}
        >
          <div style={{ fontSize: 13, color: c.textSecondary, marginBottom: 10 }}>
            Geofence — a mobile punch is accepted only inside this circle. Leave
            the pin empty if this branch does not use one.
          </div>
          <div style={{ display: "flex", gap: 12 }}>
            <Form.Item label="Latitude" name="latitude" style={{ flex: 1 }}>
              <InputNumber
                style={{ width: "100%" }}
                placeholder="26.844863"
                min={-90}
                max={90}
                step={0.000001}
              />
            </Form.Item>
            <Form.Item label="Longitude" name="longitude" style={{ flex: 1 }}>
              <InputNumber
                style={{ width: "100%" }}
                placeholder="80.984642"
                min={-180}
                max={180}
                step={0.000001}
              />
            </Form.Item>
            <Form.Item
              label="Radius (m)"
              name="radius_m"
              style={{ flex: 1 }}
              rules={[{ required: true, message: "Required." }]}
            >
              <InputNumber style={{ width: "100%" }} min={20} max={5000} />
            </Form.Item>
          </div>
        </div>
      </Form>
    </Modal>
  );
}
