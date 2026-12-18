"use client";

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { managementCollection } from "./use-management-collection";

/**
 * Header ka module-wide branch, is screen ki apni list me se.
 *
 * URL me branch ka naam jaata hai, id nahi — link aadmi padhta aur bhejta
 * hai, aur "…&branch=Head Office" padha ja sakta hai jabki ek uuid nahi.
 * Par har screen ka filter id par chalta hai, isliye tarjuma yahan ek hi
 * jagah hota hai; do screen apna apna matching likhte to ek din do alag
 * jawab dete.
 *
 * Naam na milne par null — adhoora match karke galat branch dikhane se
 * behtar hai poora dikhana.
 */
export function useScopedBranchId(
  branches: { id: string; name: string }[] | undefined,
): string | null {
  const searchParams = useSearchParams();
  const name = searchParams.get("branch");
  return useMemo(() => {
    if (!name) return null;
    const want = name.trim().toLowerCase();
    return (
      (branches ?? []).find((b) => b.name.trim().toLowerCase() === want)?.id ??
      null
    );
  }, [branches, name]);
}

/**
 * The org chart's reference data: the lists everything else points at.
 *
 * All four are plain team-scoped lookups, so they come straight from the
 * factory. `alsoInvalidate` names the employee list because an employee row
 * carries its branch, department and shift inline — rename a department and
 * the employee table would otherwise keep showing the old name until a
 * refetch nobody triggers.
 */

/** Physical locations. One branch is the master; see `is_master`. */
export const managementBranches = managementCollection(
  "app_management_branches",
  {
    key: "management-branches",
    order: [{ column: "is_master", ascending: false }, { column: "name" }],
    alsoInvalidate: ["management-employees", "management-devices"],
  },
);

export const managementDepartments = managementCollection(
  "app_management_departments",
  {
    key: "management-departments",
    order: [{ column: "name" }],
    alsoInvalidate: ["management-employees", "management-designations"],
  },
);

/** Job titles, each optionally under a department. */
export const managementDesignations = managementCollection(
  "app_management_designations",
  {
    key: "management-designations",
    order: [{ column: "level" }, { column: "name" }],
    alsoInvalidate: ["management-employees"],
  },
);

/**
 * Working-hour patterns.
 *
 * Ordered by start time rather than name: a shift list reads as a day when
 * the morning shift comes first, and as noise when "Night" sorts above
 * "Morning".
 */
export const managementShifts = managementCollection("app_management_shifts", {
  key: "management-shifts",
  order: [{ column: "start_time" }, { column: "name" }],
  alsoInvalidate: ["management-employees", "management-attendance"],
});

export const useManagementBranches = managementBranches.useList;
export const useCreateManagementBranch = managementBranches.useCreate;
export const useUpdateManagementBranch = managementBranches.useUpdate;
export const useDeleteManagementBranch = managementBranches.useRemove;

export const useManagementDepartments = managementDepartments.useList;
export const useCreateManagementDepartment = managementDepartments.useCreate;
export const useUpdateManagementDepartment = managementDepartments.useUpdate;
export const useDeleteManagementDepartment = managementDepartments.useRemove;

export const useManagementDesignations = managementDesignations.useList;
export const useCreateManagementDesignation = managementDesignations.useCreate;
export const useUpdateManagementDesignation = managementDesignations.useUpdate;
export const useDeleteManagementDesignation = managementDesignations.useRemove;

export const useManagementShifts = managementShifts.useList;
export const useCreateManagementShift = managementShifts.useCreate;
export const useUpdateManagementShift = managementShifts.useUpdate;
export const useDeleteManagementShift = managementShifts.useRemove;
