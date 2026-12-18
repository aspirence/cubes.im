"use client";

import { useMemo } from "react";
import { theme } from "antd";

/** Material symbol, the same way the other apps draw their icons. */
/**
 * A readable sentence out of whatever a mutation threw.
 *
 * Supabase rejects with a PostgrestError — a plain object, not an `Error` —
 * so the usual `instanceof Error ? e.message : String(e)` renders it as
 * "[object Object]" and hides the one line that says what went wrong.
 */
export function errorText(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object") {
    const e = err as { message?: unknown; details?: unknown; hint?: unknown };
    const parts = [e.message, e.details, e.hint].filter(
      (v): v is string => typeof v === "string" && v.length > 0,
    );
    if (parts.length) return parts.join(" — ");
  }
  return String(err);
}

export function MIcon({
  name,
  size = 18,
  color,
  style,
}: {
  name: string;
  size?: number;
  color?: string;
  style?: React.CSSProperties;
}) {
  return (
    <span
      className="material-symbols-rounded"
      aria-hidden
      style={{ fontSize: size, lineHeight: 1, color, ...style }}
    >
      {name}
    </span>
  );
}

/**
 * The module's colours.
 *
 * Each tile is a different state of the same person, so the hues have to be
 * told apart at a glance across a room — the dashboard is read on a wall
 * screen as often as on a desk. Taken from the theme where a theme answer
 * exists, and fixed where the meaning is fixed: amber is a pause and red is
 * not-yet-here in every attendance system anyone here has used.
 */
export function useManagementColors() {
  const { token } = theme.useToken();
  return useMemo(
    () => ({
      panel: token.colorBgContainer,
      bg: token.colorBgLayout,
      hair: token.colorBorderSecondary,
      text: token.colorText,
      textSecondary: token.colorTextSecondary,
      textTertiary: token.colorTextTertiary,

      blue: "#2f7fe0",
      blueSoft: "#e8f1fd",
      green: "#1f9d57",
      greenSoft: "#e4f5ec",
      amber: "#d98a1f",
      amberSoft: "#fdf1e0",
      purple: "#7a5af5",
      purpleSoft: "#efebfe",
      indigo: "#4a4ad0",
      indigoSoft: "#ebebfa",
      red: "#d4493e",
      redSoft: "#fceceb",
    }),
    [token],
  );
}

/**
 * The "nothing here" panel the drawers show.
 *
 * Worth its own component because three of the four drawers are empty most of
 * the time — nobody on break, nobody on leave, nobody waiting to enrol is the
 * healthy state — and an empty table with only a header reads as broken.
 */
export function NoDataFound({ label = "No Data Found" }: { label?: string }) {
  const c = useManagementColors();
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 14,
        padding: "56px 0 64px",
      }}
    >
      <span
        style={{
          width: 56,
          height: 56,
          borderRadius: "50%",
          background: c.blueSoft,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <MIcon name="search" size={26} color={c.blue} />
      </span>
      <span style={{ color: c.textSecondary, fontSize: 14 }}>{label}</span>
    </div>
  );
}

/** `11:28 AM`, or a dash when there is nothing to show. */
export function clockTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

/**
 * `00h 21m`.
 *
 * Zero-padded and always both parts, so a column of them lines up and a short
 * day cannot be mistaken for a long one at a glance.
 */
export function hoursMinutes(totalMinutes: number): string {
  const m = Math.max(0, Math.round(totalMinutes));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}h ${String(m % 60).padStart(2, "0")}m`;
}

/**
 * The panel every list screen in this module sits in.
 *
 * Title, the count in parentheses beside it, and right-aligned actions over a
 * bordered card — the shape the team already reads in the product this module
 * mirrors. Written once so Departments, Designations, Manage Branch and the
 * permission grid cannot quietly drift apart from each other.
 */
export function ManagementCard({
  title,
  subtitle,
  count,
  note,
  onBack,
  actions,
  children,
}: {
  title: string;
  /** The line under the title. Where a screen explains what it is for. */
  subtitle?: React.ReactNode;
  count?: number;
  note?: React.ReactNode;
  /** Shows a back arrow before the title. For screens opened from another. */
  onBack?: () => void;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const c = useManagementColors();
  return (
    <div
      style={{
        border: `1px solid ${c.hair}`,
        borderRadius: 12,
        background: c.panel,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
          padding: "14px 16px",
          borderBottom: `1px solid ${c.hair}`,
        }}
      >
        {onBack ? (
          <button
            type="button"
            aria-label="Back"
            onClick={onBack}
            style={{
              all: "unset",
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              color: c.textSecondary,
            }}
          >
            <MIcon name="arrow_back" size={20} />
          </button>
        ) : null}
        <span>
          <span
            style={{
              fontWeight: 600,
              color: c.text,
              fontSize: 15,
              display: "block",
            }}
          >
            {title}
            {count !== undefined ? (
              <span style={{ color: c.textTertiary, fontWeight: 500 }}>
                {" "}
                ({count})
              </span>
            ) : null}
          </span>
          {subtitle ? (
            <span style={{ fontSize: 12.5, color: c.textTertiary }}>
              {subtitle}
            </span>
          ) : null}
        </span>
        {note}
        <span style={{ flex: 1 }} />
        {actions}
      </div>
      {children}
    </div>
  );
}

/**
 * The small grey pill a row uses to label itself — "By System", "CL: 1".
 *
 * Shared because four screens draw the same pill, and a set of badges that
 * differ by a pixel of padding reads as four different kinds of thing.
 */
export function ManagementChip({
  children,
  tone = "grey",
}: {
  children: React.ReactNode;
  tone?: "grey" | "blue" | "green" | "amber" | "red";
}) {
  const c = useManagementColors();
  const palette = {
    grey: [c.textSecondary, c.bg, c.hair],
    blue: [c.blue, c.blueSoft, "transparent"],
    green: [c.green, c.greenSoft, "transparent"],
    amber: [c.amber, c.amberSoft, "transparent"],
    red: [c.red, c.redSoft, "transparent"],
  }[tone];
  return (
    <span
      style={{
        fontSize: 11,
        fontWeight: 600,
        lineHeight: 1,
        padding: "4px 8px",
        borderRadius: 999,
        whiteSpace: "nowrap",
        display: "inline-flex",
        alignItems: "center",
        color: palette[0],
        background: palette[1],
        border: `1px solid ${palette[2]}`,
      }}
    >
      {children}
    </span>
  );
}

/** The footer every table in this module shows, worded identically. */
export const MANAGEMENT_PAGINATION = {
  defaultPageSize: 10,
  showSizeChanger: true,
  pageSizeOptions: [10, 20, 50, 100] as (string | number)[],
  showTotal: (total: number, range: [number, number]) =>
    `Showing ${range[0]} - ${range[1]} of ${total} Results`,
};
