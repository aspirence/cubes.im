"use client";

/**
 * Live Punch Log aur Device Settings.
 *
 * Punch Log wo jagah hai jahan machine se aaya har punch girta hai — aur isi
 * se dashboard ka check-in/check-out aur poori attendance banti hai. IN/OUT
 * row ka apna field nahi, chain se nikalta hai (`resolvedPunchDirections`),
 * kyunki buffered punch peechhe-aage aa sakta hai.
 *
 * Device Settings wahi asli settings row chalati hai jo `app_management_settings`
 * me hai — yani yahan ki har value attendance ke hisaab me seedhi lagti hai.
 */

import { useMemo, useState } from "react";
import {
  App,
  Button,
  DatePicker,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Switch,
  Table,
  TimePicker,
  Tooltip,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs from "dayjs";
import {
  useAddManagementPunch,
  useClearManagementPunches,
  useDeleteManagementPunch,
  useManagementPunches,
  useManagementPunchesRealtime,
} from "./use-management-punches";
import {
  useManagementDevices,
  useManagementEnrollments,
} from "./use-management-devices";
import { useManagementEmployees } from "./use-management-employees";
import {
  MANAGEMENT_SETTING_DEFAULTS,
  useManagementSettings,
  useSaveManagementSettings,
} from "./use-management-settings";
import { punchWindow, resolvedPunchDirections } from "./attendance";
import type { ManagementPunchWithRefs } from "./types";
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

/**
 * Jahan device apna punch post karta hai.
 *
 * Relative path hi lautata hai — server aur browser dono par ek jaisa, warna
 * hydration par do alag text ban jaate. Poora URL copy karne wala button
 * click ke waqt origin jod leta hai.
 */
export function punchEndpoint(): string {
  return "/api/webhooks/management-punch";
}

export const PUNCH_METHODS = [
  { value: "finger", label: "Fingerprint" },
  { value: "face", label: "Face" },
  { value: "card", label: "Card" },
  { value: "mobile", label: "Mobile App" },
  { value: "manual", label: "Manual (HR)" },
];

function methodLabel(m: string): string {
  return PUNCH_METHODS.find((x) => x.value === m)?.label ?? m;
}

/* ------------------------------------------------------------------ */
/* Punch darj karne wala modal — devices screen bhi isi ko kholta hai   */
/* ------------------------------------------------------------------ */

export function PunchModal({
  deviceId,
  onClose,
}: {
  deviceId?: string | null;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const { data: employees } = useManagementEmployees();
  const { data: devices } = useManagementDevices();
  const { data: settings } = useManagementSettings();
  const addPunch = useAddManagementPunch();

  const dupWindow =
    settings?.duplicate_window_secs ??
    MANAGEMENT_SETTING_DEFAULTS.duplicate_window_secs;

  return (
    <Modal
      open
      title="Add punch"
      okText="Punch darj karein"
      confirmLoading={addPunch.isPending}
      onCancel={onClose}
      onOk={() => form.submit()}
      destroyOnHidden
    >
      <p style={{ marginTop: 0, opacity: 0.7 }}>
        Device se aaya punch, ya HR ki manual entry. Record me yeh{" "}
        <b>manual</b> likha jayega — device ka naam le kar nahi.
      </p>
      <Form
        form={form}
        layout="vertical"
        initialValues={{
          device_id: deviceId ?? null,
          method: deviceId ? "finger" : "manual",
          date: dayjs(),
          time: dayjs(),
          direction: "auto",
        }}
        onFinish={async (v) => {
          const at = v.date
            .hour(v.time.hour())
            .minute(v.time.minute())
            .second(0)
            .millisecond(0);
          if (at.valueOf() > Date.now() + 60000) {
            message.error("Aane wale time ka punch darj nahi kar sakte.");
            return;
          }
          try {
            await addPunch.mutateAsync({
              employee_id: v.employee_id,
              punched_at: at.toISOString(),
              direction: v.direction,
              method: v.method,
              device_id: v.device_id || null,
              duplicateWindowSecs: dupWindow,
            });
            message.success(`Punch darj ho gaya — ${at.format("hh:mm A")}`);
            onClose();
          } catch (err) {
            message.error(errorText(err));
          }
        }}
      >
        <Form.Item
          name="employee_id"
          label="Employee"
          rules={[{ required: true, message: "Employee chunein." }]}
        >
          <Select
            showSearch
            optionFilterProp="label"
            placeholder="Naam ya code se dhoondhein"
            options={(employees ?? [])
              .filter((e) => e.active && !e.is_placeholder)
              .map((e) => ({
                value: e.id,
                label: `${e.name} (${e.emp_code})`,
              }))}
          />
        </Form.Item>
        <Form.Item name="device_id" label="Device">
          <Select
            allowClear
            placeholder="Koi device nahi (manual)"
            options={(devices ?? []).map((d) => ({
              value: d.id,
              label: d.name,
            }))}
          />
        </Form.Item>
        <Form.Item name="method" label="Method">
          <Select options={PUNCH_METHODS} />
        </Form.Item>
        <Form.Item
          name="date"
          label="Date"
          rules={[{ required: true, message: "Date chunein." }]}
        >
          <DatePicker style={{ width: "100%" }} format="DD MMM YYYY" />
        </Form.Item>
        <Form.Item
          name="time"
          label="Time"
          rules={[{ required: true, message: "Time chunein." }]}
        >
          <TimePicker style={{ width: "100%" }} format="hh:mm A" use12Hours />
        </Form.Item>
        <Form.Item
          name="direction"
          label="Direction"
          extra={`Auto me app khud tay karta hai. Duplicate window abhi ${dupWindow} second hai.`}
        >
          <Select
            options={[
              { value: "auto", label: "Auto — pichhle punch ke hisaab se" },
              { value: "in", label: "IN (check-in)" },
              { value: "out", label: "OUT (check-out)" },
            ]}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}

/* ================================================================== */
/* 3. Live Punch Log                                                   */
/* ================================================================== */

export function ManagementPunchLogScreen() {
  const c = useManagementColors();
  const { message, modal } = App.useApp();

  const [date, setDate] = useState(() => dayjs());
  const [query, setQuery] = useState("");
  const [deviceId, setDeviceId] = useState("all");
  const [dir, setDir] = useState("all");
  const [method, setMethod] = useState("all");
  const [adding, setAdding] = useState(false);

  const day = date.format("YYYY-MM-DD");
  const { data: punches, isLoading } = useManagementPunches(punchWindow(day, day));
  const { data: devices } = useManagementDevices();
  const { data: enrollments } = useManagementEnrollments();
  const { data: settings } = useManagementSettings();
  const addPunch = useAddManagementPunch();
  const deletePunch = useDeleteManagementPunch();

  // Jab tak koi yeh page khola hua hai, naya punch khud aa jata hai.
  useManagementPunchesRealtime(true);

  const directions = useMemo(
    () => resolvedPunchDirections(punches ?? []),
    [punches],
  );

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (punches ?? []).filter((p) => {
      if (deviceId !== "all" && p.device_id !== deviceId) return false;
      if (dir !== "all" && (directions.get(p.id) ?? "in") !== dir) return false;
      if (method !== "all" && p.method !== method) return false;
      if (!q) return true;
      return `${p.employee?.name ?? ""} ${p.employee?.emp_code ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [punches, query, deviceId, dir, method, directions]);

  const ins = (punches ?? []).filter((p) => directions.get(p.id) === "in").length;
  const outs = (punches ?? []).length - ins;
  const uniq = new Set((punches ?? []).map((p) => p.employee_id)).size;
  const isToday = day === dayjs().format("YYYY-MM-DD");

  /**
   * Ek asli punch jaisa punch — taaki dekha ja sake ki machine lagne par kya
   * hoga. Enrolled employee hi chunta hai, aur record me source "simulated"
   * jata hai, isliye yeh kabhi device ka punch hone ka dawa nahi karta.
   */
  const onSimulate = async () => {
    const enrolled = (enrollments ?? []).filter((e) => e.enrolled && e.employee);
    if (!enrolled.length) {
      message.info("Pehle kisi employee ka fingerprint enroll karein.");
      return;
    }
    const pick = enrolled[Math.floor(Math.random() * enrolled.length)];
    try {
      await addPunch.mutateAsync({
        employee_id: pick.employee_id,
        punched_at: new Date().toISOString(),
        direction: "auto",
        method: "finger",
        device_id: pick.device_id,
        source: "simulated",
        duplicateWindowSecs:
          settings?.duplicate_window_secs ??
          MANAGEMENT_SETTING_DEFAULTS.duplicate_window_secs,
      });
      message.success(
        `${pick.employee?.name ?? "Employee"} — punch ${dayjs().format("hh:mm A")}`,
      );
      if (!isToday) setDate(dayjs());
    } catch (err) {
      message.error(errorText(err));
    }
  };

  const onDelete = (p: ManagementPunchWithRefs) => {
    modal.confirm({
      title: "Punch hatayein?",
      content: `${p.employee?.name ?? "Is employee"} ka ${dayjs(p.punched_at).format("hh:mm A")} wala punch hat jayega, aur us din ke working hours dobara banenge.`,
      okText: "Hata do",
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deletePunch.mutateAsync(p.id);
          message.success("Punch hata diya.");
        } catch (err) {
          message.error(errorText(err));
        }
      },
    });
  };

  const columns: ColumnsType<ManagementPunchWithRefs> = [
    {
      title: "Time",
      dataIndex: "punched_at",
      width: 120,
      fixed: "left",
      sorter: (a, b) => a.punched_at.localeCompare(b.punched_at),
      defaultSortOrder: "descend",
      render: (v: string) => (
        <code style={{ fontSize: 12.5 }}>{dayjs(v).format("hh:mm A")}</code>
      ),
    },
    {
      title: "Employee",
      key: "employee",
      width: 220,
      render: (_v, p) =>
        p.employee ? (
          <TwoLine title={p.employee.name} sub={p.employee.emp_code} />
        ) : (
          <span style={{ color: c.textTertiary }}>hata diya gaya</span>
        ),
    },
    {
      title: "Direction",
      key: "direction",
      width: 120,
      align: "center",
      render: (_v, p) =>
        directions.get(p.id) === "out" ? (
          <ManagementChip tone="amber">OUT</ManagementChip>
        ) : (
          <ManagementChip tone="green">IN</ManagementChip>
        ),
    },
    {
      title: "Method",
      dataIndex: "method",
      width: 140,
      render: (v: string) => methodLabel(v),
    },
    {
      title: "Device",
      key: "device",
      width: 180,
      render: (_v, p) => p.device?.name ?? "—",
    },
    {
      title: "Source",
      dataIndex: "source",
      width: 130,
      align: "center",
      render: (v: string) =>
        v === "device" ? (
          <ManagementChip tone="green">Device</ManagementChip>
        ) : v === "simulated" ? (
          <ManagementChip tone="blue">Simulated</ManagementChip>
        ) : v === "import" ? (
          <ManagementChip tone="grey">Import</ManagementChip>
        ) : (
          <ManagementChip tone="amber">HR entry</ManagementChip>
        ),
    },
    {
      title: "Action",
      key: "action",
      width: 80,
      render: (_v, p) => (
        <Tooltip title="Punch hatayein">
          <Button
            type="text"
            danger
            icon={<MIcon name="delete" size={18} />}
            onClick={() => onDelete(p)}
          />
        </Tooltip>
      ),
    },
  ];

  return (
    <>
      <div
        style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 16 }}
      >
        <PunchTile
          icon="schedule"
          tint={c.indigo}
          tintSoft={c.indigoSoft}
          value={(punches ?? []).length}
          label="Total Punches"
        />
        <PunchTile
          icon="login"
          tint={c.green}
          tintSoft={c.greenSoft}
          value={ins}
          label="Check-ins"
        />
        <PunchTile
          icon="logout"
          tint={c.amber}
          tintSoft={c.amberSoft}
          value={outs}
          label="Check-outs"
        />
        <PunchTile
          icon="group"
          tint={c.purple}
          tintSoft={c.purpleSoft}
          value={uniq}
          label="Unique Employees"
        />
      </div>

      <ManagementCard
        title="Live Punch Log"
        subtitle={`${(punches ?? []).length} punches on ${date.format("DD MMM YYYY")}${isToday ? " (aaj)" : ""}`}
        count={rows.length}
        note={
          <>
            Device se aaya har punch yahan girta hai, aur isi se attendance
            banti hai. Page khula rehne par naya punch khud dikh jata hai —
            refresh ki zaroorat nahi.
          </>
        }
        actions={
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Employee naam ya ID"
              prefix={<MIcon name="search" size={16} color={c.textTertiary} />}
              style={{ width: 200 }}
              allowClear
            />
            <DatePicker
              value={date}
              onChange={(d) => d && setDate(d)}
              format="DD MMM YYYY"
              allowClear={false}
            />
            <Select
              value={deviceId}
              onChange={setDeviceId}
              style={{ width: 170 }}
              options={[
                { value: "all", label: "Saare devices" },
                ...(devices ?? []).map((d) => ({ value: d.id, label: d.name })),
              ]}
            />
            <Select
              value={dir}
              onChange={setDir}
              style={{ width: 130 }}
              options={[
                { value: "all", label: "IN + OUT" },
                { value: "in", label: "Sirf IN" },
                { value: "out", label: "Sirf OUT" },
              ]}
            />
            <Select
              value={method}
              onChange={setMethod}
              style={{ width: 160 }}
              options={[
                { value: "all", label: "Saare methods" },
                ...PUNCH_METHODS,
              ]}
            />
            <Button
              icon={<MIcon name="download" size={16} />}
              onClick={() =>
                exportCsv(
                  `punch-log-${day}.csv`,
                  [
                    "Date",
                    "Time",
                    "Employee ID",
                    "Name",
                    "Direction",
                    "Method",
                    "Device",
                    "Source",
                  ],
                  rows.map((p) => [
                    dayjs(p.punched_at).format("YYYY-MM-DD"),
                    dayjs(p.punched_at).format("hh:mm A"),
                    p.employee?.emp_code ?? "",
                    p.employee?.name ?? "",
                    (directions.get(p.id) ?? "in").toUpperCase(),
                    methodLabel(p.method),
                    p.device?.name ?? "",
                    p.source,
                  ]),
                )
              }
            >
              Export
            </Button>
            <Button
              icon={<MIcon name="bolt" size={16} />}
              loading={addPunch.isPending}
              onClick={onSimulate}
            >
              Simulate punch
            </Button>
            <Button type="primary" onClick={() => setAdding(true)}>
              Add punch
            </Button>
          </div>
        }
      >
        <Table
          rowKey="id"
          size="middle"
          loading={isLoading}
          columns={columns}
          dataSource={rows}
          scroll={{ x: 990 }}
          pagination={MANAGEMENT_PAGINATION}
          locale={{
            emptyText: (
              <NoDataFound label="Is din koi punch nahi — doosri date chunein, ya Simulate punch dabayein" />
            ),
          }}
        />
      </ManagementCard>

      {adding ? <PunchModal onClose={() => setAdding(false)} /> : null}
    </>
  );
}

function PunchTile({
  icon,
  tint,
  tintSoft,
  value,
  label,
}: {
  icon: string;
  tint: string;
  tintSoft: string;
  value: number;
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
/* 4. Device Settings                                                  */
/* ================================================================== */

/** Ek switch, uske naam aur ek line ki wajah ke saath. */
function SettingSwitch({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  const c = useManagementColors();
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 14,
        padding: "10px 0",
        borderBottom: `1px solid ${c.hair}`,
      }}
    >
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", color: c.text, fontSize: 13.5 }}>
          {label}
        </span>
        <span style={{ display: "block", color: c.textTertiary, fontSize: 12 }}>
          {hint}
        </span>
      </span>
      <Switch checked={value} onChange={onChange} />
    </div>
  );
}

type DeviceSettingsForm = {
  auto_sync: boolean;
  sync_interval_mins: number;
  auto_checkout_hours: number;
  offline_buffer: boolean;
  duplicate_window_secs: number;
  direction_mode: string;
  late_grace_mins: number;
  half_day_after_mins: number;
  full_day_mins: number;
  mark_late: boolean;
  allowed_methods: string[];
  push_url: string;
  seed_demo_punches: boolean;
};

const SETTING_FALLBACK: DeviceSettingsForm = {
  auto_sync: true,
  sync_interval_mins: 5,
  auto_checkout_hours: 14,
  offline_buffer: true,
  duplicate_window_secs: MANAGEMENT_SETTING_DEFAULTS.duplicate_window_secs,
  direction_mode: "auto",
  late_grace_mins: MANAGEMENT_SETTING_DEFAULTS.late_grace_mins,
  half_day_after_mins: MANAGEMENT_SETTING_DEFAULTS.half_day_after_mins,
  full_day_mins: MANAGEMENT_SETTING_DEFAULTS.full_day_mins,
  mark_late: true,
  allowed_methods: ["finger", "mobile", "manual"],
  push_url: "",
  seed_demo_punches: false,
};

export function ManagementDeviceSettingsScreen() {
  const c = useManagementColors();
  const { message, modal } = App.useApp();
  const { data: settings, isLoading } = useManagementSettings();
  const { data: devices } = useManagementDevices();
  const save = useSaveManagementSettings();
  const clearPunches = useClearManagementPunches();

  const today = dayjs().format("YYYY-MM-DD");
  const { data: todayPunches } = useManagementPunches(punchWindow(today, today));

  const [form] = Form.useForm<DeviceSettingsForm>();

  const initial: DeviceSettingsForm = {
    ...SETTING_FALLBACK,
    ...(settings
      ? {
          auto_sync: settings.auto_sync,
          sync_interval_mins: settings.sync_interval_mins,
          auto_checkout_hours: settings.auto_checkout_hours,
          offline_buffer: settings.offline_buffer,
          duplicate_window_secs: settings.duplicate_window_secs,
          direction_mode: settings.direction_mode,
          late_grace_mins: settings.late_grace_mins,
          half_day_after_mins: settings.half_day_after_mins,
          full_day_mins: settings.full_day_mins,
          mark_late: settings.mark_late,
          allowed_methods: settings.allowed_methods,
          push_url: settings.push_url,
          seed_demo_punches: settings.seed_demo_punches,
        }
      : {}),
  };

  const endpoint = punchEndpoint();
  const sampleSerial = (devices ?? [])[0]?.serial ?? "AW-ENT-1001";

  const onSave = async (v: DeviceSettingsForm) => {
    if (Number(v.half_day_after_mins) >= Number(v.full_day_mins)) {
      message.error("Half day, full day se kam hona chahiye.");
      return;
    }
    const url = (v.push_url ?? "").trim();
    if (url && !/^https?:\/\//i.test(url)) {
      message.error("Push URL http:// ya https:// se shuru hona chahiye.");
      return;
    }
    try {
      await save.mutateAsync({
        auto_sync: v.auto_sync,
        sync_interval_mins: Number(v.sync_interval_mins),
        auto_checkout_hours: Number(v.auto_checkout_hours),
        offline_buffer: v.offline_buffer,
        duplicate_window_secs: Number(v.duplicate_window_secs),
        direction_mode: v.direction_mode,
        late_grace_mins: Number(v.late_grace_mins),
        half_day_after_mins: Number(v.half_day_after_mins),
        full_day_mins: Number(v.full_day_mins),
        mark_late: v.mark_late,
        allowed_methods: v.allowed_methods,
        push_url: url,
        seed_demo_punches: v.seed_demo_punches,
        updated_at: new Date().toISOString(),
      });
      message.success("Device settings save ho gayi");
    } catch (err) {
      message.error(errorText(err));
    }
  };

  const onReset = () => {
    modal.confirm({
      title: "Default par wapas?",
      content:
        "Saari device settings factory default par chali jayengi. Devices aur punch records nahi hatenge.",
      okText: "Default lagao",
      onOk: () => {
        form.setFieldsValue(SETTING_FALLBACK);
        message.info("Default values form me aa gayi — Save dabana baaki hai.");
      },
    });
  };

  const onClearPunches = () => {
    modal.confirm({
      title: "Saare punch mitayein?",
      content: `Aaj ke ${todayPunches?.length ?? 0} samet is team ke saare punch records hat jayenge. Dashboard ka check-in / check-out khali ho jayega aur attendance dobara banegi.`,
      okText: "Mita do",
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await clearPunches.mutateAsync();
          message.success("Punch records mit gaye.");
        } catch (err) {
          message.error(errorText(err));
        }
      },
    });
  };

  const box: React.CSSProperties = {
    border: `1px solid ${c.hair}`,
    borderRadius: 12,
    background: c.panel,
    padding: "14px 16px",
  };
  const head: React.CSSProperties = {
    fontWeight: 600,
    color: c.text,
    display: "flex",
    alignItems: "center",
    gap: 8,
    marginBottom: 6,
  };

  return (
    <ManagementCard
      title="Device Settings"
      subtitle="Punch rules, sync aur integration — saare devices par lagu"
      note="Kisi ek device ka alag behaviour chahiye to Biometric Devices page par us device ko edit karein."
      actions={
        <div style={{ display: "flex", gap: 10 }}>
          <Button icon={<MIcon name="restart_alt" size={16} />} onClick={onReset}>
            Reset to default
          </Button>
          <Button
            type="primary"
            loading={save.isPending}
            onClick={() => form.submit()}
          >
            Save settings
          </Button>
        </div>
      }
    >
      {isLoading ? null : (
        <Form
          form={form}
          layout="vertical"
          initialValues={initial}
          onFinish={onSave}
          style={{ padding: 16 }}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(330px, 1fr))",
              gap: 14,
            }}
          >
            <div style={box}>
              <div style={head}>
                <MIcon name="sync" size={18} color={c.indigo} />
                Sync
              </div>
              <Form.Item name="auto_sync" valuePropName="checked" noStyle>
                <SwitchField
                  label="Auto sync"
                  hint="Device se apne aap naye punch kheenche"
                />
              </Form.Item>
              <div style={{ display: "flex", gap: 12, marginTop: 12 }}>
                <Form.Item
                  name="sync_interval_mins"
                  label="Sync interval (minute)"
                  style={{ flex: 1 }}
                  rules={[{ required: true, message: "Value chahiye." }]}
                >
                  <InputNumber min={1} max={1440} style={{ width: "100%" }} />
                </Form.Item>
                <Form.Item
                  name="auto_checkout_hours"
                  label="Auto check-out (ghante)"
                  style={{ flex: 1 }}
                  rules={[{ required: true, message: "Value chahiye." }]}
                >
                  <InputNumber min={1} max={24} style={{ width: "100%" }} />
                </Form.Item>
              </div>
              <Form.Item name="offline_buffer" valuePropName="checked" noStyle>
                <SwitchField
                  label="Offline buffer"
                  hint="Net jaane par device punch jama rakhe, baad me bheje"
                />
              </Form.Item>
            </div>

            <div style={box}>
              <div style={head}>
                <MIcon name="schedule" size={18} color={c.amber} />
                Punch Rules
              </div>
              <div style={{ display: "flex", gap: 12 }}>
                <Form.Item
                  name="duplicate_window_secs"
                  label="Duplicate window (second)"
                  style={{ flex: 1 }}
                  rules={[{ required: true, message: "Value chahiye." }]}
                >
                  <InputNumber min={0} max={3600} style={{ width: "100%" }} />
                </Form.Item>
                <Form.Item
                  name="direction_mode"
                  label="IN / OUT kaise tay ho"
                  style={{ flex: 1 }}
                >
                  <Select
                    options={[
                      { value: "auto", label: "Auto — baari baari IN, OUT" },
                      { value: "device", label: "Device batayega" },
                    ]}
                  />
                </Form.Item>
              </div>
              <div style={{ display: "flex", gap: 12 }}>
                <Form.Item
                  name="late_grace_mins"
                  label="Late grace (minute)"
                  style={{ flex: 1 }}
                  rules={[{ required: true, message: "Value chahiye." }]}
                >
                  <InputNumber min={0} max={180} style={{ width: "100%" }} />
                </Form.Item>
                <Form.Item
                  name="half_day_after_mins"
                  label="Half day (minute se kam)"
                  style={{ flex: 1 }}
                  rules={[{ required: true, message: "Value chahiye." }]}
                >
                  <InputNumber min={0} max={1440} style={{ width: "100%" }} />
                </Form.Item>
                <Form.Item
                  name="full_day_mins"
                  label="Full day (minute)"
                  style={{ flex: 1 }}
                  rules={[{ required: true, message: "Value chahiye." }]}
                >
                  <InputNumber min={60} max={1440} style={{ width: "100%" }} />
                </Form.Item>
              </div>
              <Form.Item name="mark_late" valuePropName="checked" noStyle>
                <SwitchField
                  label="Late mark karein"
                  hint="Shift start + grace ke baad aane par Late tag lagega"
                />
              </Form.Item>
            </div>

            <div style={box}>
              <div style={head}>
                <MIcon name="fingerprint" size={18} color={c.purple} />
                Allowed Punch Methods
              </div>
              <Form.Item
                name="allowed_methods"
                extra="Jo yahan nahi hai, us tarike se aaya punch mana kar diya jayega."
                rules={[
                  {
                    validator: (_r, v: string[] | undefined) =>
                      v?.length
                        ? Promise.resolve()
                        : Promise.reject(
                            new Error(
                              "Kam se kam ek method rakhein, warna koi punch hi nahi kar payega.",
                            ),
                          ),
                  },
                ]}
              >
                <Select
                  mode="multiple"
                  options={PUNCH_METHODS}
                  style={{ width: "100%" }}
                />
              </Form.Item>
            </div>

            <div style={box}>
              <div style={head}>
                <MIcon name="link" size={18} color={c.blue} />
                Integration
              </div>
              <Form.Item
                name="push_url"
                label="Push URL"
                extra="Device ke menu me yahi URL jata hai: Comm → Cloud Server (ADMS)."
              >
                <Input placeholder={`https://aapka-domain${endpoint}`} />
              </Form.Item>
              <Typography.Paragraph
                style={{
                  background: c.bg,
                  border: `1px solid ${c.hair}`,
                  borderRadius: 10,
                  padding: 12,
                  fontFamily: "monospace",
                  fontSize: 12,
                  whiteSpace: "pre-wrap",
                  margin: 0,
                }}
              >
                {`POST ${endpoint}
x-device-token: <device ka push token>

{
  "serial": "${sampleSerial}",
  "userId": "101",
  "time":   "2026-12-16T10:42:00+05:30",
  "method": "finger",
  "dir":    "auto"
}`}
              </Typography.Paragraph>
              <Button
                size="small"
                style={{ marginTop: 10 }}
                onClick={() => {
                  const full = `${window.location.origin}${endpoint}`;
                  void navigator.clipboard?.writeText(full);
                  message.success(`Copy ho gaya: ${full}`);
                }}
              >
                Poora URL copy karein
              </Button>
            </div>
          </div>

          <div style={{ ...box, marginTop: 14 }}>
            <div style={head}>
              <MIcon name="info" size={18} color={c.textTertiary} />
              Demo Data
            </div>
            <Form.Item name="seed_demo_punches" valuePropName="checked" noStyle>
              <SwitchField
                label="Demo punches banayein"
                hint="Seed data se aaj ke punch bana deta hai, taaki dashboard khali na dikhe"
              />
            </Form.Item>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                marginTop: 12,
              }}
            >
              <Button
                danger
                loading={clearPunches.isPending}
                onClick={onClearPunches}
              >
                Saare punch records mitayein
              </Button>
              <span style={{ color: c.textTertiary, fontSize: 12.5 }}>
                {todayPunches?.length ?? 0} punch aaj
              </span>
            </div>
          </div>
        </Form>
      )}
    </ManagementCard>
  );
}

/**
 * Form.Item ke andar baithne wala switch.
 *
 * antd `value`/`onChange` deta hai, aur `valuePropName="checked"` ke saath
 * `checked` — dono ko ek jagah samet liya, taaki har switch ke liye alag
 * wrapper na likhna pade.
 */
function SwitchField({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked?: boolean;
  onChange?: (v: boolean) => void;
}) {
  return (
    <SettingSwitch
      label={label}
      hint={hint}
      value={!!checked}
      onChange={(v) => onChange?.(v)}
    />
  );
}
