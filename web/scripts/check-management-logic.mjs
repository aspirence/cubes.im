/**
 * Checks the Management module's pure logic: the rules that decide whether a
 * person is marked present, the arithmetic their payslip is built from, and
 * what happens to the leave they did not use. No database and no React — just
 * the logic someone's salary depends on.
 *
 *   node --experimental-transform-types scripts/check-management-logic.mjs
 */
import {
  ATTENDANCE_CODES,
  codeForStatus,
  deriveAttendanceDay,
  derivePunchDirection,
  earlyMinutesFor,
  lateMinutesFor,
  punchWindow,
  overtimeMinutes,
  resolvedPunchDirections,
  workedIntervals,
  paidDayValue,
  paidDaysOf,
  datesBetween,
  monthDayOf,
  statusFromStoredCode,
  storedCodeFor,
} from "../src/features/app-management/attendance.ts";
import {
  computePayslip,
  daysInPeriod,
  periodBounds,
} from "../src/features/app-management/payroll.ts";
import {
  leaveAvailable,
  leaveCarryForward,
  previewCarryForward,
} from "../src/features/app-management/types.ts";
import {
  debitsByLoan,
  groupByEmployee,
  loanLeft,
  loanTotals,
  settlementTotals,
} from "../src/features/app-management/settlements-math.ts";
import {
  REFERRAL_REWARD,
  referralStats,
  walletBalance,
  withdrawable,
} from "../src/features/app-management/referral-math.ts";
import {
  addMonths,
  countByStatus,
  daysBetween,
  probationWindow,
} from "../src/features/app-management/probation-math.ts";
import {
  countTree,
  departmentGroups,
  designationRank,
  reportingTree,
} from "../src/features/app-management/org-chart-math.ts";

let pass = 0;
let fail = 0;
const check = (label, got, want) => {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g === w) {
    console.log(`  OK    ${label}`);
    pass++;
  } else {
    console.log(`  FAIL  ${label}\n          got  ${g}\n          want ${w}`);
    fail++;
  }
};

const punch = (at, direction = "auto") => ({
  id: at,
  team_id: "t",
  employee_id: "e1",
  device_id: null,
  punched_at: at,
  direction,
  method: "finger",
  source: "device",
  is_demo: false,
  created_at: at,
  created_by: null,
});

const shift = (start, end, grace = 15) => ({
  id: "s",
  team_id: "t",
  name: "Day",
  start_time: start,
  end_time: end,
  grace_mins: grace,
  half_day_after_mins: 240,
  created_at: "",
});

const rules = {
  fullDayMins: 480,
  halfDayAfterMins: 240,
  graceMins: 15,
  weekOffDay: 0,
};

const day = (punches, extra = {}) =>
  deriveAttendanceDay({
    employeeId: "e1",
    date: "2026-12-10",
    punches,
    shift: shift("09:00:00", "18:00:00"),
    rules,
    today: "2026-12-15",
    ...extra,
  });

console.log("=== punch direction is derived by TIME, not by the field ===");
// A reader that lost its network delivers the batch late, out of order, every
// row marked "auto" or even mislabelled. Order of arrival must not decide it.
check(
  "out-of-order batch still opens at the earliest stamp",
  derivePunchDirection([
    punch("2026-12-10T18:05:00"),
    punch("2026-12-10T09:02:00"),
    punch("2026-12-10T13:00:00"),
  ]),
  { firstIn: "2026-12-10T09:02:00", lastOut: "2026-12-10T18:05:00" },
);
check(
  "a row mislabelled 'out' first does not become the check-in",
  derivePunchDirection([
    punch("2026-12-10T17:00:00", "out"),
    punch("2026-12-10T08:30:00", "out"),
  ]).firstIn,
  "2026-12-10T08:30:00",
);

