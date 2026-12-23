"use client";

/**
 * Background Verification aur Probation.
 *
 * Dono ek hi shakal ke register hain: har employee ki ek line, uske aage ek
 * status, aur us status ke peeche ek chhota record. Record hai hi nahi — yeh
 * bhi ek jawab hai, isi liye list employees se banti hai, record se nahi:
 * jiska BGV kisi ne shuru hi nahi kiya, wo bhi list me dikhna chahiye, warna
 * jo sabse zyada dekhne laayak hai wahi gayab rahega.
 *
 * Copy jaan-boojh kar Hinglish me hai — Aspirence Management me ye dono
 * screens isi zubaan me hain, aur isi tarah inhe maanga gaya tha.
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
  Select,
  Table,
  Tooltip,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs from "dayjs";
import {
  useClearManagementBgv,
  useClearManagementProbation,
  useManagementBgv,
  useManagementEmployees,
  useManagementProbation,
  useSaveManagementBgv,
  useSaveManagementProbation,
  useUpdateManagementEmployee,
} from "./use-management-employees";
import type {
  ManagementBgv,
  ManagementEmployeeWithRefs,
  ManagementProbation,
} from "./types";
import { countByStatus, probationWindow } from "./probation-math";
import { TwoLine, exportCsv } from "./reports-shared";
import {
  MANAGEMENT_PAGINATION,
  MIcon,
  ManagementCard,
  ManagementChip,
  NoDataFound,
  errorText,
  useManagementColors,
} from "./ui";

type Tone = "grey" | "blue" | "green" | "amber" | "red";

/* ------------------------------------------------------------------ */
/* Dono screens ke saajhe tukde                                        */
/* ------------------------------------------------------------------ */

/** Upar ka ginti wala tile. Dabane par wahi status filter ho jata hai. */
function StatTile({
  icon,
  tint,
  tintSoft,
  value,
  label,
  active,
  onClick,
}: {
  icon: string;
  tint: string;
  tintSoft: string;
  value: number;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  const c = useManagementColors();
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={{
        all: "unset",
        boxSizing: "border-box",
        flex: "1 1 170px",
        display: "flex",
        alignItems: "center",
        gap: 14,
        padding: "14px 16px",
        background: c.panel,
        border: `1px solid ${active ? tint : c.hair}`,
        borderRadius: 12,
        cursor: "pointer",
        minWidth: 0,
      }}
    >
      <span
        style={{
          width: 42,
          height: 42,
          borderRadius: 11,
          background: tintSoft,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flex: "0 0 auto",
        }}
      >
        <MIcon name={icon} size={22} color={tint} />
      </span>
      <span style={{ display: "flex", flexDirection: "column", lineHeight: 1.25 }}>
        <span style={{ color: c.text, fontSize: 19, fontWeight: 600 }}>
          {value}
        </span>
        <span style={{ color: c.textTertiary, fontSize: 12.5 }}>{label}</span>
      </span>
    </button>
  );
}

/** Search box aur status chooser — dono screens par ek jaisa. */
function Toolbar({
  query,
  onQuery,
  status,
  onStatus,
  options,
  onExport,
}: {
  query: string;
  onQuery: (v: string) => void;
  status: string;
  onStatus: (v: string) => void;
  options: { value: string; label: string }[];
  onExport: () => void;
}) {
  const c = useManagementColors();
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        flexWrap: "wrap",
      }}
    >
      <Input
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        placeholder="Name or ID"
        prefix={<MIcon name="search" size={16} color={c.textTertiary} />}
        style={{ width: 230 }}
        allowClear
      />
      <Select
        value={status}
        onChange={onStatus}
        style={{ width: 190 }}
        options={[{ value: "all", label: "All statuses" }, ...options]}
      />
      <Button icon={<MIcon name="download" size={16} />} onClick={onExport}>
        Export
      </Button>
    </div>
  );
}

