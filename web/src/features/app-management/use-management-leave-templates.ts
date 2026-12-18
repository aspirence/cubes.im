"use client";

import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useActiveTeam } from "@/features/teams/use-teams";
import {
  type CarryForwardPreviewRow,
  type LeaveLedgerKind,
  type ManagementLeaveAssignment,
  type ManagementLeaveBalance,
  type ManagementLeaveLedgerEntry,
  type ManagementLeaveTemplateWithItems,
} from "./types";

/* ------------------------------------------------------------------ */
/* Templates                                                           */
/* ------------------------------------------------------------------ */

const templatesKey = (teamId: string | undefined) =>
  ["management-leave-templates", teamId] as const;

/**
 * Every template with its lines, and each line's leave type resolved.
 *
 * Fetched as one nested select rather than three lists stitched in the
 * component: the list screen shows "2 Leaves — Casual Leave, Earned Leave" in
 * a cell, and assembling that from three loading states gives a table that
 * fills in three times.
 */
export function useManagementLeaveTemplates() {
  const supabase = useMemo(() => createClient(), []);
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useQuery({
    queryKey: templatesKey(teamId),
    enabled: Boolean(teamId),
    queryFn: async (): Promise<ManagementLeaveTemplateWithItems[]> => {
      const { data, error } = await supabase
        .from("app_management_leave_templates")
        .select(
          `*, items:app_management_leave_template_items(
             *, leave_type:app_management_leave_types(
               id, name, code, paid, carry_forward, carry_max))`,
        )
        .eq("team_id", teamId as string)
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as unknown as ManagementLeaveTemplateWithItems[];
    },
  });
}

/** One line a caller wants a template to have. */
export type LeaveTemplateLine = { leave_type_id: string; annual_days: number };

/**
 * Creates or rewrites a template and its lines together.
 *
 * The lines are replaced wholesale — deleted, then re-inserted — rather than
 * diffed. A template is small (a handful of leave types) and the alternative
 * is three code paths that can disagree about a line the editor removed and
 * added back. Balances already granted are untouched: changing next year's
 * allowance must not silently take days off somebody's current card.
 */
export function useSaveManagementLeaveTemplate() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (input: {
      /** Null creates. */
      id: string | null;
      name: string;
      note: string;
      lines: LeaveTemplateLine[];
    }): Promise<string> => {
      if (!teamId) throw new Error("No active team");
      let templateId = input.id;

      if (templateId) {
        const { data, error } = await supabase
          .from("app_management_leave_templates")
          .update({
            name: input.name,
            note: input.note,
            updated_at: new Date().toISOString(),
          })
          .eq("id", templateId)
          .select("id")
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error("That template could not be updated.");
        const { error: wipe } = await supabase
          .from("app_management_leave_template_items")
          .delete()
          .eq("template_id", templateId);
        if (wipe) throw wipe;
      } else {
        const { data, error } = await supabase
          .from("app_management_leave_templates")
          .insert({ team_id: teamId, name: input.name, note: input.note })
          .select("id")
          .single();
        if (error) throw error;
        templateId = data.id;
      }

      if (input.lines.length) {
        const { error } = await supabase
          .from("app_management_leave_template_items")
          .insert(
            input.lines.map((l) => ({
              ...l,
              team_id: teamId,
              template_id: templateId as string,
            })),
          );
        if (error) throw error;
      }
      return templateId as string;
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: templatesKey(teamId) }),
  });
}

/** Deletes a template. Refused by the screen while anyone still follows it. */
export function useDeleteManagementLeaveTemplate() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (id: string): Promise<void> => {
      const { error } = await supabase
        .from("app_management_leave_templates")
        .delete()
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: templatesKey(teamId) }),
  });
}

/* ------------------------------------------------------------------ */
/* Who follows which template                                          */
/* ------------------------------------------------------------------ */

const leaveAssignmentsKey = (teamId: string | undefined) =>
  ["management-leave-assignments", teamId] as const;

