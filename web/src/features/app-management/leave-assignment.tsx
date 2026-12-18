"use client";

/**
 * Leave Assignment & Balance Management.
 *
 * Two jobs on one screen because they are the same conversation: which
 * template somebody is on decides what they are granted, and the balance is
 * what is left of it. Splitting them means answering "why does she only have
 * four days" takes two screens and a guess.
 *
 * Year-end carry forward lives here rather than on the template screen for the
 * same reason — it is a balance operation, and it shows you exactly which days
 * move and which lapse before you commit to it.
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
  Table,
  Tooltip,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs from "dayjs";
import { useManagementEmployees } from "./use-management-employees";
import { useManagementLeaveTypes } from "./use-management-leave";
import {
  useAdjustManagementLeaveBalance,
  useAssignManagementLeaveTemplate,
  useCarryForwardLeave,
  useManagementLeaveAssignments,
  useManagementLeaveBalances,
  useManagementLeaveLedger,
  useManagementLeaveTemplates,
} from "./use-management-leave-templates";
import {
  leaveAvailable,
  previewCarryForward,
  type ManagementEmployeeWithRefs,
  type ManagementLeaveBalance,
  type ManagementLeaveType,
} from "./types";
import { days } from "./leave-templates";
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

/** The leave year. Calendar, which is what every template here is written to. */
const THIS_YEAR = new Date().getFullYear();

