"use client";

/**
 * Leave Taken and Leave Balance.
 *
 * Both are built from the two records that actually decide leave — the
 * approvals somebody granted and the ledger those grants moved — rather than
 * from a stored "balance" column. A card that is stored is a card that is
 * wrong the moment a request is approved on another screen, and leave is the
 * one number people check against their own count.
 */

import { useMemo, useState } from "react";
import { Button, Checkbox, Drawer, Dropdown, Popover, Select, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs from "dayjs";
import {
  DASH,
  ReportExports,
  ReportFoot,
  ReportScopeBar,
  ReportShell,
  TwoLine,
  exportCsv,
  useReportScope,
} from "./reports-shared";
import { downloadReportPdf } from "./report-pdf";
import {
  useManagementLeaveBalances,
  useManagementLeaveAssignments,
  useManagementLeaveLedger,
  useManagementLeaveLedgerAll,
  useManagementLeaveTemplates,
} from "./use-management-leave-templates";
import {
  useManagementApprovals,
  useManagementLeaveTypes,
} from "./use-management-leave";
import { useManagementAttendanceOverrides } from "./use-management-attendance";
import { useActiveTeam } from "@/features/teams/use-teams";
import { MANAGEMENT_PAGINATION, MIcon, useManagementColors } from "./ui";
import { leaveAvailable } from "./types";
import type {
  ManagementApproval,
  ManagementEmployeeWithRefs,
  ManagementLeaveLedgerEntry,
  ManagementLeaveType,
} from "./types";

/* ------------------------------------------------------------------ */
/* Days                                                                */
/* ------------------------------------------------------------------ */

/** How many days of `[aFrom, aTo]` fall inside `[bFrom, bTo]`, inclusive. */
function overlapDays(
  aFrom: string,
  aTo: string,
  bFrom: string,
  bTo: string,
): number {
  const from = aFrom > bFrom ? aFrom : bFrom;
  const to = aTo < bTo ? aTo : bTo;
  if (from > to) return 0;
  return dayjs(to).diff(dayjs(from), "day") + 1;
}

/**
 * Leave actually taken, per person, per type, inside a window.
 *
 * Only approved requests count, and only the part of each that falls in the
 * window — a ten-day holiday over a month boundary belongs half to each
 * month, and crediting it all to whichever month it started in is how two
 * reports of the same year stop adding up.
 *
 * A request with no dates on it is skipped rather than guessed at: `days`
 * alone cannot say which month they were.
 */
function takenInWindow(
  approvals: ManagementApproval[] | undefined,
  from: string,
  to: string,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const a of approvals ?? []) {
    if (a.request_type !== "leave" || a.status !== "approved") continue;
    if (!a.leave_type_id || !a.from_date || !a.to_date) continue;
    const days = overlapDays(a.from_date, a.to_date, from, to);
    if (days <= 0) continue;
    const key = `${a.employee_id}|${a.leave_type_id}`;
    out.set(key, (out.get(key) ?? 0) + days);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Leave Taken Report                                                  */
/* ------------------------------------------------------------------ */

type TakenRow = {
  key: string;
  employee: ManagementEmployeeWithRefs;
  templateName: string;
  available: number;
  byType: Map<string, number>;
  lwpMarked: number;
};

export function ManagementLeaveTakenReport() {
  const c = useManagementColors();
  const scope = useReportScope();
  const { data: activeTeam } = useActiveTeam();

  const [draftTemplate, setDraftTemplate] = useState<string | null>(null);
  const [templateId, setTemplateId] = useState<string | null>(null);

  const { data: templates } = useManagementLeaveTemplates();
  const { data: assignments } = useManagementLeaveAssignments();
  const { data: types } = useManagementLeaveTypes();
  const { data: approvals, isLoading } = useManagementApprovals();
  const { data: balances } = useManagementLeaveBalances(scope.range[1].year());
  const { data: overrides } = useManagementAttendanceOverrides(
    scope.from,
    scope.to,
  );

  const templateOf = useMemo(
    () => new Map((assignments ?? []).map((a) => [a.employee_id, a.template_id])),
    [assignments],
  );
  const templateById = useMemo(
    () => new Map((templates ?? []).map((t) => [t.id, t])),
    [templates],
  );

  /** The columns: the chosen template's types, or every type in use. */
  const shownTypes = useMemo((): ManagementLeaveType[] => {
    const all = types ?? [];
    if (!templateId) return all;
    const template = templateById.get(templateId);
    if (!template) return all;
    const ids = new Set(template.items.map((i) => i.leave_type_id));
    return all.filter((t) => ids.has(t.id));
  }, [types, templateId, templateById]);

  const taken = useMemo(
    () => takenInWindow(approvals, scope.from, scope.to),
    [approvals, scope.from, scope.to],
  );

  /** Days an admin wrote LWP against on the sheet, with no request behind. */
  const lwpByEmployee = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of overrides ?? []) {
      if (o.status !== "LWP") continue;
      map.set(o.employee_id, (map.get(o.employee_id) ?? 0) + 1);
    }
    return map;
  }, [overrides]);

  const availableOf = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of balances ?? []) {
      map.set(b.employee_id, (map.get(b.employee_id) ?? 0) + leaveAvailable(b));
    }
    return map;
  }, [balances]);

  const rows = useMemo((): TakenRow[] => {
    return scope.people
      .filter((p) => !templateId || templateOf.get(p.id) === templateId)
      .map((employee) => {
        const tplId = templateOf.get(employee.id);
        const byType = new Map<string, number>();
        for (const t of shownTypes) {
          byType.set(t.id, taken.get(`${employee.id}|${t.id}`) ?? 0);
        }
        return {
          key: employee.id,
          employee,
          templateName: tplId
            ? (templateById.get(tplId)?.name ?? "Unknown template")
            : "No template",
          available: availableOf.get(employee.id) ?? 0,
          byType,
          lwpMarked: lwpByEmployee.get(employee.id) ?? 0,
        };
      });
  }, [
    scope.people,
    templateId,
    templateOf,
    templateById,
    shownTypes,
    taken,
    availableOf,
    lwpByEmployee,
  ]);

  const columns: ColumnsType<TakenRow> = [
    {
      title: "Employee",
      key: "employee",
      fixed: "left",
      width: 200,
      sorter: (a, b) => a.employee.name.localeCompare(b.employee.name),
      render: (_, row) => (
        <TwoLine title={row.employee.name} sub={row.employee.emp_code} />
      ),
    },
    {
      title: "Roles",
      key: "roles",
      fixed: "left",
      width: 180,
      render: (_, row) => (
        <TwoLine
          title={row.employee.designation || DASH}
          sub={row.employee.department?.name}
        />
      ),
    },
    {
      title: "Template",
      key: "template",
      width: 190,
      render: (_, row) => (
        <TwoLine
          title={row.templateName}
          sub={`Available Leaves: ${row.available}`}
        />
      ),
    },
    ...shownTypes.map((t) => ({
      title: t.name,
      key: t.id,
      width: 120,
      align: "center" as const,
      sorter: (a: TakenRow, b: TakenRow) =>
        (a.byType.get(t.id) ?? 0) - (b.byType.get(t.id) ?? 0),
      render: (_: unknown, row: TakenRow) => {
        const n = row.byType.get(t.id) ?? 0;
        return (
          <span style={{ color: n ? c.text : c.textTertiary }}>{n}</span>
        );
      },
    })),
    {
      title: (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          LWP
          <Popover
            content={
              <span style={{ fontSize: 12.5, maxWidth: 260, display: "block" }}>
                Days an admin marked LWP on the attendance sheet, with no leave
                request behind them. Leave types are counted from approved
                requests, in the columns to the left.
              </span>
            }
          >
            <span style={{ display: "inline-flex", color: c.textTertiary }}>
              <MIcon name="help" size={14} />
            </span>
          </Popover>
        </span>
      ),
      key: "lwp",
      width: 110,
      align: "center",
      render: (_, row) => (
        <span style={{ color: row.lwpMarked ? c.red : c.textTertiary }}>
          {row.lwpMarked}
        </span>
      ),
    },
  ];

  const sheet = () => ({
    head: [
      "Employee",
      "Employee ID",
      "Designation",
      "Department",
      "Template",
      "Available Leaves",
      ...shownTypes.map((t) => t.name),
      "LWP",
    ],
    body: rows.map((r) => [
      r.employee.name,
      r.employee.emp_code,
      r.employee.designation,
      r.employee.department?.name ?? "",
      r.templateName,
      r.available,
      ...shownTypes.map((t) => r.byType.get(t.id) ?? 0),
      r.lwpMarked,
    ]),
  });

  return (
    <ReportShell title="Leave Taken Report">
      <ReportScopeBar
        scope={scope}
        branch={false}
        masterSwitch={false}
        onSearch={() => setTemplateId(draftTemplate)}
        actions={
          <ReportExports
            onExcel={() => {
              const { head, body } = sheet();
              exportCsv(`leave-taken-${scope.from}.csv`, head, body);
            }}
            onPdf={() => {
              const { head, body } = sheet();
              void downloadReportPdf({
                title: "Leave Taken Report",
                subtitle: `${scope.from} to ${scope.to}`,
                teamName: activeTeam?.name,
                head,
                body,
                portrait: shownTypes.length <= 3,
              });
            }}
            disabled={rows.length === 0}
          />
        }
      >
        <Select
          style={{ width: 220 }}
          placeholder="Leave Template"
          allowClear
          value={draftTemplate}
          onChange={(v) => setDraftTemplate(v ?? null)}
          options={(templates ?? []).map((t) => ({
            value: t.id,
            label: t.name,
          }))}
        />
      </ReportScopeBar>
      <Table<TakenRow>
        size="small"
        rowKey="key"
        loading={isLoading || scope.employeesLoading}
        columns={columns}
        dataSource={rows}
        scroll={{ x: 700 + shownTypes.length * 120 }}
        pagination={MANAGEMENT_PAGINATION}
      />
    </ReportShell>
  );
}

