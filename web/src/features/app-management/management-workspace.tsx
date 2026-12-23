"use client";

/**
 * Management — the workspace shell.
 *
 * `/apps/*` pages render full width with no secondary sidebar of the shell's
 * own (see section-nav.ts), so this module brings its own rail. The open
 * section rides in `?section=`, which makes every screen linkable — "look at
 * the punch log" is a message someone sends, and it should be a link.
 */

import { Suspense, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Alert, Drawer, Select, Spin, Tooltip } from "antd";
import { useIsTeamAdmin } from "@/features/apps-platform/use-installed-apps";
import { useActiveTeam } from "@/features/teams/use-teams";
import { useManagementBranches } from "./use-management-org";
import { useUIStore } from "@/store/ui-store";
import { MIcon, useManagementColors } from "./ui";
import { ManagementDashboard } from "./dashboard";
import { ManagementEmployeesScreen } from "./employees";
import {
  ManagementDepartmentsScreen,
  ManagementDesignationsScreen,
} from "./org-lists";
import { ManagementBranchesScreen } from "./branches";
import { ManagementAttendancePermissionScreen } from "./attendance-permission";
import { ManagementShiftsScreen } from "./shifts";
import { ManagementShiftAssignmentScreen } from "./shift-assignment";
import { ManagementRosterScreen } from "./roster";
import { ManagementLeaveTemplateScreen } from "./leave-templates";
import { ManagementAssignLeaveTemplateScreen } from "./leave-assignment";
import {
  ManagementAssignHolidayScreen,
  ManagementHolidayTemplateScreen,
} from "./holidays";
import { ManagementApprovalRequestsScreen } from "./approvals";
import { ManagementBulkAttendanceScreen } from "./bulk-attendance";
import {
  ManagementAssignPayrollGroupScreen,
  ManagementPayrollGroupScreen,
} from "./payroll-groups";
import {
  ManagementPayrollDetailsScreen,
  ManagementProcessPayrollScreen,
} from "./payroll-runs";
import {
  ManagementAttendanceMasterReport,
  ManagementShiftWiseReport,
} from "./reports-attendance";
import {
  ManagementBranchPunchReport,
  ManagementDailyPunchReport,
  ManagementMusterReport,
  ManagementWorkingHoursReport,
} from "./reports-grids";
import {
  ManagementLeaveBalanceReport,
  ManagementLeaveTakenReport,
} from "./reports-leave";
import { ManagementDayWiseMasterReport } from "./reports-daywise";
import {
  ManagementArrearsScreen,
  ManagementGratuityScreen,
  ManagementLoanAdvanceScreen,
} from "./settlements";
import {
  ManagementDynamicReportsScreen,
  ManagementReferralScreen,
} from "./referral";
import { ManagementSettingsScreen } from "./settings";
import {
  ManagementBgvScreen,
  ManagementProbationScreen,
} from "./bgv-probation";
import {
  ManagementDevicesScreen,
  ManagementEnrollmentScreen,
} from "./devices";
import {
  ManagementDeviceSettingsScreen,
  ManagementPunchLogScreen,
} from "./punch-log";
import { ManagementOrgChartScreen } from "./org-chart";

type NavLeaf = {
  key: string;
  label: string;
  /** False while the screen behind it is still being built. */
  ready?: boolean;
};

type NavItem = NavLeaf & {
  icon: string;
  /** The small pill the source app puts beside a recently shipped area. */
  badge?: string;
  children?: NavLeaf[];
};

/**
 * The rail, laid out to match the Attendo sidebar the team already reads.
 *
 * Order, labels, badges and which rows open are all taken from that product
 * rather than reinvented: people who use it every day should not have to
 * relearn where anything lives. Two notes on what that costs us —
 *
 *   * "Refer & Earn" is the vendor's own referral programme. It is here for
 *     the sake of the match; it has nothing to refer to in Cubes.
 *   * Devices carries the badge here because this module stands on what the
 *     readers send; in the product's own sidebar that row sits in the same
 *     place, between Employees and Manage Shifts.
 */