console.log("\n=== the day's verdict ===");
check(
  "nine to six is a full day",
  day([punch("2026-12-10T09:00:00"), punch("2026-12-10T18:00:00")]).status,
  "present",
);
check(
  "nine to two is a half day",
  day([punch("2026-12-10T09:00:00"), punch("2026-12-10T14:00:00")]).status,
  "half-day",
);
check(
  "a one-hour visit is not a paid day",
  day([punch("2026-12-10T09:00:00"), punch("2026-12-10T10:00:00")]).status,
  "absent",
);
check(
  "one punch only = half day, never a full one",
  day([punch("2026-12-10T09:00:00")]).status,
  "half-day",
);
check("no punches on a past day is absent", day([]).status, "absent");
check(
  "no punches TODAY is not marked, not absent",
  deriveAttendanceDay({
    employeeId: "e1",
    date: "2026-12-15",
    punches: [],
    shift: shift("09:00:00", "18:00:00"),
    rules,
    today: "2026-12-15",
  }).status,
  "not-marked",
);

console.log("\n=== precedence: override > holiday > leave > week-off ===");
// The column holds a short code, never the module's own word for the status —
// see the check constraint on app_management_attendance_overrides.
check(
  "an admin override beats the punches",
  day([punch("2026-12-10T09:00:00")], { override: { status: "P" } }).status,
  "present",
);
check(
  "an override beats a holiday",
  day([], { override: { status: "P" }, holiday: true }).status,
  "present",
);
check(
  "an override of LWP is leave without pay, not plain absence",
  day([punch("2026-12-10T09:00:00")], { override: { status: "LWP" } }).status,
  "leave-unpaid",
);
check(
  "a code nothing recognises leaves the day unanswered, never paid",
  day([], { override: { status: "WHAT" } }).status,
  "not-marked",
);
check(
  "a holiday beats approved leave",
  day([], { holiday: true, onLeave: true }).status,
  "holiday",
);
check(
  "Sunday with no punches is a week off",
  deriveAttendanceDay({
    employeeId: "e1",
    date: "2026-12-13",
    punches: [],
    shift: null,
    rules,
    today: "2026-12-15",
  }).status,
  "week-off",
);
check(
  "Sunday WITH punches is overtime, not a week off",
  deriveAttendanceDay({
    employeeId: "e1",
    date: "2026-12-13",
    punches: [punch("2026-12-13T09:00:00"), punch("2026-12-13T18:00:00")],
    shift: shift("09:00:00", "18:00:00"),
    rules,
    today: "2026-12-15",
  }).status,
  "present",
);

console.log("\n=== lateness ===");
check(
  "inside the grace is not late",
  lateMinutesFor("2026-12-10T09:10:00", shift("09:00:00", "18:00:00", 15), 15),
  0,
);
check(
  "past the grace counts only the excess",
  lateMinutesFor("2026-12-10T09:40:00", shift("09:00:00", "18:00:00", 15), 15),
  25,
);
check(
  "an open shift is never late",
  lateMinutesFor("2026-12-10T14:00:00", null, 15),
  0,
);

console.log("\n=== leaving early ===");
// No grace, unlike lateness: an early-out column that forgave fifteen minutes
// would hide the one pattern it exists to show.
check(
  "leaving before the end is early, to the minute",
  earlyMinutesFor("2026-12-10T17:30:00", shift("09:00:00", "18:00:00", 15)),
  30,
);
check(
  "staying past the end is not early",
  earlyMinutesFor("2026-12-10T19:12:00", shift("09:00:00", "18:00:00")),
  0,
);
check(
  "an open shift has no end to leave before",
  earlyMinutesFor("2026-12-10T13:00:00", null),
  0,
);
check(
  "a night shift's end belongs to the next day",
  // 22:00 → 06:00. Clocking off at 23:40 is four hundred minutes early, not
  // the whole shift: without the day roll it would read as 20 minutes late.
  earlyMinutesFor("2026-12-10T23:40:00", shift("22:00:00", "06:00:00")),
  380,
);
check(
  "a day with no last punch is not early",
  earlyMinutesFor(null, shift("09:00:00", "18:00:00")),
  0,
);

