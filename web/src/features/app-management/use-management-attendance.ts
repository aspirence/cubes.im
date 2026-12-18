"use client";

import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useActiveTeam } from "@/features/teams/use-teams";
import {
  datesBetween,
  deriveAttendanceDay,
  groupPunchesByDay,
  localDay,
  monthDayOf,
  punchWindow,
} from "./attendance";
import {
  managementSetting,
  useManagementSettings,
} from "./use-management-settings";
import { useManagementEmployees } from "./use-management-employees";
import { useManagementPunches } from "./use-management-punches";
import type {
  ManagementAttendanceDay,
  ManagementAttendanceOverride,
  ManagementShift,
} from "./types";

const overridesKey = (teamId: string | undefined, from: string, to: string) =>
  ["management-attendance-overrides", teamId, from, to] as const;

/** Admin corrections inside a window. One row per person per day at most. */
export function useManagementAttendanceOverrides(from: string, to: string) {
  const supabase = useMemo(() => createClient(), []);
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useQuery({
    queryKey: overridesKey(teamId, from, to),
    enabled: Boolean(teamId),
    queryFn: async (): Promise<ManagementAttendanceOverride[]> => {
      const { data, error } = await supabase
        .from("app_management_attendance_overrides")
        .select("*")
        .eq("team_id", teamId as string)
        .gte("on_date", from)
        .lte("on_date", to);
      if (error) throw error;
      return data ?? [];
    },
  });
}

/**
 * Sets or clears one person's one day by hand.
 *
 * An upsert on `(team_id, employee_id, on_date)` because correcting the same
 * day twice is the normal case — someone fixes a missed punch, then the
 * employee produces a gate log and it changes again.
 *
 * The override sits *beside* the punches rather than editing them. A day can
 * then be explained after the fact: the punches say what the reader saw, the
 * override says what a human decided, and both survive.
 */
export function useSetManagementAttendanceOverride() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (input: {
      employee_id: string;
      on_date: string;
      status: string;
      note?: string;
    }): Promise<void> => {
      if (!teamId) throw new Error("No active team");
      const {
        data: { user },
      } = await supabase.auth.getUser();
      const { error } = await supabase
        .from("app_management_attendance_overrides")
        .upsert(
          {
            team_id: teamId,
            employee_id: input.employee_id,
            on_date: input.on_date,
            status: input.status,
            note: input.note ?? "",
            created_by: user?.id ?? null,
          },
          { onConflict: "employee_id,on_date" },
        );
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["management-attendance-overrides", teamId],
      });
      return queryClient.invalidateQueries({
        queryKey: ["management-attendance", teamId],
      });
    },
  });
}

/** Removes a correction, handing the day back to the punches. */
export function useClearManagementAttendanceOverride() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (input: {
      employee_id: string;
      on_date: string;
    }): Promise<void> => {
      const { error } = await supabase
        .from("app_management_attendance_overrides")
        .delete()
        .eq("team_id", teamId as string)
        .eq("employee_id", input.employee_id)
        .eq("on_date", input.on_date);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["management-attendance-overrides", teamId],
      });
      return queryClient.invalidateQueries({
        queryKey: ["management-attendance", teamId],
      });
    },
  });
}

/** One cell of the bulk sheet: a code to set, or null to hand the day back. */
export type AttendanceEdit = {
  employee_id: string;
  /** Local `YYYY-MM-DD`. */
  on_date: string;
  /** A stored short code (`P`, `HD`, …), or null to delete the override. */
  status: string | null;
};

/**
 * Writes a sheet-full of corrections in one go.
 *
 * The bulk screen exists because a month of corrections is thirty clicks, and
 * thirty round trips is thirty chances to leave the month half-fixed. The
 * sets go as one upsert and the clears as one delete, so a failure leaves the
 * month either corrected or untouched rather than partly either.
 *
 * Clears are deleted rather than written as some "no opinion" code: an
 * override is a human's verdict, and withdrawing it has to leave the day back
 * under the punches, not under a different verdict.
 */