/** Jis par abhi tak kuchh likha hi nahi gaya. */
const NOT_SET = "-";

function matchesQuery(e: ManagementEmployeeWithRefs, q: string): boolean {
  if (!q) return true;
  const needle = q.trim().toLowerCase();
  return `${e.name} ${e.emp_code}`.toLowerCase().includes(needle);
}

function employeeColumn(
  width: number,
): ColumnsType<{ employee: ManagementEmployeeWithRefs }>[number] {
  return {
    title: "Employee",
    key: "employee",
    width,
    fixed: "left",
    sorter: (a, b) => a.employee.name.localeCompare(b.employee.name),
    render: (_v, row) => (
      <TwoLine title={row.employee.name} sub={row.employee.emp_code} />
    ),
  };
}

function dateText(iso: string | null | undefined): string {
  if (!iso) return NOT_SET;
  const d = dayjs(iso);
  return d.isValid() ? d.format("DD MMM YYYY") : NOT_SET;
}

/* ================================================================== */
/* Background Verification                                             */
/* ================================================================== */

const BGV_STATUS: Record<string, { label: string; tone: Tone }> = {
  "not-started": { label: "Not Started", tone: "grey" },
  "in-progress": { label: "In Progress", tone: "amber" },
  verified: { label: "Verified", tone: "green" },
  flagged: { label: "Flagged", tone: "red" },
};

/** Jiska record hi nahi bana, uska BGV shuru hi nahi hua hai. */
const BGV_DEFAULT = "not-started";

type BgvRow = {
  key: string;
  employee: ManagementEmployeeWithRefs;
  record: ManagementBgv | null;
  status: string;
};

