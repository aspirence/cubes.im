"use client";

/**
 * Settlements: Loan & Advance, Arrears and Gratuity.
 *
 * Three screens asking the same three questions about three kinds of money
 * sitting between an employer and an employee — what went on the books, how
 * much of it has moved, and what is still owed. Each lists one row per person
 * rather than one per entry, because a settlement screen is opened to answer
 * "what do we owe Shiwangi", not "what happened on the fourth"; the entries
 * are a click away for whoever needs to prove the figure.
 *
 * Arrears and Gratuity are the same ledger with a different noun, so they are
 * one component told which noun it is. Loans are not: a loan is recovered in
 * instalments, so its middle column is a sum of recoveries rather than a
 * settled flag, and it keeps its own screen.
 */

import { useMemo, useState } from "react";
import {
  App,
  Button,
  DatePicker,
  Drawer,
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
  useCreateManagementArrear,
  useCreateManagementGratuity,
  useCreateManagementLoan,
  useCreateManagementLoanDebit,
  useDeleteManagementArrear,
  useDeleteManagementGratuity,
  useDeleteManagementLoan,
  useDeleteManagementLoanDebit,
  useManagementArrears,
  useManagementGratuity,
  useManagementLoanDebits,
  useManagementLoans,
  useUpdateManagementArrear,
  useUpdateManagementGratuity,
  useUpdateManagementLoan,
} from "./use-management-payroll";
import { useManagementEmployees } from "./use-management-employees";
import type { ManagementEmployeeWithRefs, ManagementLoan } from "./types";
import {
  debitsByLoan,
  groupByEmployee,
  loanLeft,
  loanTotals,
  settlementTotals,
} from "./settlements-math";
import type { SettlementEntry } from "./settlements-math";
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
/* Shared bits                                                         */
/* ------------------------------------------------------------------ */

/** `₹ 1,24,500`. Whole rupees — paise in a settlement invite disputes. */
function rupees(n: number | string | null | undefined): string {
  const v = Number(n ?? 0);
  if (!Number.isFinite(v)) return "-";
  return `₹ ${Math.round(v).toLocaleString("en-IN")}`;
}

/** `13 Feb 2026`, the way every date in this module reads. */
function onDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = dayjs(iso);
  return d.isValid() ? d.format("DD MMM YYYY") : "-";
}

/** `Feb 2026`, for the month an arrear belongs to. */
function onMonth(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = dayjs(iso);
  return d.isValid() ? d.format("MMM YYYY") : "-";
}

/** Name over code, the two-line cell the rest of the module uses. */
function PersonCell({ employee }: { employee: ManagementEmployeeWithRefs }) {
  const c = useManagementColors();
  return (
    <div style={{ display: "flex", flexDirection: "column", lineHeight: 1.3 }}>
      <span style={{ color: c.text }}>{employee.name}</span>
      <span style={{ color: c.textTertiary, fontSize: 12 }}>
        {employee.emp_code}
        {employee.designation ? ` · ${employee.designation}` : ""}
      </span>
    </div>
  );
}

/** Right-aligned money, dimmed at zero so a column of them stays readable. */
function Money({ value, strong }: { value: number; strong?: boolean }) {
  const c = useManagementColors();
  if (!value) return <span style={{ color: c.textTertiary }}>{rupees(0)}</span>;
  return (
    <span style={{ color: c.text, fontWeight: strong ? 600 : 400 }}>
      {rupees(value)}
    </span>
  );
}

/** The employee filter every one of these three tables carries. */
function employeeFilter<T extends { employee: ManagementEmployeeWithRefs }>(
  rows: T[],
) {
  return {
    filters: rows.map((r) => ({
      text: `${r.employee.name} (${r.employee.emp_code})`,
      value: r.employee.id,
    })),
    filterSearch: true,
    onFilter: (value: boolean | React.Key, row: T) =>
      row.employee.id === value,
  };
}

/** One line of a log drawer: what moved, for whom, when. */
function LogLine({
  when,
  who,
  what,
  amount,
  tone,
}: {
  when: string;
  who: string;
  what: string;
  amount: number;
  tone: "in" | "out";
}) {
  const c = useManagementColors();
  return (
    <div
      style={{
        display: "flex",
        alignItems: "baseline",
        gap: 10,
        padding: "10px 2px",
        borderBottom: `1px solid ${c.hair}`,
      }}
    >
      <span
        style={{
          color: c.textTertiary,
          fontSize: 12,
          width: 92,
          flex: "none",
        }}
      >
        {onDate(when)}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ color: c.text }}>{who}</span>
        <span style={{ color: c.textTertiary, fontSize: 12.5 }}> — {what}</span>
      </span>
      <span
        style={{
          color: tone === "out" ? c.green : c.text,
          fontWeight: 600,
          whiteSpace: "nowrap",
        }}
      >
        {tone === "out" ? "−" : "+"}
        {rupees(amount)}
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Arrears and Gratuity: one ledger, two nouns                         */
/* ------------------------------------------------------------------ */

/** @see SettlementEntry — the shape, and why the two tables share it. */
type Entry = SettlementEntry;

type LedgerCopy = {
  title: string;
  /** "Arrear" / "Gratuity", as it reads inside a button. */
  noun: string;
  subtitle: string;
  addedHead: string;
  paidHead: string;
  outstandingHead: string;
  /** The date column's heading and the form label above it. */
  dateHead: string;
  dateLabel: string;
  /** A month means a month: an arrear for "14 Feb" is an arrear for nothing. */
  month: boolean;
  countNoun: string;
};

type LedgerRow = {
  employee: ManagementEmployeeWithRefs;
  entries: Entry[];
  added: number;
  paid: number;
  outstanding: number;
};

/** Everything the shared screen needs that the two tables do differently. */
type LedgerApi = {
  entries: Entry[];
  isLoading: boolean;
  busy: boolean;
  add: (v: {
    employee_id: string;
    amount: number;
    on: string;
    note: string;
  }) => Promise<unknown>;
  settle: (id: string, paidOn: string | null) => Promise<unknown>;
  remove: (id: string) => Promise<unknown>;
};

