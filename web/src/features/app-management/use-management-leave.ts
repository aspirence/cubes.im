"use client";

import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useActiveTeam } from "@/features/teams/use-teams";
import { managementCollection } from "./use-management-collection";
import type { Database } from "@/types/database";
import type { ManagementApproval, ApprovalStatus } from "./types";

/** Leave categories: how many days a year, paid or not, what carries over. */
export const managementLeaveTypes = managementCollection(
  "app_management_leave_types",
  { key: "management-leave-types", order: [{ column: "name" }] },
);

export const useManagementLeaveTypes = managementLeaveTypes.useList;
export const useCreateManagementLeaveType = managementLeaveTypes.useCreate;
export const useUpdateManagementLeaveType = managementLeaveTypes.useUpdate;
export const useDeleteManagementLeaveType = managementLeaveTypes.useRemove;

/**
 * Named holiday calendars, one per year.
 *
 * Separate templates rather than one list per team because a factory branch
 * and a head office genuinely observe different days, and merging them means
 * paying one site for the other's festivals.
 */
export const managementHolidayTemplates = managementCollection(
  "app_management_holiday_templates",
  {
    key: "management-holiday-templates",
    order: [{ column: "year", ascending: false }, { column: "name" }],
    alsoInvalidate: ["management-holidays", "management-holiday-dates"],
  },
);

export const useManagementHolidayTemplates =
  managementHolidayTemplates.useList;
export const useCreateManagementHolidayTemplate =
  managementHolidayTemplates.useCreate;
export const useUpdateManagementHolidayTemplate =
  managementHolidayTemplates.useUpdate;
export const useDeleteManagementHolidayTemplate =
  managementHolidayTemplates.useRemove;

/** The dated rows inside a template, stored as `MM-DD`. */
export const managementHolidays = managementCollection(
  "app_management_holidays",
  {
    key: "management-holidays",
    order: [{ column: "month_day" }],
    alsoInvalidate: ["management-holiday-dates", "management-attendance"],
  },
);

export const useManagementHolidays = managementHolidays.useList;
export const useCreateManagementHoliday = managementHolidays.useCreate;
export const useUpdateManagementHoliday = managementHolidays.useUpdate;
export const useDeleteManagementHoliday = managementHolidays.useRemove;

const assignmentsKey = (teamId: string | undefined) =>
  ["management-holiday-assignments", teamId] as const;

/** Which employees follow which holiday calendar. */
export function useManagementHolidayAssignments() {
  const supabase = useMemo(() => createClient(), []);
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useQuery({
    queryKey: assignmentsKey(teamId),
    enabled: Boolean(teamId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("app_management_holiday_assignments")
        .select("*")
        .eq("team_id", teamId as string);
      if (error) throw error;
      return data ?? [];
    },
  });
}

/**
 * Puts an employee on a holiday calendar, or moves them to another.
 *
 * An upsert on `(team_id, employee_id)`: a person follows exactly one
 * calendar, so assigning a second is a move, not an addition. Two calendars
 * at once would double-count the days they share.
 */
export function useAssignManagementHolidayTemplate() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (input: {
      employee_id: string;
      template_id: string;
    }): Promise<void> => {
      if (!teamId) throw new Error("No active team");
      const { error } = await supabase
        .from("app_management_holiday_assignments")
        .upsert(
          { ...input, team_id: teamId },
          { onConflict: "employee_id" },
        );
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["management-holiday-dates", teamId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["management-attendance", teamId],
      });
      return queryClient.invalidateQueries({ queryKey: assignmentsKey(teamId) });
    },
  });
}

const approvalsKey = (teamId: string | undefined) =>
  ["management-approvals", teamId] as const;

/**
 * The approval queue: leave, regularisation and the rest, newest first.
 *
 * Decided requests stay in the list rather than disappearing — "what did we
 * approve last month" is the question this table exists to answer, and the
 * caller filters by `status` for the pending view.
 */
export function useManagementApprovals() {
  const supabase = useMemo(() => createClient(), []);
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useQuery({
    queryKey: approvalsKey(teamId),
    enabled: Boolean(teamId),
    queryFn: async (): Promise<ManagementApproval[]> => {
      const { data, error } = await supabase
        .from("app_management_approvals")
        .select("*")
        .eq("team_id", teamId as string)
        .order("raised_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
}

const approvals = managementCollection("app_management_approvals", {
  key: "management-approvals",
  order: [{ column: "raised_at", ascending: false }],
});

export const useRaiseManagementApproval = approvals.useCreate;
export const useDeleteManagementApproval = approvals.useRemove;

/**
 * Approves or rejects a request, stamping who decided and when.
 *
 * Both are recorded because an approval nobody owns is the one an auditor
 * asks about, and because the person who raised it is entitled to know who
 * said no.
 *
 * Deciding here settles the levels still waiting, so the row cannot end up
 * reading "Approved" overall while L1 still says "Waiting" — two columns
 * contradicting each other is worse than either answer alone. Levels already
 * decided keep their verdict, their author and their timestamp: an admin
 * closing a request must not overwrite the manager who got there first, and a
 * level marked `skipped` is not part of this request's route at all.
 */
export function useDecideManagementApproval() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (input: {
      id: string;
      status: Exclude<ApprovalStatus, "pending">;
    }): Promise<void> => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      const now = new Date().toISOString();

      const { data: current, error: readErr } = await supabase
        .from("app_management_approvals")
        .select("l1_status, l2_status")
        .eq("id", input.id)
        .maybeSingle();
      if (readErr) throw readErr;
      if (!current) throw new Error("That request could not be found.");

      // Typed as the table's own Update row, not Record<string, unknown>:
      // the loose type let any key through, so a column renamed in the schema
      // would still compile and simply stop being written.
      const patch: Database["public"]["Tables"]["app_management_approvals"]["Update"] =
        {
          status: input.status,
          decided_at: now,
          decided_by: user?.id ?? null,
        };
      if (current.l1_status === "pending") {
        patch.l1_status = input.status;
        patch.l1_at = now;
        patch.l1_by = user?.id ?? null;
      }
      if (current.l2_status === "pending") {
        patch.l2_status = input.status;
        patch.l2_at = now;
        patch.l2_by = user?.id ?? null;
      }

      const { data, error } = await supabase
        .from("app_management_approvals")
        .update(patch)
        .eq("id", input.id)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("That request could not be decided.");
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: approvalsKey(teamId) }),
  });
}