export function ManagementBgvScreen() {
  const c = useManagementColors();
  const { message, modal } = App.useApp();

  const { data: employees, isLoading } = useManagementEmployees();
  const { data: records } = useManagementBgv();
  const saveBgv = useSaveManagementBgv();
  const clearBgv = useClearManagementBgv();

  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [editing, setEditing] = useState<BgvRow | null>(null);

  const byEmployee = useMemo(() => {
    const map = new Map<string, ManagementBgv>();
    for (const r of records ?? []) map.set(r.employee_id, r);
    return map;
  }, [records]);

  /** Har employee ki ek line — record ho ya na ho. */
  const all: BgvRow[] = useMemo(
    () =>
      (employees ?? [])
        .filter((e) => !e.is_placeholder)
        .map((employee) => {
          const record = byEmployee.get(employee.id) ?? null;
          return {
            key: employee.id,
            employee,
            record,
            status: record?.status ?? BGV_DEFAULT,
          };
        }),
    [employees, byEmployee],
  );

  const counts = useMemo(() => countByStatus(all, (r) => r.status), [all]);

  const rows = useMemo(
    () =>
      all.filter(
        (r) =>
          (status === "all" || r.status === status) &&
          matchesQuery(r.employee, query),
      ),
    [all, status, query],
  );

  const onExport = () => {
    exportCsv(
      `background-verification-${dayjs().format("YYYY-MM-DD")}.csv`,
      [
        "Employee ID",
        "Name",
        "Department",
        "BGV Status",
        "Agency",
        "Requested",
        "Completed",
        "Remark",
      ],
      rows.map((r) => [
        r.employee.emp_code,
        r.employee.name,
        r.employee.department?.name ?? "",
        BGV_STATUS[r.status]?.label ?? r.status,
        r.record?.agency ?? "",
        r.record?.requested_on ?? "",
        r.record?.completed_on ?? "",
        r.record?.remark ?? "",
      ]),
    );
  };

  const onClear = (row: BgvRow) => {
    modal.confirm({
      title: "Delete this BGV record?",
      content: `The row for ${row.employee.name} stays, but the status goes back to Not Started.`,
      okText: "Delete",
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await clearBgv.mutateAsync(row.employee.id);
          message.success("Record deleted.");
        } catch (err) {
          message.error(errorText(err));
        }
      },
    });
  };

  const columns: ColumnsType<BgvRow> = [
    employeeColumn(220) as ColumnsType<BgvRow>[number],
    {
      title: "Designation",
      key: "designation",
      width: 200,
      render: (_v, row) => (
        <TwoLine
          title={row.employee.designation || NOT_SET}
          sub={row.employee.department?.name ?? null}
        />
      ),
    },
    {
      title: "BGV Status",
      dataIndex: "status",
      width: 150,
      filters: Object.entries(BGV_STATUS).map(([value, s]) => ({
        text: s.label,
        value,
      })),
      onFilter: (value, row) => row.status === value,
      render: (v: string) => {
        const s = BGV_STATUS[v] ?? { label: v, tone: "grey" as Tone };
        return <ManagementChip tone={s.tone}>{s.label}</ManagementChip>;
      },
    },
    {
      title: "Agency",
      key: "agency",
      width: 180,
      render: (_v, row) => row.record?.agency || NOT_SET,
    },
    {
      title: "Requested",
      key: "requested",
      width: 150,
      render: (_v, row) => dateText(row.record?.requested_on),
    },
    {
      title: "Completed",
      key: "completed",
      width: 150,
      render: (_v, row) => dateText(row.record?.completed_on),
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
              { key: "edit", label: "Update" },
              ...(row.record
                ? [
                    { type: "divider" as const },
                    { key: "clear", label: "Delete record", danger: true },
                  ]
                : []),
            ],
            onClick: ({ key }) =>
              key === "clear" ? onClear(row) : setEditing(row),
          }}
        >
          <Button type="text" icon={<MIcon name="more_vert" size={18} />} />
        </Dropdown>
      ),
    },
  ];

  return (
    <>
      <div
        style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 16 }}
      >
        <StatTile
          icon="verified"
          tint={c.green}
          tintSoft={c.greenSoft}
          value={counts.verified ?? 0}
          label="Verified"
          active={status === "verified"}
          onClick={() => setStatus(status === "verified" ? "all" : "verified")}
        />
        <StatTile
          icon="schedule"
          tint={c.amber}
          tintSoft={c.amberSoft}
          value={counts["in-progress"] ?? 0}
          label="In Progress"
          active={status === "in-progress"}
          onClick={() =>
            setStatus(status === "in-progress" ? "all" : "in-progress")
          }
        />
        <StatTile
          icon="report"
          tint={c.red}
          tintSoft={c.redSoft}
          value={counts.flagged ?? 0}
          label="Flagged"
          active={status === "flagged"}
          onClick={() => setStatus(status === "flagged" ? "all" : "flagged")}
        />
        <StatTile
          icon="group"
          tint={c.indigo}
          tintSoft={c.indigoSoft}
          value={counts["not-started"] ?? 0}
          label="Not Started"
          active={status === "not-started"}
          onClick={() =>
            setStatus(status === "not-started" ? "all" : "not-started")
          }
        />
      </div>

      <ManagementCard
        title="Background Verification"
        subtitle={`${rows.length} of ${all.length} employees`}
        count={rows.length}
        actions={
          <Toolbar
            query={query}
            onQuery={setQuery}
            status={status}
            onStatus={setStatus}
            options={Object.entries(BGV_STATUS).map(([value, s]) => ({
              value,
              label: s.label,
            }))}
            onExport={onExport}
          />
        }
      >
        <Table
          rowKey="key"
          size="middle"
          loading={isLoading}
          columns={columns}
          dataSource={rows}
          scroll={{ x: 1140 }}
          pagination={MANAGEMENT_PAGINATION}
          locale={{
            emptyText: <NoDataFound label="No employees match this filter" />,
          }}
        />
      </ManagementCard>

      {editing ? (
        <BgvModal
          key={editing.key}
          row={editing}
          busy={saveBgv.isPending}
          onClose={() => setEditing(null)}
          onSave={async (values) => {
            try {
              await saveBgv.mutateAsync({
                employee_id: editing.employee.id,
                ...values,
              });
              message.success("BGV update ho gaya");
              setEditing(null);
            } catch (err) {
              message.error(errorText(err));
            }
          }}
        />
      ) : null}
    </>
  );
}

