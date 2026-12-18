/**
 * The sums the three Settlements screens print.
 *
 * Here rather than inside the components for the same reason `netMinutes` sits
 * in `attendance.ts`: these are figures somebody is owed, a row in a table and
 * a line in a drawer both state them, and two components each doing their own
 * addition is two components that can end up disagreeing about what is owed.
 * Being free of React, they are also checkable — see check-management-logic.
 */

/**
 * An arrear or a gratuity entry, with the two tables' differing date column
 * flattened to one field.
 *
 * Arrears are owed *for a month*; gratuity is worked out *as at a date*. The
 * screens are otherwise identical, and normalising here is what lets them be
 * one component instead of two that drift apart.
 */
export type SettlementEntry = {
  id: string;
  employee_id: string;
  amount: number;
  /** `period_month` for an arrear, `as_of` for gratuity. */
  on: string;
  status: string;
  paid_on: string | null;
  note: string;
  created_at: string;
};

/** Just enough of a loan to add it up. */
export type SettlementLoan = { id: string; amount: number };

/** Just enough of a recovery to add it up. */
export type SettlementDebit = { loan_id: string; amount: number };

export type SettlementTotals = {
  added: number;
  paid: number;
  /** What is still owed. Never negative — see the note in `loanTotals`. */
  outstanding: number;
};

/**
 * Added, paid and still owed, over a set of arrear or gratuity entries.
 *
 * `paid` counts only entries marked paid, so an entry moved back to pending
 * stops counting the moment it is moved — the figure is read off the entries
 * every time rather than kept beside them, which is how a stored total and the
 * rows it summarises end up telling two different stories.
 */
export function settlementTotals(
  entries: readonly SettlementEntry[],
): SettlementTotals {
  let added = 0;
  let paid = 0;
  for (const e of entries) {
    const amount = Number(e.amount);
    if (!Number.isFinite(amount)) continue;
    added += amount;
    if (e.status === "paid") paid += amount;
  }
  return { added, paid, outstanding: added - paid };
}

/** What has come back on each loan, keyed by loan id. */
export function debitsByLoan(
  debits: readonly SettlementDebit[],
): Map<string, number> {
  const map = new Map<string, number>();
  for (const d of debits) {
    const amount = Number(d.amount);
    if (!Number.isFinite(amount)) continue;
    map.set(d.loan_id, (map.get(d.loan_id) ?? 0) + amount);
  }
  return map;
}

/**
 * Lent, recovered and still owed, over a set of loans.
 *
 * `outstanding` is floored at zero. A loan cannot be owed backwards: if more
 * has been recovered than was lent — which the recovery dialog refuses, but a
 * loan edited down after the fact can still produce — the honest answer is
 * "nothing left", not a negative figure in an Outstanding column.
 */
export function loanTotals(
  loans: readonly SettlementLoan[],
  debitOf: ReadonlyMap<string, number>,
): SettlementTotals {
  let added = 0;
  let paid = 0;
  for (const loan of loans) {
    const amount = Number(loan.amount);
    if (!Number.isFinite(amount)) continue;
    added += amount;
    paid += debitOf.get(loan.id) ?? 0;
  }
  return { added, paid, outstanding: Math.max(0, added - paid) };
}

/**
 * What is left to recover on one loan.
 *
 * The recovery dialog caps on this, so it is the one figure that decides
 * whether a recovery is allowed at all.
 */
export function loanLeft(
  loan: SettlementLoan,
  recovered: number,
): number {
  return Math.max(0, Number(loan.amount) - recovered);
}

/**
 * Groups rows by the employee they belong to, keeping their order.
 *
 * Used so each screen lists one row per person who has something on the books.
 * Everybody else is left off rather than shown as a row of zeros: a list of two
 * hundred people with nothing owed hides the four who are owed money.
 */
export function groupByEmployee<T extends { employee_id: string }>(
  rows: readonly T[],
): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const list = map.get(row.employee_id);
    if (list) list.push(row);
    else map.set(row.employee_id, [row]);
  }
  return map;
}
