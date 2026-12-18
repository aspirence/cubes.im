"use client";

import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useActiveTeam } from "@/features/teams/use-teams";
import { managementCollection } from "./use-management-collection";
import type {
  ManagementBgv,
  ManagementEmployeeDetails,
  ManagementEmployeeStatus,
  ManagementEmployeeWithRefs,
  ManagementProbation,
  ManagementAttendancePermission,
} from "./types";

const employeesKey = (teamId: string | undefined) =>
  ["management-employees", teamId] as const;

/**
 * Employees joined to the three lookups every list column needs.
 *
 * The joins are named by their constraints rather than by table, because
 * `app_management_employees` points at four tables and PostgREST will not
 * guess which relationship a bare table name means once more than one exists.
 *
 * Inactive people are included and flagged, not filtered out: payroll for
 * last month still has to pay someone who left this month, and an attendance
 * report for a past week still has to show who was there.
 */
export function useManagementEmployees() {
  const supabase = useMemo(() => createClient(), []);
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useQuery({
    queryKey: employeesKey(teamId),
    enabled: Boolean(teamId),
    queryFn: async (): Promise<ManagementEmployeeWithRefs[]> => {
      const { data, error } = await supabase
        .from("app_management_employees")
        .select(
          `*,
           branch:app_management_branches!app_management_employees_branch_fk ( id, name, is_master ),
           department:app_management_departments!app_management_employees_dept_fk ( id, name ),
           shift:app_management_shifts!app_management_employees_shift_fk ( id, name, start_time, end_time )`,
        )
        .eq("team_id", teamId as string)
        .order("active", { ascending: false })
        .order("name", { ascending: true });
      if (error) throw error;
      return (data ?? []) as unknown as ManagementEmployeeWithRefs[];
    },
  });
}

const employees = managementCollection("app_management_employees", {
  key: "management-employees",
  order: [{ column: "name" }],
  // Everything downstream names an employee, so a rename or a shift change
  // has to reach the punch log, the grid and the payroll tables too.
  alsoInvalidate: [
    "management-punches",
    "management-attendance",
    "management-enrollments",
    "management-payslips",
  ],
});

export const useCreateManagementEmployee = employees.useCreate;
export const useUpdateManagementEmployee = employees.useUpdate;

/**
 * Moves an employee between the four states instead of deleting them.
 *
 * Deleting would take their punch history and payslips with it (the FKs
 * cascade), which is the one thing an attendance system must never do — last
 * quarter's payroll has to stay explainable after someone leaves. The Employees
 * page offers this where a delete button would normally sit.
 *
 * `active` is a generated column derived from `status`, so the status is the
 * only thing written here; the boolean every list and report reads follows
 * from it without a second value to keep in step.
 */
export function useSetManagementEmployeeStatus() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (input: {
      id: string;
      status: ManagementEmployeeStatus;
      /** Set when someone leaves; cleared when they are brought back. */
      exit_date?: string | null;
      exit_reason?: string;
    }): Promise<void> => {
      const leaving = input.status === "left" || input.status === "terminated";
      const { data, error } = await supabase
        .from("app_management_employees")
        .update({
          status: input.status,
          exit_date: leaving ? (input.exit_date ?? null) : null,
          exit_reason: leaving ? (input.exit_reason ?? "") : "",
        })
        .eq("id", input.id)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("That employee could not be updated.");
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: employeesKey(teamId) }),
  });
}

/* ------------------------------------------------------------------ */
/* Per-employee satellites                                             */
/* ------------------------------------------------------------------ */

/**
 * The three tables keyed by employee rather than by their own id.
 *
 * Each holds at most one row per person — a background check, a probation
 * window, a set of punch permissions — so there is nothing for a surrogate id
 * to identify, and an upsert on `(team_id, employee_id)` is the whole write
 * path. A plain insert would fail the second time a form is saved.
 */
function perEmployeeTable<R>(
  table:
    | "app_management_bgv"
    | "app_management_probation"
    | "app_management_employee_details"
    | "app_management_attendance_permissions",
  key: string,
) {
  const listKey = (teamId: string | undefined) => [key, teamId] as const;

  function useList() {
    const supabase = useMemo(() => createClient(), []);
    const { data: activeTeam } = useActiveTeam();
    const teamId = activeTeam?.id;
    return useQuery({
      queryKey: listKey(teamId),
      enabled: Boolean(teamId),
      queryFn: async (): Promise<R[]> => {
        const { data, error } = await supabase
          .from(table)
          .select("*")
          .eq("team_id", teamId as string);
        if (error) throw error;
        return (data ?? []) as unknown as R[];
      },
    });
  }

  function useSave() {
    const supabase = useMemo(() => createClient(), []);
    const queryClient = useQueryClient();
    const { data: activeTeam } = useActiveTeam();
    const teamId = activeTeam?.id;
    return useMutation({
      mutationFn: async (
        input: { employee_id: string } & Record<string, unknown>,
      ): Promise<void> => {
        if (!teamId) throw new Error("No active team");
        const { error } = await supabase
          .from(table)
          .upsert(
            { ...input, team_id: teamId } as never,
            { onConflict: "employee_id" },
          );
        if (error) throw error;
      },
      onSuccess: () =>
        queryClient.invalidateQueries({ queryKey: listKey(teamId) }),
    });
  }

  function useRemove() {
    const supabase = useMemo(() => createClient(), []);
    const queryClient = useQueryClient();
    const { data: activeTeam } = useActiveTeam();
    const teamId = activeTeam?.id;
    return useMutation({
      mutationFn: async (employeeId: string): Promise<void> => {
        const { error } = await supabase
          .from(table)
          .delete()
          .eq("team_id", teamId as string)
          .eq("employee_id", employeeId);
        if (error) throw error;
      },
      onSuccess: () =>
        queryClient.invalidateQueries({ queryKey: listKey(teamId) }),
    });
  }

  return { useList, useSave, useRemove };
}

const bgv = perEmployeeTable<ManagementBgv>(
  "app_management_bgv",
  "management-bgv",
);
const probation = perEmployeeTable<ManagementProbation>(
  "app_management_probation",
  "management-probation",
);
const details = perEmployeeTable<ManagementEmployeeDetails>(
  "app_management_employee_details",
  "management-employee-details",
);
const permissions = perEmployeeTable<ManagementAttendancePermission>(
  "app_management_attendance_permissions",
  "management-attendance-permissions",
);

/** Background verification state, one row per employee being checked. */
export const useManagementBgv = bgv.useList;
export const useSaveManagementBgv = bgv.useSave;
export const useClearManagementBgv = bgv.useRemove;

/**
 * Everything the joining form asks for past a name and a code.
 *
 * Read as one list rather than per person: a team has a few hundred of these
 * at most, the register already holds every employee in memory, and one query
 * means opening someone's record is instant instead of a spinner.
 */
export const useManagementEmployeeDetails = details.useList;
export const useSaveManagementEmployeeDetails = details.useSave;

/** Probation windows, one row per employee serving one. */
export const useManagementProbation = probation.useList;
export const useSaveManagementProbation = probation.useSave;
export const useClearManagementProbation = probation.useRemove;

/**
 * What each employee is allowed to do when punching.
 *
 * Absent row means "the team default" rather than "nothing allowed", so the
 * Attendance Permission page shows the default until someone overrides it.
 */
export const useManagementAttendancePermissions = permissions.useList;
export const useSaveManagementAttendancePermission = permissions.useSave;
export const useClearManagementAttendancePermission = permissions.useRemove;