function LedgerScreen({
  copy,
  api,
}: {
  copy: LedgerCopy;
  api: LedgerApi;
}) {
  const c = useManagementColors();
  const { message, modal } = App.useApp();
  const { data: employees } = useManagementEmployees();

  const [adding, setAdding] = useState(false);
  const [paying, setPaying] = useState(false);
  const [logs, setLogs] = useState(false);
  const [openFor, setOpenFor] = useState<string | null>(null);

  const employeeById = useMemo(
    () => new Map((employees ?? []).map((e) => [e.id, e])),
    [employees],
  );

  /**
   * One row per person who has something on the books.
   *
   * Everybody else is left off rather than shown as a row of zeros: a list of
   * two hundred people with nothing owed hides the four who are owed money.
   */
  const rows = useMemo(() => {
    const out: LedgerRow[] = [];
    for (const [employeeId, entries] of groupByEmployee(api.entries)) {
      const employee = employeeById.get(employeeId);
      if (!employee) continue;
      out.push({
        employee,
        entries: [...entries].sort((a, b) => b.on.localeCompare(a.on)),
        ...settlementTotals(entries),
      });
    }
    return out.sort((a, b) => a.employee.name.localeCompare(b.employee.name));
  }, [api.entries, employeeById]);

  const pending = useMemo(
    () => api.entries.filter((e) => e.status !== "paid"),
    [api.entries],
  );

  const openRow = rows.find((r) => r.employee.id === openFor) ?? null;

  const onRemove = (entry: Entry) => {
    const who = employeeById.get(entry.employee_id)?.name ?? "this employee";
    modal.confirm({
      title: `Delete this ${copy.noun.toLowerCase()} entry?`,
      content: `${rupees(entry.amount)} for ${who}${
        entry.status === "paid"
          ? ". It is already marked paid, so the money has left — deleting the entry does not bring it back, it only stops it being accounted for."
          : "."
      }`,
      okText: "Delete",
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await api.remove(entry.id);
          message.success("Entry deleted.");
        } catch (err) {
          message.error(errorText(err));
        }
      },
    });
  };

  const onSettle = async (entry: Entry, paidOn: string | null) => {
    try {
      await api.settle(entry.id, paidOn);
      message.success(paidOn ? "Marked paid." : "Moved back to pending.");
    } catch (err) {
      message.error(errorText(err));
    }
  };

  const columns: ColumnsType<LedgerRow> = [
    {
      title: "Employee",
      key: "employee",
      width: 220,
      fixed: "left",
      sorter: (a, b) => a.employee.name.localeCompare(b.employee.name),
      ...employeeFilter(rows),
      render: (_v, row) => <PersonCell employee={row.employee} />,
    },
    {
      title: copy.addedHead,
      key: "added",
      width: 150,
      align: "right",
      sorter: (a, b) => a.added - b.added,
      render: (_v, row) => <Money value={row.added} />,
    },
    {
      title: copy.paidHead,
      key: "paid",
      width: 140,
      align: "right",
      sorter: (a, b) => a.paid - b.paid,
      render: (_v, row) => <Money value={row.paid} />,
    },
    {
      title: copy.outstandingHead,
      key: "outstanding",
      width: 170,
      align: "right",
      sorter: (a, b) => a.outstanding - b.outstanding,
      render: (_v, row) =>
        row.outstanding > 0 ? (
          <span style={{ color: c.amber, fontWeight: 600 }}>
            {rupees(row.outstanding)}
          </span>
        ) : (
          <span style={{ color: c.textTertiary }}>{rupees(0)}</span>
        ),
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
              {
                key: "entries",
                label: `View ${row.entries.length} ${
                  row.entries.length === 1 ? "entry" : "entries"
                }`,
              },
            ],
            onClick: () => setOpenFor(row.employee.id),
          }}
        >
          <Button type="text" icon={<MIcon name="more_vert" size={18} />} />
        </Dropdown>
      ),
    },
  ];

  return (
    <>
      <ManagementCard
        title={copy.title}
        count={rows.length}
        subtitle={copy.subtitle}
        actions={
          <>
            <Button onClick={() => setLogs(true)}>View Logs</Button>
            <Button onClick={() => setAdding(true)}>Add {copy.noun}</Button>
            <Button
              type="primary"
              disabled={pending.length === 0}
              onClick={() => setPaying(true)}
            >
              Pay {copy.noun}
            </Button>
          </>
        }
        note={
          pending.length > 0 ? (
            <span style={{ color: c.textTertiary }}>
              {pending.length} {pending.length === 1 ? "entry is" : "entries are"}{" "}
              still to be paid, {rupees(
                pending.reduce((s, e) => s + Number(e.amount), 0),
              )}{" "}
              in all.
            </span>
          ) : null
        }
      >
        <Table
          rowKey={(row) => row.employee.id}
          size="middle"
          loading={api.isLoading}
          columns={columns}
          dataSource={rows}
          scroll={{ x: 870 }}
          pagination={MANAGEMENT_PAGINATION}
          locale={{
            emptyText: (
              <NoDataFound
                label={`Nothing on the books — use "Add ${copy.noun}" to record one`}
              />
            ),
          }}
        />
      </ManagementCard>

      {adding ? (
        <AddEntryModal
          copy={copy}
          employees={employees ?? []}
          busy={api.busy}
          onClose={() => setAdding(false)}
          onSubmit={async (values) => {
            try {
              await api.add(values);
              message.success(`${copy.noun} added.`);
              setAdding(false);
            } catch (err) {
              message.error(errorText(err));
            }
          }}
        />
      ) : null}

      {paying ? (
        <PayEntriesModal
          copy={copy}
          pending={pending}
          employeeById={employeeById}
          busy={api.busy}
          onClose={() => setPaying(false)}
          onSubmit={async (ids, paidOn) => {
            try {
              for (const id of ids) await api.settle(id, paidOn);
              message.success(
                `${ids.length} ${ids.length === 1 ? "entry" : "entries"} marked paid.`,
              );
              setPaying(false);
            } catch (err) {
              message.error(errorText(err));
            }
          }}
        />
      ) : null}

      <Drawer
        open={Boolean(openRow)}
        width={520}
        onClose={() => setOpenFor(null)}
        destroyOnHidden
        title={
          openRow
            ? `${openRow.employee.name} · ${openRow.employee.emp_code} — ${copy.title.toLowerCase()}`
            : ""
        }
      >
        {openRow ? (
          <>
            <div
              style={{
                display: "flex",
                gap: 16,
                paddingBottom: 12,
                marginBottom: 8,
                borderBottom: `1px solid ${c.hair}`,
              }}
            >
              <Figure label={copy.addedHead} value={openRow.added} />
              <Figure label={copy.paidHead} value={openRow.paid} />
              <Figure
                label={copy.outstandingHead}
                value={openRow.outstanding}
                tone={openRow.outstanding > 0 ? c.amber : undefined}
              />
            </div>
            {openRow.entries.map((entry) => (
              <div
                key={entry.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "10px 2px",
                  borderBottom: `1px solid ${c.hair}`,
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ color: c.text, fontWeight: 600 }}>
                    {rupees(entry.amount)}
                    <span
                      style={{
                        color: c.textTertiary,
                        fontWeight: 400,
                        fontSize: 12.5,
                      }}
                    >
                      {" "}
                      · {copy.dateHead} {copy.month ? onMonth(entry.on) : onDate(entry.on)}
                    </span>
                  </div>
                  <div style={{ color: c.textTertiary, fontSize: 12.5 }}>
                    {entry.status === "paid"
                      ? `Paid ${onDate(entry.paid_on)}`
                      : "Pending"}
                    {entry.note ? ` · ${entry.note}` : ""}
                  </div>
                </div>
                {entry.status === "paid" ? (
                  <ManagementChip>Paid</ManagementChip>
                ) : (
                  <Button
                    size="small"
                    onClick={() =>
                      onSettle(entry, dayjs().format("YYYY-MM-DD"))
                    }
                  >
                    Mark paid
                  </Button>
                )}
                <Dropdown
                  trigger={["click"]}
                  menu={{
                    items: [
                      entry.status === "paid"
                        ? { key: "unpay", label: "Move back to pending" }
                        : null,
                      { key: "delete", label: "Delete", danger: true },
                    ].filter(Boolean) as { key: string; label: string }[],
                    onClick: ({ key }) =>
                      key === "delete"
                        ? onRemove(entry)
                        : onSettle(entry, null),
                  }}
                >
                  <Button
                    type="text"
                    size="small"
                    icon={<MIcon name="more_vert" size={16} />}
                  />
                </Dropdown>
              </div>
            ))}
          </>
        ) : null}
      </Drawer>

      <Drawer
        open={logs}
        width={520}
        onClose={() => setLogs(false)}
        destroyOnHidden
        title={`${copy.title} — log`}
      >
        <LedgerLogs
          copy={copy}
          entries={api.entries}
          employeeById={employeeById}
        />
      </Drawer>
    </>
  );
}