type BgvValues = {
  status: string;
  agency?: string;
  requested_on?: dayjs.Dayjs | null;
  completed_on?: dayjs.Dayjs | null;
  remark?: string;
};

function BgvModal({
  row,
  busy,
  onSave,
  onClose,
}: {
  row: BgvRow;
  busy: boolean;
  onSave: (values: {
    status: string;
    agency: string;
    requested_on: string | null;
    completed_on: string | null;
    remark: string;
  }) => void;
  onClose: () => void;
}) {
  const [form] = Form.useForm<BgvValues>();
  const r = row.record;
  return (
    <Modal
      open
      title="Background Verification"
      okText="Save"
      confirmLoading={busy}
      onCancel={onClose}
      onOk={() => form.submit()}
      destroyOnHidden
    >
      <p style={{ marginTop: 0, opacity: 0.7 }}>
        {row.employee.name} · {row.employee.emp_code}
      </p>
      <Form
        form={form}
        layout="vertical"
        initialValues={{
          status: row.status,
          agency: r?.agency ?? "",
          requested_on: r?.requested_on ? dayjs(r.requested_on) : null,
          completed_on: r?.completed_on ? dayjs(r.completed_on) : null,
          remark: r?.remark ?? "",
        }}
        onFinish={(v) =>
          onSave({
            status: v.status,
            agency: v.agency?.trim() ?? "",
            requested_on: v.requested_on
              ? v.requested_on.format("YYYY-MM-DD")
              : null,
            completed_on: v.completed_on
              ? v.completed_on.format("YYYY-MM-DD")
              : null,
            remark: v.remark?.trim() ?? "",
          })
        }
      >
        <Form.Item
          name="status"
          label="Status"
          rules={[{ required: true, message: "Pick a status." }]}
        >
          <Select
            options={Object.entries(BGV_STATUS).map(([value, s]) => ({
              value,
              label: s.label,
            }))}
          />
        </Form.Item>
        <Form.Item name="agency" label="Verification agency">
          <Input placeholder="Which agency ran it" />
        </Form.Item>
        <Form.Item name="requested_on" label="Requested on">
          <DatePicker style={{ width: "100%" }} format="DD MMM YYYY" />
        </Form.Item>
        <Form.Item name="completed_on" label="Completed on">
          <DatePicker style={{ width: "100%" }} format="DD MMM YYYY" />
        </Form.Item>
        <Form.Item name="remark" label="Remark">
          <Input.TextArea
            rows={2}
            maxLength={300}
            placeholder="What came back, what is still pending"
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}

/* ================================================================== */
/* Probation                                                           */
/* ================================================================== */

const PROBATION_STATUS: Record<string, { label: string; tone: Tone }> = {
  ongoing: { label: "On Probation", tone: "amber" },
  confirmed: { label: "Confirmed", tone: "green" },
  extended: { label: "Extended", tone: "red" },
};

/**
 * Jiska record hi nahi hai, uska kya status maana jaye.
 *
 * "Confirmed" — kyunki jiske liye kisi ne probation likha hi nahi, wo
 * probation par hai nahi. Table ka apna default 'ongoing' hai, par wo tab
 * lagta hai jab row banti hai; yahan row hai hi nahi.
 */
const PROBATION_DEFAULT_STATUS = "confirmed";
const PROBATION_DEFAULT_MONTHS = 3;

type ProbationRow = {
  key: string;
  employee: ManagementEmployeeWithRefs;
  record: ManagementProbation | null;
  status: string;
  months: number;
  startDate: string | null;
  endsOn: string | null;
  daysLeft: number | null;
};

export function ManagementProbationScreen() {
  const c = useManagementColors();
  const { message, modal } = App.useApp();

  const { data: employees, isLoading } = useManagementEmployees();
  const { data: records } = useManagementProbation();
  const saveProbation = useSaveManagementProbation();
  const clearProbation = useClearManagementProbation();
  const updateEmployee = useUpdateManagementEmployee();

  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [editing, setEditing] = useState<ProbationRow | null>(null);

  const today = dayjs().format("YYYY-MM-DD");

  const byEmployee = useMemo(() => {
    const map = new Map<string, ManagementProbation>();
    for (const r of records ?? []) map.set(r.employee_id, r);
    return map;
  }, [records]);

  const all: ProbationRow[] = useMemo(
    () =>
      (employees ?? [])
        .filter((e) => !e.is_placeholder)
        .map((employee) => {
          const record = byEmployee.get(employee.id) ?? null;
          const months = record?.months ?? PROBATION_DEFAULT_MONTHS;
          // Record ki apni start date pehle, warna employee ka DOJ.
          const startDate = record?.start_date ?? employee.doj ?? null;
          const { endsOn, daysLeft } = probationWindow(startDate, months, today);
          return {
            key: employee.id,
            employee,
            record,
            status: record?.status ?? PROBATION_DEFAULT_STATUS,
            months,
            startDate,
            endsOn,
            daysLeft,
          };
        }),
    [employees, byEmployee, today],
  );

  const counts = useMemo(() => countByStatus(all, (r) => r.status), [all]);

  const rows = useMemo(
    () =>
      all.filter(
        (r) =>
          (status === "all" || r.status === status) &&
          matchesQuery(r.employee, query),
      ),
    [all, status, query],
  );

  const missingDoj = useMemo(
    () => all.filter((r) => !r.startDate).length,
    [all],
  );

  const onExport = () => {
    exportCsv(
      `probation-${dayjs().format("YYYY-MM-DD")}.csv`,
      [
        "Employee ID",
        "Name",
        "DOJ",
        "Months",
        "Ends on",
        "Status",
        "Remark",
      ],
      rows.map((r) => [
        r.employee.emp_code,
        r.employee.name,
        r.startDate ?? "",
        r.months,
        r.endsOn ?? "",
        PROBATION_STATUS[r.status]?.label ?? r.status,
        r.record?.remark ?? "",
      ]),
    );
  };

  const onClear = (row: ProbationRow) => {
    modal.confirm({
      title: "Delete this probation record?",
      content: `The row for ${row.employee.name} stays, but the period goes back to ${PROBATION_DEFAULT_MONTHS} months and the status to Confirmed. The date of joining on the employee record is left as it is.`,
      okText: "Delete",
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await clearProbation.mutateAsync(row.employee.id);
          message.success("Record deleted.");
        } catch (err) {
          message.error(errorText(err));
        }
      },
    });
  };

  const columns: ColumnsType<ProbationRow> = [
    employeeColumn(220) as ColumnsType<ProbationRow>[number],
    {
      title: "Date of joining",
      key: "doj",
      width: 160,
      sorter: (a, b) => (a.startDate ?? "").localeCompare(b.startDate ?? ""),
      render: (_v, row) => dateText(row.startDate),
    },
    {
      title: "Period",
      dataIndex: "months",
      width: 110,
      align: "center",
      sorter: (a, b) => a.months - b.months,
      render: (v: number) => `${v} months`,
    },
    {
      title: "Ends on",
      key: "endsOn",
      width: 180,
      sorter: (a, b) => (a.endsOn ?? "").localeCompare(b.endsOn ?? ""),
      render: (_v, row) =>
        row.endsOn ? (
          <div
            style={{ display: "flex", flexDirection: "column", lineHeight: 1.3 }}
          >
            <span>{dateText(row.endsOn)}</span>
            {row.status === "ongoing" && row.daysLeft !== null ? (
              <span
                style={{
                  fontSize: 11.5,
                  color: row.daysLeft > 0 ? c.amber : c.red,
                }}
              >
                {row.daysLeft > 0
                  ? `${row.daysLeft} days left`
                  : row.daysLeft === 0
                    ? "Ends today"
                    : `Ended ${Math.abs(row.daysLeft)} days ago`}
              </span>
            ) : null}
          </div>
        ) : (
          <Tooltip title="This employee has no date of joining, so there is no end date to work out.">
            <span style={{ color: c.textTertiary }}>Needs a date of joining</span>
          </Tooltip>
        ),
    },
    {
      title: "Status",
      dataIndex: "status",
      width: 150,
      filters: Object.entries(PROBATION_STATUS).map(([value, s]) => ({
        text: s.label,
        value,
      })),
      onFilter: (value, row) => row.status === value,
      render: (v: string) => {
        const s = PROBATION_STATUS[v] ?? { label: v, tone: "grey" as Tone };
        return <ManagementChip tone={s.tone}>{s.label}</ManagementChip>;
      },
    },
    {
      title: "Remark",
      key: "remark",
      width: 220,
      render: (_v, row) => row.record?.remark || NOT_SET,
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
              { key: "edit", label: "Update" },
              ...(row.record
                ? [
                    { type: "divider" as const },
                    { key: "clear", label: "Delete record", danger: true },
                  ]
                : []),
            ],
            onClick: ({ key }) =>
              key === "clear" ? onClear(row) : setEditing(row),
          }}
        >
          <Button type="text" icon={<MIcon name="more_vert" size={18} />} />
        </Dropdown>
      ),
    },
  ];

  return (
    <>
      <div
        style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 16 }}
      >
        <StatTile
          icon="verified"
          tint={c.green}
          tintSoft={c.greenSoft}
          value={counts.confirmed ?? 0}
          label="Confirmed"
          active={status === "confirmed"}
          onClick={() =>
            setStatus(status === "confirmed" ? "all" : "confirmed")
          }
        />
        <StatTile
          icon="schedule"
          tint={c.amber}
          tintSoft={c.amberSoft}
          value={counts.ongoing ?? 0}
          label="On Probation"
          active={status === "ongoing"}
          onClick={() => setStatus(status === "ongoing" ? "all" : "ongoing")}
        />
        <StatTile
          icon="report"
          tint={c.red}
          tintSoft={c.redSoft}
          value={counts.extended ?? 0}
          label="Extended"
          active={status === "extended"}
          onClick={() => setStatus(status === "extended" ? "all" : "extended")}
        />
      </div>

      <ManagementCard
        title="Probation"
        subtitle={`${rows.length} of ${all.length} employees`}
        count={rows.length}
        note={
          <>
            A probation end date comes from <b>date of joining + period</b>.{" "}
            {missingDoj > 0
              ? `${missingDoj} employees have no date of joining — add it on the employee record, or here with "Update".`
              : "Every employee has a date of joining."}
          </>
        }
        actions={
          <Toolbar
            query={query}
            onQuery={setQuery}
            status={status}
            onStatus={setStatus}
            options={Object.entries(PROBATION_STATUS).map(([value, s]) => ({
              value,
              label: s.label,
            }))}
            onExport={onExport}
          />
        }
      >
        <Table
          rowKey="key"
          size="middle"
          loading={isLoading}
          columns={columns}
          dataSource={rows}
          scroll={{ x: 1130 }}
          pagination={MANAGEMENT_PAGINATION}
          locale={{
            emptyText: <NoDataFound label="No employees match this filter" />,
          }}
        />
      </ManagementCard>

      {editing ? (
        <ProbationModal
          key={editing.key}
          row={editing}
          busy={saveProbation.isPending || updateEmployee.isPending}
          onClose={() => setEditing(null)}
          onSave={async (values) => {
            try {
              await saveProbation.mutateAsync({
                employee_id: editing.employee.id,
                months: values.months,
                start_date: values.start_date,
                status: values.status,
                remark: values.remark,
              });
              // Source app ki tarah: yahan daali hui DOJ employee record me
              // bhi chali jaati hai, warna do jagah do tareekhein pad jaayein
              // aur attendance kisi teesri tareekh se chale.
              if (
                values.start_date &&
                values.start_date !== editing.employee.doj
              ) {
                await updateEmployee.mutateAsync({
                  id: editing.employee.id,
                  patch: { doj: values.start_date },
                });
              }
              message.success("Probation update ho gaya");
              setEditing(null);
            } catch (err) {
              message.error(errorText(err));
            }
          }}
        />
      ) : null}
    </>
  );
}

