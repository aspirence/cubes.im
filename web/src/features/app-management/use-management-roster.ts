"use client";

import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useActiveTeam } from "@/features/teams/use-teams";
import type { ManagementRoster } from "./types";

const rosterKey = (teamId: string | undefined, from: string, to: string) =>
  ["management-roster", teamId, from, to] as const;

/**
 * The roster rows inside a date window.
 *
 * Only the days somebody has decided something about come back — the table is
 * sparse on purpose (see the migration). Everything else is the employee's
 * standing shift, which the grid fills in itself.
 */
export function useManagementRoster(from: string, to: string) {
  const supabase = useMemo(() => createClient(), []);
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useQuery({
    queryKey: rosterKey(teamId, from, to),
    enabled: Boolean(teamId && from && to),
    queryFn: async (): Promise<ManagementRoster[]> => {
      const { data, error } = await supabase
        .from("app_management_roster")
        .select("*")
        .eq("team_id", teamId as string)
        .gte("on_date", from)
        .lte("on_date", to);
      if (error) throw error;
      return (data ?? []) as ManagementRoster[];
    },
  });
}

/** One cell of the roster: a person, a day, and what they are doing on it. */
export type RosterEdit = {
  employee_id: string;
  on_date: string;
  shift_id: string | null;
  week_off: boolean;
};

/**
 * Writes a batch of cells, and deletes the ones that went back to default.
 *
 * The grid collects edits and saves them together because that is how a
 * spreadsheet is used — a dozen cells, then Save. Clearing a cell deletes the
 * row rather than writing nulls into it: no row is what "this day follows the
 * standing assignment" means, and a row of nulls would mean "no shift today",
 * which is a different thing.
 */
export function useSaveManagementRoster() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (input: {
      upserts: RosterEdit[];
      /** Cells to return to the standing assignment. */
      clears: { employee_id: string; on_date: string }[];
    }): Promise<void> => {
      if (!teamId) throw new Error("No active team");

      if (input.upserts.length) {
        const { error } = await supabase
          .from("app_management_roster")
          .upsert(
            input.upserts.map((e) => ({
              ...e,
              team_id: teamId,
              updated_at: new Date().toISOString(),
            })),
            { onConflict: "employee_id,on_date" },
          );
        if (error) throw error;
      }

      for (const c of input.clears) {
        const { error } = await supabase
          .from("app_management_roster")
          .delete()
          .eq("team_id", teamId)
          .eq("employee_id", c.employee_id)
          .eq("on_date", c.on_date);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      // The grid is keyed by its window, and a save can land while a different
      // window is open, so every roster query is refetched rather than one.
      void queryClient.invalidateQueries({ queryKey: ["management-roster"] });
      // A day's shift decides that day's lateness and hours.
      return queryClient.invalidateQueries({
        queryKey: ["management-attendance", teamId],
      });
    },
  });
}