console.log("\n=== the punch window a report asks for ===");
// The reports and the attendance grid have to ask for the same window or the
// same month is fetched twice; and `to` is inclusive to the caller while the
// filter is exclusive at the top.
check(
  "the window opens at the start of the first day",
  punchWindow("2026-12-01", "2026-12-15").from,
  new Date("2026-12-01T00:00:00").toISOString(),
);
check(
  "and closes at the start of the day after the last",
  punchWindow("2026-12-01", "2026-12-15").to,
  new Date("2026-12-16T00:00:00").toISOString(),
);
check(
  "one day is a whole day, not an empty window",
  punchWindow("2026-12-15", "2026-12-15").to,
  new Date("2026-12-16T00:00:00").toISOString(),
);
check(
  "a month boundary rolls the year as well",
  punchWindow("2026-12-20", "2026-12-31").to,
  new Date("2027-01-01T00:00:00").toISOString(),
);

console.log("\n=== attendance codes: stored, status, sheet letter ===");
// Three vocabularies for one fact. These checks exist because the round trip
// used to be a cast, and a cast made an admin's "they were here" worth zero.
for (const a of ATTENDANCE_CODES) {
  check(
    `${a.code} (${a.label}) survives the round trip`,
    codeForStatus(statusFromStoredCode(storedCodeFor(a.code))),
    a.code,
  );
}
check(
  "every sheet letter is distinct",
  new Set(ATTENDANCE_CODES.map((a) => a.code)).size,
  ATTENDANCE_CODES.length,
);
check(
  "every stored code is distinct",
  new Set(ATTENDANCE_CODES.map((a) => a.stored)).size,
  ATTENDANCE_CODES.length,
);
check(
  "a letter the table does not know is refused, not guessed at",
  (() => {
    try {
      storedCodeFor("NOPE");
      return "accepted";
    } catch {
      return "refused";
    }
  })(),
  "refused",
);
check(
  "a status with no letter shows a dash",
  codeForStatus("not-marked"),
  "-",
);

console.log("\n=== paid days ===");
check(
  "present 1, half 0.5, absent 0, holiday 1, week-off 1",
  paidDaysOf([
    { status: "present" },
    { status: "half-day" },
    { status: "absent" },
    { status: "holiday" },
    { status: "week-off" },
    { status: "not-marked" },
  ]),
  3.5,
);
// Paid leave being paid is the whole of what makes it paid leave, and is why
// it is a separate code from LWP rather than a note on the same one.
check("paid leave is a full day", paidDayValue("leave"), 1);
check("leave without pay is worth nothing", paidDayValue("leave-unpaid"), 0);
check(
  "a week of paid leave pays a week",
  paidDaysOf([
    { status: "leave" },
    { status: "leave" },
    { status: "leave-unpaid" },
    { status: "leave-unpaid" },
  ]),
  2,
);

console.log("\n=== dates ===");
check("a date range is inclusive", datesBetween("2026-12-10", "2026-12-12"), [
  "2026-12-10",
  "2026-12-11",
  "2026-12-12",
]);
check("month-day for a holiday match", monthDayOf("2026-12-25"), "12-25");
check("February 2028 has 29 days", daysInPeriod("2028-02"), 29);
check("period bounds", periodBounds("2026-11"), {
  from: "2026-11-01",
  to: "2026-11-30",
});

console.log("\n=== payslip arithmetic ===");
const rates = {
  basicPct: 50,
  hraPct: 40,
  pfPct: 12,
  pfWageCeiling: 15000,
  ptAmount: 200,
  ptExemptBelow: 15000,
};
const slip = (monthlyGross, paidDays, extra = {}) =>
  computePayslip({
    monthlyGross,
    paidDays,
    daysInMonth: 30,
    pfApplicable: true,
    ptApplicable: true,
    rates,
    ...extra,
  });

const full = slip(40000, 30);
check("full month earns the full gross", full.earnedGross, 40000);
check("basic is 50% of earned", full.basic, 20000);
check("hra is 40% of basic", full.hra, 8000);
check(
  "components add back to earned gross exactly",
  full.basic + full.hra + full.special,
  full.earnedGross,
);
check("pf is capped at the wage ceiling (12% of 15000)", full.pf, 1800);
check("net = earned - pf - pt", full.netPay, 40000 - 1800 - 200);

