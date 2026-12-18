/**
 * Payslip arithmetic.
 *
 * Plain functions, no hooks, no database: the figures a person is paid on
 * should be readable and testable on their own. Every amount is in whole
 * rupees — paise in a payslip invite rounding disputes nobody wins.
 */

export type PayrollRates = {
  /** Share of gross that counts as basic, as a percentage. */
  basicPct: number;
  /** Share of basic that counts as HRA, as a percentage. */
  hraPct: number;
  /** Employee provident fund contribution on basic, as a percentage. */
  pfPct: number;
  /** PF is charged on basic only up to this monthly figure. */
  pfWageCeiling: number;
  /** Flat professional tax per month. */
  ptAmount: number;
  /** No professional tax where monthly gross is below this. */
  ptExemptBelow: number;
};

export type PayslipInput = {
  /** The employee's full monthly gross, before attendance is applied. */
  monthlyGross: number;
  /** Days actually paid for, from attendance. Half days count as 0.5. */
  paidDays: number;
  /** Days in the payroll month. */
  daysInMonth: number;
  /** False where the group exempts the employee from PF. */
  pfApplicable: boolean;
  /** False where the group exempts the employee from professional tax. */
  ptApplicable: boolean;
  rates: PayrollRates;
};

export type PayslipFigures = {
  gross: number;
  earnedGross: number;
  basic: number;
  hra: number;
  special: number;
  pf: number;
  pt: number;
  deductions: number;
  netPay: number;
};

const rupees = (n: number) => Math.round(n);

/**
 * One payslip, from a salary and an attendance count.
 *
 * Earned gross is prorated by days before anything else is worked out, so
 * every component below it reflects the days worked. Computing the components
 * from the full salary and prorating at the end would pay full HRA for a
 * half-attended month, which is both wrong and generous in the direction
 * that gets noticed late.
 *
 * PF follows the statutory wage ceiling: it is charged on basic *or* the
 * ceiling, whichever is lower, which is why a raise can leave the PF line
 * unchanged. Professional tax is flat and is skipped below the exemption,
 * because charging it on a part-month that fell under the floor is a refund
 * waiting to happen.
 */
export function computePayslip(input: PayslipInput): PayslipFigures {
  const { rates } = input;
  const gross = rupees(input.monthlyGross);

  const ratio =
    input.daysInMonth > 0
      ? Math.min(1, Math.max(0, input.paidDays / input.daysInMonth))
      : 0;
  const earnedGross = rupees(gross * ratio);

  const basic = rupees((earnedGross * rates.basicPct) / 100);
  const hra = rupees((basic * rates.hraPct) / 100);
  // Whatever the two named components do not account for. Derived by
  // subtraction so the three always add back to earned gross exactly, however
  // the percentages round.
  const special = Math.max(0, earnedGross - basic - hra);

  const pfWage = Math.min(basic, rates.pfWageCeiling);
  const pf = input.pfApplicable ? rupees((pfWage * rates.pfPct) / 100) : 0;
  const pt =
    input.ptApplicable && earnedGross >= rates.ptExemptBelow
      ? rupees(rates.ptAmount)
      : 0;

  const deductions = pf + pt;
  return {
    gross,
    earnedGross,
    basic,
    hra,
    special,
    pf,
    pt,
    deductions,
    netPay: Math.max(0, earnedGross - deductions),
  };
}

/** Days in a `YYYY-MM` period. */
export function daysInPeriod(periodMonth: string): number {
  const [y, m] = periodMonth.split("-").map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return 30;
  return new Date(y, m, 0).getDate();
}

/** First and last local date of a `YYYY-MM` period, as `YYYY-MM-DD`. */
export function periodBounds(periodMonth: string): {
  from: string;
  to: string;
} {
  const days = daysInPeriod(periodMonth);
  return {
    from: `${periodMonth}-01`,
    to: `${periodMonth}-${String(days).padStart(2, "0")}`,
  };
}
