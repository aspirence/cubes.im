"use client";

/**
 * Add Details — the whole employee record, in the seven sections the joining
 * form is organised into.
 *
 * Two tables sit behind one form. Name, code, designation, department, branch,
 * shift, joining date, mobile, email and monthly gross are columns on
 * `app_management_employees`, because the register lists them for everyone at
 * once. The other fifty-odd are on `app_management_employee_details`, fetched
 * per team but only ever read here. Saving writes both, in that order, because
 * a brand-new person has no id to hang their details on until the employee row
 * exists.
 *
 * An existing record opens read-only. Someone looking up a bank account should
 * not be one stray keystroke away from changing it, so "Edit Form" is the step
 * that makes the fields writable and "Save Details" stays disabled until then.
 * A new employee skips that and opens ready to type.
 */

import { useMemo, useState } from "react";
import {
  App,
  Button,
  Col,
  Collapse,
  DatePicker,
  Form,
  Input,
  InputNumber,
  Modal,
  Row,
  Select,
  Switch,
} from "antd";
import dayjs from "dayjs";
import {
  useCreateManagementEmployee,
  useUpdateManagementEmployee,
  useSaveManagementEmployeeDetails,
} from "./use-management-employees";
import type {
  ManagementBranch,
  ManagementDepartment,
  ManagementEmployeeDetails,
  ManagementEmployeeWithRefs,
  ManagementShift,
} from "./types";
import { MIcon, errorText, useManagementColors } from "./ui";

/* ------------------------------------------------------------------ */
/* Option lists                                                        */
/* ------------------------------------------------------------------ */

const EMPLOYMENT_TYPES = [
  { value: "full-time", label: "Full-time" },
  { value: "part-time", label: "Part-time" },
  { value: "intern", label: "Intern" },
  { value: "contract", label: "Contract" },
  { value: "consultant", label: "Consultant" },
];

const SALARY_MODES = [
  { value: "bank", label: "Bank transfer" },
  { value: "cash", label: "Cash" },
  { value: "cheque", label: "Cheque" },
  { value: "upi", label: "UPI" },
];

const GENDERS = ["Male", "Female", "Other", "Prefer not to say"].map((v) => ({
  value: v,
  label: v,
}));

const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map(
  (v) => ({ value: v, label: v }),
);

const MARITAL_STATUSES = ["Single", "Married", "Divorced", "Widowed"].map(
  (v) => ({ value: v, label: v }),
);

const RELATIONS = [
  "Father",
  "Mother",
  "Spouse",
  "Sibling",
  "Child",
  "Guardian",
  "Friend",
  "Other",
].map((v) => ({ value: v, label: v }));

/* ------------------------------------------------------------------ */
/* Draft shape                                                         */
/* ------------------------------------------------------------------ */

/**
 * Everything the form holds, flat.
 *
 * Dates are dayjs here and strings in the database; the conversion happens
 * once on the way in and once on the way out rather than at every field.
 */
type DraftValue = string | number | boolean | dayjs.Dayjs | null | undefined;

export type DetailsDraft = Record<string, DraftValue> & {
  name: string;
  emp_code: string;
};

/**
 * The details row as the database would create it.
 *
 * This is here because a PostgREST upsert replaces the whole row: anything the
 * payload leaves out is written as the column default, not left alone. Saving
 * therefore has to send a complete record, and a person with no details row
 * yet has to start from one — otherwise the three `not null` booleans arrive
 * as null and the write is rejected.
 *
 * Kept in the same order as the migration so the two can be read side by side.
 */
const DETAIL_DEFAULTS: Record<string, DraftValue> = {
  // Basic
  employment_type: "full-time",
  reporting_manager: "",
  work_location: "",
  official_email: "",
  confirmation_date: null,
  // Salary
  salary_mode: "bank",
  basic_pct: null,
  hra_pct: null,
  conveyance: 0,
  medical_allowance: 0,
  special_allowance: 0,
  pf_applicable: false,
  pf_number: "",
  uan: "",
  esi_applicable: false,
  esi_number: "",
  pt_applicable: false,
  // Bank
  bank_name: "",
  bank_branch: "",
  account_name: "",
  account_number: "",
  ifsc: "",
  upi_id: "",
  // Legal documents
  pan: "",
  aadhaar_last4: "",
  passport_number: "",
  driving_licence: "",
  contract_end: null,
  document_remark: "",
  // Emergency contact
  emergency_name: "",
  emergency_relation: "",
  emergency_mobile: "",
  emergency_alt_mobile: "",
  emergency_address: "",
  // Personal
  gender: "",
  dob: null,
  blood_group: "",
  marital_status: "",
  father_name: "",
  mother_name: "",
  spouse_name: "",
  personal_email: "",
  current_address: "",
  permanent_address: "",
  // Reference
  reference_name: "",
  reference_relation: "",
  reference_company: "",
  reference_mobile: "",
  reference_email: "",
  reference_remark: "",
};

