"use client";

/**
 * Process Payroll and Finalised Payroll Details.
 *
 * One screen builds a month, the other reads the months already built. They
 * share a file because they share the run: everything Process Payroll freezes
 * is exactly what the history shows, and a column added to one that the other
 * cannot explain is a column that will be wrong by next quarter.
 */

import { useMemo, useState } from "react";
import { App, Button, DatePicker, InputNumber, Modal, Select, Table, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs from "dayjs";
import {
  useFinalizeManagementPayrollRun,
  useGenerateManagementPayslips,
  useManagementPayrollAssignments,
  useManagementPayrollGroups,
  useManagementPayrollRuns,
  useManagementPayslips,
  useMarkManagementPayrollRunPaid,
  useOpenManagementPayrollRun,
  type PayslipDraft,
} from "./use-management-payroll";
import { useManagementEmployees } from "./use-management-employees";
import { useManagementAttendance } from "./use-management-attendance";
import {
  managementSetting,
  useManagementSettings,
} from "./use-management-settings";
import { computePayslip, daysInPeriod, periodBounds } from "./payroll";
import { paidDayValue } from "./attendance";
import {
  payrollTypeLabel,
  type ManagementAttendanceDay,
  type ManagementPayrollRunWithGroup,
} from "./types";
import { EmptyPrompt } from "./payroll-groups";
import {
  MANAGEMENT_PAGINATION,
  MIcon,
  ManagementCard,
  ManagementChip,
  NoDataFound,
  errorText,
  useManagementColors,
} from "./ui";

/** `₹ 1,24,500`. Whole rupees — paise in a payslip invite disputes. */
export function rupees(n: number | string | null | undefined): string {
  const v = Number(n ?? 0);
  if (!Number.isFinite(v)) return "-";
  return `₹ ${Math.round(v).toLocaleString("en-IN")}`;
}

const onDate = (iso: string | null | undefined) => {
  if (!iso) return "-";
  const d = dayjs(iso);
  return d.isValid() ? d.format("DD MMM YYYY") : "-";
};

/* ------------------------------------------------------------------ */
/* Process Payroll                                                     */
/* ------------------------------------------------------------------ */

/** One person's month, before it is written down. */
type Line = {
  employeeId: string;
  name: string;
  empCode: string;
  gross: number;
  paidDays: number;
  presentDays: number;
  absentDays: number;
  lwpDays: number;
  workedHours: number;
  earnedGross: number;
  pf: number;
  pt: number;
  netPay: number;
  draft: PayslipDraft;
};

export function ManagementProcessPayrollScreen() {
  const c = useManagementColors();
  const { message, modal } = App.useApp();

  const [groupId, setGroupId] = useState<string | null>(null);
  const [month, setMonth] = useState<dayjs.Dayjs>(() =>
    dayjs().subtract(1, "month"),
  );

  const periodMonth = month.format("YYYY-MM");
  const { from, to } = useMemo(() => periodBounds(periodMonth), [periodMonth]);

  const { data: groups } = useManagementPayrollGroups();
  const { data: assignments } = useManagementPayrollAssignments();
  const { data: employees } = useManagementEmployees();
  const { data: settings } = useManagementSettings();
  const { data: runs } = useManagementPayrollRuns();
  const { days, isLoading: loadingDays } = useManagementAttendance({ from, to });

  const openRun = useOpenManagementPayrollRun();
  const generate = useGenerateManagementPayslips();
  const finalize = useFinalizeManagementPayrollRun();

  const group = useMemo(
    () => (groups ?? []).find((g) => g.id === groupId) ?? null,
    [groups, groupId],
  );

  /** The run for this group and month, if one has been opened. */
  const run = useMemo(
    () =>
      (runs ?? []).find(
        (r) => r.group_id === groupId && dayjs(r.period_month).format("YYYY-MM") === periodMonth,
      ) ?? null,
    [runs, groupId, periodMonth],
  );

  const { data: saved } = useManagementPayslips(run?.id);

  /** The people this group pays. */
  const members = useMemo(() => {
    if (!groupId) return [];
    const ids = new Set(
      (assignments ?? [])
        .filter((a) => a.group_id === groupId)
        .map((a) => a.employee_id),
    );
    return (employees ?? []).filter((e) => e.active && ids.has(e.id));
  }, [assignments, employees, groupId]);

  const daysBy = useMemo(() => {
    const map = new Map<string, ManagementAttendanceDay[]>();
    for (const d of days) {
      const list = map.get(d.employeeId);
      if (list) list.push(d);
      else map.set(d.employeeId, [d]);
    }
    return map;
  }, [days]);

  /**
   * What each person would be paid, from the attendance as it stands now.
   *
   * Recomputed on every render of the screen rather than read back, because
   * until the run is generated nothing has been decided: a correction made on
   * the Bulk Attendance sheet five minutes ago has to show up here, or the
   * two screens disagree about the same month.
   */
  const lines = useMemo((): Line[] => {
    if (!group) return [];
    const daysInMonth = daysInPeriod(periodMonth);
    const rates = {
      basicPct: Number(group.basic_pct ?? managementSetting(settings, "basic_pct")),
      hraPct: managementSetting(settings, "hra_pct"),
      pfPct: managementSetting(settings, "pf_pct"),
      pfWageCeiling: managementSetting(settings, "pf_wage_ceiling"),
      ptAmount: managementSetting(settings, "pt_amount"),
      ptExemptBelow: managementSetting(settings, "pt_exempt_below"),
    };
    const hourly = group.payroll_type === "hourly";
    const rate = Number(group.hourly_rate ?? 0);

    return members.map((e) => {
      const mine = daysBy.get(e.id) ?? [];
      const paidDays = mine.reduce((sum, d) => sum + paidDayValue(d.status), 0);
      const presentDays = mine.filter((d) => d.status === "present").length;
      const absentDays = mine.filter((d) => d.status === "absent").length;
      const lwpDays = mine.filter((d) => d.status === "leave-unpaid").length;
      // Hours worked, not hours on site: the break is already off these, the
      // same way every report prints them. An hourly group paid on the time
      // between the first and last punch is paid for its lunch, and the
      // payslip then disagrees with the report the person was shown.
      //
      // Rounded once, here, and then used for both the figure on screen and
      // the money. Paying on the unrounded hours while showing the rounded
      // ones means the column times the rate does not equal the gross beside
      // it — and a payslip nobody can check by hand is a payslip nobody
      // believes.
      const workedHours =
        Math.round((mine.reduce((sum, d) => sum + d.netMinutes, 0) / 60) * 10) / 10;

      // An hourly group is paid for hours, so its gross *is* the hours' worth
      // and nothing is prorated a second time. Everything below — basic, HRA,
      // PF, PT — then works out of that figure exactly as it does monthly.
      const figures = computePayslip({
        monthlyGross: hourly ? Math.round(workedHours * rate) : Number(e.ctc ?? 0),
        paidDays: hourly ? daysInMonth : paidDays,
        daysInMonth,
        pfApplicable: group.pf_applicable,
        ptApplicable: group.pt_applicable,
        rates,
      });

      return {
        employeeId: e.id,
        name: e.name,
        empCode: e.emp_code,
        gross: figures.gross,
        paidDays,
        presentDays,
        absentDays,
        lwpDays,
        workedHours,
        earnedGross: figures.earnedGross,
        pf: figures.pf,
        pt: figures.pt,
        netPay: figures.netPay,
        draft: {
          employeeId: e.id,
          paidDays,
          presentDays,
          absentDays,
          lwpDays,
          workedHours,
          ...figures,
        },
      };
    });
  }, [group, members, daysBy, settings, periodMonth]);

  const totals = useMemo(
    () =>
      lines.reduce(
        (acc, l) => ({
          earned: acc.earned + l.earnedGross,
          net: acc.net + l.netPay,
        }),
        { earned: 0, net: 0 },
      ),
    [lines],
  );

  const onGenerate = async () => {
    if (!group) return;
    try {
      const opened =
        run ??
        (await openRun.mutateAsync({
          periodMonth: `${periodMonth}-01`,
          groupId: group.id,
          from,
          to,
        }));
      const n = await generate.mutateAsync({
        runId: opened.id,
        drafts: lines.map((l) => l.draft),
      });
      message.success(`${n} payslips generated for ${month.format("MMMM YYYY")}.`);
    } catch (err) {
      message.error(errorText(err));
    }
  };

  const onFinalize = () => {
    if (!run) return;
    modal.confirm({
      title: `Finalise ${month.format("MMMM YYYY")}?`,
      content:
        "Once finalised, these payslips stop moving: later attendance corrections will not change what this month paid. This cannot be undone.",
      okText: "Finalise",
      onOk: async () => {
        try {
          await finalize.mutateAsync(run.id);
          message.success("Month finalised.");
        } catch (err) {
          message.error(errorText(err));
        }
      },
    });
  };

  const columns: ColumnsType<Line> = [
    {
      title: "Employee",
      dataIndex: "name",
      fixed: "left",
      width: 200,
      sorter: (a, b) => a.name.localeCompare(b.name),
      render: (_v, row) => (
        <span>
          <span style={{ display: "block", color: c.text }}>{row.name}</span>
          <span style={{ fontSize: 12, color: c.textTertiary }}>
            {row.empCode}
          </span>
        </span>
      ),
    },
    {
      title: group?.payroll_type === "hourly" ? "Hours" : "Paid Days",
      key: "days",
      width: 130,
      align: "right",
      render: (_v, row) =>
        group?.payroll_type === "hourly" ? (
          <span style={{ color: c.text }}>{row.workedHours}</span>
        ) : (
          <Tooltip
            title={`${row.presentDays} present · ${row.absentDays} absent · ${row.lwpDays} LWP`}
          >
            <span style={{ color: c.text }}>{row.paidDays}</span>
          </Tooltip>
        ),
    },
    {
      title: "Gross",
      dataIndex: "gross",
      width: 130,
      align: "right",
      render: (v: number) => rupees(v),
    },
    {
      title: "Earned",
      dataIndex: "earnedGross",
      width: 130,
      align: "right",
      render: (v: number) => rupees(v),
    },
    {
      title: "PF",
      dataIndex: "pf",
      width: 110,
      align: "right",
      render: (v: number) => (v ? rupees(v) : <span style={{ color: c.textTertiary }}>—</span>),
    },
    {
      title: "PT",
      dataIndex: "pt",
      width: 110,
      align: "right",
      render: (v: number) => (v ? rupees(v) : <span style={{ color: c.textTertiary }}>—</span>),
    },
    {
      title: "Net Pay",
      dataIndex: "netPay",
      width: 140,
      align: "right",
      render: (v: number) => (
        <span style={{ color: c.text, fontWeight: 600 }}>{rupees(v)}</span>
      ),
    },
  ];

  const generated = (saved ?? []).length;

  /**
   * An hourly group whose rate nobody has set.
   *
   * Showing ₹0 would be a lie dressed as arithmetic: it reads as "this person
   * earned nothing" when the truth is "nobody has said what an hour is worth".
   */
  const noRate =
    group?.payroll_type === "hourly" && !Number(group.hourly_rate ?? 0);

  return (
    <ManagementCard
      title="Process Payroll"
      subtitle="Build a month's payslips from the attendance behind them"
      actions={
        group ? (
          <>
            <Button
              onClick={onGenerate}
              loading={generate.isPending || openRun.isPending}
              disabled={lines.length === 0 || noRate || Boolean(run?.finalized)}
            >
              {generated > 0 ? "Regenerate" : "Generate Payslips"}
            </Button>
            <Button
              type="primary"
              onClick={onFinalize}
              loading={finalize.isPending}
              disabled={!run || generated === 0 || run.finalized}
            >
              {run?.finalized ? "Finalised" : "Finalise Month"}
            </Button>
          </>
        ) : null
      }
    >
      <div
        style={{
          display: "flex",
          alignItems: "flex-end",
          gap: 10,
          flexWrap: "wrap",
          padding: "12px 16px",
          borderBottom: `1px solid ${c.hair}`,
        }}
      >
        <Select
          style={{ width: 320 }}
          placeholder="Choose Payroll Group"
          allowClear
          value={groupId}
          onChange={(v) => setGroupId(v ?? null)}
          options={(groups ?? []).map((g) => ({
            value: g.id,
            label: g.name,
          }))}
        />
        {group ? (
          <>
            <DatePicker
              picker="month"
              value={month}
              allowClear={false}
              format="MMMM YYYY"
              onChange={(v) => v && setMonth(v)}
            />
            <ManagementChip tone="blue">
              {payrollTypeLabel(group.payroll_type)}
            </ManagementChip>
            {run?.finalized ? (
              <ManagementChip tone="green">
                Finalised {onDate(run.finalized_at)}
              </ManagementChip>
            ) : generated > 0 ? (
              <ManagementChip tone="amber">
                {generated} payslips, not finalised
              </ManagementChip>
            ) : null}
          </>
        ) : null}
      </div>

      {!group ? (
        <EmptyPrompt
          title="Please Select a Payroll Group"
          note="Choose a payroll group from the dropdown above to process payroll"
        />
      ) : members.length === 0 ? (
        <NoDataFound label="Nobody is assigned to this group yet" />
      ) : noRate ? (
        <EmptyPrompt
          title="This hourly group has no rate yet"
          note="An hourly payroll is worked out from hours × rate per hour, and nobody has set the rate. Until it is set, every payslip here would read ₹0 — which would be a figure, not an answer. Set it on Payroll Group → Edit Group."
        />
      ) : (
        <>
          <Table
            rowKey="employeeId"
            size="middle"
            loading={loadingDays}
            columns={columns}
            dataSource={lines}
            scroll={{ x: 1000 }}
            pagination={MANAGEMENT_PAGINATION}
          />
          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              gap: 26,
              padding: "12px 16px",
              borderTop: `1px solid ${c.hair}`,
            }}
          >
            <span style={{ color: c.textSecondary }}>
              Earned gross{" "}
              <strong style={{ color: c.text }}>{rupees(totals.earned)}</strong>
            </span>
            <span style={{ color: c.textSecondary }}>
              Net payable{" "}
              <strong style={{ color: c.text }}>{rupees(totals.net)}</strong>
            </span>
          </div>
        </>
      )}
    </ManagementCard>
  );
}

