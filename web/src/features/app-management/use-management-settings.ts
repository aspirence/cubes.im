"use client";

import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useActiveTeam } from "@/features/teams/use-teams";
import type { ManagementSettings } from "./types";

const settingsKey = (teamId: string | undefined) =>
  ["management-settings", teamId] as const;

/**
 * The team's one settings row, or null when it has never been saved.
 *
 * Null is a real answer, not an error: a team that has just installed the app
 * has no row yet, and the Settings page shows its defaults rather than a
 * spinner that never resolves. Every reader therefore has to cope with null,
 * which is why `managementSetting()` exists below.
 */
export function useManagementSettings() {
  const supabase = useMemo(() => createClient(), []);
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useQuery({
    queryKey: settingsKey(teamId),
    enabled: Boolean(teamId),
    queryFn: async (): Promise<ManagementSettings | null> => {
      const { data, error } = await supabase
        .from("app_management_settings")
        .select("*")
        .eq("team_id", teamId as string)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

/**
 * Saves part of the settings row, creating it on first save.
 *
 * An upsert rather than an update because the first save is the common one,
 * and because two admins opening Settings at once would otherwise race to
 * insert the same primary key and one of them would see a conflict error for
 * doing nothing wrong.
 */
export function useSaveManagementSettings() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (
      patch: Partial<Omit<ManagementSettings, "team_id">>,
    ): Promise<ManagementSettings> => {
      if (!teamId) throw new Error("No active team");
      const { data, error } = await supabase
        .from("app_management_settings")
        .upsert({ ...patch, team_id: teamId }, { onConflict: "team_id" })
        .select("*")
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      // Attendance is derived from the grace and half-day rules kept here,
      // so a settings change rewrites every day the grid is showing.
      void queryClient.invalidateQueries({
        queryKey: ["management-attendance", teamId],
      });
      return queryClient.invalidateQueries({ queryKey: settingsKey(teamId) });
    },
  });
}

/** The fallbacks a team sees before it has saved Settings even once. */
export const MANAGEMENT_SETTING_DEFAULTS = {
  late_grace_mins: 15,
  half_day_after_mins: 240,
  full_day_mins: 480,
  standard_shift_hours: 8,
  duplicate_window_secs: 60,
  week_off_day: 0,
  basic_pct: 50,
  hra_pct: 40,
  pf_pct: 12,
  pf_wage_ceiling: 15000,
  pt_amount: 200,
  pt_exempt_below: 15000,
} as const;

/**
 * Reads one setting, falling back to its default.
 *
 * Callers that reach into a possibly-null row for a possibly-null column
 * write the same two-step fallback over and over, and the day one of them
 * writes `?? 0` instead of `?? 15` the grace period silently becomes none.
 */
export function managementSetting<K extends keyof typeof MANAGEMENT_SETTING_DEFAULTS>(
  settings: ManagementSettings | null | undefined,
  key: K,
): number {
  const value = settings?.[key];
  return typeof value === "number" ? value : MANAGEMENT_SETTING_DEFAULTS[key];
}
