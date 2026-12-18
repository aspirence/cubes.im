"use client";

import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useActiveTeam } from "@/features/teams/use-teams";
import { managementCollection } from "./use-management-collection";
import type {
  ManagementPayrollRun,
  ManagementPayrollRunWithGroup,
  ManagementPayslipWithEmployee,
} from "./types";
import type { PayslipFigures } from "./payroll";

/** Salary structures: what share is basic, whether PF and PT apply. */
export const managementPayrollGroups = managementCollection(
  "app_management_payroll_groups",
  { key: "management-payroll-groups", order: [{ column: "name" }] },
);

export const useManagementPayrollGroups = managementPayrollGroups.useList;
export const useCreateManagementPayrollGroup = managementPayrollGroups.useCreate;
export const useUpdateManagementPayrollGroup = managementPayrollGroups.useUpdate;
export const useDeleteManagementPayrollGroup = managementPayrollGroups.useRemove;

/** Advances and recoveries, tracked against an employee. */
export const managementLoans = managementCollection("app_management_loans", {
  key: "management-loans",
  order: [{ column: "started_on", ascending: false }],
});

export const useManagementLoans = managementLoans.useList;
export const useCreateManagementLoan = managementLoans.useCreate;
export const useUpdateManagementLoan = managementLoans.useUpdate;
export const useDeleteManagementLoan = managementLoans.useRemove;

/**
 * Each recovery against a loan, one row apiece.
 *
 * The loan itself carries no "recovered" total on purpose: a figure kept
 * beside the rows it is meant to summarise is a figure that goes stale the
 * first time a wrong recovery is deleted.
 */
export const managementLoanDebits = managementCollection(
  "app_management_loan_debits",
  {
    key: "management-loan-debits",
    order: [{ column: "paid_on", ascending: false }],
  },
);

export const useManagementLoanDebits = managementLoanDebits.useList;
export const useCreateManagementLoanDebit = managementLoanDebits.useCreate;
export const useDeleteManagementLoanDebit = managementLoanDebits.useRemove;

/** What service has earned a person, and what of it has been handed over. */
export const managementGratuity = managementCollection(
  "app_management_gratuity",
  { key: "management-gratuity", order: [{ column: "as_of", ascending: false }] },
);

export const useManagementGratuity = managementGratuity.useList;
export const useCreateManagementGratuity = managementGratuity.useCreate;
export const useUpdateManagementGratuity = managementGratuity.useUpdate;
export const useDeleteManagementGratuity = managementGratuity.useRemove;

/** One-off amounts owed for a past month. */
export const managementArrears = managementCollection(
  "app_management_arrears",
  {
    key: "management-arrears",
    order: [{ column: "period_month", ascending: false }],
  },
);

export const useManagementArrears = managementArrears.useList;
export const useCreateManagementArrear = managementArrears.useCreate;
export const useUpdateManagementArrear = managementArrears.useUpdate;
export const useDeleteManagementArrear = managementArrears.useRemove;

const assignmentsKey = (teamId: string | undefined) =>
  ["management-payroll-assignments", teamId] as const;

/** Which employees sit in which salary structure. */
export function useManagementPayrollAssignments() {
  const supabase = useMemo(() => createClient(), []);
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useQuery({
    queryKey: assignmentsKey(teamId),
    enabled: Boolean(teamId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("app_management_payroll_assignments")
        .select("*")
        .eq("team_id", teamId as string);
      if (error) throw error;
      return data ?? [];
    },
  });
}

/** Moves an employee into a salary structure. One structure per person. */
export function useAssignManagementPayrollGroup() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (input: {
      employee_id: string;
      group_id: string;
    }): Promise<void> => {
      if (!teamId) throw new Error("No active team");
      const { error } = await supabase
        .from("app_management_payroll_assignments")
        .upsert(
          { ...input, team_id: teamId },
          { onConflict: "employee_id" },
        );
      if (error) throw error;
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: assignmentsKey(teamId) }),
  });
}

/**
 * Moves a batch of people into one salary structure.
 *
 * Assign Payroll Group is a screen where somebody ticks forty names and
 * presses one button; doing that as forty requests would let it end with
 * thirty-one of them moved and no way to tell which. One upsert, one verdict.
 */
export function useAssignManagementPayrollGroupBulk() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (input: {
      employeeIds: string[];
      groupId: string;
    }): Promise<number> => {
      if (!teamId) throw new Error("No active team");
      if (input.employeeIds.length === 0) return 0;
      const { error } = await supabase
        .from("app_management_payroll_assignments")
        .upsert(
          input.employeeIds.map((employee_id) => ({
            employee_id,
            group_id: input.groupId,
            team_id: teamId,
          })),
          { onConflict: "employee_id" },
        );
      if (error) throw error;
      return input.employeeIds.length;
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: assignmentsKey(teamId) }),
  });
}