const NAV: NavItem[] = [
  { key: "dashboard", label: "Dashboard", icon: "space_dashboard", ready: true },
  {
    key: "employees",
    label: "Employees",
    icon: "group",
    badge: "New",
    children: [
      { key: "employees", label: "Employees", ready: true },
      { key: "bgv", label: "Background Verification", ready: true },
      { key: "probation", label: "Probation", ready: true },
      { key: "org-chart", label: "Organization Chart", ready: true },
      { key: "departments", label: "Departments", ready: true },
      { key: "designations", label: "Designations", ready: true },
      {
        key: "attendance-permission",
        label: "Attendance Permission",
        ready: true,
      },
      { key: "branches", label: "Manage Branch", ready: true },
    ],
  },
  {
    key: "devices-group",
    label: "Devices",
    icon: "fingerprint",
    badge: "New",
    children: [
      { key: "devices", label: "Biometric Devices", ready: true },
      { key: "enrollment", label: "Fingerprint Enrollment", ready: true },
      { key: "punch-log", label: "Live Punch Log", ready: true },
      { key: "device-settings", label: "Device Settings", ready: true },
    ],
  },
  {
    key: "shifts-group",
    label: "Manage Shifts",
    icon: "schedule",
    children: [
      { key: "shifts", label: "Shifts", ready: true },
      { key: "shift-assignment", label: "Shift Assignment", ready: true },
      { key: "roster", label: "Roster", ready: true },
    ],
  },
  {
    key: "leaves-group",
    label: "Leaves & Holidays",
    icon: "beach_access",
    badge: "New",
    children: [
      { key: "leave-template", label: "Leave Template", ready: true },
      {
        key: "assign-leave-template",
        label: "Assign Leave Template",
        ready: true,
      },
      { key: "holiday-template", label: "Holiday Templates", ready: true },
      {
        key: "assign-holiday",
        label: "Assign Holiday Templates",
        ready: true,
      },
    ],
  },
  {
    key: "approval-requests",
    label: "Approval Requests",
    icon: "fact_check",
    ready: true,
  },
  {
    key: "payroll-group",
    label: "Payroll",
    icon: "currency_rupee",
    children: [
      {
        key: "bulk-attendance",
        label: "Bulk Attendance Adjustments",
        ready: true,
      },
      { key: "process-payroll", label: "Process Payroll", ready: true },
      { key: "payroll-group", label: "Payroll Group", ready: true },
      {
        key: "assign-payroll-group",
        label: "Assign Payroll Group",
        ready: true,
      },
      {
        key: "payroll-details",
        label: "Finalized Payroll Details",
        ready: true,
      },
    ],
  },
  {
    key: "settlements",
    label: "Settlements",
    icon: "request_quote",
    children: [
      { key: "loan-advance", label: "Loan & Advance", ready: true },
      { key: "arrears", label: "Arrears", ready: true },
      { key: "gratuity", label: "Gratuity", ready: true },
    ],
  },
  {
    key: "reports",
    label: "Reports",
    icon: "lab_profile",
    badge: "New",
    children: [
      { key: "attendance-master", label: "Attendance Master", ready: true },
      { key: "shiftwise-report", label: "Shift Wise Report", ready: true },
      { key: "daily-punch-report", label: "Daily Punch Report", ready: true },
      { key: "working-hour-report", label: "Working Hours Report", ready: true },
      { key: "muster-report", label: "Muster Report", ready: true },
      {
        key: "branch-punch-report",
        label: "Branch Wise Punch Report",
        ready: true,
      },
      { key: "leave-taken-report", label: "Leave Taken Report", ready: true },
      {
        key: "leave-balance-report",
        label: "Leave Balance Report",
        ready: true,
      },
      {
        key: "day-wise-master",
        label: "Employee Day Wise Master",
        ready: true,
      },
    ],
  },
  {
    key: "dynamic-reports",
    label: "Dynamic Reports",
    icon: "analytics",
    ready: true,
  },
  { key: "refer-earn", label: "Refer & Earn", icon: "redeem", ready: true },
  { key: "org-settings", label: "Settings", icon: "settings", ready: true },
];

