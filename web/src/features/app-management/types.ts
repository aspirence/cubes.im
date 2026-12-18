import type { Database } from "@/types/database";

type T = Database["public"]["Tables"];

/* ------------------------------------------------------------------ */
/* Rows                                                                */
/* ------------------------------------------------------------------ */

/** One settings row per team: org identity, device rules, payroll rates. */
export type ManagementSettings = T["app_management_settings"]["Row"];

export type ManagementBranch = T["app_management_branches"]["Row"];
export type ManagementDepartment = T["app_management_departments"]["Row"];
export type ManagementDesignation = T["app_management_designations"]["Row"];
export type ManagementShift = T["app_management_shifts"]["Row"];

/**
 * One person's one day, where it differs from their standing assignment.
 *
 * Sparse: a missing row is not "nothing planned", it is "the usual".
 */
export type ManagementRoster = T["app_management_roster"]["Row"];

/**
 * The module's own employee register.
 *
 * Deliberately NOT the HR module's table. `team_member_id` is optional, so a
 * person can exist here (a contractor who only punches a device) without a
 * Cubes login, and a Cubes member can exist without a payroll record.
 */
export type ManagementEmployee = T["app_management_employees"]["Row"];

export type ManagementDevice = T["app_management_devices"]["Row"];
export type ManagementEnrollment = T["app_management_enrollments"]["Row"];
export type ManagementPunch = T["app_management_punches"]["Row"];
export type ManagementAttendanceOverride =
  T["app_management_attendance_overrides"]["Row"];
export type ManagementAttendancePermission =
  T["app_management_attendance_permissions"]["Row"];

export type ManagementHolidayTemplate =
  T["app_management_holiday_templates"]["Row"];
export type ManagementHoliday = T["app_management_holidays"]["Row"];
export type ManagementHolidayAssignment =
  T["app_management_holiday_assignments"]["Row"];
export type ManagementLeaveType = T["app_management_leave_types"]["Row"];
export type ManagementApproval = T["app_management_approvals"]["Row"];

/** A named bundle of leave types with day counts. A person follows one. */
export type ManagementLeaveTemplate = T["app_management_leave_templates"]["Row"];

/** One line of a template: this leave type, this many days a year. */
export type ManagementLeaveTemplateItem =
  T["app_management_leave_template_items"]["Row"];

export type ManagementLeaveAssignment =
  T["app_management_leave_assignments"]["Row"];

/**
 * What is left, for one person, one leave type, one year.
 *
 * Four numbers rather than one, because they come from four places — see the
 * migration. `available` is derived in `leaveAvailable`, never stored.
 */
export type ManagementLeaveBalance = T["app_management_leave_balances"]["Row"];

/** One movement of leave days, so a balance can be explained line by line. */
export type ManagementLeaveLedgerEntry =
  T["app_management_leave_ledger"]["Row"];

/** How a balance got to where it is. Signed days; see the migration. */
export type LeaveLedgerKind =
  | "allot"
  | "carry-forward"
  | "lapse"
  | "taken"
  | "adjustment"
  | "encashment";

/** Where a request came in from. */
export type ApprovalMode = "web" | "mobile" | "admin" | "biometric";

/** A single approval step's verdict. `skipped` means the level is not used. */
export type ApprovalLevelStatus = ApprovalStatus | "skipped";

export type ManagementPayrollGroup = T["app_management_payroll_groups"]["Row"];

/**
 * The kind of payroll a group runs — Attendo calls it the payroll module.
 *
 * It is not decoration: it decides what a run counts. A monthly group is paid
 * on days, an hourly group on hours, and the compliance variant is the same
 * month with PF and PT withheld. Assign Payroll Group asks for this before it
 * asks for a group, because picking "hourly" narrows the question.
 */
export const PAYROLL_TYPES = [
  { value: "monthly", label: "Monthly Payroll (No Compliance)" },
  { value: "monthly-compliance", label: "Monthly Payroll (With Compliance)" },
  { value: "hourly", label: "Hourly Payroll" },
] as const;

export type ManagementPayrollType = (typeof PAYROLL_TYPES)[number]["value"];

/** The label for a stored payroll type, or the raw value if it is unknown. */
export function payrollTypeLabel(value: string): string {
  return PAYROLL_TYPES.find((t) => t.value === value)?.label ?? value;
}
export type ManagementPayrollAssignment =
  T["app_management_payroll_assignments"]["Row"];