const runsKey = (teamId: string | undefined) =>
  ["management-payroll-runs", teamId] as const;

/**
 * Payroll runs, newest period first, each with the group it paid.
 *
 * The group is joined rather than looked up on screen because Finalised
 * Payroll Details is read as a history: a run whose group was renamed, or
 * deleted, still has to say which payroll it was. A null group means a run
 * made before groups existed, and the screen says so rather than inventing
 * a name for it.
 */
export function useManagementPayrollRuns() {
  const supabase = useMemo(() => createClient(), []);
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useQuery({
    queryKey: runsKey(teamId),
    enabled: Boolean(teamId),
    queryFn: async (): Promise<ManagementPayrollRunWithGroup[]> => {
      const { data, error } = await supabase
        .from("app_management_payroll_runs")
        .select(
          `*, group:app_management_payroll_groups!app_management_payroll_runs_group_fk ( id, name, payroll_type )`,
        )
        .eq("team_id", teamId as string)
        .order("period_month", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as ManagementPayrollRunWithGroup[];
    },
  });
}

/**
 * Opens a run for a `YYYY-MM` period, or returns the one already open.
 *
 * Returning the existing run rather than failing is deliberate: processing
 * payroll is a page someone opens twice, and a second run for the same month
 * would be two sets of payslips for one salary with nothing to say which is
 * real.
 */
export function useOpenManagementPayrollRun() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (input: {
      /** First day of the month being paid, `YYYY-MM-01`. */
      periodMonth: string;
      groupId: string;
      /** The span actually paid for; usually the whole month. */
      from: string;
      to: string;
    }): Promise<ManagementPayrollRun> => {
      if (!teamId) throw new Error("No active team");
      const { data: existing, error: readError } = await supabase
        .from("app_management_payroll_runs")
        .select("*")
        .eq("team_id", teamId)
        .eq("period_month", input.periodMonth)
        .eq("group_id", input.groupId)
        .maybeSingle();
      if (readError) throw readError;
      if (existing) return existing;

      const { data, error } = await supabase
        .from("app_management_payroll_runs")
        .insert({
          team_id: teamId,
          period_month: input.periodMonth,
          group_id: input.groupId,
          period_from: input.from,
          period_to: input.to,
        })
        .select("*")
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: runsKey(teamId) }),
  });
}

/**
 * Records that a finalised run was actually paid out.
 *
 * Separate from finalising, and separate columns, because they are separate
 * events days apart: the month closes on the 1st and the bank transfer lands
 * on the 7th. Finalised Payroll Details shows both precisely so the gap is
 * visible — "finalised but not paid" is the row somebody is looking for.
 *
 * Refuses a run that is not finalised: paying a month whose figures can still
 * change is how two different amounts end up claiming to be the same payroll.
 */
export function useMarkManagementPayrollRunPaid() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (input: {
      runId: string;
      amount: number;
      paidOn: string;
    }): Promise<void> => {
      if (!teamId) throw new Error("No active team");
      const {
        data: { user },
      } = await supabase.auth.getUser();
      const { data, error } = await supabase
        .from("app_management_payroll_runs")
        .update({
          paid_amount: input.amount,
          paid_on: input.paidOn,
          paid_by: user?.id ?? null,
        })
        .eq("id", input.runId)
        .eq("team_id", teamId)
        .eq("finalized", true)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        throw new Error(
          "That run is not finalised yet. Finalise the month before recording a payment.",
        );
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: runsKey(teamId) }),
  });
}

const payslipsKey = (teamId: string | undefined, runId: string | undefined) =>
  ["management-payslips", teamId, runId ?? null] as const;

/** The payslips belonging to one run, with each employee named. */
export function useManagementPayslips(runId: string | undefined) {
  const supabase = useMemo(() => createClient(), []);
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useQuery({
    queryKey: payslipsKey(teamId, runId),
    enabled: Boolean(teamId && runId),
    queryFn: async (): Promise<ManagementPayslipWithEmployee[]> => {
      const { data, error } = await supabase
        .from("app_management_payslips")
        .select(
          `*, employee:app_management_employees!app_management_payslips_employee_fk ( id, name, emp_code )`,
        )
        .eq("team_id", teamId as string)
        .eq("run_id", runId as string);
      if (error) throw error;
      return (data ?? []) as unknown as ManagementPayslipWithEmployee[];
    },
  });
}