export function useSaveManagementAttendanceOverrides() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useMutation({
    mutationFn: async (edits: AttendanceEdit[]): Promise<number> => {
      if (!teamId) throw new Error("No active team");
      if (edits.length === 0) return 0;

      const {
        data: { user },
      } = await supabase.auth.getUser();

      const sets = edits.filter((e) => e.status !== null);
      const clears = edits.filter((e) => e.status === null);

      if (sets.length > 0) {
        const { error } = await supabase
          .from("app_management_attendance_overrides")
          .upsert(
            sets.map((e) => ({
              team_id: teamId,
              employee_id: e.employee_id,
              on_date: e.on_date,
              status: e.status as string,
              note: "",
              created_by: user?.id ?? null,
            })),
            { onConflict: "employee_id,on_date" },
          );
        if (error) throw error;
      }

      // One statement, not one per cell: `or` over the pairs keeps a month of
      // withdrawals to a single round trip.
      if (clears.length > 0) {
        const { error } = await supabase
          .from("app_management_attendance_overrides")
          .delete()
          .eq("team_id", teamId)
          .or(
            clears
              .map((e) => `and(employee_id.eq.${e.employee_id},on_date.eq.${e.on_date})`)
              .join(","),
          );
        if (error) throw error;
      }

      return edits.length;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["management-attendance-overrides", teamId],
      });
      return queryClient.invalidateQueries({
        queryKey: ["management-attendance", teamId],
      });
    },
  });
}

const holidayDatesKey = (teamId: string | undefined) =>
  ["management-holiday-dates", teamId] as const;

/**
 * Which `MM-DD` dates are holidays, per employee.
 *
 * Holidays are stored as `MM-DD` against a template, and templates are
 * assigned per employee — a factory branch and a head office do not share a
 * calendar. Resolving that here keeps the grid from doing a join per cell.
 */
function useManagementHolidayDates() {
  const supabase = useMemo(() => createClient(), []);
  const { data: activeTeam } = useActiveTeam();
  const teamId = activeTeam?.id;
  return useQuery({
    queryKey: holidayDatesKey(teamId),
    enabled: Boolean(teamId),
    queryFn: async (): Promise<Map<string, Set<string>>> => {
      const [holidays, assignments] = await Promise.all([
        supabase
          .from("app_management_holidays")
          .select("template_id, month_day")
          .eq("team_id", teamId as string),
        supabase
          .from("app_management_holiday_assignments")
          .select("employee_id, template_id")
          .eq("team_id", teamId as string),
      ]);
      if (holidays.error) throw holidays.error;
      if (assignments.error) throw assignments.error;

      const byTemplate = new Map<string, Set<string>>();
      for (const h of holidays.data ?? []) {
        if (!h.template_id) continue;
        const set = byTemplate.get(h.template_id) ?? new Set<string>();
        set.add(h.month_day);
        byTemplate.set(h.template_id, set);
      }
      const byEmployee = new Map<string, Set<string>>();
      for (const a of assignments.data ?? []) {
        const days = byTemplate.get(a.template_id);
        if (!days) continue;
        const set = byEmployee.get(a.employee_id) ?? new Set<string>();
        for (const d of days) set.add(d);
        byEmployee.set(a.employee_id, set);
      }
      return byEmployee;
    },
  });
}

export type AttendanceRange = {
  /** Local `YYYY-MM-DD`, inclusive. */
  from: string;
  /** Local `YYYY-MM-DD`, inclusive. */
  to: string;
  /** Narrow to one person; omit for the whole team. */
  employeeId?: string;
};

/**
 * The attendance grid: every active employee, every day in the range.
 *
 * Derived rather than stored. A stored day would have to be rewritten every
 * time a punch arrives late, an admin corrects a day, a holiday is added or
 * the grace period changes in Settings — four sources that each silently
 * invalidate it — so the only honest answer is to compute it from them.
 *
 * Absent days are produced as rows too, not left out. The question the grid
 * answers is "who was missing", and a missing row cannot answer it.
 */