/* ------------------------------------------------------------------ */
/* Leave Balance Report                                                */
/* ------------------------------------------------------------------ */

/** Past this the month grid stops being a report and becomes a database. */
const MAX_MONTHS = 24;

type BalanceCell = {
  opening: number;
  allotted: number;
  used: number;
  closing: number;
  /** The type is not on this person's template, so no card exists. */
  na: boolean;
};

type BalanceRow = {
  key: string;
  employee: ManagementEmployeeWithRefs;
  /** First of the month, `YYYY-MM-01`. */
  month: string;
  templateName: string;
  templateLines: number;
  byType: Map<string, BalanceCell>;
  /** Somebody added or took away days by hand in this month. */
  manual: boolean;
  /** Days lapsed or were encashed in this month. */
  lapsed: boolean;
};

const BALANCE_COLUMNS = ["Opening", "Allotted", "Used", "Closing"] as const;
type BalanceColumn = (typeof BALANCE_COLUMNS)[number];

export function ManagementLeaveBalanceReport() {
  const c = useManagementColors();
  const scope = useReportScope({ month: true });
  const { data: activeTeam } = useActiveTeam();

  const [draftTemplate, setDraftTemplate] = useState<string | null>(null);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [manualOnly, setManualOnly] = useState(false);
  const [shown, setShown] = useState<BalanceColumn[]>([...BALANCE_COLUMNS]);
  const [draftShown, setDraftShown] = useState<BalanceColumn[]>([
    ...BALANCE_COLUMNS,
  ]);
  // Held open by hand: Apply and Reset have to shut it. A column picker that
  // stays up over the table it just changed hides the answer it was asked for.
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [ledgerFor, setLedgerFor] = useState<ManagementEmployeeWithRefs | null>(
    null,
  );

  const { data: templates } = useManagementLeaveTemplates();
  const { data: assignments } = useManagementLeaveAssignments();
  const { data: types } = useManagementLeaveTypes();
  const { data: approvals } = useManagementApprovals();
  const { data: ledger, isLoading } = useManagementLeaveLedgerAll();

  const templateOf = useMemo(
    () => new Map((assignments ?? []).map((a) => [a.employee_id, a.template_id])),
    [assignments],
  );
  const templateById = useMemo(
    () => new Map((templates ?? []).map((t) => [t.id, t])),
    [templates],
  );

  /** The months down the report, oldest first. */
  const months = useMemo(() => {
    const start = scope.range[0].startOf("month");
    const end = scope.range[1].startOf("month");
    const span = Math.min(end.diff(start, "month") + 1, MAX_MONTHS);
    return Array.from({ length: Math.max(span, 1) }, (_, i) =>
      start.add(i, "month"),
    );
  }, [scope.range]);

  const shownTypes = useMemo((): ManagementLeaveType[] => {
    const all = types ?? [];
    if (!templateId) return all;
    const template = templateById.get(templateId);
    if (!template) return all;
    const ids = new Set(template.items.map((i) => i.leave_type_id));
    return all.filter((t) => ids.has(t.id));
  }, [types, templateId, templateById]);

  /**
   * Every card, month by month.
   *
   * Opening is the sum of everything that happened before the month — every
   * ledger movement, less every day taken — rather than a stored figure, so a
   * leave approved last week for last month lands where it belongs instead of
   * leaving two months that each look right and do not join up.
   */
  const rows = useMemo((): BalanceRow[] => {
    const people = scope.people.filter(
      (p) => !templateId || templateOf.get(p.id) === templateId,
    );
    const ids = new Set(people.map((p) => p.id));

    // Movements and days taken, bucketed by person, type and month.
    type Bucket = {
      credit: number;
      manual: number;
      lapse: number;
      used: number;
    };
    const empty = (): Bucket => ({ credit: 0, manual: 0, lapse: 0, used: 0 });
    // Keyed person-and-type first, month second, so a card's history can be
    // walked without sweeping every other card to find it.
    const buckets = new Map<string, Map<string, Bucket>>();
    const at = (employeeId: string, typeId: string, month: string) => {
      const pair = `${employeeId}|${typeId}`;
      let months = buckets.get(pair);
      if (!months) {
        months = new Map<string, Bucket>();
        buckets.set(pair, months);
      }
      let b = months.get(month);
      if (!b) {
        b = empty();
        months.set(month, b);
      }
      return b;
    };

    for (const e of ledger ?? []) {
      if (!ids.has(e.employee_id)) continue;
      const month = dayjs(e.happened_at).format("YYYY-MM-01");
      const b = at(e.employee_id, e.leave_type_id, month);
      // `taken` is deliberately not read here. Leave that was taken is
      // counted from the approved request that granted it, below; counting a
      // ledger row as well would take the same days off the card twice.
      if (e.kind === "allot" || e.kind === "carry-forward") b.credit += Number(e.days);
      else if (e.kind === "lapse") b.lapse += Number(e.days);
      else if (e.kind === "adjustment" || e.kind === "encashment") {
        b.manual += Number(e.days);
      }
    }

    for (const a of approvals ?? []) {
      if (a.request_type !== "leave" || a.status !== "approved") continue;
      if (!a.leave_type_id || !a.from_date || !a.to_date) continue;
      if (!ids.has(a.employee_id)) continue;
      // A request that spans a month boundary is split across the months it
      // actually covers, day by day.
      let cursor = dayjs(a.from_date).startOf("month");
      const last = dayjs(a.to_date).startOf("month");
      while (cursor.isBefore(last) || cursor.isSame(last)) {
        const days = overlapDays(
          a.from_date,
          a.to_date,
          cursor.format("YYYY-MM-DD"),
          cursor.endOf("month").format("YYYY-MM-DD"),
        );
        if (days > 0) {
          at(a.employee_id, a.leave_type_id, cursor.format("YYYY-MM-01")).used +=
            days;
        }
        cursor = cursor.add(1, "month");
      }
    }

    const out: BalanceRow[] = [];
    for (const employee of people) {
      const tplId = templateOf.get(employee.id);
      const template = tplId ? templateById.get(tplId) : undefined;
      const onTemplate = new Set(
        (template?.items ?? []).map((i) => i.leave_type_id),
      );

      // Running balance per type, carried from month to month.
      const running = new Map<string, number>();
      // Everything before the first month on screen is folded into its
      // opening, so the first column is a real opening and not a zero.
      const firstMonth = months[0].format("YYYY-MM-01");
      for (const t of shownTypes) {
        let before = 0;
        const history = buckets.get(`${employee.id}|${t.id}`);
        for (const [month, b] of history ?? []) {
          if (month >= firstMonth) continue;
          before += b.credit + b.manual + b.lapse - b.used;
        }
        running.set(t.id, before);
      }

      for (const m of months) {
        const month = m.format("YYYY-MM-01");
        const byType = new Map<string, BalanceCell>();
        let manual = false;
        let lapsed = false;
        for (const t of shownTypes) {
          const b = buckets.get(`${employee.id}|${t.id}`)?.get(month) ?? empty();
          const opening = running.get(t.id) ?? 0;
          const closing = opening + b.credit + b.manual + b.lapse - b.used;
          running.set(t.id, closing);
          if (b.manual !== 0) manual = true;
          if (b.lapse !== 0) lapsed = true;
          byType.set(t.id, {
            opening,
            allotted: b.credit,
            used: b.used,
            closing,
            // No card, not a zero card: a type the person's template never
            // granted has no balance to report, and printing 0 invites
            // somebody to ask where their day went.
            na: Boolean(template) && !onTemplate.has(t.id),
          });
        }
        out.push({
          key: `${employee.id}|${month}`,
          employee,
          month,
          templateName: template?.name ?? "No template",
          templateLines: template?.items.length ?? 0,
          byType,
          manual,
          lapsed,
        });
      }
    }
    return out;
  }, [
    scope.people,
    templateId,
    templateOf,
    templateById,
    shownTypes,
    months,
    ledger,
    approvals,
  ]);

  const visible = useMemo(
    () => (manualOnly ? rows.filter((r) => r.manual) : rows),
    [rows, manualOnly],
  );
  const manualCount = useMemo(
    () => rows.filter((r) => r.manual).length,
    [rows],
  );

  const thisMonth = dayjs().format("YYYY-MM-01");

  const num = (value: number, kind: BalanceColumn) => (
    <span
      style={{
        color: value === 0 ? c.textTertiary : kind === "Closing" ? c.text : c.textSecondary,
        fontWeight: kind === "Closing" && value !== 0 ? 600 : 400,
      }}
    >
      {value}
    </span>
  );

  const columns: ColumnsType<BalanceRow> = [
    {
      title: "Employee",
      key: "employee",
      fixed: "left",
      width: 190,
      render: (_, row) => (
        <span style={{ display: "inline-flex", flexDirection: "column" }}>
          <button
            type="button"
            onClick={() => setLedgerFor(row.employee)}
            style={{
              all: "unset",
              cursor: "pointer",
              color: c.blue,
              fontSize: 13,
              textDecoration: "underline",
              textUnderlineOffset: 2,
            }}
          >
            {row.employee.name}
          </button>
          <span style={{ color: c.textTertiary, fontSize: 11.5 }}>
            {row.employee.emp_code}
          </span>
        </span>
      ),
    },
    {
      title: "Roles",
      key: "roles",
      fixed: "left",
      width: 170,
      render: (_, row) => (
        <TwoLine
          title={row.employee.designation || DASH}
          sub={row.employee.department?.name}
        />
      ),
    },
    {
      title: "Month",
      key: "month",
      fixed: "left",
      width: 125,
      render: (_, row) => (
        <span style={{ display: "inline-flex", flexDirection: "column" }}>
          <span style={{ color: c.text, fontSize: 13 }}>
            {dayjs(row.month).format("MMM YYYY")}
          </span>
          {row.month === thisMonth ? (
            <span style={{ color: c.textTertiary, fontSize: 11 }}>
              Till {dayjs().format("DD MMM")}
            </span>
          ) : null}
          <span style={{ display: "inline-flex", gap: 6, marginTop: 2 }}>
            {row.manual ? (
              <span title="Changed by hand this month" style={{ color: c.amber, fontSize: 11, fontWeight: 700 }}>
                ⊙
              </span>
            ) : null}
            {row.lapsed ? (
              <span title="Lapsed or encashed this month" style={{ color: c.red, fontSize: 11 }}>
                ●
              </span>
            ) : null}
          </span>
        </span>
      ),
    },
    {
      title: "Leave Template",
      key: "template",
      fixed: "left",
      width: 165,
      render: (_, row) => (
        <span style={{ display: "inline-flex", flexDirection: "column" }}>
          <span style={{ color: c.text, fontSize: 13 }}>{row.templateName}</span>
          <span style={{ color: c.textTertiary, fontSize: 11.5 }}>
            {row.templateLines} {row.templateLines === 1 ? "Leave" : "Leaves"}
          </span>
        </span>
      ),
    },
    ...shownTypes.map((t) => ({
      title: `${t.name} (${t.code})`,
      key: t.id,
      children: BALANCE_COLUMNS.filter((k) => shown.includes(k)).map((k) => ({
        title: k,
        key: `${t.id}-${k}`,
        width: 92,
        align: "center" as const,
        render: (_: unknown, row: BalanceRow) => {
          const cell = row.byType.get(t.id);
          if (!cell) return DASH;
          if (cell.na) return <span style={{ color: c.textTertiary }}>{DASH}</span>;
          const value =
            k === "Opening"
              ? cell.opening
              : k === "Allotted"
                ? cell.allotted
                : k === "Used"
                  ? cell.used
                  : cell.closing;
          return num(value, k);
        },
      })),
    })),
  ];

  const sheet = () => ({
    head: [
      "Employee",
      "Employee ID",
      "Roles",
      "Month",
      "Leave Template",
      ...shownTypes.flatMap((t) =>
        BALANCE_COLUMNS.filter((k) => shown.includes(k)).map(
          (k) => `${t.code} ${k}`,
        ),
      ),
    ],
    body: visible.map((r) => [
      r.employee.name,
      r.employee.emp_code,
      r.employee.designation,
      dayjs(r.month).format("MMM YYYY"),
      r.templateName,
      ...shownTypes.flatMap((t) => {
        const cell = r.byType.get(t.id);
        return BALANCE_COLUMNS.filter((k) => shown.includes(k)).map((k) => {
          if (!cell || cell.na) return DASH;
          return k === "Opening"
            ? cell.opening
            : k === "Allotted"
              ? cell.allotted
              : k === "Used"
                ? cell.used
                : cell.closing;
        });
      }),
    ]),
  });

  return (
    <ReportShell
      title="Leave Balance Report"
      note={
        <Popover
          placement="bottomRight"
          title="How this report works"
          content={
            <div
              style={{
                fontSize: 12.5,
                maxWidth: 330,
                lineHeight: 1.6,
                color: c.textSecondary,
              }}
            >
              <p style={{ margin: "0 0 6px" }}>
                Nothing here is stored. Each month is worked out from the leave
                ledger — what was allotted, carried forward, lapsed or adjusted
                — less the approved leave that falls in that month.
              </p>
              <p style={{ margin: "0 0 6px" }}>
                <b>Opening</b> is everything that happened before the month.{" "}
                <b>Closing</b> is the opening plus what was allotted and
                adjusted, less what was used. A leave spanning two months is
                split between them, day by day.
              </p>
              <p style={{ margin: 0 }}>
                A dash means the type is not on that person&rsquo;s template, so
                there is no card to report.
              </p>
            </div>
          }
        >
          <span
            style={{
              fontSize: 11.5,
              fontWeight: 600,
              padding: "3px 9px",
              borderRadius: 999,
              cursor: "pointer",
              color: c.indigo,
              background: c.indigoSoft,
            }}
          >
            How this report works
          </span>
        </Popover>
      }
    >
      <ReportScopeBar
        scope={scope}
        month
        masterSwitch={false}
        onSearch={() => setTemplateId(draftTemplate)}
        actions={
          <>
            <Checkbox
              checked={manualOnly}
              onChange={(e) => setManualOnly(e.target.checked)}
            >
              <span style={{ fontSize: 13 }}>
                Manual Changes ({manualCount})
              </span>
            </Checkbox>
            <Dropdown
              trigger={["click"]}
              placement="bottomRight"
              open={columnsOpen}
              onOpenChange={setColumnsOpen}
              popupRender={() => (
                <div
                  style={{
                    background: c.panel,
                    border: `1px solid ${c.hair}`,
                    borderRadius: 10,
                    padding: 12,
                    minWidth: 180,
                    boxShadow: "0 8px 24px rgba(0,0,0,.08)",
                  }}
                >
                  <Checkbox.Group
                    style={{ display: "grid", gap: 6 }}
                    value={draftShown}
                    onChange={(v) => setDraftShown(v as BalanceColumn[])}
                    options={BALANCE_COLUMNS.map((k) => ({
                      label: k,
                      value: k,
                    }))}
                  />
                  <div
                    style={{
                      fontSize: 11.5,
                      color: c.textTertiary,
                      padding: "8px 0 10px",
                    }}
                  >
                    Select at least 1 column
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <Button
                      size="small"
                      onClick={() => {
                        setDraftShown([...BALANCE_COLUMNS]);
                        setShown([...BALANCE_COLUMNS]);
                        setColumnsOpen(false);
                      }}
                    >
                      Reset
                    </Button>
                    <Button
                      size="small"
                      type="primary"
                      disabled={draftShown.length === 0}
                      onClick={() => {
                        setShown(draftShown);
                        setColumnsOpen(false);
                      }}
                    >
                      Apply
                    </Button>
                  </div>
                </div>
              )}
            >
              <Button>Edit Column</Button>
            </Dropdown>
            <ReportExports
              onExcel={() => {
                const { head, body } = sheet();
                exportCsv(`leave-balance-${scope.from}.csv`, head, body);
              }}
              onPdf={() => {
                const { head, body } = sheet();
                void downloadReportPdf({
                  title: "Leave Balance Report",
                  subtitle: `${months[0].format("MMM YYYY")} to ${months[
                    months.length - 1
                  ].format("MMM YYYY")}`,
                  teamName: activeTeam?.name,
                  head,
                  body,
                });
              }}
              disabled={visible.length === 0}
            />
          </>
        }
      >
        <Select
          style={{ width: 200 }}
          placeholder="All Templates"
          allowClear
          value={draftTemplate}
          onChange={(v) => setDraftTemplate(v ?? null)}
          options={(templates ?? []).map((t) => ({
            value: t.id,
            label: t.name,
          }))}
        />
      </ReportScopeBar>

      <Table<BalanceRow>
        size="small"
        rowKey="key"
        loading={isLoading || scope.employeesLoading}
        columns={columns}
        dataSource={visible}
        scroll={{ x: 650 + shownTypes.length * shown.length * 92 }}
        pagination={MANAGEMENT_PAGINATION}
      />

      <ReportFoot showing={visible.length} total={rows.length} unit="cards">
        <span style={{ display: "inline-flex", gap: 16, fontSize: 12.5, color: c.textTertiary }}>
          <span>Click a name to see the balance ledger</span>
          <span>
            <b style={{ color: c.amber }}>⊙</b> Manual changes
          </span>
          <span>
            <b style={{ color: c.red }}>●</b> Lapsed or encashed
          </span>
        </span>
      </ReportFoot>

      <LedgerDrawer
        employee={ledgerFor}
        types={types ?? []}
        onClose={() => setLedgerFor(null)}
      />
    </ReportShell>
  );
}