/** Columns on `app_management_employees` rather than the details table. */
const EMPLOYEE_FIELDS = [
  "name",
  "emp_code",
  "designation",
  "department_id",
  "branch_id",
  "shift_id",
  "doj",
  "ctc",
  "mobile",
  "email",
] as const;

/** Fields the details table stores as a date. */
const DETAIL_DATES = ["confirmation_date", "contract_end", "dob"] as const;

function toDraft(
  employee: ManagementEmployeeWithRefs | null,
  details: ManagementEmployeeDetails | undefined,
): DetailsDraft {
  const d = (details ?? {}) as Partial<ManagementEmployeeDetails>;
  const draft: DetailsDraft = {
    ...DETAIL_DEFAULTS,
    name: employee?.name ?? "",
    emp_code: employee?.emp_code ?? "",
    designation: employee?.designation ?? "",
    department_id: employee?.department_id ?? null,
    branch_id: employee?.branch_id ?? null,
    shift_id: employee?.shift_id ?? null,
    doj: employee?.doj ? dayjs(employee.doj) : null,
    ctc: employee?.ctc ?? null,
    mobile: employee?.mobile ?? "",
    email: employee?.email ?? "",
  };
  // Everything else comes off the details row as-is, with dates lifted into
  // dayjs so the pickers can read them.
  for (const [key, value] of Object.entries(d)) {
    if (key === "employee_id" || key === "team_id") continue;
    if (key === "created_at" || key === "updated_at") continue;
    draft[key] = (DETAIL_DATES as readonly string[]).includes(key)
      ? value
        ? dayjs(value as string)
        : null
      : value;
  }
  return draft;
}

/* ------------------------------------------------------------------ */
/* Section scaffolding                                                 */
/* ------------------------------------------------------------------ */

/** Two fields to a row on a wide modal, one on a narrow one. */
function Half({ children }: { children: React.ReactNode }) {
  return (
    <Col xs={24} sm={12}>
      {children}
    </Col>
  );
}

function Full({ children }: { children: React.ReactNode }) {
  return <Col span={24}>{children}</Col>;
}