export function useManagementLeaveAssignments() {
  const supabase = useMemo(() => createClient(), []);
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useQuery({
    queryKey: leaveAssignmentsKey(teamId),
    enabled: Boolean(teamId),
    queryFn: async (): Promise<ManagementLeaveAssignment[]> => {
      const { data, error } = await supabase
        .from("app_management_leave_assignments")
        .select("*")
        .eq("team_id", teamId as string);
      if (error) throw error;
      return data ?? [];
    },
  });
}

const balancesKey = (teamId: string | undefined, year: number) =>
  ["management-leave-balances", teamId, year] as const;

/** Everybody's cards for one year. Small enough to hold whole. */
export function useManagementLeaveBalances(year: number) {
  const supabase = useMemo(() => createClient(), []);
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useQuery({
    queryKey: balancesKey(teamId, year),
    enabled: Boolean(teamId),
    queryFn: async (): Promise<ManagementLeaveBalance[]> => {
      const { data, error } = await supabase
        .from("app_management_leave_balances")
        .select("*")
        .eq("team_id", teamId as string)
        .eq("year", year);
      if (error) throw error;
      return data ?? [];
    },
  });
}

/**
 * Reads the rows an upsert is about to overwrite, so nothing is lost.
 *
 * PostgREST's upsert replaces the whole row: send `{allotted}` alone and
 * `used` goes back to zero, handing everybody their spent leave back. Every
 * write below therefore merges onto what is already stored.
 */
async function readBalances(
  supabase: ReturnType<typeof createClient>,
  teamId: string,
  year: number,
  employeeIds: string[],
): Promise<Map<string, ManagementLeaveBalance>> {
  if (!employeeIds.length) return new Map();
  const { data, error } = await supabase
    .from("app_management_leave_balances")
    .select("*")
    .eq("team_id", teamId)
    .eq("year", year)
    .in("employee_id", employeeIds);
  if (error) throw error;
  return new Map(
    (data ?? []).map((b) => [`${b.employee_id}|${b.leave_type_id}`, b]),
  );
}

function invalidateLeave(
  queryClient: ReturnType<typeof useQueryClient>,
  teamId: string | undefined,
) {
  void queryClient.invalidateQueries({ queryKey: leaveAssignmentsKey(teamId) });
  void queryClient.invalidateQueries({ queryKey: ["management-leave-balances"] });
  void queryClient.invalidateQueries({ queryKey: ["management-leave-ledger"] });
  return queryClient.invalidateQueries({ queryKey: templatesKey(teamId) });
}

/**
 * Puts people on a template and opens this year's cards for them.
 *
 * Assigning is two facts, not one: which template they follow, and how many
 * days that buys them this year. Writing only the first leaves a register
 * where everyone has a template and nobody has any leave.
 *
 * Re-assigning changes `allotted` and leaves `used`, `carried_in` and
 * `adjusted` alone — moving somebody to a richer grade in July must not erase
 * the six days they already took, nor the rollover they came in with.
 */
