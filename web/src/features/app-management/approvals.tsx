"use client";

/**
 * Approval Requests — leave, regularisations, overtime and advances.
 *
 * Three tabs, filtered by *when the request was raised* rather than by the
 * dates it is about. That distinction is in the subtitle on purpose: a leave
 * request for next March submitted today belongs in today's queue, and a
 * manager looking for "what landed this week" should not have to think about
 * which dates the leave covers.
 *
 * Two approval levels are shown separately from the verdict. `status` is the
 * answer the employee gets; L1 and L2 are who got there first, which is the
 * column somebody looks at when a decision is questioned.
 */

import { useMemo, useState } from "react";
import {
  App,
  Button,
  DatePicker,
  Input,
  Select,
  Table,
  Tabs,
  Tooltip,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs, { type Dayjs } from "dayjs";
import { useManagementEmployees } from "./use-management-employees";
import {
  useDecideManagementApproval,
  useManagementApprovals,
  useManagementLeaveTypes,
} from "./use-management-leave";
import type {
  ApprovalStatus,
  ManagementApproval,
  ManagementEmployeeWithRefs,
} from "./types";
import { days } from "./leave-templates";
import {
  MANAGEMENT_PAGINATION,
  MIcon,
  ManagementCard,
  ManagementChip,
  NoDataFound,
  errorText,
  useManagementColors,
} from "./ui";

const TYPE_LABEL: Record<string, string> = {
  leave: "Leave",
  regularisation: "Regularisation",
  overtime: "Overtime",
  advance: "Advance",
};

const MODE_LABEL: Record<string, string> = {
  web: "Web",
  mobile: "Mobile",
  admin: "Admin",
  biometric: "Biometric",
};

/** The default window: the last three months of submissions. */
const DEFAULT_RANGE: [Dayjs, Dayjs] = [
  dayjs().subtract(3, "month"),
  dayjs(),
];

export function ManagementApprovalRequestsScreen() {
  const c = useManagementColors();
  const { message } = App.useApp();
  const { data: approvals = [], isLoading } = useManagementApprovals();
  const { data: employees = [] } = useManagementEmployees();
  const { data: types = [] } = useManagementLeaveTypes();
  const decide = useDecideManagementApproval();

  const [tab, setTab] = useState<ApprovalStatus>("pending");
  const [range, setRange] = useState<[Dayjs, Dayjs] | null>(DEFAULT_RANGE);
  const [kind, setKind] = useState<string | undefined>();
  /** What is typed, and what has been searched for. Two states on purpose: */
  /** the Search button is what applies it, as it does in the source app. */
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);

  const employeeById = useMemo(
    () => new Map(employees.map((e) => [e.id, e])),
    [employees],
  );
  const typeById = useMemo(() => new Map(types.map((t) => [t.id, t])), [types]);

  /** Everything the filters allow, before the tab narrows it to one status. */
  const inWindow = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return approvals.filter((a) => {
      if (range) {
        const at = dayjs(a.raised_at);
        if (at.isBefore(range[0].startOf("day"))) return false;
        if (at.isAfter(range[1].endOf("day"))) return false;
      }
      if (kind && a.request_type !== kind) return false;
      if (needle) {
        const e = employeeById.get(a.employee_id);
        const hay = `${e?.name ?? ""} ${e?.emp_code ?? ""}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [approvals, range, kind, query, employeeById]);

  const counts = useMemo(
    () => ({
      pending: inWindow.filter((a) => a.status === "pending").length,
      approved: inWindow.filter((a) => a.status === "approved").length,
      rejected: inWindow.filter((a) => a.status === "rejected").length,
    }),
    [inWindow],
  );

  const rows = useMemo(
    () => inWindow.filter((a) => a.status === tab),
    [inWindow, tab],
  );

  const settle = (ids: string[], status: "approved" | "rejected") => {
    void Promise.all(
      ids.map((id) => decide.mutateAsync({ id, status })),
    )
      .then(() => {
        message.success(
          `${ids.length} ${ids.length === 1 ? "request" : "requests"} ${status}.`,
        );
        setSelected([]);
      })
      .catch((e: unknown) => message.error(errorText(e)));
  };

  const level = (status: string, by: string | null, at: string | null) => {
    if (status === "skipped") {
      return <span style={{ color: c.textTertiary }}>Not required</span>;
    }
    if (status === "pending") {
      return <ManagementChip tone="amber">Waiting</ManagementChip>;
    }
    const chip = (
      <ManagementChip tone={status === "approved" ? "green" : "red"}>
        {status === "approved" ? "Approved" : "Rejected"}
      </ManagementChip>
    );
    return at ? (
      <Tooltip title={dayjs(at).format("DD MMM YYYY, HH:mm")}>
        <span>{chip}</span>
      </Tooltip>
    ) : (
      chip
    );
  };

  const columns: ColumnsType<ManagementApproval> = [
    {
      title: "Type",
      dataIndex: "request_type",
      width: 140,
      fixed: "left",
      render: (v: string) => (
        <ManagementChip tone={v === "leave" ? "blue" : "grey"}>
          {TYPE_LABEL[v] ?? v}
        </ManagementChip>
      ),
    },
    {
      title: "Requested by",
      dataIndex: "employee_id",
      width: 200,
      render: (v: string) => {
        const e: ManagementEmployeeWithRefs | undefined = employeeById.get(v);
        return (
          <div>
            <div style={{ fontWeight: 500, color: c.text }}>
              {e?.name ?? "Unknown"}
            </div>
            <div style={{ fontSize: 12, color: c.textTertiary }}>
              {e?.emp_code ?? "—"}
              {e?.department?.name ? ` · ${e.department.name}` : ""}
            </div>
          </div>
        );
      },
    },
    {
      title: "Details",
      key: "details",
      width: 280,
      render: (_, r) => {
        const t = r.leave_type_id ? typeById.get(r.leave_type_id) : null;
        const span =
          r.from_date && r.to_date
            ? r.from_date === r.to_date
              ? dayjs(r.from_date).format("DD MMM YYYY")
              : `${dayjs(r.from_date).format("DD MMM")} – ${dayjs(r.to_date).format("DD MMM YYYY")}`
            : null;
        return (
          <div>
            <div style={{ color: c.text }}>
              {t ? `${t.name}` : r.detail || "—"}
              {r.days ? (
                <span style={{ color: c.textSecondary }}>
                  {" "}
                  · {days(r.days)} {Number(r.days) === 1 ? "day" : "days"}
                </span>
              ) : null}
            </div>
            <div style={{ fontSize: 12, color: c.textTertiary }}>
              {span ? `${span}` : ""}
              {span && r.reason ? " · " : ""}
              {r.reason}
              {!span && !r.reason
                ? `Raised ${dayjs(r.raised_at).format("DD MMM YYYY")}`
                : ""}
            </div>
          </div>
        );
      },
    },
    {
      title: "Mode",
      dataIndex: "mode",
      width: 110,
      render: (v: string) => (
        <span style={{ color: c.textSecondary }}>{MODE_LABEL[v] ?? v}</span>
      ),
    },
    {
      title: "L1 Approval",
      key: "l1",
      width: 130,
      render: (_, r) => level(r.l1_status, r.l1_by, r.l1_at),
    },
    {
      title: "L2 Approval",
      key: "l2",
      width: 130,
      render: (_, r) => level(r.l2_status, r.l2_by, r.l2_at),
    },
    {
      title: "Status",
      dataIndex: "status",
      width: 120,
      render: (v: string, r) => {
        const chip = (
          <ManagementChip
            tone={
              v === "approved" ? "green" : v === "rejected" ? "red" : "amber"
            }
          >
            {v === "approved"
              ? "Approved"
              : v === "rejected"
                ? "Rejected"
                : "Pending"}
          </ManagementChip>
        );
        return r.decided_at ? (
          <Tooltip title={dayjs(r.decided_at).format("DD MMM YYYY, HH:mm")}>
            <span>{chip}</span>
          </Tooltip>
        ) : (
          chip
        );
      },
    },
    {
      title: "Actions",
      key: "action",
      width: 170,
      align: "right",
      fixed: "right",
      render: (_, r) =>
        r.status === "pending" ? (
          <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
            <Button
              size="small"
              type="primary"
              onClick={() => settle([r.id], "approved")}
            >
              Approve
            </Button>
            <Button size="small" danger onClick={() => settle([r.id], "rejected")}>
              Reject
            </Button>
          </div>
        ) : (
          <span style={{ color: c.textTertiary }}>
            {r.decided_at ? dayjs(r.decided_at).format("DD-MM-YYYY") : "—"}
          </span>
        ),
    },
  ];

  return (
    <ManagementCard
      title="Approval Requests"
      subtitle="View requests based on their submission date, regardless of the actual leave dates"
      note={
        selected.length ? (
          <ManagementChip tone="blue">{selected.length} selected</ManagementChip>
        ) : null
      }
      actions={
        selected.length ? (
          <div style={{ display: "flex", gap: 8 }}>
            <Button danger onClick={() => settle(selected, "rejected")}>
              Reject {selected.length}
            </Button>
            <Button type="primary" onClick={() => settle(selected, "approved")}>
              Approve {selected.length}
            </Button>
          </div>
        ) : null
      }
    >
      <div style={{ padding: "12px 16px 0" }}>
        <div
          style={{
            display: "flex",
            gap: 10,
            flexWrap: "wrap",
            alignItems: "center",
            marginBottom: 12,
          }}
        >
          <DatePicker.RangePicker
            value={range}
            onChange={(v) => setRange(v as [Dayjs, Dayjs] | null)}
            format="DD MMM YYYY"
            allowClear
          />
          <Select
            value={kind}
            onChange={setKind}
            placeholder="Choose One"
            allowClear
            style={{ width: 190 }}
            options={Object.entries(TYPE_LABEL).map(([value, label]) => ({
              value,
              label,
            }))}
          />
          <Input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onPressEnter={() => setQuery(typed)}
            placeholder="Write Employee Name"
            prefix={<MIcon name="search" size={16} color={c.textTertiary} />}
            style={{ width: 230 }}
            allowClear
          />
          <Button type="primary" onClick={() => setQuery(typed)}>
            Search
          </Button>
          <Button
            onClick={() => {
              setTyped("");
              setQuery("");
              setKind(undefined);
              setRange(DEFAULT_RANGE);
            }}
          >
            Clear
          </Button>
        </div>

        <Tabs
          activeKey={tab}
          onChange={(k) => {
            setTab(k as ApprovalStatus);
            setSelected([]);
          }}
          items={(["pending", "approved", "rejected"] as const).map((k) => ({
            key: k,
            label: (
              <span style={{ display: "inline-flex", gap: 8 }}>
                {k === "pending"
                  ? "Pending"
                  : k === "approved"
                    ? "Approved"
                    : "Rejected"}
                <ManagementChip
                  tone={
                    k === "pending" && counts.pending ? "amber" : "grey"
                  }
                >
                  {counts[k]}
                </ManagementChip>
              </span>
            ),
          }))}
          style={{ marginBottom: 0 }}
        />
      </div>

      <Table<ManagementApproval>
        rowKey="id"
        size="middle"
        loading={isLoading}
        dataSource={rows}
        columns={columns}
        rowSelection={
          tab === "pending"
            ? {
                selectedRowKeys: selected,
                onChange: (keys) => setSelected(keys as string[]),
              }
            : undefined
        }
        locale={{
          emptyText: (
            <NoDataFound
              label={
                query || kind
                  ? "Nothing matches that search"
                  : `No ${tab} requests in this window`
              }
            />
          ),
        }}
        pagination={MANAGEMENT_PAGINATION}
        scroll={{ x: 1460 }}
      />
    </ManagementCard>
  );
}