/* ------------------------------------------------------------------ */
/* The ledger behind one card                                          */
/* ------------------------------------------------------------------ */

/**
 * One person's movements, line by line.
 *
 * The report's whole claim is that each figure can be explained, and this is
 * where it is explained: who moved the days, when, and what they wrote down.
 */
function LedgerDrawer({
  employee,
  types,
  onClose,
}: {
  employee: ManagementEmployeeWithRefs | null;
  types: ManagementLeaveType[];
  onClose: () => void;
}) {
  const c = useManagementColors();
  const { data: entries, isLoading } = useManagementLeaveLedger(
    employee?.id ?? null,
  );
  const typeById = useMemo(
    () => new Map(types.map((t) => [t.id, t])),
    [types],
  );

  const columns: ColumnsType<ManagementLeaveLedgerEntry> = [
    {
      title: "When",
      dataIndex: "happened_at",
      width: 150,
      render: (v: string) => dayjs(v).format("DD MMM YYYY, hh:mm A"),
    },
    {
      title: "Leave",
      dataIndex: "leave_type_id",
      width: 130,
      render: (v: string) => typeById.get(v)?.name ?? v,
    },
    {
      title: "What happened",
      dataIndex: "kind",
      width: 130,
      render: (v: string) => (
        <span style={{ textTransform: "capitalize" }}>{v.replace("-", " ")}</span>
      ),
    },
    {
      title: "Days",
      dataIndex: "days",
      width: 80,
      align: "right",
      render: (v: number) => (
        <span style={{ color: Number(v) < 0 ? c.red : c.green, fontWeight: 600 }}>
          {Number(v) > 0 ? `+${v}` : v}
        </span>
      ),
    },
    { title: "Note", dataIndex: "note", render: (v: string) => v || DASH },
  ];

  return (
    <Drawer
      open={Boolean(employee)}
      onClose={onClose}
      width={720}
      title={
        employee
          ? `${employee.name} · ${employee.emp_code} — balance ledger`
          : "Balance ledger"
      }
      destroyOnHidden
    >
      <Table<ManagementLeaveLedgerEntry>
        size="small"
        rowKey={(r) => r.id}
        loading={isLoading}
        columns={columns}
        dataSource={entries ?? []}
        pagination={{ pageSize: 20, hideOnSinglePage: true }}
      />
    </Drawer>
  );
}
