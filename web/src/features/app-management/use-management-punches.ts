"use client";

import { useEffect, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useActiveTeam } from "@/features/teams/use-teams";
import type { ManagementPunchWithRefs, PunchDirection } from "./types";

/**
 * PostgREST stops at 1000 rows and says nothing about it — no error, no flag,
 * just a shorter list. A month of punches for forty people is several thousand
 * rows, so a single request would quietly drop the oldest days and the
 * attendance grid would show people as absent who were there.
 */
const PAGE_SIZE = 1000;

export type PunchFilter = {
  /** Inclusive lower bound, ISO. */
  from: string;
  /** Exclusive upper bound, ISO. */
  to: string;
  employeeId?: string;
  deviceId?: string;
};

const punchesKey = (teamId: string | undefined, filter: PunchFilter) =>
  [
    "management-punches",
    teamId,
    filter.from,
    filter.to,
    filter.employeeId ?? null,
    filter.deviceId ?? null,
  ] as const;

const SELECT = `*,
   employee:app_management_employees!app_management_punches_employee_fk ( id, name, emp_code ),
   device:app_management_devices!app_management_punches_device_fk ( id, name )`;

/**
 * Punches in a window, newest first, with the person and reader resolved.
 *
 * Paged to the end rather than capped, for the reason above. Ordered by
 * `punched_at` with `id` as the tiebreaker, because two readers can stamp the
 * same second and an unstable order across page boundaries would repeat one
 * row and lose another.
 */
export function useManagementPunches(filter: PunchFilter) {
  const supabase = useMemo(() => createClient(), []);
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useQuery({
    queryKey: punchesKey(teamId, filter),
    enabled: Boolean(teamId),
    queryFn: async (): Promise<ManagementPunchWithRefs[]> => {
      const all: ManagementPunchWithRefs[] = [];
      for (let from = 0; ; from += PAGE_SIZE) {
        let q = supabase
          .from("app_management_punches")
          .select(SELECT)
          .eq("team_id", teamId as string)
          .gte("punched_at", filter.from)
          .lt("punched_at", filter.to);
        if (filter.employeeId) q = q.eq("employee_id", filter.employeeId);
        if (filter.deviceId) q = q.eq("device_id", filter.deviceId);
        const { data, error } = await q
          .order("punched_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        const page = (data ?? []) as unknown as ManagementPunchWithRefs[];
        all.push(...page);
        if (page.length < PAGE_SIZE) break;
      }
      return all;
    },
  });
}

/**
 * Records a punch by hand.
 *
 * `source` is fixed to "manual" and cannot be passed in: a hand-entered row
 * that claims to have come from a device is the one thing that makes an
 * attendance record unauditable, and the Punch Log marks manual rows so a
 * disputed day can be traced back to whoever typed it.
 *
 * The duplicate check is the team's `duplicate_window_secs`, applied here
 * because the database does not enforce it — a reader that fires twice on one
 * finger is normal, and two rows a second apart would read as a check-in and
 * an immediate check-out.
 */
export function useAddManagementPunch() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (input: {
      employee_id: string;
      punched_at: string;
      direction?: PunchDirection;
      method?: string;
      device_id?: string | null;
      /** Seconds; pass the team's setting. 0 skips the check. */
      duplicateWindowSecs?: number;
      /**
       * Only ever "manual" or "simulated" — a row typed by a person, or one
       * the punch log's simulator made. Neither may claim to be a device.
       */
      source?: "manual" | "simulated";
    }) => {
      if (!teamId) throw new Error("No active team");

      const window = input.duplicateWindowSecs ?? 0;
      if (window > 0) {
        const at = new Date(input.punched_at).getTime();
        const { data: near, error: nearError } = await supabase
          .from("app_management_punches")
          .select("id, punched_at")
          .eq("team_id", teamId)
          .eq("employee_id", input.employee_id)
          .gte("punched_at", new Date(at - window * 1000).toISOString())
          .lte("punched_at", new Date(at + window * 1000).toISOString())
          .limit(1);
        if (nearError) throw nearError;
        if ((near ?? []).length > 0) {
          throw new Error(
            `There is already a punch for this person within ${window} seconds of that time.`,
          );
        }
      }

      const {
        data: { user },
      } = await supabase.auth.getUser();
      const { data, error } = await supabase
        .from("app_management_punches")
        .insert({
          team_id: teamId,
          employee_id: input.employee_id,
          punched_at: input.punched_at,
          direction: input.direction ?? "auto",
          method: input.method ?? "manual",
          device_id: input.device_id ?? null,
          source: input.source ?? "manual",
          is_demo: input.source === "simulated",
          created_by: user?.id ?? null,
        })
        .select("*")
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      // A punch changes the day it falls in, so the grid has to recompute.
      void queryClient.invalidateQueries({
        queryKey: ["management-attendance", teamId],
      });
      return queryClient.invalidateQueries({
        queryKey: ["management-punches", teamId],
      });
    },
  });
}

/**
 * Removes a punch (team admins only, per RLS).
 *
 * Kept deliberately narrow and loud: a deleted punch is a changed salary, and
 * the caller is expected to confirm with the day's totals on screen first.
 */
export function useDeleteManagementPunch() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (id: string): Promise<void> => {
      const { error } = await supabase
        .from("app_management_punches")
        .delete()
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["management-attendance", teamId],
      });
      return queryClient.invalidateQueries({
        queryKey: ["management-punches", teamId],
      });
    },
  });
}

/**
 * Keeps the punch log live while someone is watching it.
 *
 * The dashboard's whole point is answering "who is in right now", and a feed
 * that needs a refresh to show the person who just walked through the door is
 * not answering it. Invalidates rather than appending the payload: the
 * realtime row arrives without its employee and device joins, and splicing a
 * half-filled row into the list shows a blank name for a second.
 */
export function useManagementPunchesRealtime(enabled = true) {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;

  useEffect(() => {
    if (!enabled || !teamId) return;
    const channel = supabase
      .channel(`management-punches:${teamId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "app_management_punches",
          filter: `team_id=eq.${teamId}`,
        },
        () => {
          void queryClient.invalidateQueries({
            queryKey: ["management-punches", teamId],
          });
          void queryClient.invalidateQueries({
            queryKey: ["management-attendance", teamId],
          });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [supabase, queryClient, teamId, enabled]);
}

/**
 * Team ke saare punch records mita deta hai.
 *
 * Device Settings par sirf isi liye hai ki demo data saaf kiya ja sake. Yeh
 * attendance, payroll aur har report ko badal deta hai, isliye screen pehle
 * ginti dikha kar poochhti hai.
 */
export function useClearManagementPunches() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (): Promise<void> => {
      if (!teamId) throw new Error("No active team");
      const { error } = await supabase
        .from("app_management_punches")
        .delete()
        .eq("team_id", teamId);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["management-attendance", teamId],
      });
      return queryClient.invalidateQueries({
        queryKey: ["management-punches", teamId],
      });
    },
  });
}