const half = slip(40000, 15);
check("half a month earns half the gross", half.earnedGross, 20000);
check("HRA is prorated too, not paid in full", half.hra, 4000);
check("gross still reports the full salary", half.gross, 40000);

const low = slip(12000, 30);
check("no professional tax below the exemption", low.pt, 0);
check("pf below the ceiling is 12% of actual basic", low.pf, 720);

const exempt = slip(40000, 30, {
  pfApplicable: false,
  ptApplicable: false,
});
check("an exempt group pays neither", [exempt.pf, exempt.pt], [0, 0]);
check("exempt net is the whole earned gross", exempt.netPay, 40000);

check("zero days pays nothing, and never a negative", slip(40000, 0).netPay, 0);
check(
  "more paid days than the month has cannot overpay",
  slip(40000, 35).earnedGross,
  40000,
);


/* ---------------------------------------------------------------- */
/* Leave: what is left, and what survives the year                    */
/* ---------------------------------------------------------------- */
//
// Earned Leave is encashable, so a day carried wrongly is money paid or money
// withheld. These are the four ways that goes wrong in practice.

const card = (over = {}) => ({
  allotted: 12,
  carried_in: 0,
  used: 0,
  adjusted: 0,
  ...over,
});

check("available = allotted + carried + adjusted - used", leaveAvailable(card()), 12);
check(
  "a carried-in balance counts towards what is left",
  leaveAvailable(card({ carried_in: 5, used: 3 })),
  14,
);
check(
  "a negative adjustment takes days away, it does not add them",
  leaveAvailable(card({ adjusted: -2 })),
  10,
);
check(
  "numeric strings from postgrest still add up",
  leaveAvailable({ allotted: "12", carried_in: "5", used: "3", adjusted: "0" }),
  14,
);
check(
  "overdrawn leave reads as negative rather than clamping to zero",
  leaveAvailable(card({ used: 15 })),
  -3,
);

const CL = { carry_forward: false, carry_max: null };
const EL = { carry_forward: true, carry_max: 30 };
const ELall = { carry_forward: true, carry_max: null };

check("leave that does not carry forward carries nothing", leaveCarryForward(CL, 9), 0);
check("under the cap, everything left carries", leaveCarryForward(EL, 9), 9);
check("over the cap, only the cap carries", leaveCarryForward(EL, 44), 30);
check("a null cap means all of it carries", leaveCarryForward(ELall, 44), 44);
check(
  "an overdrawn card carries nothing, never a debt",
  leaveCarryForward(EL, -3),
  0,
);
check("exactly at the cap carries the lot", leaveCarryForward(EL, 30), 30);

const types = [
  { id: "cl", name: "Casual Leave", ...CL },
  { id: "el", name: "Earned Leave", ...EL },
];
const balances = [
  { employee_id: "a", leave_type_id: "el", year: 2026, allotted: 21, carried_in: 0, used: 2, adjusted: 0 },
  { employee_id: "a", leave_type_id: "cl", year: 2026, allotted: 12, carried_in: 0, used: 1, adjusted: 0 },
  { employee_id: "b", leave_type_id: "el", year: 2026, allotted: 40, carried_in: 5, used: 0, adjusted: 0 },
  { employee_id: "c", leave_type_id: "el", year: 2025, allotted: 15, carried_in: 0, used: 0, adjusted: 0 },
];
const rolled = previewCarryForward(balances, types, 2026);

check("only leave that carries forward is in the preview", rolled.length, 2);
check(
  "a type that lapses is left out entirely",
  rolled.some((r) => r.leave_type_id === "cl"),
  false,
);
check(
  "another year's card is not touched",
  rolled.some((r) => r.employee_id === "c"),
  false,
);
const a = rolled.find((r) => r.employee_id === "a");
check("what is left carries in full under the cap", a.carried, 19);
check("nothing lapses under the cap", a.lapsed, 0);
const bRow = rolled.find((r) => r.employee_id === "b");
check("45 days left against a 30 cap carries 30", bRow.carried, 30);
check("and the rest is reported as lapsed, not dropped", bRow.lapsed, 15);
check(
  "carried + lapsed always accounts for every day that was left",
  bRow.carried + bRow.lapsed,
  bRow.available,
);