export function useAssignManagementLeaveTemplate() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (input: {
      employeeIds: string[];
      templateId: string;
      year: number;
    }): Promise<number> => {
      if (!teamId) throw new Error("No active team");
      if (!input.employeeIds.length) return 0;

      const { data: lines, error: lineErr } = await supabase
        .from("app_management_leave_template_items")
        .select("leave_type_id, annual_days")
        .eq("template_id", input.templateId);
      if (lineErr) throw lineErr;

      const { error } = await supabase
        .from("app_management_leave_assignments")
        .upsert(
          input.employeeIds.map((employee_id) => ({
            employee_id,
            team_id: teamId,
            template_id: input.templateId,
            assigned_at: new Date().toISOString(),
          })),
          { onConflict: "employee_id" },
        );
      if (error) throw error;

      if (!lines?.length) return input.employeeIds.length;

      const existing = await readBalances(
        supabase,
        teamId,
        input.year,
        input.employeeIds,
      );
      const now = new Date().toISOString();
      const rows = input.employeeIds.flatMap((employee_id) =>
        lines.map((l) => {
          const prev = existing.get(`${employee_id}|${l.leave_type_id}`);
          return {
            employee_id,
            leave_type_id: l.leave_type_id,
            year: input.year,
            team_id: teamId,
            allotted: Number(l.annual_days),
            carried_in: Number(prev?.carried_in ?? 0),
            used: Number(prev?.used ?? 0),
            adjusted: Number(prev?.adjusted ?? 0),
            updated_at: now,
          };
        }),
      );
      const { error: balErr } = await supabase
        .from("app_management_leave_balances")
        .upsert(rows, { onConflict: "employee_id,leave_type_id,year" });
      if (balErr) throw balErr;

      const {
        data: { user },
      } = await supabase.auth.getUser();
      const fresh = rows.filter(
        (r) => !existing.has(`${r.employee_id}|${r.leave_type_id}`),
      );
      if (fresh.length) {
        const { error: ledErr } = await supabase
          .from("app_management_leave_ledger")
          .insert(
            fresh.map((r) => ({
              team_id: teamId,
              employee_id: r.employee_id,
              leave_type_id: r.leave_type_id,
              year: r.year,
              days: r.allotted,
              kind: "allot" satisfies LeaveLedgerKind,
              note: `Opened for ${r.year}`,
              actor_id: user?.id ?? null,
            })),
          );
        if (ledErr) throw ledErr;
      }
      return input.employeeIds.length;
    },
    onSuccess: () => invalidateLeave(queryClient, teamId),
  });
}

/* ------------------------------------------------------------------ */
/* Balance history and adjustments                                     */
/* ------------------------------------------------------------------ */

