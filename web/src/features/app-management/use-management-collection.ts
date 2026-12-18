"use client";

import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useActiveTeam } from "@/features/teams/use-teams";
import type { Database } from "@/types/database";

type Tables = Database["public"]["Tables"];

/** Every table this module owns, and nothing else. */
export type ManagementTable = Extract<keyof Tables, `app_management_${string}`>;

type Row<N extends ManagementTable> = Tables[N]["Row"];
type Insert<N extends ManagementTable> = Tables[N]["Insert"];
type Update<N extends ManagementTable> = Tables[N]["Update"];

/** `team_id` is supplied by the hook, so callers never pass it. */
type NewOf<N extends ManagementTable> = Omit<Insert<N>, "team_id">;

type Order = { column: string; ascending?: boolean };

/**
 * The slice of PostgREST's builder this factory uses.
 *
 * supabase-js resolves column names against a *literal* table name; handed a
 * generic one it cannot prove that "team_id" is a column of it and rejects
 * every filter. Describing the chain once, and casting at this single
 * boundary, keeps the generated typing where it earns its keep: the Row,
 * Insert and Update types each hook hands back to its callers.
 */
type QueryResult<T> = { data: T | null; error: { message: string } | null };

interface Chain extends PromiseLike<QueryResult<unknown[]>> {
  select(columns: string): Chain;
  insert(values: unknown): Chain;
  update(values: unknown): Chain;
  delete(): Chain;
  eq(column: string, value: string): Chain;
  order(column: string, options: { ascending: boolean }): Chain;
  single(): PromiseLike<QueryResult<unknown>>;
  maybeSingle(): PromiseLike<QueryResult<unknown>>;
}

export type CollectionOptions = {
  /** The react-query key prefix. Keep it stable: other hooks invalidate it. */
  key: string;
  /** Applied in order. Without one the database decides, which is no order. */
  order?: Order[];
  /**
   * Keys to invalidate alongside this one after a write, as prefixes.
   * Use it where a row is denormalised into another list (a department name
   * sitting inside the employee list, say).
   */
  alsoInvalidate?: string[];
};

/**
 * Builds the four hooks a plain team-scoped table needs.
 *
 * Twenty-four tables with the same four operations is two thousand lines of
 * identical code written by hand, and twenty-four chances to forget the
 * `.eq("team_id", …)` that keeps one team's payroll out of another's list.
 * Writing it once means the scoping, the key shape and the zero-row check are
 * identical everywhere, and a fix lands in all of them at once.
 *
 * Tables with real behaviour — punches, attendance, payroll runs — get their
 * own hand-written hooks instead. This is for the reference data behind them.
 */
export function managementCollection<N extends ManagementTable>(
  table: N,
  options: CollectionOptions,
) {
  const listKey = (teamId: string | undefined) =>
    [options.key, teamId] as const;

  const chain = (client: ReturnType<typeof createClient>): Chain =>
    client.from(table) as unknown as Chain;

  /** Lists the active team's rows. Idle while no team is selected. */
  function useList() {
    const supabase = useMemo(() => createClient(), []);
    const { data: activeTeam } = useActiveTeam();
    const teamId = activeTeam?.id;
    return useQuery({
      queryKey: listKey(teamId),
      enabled: Boolean(teamId),
      queryFn: async (): Promise<Row<N>[]> => {
        let q = chain(supabase)
          .select("*")
          .eq("team_id", teamId as string);
        for (const o of options.order ?? []) {
          q = q.order(o.column, { ascending: o.ascending ?? true });
        }
        const { data, error } = await q;
        if (error) throw error;
        return (data ?? []) as Row<N>[];
      },
    });
  }

  function useInvalidate() {
    const queryClient = useQueryClient();
    const { data: activeTeam } = useActiveTeam();
    const teamId = activeTeam?.id;
    return () => {
      for (const k of options.alsoInvalidate ?? []) {
        void queryClient.invalidateQueries({ queryKey: [k, teamId] });
      }
      return queryClient.invalidateQueries({ queryKey: listKey(teamId) });
    };
  }

  /** Inserts a row and returns it, so a caller mid-gesture gets the new id. */
  function useCreate() {
    const supabase = useMemo(() => createClient(), []);
    const { data: activeTeam } = useActiveTeam();
    const teamId = activeTeam?.id;
    const invalidate = useInvalidate();
    return useMutation({
      mutationFn: async (input: NewOf<N>): Promise<Row<N>> => {
        if (!teamId) throw new Error("No active team");
        const { data, error } = await chain(supabase)
          .insert({ ...input, team_id: teamId })
          .select("*")
          .single();
        if (error) throw error;
        return data as Row<N>;
      },
      onSuccess: invalidate,
    });
  }

  /**
   * Patches one row by id.
   *
   * The zero-row check is the point: PostgREST calls an update that RLS
   * refused a success with no rows, so without it a blocked write looks like
   * it worked and the UI shows the old value back as if it were the new one.
   */
  function useUpdate() {
    const supabase = useMemo(() => createClient(), []);
    const invalidate = useInvalidate();
    return useMutation({
      mutationFn: async (input: {
        id: string;
        patch: Update<N>;
      }): Promise<void> => {
        const { data, error } = await chain(supabase)
          .update(input.patch)
          .eq("id", input.id)
          .select("id")
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error("That record could not be updated.");
      },
      onSuccess: invalidate,
    });
  }

  /** Deletes one row by id. */
  function useRemove() {
    const supabase = useMemo(() => createClient(), []);
    const invalidate = useInvalidate();
    return useMutation({
      mutationFn: async (id: string): Promise<void> => {
        const { error } = await chain(supabase).delete().eq("id", id);
        if (error) throw error;
      },
      onSuccess: invalidate,
    });
  }

  return { table, listKey, useList, useCreate, useUpdate, useRemove };
}