/**
 * Narrowing one screen can hand to another, e.g. `?department=Creative+Team`.
 *
 * Listed here so navigating anywhere drops whichever of them is in the URL;
 * otherwise a department filter set on the register would still be in force
 * three screens later, with nothing on screen saying why the list is short.
 */
/*
  Ek screen doosri ko jo narrowing haath me pakda kar jaati hai. Har move par
  saaf ho jaati hai, warna do click pehle laga filter aadmi ka peecha karta
  rehta.

  `branch` yahan jaanbujh kar nahi hai: wo header ka module-wide scope ban
  gaya hai, aur scope ka matlab hi yahi hai ki screen badalne par bana rahe.
*/
const FILTER_PARAMS = ["department", "designation"] as const;

/** Header ke branch switcher me "sab" ka matlab. */
const ALL_BRANCHES = "__all__";

/** Every addressable screen, flattened, so `?section=` can be resolved once. */
const ALL_SECTIONS: NavLeaf[] = NAV.flatMap((item) =>
  item.children ? item.children : [item],
);

/** Which top-level row owns a given section, so the rail can open itself. */
const PARENT_OF = new Map<string, string>(
  NAV.flatMap((item) =>
    item.children ? item.children.map((child) => [child.key, item.key] as const) : [],
  ),
);

/** Aspirence ka brand blue, logo ke mark se liya gaya. */
const BRAND = "#040b9c";

/**
 * Rail ke liye jagah bachi hai ya nahi.
 *
 * useSyncExternalStore isliye, effect nahi: server ke paas window hai hi
 * nahi, aur yeh idiom pehle paint ko sach rakhta hai bina effect me setState
 * kiye — wahi niyam jo is module ki baaki screens maanti hain.
 */
function useNarrow(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia("(max-width: 899px)");
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(max-width: 899px)").matches,
    () => false,
  );
}

export function ManagementWorkspace() {
  return (
    <Suspense fallback={<div style={{ padding: 32 }}><Spin /></div>}>
      <ManagementWorkspaceInner />
    </Suspense>
  );
}

