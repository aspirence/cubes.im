"use client";

import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useActiveTeam } from "@/features/teams/use-teams";
import { managementCollection } from "./use-management-collection";
import type { ManagementEnrollmentWithRefs } from "./types";

/**
 * The readers themselves: serial, address, mode, and when each last spoke.
 *
 * Ordered by name because that is what the wall label says; status is a
 * column, not a sort, so a device going offline does not make the list
 * reshuffle under the hand of whoever is reading it.
 */
export const managementDevices = managementCollection(
  "app_management_devices",
  {
    key: "management-devices",
    order: [{ column: "name" }],
    alsoInvalidate: ["management-enrollments", "management-punches"],
  },
);

export const useManagementDevices = managementDevices.useList;
export const useCreateManagementDevice = managementDevices.useCreate;
export const useUpdateManagementDevice = managementDevices.useUpdate;
export const useDeleteManagementDevice = managementDevices.useRemove;

const enrollmentsKey = (teamId: string | undefined) =>
  ["management-enrollments", teamId] as const;

/**
 * Who is enrolled on which reader, with both sides named.
 *
 * This table is the only thing that turns a punch into a person: a reader
 * sends an enroll id, not a name. Which is why `(device_id, enroll_id)` is
 * unique in the database — two people sharing one id on one device would
 * quietly post one person's attendance to the other's record, and no screen
 * here would show anything wrong.
 */
export function useManagementEnrollments() {
  const supabase = useMemo(() => createClient(), []);
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useQuery({
    queryKey: enrollmentsKey(teamId),
    enabled: Boolean(teamId),
    queryFn: async (): Promise<ManagementEnrollmentWithRefs[]> => {
      const { data, error } = await supabase
        .from("app_management_enrollments")
        .select(
          `*,
           employee:app_management_employees!app_management_enrollments_employee_fk ( id, name, emp_code ),
           device:app_management_devices!app_management_enrollments_device_fk ( id, name, serial )`,
        )
        .eq("team_id", teamId as string)
        .order("enroll_id", { ascending: true });
      if (error) throw error;
      return (data ?? []) as unknown as ManagementEnrollmentWithRefs[];
    },
  });
}

const enrollments = managementCollection("app_management_enrollments", {
  key: "management-enrollments",
  order: [{ column: "enroll_id" }],
  alsoInvalidate: ["management-devices"],
});

export const useUpdateManagementEnrollment = enrollments.useUpdate;
export const useDeleteManagementEnrollment = enrollments.useRemove;

/**
 * Enrolls one person on one reader.
 *
 * Takes the duplicate-id failure and says what actually went wrong, because
 * the database's own message — a unique violation on an index name — tells
 * whoever is at the desk nothing about the person already holding that id.
 */
export function useCreateManagementEnrollment() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (input: {
      device_id: string;
      employee_id: string;
      /** Text, not a number: readers send ids like "0001" and the zeros count. */
      enroll_id: string;
      card?: string;
      note?: string;
    }) => {
      if (!teamId) throw new Error("No active team");
      const { data, error } = await supabase
        .from("app_management_enrollments")
        .insert({ ...input, team_id: teamId })
        .select("*")
        .single();
      if (error) {
        if (error.code === "23505") {
          throw new Error(
            `Enroll id ${input.enroll_id} is already used on this device. Pick another, or clear the existing enrollment first.`,
          );
        }
        throw error;
      }
      return data;
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: enrollmentsKey(teamId) }),
  });
}

/**
 * Assigns ids to several people on one device in a single pass.
 *
 * The ids continue from the highest already on that device rather than
 * starting at one, so a second import does not collide with the first. The
 * insert is one statement: a partial bulk enrollment is worse than none,
 * because the half that landed is indistinguishable from a deliberate one.
 */
export function useBulkEnrollManagementEmployees() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (input: {
      deviceId: string;
      employeeIds: string[];
    }): Promise<number> => {
      if (!teamId) throw new Error("No active team");
      if (input.employeeIds.length === 0) return 0;

      const { data: existing, error: readError } = await supabase
        .from("app_management_enrollments")
        .select("employee_id, enroll_id")
        .eq("team_id", teamId)
        .eq("device_id", input.deviceId);
      if (readError) throw readError;

      const taken = new Set((existing ?? []).map((r) => r.employee_id));

      // Ids are text because readers send them that way, so "highest" means
      // the highest of the ones that read as numbers. A device holding a
      // non-numeric id ("TEMP") contributes nothing rather than NaN, which
      // would otherwise poison the whole maximum and restart numbering at 1
      // on top of ids already in use.
      const digits = (existing ?? [])
        .map((r) => Number(r.enroll_id))
        .filter((n) => Number.isFinite(n));
      const highest = digits.length > 0 ? Math.max(...digits) : 0;

      // Width is carried from the existing ids so a device numbered 0001..0009
      // keeps getting 0010 rather than a bare 10, which some readers treat as
      // a different user altogether.
      const width = (existing ?? []).reduce(
        (w, r) => Math.max(w, r.enroll_id.trim().length),
        0,
      );
      const format = (n: number) => String(n).padStart(width, "0");

      const rows = input.employeeIds
        .filter((id) => !taken.has(id))
        .map((employee_id, i) => ({
          team_id: teamId,
          device_id: input.deviceId,
          employee_id,
          enroll_id: format(highest + 1 + i),
        }));
      if (rows.length === 0) return 0;

      const { error } = await supabase
        .from("app_management_enrollments")
        .insert(rows);
      if (error) throw error;
      return rows.length;
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: enrollmentsKey(teamId) }),
  });
}

/**
 * Records that a device was reached, and when.
 *
 * Sync itself belongs to whatever talks to the hardware; this is the part the
 * UI owns — stamping `last_sync_at` so the Devices page can show a reader that
 * has gone quiet, which is the failure that otherwise goes unnoticed for days
 * because missing punches look exactly like nobody coming to work.
 */
export function useMarkManagementDeviceSynced() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (input: {
      id: string;
      status?: string;
    }): Promise<void> => {
      const { data, error } = await supabase
        .from("app_management_devices")
        .update({
          last_sync_at: new Date().toISOString(),
          ...(input.status ? { status: input.status } : {}),
        })
        .eq("id", input.id)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("That device could not be updated.");
    },
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ["management-devices", teamId],
      }),
  });
}
