"use client";

/**
 * Employees — the register.
 *
 * Laid out to match the sheet the team already reads in Attendo: the same
 * columns in the same order, the same two-line cells (name over code, role
 * over department), and the same footer. People cross-check this screen
 * against that one, so a column that moved would read as a mistake.
 */

import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { App, Button, Dropdown, Table, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs from "dayjs";
import {
  useManagementEmployees,
  useSetManagementEmployeeStatus,
  useManagementBgv,
  useManagementProbation,
  useManagementEmployeeDetails,
} from "./use-management-employees";
import {
  useManagementBranches,
  useManagementDepartments,
  useManagementShifts,
} from "./use-management-org";
import { EMPLOYEE_STATUSES } from "./types";
import type {
  ManagementEmployeeWithRefs,
  ManagementEmployeeDetails,
  ManagementEmployeeStatus,
  ManagementBgv,
  ManagementProbation,
} from "./types";
import { EmployeeDetailsForm } from "./employee-details-form";
import type { OpenSection } from "./org-lists";
import { MIcon, NoDataFound, errorText, useManagementColors } from "./ui";

/** The four BGV states, worded the way the register shows them. */
const BGV_LABEL: Record<string, string> = {
  "not-started": "Not Verified",
  "in-progress": "In Progress",
  verified: "Verified",
  flagged: "Flagged",
};

/**
 * Where someone is in their first months, worded as the register shows it.
 *
 * A missing row is not "confirmed" — it means nobody has set a probation
 * window for that person — so the column shows an em dash rather than
 * inventing a stage for everyone the moment the page loads.
 */
const STAGE_LABEL: Record<string, string> = {
  ongoing: "Probation",
  extended: "Probation (extended)",
  confirmed: "Confirmed",
};

/**
 * The four employment states and how the register colours them.
 *
 * Green for the people who count today, amber for the two reversible-ish
 * states, red for a dismissal — so a glance down the column reads as a
 * temperature rather than four words that all look alike.
 */
const STATUS_LABEL: Record<ManagementEmployeeStatus, string> = {
  active: "Active",
  inactive: "Inactive",
  left: "Left",
  terminated: "Terminated",
};

/** Which colour token each state uses; resolved against the theme below. */
const STATUS_TONE: Record<ManagementEmployeeStatus, "green" | "amber" | "red"> =
  {
    active: "green",
    inactive: "amber",
    left: "amber",
    terminated: "red",
  };

/** `06 Oct 2025`, or an em dash when the date was never filled in. */
function joinDate(value: string | null | undefined): string {
  return value ? dayjs(value).format("DD MMM YYYY") : "—";
}

export function ManagementEmployeesScreen({
  onOpenSection,
}: {
  onOpenSection: OpenSection;
}) {
  const c = useManagementColors();
  const { message, modal } = App.useApp();
  const router = useRouter();
  const searchParams = useSearchParams();

  const { data: employees, isLoading } = useManagementEmployees();
  const { data: bgvRows } = useManagementBgv();
  const { data: probationRows } = useManagementProbation();
  const { data: detailRows } = useManagementEmployeeDetails();
  const { data: branches } = useManagementBranches();
  const { data: departments } = useManagementDepartments();
  const { data: shifts } = useManagementShifts();

  const setStatus = useSetManagementEmployeeStatus();

  const [selected, setSelected] = useState<string[]>([]);
  /**
   * What the details form is showing. `null` means closed; a row means that
   * person; `"new"` means a blank form for someone who does not exist yet.
   */
  const [opened, setOpened] = useState<ManagementEmployeeWithRefs | "new" | null>(
    null,
  );

  /**
   * The narrowing another screen may have arrived with.
   *
   * Departments, Designations and Manage Branch each show a headcount, and
   * clicking one lands here with that question already asked. Reading it from
   * the URL rather than from state means the narrowed register is a link
   * somebody can send.
   */
  const narrowBy = {
    department: searchParams.get("department"),
    designation: searchParams.get("designation"),
    branch: searchParams.get("branch"),
  };
  const narrowed =
    narrowBy.department ?? narrowBy.designation ?? narrowBy.branch;
  const narrowedLabel = narrowBy.department
    ? "Department"
    : narrowBy.designation
      ? "Designation"
      : narrowBy.branch
        ? "Branch"
        : null;

  const clearNarrow = () => {
    const next = new URLSearchParams(searchParams.toString());
    for (const k of ["department", "designation", "branch"]) next.delete(k);
    const qs = next.toString();
    router.replace(qs ? `/apps/management?${qs}` : "/apps/management");
  };

  const all = useMemo(() => employees ?? [], [employees]);

  /**
   * Matched case-folded and trimmed, because a designation is free text on
   * the employee row — "Senior Video Editor " and the list's own spelling are
   * the same job, and a filter that disagreed would show an empty register
   * next to a count that said four.
   *
   * Leavers are dropped while a narrowing is in force, and only then. The
   * register's own job is to show everyone ever on the books, but the numbers
   * that link here count the people who are here — so arriving from a "6" and
   * finding seven rows would make one of the two screens a liar. Clearing the
   * chip brings the full register back.
   */
  const rows = useMemo(() => {
    const same = (a: string | null | undefined, b: string) =>
      (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();
    if (narrowBy.department)
      return all.filter(
        (r) => r.active && same(r.department?.name, narrowBy.department!),
      );
    if (narrowBy.designation)
      return all.filter(
        (r) => r.active && same(r.designation, narrowBy.designation!),
      );
    if (narrowBy.branch)
      return all.filter(
        (r) => r.active && same(r.branch?.name, narrowBy.branch!),
      );
    return all;
  }, [all, narrowBy.department, narrowBy.designation, narrowBy.branch]);

  /** BGV lives in its own table, so the column reads from a lookup. */
  const bgvOf = useMemo(() => {
    const map = new Map<string, ManagementBgv>();
    for (const row of (bgvRows ?? []) as ManagementBgv[]) {
      map.set(row.employee_id, row);
    }
    return map;
  }, [bgvRows]);

  /** Probation is a second satellite table, read the same way. */
  const stageOf = useMemo(() => {
    const map = new Map<string, ManagementProbation>();
    for (const row of (probationRows ?? []) as ManagementProbation[]) {
      map.set(row.employee_id, row);
    }
    return map;
  }, [probationRows]);

  /** The detail rows, so opening someone is instant rather than a fetch. */
  const detailsOf = useMemo(() => {
    const map = new Map<string, ManagementEmployeeDetails>();
    for (const row of (detailRows ?? []) as ManagementEmployeeDetails[]) {
      map.set(row.employee_id, row);
    }
    return map;
  }, [detailRows]);

  const activeCount = rows.filter((r) => r.active).length;


  /** Column filters are built from the data rather than hardcoded. */
  const uniqueFilters = (pick: (r: ManagementEmployeeWithRefs) => string | null) => {
    const seen = new Set<string>();
    for (const r of rows) {
      const v = pick(r);
      if (v) seen.add(v);
    }
    return [...seen].sort().map((v) => ({ text: v, value: v }));
  };

  /**
   * Moves someone between the four states.
   *
   * Only the two endings ask first, and only on the way in: switching someone
   * off for a month is routine and reversible, marking them as having left is
   * the thing payroll and the leaver reports are counted from. Nothing is ever
   * deleted — the punches and payslips already recorded stay either way.
   */
  const changeStatus = (
    row: ManagementEmployeeWithRefs,
    next: ManagementEmployeeStatus,
  ) => {
    if (next === row.status) return;
    const run = () =>
      setStatus
        .mutateAsync({
          id: row.id,
          status: next,
          exit_date:
            next === "left" || next === "terminated"
              ? dayjs().format("YYYY-MM-DD")
              : null,
        })
        .then(() =>
          message.success(`${row.name} marked ${STATUS_LABEL[next].toLowerCase()}.`),
        )
        .catch((e: unknown) => message.error(errorText(e)));

    const ending = next === "left" || next === "terminated";
    if (!ending) return run();

    modal.confirm({
      title: `Mark ${row.name} as ${STATUS_LABEL[next].toLowerCase()}?`,
      content: `Today becomes their exit date, and they stop appearing in attendance and payroll from now on. Punches and payslips already recorded are kept, so past months still add up.`,
      okText: STATUS_LABEL[next],
      okButtonProps: { danger: true },
      onOk: run,
    });
  };

  const exportCsv = () => {
    const pick = selected.length
      ? rows.filter((r) => selected.includes(r.id))
      : rows;
    const head = [
      "Employee Code",
      "Employee",
      "Master Branch",
      "Designation",
      "Department",
      "Date of Joining",
      "Employee Stage",
      "Status",
      "Background Verification",
    ];
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const body = pick.map((r) =>
      [
        r.emp_code,
        r.name,
        r.branch?.name ?? "",
        r.designation ?? "",
        r.department?.name ?? "",
        r.doj ?? "",
        STAGE_LABEL[stageOf.get(r.id)?.status ?? ""] ?? "",
        STATUS_LABEL[r.status as ManagementEmployeeStatus] ?? r.status,
        BGV_LABEL[bgvOf.get(r.id)?.status ?? "not-started"],
      ]
        .map((v) => esc(String(v)))
        .join(","),
    );
    const blob = new Blob([[head.map(esc).join(","), ...body].join("\r\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `employees-${dayjs().format("YYYY-MM-DD")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    message.success(`${pick.length} ${pick.length === 1 ? "row" : "rows"} exported.`);
  };

  const columns: ColumnsType<ManagementEmployeeWithRefs> = [
    {
      title: "Employee",
      dataIndex: "name",
      width: 190,
      sorter: (a, b) => a.name.localeCompare(b.name),
      filters: uniqueFilters((r) => r.name),
      filterSearch: true,
      onFilter: (v, r) => r.name === v,
      render: (_, r) => (
        <div>
          <div style={{ fontWeight: 500, color: c.text }}>{r.name}</div>
          <div style={{ fontSize: 12, color: c.textTertiary }}>{r.emp_code}</div>
        </div>
      ),
    },
    {
      title: "Master Branch",
      dataIndex: ["branch", "name"],
      width: 230,
      sorter: (a, b) =>
        (a.branch?.name ?? "").localeCompare(b.branch?.name ?? ""),
      filters: uniqueFilters((r) => r.branch?.name ?? null),
      onFilter: (v, r) => (r.branch?.name ?? "") === v,
      render: (_, r) =>
        r.branch?.name ? (
          <button
            type="button"
            onClick={() => onOpenSection("branches")}
            style={{
              all: "unset",
              cursor: "pointer",
              color: c.blue,
              textDecoration: "underline",
            }}
          >
            {r.branch.name}
          </button>
        ) : (
          <span style={{ color: c.textTertiary }}>—</span>
        ),
    },
    {
      title: "Roles",
      dataIndex: "designation",
      width: 180,
      sorter: (a, b) =>
        (a.designation ?? "").localeCompare(b.designation ?? ""),
      filters: uniqueFilters((r) => r.designation || null),
      filterSearch: true,
      onFilter: (v, r) => (r.designation ?? "") === v,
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
      title: "Date of Joining",
      dataIndex: "doj",
      width: 135,
      sorter: (a, b) => (a.doj ?? "").localeCompare(b.doj ?? ""),
      render: (_, r) => (
        <span style={{ color: r.doj ? c.text : c.textTertiary }}>
          {joinDate(r.doj)}
        </span>
      ),
    },
    {
      title: "Employee Stage",
      key: "stage",
      width: 150,
      filters: Object.entries(STAGE_LABEL).map(([value, text]) => ({
        text,
        value,
      })),
      onFilter: (v, r) => (stageOf.get(r.id)?.status ?? "") === v,
      render: (_, r) => {
        const row = stageOf.get(r.id);
        if (!row) return <span style={{ color: c.textTertiary }}>—</span>;
        const confirmed = row.status === "confirmed";
        // The end of the window is months after the start, so it is derived
        // rather than stored — one less field to keep in step.
        const ends =
          row.start_date && !confirmed
            ? dayjs(row.start_date).add(row.months, "month")
            : null;
        return (
          <Tooltip
            title={
              ends ? `Probation ends ${ends.format("DD MMM YYYY")}` : undefined
            }
          >
            <span
              style={{
                color: confirmed ? c.green : c.amber,
                fontWeight: 500,
                whiteSpace: "nowrap",
              }}
            >
              {STAGE_LABEL[row.status] ?? row.status}
            </span>
          </Tooltip>
        );
      },
    },
    {
      title: "Tags",
      dataIndex: "status",
      width: 125,
      filters: EMPLOYEE_STATUSES.map((v) => ({ text: STATUS_LABEL[v], value: v })),
      onFilter: (v, r) => r.status === v,
      render: (_, r) => {
        const current = r.status as ManagementEmployeeStatus;
        return (
          <Dropdown
            trigger={["click"]}
            placement="bottomLeft"
            /*
              A radio list rather than a menu of commands: these four are one
              choice with one answer, and the dot shows which answer is in
              force without having to read the row's colour first.
            */
            popupRender={() => (
              <div
                style={{
                  background: c.panel,
                  border: `1px solid ${c.hair}`,
                  borderRadius: 10,
                  padding: 6,
                  boxShadow: "0 6px 20px rgba(0,0,0,.10)",
                  minWidth: 150,
                }}
              >
                {EMPLOYEE_STATUSES.map((value) => {
                  const tone = c[STATUS_TONE[value]];
                  const on = value === current;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => changeStatus(r, value)}
                      style={{
                        all: "unset",
                        boxSizing: "border-box",
                        width: "100%",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        padding: "7px 10px",
                        borderRadius: 7,
                        color: tone,
                        fontSize: 13,
                      }}
                    >
                      <span
                        style={{
                          width: 15,
                          height: 15,
                          flex: "0 0 15px",
                          borderRadius: "50%",
                          border: `2px solid ${on ? c.blue : c.hair}`,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        {on && (
                          <span
                            style={{
                              width: 7,
                              height: 7,
                              borderRadius: "50%",
                              background: c.blue,
                            }}
                          />
                        )}
                      </span>
                      {STATUS_LABEL[value]}
                    </button>
                  );
                })}
              </div>
            )}
          >
            <button
              type="button"
              style={{
                all: "unset",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                color: c[STATUS_TONE[current]],
                fontSize: 13,
              }}
            >
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: "50%",
                  background: c[STATUS_TONE[current]],
                }}
              />
              {STATUS_LABEL[current] ?? r.status}
              <MIcon name="expand_more" size={16} color={c.textTertiary} />
            </button>
          </Dropdown>
        );
      },
    },
    {
      title: "Background Verification",
      key: "bgv",
      width: 180,
      filters: Object.entries(BGV_LABEL).map(([value, text]) => ({ text, value })),
      onFilter: (v, r) => (bgvOf.get(r.id)?.status ?? "not-started") === v,
      render: (_, r) => {
        const status = bgvOf.get(r.id)?.status ?? "not-started";
        const verified = status === "verified";
        const flagged = status === "flagged";
        return (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              padding: "3px 9px",
              borderRadius: 999,
              fontSize: 12,
              border: `1px solid ${c.hair}`,
              color: flagged ? c.red : verified ? c.green : c.textSecondary,
              background: flagged
                ? c.redSoft
                : verified
                  ? c.greenSoft
                  : "transparent",
            }}
          >
            <MIcon
              name={verified ? "verified" : flagged ? "report" : "visibility"}
              size={14}
            />
            {BGV_LABEL[status]}
          </span>
        );
      },
    },
    {
      title: "Action",
      key: "action",
      width: 60,
      // Pinned so the row menu stays reachable when the register is scrolled
      // sideways on a narrow window.
      fixed: "right",
      render: (_, r) => (
        <Dropdown
          trigger={["click"]}
          menu={{
            items: [
              {
                key: "details",
                label: "View / edit details",
                onClick: () => setOpened(r),
              },
              {
                key: "bgv",
                label: "Background verification",
                onClick: () => onOpenSection("bgv"),
              },
              { type: "divider" },
              {
                key: "toggle",
                label: r.active ? "Mark inactive" : "Mark active",
                onClick: () =>
                  changeStatus(r, r.active ? "inactive" : "active"),
              },
              {
                key: "left",
                label: "Mark as left",
                danger: true,
                disabled: r.status === "left",
                onClick: () => changeStatus(r, "left"),
              },
            ],
          }}
        >
          <Button type="text" icon={<MIcon name="more_vert" size={18} />} />
        </Dropdown>
      ),
    },
  ];

  return (
    <div>
      {narrowed && narrowedLabel ? (
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            marginBottom: 12,
            padding: "6px 8px 6px 12px",
            borderRadius: 999,
            border: `1px solid ${c.hair}`,
            background: c.blueSoft,
            fontSize: 13,
            color: c.text,
          }}
        >
          <span style={{ color: c.textSecondary }}>{narrowedLabel}:</span>
          <strong style={{ fontWeight: 600 }}>{narrowed}</strong>
          <span style={{ color: c.textTertiary, fontSize: 12 }}>
            · currently employed
          </span>
          <Button
            type="text"
            size="small"
            aria-label="Show everyone again"
            onClick={clearNarrow}
            icon={<MIcon name="close" size={16} />}
          />
        </div>
      ) : null}

      {/*
        The register's own nudge toward the verification screen. It points at
        a screen in this module — there is nothing here to buy.
      */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "14px 16px",
          marginBottom: 16,
          borderRadius: 10,
          border: `1px solid ${c.hair}`,
          background: c.blueSoft,
        }}
      >
        <MIcon name="shield_person" size={22} color={c.blue} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, color: c.text }}>
            Know who you&apos;re hiring — verify your employees
          </div>
          <div style={{ fontSize: 13, color: c.textSecondary }}>
            Identity, address, court records and past employers, tracked per
            person.
          </div>
        </div>
        <Button type="primary" onClick={() => onOpenSection("bgv")}>
          Get Started
        </Button>
      </div>

      <div
        style={{
          border: `1px solid ${c.hair}`,
          borderRadius: 12,
          background: c.panel,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
            padding: "14px 16px",
            borderBottom: `1px solid ${c.hair}`,
          }}
        >
          <span style={{ fontWeight: 600, color: c.text }}>
            Total Active Employees{" "}
            <span style={{ fontSize: 16 }}>{activeCount}</span>
          </span>
          <span style={{ flex: 1 }} />
          <Button
            type="link"
            onClick={() => onOpenSection("attendance-permission")}
            style={{ paddingInline: 0 }}
          >
            Attendance Permission{" "}
            <MIcon name="north_east" size={14} style={{ marginLeft: 2 }} />
          </Button>
          <Button
            type="primary"
            icon={<MIcon name="add" size={16} />}
            onClick={() => setOpened("new")}
          >
            Add Employee
          </Button>
          <Dropdown
            trigger={["click"]}
            menu={{
              items: [
                {
                  key: "export",
                  label: selected.length
                    ? `Export ${selected.length} selected to CSV`
                    : "Export all to CSV",
                  onClick: exportCsv,
                },
                {
                  key: "permission",
                  label: "Attendance permission",
                  onClick: () => onOpenSection("attendance-permission"),
                },
              ],
            }}
          >
            <Button>
              Actions <MIcon name="expand_more" size={16} />
            </Button>
          </Dropdown>
        </div>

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
          pagination={{
            defaultPageSize: 10,
            showSizeChanger: true,
            pageSizeOptions: [10, 25, 50, 100],
            showTotal: (total, range) =>
              `Showing ${range[0]} - ${range[1]} of ${total} Results`,
          }}
          scroll={{ x: 1230 }}
        />
      </div>

      {/*
        Keyed and mounted only while open. antd keeps a form's store alive for
        the lifetime of the `useForm` instance, so reusing one modal across
        people left the previous person's values in the fields behind the new
        name. A fresh instance per person is the fix.
      */}
      {opened !== null && (
        <EmployeeDetailsForm
          key={opened === "new" ? "new" : opened.id}
          employee={opened === "new" ? null : opened}
          details={opened === "new" ? undefined : detailsOf.get(opened.id)}
          branches={branches ?? []}
          departments={departments ?? []}
          shifts={shifts ?? []}
          onClose={() => setOpened(null)}
        />
      )}

    </div>
  );
}