type ProbationValues = {
  start_date?: dayjs.Dayjs | null;
  months: number;
  status: string;
  remark?: string;
};

function ProbationModal({
  row,
  busy,
  onSave,
  onClose,
}: {
  row: ProbationRow;
  busy: boolean;
  onSave: (values: {
    start_date: string | null;
    months: number;
    status: string;
    remark: string;
  }) => void;
  onClose: () => void;
}) {
  const c = useManagementColors();
  const [form] = Form.useForm<ProbationValues>();
  const start = Form.useWatch("start_date", form);
  const months = Form.useWatch("months", form);

  /** Form me jo abhi bhara hai, uske hisaab se end date — live. */
  const preview = probationWindow(
    start ? start.format("YYYY-MM-DD") : null,
    typeof months === "number" ? months : PROBATION_DEFAULT_MONTHS,
    dayjs().format("YYYY-MM-DD"),
  );

  return (
    <Modal
      open
      title="Probation"
      okText="Save"
      confirmLoading={busy}
      onCancel={onClose}
      onOk={() => form.submit()}
      destroyOnHidden
    >
      <p style={{ marginTop: 0, opacity: 0.7 }}>
        {row.employee.name} · {row.employee.emp_code}
      </p>
      <Form
        form={form}
        layout="vertical"
        initialValues={{
          start_date: row.startDate ? dayjs(row.startDate) : null,
          months: row.months,
          status: row.status,
          remark: row.record?.remark ?? "",
        }}
        onFinish={(v) =>
          onSave({
            start_date: v.start_date ? v.start_date.format("YYYY-MM-DD") : null,
            months: Number(v.months),
            status: v.status,
            remark: v.remark?.trim() ?? "",
          })
        }
      >
        <Form.Item
          name="start_date"
          label="Start date (DOJ)"
          extra="The date you put here also becomes the date of joining on the employee record."
        >
          <DatePicker style={{ width: "100%" }} format="DD MMM YYYY" />
        </Form.Item>
        <Form.Item
          name="months"
          label="Probation period (months)"
          rules={[{ required: true, message: "Give the period." }]}
        >
          <InputNumber min={0} max={60} step={1} style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item
          name="status"
          label="Status"
          rules={[{ required: true, message: "Pick a status." }]}
        >
          <Select
            options={Object.entries(PROBATION_STATUS).map(([value, s]) => ({
              value,
              label: s.label,
            }))}
          />
        </Form.Item>
        <Form.Item name="remark" label="Remark">
          <Input.TextArea
            rows={2}
            maxLength={300}
            placeholder="Why it was extended, or a note on confirming"
          />
        </Form.Item>
      </Form>

      <div
        style={{
          borderTop: `1px solid ${c.hair}`,
          paddingTop: 12,
          display: "flex",
          justifyContent: "space-between",
          color: c.textSecondary,
          fontSize: 12.5,
        }}
      >
        <span>Is hisaab se probation khatam hogi</span>
        <span style={{ color: c.text }}>
          {preview.endsOn ? dateText(preview.endsOn) : "Needs a date of joining"}
        </span>
      </div>
    </Modal>
  );
}
