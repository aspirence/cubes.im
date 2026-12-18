"use client";

/**
 * Biometric Devices aur Fingerprint Enrollment.
 *
 * Yeh do screens hi asli machine ko app se jodti hain: ek machine ko register
 * karti hai (serial, kahan lagi hai, kaise baat karegi), doosri batati hai ki
 * machine ke andar ka user id kis employee ka hai. Punch sirf ek number le kar
 * aata hai — enrollment hi use naam deta hai, isliye galat enroll id ka matlab
 * hai kisi aur ki haazri.
 *
 * Copy Hinglish me hai, Background Verification / Probation ki tarah.
 */

import { useMemo, useState } from "react";
import {
  App,
  Button,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Table,
  Tooltip,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs from "dayjs";
import {
  useBulkEnrollManagementEmployees,
  useCreateManagementDevice,
  useCreateManagementEnrollment,
  useDeleteManagementDevice,
  useDeleteManagementEnrollment,
  useManagementDevices,
  useManagementEnrollments,
  useMarkManagementDeviceSynced,
  useUpdateManagementDevice,
  useUpdateManagementEnrollment,
} from "./use-management-devices";
import {
  useManagementEmployees,
  useUpdateManagementEmployee,
} from "./use-management-employees";
import { useManagementBranches } from "./use-management-org";
import { useManagementPunches } from "./use-management-punches";
import { punchWindow } from "./attendance";
import type {
  ManagementDevice,
  ManagementEmployeeWithRefs,
  ManagementEnrollmentWithRefs,
} from "./types";
import { PunchModal, punchEndpoint } from "./punch-log";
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

export const DEVICE_TYPES = [
  { value: "fingerprint", label: "Fingerprint" },
  { value: "face", label: "Face Recognition" },
  { value: "card", label: "RFID Card" },
  { value: "hybrid", label: "Fingerprint + Face" },
];

export const DEVICE_MODES = [
  { value: "push", label: "Push — device khud punch bhejta hai" },
  { value: "pull", label: "Pull — hum device se kheenchte hain" },
];

const DEVICE_STATUS: Record<string, { label: string; tone: Tone }> = {
  online: { label: "Online", tone: "green" },
  offline: { label: "Offline", tone: "red" },
  error: { label: "Error", tone: "amber" },
};

/** `2 ghante pehle` — last sync kitna purana hai. */
function sinceText(iso: string | null | undefined): string {
  if (!iso) return "kabhi nahi";
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "abhi";
  if (mins < 60) return `${mins} minute pehle`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} ghante pehle`;
  return `${Math.round(hrs / 24)} din pehle`;
}

function stamp(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = dayjs(iso);
  return d.isValid() ? d.format("DD MMM YYYY, hh:mm A") : "—";
}

/* ------------------------------------------------------------------ */
/* Ginti wale tiles                                                    */
/* ------------------------------------------------------------------ */

export function DeviceTile({
  icon,
  tint,
  tintSoft,
  value,
  label,
}: {
  icon: string;
  tint: string;
  tintSoft: string;
  value: number | string;
  label: string;
}) {
  const c = useManagementColors();
  return (
    <div
      style={{
        flex: "1 1 180px",
        display: "flex",
        alignItems: "center",
        gap: 14,
        padding: "14px 16px",
        background: c.panel,
        border: `1px solid ${c.hair}`,
        borderRadius: 12,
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
    </div>
  );
}

/* ================================================================== */
/* 1. Biometric Devices                                                */
/* ================================================================== */

export function ManagementDevicesScreen({
  onOpenSection,
}: {
  onOpenSection?: (key: string, params?: Record<string, string>) => void;
}) {
  const c = useManagementColors();
  const { message, modal } = App.useApp();

  const { data: devices, isLoading } = useManagementDevices();
  const { data: enrollments } = useManagementEnrollments();
  const { data: branches } = useManagementBranches();
  const createDevice = useCreateManagementDevice();
  const updateDevice = useUpdateManagementDevice();
  const deleteDevice = useDeleteManagementDevice();
  const markSynced = useMarkManagementDeviceSynced();

  const today = dayjs().format("YYYY-MM-DD");
  const { data: todayPunches } = useManagementPunches(punchWindow(today, today));

  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<ManagementDevice | null>(null);
  const [adding, setAdding] = useState(false);
  const [punchFor, setPunchFor] = useState<ManagementDevice | null>(null);
  const [tokenFor, setTokenFor] = useState<ManagementDevice | null>(null);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = devices ?? [];
    if (!q) return all;
    return all.filter((d) =>
      `${d.name} ${d.serial} ${d.model}`.toLowerCase().includes(q),
    );
  }, [devices, query]);

  const online = (devices ?? []).filter((d) => d.status === "online").length;
  const enrolledCount = (enrollments ?? []).filter((e) => e.enrolled).length;
  const punchesToday = todayPunches?.length ?? 0;
  const punchesOf = (deviceId: string) =>
    (todayPunches ?? []).filter((p) => p.device_id === deviceId).length;
  const enrolledOn = (deviceId: string) =>
    (enrollments ?? []).filter((e) => e.device_id === deviceId && e.enrolled)
      .length;

  const onSync = async (d: ManagementDevice) => {
    try {
      await markSynced.mutateAsync({ id: d.id });
      message.success(`${d.name} — last sync abhi ka ho gaya.`);
    } catch (err) {
      message.error(errorText(err));
    }
  };

  const onSyncAll = async () => {
    const all = devices ?? [];
    if (!all.length) {
      message.info("Pehle ek device add karein.");
      return;
    }
    try {
      for (const d of all) await markSynced.mutateAsync({ id: d.id });
      message.success(`${all.length} device ka last sync update ho gaya.`);
    } catch (err) {
      message.error(errorText(err));
    }
  };

  const onTest = (d: ManagementDevice) => {
    const ok = d.status === "online";
    modal.info({
      title: ok ? "Connection theek hai" : "Device tak nahi pahuncha",
      content: ok ? (
        <>
          <p>
            <b>{d.name}</b> abhi online mark hai, aur aaj iske{" "}
            {punchesOf(d.id)} punch aaye hain.
          </p>
          <p style={{ color: c.textTertiary }}>
            Dhyan rahe: yeh app ke andar ka status hai. Asli machine tabhi ping
            hogi jab wo is app ke punch URL par post karegi — wo URL neeche
            &quot;Device kaise jodein&quot; me hai.
          </p>
        </>
      ) : (
        <>
          <p>
            <b>{d.name}</b> ka status{" "}
            <b>{DEVICE_STATUS[d.status]?.label ?? d.status}</b> hai.
          </p>
          <p style={{ color: c.textTertiary }}>
            Device ka power aur network dekhein, phir Edit se status Online kar
            dein.
          </p>
        </>
      ),
    });
  };

  const onDelete = (d: ManagementDevice) => {
    modal.confirm({
      title: "Device hata dein?",
      content: `${d.name} ke saath iske enrollments bhi hat jayenge. Is device se aaye purane punch rahenge, par unka device khali ho jayega.`,
      okText: "Hata do",
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteDevice.mutateAsync(d.id);
          message.success("Device hata diya.");
          setEditing(null);
        } catch (err) {
          message.error(errorText(err));
        }
      },
    });
  };

  const endpoint = punchEndpoint();
  const sampleSerial = (devices ?? [])[0]?.serial ?? "AW-ENT-1001";

  return (
    <>
      <div
        style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 16 }}
      >
        <DeviceTile
          icon="memory"
          tint={c.indigo}
          tintSoft={c.indigoSoft}
          value={(devices ?? []).length}
          label="Total Devices"
        />
        <DeviceTile
          icon="power"
          tint={online ? c.green : c.red}
          tintSoft={online ? c.greenSoft : c.redSoft}
          value={online}
          label="Online Abhi"
        />
        <DeviceTile
          icon="fingerprint"
          tint={c.purple}
          tintSoft={c.purpleSoft}
          value={enrolledCount}
          label="Enrolled Employees"
        />
        <DeviceTile
          icon="schedule"
          tint={c.amber}
          tintSoft={c.amberSoft}
          value={punchesToday}
          label="Aaj ke Punches"
        />
      </div>

      <ManagementCard
        title="Biometric Devices"
        subtitle={`${(devices ?? []).length} device registered · ${online} online`}
        note={
          <>
            Asli machine jodne ke liye device ke menu me{" "}
            <b>Comm → Cloud Server (ADMS)</b> me neeche diya URL daalein, aur
            yahan wahi <b>serial number</b> likhein jo device ke{" "}
            <b>Info → Device Info</b> me dikhta hai.
          </>
        }
        actions={
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Device, serial, model"
              prefix={<MIcon name="search" size={16} color={c.textTertiary} />}
              style={{ width: 220 }}
              allowClear
            />
            <Button
              icon={<MIcon name="sync" size={16} />}
              loading={markSynced.isPending}
              onClick={onSyncAll}
            >
              Sync all
            </Button>
            <Button type="primary" onClick={() => setAdding(true)}>
              Add device
            </Button>
          </div>
        }
      >
        {isLoading ? null : list.length === 0 ? (
          <NoDataFound
            label={
              (devices ?? []).length
                ? "Is search par koi device nahi"
                : "Abhi koi device register nahi hai"
            }
          />
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(330px, 1fr))",
              gap: 14,
              padding: 16,
            }}
          >
            {list.map((d) => {
              const st = DEVICE_STATUS[d.status] ?? {
                label: d.status,
                tone: "grey" as Tone,
              };
              const type = DEVICE_TYPES.find((t) => t.value === d.device_type);
              const row = (k: string, v: React.ReactNode) => (
                <div
                  key={k}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 10,
                    padding: "5px 0",
                    fontSize: 12.5,
                  }}
                >
                  <span style={{ color: c.textTertiary }}>{k}</span>
                  <span style={{ color: c.text, textAlign: "right" }}>{v}</span>
                </div>
              );
              return (
                <div
                  key={d.id}
                  style={{
                    border: `1px solid ${c.hair}`,
                    borderRadius: 12,
                    background: c.panel,
                    display: "flex",
                    flexDirection: "column",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "12px 14px",
                      borderBottom: `1px solid ${c.hair}`,
                    }}
                  >
                    <MIcon
                      name={d.device_type === "face" ? "face" : "fingerprint"}
                      size={18}
                      color={c.indigo}
                    />
                    <span style={{ flex: 1, fontWeight: 600, color: c.text }}>
                      {d.name}
                    </span>
                    <ManagementChip tone={st.tone}>{st.label}</ManagementChip>
                  </div>
                  <div style={{ padding: "8px 14px" }}>
                    {row(
                      "Serial",
                      <code style={{ fontSize: 12 }}>{d.serial}</code>,
                    )}
                    {row(
                      "Model",
                      `${d.model || "—"} · ${type?.label ?? d.device_type}`,
                    )}
                    {row(
                      "Connection",
                      d.mode === "pull"
                        ? `Pull · ${d.ip}:${d.port}`
                        : "Push (ADMS)",
                    )}
                    {row(
                      "Branch",
                      (branches ?? []).find((b) => b.id === d.branch_id)?.name ??
                        "—",
                    )}
                    {d.mac
                      ? row("MAC", <code style={{ fontSize: 12 }}>{d.mac}</code>)
                      : null}
                    {row("Enrolled", `${enrolledOn(d.id)} / ${d.capacity} fingers`)}
                    {row("Aaj ke punches", punchesOf(d.id))}
                    {row(
                      "Last sync",
                      <Tooltip title={stamp(d.last_sync_at)}>
                        <span>{sinceText(d.last_sync_at)}</span>
                      </Tooltip>,
                    )}
                  </div>
                  <div
                    style={{
                      display: "flex",
                      gap: 8,
                      padding: "10px 14px",
                      borderTop: `1px solid ${c.hair}`,
                      flexWrap: "wrap",
                    }}
                  >
                    <Button size="small" onClick={() => onSync(d)}>
                      Sync
                    </Button>
                    <Button size="small" onClick={() => onTest(d)}>
                      Test
                    </Button>
                    <Button size="small" onClick={() => setPunchFor(d)}>
                      Test punch
                    </Button>
                    <Tooltip
                      title={
                        d.push_token_set_at
                          ? `Token bana hua hai — ${stamp(d.push_token_set_at)}`
                          : "Is device ka token abhi bana hi nahi, yani yeh punch post nahi kar sakta."
                      }
                    >
                      <Button
                        size="small"
                        type={d.push_token_set_at ? "default" : "primary"}
                        ghost={!d.push_token_set_at}
                        onClick={() => setTokenFor(d)}
                      >
                        Push token
                      </Button>
                    </Tooltip>
                    <span style={{ flex: 1 }} />
                    <Button size="small" onClick={() => setEditing(d)}>
                      Edit
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </ManagementCard>

      <div style={{ height: 16 }} />

      <ManagementCard
        title="Device kaise jodein"
        subtitle="Char step — ek baar ka kaam"
      >
        <div style={{ padding: "4px 18px 18px" }}>
          <ol style={{ color: c.textSecondary, lineHeight: 1.9, paddingLeft: 20 }}>
            <li>
              <b>Device par:</b> Menu → Comm → Cloud Server / ADMS. Server
              address me neeche wala URL daal dein.
            </li>
            <li>
              <b>Yahan par:</b> upar &quot;Add device&quot; se wahi serial
              number register karein jo machine dikhati hai.
            </li>
            <li>
              <b>Employees:</b>{" "}
              <Button
                type="link"
                style={{ padding: 0 }}
                onClick={() => onOpenSection?.("enrollment")}
              >
                Fingerprint Enrollment
              </Button>{" "}
              par har employee ka <b>Enroll ID</b> wahi rakhein jo device ke
              andar uska user id hai.
            </li>
            <li>
              <b>Token:</b> device ko Edit karke &quot;Push token&quot; banayein
              — wahi token device ke request header me jata hai.
            </li>
          </ol>
          <Typography.Paragraph
            copyable={{ text: `${endpoint}\n` }}
            style={{
              background: c.bg,
              border: `1px solid ${c.hair}`,
              borderRadius: 10,
              padding: 14,
              fontFamily: "monospace",
              fontSize: 12.5,
              whiteSpace: "pre-wrap",
              margin: 0,
            }}
          >
            {`POST ${endpoint}
x-device-token: <device ka push token>

{
  "serial": "${sampleSerial}",
  "userId": "101",
  "time":   "${dayjs().toISOString()}",
  "method": "finger",
  "dir":    "auto"
}`}
          </Typography.Paragraph>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10 }}>
            <Button
              size="small"
              onClick={() => {
                const full = `${window.location.origin}${endpoint}`;
                void navigator.clipboard?.writeText(full);
                message.success(`Copy ho gaya: ${full}`);
              }}
            >
              Poora URL copy karein
            </Button>
            <span style={{ color: c.textTertiary, fontSize: 12.5 }}>
              Duplicate punch, IN/OUT, late aur break ka hisaab app khud karti
              hai — device ko bas yeh payload bhejna hai.
            </span>
          </div>
        </div>
      </ManagementCard>

      {adding || editing ? (
        <DeviceModal
          key={editing?.id ?? "new"}
          device={editing}
          devices={devices ?? []}
          branches={(branches ?? []).map((b) => ({ value: b.id, label: b.name }))}
          busy={createDevice.isPending || updateDevice.isPending}
          onDelete={editing ? () => onDelete(editing) : undefined}
          onClose={() => {
            setAdding(false);
            setEditing(null);
          }}
          onSave={async (values) => {
            try {
              if (editing) {
                await updateDevice.mutateAsync({ id: editing.id, patch: values });
                message.success("Device update ho gaya");
              } else {
                await createDevice.mutateAsync(values);
                message.success("Device add ho gaya");
              }
              setAdding(false);
              setEditing(null);
            } catch (err) {
              message.error(errorText(err));
            }
          }}
        />
      ) : null}

      {punchFor ? (
        <PunchModal
          key={punchFor.id}
          deviceId={punchFor.id}
          onClose={() => setPunchFor(null)}
        />
      ) : null}

      {tokenFor ? (
        <DeviceTokenModal
          key={tokenFor.id}
          device={tokenFor}
          onClose={() => setTokenFor(null)}
        />
      ) : null}
    </>
  );
}

type DeviceValues = {
  name: string;
  serial: string;
  model?: string;
  device_type: string;
  branch_id?: string | null;
  mode: string;
  ip?: string;
  port: number;
  mac?: string;
  capacity: number;
  status: string;
  note?: string;
};

function DeviceModal({
  device,
  devices,
  branches,
  busy,
  onSave,
  onDelete,
  onClose,
}: {
  device: ManagementDevice | null;
  devices: ManagementDevice[];
  branches: { value: string; label: string }[];
  busy: boolean;
  onSave: (values: {
    name: string;
    serial: string;
    model: string;
    device_type: string;
    branch_id: string | null;
    mode: string;
    ip: string;
    port: number;
    mac: string;
    capacity: number;
    status: string;
    note: string;
  }) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [form] = Form.useForm<DeviceValues>();
  const mode = Form.useWatch("mode", form);
  return (
    <Modal
      open
      width={560}
      title={device ? "Edit Device" : "Add Device"}
      okText={device ? "Save changes" : "Add device"}
      confirmLoading={busy}
      onCancel={onClose}
      onOk={() => form.submit()}
      destroyOnHidden
      footer={(_, { OkBtn, CancelBtn }) => (
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          {onDelete ? (
            <Button danger onClick={onDelete} style={{ marginRight: "auto" }}>
              Device hatayein
            </Button>
          ) : null}
          <CancelBtn />
          <OkBtn />
        </div>
      )}
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={{
          name: device?.name ?? "",
          serial: device?.serial ?? "",
          model: device?.model ?? "",
          device_type: device?.device_type ?? "fingerprint",
          branch_id: device?.branch_id ?? null,
          mode: device?.mode ?? "push",
          ip: device?.ip ?? "",
          port: device?.port ?? 4370,
          mac: device?.mac ?? "",
          capacity: device?.capacity ?? 3000,
          status: device?.status ?? "online",
          note: device?.note ?? "",
        }}
        onFinish={(v) =>
          onSave({
            name: v.name.trim(),
            serial: v.serial.trim(),
            model: v.model?.trim() ?? "",
            device_type: v.device_type,
            branch_id: v.branch_id || null,
            mode: v.mode,
            ip: v.ip?.trim() ?? "",
            port: Number(v.port),
            mac: v.mac?.trim() ?? "",
            capacity: Number(v.capacity),
            status: v.status,
            note: v.note?.trim() ?? "",
          })
        }
      >
        <Form.Item
          name="name"
          label="Device name"
          rules={[{ required: true, message: "Naam zaroori hai." }]}
        >
          <Input placeholder="Head Office — Main Gate" />
        </Form.Item>
        <Form.Item
          name="serial"
          label="Serial number"
          extra="Device ke menu me: Info → Device Info"
          rules={[
            { required: true, message: "Serial zaroori hai." },
            {
              validator: (_r, v: string) => {
                const dup = devices.find(
                  (d) =>
                    d.serial.toLowerCase() === String(v ?? "").trim().toLowerCase() &&
                    d.id !== device?.id,
                );
                return dup
                  ? Promise.reject(
                      new Error(`Yeh serial pehle se ${dup.name} par hai.`),
                    )
                  : Promise.resolve();
              },
            },
          ]}
        >
          <Input placeholder="AW-ENT-1001" />
        </Form.Item>
        <Form.Item name="model" label="Model">
          <Input placeholder="eSSL X990" />
        </Form.Item>
        <Form.Item name="device_type" label="Device type">
          <Select options={DEVICE_TYPES} />
        </Form.Item>
        <Form.Item name="branch_id" label="Branch">
          <Select allowClear placeholder="Kis branch me lagi hai" options={branches} />
        </Form.Item>
        <Form.Item
          name="mode"
          label="Connection mode"
          extra="Push me device khud punch bhejta hai — yahi sabse reliable hai."
        >
          <Select options={DEVICE_MODES} />
        </Form.Item>
        <Form.Item
          name="ip"
          label="IP address"
          extra="Sirf Pull mode ke liye zaroori."
          rules={[
            {
              validator: (_r, v: string) => {
                const val = String(v ?? "").trim();
                if (mode === "pull" && !val) {
                  return Promise.reject(
                    new Error("Pull mode me IP zaroori hai."),
                  );
                }
                if (val && !/^\d{1,3}(\.\d{1,3}){3}$/.test(val)) {
                  return Promise.reject(
                    new Error("IP format: 192.168.1.201"),
                  );
                }
                return Promise.resolve();
              },
            },
          ]}
        >
          <Input placeholder="192.168.1.201" />
        </Form.Item>
        <Form.Item name="port" label="Port">
          <InputNumber min={1} max={65535} style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item
          name="mac"
          label="MAC address"
          rules={[
            {
              validator: (_r, v: string) => {
                const val = String(v ?? "").trim();
                return !val || /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(val)
                  ? Promise.resolve()
                  : Promise.reject(
                      new Error("MAC format: 80:F3:DA:9C:81:9E"),
                    );
              },
            },
          ]}
        >
          <Input placeholder="80:F3:DA:9C:81:9E" />
        </Form.Item>
        <Form.Item name="capacity" label="Finger capacity">
          <InputNumber min={1} max={100000} style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item name="status" label="Status">
          <Select
            options={Object.entries(DEVICE_STATUS).map(([value, s]) => ({
              value,
              label: s.label,
            }))}
          />
        </Form.Item>
        <Form.Item name="note" label="Note">
          <Input.TextArea
            rows={2}
            maxLength={300}
            placeholder="Kahan lagi hai, chaabi kiske paas hai"
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}

/**
 * Device ka push token banane wali dialog.
 *
 * Token sirf isi ek baar dikhta hai — database me uska hash hi jata hai.
 * Dobara banane par purana usi waqt bekaar ho jata hai, isliye dialog pehle
 * yeh saaf likhta hai, tab button deta hai.
 */
function DeviceTokenModal({
  device,
  onClose,
}: {
  device: ManagementDevice;
  onClose: () => void;
}) {
  const c = useManagementColors();
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState("");
  const endpoint = punchEndpoint();

  const mint = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/management/devices/${device.id}/token`, {
        method: "POST",
      });
      const body = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !body.token) {
        throw new Error(body.error ?? "Token nahi ban paya.");
      }
      setToken(body.token);
      message.success("Naya token ban gaya — abhi copy kar lein.");
    } catch (err) {
      message.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      width={560}
      title={`Push token — ${device.name}`}
      onCancel={onClose}
      footer={<Button onClick={onClose}>Band karein</Button>}
      destroyOnHidden
    >
      <p style={{ marginTop: 0, color: c.textSecondary }}>
        Machine ke paas login nahi hota, isliye uski pehchan yeh token hai.
        Database me sirf iska hash rakha jata hai —{" "}
        <b>token sirf ek baar dikhega</b>. Naya banaya to purana usi waqt kaam
        karna band kar dega.
      </p>
      <p style={{ color: c.textTertiary, fontSize: 12.5 }}>
        {device.push_token_set_at
          ? `Abhi ka token ${stamp(device.push_token_set_at)} ko bana tha.`
          : "Is device ka token abhi tak nahi bana."}
      </p>

      {token ? (
        <Typography.Paragraph
          copyable={{ text: token }}
          style={{
            background: c.greenSoft,
            border: `1px solid ${c.hair}`,
            borderRadius: 10,
            padding: 12,
            fontFamily: "monospace",
            fontSize: 12.5,
            wordBreak: "break-all",
          }}
        >
          {token}
        </Typography.Paragraph>
      ) : null}

      <Button type="primary" loading={busy} onClick={mint}>
        {device.push_token_set_at || token
          ? "Naya token banayein"
          : "Token banayein"}
      </Button>

      <div
        style={{
          marginTop: 16,
          borderTop: `1px solid ${c.hair}`,
          paddingTop: 12,
          color: c.textSecondary,
          fontSize: 12.5,
        }}
      >
        Device ke ADMS/Cloud Server setup me yeh URL aur header dein:
        <pre
          style={{
            background: c.bg,
            border: `1px solid ${c.hair}`,
            borderRadius: 8,
            padding: 10,
            marginTop: 8,
            fontSize: 12,
            whiteSpace: "pre-wrap",
          }}
        >{`POST ${endpoint}
x-device-token: <upar wala token>
{ "serial": "${device.serial}", "userId": "<device ka user id>",
  "time": "<ISO time>", "method": "finger", "dir": "auto" }`}</pre>
      </div>
    </Modal>
  );
}