/** A figure with its name under it, for the head of a drawer. */
function Figure({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: string;
}) {
  const c = useManagementColors();
  return (
    <div>
      <div style={{ color: tone ?? c.text, fontWeight: 600, fontSize: 16 }}>
        {rupees(value)}
      </div>
      <div style={{ color: c.textTertiary, fontSize: 12 }}>{label}</div>
    </div>
  );
}

/**
 * Every movement, newest first.
 *
 * An entry shows up twice when it has been paid — once as money owed and once
 * as money gone — because those are two different days and a log that collapses
 * them cannot answer "when did she actually get it".
 */
function LedgerLogs({
  copy,
  entries,
  employeeById,
}: {
  copy: LedgerCopy;
  entries: Entry[];
  employeeById: Map<string, ManagementEmployeeWithRefs>;
}) {
  const lines = useMemo(() => {
    const out: {
      key: string;
      when: string;
      who: string;
      what: string;
      amount: number;
      tone: "in" | "out";
    }[] = [];
    for (const e of entries) {
      const who = employeeById.get(e.employee_id)?.name ?? "Unknown employee";
      out.push({
        key: `${e.id}-add`,
        when: e.created_at,
        who,
        what: `${copy.noun} recorded for ${
          copy.month ? onMonth(e.on) : onDate(e.on)
        }${e.note ? ` · ${e.note}` : ""}`,
        amount: Number(e.amount),
        tone: "in",
      });
      if (e.status === "paid" && e.paid_on) {
        out.push({
          key: `${e.id}-pay`,
          when: e.paid_on,
          who,
          what: "Paid out",
          amount: Number(e.amount),
          tone: "out",
        });
      }
    }
    return out.sort((a, b) => b.when.localeCompare(a.when));
  }, [entries, employeeById, copy]);

  if (lines.length === 0) return <NoDataFound label="Nothing has moved yet" />;
  return (
    <>
      {lines.map(({ key, ...line }) => (
        <LogLine key={key} {...line} />
      ))}
    </>
  );
}

type AddEntryValues = {
  employee_id: string;
  amount: number;
  on: dayjs.Dayjs;
  note?: string;
};