/**
 * One person's line in a run, ready to write.
 *
 * The day counts ride along with the figures so a payslip can later answer
 * "why is this less than last month" on its own. Re-deriving them would mean
 * replaying a month of attendance that has since been corrected, which is a
 * different month than the one that was paid.
 */
export type PayslipDraft = {
  employeeId: string;
  paidDays: number;
  presentDays: number;
  absentDays: number;
  lwpDays: number;
  workedHours: number;
} & PayslipFigures;

/**
 * Writes a run's payslips, replacing whatever was there.
 *
 * Replace rather than merge, because a regenerate exists precisely to pick up
 * corrected attendance — leaving the old rows and adding new ones would pay
 * some people twice. The delete and the insert are separate statements, so a
 * failure between them leaves a run with no payslips rather than two sets;
 * an empty run is obviously unfinished, two sets are not.
 *
 * Refuses once the run is finalised. A finalised run is the record of what was
 * actually paid, and quietly rewriting it would make last month's salary
 * depend on this month's data.
 */
export function useGenerateManagementPayslips() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (input: {
      runId: string;
      drafts: PayslipDraft[];
    }): Promise<number> => {
      if (!teamId) throw new Error("No active team");

      const { data: run, error: runError } = await supabase
        .from("app_management_payroll_runs")
        .select("id, finalized")
        .eq("id", input.runId)
        .maybeSingle();
      if (runError) throw runError;
      if (!run) throw new Error("That payroll run no longer exists.");
      if (run.finalized) {
        throw new Error(
          "This run is finalised. Payslips for a finalised month cannot be regenerated.",
        );
      }

      const { error: clearError } = await supabase
        .from("app_management_payslips")
        .delete()
        .eq("team_id", teamId)
        .eq("run_id", input.runId);
      if (clearError) throw clearError;

      if (input.drafts.length === 0) return 0;
      const { error } = await supabase.from("app_management_payslips").insert(
        input.drafts.map((d) => ({
          team_id: teamId,
          run_id: input.runId,
          employee_id: d.employeeId,
          paid_days: d.paidDays,
          present_days: d.presentDays,
          absent_days: d.absentDays,
          lwp_days: d.lwpDays,
          worked_hours: d.workedHours,
          gross: d.gross,
          earned_gross: d.earnedGross,
          basic: d.basic,
          hra: d.hra,
          special: d.special,
          pf: d.pf,
          pt: d.pt,
          net_pay: d.netPay,
        })),
      );
      if (error) throw error;
      return input.drafts.length;
    },
    onSuccess: (_n, input) => {
      void queryClient.invalidateQueries({ queryKey: runsKey(teamId) });
      return queryClient.invalidateQueries({
        queryKey: payslipsKey(teamId, input.runId),
      });
    },
  });
}

/**
 * Closes a run and freezes its totals onto the run row.
 *
 * The totals are stored rather than summed on demand so that a finalised
 * month keeps reading the same forever. Recomputing them later would make a
 * past payslip move when an employee is deleted, a salary is corrected or an
 * attendance day is fixed — and the whole point of finalising is that it
 * stops moving.
 */
export function useFinalizeManagementPayrollRun() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (runId: string): Promise<void> => {
      if (!teamId) throw new Error("No active team");

      const { data: slips, error: readError } = await supabase
        .from("app_management_payslips")
        .select("earned_gross, net_pay, pf, pt")
        .eq("team_id", teamId)
        .eq("run_id", runId);
      if (readError) throw readError;
      if (!slips || slips.length === 0) {
        throw new Error(
          "This run has no payslips yet. Generate them before finalising.",
        );
      }

      const totals = slips.reduce(
        (acc, s) => ({
          earned: acc.earned + Number(s.earned_gross ?? 0),
          net: acc.net + Number(s.net_pay ?? 0),
          deductions: acc.deductions + Number(s.pf ?? 0) + Number(s.pt ?? 0),
        }),
        { earned: 0, net: 0, deductions: 0 },
      );

      const {
        data: { user },
      } = await supabase.auth.getUser();
      const { data, error } = await supabase
        .from("app_management_payroll_runs")
        .update({
          finalized: true,
          finalized_at: new Date().toISOString(),
          finalized_by: user?.id ?? null,
          employees: slips.length,
          earned_gross: totals.earned,
          net_payable: totals.net,
          deductions: totals.deductions,
        })
        .eq("id", runId)
        .eq("finalized", false)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      // No row means it was already finalised — by another admin, or by this
      // one double-clicking. Saying so beats a silent success that looks like
      // this click is what closed the month.
      if (!data) throw new Error("That run was already finalised.");
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: runsKey(teamId) }),
  });
}