export type ManagementPayrollRun = T["app_management_payroll_runs"]["Row"];
export type ManagementPayslip = T["app_management_payslips"]["Row"];
export type ManagementLoan = T["app_management_loans"]["Row"];
export type ManagementLoanDebit = T["app_management_loan_debits"]["Row"];
export type ManagementArrear = T["app_management_arrears"]["Row"];
export type ManagementGratuity = T["app_management_gratuity"]["Row"];

/** Refer & Earn: a lead, a movement of the wallet, a request to cash out. */
export type ManagementReferral = T["app_management_referrals"]["Row"];
export type ManagementWalletEntry = T["app_management_referral_wallet"]["Row"];
export type ManagementWithdrawal = T["app_management_referral_withdrawals"]["Row"];

export type ManagementEmployeeDetails =
  T["app_management_employee_details"]["Row"];

/**
 * The four states a person can be in.
 *
 * `inactive` is a switch — suspended, on long leave, not to be counted this
 * month — and can be undone. `left` and `terminated` are endings, and the two
 * are kept apart because a resignation and a dismissal settle differently.
 * Only `active` counts towards headcount, attendance and payroll.
 */
export const EMPLOYEE_STATUSES = [
  "active",
  "inactive",
  "left",
  "terminated",
] as const;
export type ManagementEmployeeStatus = (typeof EMPLOYEE_STATUSES)[number];

export type ManagementBgv = T["app_management_bgv"]["Row"];
export type ManagementProbation = T["app_management_probation"]["Row"];

/* ------------------------------------------------------------------ */
/* Domain vocabulary                                                   */
/* ------------------------------------------------------------------ */

/**
 * What a punch claims about its direction.
 *
 * `auto` is the honest default and the common case: most readers send only
 * "someone with enroll id N was here at T" and leave in-vs-out to the server.
 * See `derivePunchDirection` for why we re-derive rather than trust this.
 */
export type PunchDirection = "auto" | "in" | "out";

/** How the person identified themselves at the reader. */
export type PunchMethod = "finger" | "face" | "card" | "pin" | "manual" | "mobile";

/** Where the row came from, which decides whether a human may edit it. */
export type PunchSource = "device" | "manual" | "mobile" | "import" | "demo";

/**
 * A day's verdict, after punches, overrides and the shift are applied.
 *
 * Paid leave and leave without pay are two states, not one with a flag. They
 * look alike on a sheet and settle nothing alike: one is a day off that is
 * paid, the other is a day off that is not, and a payroll that cannot tell
 * them apart will get somebody's salary wrong in whichever direction it
 * guessed. See `ATTENDANCE_CODES` for how each is stored and shown.
 */
export type AttendanceStatus =
  | "present"
  | "half-day"
  | "absent"
  | "week-off"
  | "holiday"
  | "leave"
  | "leave-unpaid"
  | "not-marked";

export type ApprovalStatus = "pending" | "approved" | "rejected";

export const PUNCH_METHODS: PunchMethod[] = [
  "finger",
  "face",
  "card",
  "pin",
  "manual",
  "mobile",
];

/* ------------------------------------------------------------------ */
/* Joined shapes the UI asks for                                       */
/* ------------------------------------------------------------------ */

/** An employee with the three lookups every list column needs. */
export type ManagementEmployeeWithRefs = ManagementEmployee & {
  branch: Pick<ManagementBranch, "id" | "name" | "is_master"> | null;
  department: Pick<ManagementDepartment, "id" | "name"> | null;
  shift: Pick<ManagementShift, "id" | "name" | "start_time" | "end_time"> | null;
};

/** A punch with the employee and device resolved, for the live log. */
export type ManagementPunchWithRefs = ManagementPunch & {
  employee: Pick<ManagementEmployee, "id" | "name" | "emp_code"> | null;
  device: Pick<ManagementDevice, "id" | "name"> | null;
};

/** An enrollment with both sides named, for the mapping table. */
export type ManagementEnrollmentWithRefs = ManagementEnrollment & {
  employee: Pick<ManagementEmployee, "id" | "name" | "emp_code"> | null;
  device: Pick<ManagementDevice, "id" | "name" | "serial"> | null;
};

/**
 * A run with the group it paid, for the finalised history.
 *
 * The group is nullable because a run outlives it: deleting a payroll group
 * must not take a closed month's record with it.
 */
export type ManagementPayrollRunWithGroup = ManagementPayrollRun & {
  group: Pick<ManagementPayrollGroup, "id" | "name" | "payroll_type"> | null;
};

/** A payslip with the employee named, for a run's detail table. */
export type ManagementPayslipWithEmployee = ManagementPayslip & {
  employee: Pick<ManagementEmployee, "id" | "name" | "emp_code"> | null;
};