function AddEntryModal({
  copy,
  employees,
  busy,
  onSubmit,
  onClose,
}: {
  copy: LedgerCopy;
  employees: ManagementEmployeeWithRefs[];
  busy: boolean;
  onSubmit: (v: {
    employee_id: string;
    amount: number;
    on: string;
    note: string;
  }) => void;
  onClose: () => void;
}) {
  const [form] = Form.useForm<AddEntryValues>();
  return (
    <Modal
      open
      title={`Add ${copy.noun}`}
      okText={`Add ${copy.noun}`}
      confirmLoading={busy}
      onCancel={onClose}
      onOk={() => form.submit()}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={{ on: dayjs(), amount: null }}
        onFinish={(values) =>
          onSubmit({
            employee_id: values.employee_id,
            amount: Number(values.amount),
            // A month is stored as its first day: that is the only date in it
            // that means the month rather than a day inside it.
            on: (copy.month ? values.on.startOf("month") : values.on).format(
              "YYYY-MM-DD",
            ),
            note: values.note?.trim() ?? "",
          })
        }
      >
        <Form.Item
          name="employee_id"
          label="Employee"
          rules={[{ required: true, message: "Pick who this is for." }]}
        >
          <Select
            showSearch
            optionFilterProp="label"
            placeholder="Search by name or code"
            options={employees
              .filter((e) => e.active)
              .map((e) => ({
                value: e.id,
                label: `${e.name} (${e.emp_code})`,
              }))}
          />
        </Form.Item>
        <Form.Item
          name="amount"
          label="Amount (₹)"
          rules={[
            { required: true, message: "How much?" },
            {
              validator: (_r, v) =>
                Number(v) > 0
                  ? Promise.resolve()
                  : Promise.reject(new Error("An amount of zero is not an entry.")),
            },
          ]}
        >
          <InputNumber min={0} prefix="₹" style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item
          name="on"
          label={copy.dateLabel}
          rules={[{ required: true, message: "Which period?" }]}
        >
          <DatePicker
            style={{ width: "100%" }}
            picker={copy.month ? "month" : "date"}
            format={copy.month ? "MMM YYYY" : "DD MMM YYYY"}
          />
        </Form.Item>
        <Form.Item name="note" label="Note">
          <Input.TextArea
            rows={2}
            maxLength={200}
            placeholder="Why this is owed — the thing you will want to read next year"
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function PayEntriesModal({
  copy,
  pending,
  employeeById,
  busy,
  onSubmit,
  onClose,
}: {
  copy: LedgerCopy;
  pending: Entry[];
  employeeById: Map<string, ManagementEmployeeWithRefs>;
  busy: boolean;
  onSubmit: (ids: string[], paidOn: string) => void;
  onClose: () => void;
}) {
  const c = useManagementColors();
  const [picked, setPicked] = useState<string[]>([]);
  const [paidOn, setPaidOn] = useState<dayjs.Dayjs>(dayjs());

  const total = pending
    .filter((e) => picked.includes(e.id))
    .reduce((s, e) => s + Number(e.amount), 0);

  const columns: ColumnsType<Entry> = [
    {
      title: "Employee",
      key: "who",
      render: (_v, row) => {
        const e = employeeById.get(row.employee_id);
        return (
          <span style={{ color: c.text }}>
            {e?.name ?? "Unknown"}
            <span style={{ color: c.textTertiary, fontSize: 12 }}>
              {" "}
              {e?.emp_code ?? ""}
            </span>
          </span>
        );
      },
    },
    {
      title: copy.dateHead,
      key: "on",
      width: 120,
      render: (_v, row) => (copy.month ? onMonth(row.on) : onDate(row.on)),
    },
    {
      title: "Amount",
      key: "amount",
      width: 120,
      align: "right",
      render: (_v, row) => rupees(row.amount),
    },
  ];

  return (
    <Modal
      open
      width={680}
      title={`Pay ${copy.noun}`}
      okText={picked.length ? `Pay ${rupees(total)}` : "Pay"}
      okButtonProps={{ disabled: picked.length === 0 }}
      confirmLoading={busy}
      onCancel={onClose}
      onOk={() => onSubmit(picked, paidOn.format("YYYY-MM-DD"))}
      destroyOnHidden
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          marginBottom: 12,
        }}
      >
        <span style={{ color: c.textTertiary }}>Paid on</span>
        <DatePicker
          value={paidOn}
          allowClear={false}
          format="DD MMM YYYY"
          onChange={(v) => setPaidOn(v ?? dayjs())}
        />
        <span style={{ color: c.textTertiary, fontSize: 12.5 }}>
          The day the money left, not the day you are recording it.
        </span>
      </div>
      <Table
        rowKey="id"
        size="small"
        columns={columns}
        dataSource={pending}
        pagination={false}
        scroll={{ y: 320 }}
        rowSelection={{
          selectedRowKeys: picked,
          onChange: (keys) => setPicked(keys as string[]),
        }}
      />
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Arrears                                                             */
/* ------------------------------------------------------------------ */

const ARREARS_COPY: LedgerCopy = {
  title: "Arrears",
  noun: "Arrear",
  subtitle: "Pay owed for a month that has already been run",
  addedHead: "Arrears Added",
  paidHead: "Arrears Paid",
  outstandingHead: "Outstanding Arrears",
  dateHead: "For month",
  dateLabel: "For which month",
  month: true,
  countNoun: "arrear",
};

export function ManagementArrearsScreen() {
  const { data: arrears, isLoading } = useManagementArrears();
  const create = useCreateManagementArrear();
  const update = useUpdateManagementArrear();
  const remove = useDeleteManagementArrear();

  const entries = useMemo<Entry[]>(
    () =>
      (arrears ?? []).map((a) => ({
        id: a.id,
        employee_id: a.employee_id,
        amount: Number(a.amount),
        on: a.period_month,
        status: a.status,
        paid_on: a.paid_on,
        note: a.note,
        created_at: a.created_at,
      })),
    [arrears],
  );

  return (
    <LedgerScreen
      copy={ARREARS_COPY}
      api={{
        entries,
        isLoading,
        busy: create.isPending || update.isPending || remove.isPending,
        add: (v) =>
          create.mutateAsync({
            employee_id: v.employee_id,
            amount: v.amount,
            period_month: v.on,
            note: v.note,
            status: "pending",
          }),
        settle: (id, paidOn) =>
          update.mutateAsync({
            id,
            patch: { status: paidOn ? "paid" : "pending", paid_on: paidOn },
          }),
        remove: (id) => remove.mutateAsync(id),
      }}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Gratuity                                                            */
/* ------------------------------------------------------------------ */

const GRATUITY_COPY: LedgerCopy = {
  title: "Gratuity",
  noun: "Gratuity",
  subtitle: "What long service has earned, and what has been handed over",
  addedHead: "Gratuity Added",
  paidHead: "Gratuity Paid",
  outstandingHead: "Outstanding Gratuity",
  dateHead: "Worked out to",
  dateLabel: "Worked out to which date",
  month: false,
  countNoun: "gratuity entry",
};

export function ManagementGratuityScreen() {
  const { data: gratuity, isLoading } = useManagementGratuity();
  const create = useCreateManagementGratuity();
  const update = useUpdateManagementGratuity();
  const remove = useDeleteManagementGratuity();

  const entries = useMemo<Entry[]>(
    () =>
      (gratuity ?? []).map((g) => ({
        id: g.id,
        employee_id: g.employee_id,
        amount: Number(g.amount),
        on: g.as_of,
        status: g.status,
        paid_on: g.paid_on,
        note: g.note,
        created_at: g.created_at,
      })),
    [gratuity],
  );

  return (
    <LedgerScreen
      copy={GRATUITY_COPY}
      api={{
        entries,
        isLoading,
        busy: create.isPending || update.isPending || remove.isPending,
        add: (v) =>
          create.mutateAsync({
            employee_id: v.employee_id,
            amount: v.amount,
            as_of: v.on,
            note: v.note,
            status: "pending",
          }),
        settle: (id, paidOn) =>
          update.mutateAsync({
            id,
            patch: { status: paidOn ? "paid" : "pending", paid_on: paidOn },
          }),
        remove: (id) => remove.mutateAsync(id),
      }}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Loan & Advance                                                      */
/* ------------------------------------------------------------------ */

const LOAN_STATES = [
  { value: "active", label: "Active Loan/Advance" },
  { value: "closed", label: "Closed Loan/Advance" },
  { value: "all", label: "All Loan/Advance" },
];

const LOAN_COUNT_HINT =
  "How many loans and advances this person has in the state picked above. Someone with two running advances holds one row here, not two.";

type LoanRow = {
  employee: ManagementEmployeeWithRefs;
  loans: ManagementLoan[];
  total: number;
  debit: number;
  outstanding: number;
};

export function ManagementLoanAdvanceScreen() {
  const c = useManagementColors();
  const { message, modal } = App.useApp();

  const { data: loans, isLoading } = useManagementLoans();
  const { data: debits } = useManagementLoanDebits();
  const { data: employees } = useManagementEmployees();

  const createLoan = useCreateManagementLoan();
  const updateLoan = useUpdateManagementLoan();
  const deleteLoan = useDeleteManagementLoan();
  const createDebit = useCreateManagementLoanDebit();
  const deleteDebit = useDeleteManagementLoanDebit();

  const [state, setState] = useState("active");
  const [editing, setEditing] = useState<ManagementLoan | "new" | null>(null);
  const [recovering, setRecovering] = useState<ManagementLoan | null>(null);
  const [openFor, setOpenFor] = useState<string | null>(null);
  const [logs, setLogs] = useState(false);

  const employeeById = useMemo(
    () => new Map((employees ?? []).map((e) => [e.id, e])),
    [employees],
  );

  /** What has come back on each loan, from the recoveries themselves. */
  const debitOf = useMemo(() => debitsByLoan(debits ?? []), [debits]);

  const shown = useMemo(
    () =>
      (loans ?? []).filter((l) => state === "all" || l.status === state),
    [loans, state],
  );

  const rows = useMemo(() => {
    const out: LoanRow[] = [];
    for (const [employeeId, loans] of groupByEmployee(shown)) {
      const employee = employeeById.get(employeeId);
      if (!employee) continue;
      const { added, paid, outstanding } = loanTotals(loans, debitOf);
      out.push({
        employee,
        loans: [...loans].sort((a, b) =>
          (b.started_on ?? "").localeCompare(a.started_on ?? ""),
        ),
        total: added,
        debit: paid,
        outstanding,
      });
    }
    return out.sort((a, b) => a.employee.name.localeCompare(b.employee.name));
  }, [shown, employeeById, debitOf]);

  const openRow = rows.find((r) => r.employee.id === openFor) ?? null;

  const onSaveLoan = async (values: LoanValues) => {
    const payload = {
      employee_id: values.employee_id,
      kind: values.kind,
      amount: Number(values.amount),
      tenure_months: Number(values.tenure_months),
      emi: Number(values.emi ?? 0),
      started_on: values.started_on.format("YYYY-MM-DD"),
      note: values.note?.trim() ?? "",
    };
    try {
      if (editing && editing !== "new") {
        await updateLoan.mutateAsync({ id: editing.id, patch: payload });
        message.success("Loan updated.");
      } else {
        await createLoan.mutateAsync({ ...payload, status: "active" });
        message.success("Loan added.");
      }
      setEditing(null);
    } catch (err) {
      message.error(errorText(err));
    }
  };

  const onDeleteLoan = (loan: ManagementLoan) => {
    const back = debitOf.get(loan.id) ?? 0;
    modal.confirm({
      title: "Delete this loan?",
      content:
        back > 0
          ? `${rupees(back)} has already been recovered against it. Deleting the loan deletes those recoveries too, and the recovery history goes with them.`
          : "Nothing has been recovered against it yet.",
      okText: "Delete",
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteLoan.mutateAsync(loan.id);
          message.success("Loan deleted.");
        } catch (err) {
          message.error(errorText(err));
        }
      },
    });
  };

  const onToggleLoan = async (loan: ManagementLoan) => {
    const closing = loan.status === "active";
    try {
      await updateLoan.mutateAsync({
        id: loan.id,
        patch: {
          status: closing ? "closed" : "active",
          closed_on: closing ? dayjs().format("YYYY-MM-DD") : null,
        },
      });
      message.success(closing ? "Loan closed." : "Loan reopened.");
    } catch (err) {
      message.error(errorText(err));
    }
  };

  const columns: ColumnsType<LoanRow> = [
    {
      title: "Employee",
      key: "employee",
      width: 220,
      fixed: "left",
      sorter: (a, b) => a.employee.name.localeCompare(b.employee.name),
      ...employeeFilter(rows),
      render: (_v, row) => <PersonCell employee={row.employee} />,
    },
    {
      title: (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          Loan Count
          <Tooltip title={LOAN_COUNT_HINT}>
            <span style={{ display: "inline-flex", color: c.textTertiary }}>
              <MIcon name="help" size={13} />
            </span>
          </Tooltip>
        </span>
      ),
      key: "count",
      width: 120,
      align: "right",
      sorter: (a, b) => a.loans.length - b.loans.length,
      render: (_v, row) => (
        <button
          type="button"
          onClick={() => setOpenFor(row.employee.id)}
          style={{
            all: "unset",
            cursor: "pointer",
            color: c.blue,
            textDecoration: "underline",
          }}
        >
          {row.loans.length}
        </button>
      ),
    },
    {
      title: "Total Amount",
      key: "total",
      width: 140,
      align: "right",
      sorter: (a, b) => a.total - b.total,
      render: (_v, row) => <Money value={row.total} />,
    },
    {
      title: "Total Debit",
      key: "debit",
      width: 140,
      align: "right",
      sorter: (a, b) => a.debit - b.debit,
      render: (_v, row) => <Money value={row.debit} />,
    },
    {
      title: "Outstanding Amount",
      key: "outstanding",
      width: 170,
      align: "right",
      sorter: (a, b) => a.outstanding - b.outstanding,
      render: (_v, row) =>
        row.outstanding > 0 ? (
          <span style={{ color: c.amber, fontWeight: 600 }}>
            {rupees(row.outstanding)}
          </span>
        ) : (
          <span style={{ color: c.textTertiary }}>{rupees(0)}</span>
        ),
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
              { key: "open", label: "View loans" },
              { key: "add", label: "Add another" },
            ],
            onClick: ({ key }) =>
              key === "open" ? setOpenFor(row.employee.id) : setEditing("new"),
          }}
        >
          <Button type="text" icon={<MIcon name="more_vert" size={18} />} />
        </Dropdown>
      ),
    },
  ];

  return (
    <>
      <ManagementCard
        title="Loan & Advance"
        count={rows.length}
        subtitle="Money lent to people, and how much of it has come back"
        actions={
          <>
            <Select
              value={state}
              onChange={setState}
              options={LOAN_STATES}
              style={{ width: 220 }}
            />
            <Button onClick={() => setLogs(true)}>View Logs</Button>
            <Button type="primary" onClick={() => setEditing("new")}>
              Add Loan/Advance
            </Button>
          </>
        }
      >
        <Table
          rowKey={(row) => row.employee.id}
          size="middle"
          loading={isLoading}
          columns={columns}
          dataSource={rows}
          scroll={{ x: 980 }}
          pagination={MANAGEMENT_PAGINATION}
          locale={{
            emptyText: (
              <NoDataFound
                label={
                  state === "active"
                    ? "No running loans or advances"
                    : "No Data Found"
                }
              />
            ),
          }}
        />
      </ManagementCard>

      {editing ? (
        <LoanModal
          key={editing === "new" ? "new" : editing.id}
          loan={editing === "new" ? null : editing}
          employees={employees ?? []}
          busy={createLoan.isPending || updateLoan.isPending}
          onSubmit={onSaveLoan}
          onClose={() => setEditing(null)}
        />
      ) : null}

      {recovering ? (
        <RecoveryModal
          loan={recovering}
          recovered={debitOf.get(recovering.id) ?? 0}
          busy={createDebit.isPending}
          onClose={() => setRecovering(null)}
          onSubmit={async (amount, paidOnValue, note) => {
            try {
              await createDebit.mutateAsync({
                loan_id: recovering.id,
                amount,
                paid_on: paidOnValue,
                note,
              });
              message.success("Recovery recorded.");
              setRecovering(null);
            } catch (err) {
              message.error(errorText(err));
            }
          }}
        />
      ) : null}

      <Drawer
        open={Boolean(openRow)}
        width={560}
        onClose={() => setOpenFor(null)}
        destroyOnHidden
        title={
          openRow
            ? `${openRow.employee.name} · ${openRow.employee.emp_code} — loans`
            : ""
        }
      >
        {openRow ? (
          <>
            <div
              style={{
                display: "flex",
                gap: 16,
                paddingBottom: 12,
                marginBottom: 12,
                borderBottom: `1px solid ${c.hair}`,
              }}
            >
              <Figure label="Total Amount" value={openRow.total} />
              <Figure label="Total Debit" value={openRow.debit} />
              <Figure
                label="Outstanding"
                value={openRow.outstanding}
                tone={openRow.outstanding > 0 ? c.amber : undefined}
              />
            </div>
            {openRow.loans.map((loan) => (
              <LoanCard
                key={loan.id}
                loan={loan}
                debits={(debits ?? []).filter((d) => d.loan_id === loan.id)}
                onRecover={() => setRecovering(loan)}
                onEdit={() => setEditing(loan)}
                onToggle={() => onToggleLoan(loan)}
                onDelete={() => onDeleteLoan(loan)}
                onDeleteDebit={async (id) => {
                  try {
                    await deleteDebit.mutateAsync(id);
                    message.success("Recovery removed.");
                  } catch (err) {
                    message.error(errorText(err));
                  }
                }}
              />
            ))}
          </>
        ) : null}
      </Drawer>

      <Drawer
        open={logs}
        width={520}
        onClose={() => setLogs(false)}
        destroyOnHidden
        title="Loan & Advance — log"
      >
        <LoanLogs
          loans={loans ?? []}
          debits={debits ?? []}
          employeeById={employeeById}
        />
      </Drawer>
    </>
  );
}