console.log("\n=== working hours have the break taken off ===");
// The figure every report prints and every hourly payslip is paid on. Four
// punches: in at nine, out for an hour at one, back at two, home at half five.
const lunch = [
  punch("2026-12-10T09:00:00"),
  punch("2026-12-10T13:00:00"),
  punch("2026-12-10T14:00:00"),
  punch("2026-12-10T17:30:00"),
];
check("time on site is first punch to last", day(lunch).workedMinutes, 510);
check("the hour out is the break", day(lunch).breakMinutes, 60);
check("working hours are what is left", day(lunch).netMinutes, 450);
check(
  "net is always worked minus break, never its own arithmetic",
  day(lunch).workedMinutes - day(lunch).breakMinutes,
  day(lunch).netMinutes,
);
check(
  "a day with no break is worked in full",
  day([punch("2026-12-10T09:00:00"), punch("2026-12-10T18:00:00")]).netMinutes,
  540,
);
check("a day nobody worked is zero, not negative", day([]).netMinutes, 0);
// The verdict stays on the time on site, exactly as the system this module was
// built from does: 8h30 here against a 480-minute full day is a full day, and
// the 7h30 of working hours printed beside it does not undo that.
check(
  "lunch does not turn a full day into a half one",
  day(lunch).status,
  "present",
);
check(
  "net below the full-day rule still reads FD when the time on site is not",
  [day(lunch).netMinutes < rules.fullDayMins, day(lunch).status],
  [true, "present"],
);

console.log("\n=== the intervals a branch report credits ===");
// Branch Wise asks which reader opened each interval, so the pairing has to be
// the same one the break is measured from, or a day's branch lines would not
// add up to that day's working hours.
check(
  "a four-punch day is two working intervals",
  workedIntervals(lunch).map((i) => [i.from, i.to]),
  [
    ["2026-12-10T09:00:00", "2026-12-10T13:00:00"],
    ["2026-12-10T14:00:00", "2026-12-10T17:30:00"],
  ],
);
check(
  "each interval knows the punch that opened it",
  workedIntervals(lunch).map((i) => i.openedBy.punched_at),
  ["2026-12-10T09:00:00", "2026-12-10T14:00:00"],
);
check(
  "the intervals add up to the working hours, to the minute",
  workedIntervals(lunch).reduce(
    (sum, i) => sum + (new Date(i.to) - new Date(i.from)) / 60000,
    0,
  ),
  day(lunch).netMinutes,
);
check(
  "a forgotten punch out opens no interval anyone is paid for",
  workedIntervals([
    punch("2026-12-10T09:00:00"),
    punch("2026-12-10T13:00:00"),
    punch("2026-12-10T14:00:00"),
  ]).length,
  1,
);
check(
  "an out-of-order batch is paired by time, like everything else",
  workedIntervals([
    punch("2026-12-10T17:30:00"),
    punch("2026-12-10T09:00:00"),
  ])[0].from,
  "2026-12-10T09:00:00",
);


console.log("\n=== what a settlement screen says is owed ===");
// Arrears and gratuity: added, paid and the difference. A screen reads these
// off the entries every time rather than keeping a total beside them, so an
// entry moved back to pending stops counting the moment it is moved.
const entry = (amount, status, id = `e${amount}${status}`) => ({
  id,
  employee_id: "emp-1",
  amount,
  on: "2026-11-01",
  status,
  paid_on: status === "paid" ? "2026-12-05" : null,
  note: "",
  created_at: "2026-11-02T10:00:00Z",
});
check(
  "nothing on the books owes nothing",
  settlementTotals([]),
  { added: 0, paid: 0, outstanding: 0 },
);
check(
  "paid entries count towards paid, pending ones do not",
  settlementTotals([entry(7500, "pending", "a"), entry(7500, "pending", "b"), entry(4200, "paid")]),
  { added: 19200, paid: 4200, outstanding: 15000 },
);
check(
  "everything paid leaves nothing outstanding",
  settlementTotals([entry(86500, "paid"), entry(58000, "paid", "x")]),
  { added: 144500, paid: 144500, outstanding: 0 },
);
check(
  "an unknown status is money owed, not money gone",
  settlementTotals([entry(5000, "approved")]).outstanding,
  5000,
);
check(
  "one row per person, in the order the entries came",
  [...groupByEmployee([
    { employee_id: "b", n: 1 },
    { employee_id: "a", n: 2 },
    { employee_id: "b", n: 3 },
  ])].map(([id, rows]) => [id, rows.map((r) => r.n)]),
  [["b", [1, 3]], ["a", [2]]],
);