/** One person's one day, as the attendance grid shows it. */
export type ManagementAttendanceDay = {
  employeeId: string;
  /** Local calendar date, `YYYY-MM-DD`. */
  date: string;
  status: AttendanceStatus;
  /** First punch of the day, ISO, or null when nobody showed. */
  firstIn: string | null;
  /** Last punch of the day, ISO. Equals firstIn when there is only one. */
  lastOut: string | null;
  /**
   * Minutes between firstIn and lastOut — the whole time on site, break
   * included. `netMinutes` is the figure the reports print; this is the one
   * the full-day and half-day verdicts are decided on.
   */
  workedMinutes: number;
  /**
   * Minutes spent outside between the first and last punch of the day.
   *
   * Derived by pairing the punches in time order — in, out, in, out — and
   * adding up the gaps where the person was out. An odd number of punches
   * means the day is still open, and the trailing one starts no gap.
   */
  breakMinutes: number;
  /**
   * Working hours as every screen and payslip states them: the time on site
   * with the break taken off, never below zero.
   *
   * Kept here, beside the two figures it comes from, rather than subtracted
   * at each call site — a screen doing its own arithmetic is a screen that
   * can end up disagreeing with the payslip.
   */
  netMinutes: number;
  /** Minutes late against the shift start, after its grace. 0 when on time. */
  lateMinutes: number;
  punchCount: number;
  /** True when an admin set this day by hand, so the grid can mark it. */
  overridden: boolean;
};

/** A template with its lines resolved, which is the only useful form. */
export type ManagementLeaveTemplateWithItems = ManagementLeaveTemplate & {
  items: (ManagementLeaveTemplateItem & {
    leave_type: Pick<
      ManagementLeaveType,
      "id" | "name" | "code" | "paid" | "carry_forward" | "carry_max"
    > | null;
  })[];
};

/** An approval with the person named, for the request queue. */
export type ManagementApprovalWithRefs = ManagementApproval & {
  employee: Pick<
    ManagementEmployee,
    "id" | "name" | "emp_code" | "designation"
  > | null;
  leave_type: Pick<ManagementLeaveType, "id" | "name" | "code"> | null;
};

/**
 * Days this person may still take of this type this year.
 *
 * Written once because it is asked on four screens and getting the sign of
 * `adjusted` wrong is the sort of bug that pays somebody for leave they never
 * had. A deduction is stored as a negative adjustment, so it adds here too.
 */
export function leaveAvailable(
  balance: Pick<
    ManagementLeaveBalance,
    "allotted" | "carried_in" | "used" | "adjusted"
  >,
): number {
  return (
    Number(balance.allotted) +
    Number(balance.carried_in) +
    Number(balance.adjusted) -
    Number(balance.used)
  );
}

/**
 * What would roll into next year if the year ended now.
 *
 * Capped by the type's `carry_max`, where null means "all of it". Never
 * negative: somebody who has overdrawn their leave carries nothing forward
 * rather than carrying a debt, which is how every payroll team here treats it.
 */
export function leaveCarryForward(
  type: Pick<ManagementLeaveType, "carry_forward" | "carry_max">,
  available: number,
): number {
  if (!type.carry_forward) return 0;
  const left = Math.max(0, available);
  return type.carry_max === null ? left : Math.min(left, Number(type.carry_max));
}

/** What one rollover would do, before anybody commits to it. */
export type CarryForwardPreviewRow = {
  employee_id: string;
  leave_type_id: string;
  /** Days left at the end of `fromYear`. */
  available: number;
  /** Days that actually move, after the type's cap. */
  carried: number;
  /** `available - carried`: what the cap takes away, and is lost. */
  lapsed: number;
};

/**
 * Works out next year's opening balances from this year's leftovers.
 *
 * Pure, and exported, so the screen can show exactly what the button will do
 * before it is pressed. Year-end rollover is the one leave operation nobody
 * wants to discover after the fact.
 */
export function previewCarryForward(
  balances: ManagementLeaveBalance[],
  types: ManagementLeaveType[],
  fromYear: number,
): CarryForwardPreviewRow[] {
  const typeById = new Map(types.map((t) => [t.id, t]));
  const rows: CarryForwardPreviewRow[] = [];
  for (const b of balances) {
    if (b.year !== fromYear) continue;
    const type = typeById.get(b.leave_type_id);
    if (!type?.carry_forward) continue;
    const available = leaveAvailable(b);
    const carried = leaveCarryForward(type, available);
    if (carried <= 0 && available <= 0) continue;
    rows.push({
      employee_id: b.employee_id,
      leave_type_id: b.leave_type_id,
      available,
      carried,
      lapsed: Math.max(0, available - carried),
    });
  }
  return rows;
}