/* ------------------------------------------------------------------ */
/* Finalised Payroll Details                                           */
/* ------------------------------------------------------------------ */

export function ManagementPayrollDetailsScreen() {
  const c = useManagementColors();
  const { message } = App.useApp();

  const { data: runs, isLoading } = useManagementPayrollRuns();
  const markPaid = useMarkManagementPayrollRunPaid();

  const [paying, setPaying] = useState<ManagementPayrollRunWithGroup | null>(
    null,
  );
  const [amount, setAmount] = useState<number>(0);
  const [paidOn, setPaidOn] = useState<dayjs.Dayjs>(() => dayjs());
  const [viewing, setViewing] = useState<ManagementPayrollRunWithGroup | null>(
    null,
  );

  // Only finalised months are history. A run still being built belongs on
  // Process Payroll, where it can still be changed.
  const rows = useMemo(
    () => (runs ?? []).filter((r) => r.finalized),
    [runs],
  );

  const onPay = async () => {
    if (!paying) return;
    try {
      await markPaid.mutateAsync({
        runId: paying.id,
        amount,
        paidOn: paidOn.format("YYYY-MM-DD"),
      });
      message.success("Payment recorded.");
      setPaying(null);
    } catch (err) {
      message.error(errorText(err));
    }
  };

  const columns: ColumnsType<ManagementPayrollRunWithGroup> = [
    {
      title: "From",
      dataIndex: "period_from",
      width: 150,
      fixed: "left",
      sorter: (a, b) =>
        (a.period_from ?? "").localeCompare(b.period_from ?? ""),
      render: (v: string | null, row) => onDate(v ?? row.period_month),
    },
    {
      title: "To",
      dataIndex: "period_to",
      width: 150,
      fixed: "left",
      render: (v: string | null) => onDate(v),
    },
    {
      title: "Finalized Amount",
      dataIndex: "net_payable",
      width: 160,
      align: "right",
      sorter: (a, b) => Number(a.net_payable) - Number(b.net_payable),
      render: (v: number) => rupees(v),
    },
    {
      title: "Finalized On",
      dataIndex: "finalized_at",
      width: 150,
      render: (v: string | null) => onDate(v),
    },
    {
      title: "Paid Amount",
      dataIndex: "paid_amount",
      width: 150,
      align: "right",
      render: (v: number | null) =>
        v === null ? (
          <ManagementChip tone="amber">Not paid</ManagementChip>
        ) : (
          rupees(v)
        ),
    },
    {
      title: "Paid On",
      dataIndex: "paid_on",
      width: 140,
      render: (v: string | null) => onDate(v),
    },
    {
      title: "Payroll Module",
      key: "module",
      width: 220,
      render: (_v, row) =>
        row.group ? (
          payrollTypeLabel(row.group.payroll_type)
        ) : (
          <span style={{ color: c.textTertiary }}>—</span>
        ),
    },
    {
      title: "Payroll Group",
      key: "group",
      width: 220,
      render: (_v, row) =>
        row.group?.name ?? (
          <Tooltip title="This run was made before payroll groups existed.">
            <span style={{ color: c.textTertiary }}>No group</span>
          </Tooltip>
        ),
    },
    {
      title: "Action",
      key: "action",
      width: 170,
      fixed: "right",
      render: (_v, row) => (
        <span style={{ display: "inline-flex", gap: 6 }}>
          <Button size="small" onClick={() => setViewing(row)}>
            View
          </Button>
          {row.paid_on ? null : (
            <Button
              size="small"
              type="primary"
              onClick={() => {
                setPaying(row);
                setAmount(Math.round(Number(row.net_payable)));
                setPaidOn(dayjs());
              }}
            >
              Mark Paid
            </Button>
          )}
        </span>
      ),
    },
  ];

  return (
    <>
      <ManagementCard
        title="Finalized Payroll Details"
        count={rows.length}
        subtitle="Every month that has been closed, and whether it has been paid"
      >
        <Table
          rowKey="id"
          size="middle"
          loading={isLoading}
          columns={columns}
          dataSource={rows}
          scroll={{ x: 1400 }}
          pagination={MANAGEMENT_PAGINATION}
          locale={{ emptyText: <NoDataFound /> }}
        />
      </ManagementCard>

      <Modal
        open={Boolean(paying)}
        title={
          paying
            ? `Record payment — ${dayjs(paying.period_month).format("MMMM YYYY")}`
            : ""
        }
        onCancel={() => setPaying(null)}
        okText="Record"
        confirmLoading={markPaid.isPending}
        onOk={onPay}
        destroyOnHidden
      >
        <p style={{ color: c.textSecondary, marginTop: 0 }}>
          Finalised at {rupees(paying?.net_payable)}. Record what actually left
          the account and when — the two differ often enough to be worth
          keeping apart.
        </p>
        <span
          style={{
            display: "block",
            fontSize: 12.5,
            color: c.textSecondary,
            marginBottom: 4,
          }}
        >
          Paid amount
        </span>
        <InputNumber
          style={{ width: "100%" }}
          min={0}
          prefix="₹"
          value={amount}
          onChange={(v) => setAmount(Number(v ?? 0))}
        />
        <span
          style={{
            display: "block",
            fontSize: 12.5,
            color: c.textSecondary,
            margin: "12px 0 4px",
          }}
        >
          Paid on
        </span>
        <DatePicker
          style={{ width: "100%" }}
          value={paidOn}
          allowClear={false}
          format="DD MMM YYYY"
          onChange={(v) => v && setPaidOn(v)}
        />
      </Modal>

      {viewing ? (
        <PayslipsModal run={viewing} onClose={() => setViewing(null)} />
      ) : null}
    </>
  );
}