export function EmployeeDetailsForm({
  employee,
  details,
  branches,
  departments,
  shifts,
  onClose,
}: {
  /** Null means a new employee; the form opens editable. */
  employee: ManagementEmployeeWithRefs | null;
  details: ManagementEmployeeDetails | undefined;
  branches: ManagementBranch[];
  departments: ManagementDepartment[];
  shifts: ManagementShift[];
  onClose: () => void;
}) {
  const c = useManagementColors();
  const { message } = App.useApp();
  const [form] = Form.useForm<DetailsDraft>();

  const createEmployee = useCreateManagementEmployee();
  const updateEmployee = useUpdateManagementEmployee();
  const saveDetails = useSaveManagementEmployeeDetails();

  const isNew = !employee;

  /**
   * The caller mounts this per person, so the starting point is simply the
   * initial state — no syncing, no effect. A new employee opens ready to
   * type; an existing record opens locked.
   */
  const [editable, setEditable] = useState(isNew);
  const [dirty, setDirty] = useState(false);

  /** The values as last saved, used to fill the form and to back the save. */
  const base = useMemo(() => toDraft(employee, details), [employee, details]);

  const saving =
    createEmployee.isPending || updateEmployee.isPending || saveDetails.isPending;

  const save = async () => {
    let values: DetailsDraft;
    try {
      values = await form.validateFields();
    } catch {
      // antd has already marked the offending field; the one thing it cannot
      // do is open the collapsed section the field is hiding in.
      message.error("Some required details are missing — check Basic Details.");
      return;
    }

    const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    const date = (v: unknown) =>
      dayjs.isDayjs(v) ? v.format("YYYY-MM-DD") : null;

    const employeePatch = {
      name: text(values.name),
      emp_code: text(values.emp_code),
      designation: text(values.designation),
      department_id: (values.department_id as string | null) ?? null,
      branch_id: (values.branch_id as string | null) ?? null,
      shift_id: (values.shift_id as string | null) ?? null,
      doj: date(values.doj),
      ctc: (values.ctc as number | null) ?? 0,
      mobile: text(values.mobile),
      email: text(values.email),
    };

    const detailPatch: Record<string, unknown> = {};
    for (const [key, value] of Object.entries({ ...base, ...values })) {
      if ((EMPLOYEE_FIELDS as readonly string[]).includes(key)) continue;
      detailPatch[key] = (DETAIL_DATES as readonly string[]).includes(key)
        ? date(value)
        : typeof value === "string"
          ? value.trim()
          : (value ?? null);
    }

    try {
      // The employee row has to exist before anything can point at it.
      const id = employee
        ? (await updateEmployee.mutateAsync({
            id: employee.id,
            patch: employeePatch,
          }),
          employee.id)
        : (await createEmployee.mutateAsync(employeePatch)).id;

      await saveDetails.mutateAsync({ employee_id: id, ...detailPatch });
      message.success(
        employee
          ? `${employeePatch.name} updated.`
          : `${employeePatch.name} added.`,
      );
      onClose();
    } catch (err) {
      /**
       * `emp_code` is unique per team, and a clash is the one failure a person
       * can fix themselves — so it is named rather than shown raw.
       */
      const raw = errorText(err);
      message.error(
        /duplicate key|23505/.test(raw)
          ? `Employee code ${employeePatch.emp_code} is already used by someone on this team.`
          : raw,
      );
    }
  };

  /** Every field is locked until "Edit Form" is pressed on an existing record. */
  const ro = !editable;

  const sections = useMemo(
    () => [
      {
        key: "basic",
        label: "Basic Details",
        children: (
          <Row gutter={16}>
            <Half>
              <Form.Item
                name="name"
                label="Employee name"
                rules={[{ required: true, message: "A name is required." }]}
              >
                <Input placeholder="Vinay Shankar Dubey" readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item
                name="emp_code"
                label="Employee code"
                tooltip="Every punch, report and payslip is read against this code, so it has to be unique on the team."
                rules={[{ required: true, message: "A code is required." }]}
              >
                <Input placeholder="AW103" readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="designation" label="Designation">
                <Input placeholder="Software Engineer" readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="department_id" label="Department">
                <Select
                  allowClear
                  disabled={ro}
                  placeholder="Pick a department"
                  options={departments.map((d) => ({
                    value: d.id,
                    label: d.name,
                  }))}
                />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="branch_id" label="Master branch">
                <Select
                  allowClear
                  disabled={ro}
                  placeholder="Pick a branch"
                  options={branches.map((b) => ({ value: b.id, label: b.name }))}
                />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item
                name="shift_id"
                label="Shift"
                tooltip="Attendance is read against this shift — late marks, half days and break time all come from it."
              >
                <Select
                  allowClear
                  disabled={ro}
                  placeholder="Pick a shift"
                  options={shifts.map((s) => ({ value: s.id, label: s.name }))}
                />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="employment_type" label="Employment type">
                <Select disabled={ro} options={EMPLOYMENT_TYPES} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="reporting_manager" label="Reporting manager">
                <Input placeholder="Rahul Singh" readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="doj" label="Date of joining">
                <DatePicker
                  style={{ width: "100%" }}
                  format="DD MMM YYYY"
                  disabled={ro}
                />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item
                name="confirmation_date"
                label="Confirmation date"
                tooltip="When probation ended and the role became permanent."
              >
                <DatePicker
                  style={{ width: "100%" }}
                  format="DD MMM YYYY"
                  disabled={ro}
                />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="work_location" label="Work location">
                <Input placeholder="Lucknow — Head Office" readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="mobile" label="Mobile">
                <Input placeholder="98XXXXXXXX" readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="email" label="Email">
                <Input placeholder="name@company.com" readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="official_email" label="Official email">
                <Input placeholder="name@aspirence.com" readOnly={ro} />
              </Form.Item>
            </Half>
          </Row>
        ),
      },
      {
        key: "salary",
        label: "Salary Details",
        children: (
          <Row gutter={16}>
            <Half>
              <Form.Item
                name="ctc"
                label="Monthly gross (₹)"
                tooltip="Payroll derives every other figure from this."
              >
                <InputNumber
                  style={{ width: "100%" }}
                  min={0}
                  step={1000}
                  disabled={ro}
                />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="salary_mode" label="Paid by">
                <Select disabled={ro} options={SALARY_MODES} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item
                name="basic_pct"
                label="Basic (% of gross)"
                tooltip="Left empty, the payroll group's split applies instead."
              >
                <InputNumber
                  style={{ width: "100%" }}
                  min={0}
                  max={100}
                  disabled={ro}
                  placeholder="Payroll group default"
                />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="hra_pct" label="HRA (% of basic)">
                <InputNumber
                  style={{ width: "100%" }}
                  min={0}
                  max={100}
                  disabled={ro}
                  placeholder="Payroll group default"
                />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="conveyance" label="Conveyance (₹)">
                <InputNumber style={{ width: "100%" }} min={0} disabled={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="medical_allowance" label="Medical allowance (₹)">
                <InputNumber style={{ width: "100%" }} min={0} disabled={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="special_allowance" label="Special allowance (₹)">
                <InputNumber style={{ width: "100%" }} min={0} disabled={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item
                name="pt_applicable"
                label="Professional tax"
                valuePropName="checked"
              >
                <Switch disabled={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item
                name="pf_applicable"
                label="Provident fund"
                valuePropName="checked"
              >
                <Switch disabled={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="pf_number" label="PF number">
                <Input readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item
                name="uan"
                label="UAN"
                tooltip="Universal Account Number — the same twelve digits follow the employee between jobs."
              >
                <Input readOnly={ro} maxLength={12} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item
                name="esi_applicable"
                label="ESI"
                valuePropName="checked"
              >
                <Switch disabled={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="esi_number" label="ESI number">
                <Input readOnly={ro} />
              </Form.Item>
            </Half>
          </Row>
        ),
      },
      {
        key: "bank",
        label: "Bank Details",
        children: (
          <Row gutter={16}>
            <Half>
              <Form.Item name="bank_name" label="Bank name">
                <Input placeholder="State Bank of India" readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="bank_branch" label="Branch">
                <Input placeholder="Hazratganj" readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item
                name="account_name"
                label="Account holder name"
                tooltip="A name that differs from the employee's is the usual reason a transfer bounces, so it is kept separately."
              >
                <Input readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="account_number" label="Account number">
                <Input readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item
                name="ifsc"
                label="IFSC"
                normalize={(v: string) => (v ?? "").toUpperCase()}
                rules={[
                  {
                    pattern: /^([A-Z]{4}0[A-Z0-9]{6})?$/,
                    message: "Eleven characters, like SBIN0001234.",
                  },
                ]}
              >
                <Input placeholder="SBIN0001234" readOnly={ro} maxLength={11} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="upi_id" label="UPI ID">
                <Input placeholder="name@bank" readOnly={ro} />
              </Form.Item>
            </Half>
          </Row>
        ),
      },
      {
        key: "legal",
        label: "Legal Documents",
        children: (
          <Row gutter={16}>
            <Half>
              <Form.Item
                name="pan"
                label="PAN"
                normalize={(v: string) => (v ?? "").toUpperCase()}
                rules={[
                  {
                    pattern: /^([A-Z]{5}[0-9]{4}[A-Z])?$/,
                    message: "Ten characters, like ABCDE1234F.",
                  },
                ]}
              >
                <Input placeholder="ABCDE1234F" readOnly={ro} maxLength={10} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item
                name="aadhaar_last4"
                label="Aadhaar (last 4 digits)"
                tooltip="Only the last four are stored. Holding the full twelve would put this record under the Aadhaar Act, and four digits are enough to tell two people's documents apart."
                rules={[
                  {
                    pattern: /^([0-9]{4})?$/,
                    message: "Four digits, or leave it empty.",
                  },
                ]}
              >
                <Input placeholder="1234" readOnly={ro} maxLength={4} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="passport_number" label="Passport number">
                <Input readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="driving_licence" label="Driving licence">
                <Input readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item
                name="contract_end"
                label="Contract ends"
                tooltip="For fixed-term and consultant engagements."
              >
                <DatePicker
                  style={{ width: "100%" }}
                  format="DD MMM YYYY"
                  disabled={ro}
                />
              </Form.Item>
            </Half>
            <Full>
              <Form.Item name="document_remark" label="Remark">
                <Input.TextArea
                  rows={2}
                  readOnly={ro}
                  placeholder="What is on file, what is still awaited."
                />
              </Form.Item>
            </Full>
          </Row>
        ),
      },
      {
        key: "emergency",
        label: "Emergency Contact Information",
        children: (
          <Row gutter={16}>
            <Half>
              <Form.Item name="emergency_name" label="Contact name">
                <Input readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="emergency_relation" label="Relationship">
                <Select
                  allowClear
                  disabled={ro}
                  placeholder="Pick one"
                  options={RELATIONS}
                />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="emergency_mobile" label="Mobile">
                <Input placeholder="98XXXXXXXX" readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="emergency_alt_mobile" label="Alternate mobile">
                <Input readOnly={ro} />
              </Form.Item>
            </Half>
            <Full>
              <Form.Item name="emergency_address" label="Address">
                <Input.TextArea rows={2} readOnly={ro} />
              </Form.Item>
            </Full>
          </Row>
        ),
      },
      {
        key: "personal",
        label: "Personal Information",
        children: (
          <Row gutter={16}>
            <Half>
              <Form.Item name="gender" label="Gender">
                <Select
                  allowClear
                  disabled={ro}
                  placeholder="Pick one"
                  options={GENDERS}
                />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="dob" label="Date of birth">
                <DatePicker
                  style={{ width: "100%" }}
                  format="DD MMM YYYY"
                  disabled={ro}
                />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="blood_group" label="Blood group">
                <Select
                  allowClear
                  disabled={ro}
                  placeholder="Pick one"
                  options={BLOOD_GROUPS}
                />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="marital_status" label="Marital status">
                <Select
                  allowClear
                  disabled={ro}
                  placeholder="Pick one"
                  options={MARITAL_STATUSES}
                />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="father_name" label="Father's name">
                <Input readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="mother_name" label="Mother's name">
                <Input readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="spouse_name" label="Spouse's name">
                <Input readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="personal_email" label="Personal email">
                <Input placeholder="name@gmail.com" readOnly={ro} />
              </Form.Item>
            </Half>
            <Full>
              <Form.Item name="current_address" label="Current address">
                <Input.TextArea rows={2} readOnly={ro} />
              </Form.Item>
            </Full>
            <Full>
              <Form.Item name="permanent_address" label="Permanent address">
                <Input.TextArea rows={2} readOnly={ro} />
              </Form.Item>
            </Full>
          </Row>
        ),
      },
      {
        key: "reference",
        label: "Reference",
        children: (
          <Row gutter={16}>
            <Half>
              <Form.Item name="reference_name" label="Reference name">
                <Input readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="reference_relation" label="Known as">
                <Input placeholder="Former manager" readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="reference_company" label="Company">
                <Input readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="reference_mobile" label="Mobile">
                <Input readOnly={ro} />
              </Form.Item>
            </Half>
            <Half>
              <Form.Item name="reference_email" label="Email">
                <Input readOnly={ro} />
              </Form.Item>
            </Half>
            <Full>
              <Form.Item name="reference_remark" label="Remark">
                <Input.TextArea rows={2} readOnly={ro} />
              </Form.Item>
            </Full>
          </Row>
        ),
      },
    ],
    [ro, branches, departments, shifts],
  );

  return (
    <Modal
      open
      onCancel={onClose}
      title="Add Details"
      width={880}
      destroyOnHidden
      maskClosable={false}
      styles={{
        header: {
          background: c.blueSoft,
          margin: 0,
          padding: "14px 20px",
          borderBottom: `1px solid ${c.hair}`,
        },
        body: { padding: 0, maxHeight: "62vh", overflowY: "auto" },
        footer: {
          background: c.blueSoft,
          margin: 0,
          padding: "12px 20px",
          borderTop: `1px solid ${c.hair}`,
        },
      }}
      footer={
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {!isNew && (
            <Button
              onClick={() => setEditable(true)}
              disabled={editable}
              icon={<MIcon name="edit" size={15} />}
            >
              Edit Form
            </Button>
          )}
          <span style={{ flex: 1 }} />
          <Button onClick={onClose}>Close</Button>
          <Button
            type="primary"
            onClick={save}
            loading={saving}
            // Matches the screenshot: nothing to save until something changes.
            disabled={!editable || !dirty}
          >
            Save Details
          </Button>
        </div>
      }
    >
      <Form
        form={form}
        layout="vertical"
        requiredMark={false}
        initialValues={base}
        onValuesChange={() => setDirty(true)}
      >
        <Collapse
          accordion={false}
          // Every section starts closed, so the modal opens as a list of what
          // the record holds rather than as one long form.
          defaultActiveKey={[]}
          expandIconPosition="end"
          bordered={false}
          style={{ background: "transparent" }}
          items={sections.map((s) => ({
            key: s.key,
            label: <span style={{ fontWeight: 500 }}>{s.label}</span>,
            children: <div style={{ paddingTop: 4 }}>{s.children}</div>,
            forceRender: true,
            style: {
              borderBottom: `1px solid ${c.hair}`,
              borderRadius: 0,
              paddingInline: 8,
            },
          }))}
        />
      </Form>
    </Modal>
  );
}