/** One loan, with every recovery against it underneath. */
function LoanCard({
  loan,
  debits,
  onRecover,
  onEdit,
  onToggle,
  onDelete,
  onDeleteDebit,
}: {
  loan: ManagementLoan;
  debits: { id: string; amount: number; paid_on: string; note: string }[];
  onRecover: () => void;
  onEdit: () => void;
  onToggle: () => void;
  onDelete: () => void;
  onDeleteDebit: (id: string) => void;
}) {
  const c = useManagementColors();
  const back = debits.reduce((s, d) => s + Number(d.amount), 0);
  const left = loanLeft(loan, back);

  return (
    <div
      style={{
        border: `1px solid ${c.hair}`,
        borderRadius: 10,
        padding: 12,
        marginBottom: 12,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ color: c.text, fontWeight: 600 }}>
          {rupees(loan.amount)}
        </span>
        <ManagementChip>
          {loan.kind === "advance" ? "Advance" : "Loan"}
        </ManagementChip>
        {loan.status === "closed" ? (
          <ManagementChip>Closed {onDate(loan.closed_on)}</ManagementChip>
        ) : left <= 0 ? (
          <ManagementChip>Fully recovered</ManagementChip>
        ) : null}
        <span style={{ flex: 1 }} />
        <Dropdown
          trigger={["click"]}
          menu={{
            items: [
              { key: "edit", label: "Edit loan" },
              {
                key: "toggle",
                label: loan.status === "active" ? "Close loan" : "Reopen loan",
              },
              { key: "delete", label: "Delete", danger: true },
            ],
            onClick: ({ key }) => {
              if (key === "edit") onEdit();
              else if (key === "toggle") onToggle();
              else onDelete();
            },
          }}
        >
          <Button
            type="text"
            size="small"
            icon={<MIcon name="more_vert" size={16} />}
          />
        </Dropdown>
      </div>

      <div style={{ color: c.textTertiary, fontSize: 12.5, marginTop: 4 }}>
        {loan.tenure_months} {loan.tenure_months === 1 ? "month" : "months"}
        {Number(loan.emi) > 0 ? ` · ${rupees(loan.emi)} a month` : ""}
        {loan.started_on ? ` · from ${onDate(loan.started_on)}` : ""}
      </div>
      {loan.note ? (
        <div style={{ color: c.textTertiary, fontSize: 12.5, marginTop: 2 }}>
          {loan.note}
        </div>
      ) : null}

      <div
        style={{
          display: "flex",
          gap: 16,
          margin: "10px 0",
          fontSize: 12.5,
        }}
      >
        <span style={{ color: c.textTertiary }}>
          Recovered <b style={{ color: c.text }}>{rupees(back)}</b>
        </span>
        <span style={{ color: c.textTertiary }}>
          Left{" "}
          <b style={{ color: left > 0 ? c.amber : c.green }}>
            {rupees(Math.max(0, left))}
          </b>
        </span>
        <span style={{ flex: 1 }} />
        <Button size="small" onClick={onRecover}>
          Add recovery
        </Button>
      </div>

      {debits.length === 0 ? (
        <div style={{ color: c.textTertiary, fontSize: 12.5 }}>
          Nothing recovered yet.
        </div>
      ) : (
        [...debits]
          .sort((a, b) => b.paid_on.localeCompare(a.paid_on))
          .map((d) => (
            <div
              key={d.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "6px 0",
                borderTop: `1px solid ${c.hair}`,
                fontSize: 12.5,
              }}
            >
              <span style={{ color: c.textTertiary, width: 92 }}>
                {onDate(d.paid_on)}
              </span>
              <span style={{ color: c.text, flex: 1 }}>
                {rupees(d.amount)}
                {d.note ? (
                  <span style={{ color: c.textTertiary }}> · {d.note}</span>
                ) : null}
              </span>
              <Button
                type="text"
                size="small"
                danger
                icon={<MIcon name="delete" size={15} />}
                onClick={() => onDeleteDebit(d.id)}
              />
            </div>
          ))
      )}
    </div>
  );
}