/** The payslips a finalised run actually wrote. */
function PayslipsModal({
  run,
  onClose,
}: {
  run: ManagementPayrollRunWithGroup;
  onClose: () => void;
}) {
  const c = useManagementColors();
  const { data: slips, isLoading } = useManagementPayslips(run.id);

  return (
    <Modal
      open
      width={820}
      title={`${run.group?.name ?? "Payroll"} — ${dayjs(run.period_month).format("MMMM YYYY")}`}
      onCancel={onClose}
      footer={<Button onClick={onClose}>Close</Button>}
      destroyOnHidden
    >
      <Table
        rowKey="id"
        size="small"
        loading={isLoading}
        dataSource={slips ?? []}
        pagination={false}
        scroll={{ y: 380 }}
        locale={{ emptyText: <NoDataFound /> }}
        columns={[
          {
            title: "Employee",
            key: "name",
            render: (_v, row) => (
              <span>
                <span style={{ display: "block", color: c.text }}>
                  {row.employee?.name ?? "—"}
                </span>
                <span style={{ fontSize: 12, color: c.textTertiary }}>
                  {row.employee?.emp_code ?? ""}
                </span>
              </span>
            ),
          },
          {
            title: "Paid Days",
            dataIndex: "paid_days",
            width: 100,
            align: "right",
          },
          {
            title: "Earned",
            dataIndex: "earned_gross",
            width: 120,
            align: "right",
            render: (v: number) => rupees(v),
          },
          {
            title: "PF",
            dataIndex: "pf",
            width: 100,
            align: "right",
            render: (v: number) => rupees(v),
          },
          {
            title: "PT",
            dataIndex: "pt",
            width: 100,
            align: "right",
            render: (v: number) => rupees(v),
          },
          {
            title: "Net Pay",
            dataIndex: "net_pay",
            width: 130,
            align: "right",
            render: (v: number) => (
              <strong style={{ color: c.text }}>{rupees(v)}</strong>
            ),
          },
        ]}
      />
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          marginTop: 12,
          color: c.textSecondary,
          fontSize: 12.5,
        }}
      >
        <span>
          <MIcon
            name="lock"
            size={14}
            style={{ verticalAlign: "-2px", marginRight: 4 }}
          />
          Frozen when the month was finalised
        </span>
        <span>
          {run.employees} people · {rupees(run.net_payable)} net
        </span>
      </div>
    </Modal>
  );
}