console.log("\n=== what a loan has left to recover ===");
// The loan's own row carries no "recovered" total: the figure is added up from
// the recoveries, so deleting a wrong one corrects the loan at once.
const debits = debitsByLoan([
  { loan_id: "L1", amount: 10000 },
  { loan_id: "L1", amount: 10000 },
  { loan_id: "L2", amount: 5000 },
]);
check("recoveries add up per loan", [debits.get("L1"), debits.get("L2")], [20000, 5000]);
check(
  "a loan with no recoveries is owed in full",
  loanTotals([{ id: "L9", amount: 8000 }], debits),
  { added: 8000, paid: 0, outstanding: 8000 },
);
check(
  "two loans and their recoveries, as the row prints them",
  loanTotals([{ id: "L1", amount: 120000 }, { id: "L2", amount: 15000 }], debits),
  { added: 135000, paid: 25000, outstanding: 110000 },
);
check(
  "a fully recovered loan shows nothing outstanding",
  loanTotals([{ id: "L2", amount: 5000 }], debits).outstanding,
  0,
);
// A loan edited down after the fact can leave more recovered than was lent.
// "Nothing left" is the honest answer; a negative Outstanding column is not.
check(
  "a loan cannot be owed backwards",
  loanTotals([{ id: "L1", amount: 12000 }], debits).outstanding,
  0,
);
check(
  "the recovery dialog's cap is the same figure",
  [loanLeft({ id: "L1", amount: 120000 }, 20000), loanLeft({ id: "L1", amount: 12000 }, 20000)],
  [100000, 0],
);


console.log("\n=== what the Refer & Earn wallet is worth ===");
// The wallet keeps no stored balance: it is the credits less the debits, so a
// credit written by mistake can be deleted and the figure corrects itself.
const movements = [
  { kind: "credit", amount: 3000 },
  { kind: "credit", amount: 3000 },
  { kind: "debit", amount: 1000 },
];
check("an empty wallet is worth nothing", walletBalance([]), 0);
check("credits less debits", walletBalance(movements), 5000);
check(
  "a wallet can be emptied exactly",
  walletBalance([{ kind: "credit", amount: 3000 }, { kind: "debit", amount: 3000 }]),
  0,
);

console.log("\n=== what a referral has earned ===");
const leads = [
  { status: "new", cashback: 0 },
  { status: "contacted", cashback: 0 },
  { status: "purchased", cashback: REFERRAL_REWARD },
  { status: "purchased", cashback: REFERRAL_REWARD },
  { status: "lost", cashback: 0 },
];
check("every lead counts as referred", referralStats(leads).referred, 5);
check(
  "only a purchase is successful, and only a purchase pays",
  referralStats(leads),
  { referred: 5, successful: 2, earned: 6000 },
);
// A lead sitting at "contacted" with money against it would otherwise show in
// Total Earned while the wallet knows nothing about it.
check(
  "cashback on an unpurchased lead is not earned",
  referralStats([{ status: "contacted", cashback: 3000 }]).earned,
  0,
);
check("nobody referred, nothing earned", referralStats([]), {
  referred: 0,
  successful: 0,
  earned: 0,
});