/** Loans taken out and money paid back, newest first. */
function LoanLogs({
  loans,
  debits,
  employeeById,
}: {
  loans: ManagementLoan[];
  debits: { id: string; loan_id: string; amount: number; paid_on: string; note: string }[];
  employeeById: Map<string, ManagementEmployeeWithRefs>;
}) {
  const lines = useMemo(() => {
    const loanById = new Map(loans.map((l) => [l.id, l]));
    const out: {
      key: string;
      when: string;
      who: string;
      what: string;
      amount: number;
      tone: "in" | "out";
    }[] = [];
    for (const l of loans) {
      out.push({
        key: `${l.id}-new`,
        // The day the money was handed over, not the day somebody got round to
        // typing it in. `created_at` only stands in where nobody said.
        when: l.started_on ?? l.created_at,
        who: employeeById.get(l.employee_id)?.name ?? "Unknown employee",
        what: `${l.kind === "advance" ? "Advance" : "Loan"} given${
          l.note ? ` · ${l.note}` : ""
        }`,
        amount: Number(l.amount),
        // Money out of the company's pocket and onto the person's books.
        tone: "in",
      });
    }
    for (const d of debits) {
      const loan = loanById.get(d.loan_id);
      if (!loan) continue;
      out.push({
        key: `${d.id}-back`,
        when: d.paid_on,
        who: employeeById.get(loan.employee_id)?.name ?? "Unknown employee",
        what: `Recovered${d.note ? ` · ${d.note}` : ""}`,
        amount: Number(d.amount),
        tone: "out",
      });
    }
    return out.sort((a, b) => b.when.localeCompare(a.when));
  }, [loans, debits, employeeById]);

  if (lines.length === 0) return <NoDataFound label="Nothing has moved yet" />;
  return (
    <>
      {lines.map(({ key, ...line }) => (
        <LogLine key={key} {...line} />
      ))}
    </>
  );
}

