"use client";

/**
 * Organization Chart.
 *
 * Do tarah se dekha ja sakta hai. <b>Department wise</b> wahi hai jo source
 * app me hai: har department, uske sabse senior aadmi ke neeche. <b>Reporting
 * lines</b> us "Reporting manager" field se banti hai jo Employee Details me
 * pehle se maujood hai — naam se match karke.
 *
 * Jo field khali hai use chhipaya nahi jata: upar saaf likha hai kitne logon
 * ka manager likha hua hai, aur jinka nahi hai wo apni alag jagah dikhte hain.
 * Chart ka kaam hi yeh batana hai ki kaun kahin nahi baitha.
 */

import { useMemo, useState } from "react";
import { Button, Segmented, Tooltip } from "antd";
import { useManagementEmployees } from "./use-management-employees";
import { useManagementEmployeeDetails } from "./use-management-employees";
import {
  countTree,
  departmentGroups,
  reportingTree,
  type OrgNode,
  type OrgPerson,
} from "./org-chart-math";
import {
  MIcon,
  ManagementCard,
  ManagementChip,
  NoDataFound,
  useManagementColors,
} from "./ui";

/** `Rahul Singh` → `RS` */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts[1]?.[0] ?? "")).toUpperCase();
}

function PersonCard({
  person,
  lead = false,
  onOpen,
}: {
  person: OrgPerson;
  lead?: boolean;
  onOpen?: () => void;
}) {
  const c = useManagementColors();
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={!onOpen}
      style={{
        all: "unset",
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: lead ? "12px 14px" : "9px 12px",
        border: `1px solid ${lead ? c.indigo : c.hair}`,
        background: lead ? c.indigoSoft : c.panel,
        borderRadius: 10,
        cursor: onOpen ? "pointer" : "default",
        minWidth: 0,
      }}
    >
      <span
        style={{
          width: lead ? 38 : 32,
          height: lead ? 38 : 32,
          borderRadius: "50%",
          background: lead ? c.indigo : c.bg,
          color: lead ? "#fff" : c.textSecondary,
          border: lead ? "none" : `1px solid ${c.hair}`,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: lead ? 13.5 : 12,
          fontWeight: 600,
          flex: "0 0 auto",
        }}
      >
        {initials(person.name)}
      </span>
      <span
        style={{
          display: "flex",
          flexDirection: "column",
          lineHeight: 1.3,
          minWidth: 0,
        }}
      >
        <span
          style={{
            color: c.text,
            fontSize: lead ? 14 : 13,
            fontWeight: lead ? 600 : 500,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {person.name}
        </span>
        <span
          style={{
            color: c.textTertiary,
            fontSize: 11.5,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {person.designation || "—"}
        </span>
      </span>
    </button>
  );
}

/** Reporting view ki ek shaakha — apne andar khud ko dohrati hai. */
function TreeBranch({
  node,
  depth,
  onOpen,
}: {
  node: OrgNode;
  depth: number;
  onOpen: (p: OrgPerson) => void;
}) {
  const c = useManagementColors();
  return (
    <div style={{ marginLeft: depth === 0 ? 0 : 22 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          position: "relative",
          padding: "4px 0",
        }}
      >
        {depth > 0 ? (
          <span
            aria-hidden
            style={{
              position: "absolute",
              left: -14,
              top: 0,
              bottom: "50%",
              width: 12,
              borderLeft: `1px solid ${c.hair}`,
              borderBottom: `1px solid ${c.hair}`,
              borderBottomLeftRadius: 8,
            }}
          />
        ) : null}
        <PersonCard
          person={node.person}
          lead={depth === 0}
          onOpen={() => onOpen(node.person)}
        />
        {node.reports.length ? (
          <span style={{ color: c.textTertiary, fontSize: 12 }}>
            {node.reports.length} direct
          </span>
        ) : null}
      </div>
      {node.reports.length ? (
        <div
          style={{
            borderLeft: `1px solid ${c.hair}`,
            marginLeft: 14,
            paddingLeft: 10,
          }}
        >
          {node.reports.map((child) => (
            <TreeBranch
              key={child.person.id}
              node={child}
              depth={depth + 1}
              onOpen={onOpen}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function ManagementOrgChartScreen({
  onOpenSection,
}: {
  onOpenSection?: (key: string, params?: Record<string, string>) => void;
}) {
  const c = useManagementColors();
  const { data: employees, isLoading } = useManagementEmployees();
  const { data: details } = useManagementEmployeeDetails();
  const [view, setView] = useState<string>("Department wise");

  const people: OrgPerson[] = useMemo(() => {
    const managerOf = new Map<string, string>();
    for (const d of details ?? []) {
      managerOf.set(d.employee_id, d.reporting_manager ?? "");
    }
    return (employees ?? [])
      .filter((e) => e.active && !e.is_placeholder)
      .map((e) => ({
        id: e.id,
        name: e.name,
        designation: e.designation,
        department: e.department?.name ?? "",
        managerName: managerOf.get(e.id) ?? "",
      }));
  }, [employees, details]);

  const groups = useMemo(() => departmentGroups(people), [people]);
  const tree = useMemo(() => reportingTree(people), [people]);

  const openPerson = () => onOpenSection?.("employees");

  return (
    <ManagementCard
      title="Organization Chart"
      subtitle={`${people.length} employees · ${groups.length} departments`}
      note={
        <>
          Reporting line Employee Details ke <b>Reporting manager</b> field se
          banti hai, naam se match karke — abhi <b>{tree.matched}</b> logon ka
          wo field bhara hai. Department wise view designation ke level se
          banta hai (Head/Director, phir Manager/Lead, phir Senior), isliye wo
          andaza hai, reporting ka sach nahi.
          {tree.cycleIds.length ? (
            <>
              {" "}
              <ManagementChip tone="red">
                {tree.cycleIds.length} reporting chakkar
              </ManagementChip>{" "}
              — do log ek doosre ko report kar rahe hain; unki line tod kar
              unhe upar rakh diya hai.
            </>
          ) : null}
        </>
      }
      actions={
        <Segmented
          value={view}
          onChange={(v) => setView(String(v))}
          options={["Department wise", "Reporting lines"]}
        />
      }
    >
      {isLoading ? null : people.length === 0 ? (
        <NoDataFound label="Abhi koi active employee nahi" />
      ) : view === "Reporting lines" ? (
        <div style={{ padding: 18 }}>
          {tree.matched === 0 ? (
            <div
              style={{
                border: `1px dashed ${c.hair}`,
                borderRadius: 10,
                padding: "14px 16px",
                marginBottom: 14,
                color: c.textSecondary,
                fontSize: 13,
              }}
            >
              Kisi employee ka <b>Reporting manager</b> field bhara hua nahi
              hai, isliye sab log sabse upar dikh rahe hain.{" "}
              <Button
                type="link"
                style={{ padding: 0 }}
                onClick={() => onOpenSection?.("employees")}
              >
                Employees → Add Details
              </Button>{" "}
              me wo field bhar dein, chart khud ban jayega.
            </div>
          ) : null}
          <div style={{ color: c.textTertiary, fontSize: 12.5, marginBottom: 10 }}>
            {tree.roots.length} sabse upar · {countTree(tree.roots)} log
          </div>
          {tree.roots.map((root) => (
            <div
              key={root.person.id}
              style={{
                border: `1px solid ${c.hair}`,
                borderRadius: 12,
                padding: "10px 14px",
                marginBottom: 10,
                background: c.panel,
              }}
            >
              <TreeBranch node={root} depth={0} onOpen={openPerson} />
            </div>
          ))}
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(330px, 1fr))",
            gap: 14,
            padding: 18,
          }}
        >
          {groups.map((group) => (
            <div
              key={group.department}
              style={{
                border: `1px solid ${c.hair}`,
                borderRadius: 12,
                background: c.panel,
                display: "flex",
                flexDirection: "column",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "11px 14px",
                  borderBottom: `1px solid ${c.hair}`,
                }}
              >
                <MIcon name="apartment" size={17} color={c.indigo} />
                <Tooltip title="Is department ke log register me kholein">
                  <Button
                    type="text"
                    style={{ padding: 0, fontWeight: 600, color: c.text }}
                    onClick={() =>
                      onOpenSection?.("employees", {
                        department: group.department,
                      })
                    }
                  >
                    {group.department}
                  </Button>
                </Tooltip>
                <span style={{ flex: 1 }} />
                <ManagementChip tone="blue">
                  {group.team.length + 1}
                </ManagementChip>
              </div>
              <div style={{ padding: 12, display: "grid", gap: 8 }}>
                <PersonCard person={group.lead} lead onOpen={openPerson} />
                {group.team.map((person) => (
                  <PersonCard
                    key={person.id}
                    person={person}
                    onOpen={openPerson}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </ManagementCard>
  );
}
