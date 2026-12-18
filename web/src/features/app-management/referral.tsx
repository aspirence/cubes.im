"use client";

/**
 * Refer & Earn.
 *
 * A hero that states the offer, then the activity behind it in three tabs:
 * the leads passed on, every movement of the wallet, and the requests to move
 * that wallet into a bank. Laid out as the source page lays it out, down to
 * the little shop-to-shop illustration — it is the part of the page that
 * explains the offer faster than the sentence above it does.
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
  Tabs,
  Tooltip,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs from "dayjs";
import {
  useCreateManagementReferral,
  useCreateManagementWalletEntry,
  useCreateManagementWithdrawal,
  useDeleteManagementReferral,
  useManagementReferrals,
  useManagementWallet,
  useManagementWithdrawals,
  useUpdateManagementReferral,
  useUpdateManagementWithdrawal,
} from "./use-management-referral";
import type {
  ManagementReferral,
  ManagementWalletEntry,
  ManagementWithdrawal,
} from "./types";
import {
  REFERRAL_REWARD,
  referralStats,
  walletBalance,
  withdrawable,
} from "./referral-math";
import {
  MANAGEMENT_PAGINATION,
  MIcon,
  ManagementCard,
  ManagementChip,
  NoDataFound,
  errorText,
  useManagementColors,
} from "./ui";

/** `₹ 3,000.00` — the hero and the wallet both show paise, as the source does. */
function money(n: number | string | null | undefined): string {
  const v = Number(n ?? 0);
  if (!Number.isFinite(v)) return "-";
  return `₹ ${v.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** `₹ 3,000` — whole rupees, for the headline figure. */
function rupees(n: number): string {
  return `₹ ${Math.round(n).toLocaleString("en-IN")}`;
}

function onDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = dayjs(iso);
  return d.isValid() ? d.format("DD MMM YYYY") : "-";
}

function onDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = dayjs(iso);
  return d.isValid() ? d.format("DD MMM YYYY, hh:mm A") : "-";
}

const LEAD_STATES: Record<
  string,
  { label: string; tone: "grey" | "blue" | "green" | "amber" | "red" }
> = {
  new: { label: "New", tone: "blue" },
  contacted: { label: "Contacted", tone: "amber" },
  purchased: { label: "Purchased", tone: "green" },
  lost: { label: "Lost", tone: "red" },
};

const WITHDRAWAL_STATES: Record<
  string,
  { label: string; tone: "grey" | "blue" | "green" | "amber" | "red" }
> = {
  pending: { label: "Pending", tone: "amber" },
  processing: { label: "Processing", tone: "blue" },
  paid: { label: "Paid", tone: "green" },
  rejected: { label: "Rejected", tone: "red" },
};

/* ------------------------------------------------------------------ */
/* The hero                                                            */
/* ------------------------------------------------------------------ */

/**
 * The shop-to-shop picture from the source page.
 *
 * Inline SVG rather than an image so it takes the theme's colours and stays
 * sharp on the wall screen this module is often read from.
 */
function ReferralStory() {
  const c = useManagementColors();
  return (
    <svg
      viewBox="0 0 340 150"
      role="img"
      aria-label="Share a lead, our team calls, they purchase, you earn cashback"
      style={{ width: "100%", maxWidth: 420, height: "auto" }}
    >
      <line
        x1="104"
        y1="80"
        x2="238"
        y2="80"
        stroke={c.hair}
        strokeWidth="2"
        strokeDasharray="5 5"
      />
      {[
        { x: 24, label: "Your business", fill: c.blue, soft: c.blueSoft },
        { x: 244, label: "Their business", fill: c.green, soft: c.greenSoft },
      ].map((shop) => (
        <g key={shop.label} transform={`translate(${shop.x}, 46)`}>
          <rect width="72" height="13" rx="3" fill={shop.fill} />
          {[18, 36, 54].map((x) => (
            <line
              key={x}
              x1={x}
              y1="1.5"
              x2={x}
              y2="11.5"
              stroke={shop.soft}
              strokeWidth="1.5"
            />
          ))}
          <rect
            x="5"
            y="13"
            width="62"
            height="40"
            rx="3"
            fill={shop.soft}
            stroke={c.hair}
          />
          <rect x="26" y="29" width="20" height="24" rx="2" fill={shop.fill} />
          <rect x="12" y="22" width="12" height="9" rx="1.5" fill={c.panel} />
          <rect x="48" y="22" width="12" height="9" rx="1.5" fill={c.panel} />
          <text
            x="36"
            y="68"
            textAnchor="middle"
            fill={c.textTertiary}
            fontSize="11"
          >
            {shop.label}
          </text>
        </g>
      ))}
      <g transform="translate(60, 36)">
        <text textAnchor="middle" fill={c.green} fontSize="13" fontWeight="600">
          +{rupees(REFERRAL_REWARD)}
        </text>
      </g>
      <g transform="translate(96, 71)">
        <rect width="52" height="18" rx="9" fill={c.blueSoft} />
        <text
          x="26"
          y="12.5"
          textAnchor="middle"
          fill={c.blue}
          fontSize="10"
          fontWeight="600"
        >
          New Lead
        </text>
      </g>
      <g transform="translate(280, 37)">
        <rect x="-30" y="-8" width="60" height="16" rx="8" fill={c.greenSoft} />
        <text
          y="2.8"
          textAnchor="middle"
          fill={c.green}
          fontSize="9.5"
          fontWeight="600"
        >
          Purchased ✓
        </text>
      </g>
      <g transform="translate(276, 84)">
        <circle r="10" fill={c.amberSoft} stroke={c.amber} />
        <text
          y="3.5"
          textAnchor="middle"
          fill={c.amber}
          fontSize="11"
          fontWeight="600"
        >
          ₹
        </text>
      </g>
    </svg>
  );
}

function ReferralHero({
  balance,
  onRefer,
}: {
  balance: number;
  onRefer: () => void;
}) {
  const c = useManagementColors();
  return (
    <div
      style={{
        position: "relative",
        border: `1px solid ${c.hair}`,
        borderRadius: 12,
        background: `linear-gradient(120deg, ${c.blueSoft} 0%, ${c.panel} 55%, ${c.greenSoft} 100%)`,
        padding: "26px 26px 24px",
        marginBottom: 18,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 18,
          right: 22,
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "6px 12px",
          borderRadius: 999,
          background: c.panel,
          border: `1px solid ${c.hair}`,
        }}
      >
        <span style={{ color: c.textTertiary, fontSize: 12 }}>Wallet</span>
        <span style={{ color: c.text, fontWeight: 600 }}>{money(balance)}</span>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 24,
          flexWrap: "wrap",
        }}
      >
        <div style={{ flex: "1 1 360px", minWidth: 300 }}>
          <span
            style={{
              color: c.blue,
              fontSize: 12,
              fontWeight: 600,
              letterSpacing: 0.4,
              textTransform: "uppercase",
            }}
          >
            Refer &amp; Earn
          </span>
          <h2
            style={{
              margin: "8px 0 12px",
              fontSize: 24,
              lineHeight: 1.35,
              fontWeight: 600,
              color: c.text,
            }}
          >
            You refer, they purchase.
            <br />
            You get{" "}
            <span style={{ color: c.green }}>{rupees(REFERRAL_REWARD)}</span> in
            your bank.
          </h2>
          <ManagementChip tone="green">No limits</ManagementChip>
          <div style={{ marginTop: 16 }}>
            <Button type="primary" size="large" onClick={onRefer}>
              Refer a Lead →
            </Button>
          </div>
          <p style={{ color: c.textTertiary, fontSize: 12.5, margin: "8px 0 0" }}>
            Takes 30 seconds — just their name &amp; number.
          </p>
        </div>
        <div style={{ flex: "1 1 320px", display: "flex", justifyContent: "center" }}>
          <ReferralStory />
        </div>
      </div>
    </div>
  );
}

/** One of the three figures above the tabs. */
function MiniStat({
  icon,
  tone,
  value,
  label,
}: {
  icon: string;
  tone: string;
  value: string;
  label: string;
}) {
  const c = useManagementColors();
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <span
        style={{
          width: 36,
          height: 36,
          borderRadius: 10,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          background: tone,
        }}
      >
        <MIcon name={icon} size={19} />
      </span>
      <span style={{ display: "flex", flexDirection: "column", lineHeight: 1.25 }}>
        <span style={{ color: c.text, fontWeight: 600 }}>{value}</span>
        <span style={{ color: c.textTertiary, fontSize: 12 }}>{label}</span>
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* The screen                                                          */
/* ------------------------------------------------------------------ */

export function ManagementReferralScreen() {
  const c = useManagementColors();
  const { message, modal } = App.useApp();

  const { data: leads, isLoading } = useManagementReferrals();
  const { data: wallet, isLoading: walletLoading } = useManagementWallet();
  const { data: withdrawals, isLoading: withdrawalsLoading } =
    useManagementWithdrawals();

  const createLead = useCreateManagementReferral();
  const updateLead = useUpdateManagementReferral();
  const deleteLead = useDeleteManagementReferral();
  const createEntry = useCreateManagementWalletEntry();
  const createWithdrawal = useCreateManagementWithdrawal();
  const updateWithdrawal = useUpdateManagementWithdrawal();

  const [tab, setTab] = useState("leads");
  const [referring, setReferring] = useState(false);
  const [cashingOut, setCashingOut] = useState(false);

  const stats = useMemo(() => referralStats(leads ?? []), [leads]);
  const balance = useMemo(() => walletBalance(wallet ?? []), [wallet]);
  const free = useMemo(
    () => withdrawable(balance, withdrawals ?? []),
    [balance, withdrawals],
  );

  /**
   * Moving a lead to Purchased pays it, and moving it away takes that back.
   *
   * Both in one place because they have to agree: a lead marked purchased by
   * mistake and corrected must leave the wallet where it started, or the
   * balance drifts a reward at a time with nothing on screen explaining it.
   */
  const setLeadStatus = async (lead: ManagementReferral, status: string) => {
    const wasPaid = lead.status === "purchased";
    const nowPaid = status === "purchased";
    try {
      await updateLead.mutateAsync({
        id: lead.id,
        patch: { status, cashback: nowPaid ? REFERRAL_REWARD : 0 },
      });
      if (nowPaid && !wasPaid) {
        await createEntry.mutateAsync({
          kind: "credit",
          amount: REFERRAL_REWARD,
          description: `Cashback for ${lead.business_name}`,
          reference: lead.id.slice(0, 8).toUpperCase(),
          referral_id: lead.id,
        });
      } else if (wasPaid && !nowPaid) {
        await createEntry.mutateAsync({
          kind: "debit",
          amount: Number(lead.cashback) || REFERRAL_REWARD,
          description: `Cashback reversed for ${lead.business_name}`,
          reference: lead.id.slice(0, 8).toUpperCase(),
          referral_id: lead.id,
        });
      }
      message.success(
        nowPaid && !wasPaid
          ? `Purchased — ${rupees(REFERRAL_REWARD)} credited.`
          : "Status updated.",
      );
    } catch (err) {
      message.error(errorText(err));
    }
  };

  const onDeleteLead = (lead: ManagementReferral) => {
    modal.confirm({
      title: "Delete this referral?",
      content:
        lead.status === "purchased"
          ? `${lead.business_name} has already earned ${money(lead.cashback)}. That credit stays in the wallet — delete the credit from Wallet History too if it was wrong.`
          : lead.business_name,
      okText: "Delete",
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteLead.mutateAsync(lead.id);
          message.success("Referral deleted.");
        } catch (err) {
          message.error(errorText(err));
        }
      },
    });
  };

  const onSettleWithdrawal = async (
    row: ManagementWithdrawal,
    status: string,
    utr: string,
  ) => {
    try {
      await updateWithdrawal.mutateAsync({
        id: row.id,
        patch: {
          status,
          utr: status === "paid" ? utr : row.utr,
          processed_on:
            status === "paid" || status === "rejected"
              ? dayjs().format("YYYY-MM-DD")
              : null,
        },
      });
      // Only a payment moves money. A rejection hands the amount back to the
      // wallet by simply not being held any more.
      if (status === "paid") {
        await createEntry.mutateAsync({
          kind: "debit",
          amount: Number(row.amount),
          description: "Withdrawal paid out",
          reference: utr,
        });
      }
      message.success(status === "paid" ? "Marked paid." : "Request updated.");
    } catch (err) {
      message.error(errorText(err));
    }
  };

  /* ---------------- My Referrals ---------------- */
  const leadColumns: ColumnsType<ManagementReferral> = [
    {
      title: "Business Name",
      dataIndex: "business_name",
      width: 200,
      fixed: "left",
      sorter: (a, b) => a.business_name.localeCompare(b.business_name),
      render: (_v, row) => (
        <div style={{ display: "flex", flexDirection: "column", lineHeight: 1.3 }}>
          <span style={{ color: c.text }}>{row.business_name}</span>
          {row.mobile ? (
            <span style={{ color: c.textTertiary, fontSize: 12 }}>
              {row.mobile}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      title: "Owner Name",
      dataIndex: "owner_name",
      width: 160,
      render: (v: string) => v || "-",
    },
    {
      title: "Status",
      dataIndex: "status",
      width: 150,
      filters: Object.entries(LEAD_STATES).map(([value, s]) => ({
        text: s.label,
        value,
      })),
      onFilter: (value, row) => row.status === value,
      render: (v: string) => {
        const s = LEAD_STATES[v] ?? { label: v, tone: "grey" as const };
        return <ManagementChip tone={s.tone}>{s.label}</ManagementChip>;
      },
    },
    {
      title: "Cashback",
      dataIndex: "cashback",
      width: 120,
      align: "right",
      sorter: (a, b) => Number(a.cashback) - Number(b.cashback),
      render: (v: number) =>
        Number(v) > 0 ? (
          <span style={{ color: c.green, fontWeight: 600 }}>{money(v)}</span>
        ) : (
          <span style={{ color: c.textTertiary }}>{money(0)}</span>
        ),
    },
    {
      title: "Referred By",
      dataIndex: "referred_by",
      width: 160,
      render: (v: string) => v || "-",
    },
    {
      title: "Referred On",
      dataIndex: "referred_on",
      width: 160,
      sorter: (a, b) => a.referred_on.localeCompare(b.referred_on),
      render: (v: string) => onDate(v),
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
              ...Object.entries(LEAD_STATES)
                .filter(([value]) => value !== row.status)
                .map(([value, s]) => ({
                  key: value,
                  label: `Mark ${s.label.toLowerCase()}`,
                })),
              { type: "divider" as const },
              { key: "delete", label: "Delete", danger: true },
            ],
            onClick: ({ key }) =>
              key === "delete" ? onDeleteLead(row) : setLeadStatus(row, key),
          }}
        >
          <Button type="text" icon={<MIcon name="more_vert" size={18} />} />
        </Dropdown>
      ),
    },
  ];

  /* ---------------- Wallet History ---------------- */
  const walletColumns: ColumnsType<ManagementWalletEntry> = [
    {
      title: "Date & Time",
      dataIndex: "created_at",
      width: 170,
      fixed: "left",
      sorter: (a, b) => a.created_at.localeCompare(b.created_at),
      render: (v: string) => onDateTime(v),
    },
    {
      title: "Type",
      dataIndex: "kind",
      width: 110,
      filters: [
        { text: "Credit", value: "credit" },
        { text: "Debit", value: "debit" },
      ],
      onFilter: (value, row) => row.kind === value,
      render: (v: string) => (
        <ManagementChip tone={v === "debit" ? "amber" : "green"}>
          {v === "debit" ? "Debit" : "Credit"}
        </ManagementChip>
      ),
    },
    {
      title: "Amount",
      dataIndex: "amount",
      width: 130,
      align: "right",
      sorter: (a, b) => Number(a.amount) - Number(b.amount),
      render: (v: number, row) => (
        <span
          style={{
            color: row.kind === "debit" ? c.amber : c.green,
            fontWeight: 600,
          }}
        >
          {row.kind === "debit" ? "−" : "+"}
          {money(v)}
        </span>
      ),
    },
    {
      title: "Description",
      dataIndex: "description",
      width: 260,
      render: (v: string) => v || "-",
    },
    {
      title: "Reference",
      dataIndex: "reference",
      width: 150,
      render: (v: string) => v || "-",
    },
  ];

  /* ---------------- Withdrawal Requests ---------------- */
  const withdrawalColumns: ColumnsType<ManagementWithdrawal> = [
    {
      title: "Requested On",
      dataIndex: "created_at",
      width: 160,
      fixed: "left",
      sorter: (a, b) => a.created_at.localeCompare(b.created_at),
      render: (v: string) => onDate(v),
    },
    {
      title: "Requested By",
      dataIndex: "requested_by",
      width: 160,
      render: (v: string) => v || "-",
    },
    {
      title: "Amount",
      dataIndex: "amount",
      width: 130,
      align: "right",
      sorter: (a, b) => Number(a.amount) - Number(b.amount),
      render: (v: number) => money(v),
    },
    {
      title: "Status",
      dataIndex: "status",
      width: 130,
      render: (v: string) => {
        const s = WITHDRAWAL_STATES[v] ?? { label: v, tone: "grey" as const };
        return <ManagementChip tone={s.tone}>{s.label}</ManagementChip>;
      },
    },
    {
      title: "UTR / Reference No.",
      dataIndex: "utr",
      width: 180,
      render: (v: string) => v || "-",
    },
    {
      title: "Remarks",
      dataIndex: "remarks",
      width: 220,
      render: (v: string) => v || "-",
    },
    {
      title: "Processed On",
      dataIndex: "processed_on",
      width: 160,
      render: (v: string | null) => onDate(v),
    },
    {
      title: "Action",
      key: "action",
      width: 90,
      render: (_v, row) =>
        row.status === "paid" || row.status === "rejected" ? (
          <span style={{ color: c.textTertiary }}>—</span>
        ) : (
          <Dropdown
            trigger={["click"]}
            menu={{
              items: [
                { key: "processing", label: "Mark processing" },
                { key: "paid", label: "Mark paid" },
                { key: "rejected", label: "Reject", danger: true },
              ],
              onClick: ({ key }) => {
                if (key !== "paid") {
                  void onSettleWithdrawal(row, key, "");
                  return;
                }
                let utr = "";
                modal.confirm({
                  title: `Pay ${money(row.amount)}`,
                  content: (
                    <>
                      <p style={{ color: c.textTertiary, marginTop: 8 }}>
                        This writes a debit to the wallet. Put the bank&apos;s
                        reference here so the two can be matched later.
                      </p>
                      <Input
                        placeholder="UTR / reference no."
                        onChange={(e) => {
                          utr = e.target.value.trim();
                        }}
                      />
                    </>
                  ),
                  okText: "Mark paid",
                  onOk: () => onSettleWithdrawal(row, "paid", utr),
                });
              },
            }}
          >
            <Button type="text" icon={<MIcon name="more_vert" size={18} />} />
          </Dropdown>
        ),
    },
  ];

  const empty = (label: string) => ({
    emptyText: <NoDataFound label={label} />,
  });

  return (
    <>
      <ReferralHero balance={balance} onRefer={() => setReferring(true)} />

      <ManagementCard
        title="Your Referral Activity"
        subtitle="Every lead you have passed on, and what it earned"
        actions={
          <>
            <div
              style={{
                display: "flex",
                gap: 22,
                flexWrap: "wrap",
                marginRight: 8,
              }}
            >
              <MiniStat
                icon="card_giftcard"
                tone={c.blueSoft}
                value={String(stats.referred)}
                label="Total Referred"
              />
              <MiniStat
                icon="check_circle"
                tone={c.greenSoft}
                value={String(stats.successful)}
                label="Successful"
              />
              <MiniStat
                icon="currency_rupee"
                tone={c.amberSoft}
                value={money(stats.earned)}
                label="Total Earned"
              />
            </div>
            <Tooltip
              title={
                free > 0
                  ? `${money(free)} is free to withdraw. The rest is already in an open request.`
                  : balance > 0
                    ? "Everything in the wallet is already in an open request."
                    : "Nothing in the wallet yet."
              }
            >
              <Button
                type="primary"
                disabled={free <= 0}
                onClick={() => setCashingOut(true)}
              >
                Withdraw
              </Button>
            </Tooltip>
          </>
        }
      >
        <Tabs
          activeKey={tab}
          onChange={setTab}
          style={{ padding: "0 16px" }}
          items={[
            {
              key: "leads",
              label: "My Referrals",
              children: (
                <Table
                  rowKey="id"
                  size="middle"
                  loading={isLoading}
                  columns={leadColumns}
                  dataSource={leads ?? []}
                  scroll={{ x: 1060 }}
                  pagination={MANAGEMENT_PAGINATION}
                  locale={empty(
                    'Nobody referred yet — use "Refer a Lead" to pass one on',
                  )}
                />
              ),
            },
            {
              key: "wallet",
              label: "Wallet History",
              children: (
                <Table
                  rowKey="id"
                  size="middle"
                  loading={walletLoading}
                  columns={walletColumns}
                  dataSource={wallet ?? []}
                  scroll={{ x: 820 }}
                  pagination={MANAGEMENT_PAGINATION}
                  locale={empty("Nothing has moved through the wallet yet")}
                />
              ),
            },
            {
              key: "withdrawals",
              label: "Withdrawal Requests",
              children: (
                <Table
                  rowKey="id"
                  size="middle"
                  loading={withdrawalsLoading}
                  columns={withdrawalColumns}
                  dataSource={withdrawals ?? []}
                  scroll={{ x: 1190 }}
                  pagination={MANAGEMENT_PAGINATION}
                  locale={empty("No withdrawal requested yet")}
                />
              ),
            },
          ]}
        />
      </ManagementCard>

      {referring ? (
        <ReferLeadModal
          busy={createLead.isPending}
          onClose={() => setReferring(false)}
          onSubmit={async (values) => {
            try {
              await createLead.mutateAsync({ ...values, status: "new" });
              message.success("Lead passed on. Our team will call them.");
              setReferring(false);
            } catch (err) {
              message.error(errorText(err));
            }
          }}
        />
      ) : null}

      {cashingOut ? (
        <WithdrawModal
          free={free}
          busy={createWithdrawal.isPending}
          onClose={() => setCashingOut(false)}
          onSubmit={async (amount, requestedBy, remarks) => {
            try {
              await createWithdrawal.mutateAsync({
                amount,
                requested_by: requestedBy,
                remarks,
                status: "pending",
              });
              message.success("Withdrawal requested.");
              setCashingOut(false);
              setTab("withdrawals");
            } catch (err) {
              message.error(errorText(err));
            }
          }}
        />
      ) : null}
    </>
  );
}

type LeadValues = {
  business_name: string;
  owner_name?: string;
  mobile: string;
  email?: string;
  referred_by?: string;
  referred_on: dayjs.Dayjs;
  note?: string;
};

function ReferLeadModal({
  busy,
  onSubmit,
  onClose,
}: {
  busy: boolean;
  onSubmit: (values: {
    business_name: string;
    owner_name: string;
    mobile: string;
    email: string;
    referred_by: string;
    referred_on: string;
    note: string;
  }) => void;
  onClose: () => void;
}) {
  const [form] = Form.useForm<LeadValues>();
  return (
    <Modal
      open
      title="Refer a Lead"
      okText="Refer"
      confirmLoading={busy}
      onCancel={onClose}
      onOk={() => form.submit()}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={{ referred_on: dayjs() }}
        onFinish={(v) =>
          onSubmit({
            business_name: v.business_name.trim(),
            owner_name: v.owner_name?.trim() ?? "",
            mobile: v.mobile.trim(),
            email: v.email?.trim() ?? "",
            referred_by: v.referred_by?.trim() ?? "",
            referred_on: v.referred_on.format("YYYY-MM-DD"),
            note: v.note?.trim() ?? "",
          })
        }
      >
        <Form.Item
          name="business_name"
          label="Business name"
          rules={[{ required: true, message: "Whose business is it?" }]}
        >
          <Input placeholder="The shop or company you are referring" />
        </Form.Item>
        <Form.Item name="owner_name" label="Owner name">
          <Input placeholder="Who should we ask for" />
        </Form.Item>
        <Form.Item
          name="mobile"
          label="Mobile"
          rules={[
            { required: true, message: "A number is the whole referral." },
            {
              pattern: /^[0-9+\-\s]{7,15}$/,
              message: "That does not look like a phone number.",
            },
          ]}
        >
          <Input placeholder="10-digit mobile" />
        </Form.Item>
        <Form.Item
          name="email"
          label="Email"
          rules={[{ type: "email", message: "That is not an email address." }]}
        >
          <Input placeholder="Optional" />
        </Form.Item>
        <Form.Item name="referred_by" label="Referred by">
          <Input placeholder="Who in your team passed it on" />
        </Form.Item>
        <Form.Item name="referred_on" label="Referred on">
          <DatePicker style={{ width: "100%" }} format="DD MMM YYYY" />
        </Form.Item>
        <Form.Item name="note" label="Note">
          <Input.TextArea
            rows={2}
            maxLength={200}
            placeholder="Anything that helps the call — best time to ring, what they need"
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function WithdrawModal({
  free,
  busy,
  onSubmit,
  onClose,
}: {
  free: number;
  busy: boolean;
  onSubmit: (amount: number, requestedBy: string, remarks: string) => void;
  onClose: () => void;
}) {
  const c = useManagementColors();
  const [form] = Form.useForm<{
    amount: number;
    requested_by?: string;
    remarks?: string;
  }>();
  return (
    <Modal
      open
      title="Withdraw from wallet"
      okText="Request"
      confirmLoading={busy}
      onCancel={onClose}
      onOk={() => form.submit()}
      destroyOnHidden
    >
      <p style={{ color: c.textTertiary, marginTop: 0 }}>
        <b style={{ color: c.text }}>{money(free)}</b> is free to withdraw.
        Money already in an open request is not counted again.
      </p>
      <Form
        form={form}
        layout="vertical"
        initialValues={{ amount: free }}
        onFinish={(v) =>
          onSubmit(
            Number(v.amount),
            v.requested_by?.trim() ?? "",
            v.remarks?.trim() ?? "",
          )
        }
      >
        <Form.Item
          name="amount"
          label="Amount (₹)"
          rules={[
            { required: true, message: "How much?" },
            {
              validator: (_r, v) => {
                const n = Number(v);
                if (!(n > 0)) {
                  return Promise.reject(
                    new Error("A withdrawal of zero is not a withdrawal."),
                  );
                }
                if (n > free) {
                  return Promise.reject(
                    new Error(`Only ${money(free)} is free to withdraw.`),
                  );
                }
                return Promise.resolve();
              },
            },
          ]}
        >
          <InputNumber min={0} prefix="₹" style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item name="requested_by" label="Requested by">
          <Input placeholder="Who is asking" />
        </Form.Item>
        <Form.Item name="remarks" label="Remarks">
          <Input placeholder="Bank account it should go to, say" />
        </Form.Item>
      </Form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Dynamic Reports                                                     */
/* ------------------------------------------------------------------ */

/**
 * Dynamic Reports.
 *
 * The source page carries one line — "No reports available yet" — and nothing
 * else: no builder, no list, no controls. So this is that page, with a line
 * saying where the ready-made reports are in the meantime, rather than a
 * report builder invented from nothing.
 */
export function ManagementDynamicReportsScreen({
  onOpenSection,
}: {
  onOpenSection?: (key: string) => void;
}) {
  const c = useManagementColors();
  return (
    <ManagementCard
      title="Dynamic Reports"
      subtitle="Reports you build yourself, from the fields you pick"
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 14,
          padding: "64px 0 70px",
        }}
      >
        <span
          style={{
            width: 56,
            height: 56,
            borderRadius: "50%",
            background: c.blueSoft,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <MIcon name="analytics" size={26} color={c.blue} />
        </span>
        <span style={{ color: c.text, fontWeight: 600 }}>
          No reports available yet
        </span>
        {onOpenSection ? (
          <Button type="link" onClick={() => onOpenSection("attendance-master")}>
            Open the ready-made reports instead
          </Button>
        ) : null}
      </div>
    </ManagementCard>
  );
}