/* ================================================================== */
/* 2. Fingerprint Enrollment                                           */
/* ================================================================== */

type EnrollRow = {
  key: string;
  employee: ManagementEmployeeWithRefs;
  record: ManagementEnrollmentWithRefs | null;
};

export function ManagementEnrollmentScreen({
  onOpenSection,
}: {
  onOpenSection?: (key: string, params?: Record<string, string>) => void;
}) {
  const c = useManagementColors();
  const { message, modal } = App.useApp();

  const { data: employees, isLoading } = useManagementEmployees();
  const { data: enrollments } = useManagementEnrollments();
  const { data: devices } = useManagementDevices();
  const createEnrollment = useCreateManagementEnrollment();
  const updateEnrollment = useUpdateManagementEnrollment();
  const deleteEnrollment = useDeleteManagementEnrollment();
  const bulkEnroll = useBulkEnrollManagementEmployees();
  const updateEmployee = useUpdateManagementEmployee();

  const [query, setQuery] = useState("");
  const [device, setDevice] = useState("all");
  const [status, setStatus] = useState("all");
  const [editing, setEditing] = useState<EnrollRow | null>(null);
  const [bulking, setBulking] = useState(false);

  /**
   * Har employee ki ek line, plus jiske ek se zyada device par enrollment hai
   * uski utni lines. Enrollment ke bina wala employee bhi dikhega — wahi to
   * kaam baaki hai.
   */
  const all: EnrollRow[] = useMemo(() => {
    const out: EnrollRow[] = [];
    const byEmployee = new Map<string, ManagementEnrollmentWithRefs[]>();
    for (const e of enrollments ?? []) {
      const list = byEmployee.get(e.employee_id);
      if (list) list.push(e);
      else byEmployee.set(e.employee_id, [e]);
    }
    for (const employee of (employees ?? []).filter((e) => !e.is_placeholder)) {
      const mine = byEmployee.get(employee.id) ?? [];
      if (mine.length === 0) {
        out.push({ key: employee.id, employee, record: null });
      } else {
        for (const record of mine) {
          out.push({ key: record.id, employee, record });
        }
      }
    }
    return out;
  }, [employees, enrollments]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter((r) => {
      if (device !== "all" && r.record?.device_id !== device) return false;
      if (status === "done" && !r.record?.enrolled) return false;
      if (status === "pending" && r.record?.enrolled) return false;
      if (!q) return true;
      return `${r.employee.name} ${r.employee.emp_code} ${r.record?.enroll_id ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [all, query, device, status]);

  const done = all.filter((r) => r.record?.enrolled).length;
  const pending = all.length - done;
  const fingers = (enrollments ?? []).reduce(
    (sum, e) => sum + (Number(e.fingers) || 0),
    0,
  );

  const onSaveEnroll = async (
    row: EnrollRow,
    values: {
      device_id: string;
      enroll_id: string;
      fingers: number;
      quality: string;
      card: string;
      enrolled: boolean;
      note: string;
    },
  ) => {
    try {
      const patch = {
        device_id: values.device_id,
        enroll_id: values.enroll_id,
        fingers: values.enrolled ? values.fingers : 0,
        quality: values.enrolled ? values.quality : "",
        card: values.card,
        enrolled: values.enrolled,
        enrolled_on: values.enrolled
          ? (row.record?.enrolled_on ?? dayjs().format("YYYY-MM-DD"))
          : null,
        note: values.note,
      };
      if (row.record) {
        await updateEnrollment.mutateAsync({ id: row.record.id, patch });
      } else {
        const created = await createEnrollment.mutateAsync({
          device_id: values.device_id,
          employee_id: row.employee.id,
          enroll_id: values.enroll_id,
          card: values.card,
          note: values.note,
        });
        // Create hook sirf pehchan ke field leta hai; baaki wahi patch se.
        await updateEnrollment.mutateAsync({ id: created.id, patch });
      }
      // Employee ka fingerprint flag — dashboard ka "Pending Fingerprint"
      // isi se banta hai, isliye dono ko ek saath rakhna zaroori hai.
      if (row.employee.fingerprint !== values.enrolled) {
        await updateEmployee.mutateAsync({
          id: row.employee.id,
          patch: { fingerprint: values.enrolled },
        });
      }
      message.success(
        values.enrolled ? "Enroll ho gaya" : "Pending mark kar diya",
      );
      setEditing(null);
    } catch (err) {
      message.error(errorText(err));
    }
  };

  const onClear = (row: EnrollRow) => {
    if (!row.record) return;
    modal.confirm({
      title: "Enrollment hata dein?",
      content: `${row.employee.name} ka enroll id ${row.record.enroll_id} is device se hat jayega. Is id se aane wale naye punch kisi ke naam nahi chadhenge.`,
      okText: "Hata do",
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteEnrollment.mutateAsync(row.record!.id);
          if (row.employee.fingerprint) {
            await updateEmployee.mutateAsync({
              id: row.employee.id,
              patch: { fingerprint: false },
            });
          }
          message.success("Enrollment hata diya.");
        } catch (err) {
          message.error(errorText(err));
        }
      },
    });
  };

  const columns: ColumnsType<EnrollRow> = [
    {
      title: "Employee",
      key: "employee",
      width: 220,
      fixed: "left",
      sorter: (a, b) => a.employee.name.localeCompare(b.employee.name),
      render: (_v, row) => (
        <TwoLine title={row.employee.name} sub={row.employee.emp_code} />
      ),
    },
    {
      title: "Enroll ID",
      key: "enroll_id",
      width: 120,
      align: "center",
      render: (_v, row) =>
        row.record ? (
          <code style={{ fontSize: 12.5 }}>{row.record.enroll_id}</code>
        ) : (
          "—"
        ),
    },
    {
      title: "Device",
      key: "device",
      width: 180,
      render: (_v, row) => row.record?.device?.name ?? "—",
    },
    {
      title: "Fingers",
      key: "fingers",
      width: 100,
      align: "center",
      render: (_v, row) => (row.record?.fingers ? row.record.fingers : "—"),
    },
    {
      title: "Quality",
      key: "quality",
      width: 110,
      align: "center",
      render: (_v, row) => {
        const q = row.record?.quality;
        if (!q) return "—";
        const tone: Tone = q === "good" ? "green" : q === "fair" ? "amber" : "red";
        return (
          <ManagementChip tone={tone}>
            {q.charAt(0).toUpperCase() + q.slice(1)}
          </ManagementChip>
        );
      },
    },
    {
      title: "Card no.",
      key: "card",
      width: 140,
      render: (_v, row) => row.record?.card || "—",
    },
    {
      title: "Status",
      key: "status",
      width: 120,
      align: "center",
      filters: [
        { text: "Enrolled", value: "done" },
        { text: "Pending", value: "pending" },
      ],
      onFilter: (value, row) =>
        value === "done" ? !!row.record?.enrolled : !row.record?.enrolled,
      render: (_v, row) =>
        row.record?.enrolled ? (
          <ManagementChip tone="green">Enrolled</ManagementChip>
        ) : (
          <ManagementChip tone="red">Pending</ManagementChip>
        ),
    },
    {
      title: "Enrolled on",
      key: "enrolled_on",
      width: 150,
      render: (_v, row) =>
        row.record?.enrolled_on
          ? dayjs(row.record.enrolled_on).format("DD MMM YYYY")
          : "—",
    },
    {
      title: "Action",
      key: "action",
      width: 150,
      render: (_v, row) => (
        <div style={{ display: "flex", gap: 6 }}>
          <Button size="small" onClick={() => setEditing(row)}>
            {row.record?.enrolled ? "Re-enroll" : "Enroll"}
          </Button>
          {row.record ? (
            <Button size="small" danger type="text" onClick={() => onClear(row)}>
              <MIcon name="delete" size={16} />
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const noDevices = (devices ?? []).length === 0;

  return (
    <>
      <div
        style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 16 }}
      >
        <DeviceTile
          icon="group"
          tint={c.indigo}
          tintSoft={c.indigoSoft}
          value={all.length}
          label="Total Employees"
        />
        <DeviceTile
          icon="fingerprint"
          tint={c.green}
          tintSoft={c.greenSoft}
          value={done}
          label="Enrolled"
        />
        <DeviceTile
          icon="schedule"
          tint={c.red}
          tintSoft={c.redSoft}
          value={pending}
          label="Pending Enrollment"
        />
        <DeviceTile
          icon="check_circle"
          tint={c.purple}
          tintSoft={c.purpleSoft}
          value={fingers}
          label="Total Fingers"
        />
      </div>

      <ManagementCard
        title="Fingerprint Enrollment"
        subtitle={`${done} enrolled · ${pending} pending`}
        count={rows.length}
        note={
          <>
            <b>Enroll ID</b> wahi number hona chahiye jo device ke andar us
            employee ka user id hai. Punch aane par app isi se employee
            pehchanta hai — galat hua to punch kisi aur ke naam chadh jayega.
          </>
        }
        actions={
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Naam, ID, enroll ID"
              prefix={<MIcon name="search" size={16} color={c.textTertiary} />}
              style={{ width: 210 }}
              allowClear
            />
            <Select
              value={device}
              onChange={setDevice}
              style={{ width: 180 }}
              options={[
                { value: "all", label: "Saare devices" },
                ...(devices ?? []).map((d) => ({ value: d.id, label: d.name })),
              ]}
            />
            <Select
              value={status}
              onChange={setStatus}
              style={{ width: 160 }}
              options={[
                { value: "all", label: "Saare status" },
                { value: "done", label: "Enrolled" },
                { value: "pending", label: "Pending" },
              ]}
            />
            <Button
              icon={<MIcon name="download" size={16} />}
              onClick={() =>
                exportCsv(
                  `enrollment-${dayjs().format("YYYY-MM-DD")}.csv`,
                  [
                    "Employee ID",
                    "Name",
                    "Enroll ID",
                    "Device",
                    "Fingers",
                    "Quality",
                    "Card",
                    "Enrolled",
                    "Enrolled On",
                  ],
                  rows.map((r) => [
                    r.employee.emp_code,
                    r.employee.name,
                    r.record?.enroll_id ?? "",
                    r.record?.device?.name ?? "",
                    r.record?.fingers ?? 0,
                    r.record?.quality ?? "",
                    r.record?.card ?? "",
                    r.record?.enrolled ? "Yes" : "No",
                    r.record?.enrolled_on ?? "",
                  ]),
                )
              }
            >
              Export
            </Button>
            <Tooltip
              title={noDevices ? "Pehle ek device add karein." : undefined}
            >
              <Button
                type="primary"
                disabled={noDevices}
                onClick={() => setBulking(true)}
              >
                Bulk assign device
              </Button>
            </Tooltip>
          </div>
        }
      >
        {noDevices ? (
          <div style={{ padding: "18px 18px 0" }}>
            <ManagementChip tone="amber">Koi device nahi</ManagementChip>{" "}
            <span style={{ color: c.textSecondary, fontSize: 13 }}>
              Enrollment ek device par hota hai — pehle{" "}
              <Button
                type="link"
                style={{ padding: 0 }}
                onClick={() => onOpenSection?.("devices")}
              >
                Biometric Devices
              </Button>{" "}
              par machine register karein.
            </span>
          </div>
        ) : null}
        <Table
          rowKey="key"
          size="middle"
          loading={isLoading}
          columns={columns}
          dataSource={rows}
          scroll={{ x: 1290 }}
          pagination={MANAGEMENT_PAGINATION}
          locale={{
            emptyText: <NoDataFound label="Is filter par koi record nahi" />,
          }}
        />
      </ManagementCard>

      {editing ? (
        <EnrollModal
          key={editing.key}
          row={editing}
          devices={devices ?? []}
          busy={createEnrollment.isPending || updateEnrollment.isPending}
          onClose={() => setEditing(null)}
          onSave={(values) => onSaveEnroll(editing, values)}
        />
      ) : null}

      {bulking ? (
        <BulkEnrollModal
          devices={devices ?? []}
          pendingIds={all.filter((r) => !r.record).map((r) => r.employee.id)}
          allIds={all.map((r) => r.employee.id)}
          busy={bulkEnroll.isPending}
          onClose={() => setBulking(false)}
          onApply={async (deviceId, employeeIds) => {
            try {
              const n = await bulkEnroll.mutateAsync({ deviceId, employeeIds });
              message.success(
                n
                  ? `${n} employee ko enroll id mil gaya. Finger device par alag se lena hoga.`
                  : "Sabke paas is device par id pehle se hai.",
              );
              setBulking(false);
            } catch (err) {
              message.error(errorText(err));
            }
          }}
        />
      ) : null}
    </>
  );
}

function EnrollModal({
  row,
  devices,
  busy,
  onSave,
  onClose,
}: {
  row: EnrollRow;
  devices: ManagementDevice[];
  busy: boolean;
  onSave: (values: {
    device_id: string;
    enroll_id: string;
    fingers: number;
    quality: string;
    card: string;
    enrolled: boolean;
    note: string;
  }) => void;
  onClose: () => void;
}) {
  const [form] = Form.useForm();
  const r = row.record;
  return (
    <Modal
      open
      title={r?.enrolled ? "Re-enroll Fingerprint" : "Enroll Fingerprint"}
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
          device_id: r?.device_id ?? devices[0]?.id,
          enroll_id: r?.enroll_id ?? "",
          fingers: r?.fingers || 2,
          quality: r?.quality || "good",
          card: r?.card ?? "",
          enrolled: r ? r.enrolled : true,
          note: r?.note ?? "",
        }}
        onFinish={(v) =>
          onSave({
            device_id: v.device_id,
            enroll_id: String(v.enroll_id).trim(),
            fingers: Number(v.fingers) || 0,
            quality: v.quality ?? "",
            card: v.card?.trim() ?? "",
            enrolled: !!v.enrolled,
            note: v.note?.trim() ?? "",
          })
        }
      >
        <Form.Item
          name="device_id"
          label="Device"
          rules={[{ required: true, message: "Device chunein." }]}
        >
          <Select
            options={devices.map((d) => ({
              value: d.id,
              label: `${d.name} (${d.serial})`,
            }))}
          />
        </Form.Item>
        <Form.Item
          name="enroll_id"
          label="Enroll ID (device ka user id)"
          extra="Device ke andar jo number hai, bilkul wahi — zero sameth."
          rules={[{ required: true, message: "Enroll id zaroori hai." }]}
        >
          <Input placeholder="101" />
        </Form.Item>
        <Form.Item
          name="enrolled"
          label="Enrolled hai?"
          extra="Haan tabhi karein jab device par sach me finger le liya ho."
        >
          <Select
            options={[
              { value: true, label: "Haan, device par ho gaya" },
              { value: false, label: "Nahi, abhi baaki hai" },
            ]}
          />
        </Form.Item>
        <Form.Item
          name="fingers"
          label="Kitne fingers"
          extra="Aam taur par 2 — ek haath ka ek."
        >
          <InputNumber min={0} max={10} style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item name="quality" label="Scan quality">
          <Select
            options={[
              { value: "good", label: "Good" },
              { value: "fair", label: "Fair" },
              { value: "poor", label: "Poor" },
            ]}
          />
        </Form.Item>
        <Form.Item name="card" label="RFID card no.">
          <Input placeholder="Optional" />
        </Form.Item>
        <Form.Item name="note" label="Note">
          <Input.TextArea rows={2} maxLength={200} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function BulkEnrollModal({
  devices,
  pendingIds,
  allIds,
  busy,
  onApply,
  onClose,
}: {
  devices: ManagementDevice[];
  pendingIds: string[];
  allIds: string[];
  busy: boolean;
  onApply: (deviceId: string, employeeIds: string[]) => void;
  onClose: () => void;
}) {
  const c = useManagementColors();
  const [form] = Form.useForm<{ device_id: string; who: string }>();
  const who = Form.useWatch("who", form) ?? "pending";
  const count = who === "all" ? allIds.length : pendingIds.length;
  return (
    <Modal
      open
      title="Bulk assign device"
      okText={`Apply (${count})`}
      confirmLoading={busy}
      onCancel={onClose}
      onOk={() => form.submit()}
      destroyOnHidden
    >
      <p style={{ marginTop: 0, color: c.textTertiary }}>
        Yeh sirf <b>enroll id</b> deta hai — id device par mojood highest ke
        aage se chalti hai. Finger machine par alag se lena hoga, uske baad har
        row me &quot;Enrolled&quot; mark kar dein.
      </p>
      <Form
        form={form}
        layout="vertical"
        initialValues={{ device_id: devices[0]?.id, who: "pending" }}
        onFinish={(v) =>
          onApply(v.device_id, v.who === "all" ? allIds : pendingIds)
        }
      >
        <Form.Item
          name="device_id"
          label="Device"
          rules={[{ required: true, message: "Device chunein." }]}
        >
          <Select
            options={devices.map((d) => ({ value: d.id, label: d.name }))}
          />
        </Form.Item>
        <Form.Item name="who" label="Kinko">
          <Select
            options={[
              {
                value: "pending",
                label: `Sirf jinka enrollment pending hai (${pendingIds.length})`,
              },
              { value: "all", label: `Saare employees (${allIds.length})` },
            ]}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}