export function ManagementAssignLeaveTemplateScreen({
  onOpenSection,
}: {
  onOpenSection: OpenSection;
}) {
  const c = useManagementColors();
  const { message } = App.useApp();
  const [year, setYear] = useState(THIS_YEAR);

  const { data: employees = [], isLoading } = useManagementEmployees();
  const { data: templates = [] } = useManagementLeaveTemplates();
  const { data: types = [] } = useManagementLeaveTypes();
  const { data: assignments = [] } = useManagementLeaveAssignments();
  const { data: balances = [] } = useManagementLeaveBalances(year);
  const assign = useAssignManagementLeaveTemplate();

  const [selected, setSelected] = useState<string[]>([]);
  const [assignFor, setAssignFor] = useState<string[] | null>(null);
  const [adjustFor, setAdjustFor] = useState<string[] | null>(null);
  const [historyFor, setHistoryFor] =
    useState<ManagementEmployeeWithRefs | null>(null);
  const [carryOpen, setCarryOpen] = useState(false);

  /** Only people still on the books can be granted leave. */
  const rows = useMemo(() => employees.filter((e) => e.active), [employees]);

  const templateOf = useMemo(
    () => new Map(assignments.map((a) => [a.employee_id, a.template_id])),
    [assignments],
  );
  const templateById = useMemo(
    () => new Map(templates.map((t) => [t.id, t])),
    [templates],
  );
  const typeById = useMemo(() => new Map(types.map((t) => [t.id, t])), [types]);

  /**
   * Everybody's cards, grouped by person, so a row reads in one lookup.
   *
   * Sorted by leave name inside each person. PostgREST hands rows back in
   * whatever order the table gives, which changes the moment one of them is
   * written — so without this, adjusting somebody's Casual Leave reshuffles
   * their chips and the "+1" hides a different leave than it did a second
   * ago. A row that rearranges itself after an unrelated edit reads as a bug
   * even when the numbers are right.
   */
  const cardsOf = useMemo(() => {
    const m = new Map<string, ManagementLeaveBalance[]>();
    for (const b of balances) {
      const list = m.get(b.employee_id);
      if (list) list.push(b);
      else m.set(b.employee_id, [b]);
    }
    const nameOfType = (id: string) => typeById.get(id)?.name ?? "";
    for (const list of m.values()) {
      list.sort((a, b) =>
        nameOfType(a.leave_type_id).localeCompare(nameOfType(b.leave_type_id)),
      );
    }
    return m;
  }, [balances, typeById]);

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
      width: 210,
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
      width: 240,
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
                onClick={() => setAssignFor([r.id])}
              >
                <MIcon name="add" size={14} /> Assign Template
              </Button>
            </div>
          );
        }
        const cards = cardsOf.get(r.id) ?? [];
        const available = cards.reduce((s, b) => s + leaveAvailable(b), 0);
        return (
          <div>
            <div style={{ color: c.text, fontWeight: 500 }}>{t.name}</div>
            <div style={{ fontSize: 12, color: c.textTertiary }}>
              Available Leaves: {days(available)}
            </div>
          </div>
        );
      },
    },
    {
      title: "Assigned Leaves",
      key: "leaves",
      width: 300,
      render: (_, r) => {
        const cards = cardsOf.get(r.id) ?? [];
        if (!cards.length) {
          return <span style={{ color: c.textTertiary }}>—</span>;
        }
        // Two chips, then "+n": a row is scanned, not read, and five chips of
        // numbers is a wall. The rest are one hover away.
        const shown = cards.slice(0, 2);
        const rest = cards.slice(2);
        const label = (b: ManagementLeaveBalance) =>
          `${typeById.get(b.leave_type_id)?.code ?? "?"}: ${days(leaveAvailable(b))}`;
        return (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {shown.map((b) => (
              <ManagementChip key={b.leave_type_id}>{label(b)}</ManagementChip>
            ))}
            {rest.length ? (
              <Tooltip title={rest.map(label).join("  ·  ")}>
                <span>
                  <ManagementChip tone="blue">+{rest.length}</ManagementChip>
                </span>
              </Tooltip>
            ) : null}
          </div>
        );
      },
    },
    {
      title: "Action",
      key: "action",
      width: 90,
      align: "right",
      fixed: "right",
      render: (_, r) => (
        <Dropdown
          trigger={["click"]}
          menu={{
            items: [
              {
                key: "adjust",
                label: "Update Balance",
                disabled: !templateOf.has(r.id),
                onClick: () => setAdjustFor([r.id]),
              },
              {
                key: "history",
                label: "Balance History",
                onClick: () => setHistoryFor(r),
              },
              { type: "divider" },
              {
                key: "assign",
                label: templateOf.has(r.id)
                  ? "Change Template"
                  : "Assign Template",
                onClick: () => setAssignFor([r.id]),
              },
            ],
          }}
        >
          <Button type="text" icon={<MIcon name="more_vert" size={18} />} />
        </Dropdown>
      ),
    },
  ];

  const none = selected.length === 0;

  return (
    <>
      <ManagementCard
        title="Leave Assignment & Balance Management"
        subtitle="Assign leave templates to employees and manage their leave balances in one place"
        count={rows.length}
        note={
          selected.length ? (
            <ManagementChip tone="blue">
              {selected.length} selected
            </ManagementChip>
          ) : null
        }
        onBack={() => onOpenSection("leave-template")}
        actions={
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <Select
              value={year}
              onChange={setYear}
              style={{ width: 104 }}
              options={[THIS_YEAR - 1, THIS_YEAR, THIS_YEAR + 1].map((y) => ({
                value: y,
                label: String(y),
              }))}
            />
            <Button
              type="link"
              style={{ paddingInline: 0 }}
              onClick={() => setCarryOpen(true)}
            >
              Carry Forward
              <MIcon name="north_east" size={14} style={{ marginLeft: 2 }} />
            </Button>
            <span style={{ width: 1, height: 20, background: c.hair }} />
            <Button disabled={none} onClick={() => setAdjustFor(selected)}>
              Adjust Leave Balance
            </Button>
            <Button
              type="primary"
              icon={<MIcon name="add" size={16} />}
              disabled={none}
              onClick={() => setAssignFor(selected)}
            >
              Assign Template
            </Button>
          </div>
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
          scroll={{ x: 1160 }}
        />
      </ManagementCard>

      {assignFor && (
        <AssignModal
          employeeIds={assignFor}
          year={year}
          templates={templates.map((t) => ({
            id: t.id,
            name: t.name,
            lines: t.items.length,
            total: t.items.reduce((s, i) => s + Number(i.annual_days), 0),
          }))}
          busy={assign.isPending}
          onSubmit={(templateId) =>
            assign
              .mutateAsync({ employeeIds: assignFor, templateId, year })
              .then((n) => {
                message.success(
                  `Template assigned to ${n} ${n === 1 ? "person" : "people"}.`,
                );
                setAssignFor(null);
                setSelected([]);
              })
              .catch((e: unknown) => message.error(errorText(e)))
          }
          onClose={() => setAssignFor(null)}
        />
      )}

      {adjustFor && (
        <AdjustModal
          employeeIds={adjustFor}
          year={year}
          types={types}
          onDone={() => {
            setAdjustFor(null);
            setSelected([]);
          }}
          onClose={() => setAdjustFor(null)}
        />
      )}

      {historyFor && (
        <HistoryModal
          employee={historyFor}
          types={types}
          onClose={() => setHistoryFor(null)}
        />
      )}

      {carryOpen && (
        <CarryForwardModal
          fromYear={year}
          employees={rows}
          types={types}
          onClose={() => setCarryOpen(false)}
        />
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */

function AssignModal({
  employeeIds,
  year,
  templates,
  busy,
  onSubmit,
  onClose,
}: {
  employeeIds: string[];
  year: number;
  templates: { id: string; name: string; lines: number; total: number }[];
  busy: boolean;
  onSubmit: (templateId: string) => void;
  onClose: () => void;
}) {
  const c = useManagementColors();
  const [picked, setPicked] = useState<string | undefined>();
  const t = templates.find((x) => x.id === picked);
  return (
    <Modal
      open
      title={`Assign Template · ${employeeIds.length} ${employeeIds.length === 1 ? "person" : "people"}`}
      okText="Assign"
      okButtonProps={{ disabled: !picked }}
      confirmLoading={busy}
      onOk={() => picked && onSubmit(picked)}
      onCancel={onClose}
      destroyOnHidden
    >
      <Select
        value={picked}
        onChange={setPicked}
        placeholder="Choose a template"
        style={{ width: "100%" }}
        options={templates.map((x) => ({
          value: x.id,
          label: `${x.name} — ${x.lines} ${x.lines === 1 ? "leave" : "leaves"}, ${days(x.total)} days`,
        }))}
        notFoundContent="No templates yet"
      />
      <p style={{ color: c.textSecondary, marginTop: 14, marginBottom: 0 }}>
        {t ? (
          <>
            Opens a {year} card worth <strong>{days(t.total)} days</strong> for
            each of them. Leave they have already taken, and anything carried in
            from last year, stays as it is.
          </>
        ) : (
          "A person follows one template, so this replaces whatever they are on."
        )}
      </p>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */

function AdjustModal({
  employeeIds,
  year,
  types,
  onDone,
  onClose,
}: {
  employeeIds: string[];
  year: number;
  types: ManagementLeaveType[];
  onDone: () => void;
  onClose: () => void;
}) {
  const c = useManagementColors();
  const { message } = App.useApp();
  const adjust = useAdjustManagementLeaveBalance();
  const [form] = Form.useForm<{
    leave_type_id: string;
    days: number;
    note: string;
  }>();
  const amount = Form.useWatch("days", form);

  return (
    <Modal
      open
      title={`Update Balance · ${employeeIds.length} ${employeeIds.length === 1 ? "person" : "people"}`}
      okText="Apply"
      confirmLoading={adjust.isPending}
      onOk={() =>
        form.validateFields().then((v) =>
          adjust
            .mutateAsync({ employeeIds, year, ...v, note: v.note.trim() })
            .then(() => {
              message.success("Balance updated.");
              onDone();
            })
            .catch((e: unknown) => message.error(errorText(e))),
        )
      }
      onCancel={onClose}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" initialValues={{ days: 1, note: "" }}>
        <Form.Item
          name="leave_type_id"
          label="Leave"
          rules={[{ required: true, message: "Which leave?" }]}
        >
          <Select
            placeholder="Choose a leave type"
            options={types.map((t) => ({
              value: t.id,
              label: `${t.name} (${t.code})`,
            }))}
          />
        </Form.Item>
        <Form.Item
          name="days"
          label="Days"
          tooltip="A negative number takes days away."
          rules={[{ required: true, message: "How many days?" }]}
        >
          <InputNumber min={-365} max={365} step={0.5} style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item
          name="note"
          label="Reason"
          rules={[{ required: true, message: "Say why — this is on the record" }]}
        >
          <Input placeholder="e.g. Comp-off for Sunday cover" />
        </Form.Item>
      </Form>
      <p style={{ color: c.textSecondary, margin: 0 }}>
        {Number(amount) < 0
          ? `Takes ${days(Math.abs(Number(amount)))} days off the ${year} card.`
          : `Adds ${days(Number(amount) || 0)} days to the ${year} card.`}{" "}
        It goes in the balance history with your name on it.
      </p>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */

const LEDGER_LABEL: Record<string, string> = {
  allot: "Granted",
  "carry-forward": "Carried forward",
  lapse: "Lapsed",
  taken: "Taken",
  adjustment: "Adjusted",
  encashment: "Encashed",
};

function HistoryModal({
  employee,
  types,
  onClose,
}: {
  employee: ManagementEmployeeWithRefs;
  types: ManagementLeaveType[];
  onClose: () => void;
}) {
  const c = useManagementColors();
  const { data: entries = [], isLoading } = useManagementLeaveLedger(
    employee.id,
  );
  const typeById = useMemo(() => new Map(types.map((t) => [t.id, t])), [types]);

  return (
    <Modal
      open
      title={`Balance History · ${employee.name}`}
      footer={<Button onClick={onClose}>Close</Button>}
      onCancel={onClose}
      width={680}
      destroyOnHidden
    >
      <Table
        rowKey="id"
        size="small"
        loading={isLoading}
        dataSource={entries}
        pagination={{ pageSize: 8, hideOnSinglePage: true }}
        locale={{ emptyText: <NoDataFound label="Nothing yet" /> }}
        columns={[
          {
            title: "When",
            dataIndex: "happened_at",
            width: 150,
            render: (v: string) => dayjs(v).format("DD-MM-YYYY HH:mm"),
          },
          {
            title: "Leave",
            dataIndex: "leave_type_id",
            width: 120,
            render: (v: string) => typeById.get(v)?.name ?? "—",
          },
          {
            title: "What",
            dataIndex: "kind",
            width: 130,
            render: (v: string) => (
              <ManagementChip
                tone={v === "lapse" ? "red" : v === "taken" ? "amber" : "grey"}
              >
                {LEDGER_LABEL[v] ?? v}
              </ManagementChip>
            ),
          },
          {
            title: "Days",
            dataIndex: "days",
            width: 80,
            align: "right",
            render: (v: number) => (
              <span style={{ color: Number(v) < 0 ? c.red : c.green }}>
                {Number(v) > 0 ? "+" : ""}
                {days(v)}
              </span>
            ),
          },
          { title: "Note", dataIndex: "note", ellipsis: true },
        ]}
      />
    </Modal>
  );
}

/* ------------------------------------------------------------------ */

/**
 * Year-end rollover, shown before it happens.
 *
 * The table is the point. "Carry forward" as a bare button is a thing nobody
 * presses, because the cost of it being wrong is a year of arguments; a list
 * of exactly who gains what and who loses what is a thing somebody can check.
 */
function CarryForwardModal({
  fromYear,
  employees,
  types,
  onClose,
}: {
  fromYear: number;
  employees: ManagementEmployeeWithRefs[];
  types: ManagementLeaveType[];
  onClose: () => void;
}) {
  const c = useManagementColors();
  const { message } = App.useApp();
  const { data: balances = [], isLoading } = useManagementLeaveBalances(fromYear);
  const run = useCarryForwardLeave();

  const nameOf = useMemo(
    () => new Map(employees.map((e) => [e.id, e.name])),
    [employees],
  );
  const typeById = useMemo(() => new Map(types.map((t) => [t.id, t])), [types]);
  const carrying = types.filter((t) => t.carry_forward);

  const preview = useMemo(
    () => previewCarryForward(balances, types, fromYear),
    [balances, types, fromYear],
  );
  // Rows for people who have since left are dropped: their card is settled at
  // exit, not rolled into a year they will not be here for.
  const rows = preview
    .filter((r) => nameOf.has(r.employee_id))
    .sort(
      (a, b) =>
        (nameOf.get(a.employee_id) ?? "").localeCompare(
          nameOf.get(b.employee_id) ?? "",
        ) ||
        (typeById.get(a.leave_type_id)?.name ?? "").localeCompare(
          typeById.get(b.leave_type_id)?.name ?? "",
        ),
    );
  const moved = rows.reduce((s, r) => s + r.carried, 0);
  const lost = rows.reduce((s, r) => s + r.lapsed, 0);

  return (
    <Modal
      open
      title={`Carry Forward · ${fromYear} → ${fromYear + 1}`}
      okText={`Carry ${days(moved)} days forward`}
      okButtonProps={{ disabled: rows.length === 0 }}
      confirmLoading={run.isPending}
      onOk={() =>
        run
          .mutateAsync({ fromYear, rows })
          .then((n) => {
            message.success(
              `${n} ${n === 1 ? "card" : "cards"} rolled into ${fromYear + 1}.`,
            );
            onClose();
          })
          .catch((e: unknown) => message.error(errorText(e)))
      }
      onCancel={onClose}
      width={720}
      destroyOnHidden
    >
      {carrying.length === 0 ? (
        <p style={{ color: c.textSecondary }}>
          No leave type carries forward yet. Turn it on for Earned Leave under
          Leave Template → the gear.
        </p>
      ) : (
        <>
          <p style={{ color: c.textSecondary, marginTop: 0 }}>
            {carrying.length === 1
              ? `${carrying[0].name} carries forward.`
              : `${carrying.map((t) => t.name).join(", ")} carry forward.`}{" "}
            Everything else lapses on 31 December. Running this twice is safe —
            next year&apos;s opening balance is set, not added to.
          </p>
          <Table
            rowKey={(r) => `${r.employee_id}|${r.leave_type_id}`}
            size="small"
            loading={isLoading}
            dataSource={rows}
            pagination={{ pageSize: 8, hideOnSinglePage: true }}
            locale={{
              emptyText: (
                <NoDataFound label={`Nothing left over from ${fromYear}`} />
              ),
            }}
            columns={[
              {
                title: "Employee",
                dataIndex: "employee_id",
                render: (v: string) => nameOf.get(v) ?? "—",
              },
              {
                title: "Leave",
                dataIndex: "leave_type_id",
                width: 130,
                render: (v: string) => typeById.get(v)?.name ?? "—",
              },
              {
                title: `Left at end of ${fromYear}`,
                dataIndex: "available",
                width: 150,
                align: "right",
                render: (v: number) => days(v),
              },
              {
                title: "Carries",
                dataIndex: "carried",
                width: 90,
                align: "right",
                render: (v: number) => (
                  <span style={{ color: c.green, fontWeight: 500 }}>
                    {days(v)}
                  </span>
                ),
              },
              {
                title: "Lapses",
                dataIndex: "lapsed",
                width: 90,
                align: "right",
                render: (v: number) =>
                  v > 0 ? (
                    <span style={{ color: c.red }}>{days(v)}</span>
                  ) : (
                    <span style={{ color: c.textTertiary }}>—</span>
                  ),
              },
            ]}
          />
          <div
            style={{
              marginTop: 10,
              display: "flex",
              gap: 8,
              justifyContent: "flex-end",
            }}
          >
            <ManagementChip tone="green">
              {days(moved)} days carry forward
            </ManagementChip>
            {lost > 0 ? (
              <ManagementChip tone="red">
                {days(lost)} days lapse at the cap
              </ManagementChip>
            ) : null}
          </div>
        </>
      )}
    </Modal>
  );
}