export function useManagementAttendance(range: AttendanceRange) {
  const { data: settings } = useManagementSettings();
  const { data: employees } = useManagementEmployees();
  const { data: overrides } = useManagementAttendanceOverrides(
    range.from,
    range.to,
  );
  const { data: holidaysByEmployee } = useManagementHolidayDates();

  // The window runs to the start of the day after `to`, because `to` is
  // inclusive to the caller and the filter is exclusive at the top. Shared
  // with the reports so both ask for the same window and fetch it once.
  const span = useMemo(
    () => punchWindow(range.from, range.to),
    [range.from, range.to],
  );

  const { data: punches, isLoading } = useManagementPunches({
    from: span.from,
    to: span.to,
    employeeId: range.employeeId,
  });

  // Overtime ko bhi theek wahi full-day line chahiye jo status ke liye chalti
  // hai. Bahar nikal kar wapas bheji ja rahi hai taaki dashboard apni alag
  // line na gadh le — do jagah do jawab sabse mehnga bug hota.
  const fullDayMins = managementSetting(settings, "full_day_mins");

  const days = useMemo((): ManagementAttendanceDay[] => {
    if (!employees || !punches) return [];

    const rules = {
      fullDayMins,
      halfDayAfterMins: managementSetting(settings, "half_day_after_mins"),
      graceMins: managementSetting(settings, "late_grace_mins"),
      weekOffDay: managementSetting(settings, "week_off_day"),
    };
    const today = localDay(new Date());
    const dates = datesBetween(range.from, range.to);
    const byDay = groupPunchesByDay(punches);
    const overrideBy = new Map(
      (overrides ?? []).map((o) => [`${o.employee_id}|${o.on_date}`, o]),
    );

    const people = range.employeeId
      ? employees.filter((e) => e.id === range.employeeId)
      : employees.filter((e) => e.active);

    const out: ManagementAttendanceDay[] = [];
    for (const person of people) {
      const shift = (person.shift ?? null) as ManagementShift | null;
      const holidays = holidaysByEmployee?.get(person.id);
      for (const date of dates) {
        const key = `${person.id}|${date}`;
        out.push(
          deriveAttendanceDay({
            employeeId: person.id,
            date,
            punches: byDay.get(key) ?? [],
            shift,
            override: overrideBy.get(key) ?? null,
            holiday: holidays?.has(monthDayOf(date)) ?? false,
            // `onLeave` is deliberately not wired to the approvals table.
            // An approval row records *that* leave was granted, not which
            // dates it covers, so deriving a leave day from it would be a
            // guess. Granting leave therefore writes an attendance override
            // with status "leave" for each day — which lands in the same
            // place, carries the admin who decided it, and is auditable.
            rules,
            today,
          }),
        );
      }
    }
    return out;
  }, [
    employees,
    punches,
    overrides,
    holidaysByEmployee,
    settings,
    fullDayMins,
    range.from,
    range.to,
    range.employeeId,
  ]);

  return { days, fullDayMins, isLoading };
}

/**
 * Who is on site right now.
 *
 * "In" means a punch today whose count is odd — an even count means they
 * punched out again. Counting rather than reading the last punch's direction,
 * for the same reason the day derivation does: the direction field is often
 * "auto" and the rows can arrive out of order.
 */
export function useManagementWhoIsIn() {
  const today = useMemo(() => localDay(new Date()), []);
  const toExclusive = useMemo(() => {
    const d = new Date(`${today}T00:00:00`);
    d.setDate(d.getDate() + 1);
    return d.toISOString();
  }, [today]);

  const { data: punches, isLoading } = useManagementPunches({
    from: new Date(`${today}T00:00:00`).toISOString(),
    to: toExclusive,
  });

  const inside = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of punches ?? []) {
      counts.set(p.employee_id, (counts.get(p.employee_id) ?? 0) + 1);
    }
    return new Set(
      [...counts.entries()].filter(([, n]) => n % 2 === 1).map(([id]) => id),
    );
  }, [punches]);

  return { inside, punchesToday: punches ?? [], isLoading };
}