/** One person's movements, newest first. */
export function useManagementLeaveLedger(employeeId: string | null) {
  const supabase = useMemo(() => createClient(), []);
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useQuery({
    queryKey: ["management-leave-ledger", teamId, employeeId] as const,
    enabled: Boolean(teamId && employeeId),
    queryFn: async (): Promise<ManagementLeaveLedgerEntry[]> => {
      const { data, error } = await supabase
        .from("app_management_leave_ledger")
        .select("*")
        .eq("team_id", teamId as string)
        .eq("employee_id", employeeId as string)
        .order("happened_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
}

/**
 * The whole team's movements, oldest first.
 *
 * The balance report needs every row ever written, not a window of them: a
 * month's opening balance is the sum of everything that happened before it,
 * and a ledger cut at the start of the window would open every card at zero.
 *
 * Paged, because PostgREST stops at a thousand rows and says nothing about
 * it — and a silently short ledger is a silently wrong balance.
 */
export function useManagementLeaveLedgerAll() {
  const supabase = useMemo(() => createClient(), []);
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useQuery({
    queryKey: ["management-leave-ledger", teamId, "all"] as const,
    enabled: Boolean(teamId),
    queryFn: async (): Promise<ManagementLeaveLedgerEntry[]> => {
      const all: ManagementLeaveLedgerEntry[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase
          .from("app_management_leave_ledger")
          .select("*")
          .eq("team_id", teamId as string)
          .order("happened_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, from + 999);
        if (error) throw error;
        const page = data ?? [];
        all.push(...page);
        if (page.length < 1000) break;
      }
      return all;
    },
  });
}

/**
 * Adds or removes days by hand, and says so in the ledger.
 *
 * The ledger row is written in the same call rather than left to a trigger,
 * because an adjustment with no note and no author is the one HR cannot
 * defend six months later. A negative `days` takes leave away.
 */
export function useAdjustManagementLeaveBalance() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (input: {
      employeeIds: string[];
      leave_type_id: string;
      year: number;
      days: number;
      note: string;
    }): Promise<void> => {
      if (!teamId) throw new Error("No active team");
      if (!input.employeeIds.length) throw new Error("Nobody selected");
      if (!input.days) throw new Error("Enter a number of days to add or take");

      const existing = await readBalances(
        supabase,
        teamId,
        input.year,
        input.employeeIds,
      );
      const now = new Date().toISOString();
      const rows = input.employeeIds.map((employee_id) => {
        const prev = existing.get(`${employee_id}|${input.leave_type_id}`);
        return {
          employee_id,
          leave_type_id: input.leave_type_id,
          year: input.year,
          team_id: teamId,
          allotted: Number(prev?.allotted ?? 0),
          carried_in: Number(prev?.carried_in ?? 0),
          used: Number(prev?.used ?? 0),
          adjusted: Number(prev?.adjusted ?? 0) + input.days,
          updated_at: now,
        };
      });
      const { error } = await supabase
        .from("app_management_leave_balances")
        .upsert(rows, { onConflict: "employee_id,leave_type_id,year" });
      if (error) throw error;

      const {
        data: { user },
      } = await supabase.auth.getUser();
      const { error: ledErr } = await supabase
        .from("app_management_leave_ledger")
        .insert(
          input.employeeIds.map((employee_id) => ({
            team_id: teamId,
            employee_id,
            leave_type_id: input.leave_type_id,
            year: input.year,
            days: input.days,
            kind: "adjustment" satisfies LeaveLedgerKind,
            note: input.note,
            actor_id: user?.id ?? null,
          })),
        );
      if (ledErr) throw ledErr;
    },
    onSuccess: () => invalidateLeave(queryClient, teamId),
  });
}

/**
 * Rolls unused days into the next year.
 *
 * Only types with `carry_forward` move, capped at `carry_max` — Earned Leave
 * is owed money and carries; Casual and Sick lapse on 31 December. What the
 * cap refuses is written to the ledger as a `lapse` rather than dropped
 * quietly, because "where did my four days go" deserves an answer.
 *
 * Re-runnable: next year's `carried_in` is *set*, not added to, so running it
 * twice on the same year cannot double anybody's opening balance.
 */
export function useCarryForwardLeave() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (input: {
      fromYear: number;
      rows: CarryForwardPreviewRow[];
    }): Promise<number> => {
      if (!teamId) throw new Error("No active team");
      if (!input.rows.length) return 0;
      const toYear = input.fromYear + 1;

      const existing = await readBalances(
        supabase,
        teamId,
        toYear,
        [...new Set(input.rows.map((r) => r.employee_id))],
      );
      const now = new Date().toISOString();
      const { error } = await supabase
        .from("app_management_leave_balances")
        .upsert(
          input.rows.map((r) => {
            const prev = existing.get(`${r.employee_id}|${r.leave_type_id}`);
            return {
              employee_id: r.employee_id,
              leave_type_id: r.leave_type_id,
              year: toYear,
              team_id: teamId,
              allotted: Number(prev?.allotted ?? 0),
              carried_in: r.carried,
              used: Number(prev?.used ?? 0),
              adjusted: Number(prev?.adjusted ?? 0),
              updated_at: now,
            };
          }),
          { onConflict: "employee_id,leave_type_id,year" },
        );
      if (error) throw error;

      const {
        data: { user },
      } = await supabase.auth.getUser();
      const entries = input.rows.flatMap((r) => {
        const base = {
          team_id: teamId,
          employee_id: r.employee_id,
          leave_type_id: r.leave_type_id,
          actor_id: user?.id ?? null,
        };
        const out = [];
        if (r.carried > 0) {
          out.push({
            ...base,
            year: toYear,
            days: r.carried,
            kind: "carry-forward" satisfies LeaveLedgerKind,
            note: `Carried forward from ${input.fromYear}`,
          });
        }
        if (r.lapsed > 0) {
          out.push({
            ...base,
            year: input.fromYear,
            days: -r.lapsed,
            kind: "lapse" satisfies LeaveLedgerKind,
            note: `Over the carry-forward limit at the end of ${input.fromYear}`,
          });
        }
        return out;
      });
      if (entries.length) {
        const { error: ledErr } = await supabase
          .from("app_management_leave_ledger")
          .insert(entries);
        if (ledErr) throw ledErr;
      }
      return input.rows.length;
    },
    onSuccess: () => invalidateLeave(queryClient, teamId),
  });
}