console.log("\n=== how much of the wallet may be withdrawn ===");
// Money already asked for is still in the wallet until it is paid, so it has
// to be held back or the same rupee can be requested twice.
check("with no requests, the whole balance is free", withdrawable(5000, []), 5000);
check(
  "a pending request holds its amount back",
  withdrawable(5000, [{ status: "pending", amount: 2000 }]),
  3000,
);
check(
  "a request being processed is held back too",
  withdrawable(5000, [{ status: "processing", amount: 5000 }]),
  0,
);
check(
  "a paid request is already a debit, so it is not held twice",
  withdrawable(2000, [{ status: "paid", amount: 3000 }]),
  2000,
);
check(
  "a rejected request holds nothing back",
  withdrawable(5000, [{ status: "rejected", amount: 5000 }]),
  5000,
);
check(
  "requests cannot make the wallet owe money",
  withdrawable(1000, [{ status: "pending", amount: 4000 }]),
  0,
);

console.log("\n=== kiski probation kab khatam hogi ===");
check("teen mahine ka seedha hisaab", addMonths("2026-01-15", 3), "2026-04-15");
check("saal badalta hua period", addMonths("2026-11-20", 6), "2027-05-20");
check("period zero par wahi din", addMonths("2026-03-09", 0), "2026-03-09");
// JavaScript ka apna setMonth 31 Jan + 1 month ko 3 March bana deta hai.
// Mahine ke aakhiri din par rukna hi theek hai, warna confirmation ki
// tareekh do din aage khisak jaati.
check("31 January + 1 month = 28 February", addMonths("2026-01-31", 1), "2026-02-28");
check("leap year me 29 February", addMonths("2024-01-31", 1), "2024-02-29");
check("31 March + 1 month = 30 April", addMonths("2026-03-31", 1), "2026-04-30");
check("galat tareekh par null", addMonths("", 3), null);

check("aage ke din ginti me aate hain", daysBetween("2026-12-16", "2026-12-26"), 10);
check("beeti tareekh negative deti hai", daysBetween("2026-12-16", "2026-12-06"), -10);

check(
  "DOJ aur period se poori window",
  probationWindow("2026-10-01", 3, "2026-12-16"),
  { endsOn: "2027-01-01", daysLeft: 16 },
);
check(
  "khatam ho chuki probation negative baaki dikhati hai",
  probationWindow("2026-01-01", 3, "2026-12-16"),
  { endsOn: "2026-04-01", daysLeft: -259 },
);
check("aaj hi khatam hone wali", probationWindow("2026-09-16", 3, "2026-12-16").daysLeft, 0);
// DOJ khali ho to jawab "aaj" nahi hona chahiye — screen par "DOJ chahiye"
// likha jata hai, aur uske liye null hi sahi jawab hai.
check(
  "DOJ nahi to end date bhi nahi",
  probationWindow(null, 3, "2026-12-16"),
  { endsOn: null, daysLeft: null },
);

console.log("\n=== status tiles ki ginti ===");
check(
  "har status ki apni ginti",
  countByStatus(
    [{ s: "confirmed" }, { s: "ongoing" }, { s: "confirmed" }, { s: "extended" }],
    (r) => r.s,
  ),
  { confirmed: 2, ongoing: 1, extended: 1 },
);
check("khali list par khali ginti", countByStatus([], (r) => r.s), {});

console.log("\n=== punch log me kaun IN hai aur kaun OUT ===");
// Direction chain se banti hai, row ke apne field se nahi: device buffered
// punch peechhe-aage bhej deta hai aur sab "auto" marked aate hain.
const dirs = resolvedPunchDirections([
  { id: "p3", employee_id: "E1", punched_at: "2026-12-16T13:00:00Z" },
  { id: "p1", employee_id: "E1", punched_at: "2026-12-16T09:00:00Z" },
  { id: "p2", employee_id: "E1", punched_at: "2026-12-16T12:00:00Z" },
  { id: "q1", employee_id: "E2", punched_at: "2026-12-16T10:00:00Z" },
]);
check(
  "ek din ki chain: andar, bahar, phir andar",
  [dirs.get("p1"), dirs.get("p2"), dirs.get("p3")],
  ["in", "out", "in"],
);
check("har employee ki apni chain", dirs.get("q1"), "in");
check("khali list par khali jawab", resolvedPunchDirections([]).size, 0);
// Do reader ek hi second par stamp kar dein to order id se tay hota hai,
// warna har render par IN/OUT badalta dikhta.
const tie = resolvedPunchDirections([
  { id: "b", employee_id: "E1", punched_at: "2026-12-16T09:00:00Z" },
  { id: "a", employee_id: "E1", punched_at: "2026-12-16T09:00:00Z" },
]);
check("ek hi waqt ke do punch par bhi order pakka", [tie.get("a"), tie.get("b")], ["in", "out"]);