type LoanValues = {
  employee_id: string;
  kind: string;
  amount: number;
  tenure_months: number;
  emi: number | null;
  started_on: dayjs.Dayjs;
  note?: string;
};

/**
 * Create / edit a loan.
 *
 * Mounted only while open and keyed per row, because antd keeps a form store
 * alive for the life of its `useForm` instance: a dialog reused across rows
 * shows the previous row's numbers under the new title.
 */
function LoanModal({
  loan,
  employees,
  busy,
  onSubmit,
  onClose,
}: {
  loan: ManagementLoan | null;
  employees: ManagementEmployeeWithRefs[];
  busy: boolean;
  onSubmit: (values: LoanValues) => void;
  onClose: () => void;
}) {
  const c = useManagementColors();
  const [form] = Form.useForm<LoanValues>();
  const amount = Form.useWatch("amount", form);
  const tenure = Form.useWatch("tenure_months", form);

  /** What the instalment works out to, as a hint rather than a correction. */
  const suggested =
    Number(amount) > 0 && Number(tenure) > 0
      ? Math.ceil(Number(amount) / Number(tenure))
      : 0;

  return (
    <Modal
      open
      title={loan ? "Edit loan" : "Add Loan/Advance"}
      okText={loan ? "Save" : "Add"}
      confirmLoading={busy}
      onCancel={onClose}
      onOk={() => form.submit()}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={
          loan
            ? {
                employee_id: loan.employee_id,
                kind: loan.kind,
                amount: Number(loan.amount),
                tenure_months: loan.tenure_months,
                emi: Number(loan.emi),
                started_on: loan.started_on ? dayjs(loan.started_on) : dayjs(),
                note: loan.note,
              }
            : { kind: "loan", tenure_months: 6, started_on: dayjs() }
        }
        onFinish={onSubmit}
      >
        <Form.Item
          name="employee_id"
          label="Employee"
          rules={[{ required: true, message: "Pick who this is for." }]}
        >
          <Select
            showSearch
            disabled={Boolean(loan)}
            optionFilterProp="label"
            placeholder="Search by name or code"
            options={employees
              .filter((e) => e.active || e.id === loan?.employee_id)
              .map((e) => ({
                value: e.id,
                label: `${e.name} (${e.emp_code})`,
              }))}
          />
        </Form.Item>
        <Form.Item name="kind" label="Kind">
          <Select
            options={[
              { value: "loan", label: "Loan — recovered over months" },
              { value: "advance", label: "Advance — against coming pay" },
            ]}
          />
        </Form.Item>
        <Form.Item
          name="amount"
          label="Amount (₹)"
          rules={[
            { required: true, message: "How much?" },
            {
              validator: (_r, v) =>
                Number(v) > 0
                  ? Promise.resolve()
                  : Promise.reject(new Error("A loan of zero is not a loan.")),
            },
          ]}
        >
          <InputNumber min={0} prefix="₹" style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item
          name="tenure_months"
          label="Recovered over (months)"
          rules={[{ required: true, message: "Over how many months?" }]}
        >
          <InputNumber min={1} max={120} style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item
          name="emi"
          label="Instalment (₹ a month)"
          extra={
            suggested > 0 ? (
              <span style={{ color: c.textTertiary }}>
                Even instalments would be {rupees(suggested)} a month. Leave it
                at zero to recover whatever is agreed, month by month.
              </span>
            ) : null
          }
        >
          <InputNumber min={0} prefix="₹" style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item name="started_on" label="Given on">
          <DatePicker style={{ width: "100%" }} format="DD MMM YYYY" />
        </Form.Item>
        <Form.Item name="note" label="Note">
          <Input.TextArea rows={2} maxLength={200} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function RecoveryModal({
  loan,
  recovered,
  busy,
  onSubmit,
  onClose,
}: {
  loan: ManagementLoan;
  recovered: number;
  busy: boolean;
  onSubmit: (amount: number, paidOn: string, note: string) => void;
  onClose: () => void;
}) {
  const c = useManagementColors();
  const [form] = Form.useForm<{
    amount: number;
    paid_on: dayjs.Dayjs;
    note?: string;
  }>();
  const left = loanLeft(loan, recovered);

  return (
    <Modal
      open
      title="Add recovery"
      okText="Record"
      confirmLoading={busy}
      onCancel={onClose}
      onOk={() => form.submit()}
      destroyOnHidden
    >
      <p style={{ color: c.textTertiary, marginTop: 0 }}>
        {rupees(recovered)} of {rupees(loan.amount)} has come back.{" "}
        <b style={{ color: left > 0 ? c.amber : c.green }}>
          {rupees(left)} left.
        </b>
      </p>
      <Form
        form={form}
        layout="vertical"
        initialValues={{
          amount: Number(loan.emi) > 0 ? Math.min(Number(loan.emi), left) : null,
          paid_on: dayjs(),
        }}
        onFinish={(v) =>
          onSubmit(
            Number(v.amount),
            v.paid_on.format("YYYY-MM-DD"),
            v.note?.trim() ?? "",
          )
        }
      >
        <Form.Item
          name="amount"
          label="Amount recovered (₹)"
          rules={[
            { required: true, message: "How much came back?" },
            {
              validator: (_r, v) => {
                const n = Number(v);
                if (!(n > 0)) {
                  return Promise.reject(
                    new Error("A recovery of zero is not a recovery."),
                  );
                }
                // Recovering more than is owed is how a loan ends up with a
                // negative balance that nobody can explain.
                if (n > left) {
                  return Promise.reject(
                    new Error(`Only ${rupees(left)} is still owed on this loan.`),
                  );
                }
                return Promise.resolve();
              },
            },
          ]}
        >
          <InputNumber min={0} prefix="₹" style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item
          name="paid_on"
          label="Recovered on"
          rules={[{ required: true, message: "When?" }]}
        >
          <DatePicker style={{ width: "100%" }} format="DD MMM YYYY" />
        </Form.Item>
        <Form.Item name="note" label="Note">
          <Input placeholder="Deducted from December salary, say" />
        </Form.Item>
      </Form>
    </Modal>
  );
}