function ManagementWorkspaceInner() {
  const c = useManagementColors();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: activeTeam } = useActiveTeam();
  const { data: branches } = useManagementBranches();
  const { data: isAdmin, isLoading: checkingAdmin } = useIsTeamAdmin();
  const dark = useUIStore((st) => st.themeMode) === "dark";

  /**
   * Chhoti screen par rail drawer ban jata hai.
   *
   * 248px ka rail 390px ke phone par content ke liye 41px chhodta tha —
   * page bahar nahi nikalta tha, bas padha nahi ja sakta tha. App shell
   * apne sidebar ke saath 900px par yahi karta hai, to wahi line yahan bhi.
   */
  const narrow = useNarrow();
  const [navOpen, setNavOpen] = useState(false);

  /**
   * Chaudi screen par rail ko sikod kar sirf icon ka kar dena.
   *
   * Source me yahi hamburger hai. 248px wapas content ko mil jate hain, jo
   * 153 column wali Day Wise Master jaisi screen par asli farak hai. Drawer
   * me iska matlab nahi banta — wahan yahi button drawer band karta hai.
   */
  const [railOpen, setRailOpen] = useState(true);
  const collapsed = !narrow && !railOpen;

  const current = searchParams.get("section") ?? "dashboard";
  const section = useMemo(
    () => ALL_SECTIONS.find((s) => s.key === current) ?? ALL_SECTIONS[0],
    [current],
  );

  /**
   * Which rows are open.
   *
   * Only what the reader has actually clicked is remembered; everything else
   * falls back to "the row holding the open section is open". Keeping it
   * derived rather than synced means arriving on a link always lands with the
   * right row open, with no effect to keep the two in step.
   */
  const [toggled, setToggled] = useState<Record<string, boolean>>({});

  // Section khulte hi drawer band — render-time reset idiom, effect nahi.
  const [navSection, setNavSection] = useState(current);
  if (current !== navSection) {
    setNavSection(current);
    setNavOpen(false);
  }
  const activeParent = PARENT_OF.get(current);
  const isOpenRow = (key: string) => toggled[key] ?? key === activeParent;

  const toggle = (key: string) =>
    setToggled((prev) => ({ ...prev, [key]: !isOpenRow(key) }));

  /**
   * Opens a section, optionally narrowed.
   *
   * The extra params are how one screen hands the reader to another with the
   * question already asked — "the ten people in Creative Team" rather than
   * "the register, go and find them". Stale narrowing is cleared on every
   * move, so a filter set two clicks ago cannot follow someone around.
   */
  const go = (key: string, params?: Record<string, string>) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const p of FILTER_PARAMS) next.delete(p);
    if (key === "dashboard") next.delete("section");
    else next.set("section", key);
    for (const [k, v] of Object.entries(params ?? {})) next.set(k, v);
    const qs = next.toString();
    router.replace(qs ? `/apps/management?${qs}` : "/apps/management");
  };

  /*
    Branch switcher.

    URL me branch ka **naam** jaata hai, id nahi — Employees aur Manage Branch
    pehle se isi tarah baat karte hain, aur ek hi convention rakhne se header
    ka chunav un dono ke saath apne aap chalta hai.
  */
  const branchParam = searchParams.get("branch");
  const branchOptions = useMemo(() => {
    const rows = [...(branches ?? [])].sort((a, b) =>
      a.is_master === b.is_master
        ? a.name.localeCompare(b.name)
        : a.is_master
          ? -1
          : 1,
    );
    return [
      { value: ALL_BRANCHES, label: "All branches" },
      ...rows.map((b) => ({
        value: b.name,
        label: b.is_master ? `${b.name} — Head office` : b.name,
      })),
    ];
  }, [branches]);

  const pickBranch = (value: string) => {
    const next = new URLSearchParams(searchParams.toString());
    if (value === ALL_BRANCHES) next.delete("branch");
    else next.set("branch", value);
    const qs = next.toString();
    router.replace(qs ? `/apps/management?${qs}` : "/apps/management");
  };

  if (checkingAdmin) {
    return (
      <div style={{ padding: 32 }}>
        <Spin />
      </div>
    );
  }

  /**
   * Admins only, and said plainly rather than hidden.
   *
   * This module holds salaries and biometric enrolments; RLS already refuses
   * a non-admin every row, so without this gate the page would load and then
   * show nothing, which reads as broken rather than as "not for you".
   */
  if (!isAdmin) {
    return (
      <div style={{ padding: 32, maxWidth: 560 }}>
        <Alert
          type="info"
          showIcon
          message="Management is for team admins"
          description="This app holds payroll and biometric records, so only a team owner or admin can open it. Ask an admin of your team if you need access."
        />
      </div>
    );
  }

  const rowStyle = (active: boolean): React.CSSProperties => ({
    all: "unset",
    boxSizing: "border-box",
    display: "flex",
    alignItems: "center",
    justifyContent: collapsed ? "center" : "flex-start",
    gap: 10,
    width: "100%",
    padding: collapsed ? "10px 0" : "9px 12px",
    borderRadius: 8,
    cursor: "pointer",
    fontSize: 13.5,
    color: active ? "#ffffff" : c.textSecondary,
    background: active ? BRAND : "transparent",
    fontWeight: active ? 600 : 400,
  });

  const navBody = (
    <>
      {NAV.map((item) => {
        const expandable = !!item.children?.length;
        const isOpen = isOpenRow(item.key);
        const active = !expandable && item.key === section.key;
        const holdsActive =
          expandable && item.children!.some((ch) => ch.key === section.key);
        // Row thos neela kab hota hai — tab icon aur badge ulte rang ke.
        const solid = active || (holdsActive && !isOpen);

        /*
          Sikudi rail me group ka flyout nahi banaya: ek hi click me rail
          khol kar wahi group khol dena isse kam chaukane wala hai, aur
          reader jahan jaa raha tha wahi pahunchta hai.
        */
        const onRow = () => {
          if (!expandable) return go(item.key);
          if (collapsed) {
            setRailOpen(true);
            setToggled((prev) => ({ ...prev, [item.key]: true }));
            return;
          }
          return toggle(item.key);
        };

        const row = (
          <div key={item.key}>
            <button
              type="button"
              onClick={onRow}
              aria-expanded={expandable && !collapsed ? isOpen : undefined}
              style={rowStyle(solid)}
            >
              <MIcon
                name={item.icon}
                size={18}
                color={
                  solid ? "#ffffff" : holdsActive ? BRAND : c.textTertiary
                }
              />
              {collapsed ? null : (
                <span style={{ flex: 1 }}>{item.label}</span>
              )}
              {item.badge && !collapsed ? (
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 600,
                    lineHeight: 1,
                    padding: "3px 7px",
                    borderRadius: 999,
                    color: solid ? "#ffffff" : c.blue,
                    background: solid ? "rgba(255,255,255,.22)" : c.blueSoft,
                  }}
                >
                  {item.badge}
                </span>
              ) : null}
              {expandable && !collapsed ? (
                <MIcon
                  name={isOpen ? "expand_more" : "chevron_right"}
                  size={18}
                  color={solid ? "#ffffff" : c.textTertiary}
                />
              ) : null}
            </button>

            {expandable && isOpen && !collapsed ? (
              <div style={{ paddingLeft: 26, paddingBottom: 4 }}>
                {item.children!.map((child) => {
                  const childActive = child.key === section.key;
                  return (
                    <button
                      key={child.key}
                      type="button"
                      onClick={() => go(child.key)}
                      style={{
                        ...rowStyle(childActive),
                        padding: "7px 12px",
                        fontSize: 13,
                      }}
                    >
                      <span
                        style={{
                          width: 5,
                          height: 5,
                          borderRadius: "50%",
                          background: childActive
                            ? "#ffffff"
                            : c.textTertiary,
                          opacity: childActive ? 1 : 0.5,
                        }}
                      />
                      <span style={{ flex: 1 }}>{child.label}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        );

        // Sikudi rail me naam kahin to dikhna chahiye, warna icon paheli hai.
        return collapsed ? (
          <Tooltip key={item.key} title={item.label} placement="right">
            {row}
          </Tooltip>
        ) : (
          row
        );
      })}
    </>
  );

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        minHeight: "100%",
        background: c.bg,
      }}
    >
      {/*
        Module ka apna header.

        Shell ka top bar upar apni jagah hai — search, bell, avatar wahi ke
        hain, isliye yahan unki nakal nahi ki gayi. Yahan sirf wo cheezen hain
        jo is module ki apni hain: brand, menu, aur kis branch ko dekha ja
        raha hai.
      */}
      <header
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: narrow ? "10px 12px" : "10px 18px",
          background: c.panel,
          borderBottom: `1px solid ${c.hair}`,
          flexWrap: "wrap",
        }}
      >
        {/*
          No tooltip on a phone: a tap counts as a hover there, so the bubble
          opened with the drawer and then sat over the menu it was describing.
          The aria-label still names the button for a screen reader.
        */}
        <Tooltip
          title={
            narrow ? "" : collapsed ? "Expand the menu" : "Collapse the menu"
          }
          placement="bottomLeft"
        >
          <button
            type="button"
            aria-label={
              narrow
                ? "Open the Management menu"
                : collapsed
                  ? "Expand the Management menu"
                  : "Collapse the Management menu"
            }
            aria-expanded={narrow ? navOpen : railOpen}
            onClick={() =>
              narrow ? setNavOpen(true) : setRailOpen((v) => !v)
            }
            style={{
              all: "unset",
              boxSizing: "border-box",
              cursor: "pointer",
              display: "inline-flex",
              borderRadius: 8,
              padding: 4,
              color: BRAND,
            }}
          >
            <MIcon name="menu" size={24} />
          </button>
        </Tooltip>

        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={
            dark
              ? "/brand/aspirence-logo-dark.png"
              : "/brand/aspirence-logo.png"
          }
          alt="Aspirence"
          style={{ height: 24, width: "auto", display: "block" }}
        />

        <span
          aria-hidden
          style={{
            width: 1,
            alignSelf: "stretch",
            margin: "-10px 2px",
            background: c.hair,
          }}
        />

        <Select
          value={branchParam ?? ALL_BRANCHES}
          onChange={pickBranch}
          options={branchOptions}
          variant="borderless"
          style={{ minWidth: 210 }}
          popupMatchSelectWidth={false}
        />

        <span style={{ flex: 1 }} />

        {activeTeam?.name ? (
          <span
            style={{
              fontSize: 13,
              color: c.textTertiary,
              whiteSpace: "nowrap",
            }}
          >
            {activeTeam.name}
          </span>
        ) : null}
      </header>

      <div
        style={{
          display: "flex",
          alignItems: "stretch",
          flex: 1,
          minHeight: 0,
        }}
      >
      {narrow ? (
        <Drawer
          placement="left"
          width={272}
          open={navOpen}
          onClose={() => setNavOpen(false)}
          closable={false}
          destroyOnHidden
          styles={{ body: { padding: 0, background: c.panel } }}
        >
          {/*
            A phone has no Escape key, and the scrim to the right of a 272px
            drawer is a thin strip to aim at, so the drawer carries its own
            way out. It stays pinned while the list below scrolls.
          */}
          <div
            style={{
              position: "sticky",
              top: 0,
              zIndex: 1,
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "12px 10px 10px 14px",
              background: c.panel,
              borderBottom: `1px solid ${c.hair}`,
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={
                dark
                  ? "/brand/aspirence-logo-dark.png"
                  : "/brand/aspirence-logo.png"
              }
              alt="Aspirence"
              style={{ height: 22, width: "auto", display: "block" }}
            />
            <span style={{ flex: 1 }} />
            <button
              type="button"
              aria-label="Close the Management menu"
              onClick={() => setNavOpen(false)}
              style={{
                all: "unset",
                boxSizing: "border-box",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 38,
                height: 38,
                borderRadius: 8,
                color: c.textSecondary,
              }}
            >
              <MIcon name="close" size={22} />
            </button>
          </div>
          <div style={{ padding: "14px 10px 28px" }}>{navBody}</div>
        </Drawer>
      ) : (
        <nav
          style={{
            flex: collapsed ? "0 0 64px" : "0 0 248px",
            borderRight: `1px solid ${c.hair}`,
            background: c.panel,
            padding: collapsed ? "18px 8px 28px" : "18px 10px 28px",
            overflowY: "auto",
            overflowX: "hidden",
            transition: "flex-basis .18s ease",
          }}
        >
          {navBody}
        </nav>
      )}

      {/* App shell ke apne <main> ke andar doosra <main> rakhna invalid hai,
          aur screen reader ko do "main" landmark sunai dete hain. */}
      <section
        style={{
          flex: 1,
          minWidth: 0,
          padding: narrow ? "16px 14px 40px" : "22px 26px 40px",
        }}
      >
        <header style={{ marginBottom: 18 }}>
          <h1
            style={{
              margin: 0,
              fontSize: 20,
              fontWeight: 600,
              color: c.text,
            }}
          >
            {section.label}
          </h1>
          {branchParam ? (
            <span style={{ fontSize: 13, color: c.textTertiary }}>
              {branchParam}
            </span>
          ) : null}
        </header>

        {section.key === "dashboard" && section.ready ? (
          <ManagementDashboard />
        ) : section.key === "employees" && section.ready ? (
          <ManagementEmployeesScreen onOpenSection={go} />
        ) : section.key === "bgv" && section.ready ? (
          <ManagementBgvScreen />
        ) : section.key === "probation" && section.ready ? (
          <ManagementProbationScreen />
        ) : section.key === "org-chart" && section.ready ? (
          <ManagementOrgChartScreen onOpenSection={go} />
        ) : section.key === "departments" && section.ready ? (
          <ManagementDepartmentsScreen onOpenSection={go} />
        ) : section.key === "designations" && section.ready ? (
          <ManagementDesignationsScreen onOpenSection={go} />
        ) : section.key === "branches" && section.ready ? (
          <ManagementBranchesScreen onOpenSection={go} />
        ) : section.key === "attendance-permission" && section.ready ? (
          <ManagementAttendancePermissionScreen onOpenSection={go} />
        ) : section.key === "devices" && section.ready ? (
          <ManagementDevicesScreen onOpenSection={go} />
        ) : section.key === "enrollment" && section.ready ? (
          <ManagementEnrollmentScreen onOpenSection={go} />
        ) : section.key === "punch-log" && section.ready ? (
          <ManagementPunchLogScreen />
        ) : section.key === "device-settings" && section.ready ? (
          <ManagementDeviceSettingsScreen />
        ) : section.key === "shifts" && section.ready ? (
          <ManagementShiftsScreen onOpenSection={go} />
        ) : section.key === "shift-assignment" && section.ready ? (
          <ManagementShiftAssignmentScreen onOpenSection={go} />
        ) : section.key === "roster" && section.ready ? (
          <ManagementRosterScreen onOpenSection={go} />
        ) : section.key === "leave-template" && section.ready ? (
          <ManagementLeaveTemplateScreen onOpenSection={go} />
        ) : section.key === "assign-leave-template" && section.ready ? (
          <ManagementAssignLeaveTemplateScreen onOpenSection={go} />
        ) : section.key === "holiday-template" && section.ready ? (
          <ManagementHolidayTemplateScreen onOpenSection={go} />
        ) : section.key === "assign-holiday" && section.ready ? (
          <ManagementAssignHolidayScreen onOpenSection={go} />
        ) : section.key === "approval-requests" && section.ready ? (
          <ManagementApprovalRequestsScreen />
        ) : section.key === "bulk-attendance" && section.ready ? (
          <ManagementBulkAttendanceScreen />
        ) : section.key === "process-payroll" && section.ready ? (
          <ManagementProcessPayrollScreen />
        ) : section.key === "payroll-group" && section.ready ? (
          <ManagementPayrollGroupScreen onOpenSection={go} />
        ) : section.key === "assign-payroll-group" && section.ready ? (
          <ManagementAssignPayrollGroupScreen onOpenSection={go} />
        ) : section.key === "payroll-details" && section.ready ? (
          <ManagementPayrollDetailsScreen />
        ) : section.key === "loan-advance" && section.ready ? (
          <ManagementLoanAdvanceScreen />
        ) : section.key === "arrears" && section.ready ? (
          <ManagementArrearsScreen />
        ) : section.key === "gratuity" && section.ready ? (
          <ManagementGratuityScreen />
        ) : section.key === "attendance-master" && section.ready ? (
          <ManagementAttendanceMasterReport />
        ) : section.key === "shiftwise-report" && section.ready ? (
          <ManagementShiftWiseReport />
        ) : section.key === "daily-punch-report" && section.ready ? (
          <ManagementDailyPunchReport />
        ) : section.key === "working-hour-report" && section.ready ? (
          <ManagementWorkingHoursReport />
        ) : section.key === "muster-report" && section.ready ? (
          <ManagementMusterReport />
        ) : section.key === "branch-punch-report" && section.ready ? (
          <ManagementBranchPunchReport />
        ) : section.key === "leave-taken-report" && section.ready ? (
          <ManagementLeaveTakenReport />
        ) : section.key === "leave-balance-report" && section.ready ? (
          <ManagementLeaveBalanceReport />
        ) : section.key === "day-wise-master" && section.ready ? (
          <ManagementDayWiseMasterReport />
        ) : section.key === "dynamic-reports" && section.ready ? (
          <ManagementDynamicReportsScreen onOpenSection={go} />
        ) : section.key === "refer-earn" && section.ready ? (
          <ManagementReferralScreen />
        ) : section.key === "org-settings" && section.ready ? (
          <ManagementSettingsScreen onOpenSection={go} />
        ) : (
          <Alert
            type="info"
            showIcon
            message={`${section.label} is not built yet`}
            description="The database tables and data hooks behind this screen are in place; the screen itself is still being built."
          />
        )}
      </section>
      </div>
    </div>
  );
}