console.log("\n=== org chart: kaun upar, kaun neeche ===");
check("head sabse upar", designationRank("Department Head"), 0);
check("manager uske neeche", designationRank("Project Manager"), 1);
check("senior uske neeche", designationRank("Senior Video Editor"), 2);
check("baaki sab barabar", designationRank("Content Writer"), 3);
check("founder bhi sabse upar", designationRank("Founder"), 0);

const PEOPLE = [
  { id: "1", name: "Asha Rao", designation: "Department Head", department: "Creative", managerName: "" },
  { id: "2", name: "Bina Shah", designation: "Senior Editor", department: "Creative", managerName: "Asha Rao" },
  { id: "3", name: "Chetan Das", designation: "Editor", department: "Creative", managerName: "bina shah" },
  { id: "4", name: "Dev Kumar", designation: "Web Developer", department: "", managerName: "Koi Nahi" },
];
const groups = departmentGroups(PEOPLE);
check("department ke naam, aur bina department wale Unassigned me", groups.map((g) => g.department), ["Creative", "Unassigned"]);
check("sabse senior lead banta hai", groups[0].lead.name, "Asha Rao");
check("baaki team me", groups[0].team.map((p) => p.name), ["Bina Shah", "Chetan Das"]);

const tree = reportingTree(PEOPLE);
// Manager naam se milta hai, chhota-bada akshar chhod kar — field free text hai.
check("manager naam se mila, case chhod kar", tree.matched, 2);
check("sirf Asha aur Dev upar", tree.roots.map((r) => r.person.name), ["Asha Rao", "Dev Kumar"]);
check("Asha ke neeche Bina, Bina ke neeche Chetan", tree.roots[0].reports[0].reports[0].person.name, "Chetan Das");
// Jiska manager naam list me hai hi nahi, wo gayab nahi hota — upar aa jata hai.
check("anjaan manager wala bhi dikhta hai", tree.roots[1].person.name, "Dev Kumar");
check("ginti poori", countTree(tree.roots), 4);

// A -> B -> A: bina tode screen khud ko hamesha render karti rehti.
const loop = reportingTree([
  { id: "1", name: "A One", designation: "Manager", department: "X", managerName: "B Two" },
  { id: "2", name: "B Two", designation: "Manager", department: "X", managerName: "A One" },
]);
check("chakkar tod diya jata hai", loop.cycleIds.length > 0, true);
check("chakkar ke baad bhi dono dikhte hain", countTree(loop.roots), 2);
check("apne aap ko report karna nahi ginta", reportingTree([
  { id: "1", name: "Solo", designation: "Head", department: "X", managerName: "Solo" },
]).matched, 0);

console.log("\n=== overtime: poore din se upar kitna ===");
check("poore din se upar ke minute ginte hain", overtimeMinutes(600, 480), 120);
check("thik poora din = koi overtime nahi", overtimeMinutes(480, 480), 0);
check("chhota din negative nahi deta", overtimeMinutes(300, 480), 0);
check("full day 0 ho to overtime 0", overtimeMinutes(600, 0), 0);
check("full day negative ho to overtime 0", overtimeMinutes(600, -10), 0);
check("NaN par 0", overtimeMinutes(NaN, 480), 0);
check("aadha minute round hota hai", overtimeMinutes(480.6, 480), 1);
console.log(`\npass=${pass}  fail=${fail}`);
process.exit(fail ? 1 : 0);
