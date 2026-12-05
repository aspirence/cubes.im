"use client";

/**
 * The time report as a printable A4 PDF: who logged what, against which task,
 * on which day — and who logged the most.
 *
 * It is built from the same rows the Time Analytics page is showing, so the
 * paper and the screen can never disagree: the window, the member filter and
 * the server's role scoping have all been applied before the rows get here.
 *
 * Layout and type follow daily-report-pdf.ts, including `safe()`: jsPDF's
 * built-in Helvetica only covers WinAnsi, so anything it cannot draw (emoji,
 * the rupee sign, non-Latin scripts) is replaced or dropped rather than
 * printed as garbage.
 */

import dayjs from "dayjs";
import type { jsPDF as JsPdf } from "jspdf";

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const M = 40;
const CONTENT_W = PAGE_W - M * 2;
const FOOTER_H = 28;

type RGB = [number, number, number];
const INK: RGB = [23, 23, 28];
const MUTED: RGB = [106, 109, 120];
const FAINT: RGB = [154, 157, 168];
const ACCENT: RGB = [74, 74, 208];
const ACCENT_SOFT: RGB = [236, 238, 251];
const HAIRLINE: RGB = [232, 232, 238];
const ZEBRA: RGB = [248, 248, 251];
const GOLD: RGB = [176, 126, 20];

/** One log row, as `time_analytics` returns it. */
export interface TimeLogRow {
  task_id: string;
  task_name: string;
  project_id: string;
  project_name: string;
  user_id: string;
  user_name: string;
  seconds: number;
  is_billable: boolean;
  logged_at: string;
}

export interface TimeReportInput {
  teamName: string;
  /** Who pressed the button — printed so a shared copy is attributable. */
  generatedBy: string;
  /** Window as shown in the picker; null either side means open-ended. */
  from: string | null;
  to: string | null;
  /** The member the page is filtered to, or null for everyone. */
  memberName: string | null;
  rows: TimeLogRow[];
}

/** Keeps text inside WinAnsi so Helvetica can draw it. */
function safe(text: string): string {
  return text
    .replace(/₹/g, "Rs ")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E -ÿ–—•…]/g, "")
    .trim();
}

function hm(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

const pct = (part: number, whole: number) =>
  whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—";

/* ------------------------------------------------------------ aggregation */

interface MemberStat {
  user_id: string;
  name: string;
  seconds: number;
  billableSeconds: number;
  entries: number;
  taskCount: number;
  activeDays: number;
  perDay: Map<string, number>;
}

interface TaskStat {
  user_id: string;
  task_name: string;
  project_name: string;
  seconds: number;
  billableSeconds: number;
  entries: number;
  lastLogged: string;
}

interface Totals {
  seconds: number;
  billableSeconds: number;
  entries: number;
  taskCount: number;
  memberCount: number;
  activeDays: number;
}

function aggregate(rows: TimeLogRow[]) {
  const members = new Map<string, MemberStat>();
  const tasksByMember = new Map<string, Map<string, TaskStat>>();
  const projects = new Map<string, { name: string; seconds: number }>();
  const memberTaskIds = new Map<string, Set<string>>();
  const allTasks = new Set<string>();
  const allDays = new Set<string>();

  for (const r of rows) {
    const day = dayjs(r.logged_at).format("YYYY-MM-DD");
    allTasks.add(r.task_id);
    allDays.add(day);

    let m = members.get(r.user_id);
    if (!m) {
      m = {
        user_id: r.user_id,
        name: r.user_name,
        seconds: 0,
        billableSeconds: 0,
        entries: 0,
        taskCount: 0,
        activeDays: 0,
        perDay: new Map(),
      };
      members.set(r.user_id, m);
      memberTaskIds.set(r.user_id, new Set());
      tasksByMember.set(r.user_id, new Map());
    }
    m.seconds += r.seconds;
    m.billableSeconds += r.is_billable ? r.seconds : 0;
    m.entries += 1;
    m.perDay.set(day, (m.perDay.get(day) ?? 0) + r.seconds);
    memberTaskIds.get(r.user_id)!.add(r.task_id);

    const taskMap = tasksByMember.get(r.user_id)!;
    const t = taskMap.get(r.task_id);
    if (t) {
      t.seconds += r.seconds;
      t.billableSeconds += r.is_billable ? r.seconds : 0;
      t.entries += 1;
      if (r.logged_at > t.lastLogged) t.lastLogged = r.logged_at;
    } else {
      taskMap.set(r.task_id, {
        user_id: r.user_id,
        task_name: r.task_name,
        project_name: r.project_name,
        seconds: r.seconds,
        billableSeconds: r.is_billable ? r.seconds : 0,
        entries: 1,
        lastLogged: r.logged_at,
      });
    }

    const p = projects.get(r.project_id);
    if (p) p.seconds += r.seconds;
    else projects.set(r.project_id, { name: r.project_name, seconds: r.seconds });
  }

  for (const m of members.values()) {
    m.taskCount = memberTaskIds.get(m.user_id)?.size ?? 0;
    m.activeDays = m.perDay.size;
  }

  const memberList = [...members.values()].sort((a, b) => b.seconds - a.seconds);
  const totals: Totals = {
    seconds: rows.reduce((s, r) => s + r.seconds, 0),
    billableSeconds: rows.reduce((s, r) => s + (r.is_billable ? r.seconds : 0), 0),
    entries: rows.length,
    taskCount: allTasks.size,
    memberCount: members.size,
    activeDays: allDays.size,
  };

  return {
    members: memberList,
    tasksByMember,
    projects: [...projects.values()].sort((a, b) => b.seconds - a.seconds),
    totals,
    days: [...allDays].sort(),
  };
}

/* ---------------------------------------------------------------- writer */

interface Column<R> {
  header: string;
  width: number;
  align?: "left" | "right";
  value: (row: R, index: number) => string;
  color?: (row: R, index: number) => RGB | null;
}

class Writer {
  y = M;
  constructor(
    readonly doc: JsPdf,
    readonly caption: string,
  ) {}

  font(size: number, style: "normal" | "bold" = "normal", color: RGB = INK) {
    this.doc.setFont("helvetica", style);
    this.doc.setFontSize(size);
    this.doc.setTextColor(...color);
  }

  ensure(needed: number) {
    if (this.y + needed > PAGE_H - M - FOOTER_H) {
      this.doc.addPage();
      this.y = M;
    }
  }

  fit(text: string, width: number): string {
    const clean = safe(text);
    if (this.doc.getTextWidth(clean) <= width) return clean;
    let lo = 0;
    let hi = clean.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (this.doc.getTextWidth(clean.slice(0, mid) + "…") <= width) lo = mid;
      else hi = mid - 1;
    }
    return clean.slice(0, lo).trimEnd() + "…";
  }

  titleBand(input: TimeReportInput, windowLabel: string) {
    const { doc } = this;
    doc.setFillColor(...ACCENT);
    doc.rect(0, 0, PAGE_W, 92, "F");
    this.font(9, "bold", [206, 208, 250]);
    doc.text("TIME REPORT", M, 34);
    this.font(19, "bold", [255, 255, 255]);
    doc.text(this.fit(input.teamName, CONTENT_W * 0.62), M, 60);
    this.font(9.5, "normal", [214, 215, 248]);
    doc.text(
      safe(
        input.memberName
          ? `${windowLabel} · ${input.memberName}`
          : `${windowLabel} · all members`,
      ),
      M,
      78,
    );
    this.font(8, "normal", [206, 208, 250]);
    doc.text(`Generated ${dayjs().format("D MMM YYYY, h:mm A")}`, PAGE_W - M, 60, {
      align: "right",
    });
    doc.text(this.fit(`by ${input.generatedBy}`, CONTENT_W * 0.35), PAGE_W - M, 72, {
      align: "right",
    });
    this.y = 92 + 26;
  }

  summary(text: string) {
    this.font(9.5, "normal", MUTED);
    const lines = this.doc.splitTextToSize(safe(text), CONTENT_W) as string[];
    this.ensure(lines.length * 13 + 10);
    this.doc.text(lines, M, this.y);
    this.y += lines.length * 13 + 10;
  }

  kpis(tiles: { label: string; value: string; note?: string }[]) {
    const perRow = 4;
    const gap = 10;
    const w = (CONTENT_W - gap * (perRow - 1)) / perRow;
    const h = 58;
    for (let i = 0; i < tiles.length; i += perRow) {
      this.ensure(h + gap);
      tiles.slice(i, i + perRow).forEach((t, j) => {
        const x = M + j * (w + gap);
        this.doc.setDrawColor(...HAIRLINE);
        this.doc.setFillColor(255, 255, 255);
        this.doc.roundedRect(x, this.y, w, h, 6, 6, "FD");
        this.font(8, "normal", MUTED);
        this.doc.text(this.fit(t.label.toUpperCase(), w - 20), x + 10, this.y + 16);
        this.font(17, "bold", INK);
        this.doc.text(this.fit(t.value, w - 20), x + 10, this.y + 37);
        if (t.note) {
          this.font(7.5, "normal", FAINT);
          this.doc.text(this.fit(t.note, w - 20), x + 10, this.y + 50);
        }
      });
      this.y += h + gap;
    }
    this.y += 6;
  }

  section(title: string, note?: string) {
    this.ensure(60);
    this.y += 8;
    this.doc.setFillColor(...ACCENT);
    this.doc.rect(M, this.y - 9, 3, 12, "F");
    this.font(12, "bold", INK);
    this.doc.text(safe(title), M + 9, this.y + 1);
    if (note) {
      this.font(8.5, "normal", FAINT);
      this.doc.text(this.fit(note, CONTENT_W * 0.55), PAGE_W - M, this.y + 1, {
        align: "right",
      });
    }
    this.y += 14;
  }

  /** A person's name as a sub-heading inside a section. */
  subheading(left: string, right: string) {
    this.ensure(30);
    this.y += 4;
    this.doc.setFillColor(...ACCENT_SOFT);
    this.doc.rect(M, this.y, CONTENT_W, 18, "F");
    this.font(9.5, "bold", INK);
    this.doc.text(this.fit(left, CONTENT_W * 0.6), M + 7, this.y + 12.5);
    this.font(9, "normal", MUTED);
    this.doc.text(this.fit(right, CONTENT_W * 0.38), PAGE_W - M - 7, this.y + 12.5, {
      align: "right",
    });
    this.y += 18;
  }

  callout(title: string, body: string) {
    const lines = this.doc.splitTextToSize(safe(body), CONTENT_W - 24) as string[];
    const h = 26 + lines.length * 12;
    this.ensure(h + 10);
    this.doc.setFillColor(255, 251, 240);
    this.doc.setDrawColor(240, 223, 180);
    this.doc.roundedRect(M, this.y, CONTENT_W, h, 6, 6, "FD");
    this.font(10, "bold", GOLD);
    this.doc.text(this.fit(title, CONTENT_W - 24), M + 12, this.y + 17);
    this.font(8.5, "normal", MUTED);
    this.doc.text(lines, M + 12, this.y + 31);
    this.y += h + 12;
  }

  empty(text: string) {
    this.ensure(24);
    this.font(9, "normal", FAINT);
    this.doc.text(safe(text), M, this.y + 8);
    this.y += 22;
  }

  table<R>(rows: R[], cols: Column<R>[]) {
    const rowH = 17;
    const pad = 6;
    const widths = cols.map((c) => c.width * CONTENT_W);

    const header = () => {
      this.doc.setFillColor(...ACCENT_SOFT);
      this.doc.rect(M, this.y, CONTENT_W, rowH, "F");
      this.font(7.5, "bold", MUTED);
      let x = M;
      cols.forEach((c, i) => {
        const tx = c.align === "right" ? x + widths[i] - pad : x + pad;
        this.doc.text(
          this.fit(c.header.toUpperCase(), widths[i] - pad * 2),
          tx,
          this.y + 11.5,
          { align: c.align === "right" ? "right" : "left" },
        );
        x += widths[i];
      });
      this.y += rowH;
    };

    this.ensure(rowH * 3);
    header();
    rows.forEach((row, r) => {
      if (this.y + rowH > PAGE_H - M - FOOTER_H) {
        this.doc.addPage();
        this.y = M;
        header();
      }
      if (r % 2 === 1) {
        this.doc.setFillColor(...ZEBRA);
        this.doc.rect(M, this.y, CONTENT_W, rowH, "F");
      }
      let x = M;
      cols.forEach((c, i) => {
        this.font(8.5, i === 0 ? "bold" : "normal", c.color?.(row, r) ?? INK);
        const text = this.fit(c.value(row, r), widths[i] - pad * 2);
        const tx = c.align === "right" ? x + widths[i] - pad : x + pad;
        this.doc.text(text, tx, this.y + 11.5, {
          align: c.align === "right" ? "right" : "left",
        });
        x += widths[i];
      });
      this.doc.setDrawColor(...HAIRLINE);
      this.doc.line(M, this.y + rowH, M + CONTENT_W, this.y + rowH);
      this.y += rowH;
    });
    this.y += 10;
  }

  footers() {
    const { doc } = this;
    const total = doc.getNumberOfPages();
    for (let p = 1; p <= total; p++) {
      doc.setPage(p);
      doc.setDrawColor(...HAIRLINE);
      doc.line(M, PAGE_H - M + 4, PAGE_W - M, PAGE_H - M + 4);
      this.font(7.5, "normal", FAINT);
      doc.text(this.fit(this.caption, CONTENT_W * 0.7), M, PAGE_H - M + 16);
      doc.text(`Page ${p} of ${total}`, PAGE_W - M, PAGE_H - M + 16, {
        align: "right",
      });
    }
  }
}

/* ----------------------------------------------------------------- report */

function windowLabel(from: string | null, to: string | null): string {
  const f = from ? dayjs(from) : null;
  const t = to ? dayjs(to) : null;
  if (!f && !t) return "All time";
  if (f && t) {
    if (f.isSame(t, "day")) return f.format("D MMM YYYY");
    if (f.isSame(t, "year")) return `${f.format("D MMM")} – ${t.format("D MMM YYYY")}`;
    return `${f.format("D MMM YYYY")} – ${t.format("D MMM YYYY")}`;
  }
  return f ? `From ${f.format("D MMM YYYY")}` : `Up to ${t!.format("D MMM YYYY")}`;
}

/** The file name the download lands under. */
export function timeReportFileName(input: TimeReportInput): string {
  const who = input.memberName
    ? `${safe(input.memberName).replace(/\s+/g, "-").toLowerCase()}-`
    : "";
  return `time-report-${who}${dayjs().format("YYYY-MM-DD")}.pdf`;
}

/**
 * Builds the document and hands it back without writing anything, so the same
 * code that produces the download can be rendered and inspected off-browser.
 */
export async function buildTimeReportPdf(input: TimeReportInput): Promise<JsPdf> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const label = windowLabel(input.from, input.to);
  doc.setProperties({
    title: `${input.teamName} — Time report — ${label}`,
    subject: "Time report",
    creator: "Cubes",
  });

  const { members, tasksByMember, projects, totals } = aggregate(input.rows);
  const w = new Writer(doc, `${input.teamName} · ${label} · time report`);

  w.titleBand(input, label);

  if (input.rows.length === 0) {
    w.summary("No time was logged in this window.");
    w.footers();
    return doc;
  }

  const topByTime = members[0];
  w.summary(
    `${totals.memberCount} ${totals.memberCount === 1 ? "person" : "people"} logged ` +
      `${hm(totals.seconds)} across ${totals.taskCount} ${totals.taskCount === 1 ? "task" : "tasks"} ` +
      `in ${totals.entries} ${totals.entries === 1 ? "entry" : "entries"}, over ${totals.activeDays} ` +
      `${totals.activeDays === 1 ? "day" : "days"} with any activity. ` +
      `${pct(totals.billableSeconds, totals.seconds)} of that time is marked billable.`,
  );

  w.kpis([
    { label: "Total time", value: hm(totals.seconds) },
    {
      label: "Billable",
      value: hm(totals.billableSeconds),
      note: `${pct(totals.billableSeconds, totals.seconds)} of logged time`,
    },
    { label: "Tasks worked", value: String(totals.taskCount) },
    {
      label: "People",
      value: String(totals.memberCount),
      note: `${totals.activeDays} active ${totals.activeDays === 1 ? "day" : "days"}`,
    },
  ]);

  /* ------------------------------------------------- who logged the most */

  w.section("Who logged the most", "ranked by time recorded in this window");

  if (topByTime) {
    const share = pct(topByTime.seconds, totals.seconds);
    const runnerUp = members[1];
    const margin = runnerUp
      ? ` — ${hm(topByTime.seconds - runnerUp.seconds)} ahead of ${safe(runnerUp.name)}`
      : "";
    w.callout(
      `Most time logged: ${safe(topByTime.name)}`,
      `${hm(topByTime.seconds)} across ${topByTime.taskCount} ` +
        `${topByTime.taskCount === 1 ? "task" : "tasks"} on ${topByTime.activeDays} ` +
        `${topByTime.activeDays === 1 ? "day" : "days"}, ${share} of the team's total${margin}. ` +
        `This ranks recorded time, which measures effort logged rather than work finished — ` +
        `read it alongside the columns below before drawing a conclusion.`,
    );
  }

  w.table(members, [
    {
      header: "#",
      width: 0.05,
      value: (_r, i) => String(i + 1),
      color: (_r, i) => (i === 0 ? GOLD : INK),
    },
    { header: "Member", width: 0.27, value: (m) => m.name },
    { header: "Time", width: 0.12, align: "right", value: (m) => hm(m.seconds) },
    {
      header: "Share",
      width: 0.09,
      align: "right",
      value: (m) => pct(m.seconds, totals.seconds),
    },
    { header: "Tasks", width: 0.09, align: "right", value: (m) => String(m.taskCount) },
    { header: "Entries", width: 0.1, align: "right", value: (m) => String(m.entries) },
    {
      header: "Active days",
      width: 0.13,
      align: "right",
      value: (m) => String(m.activeDays),
    },
    {
      header: "Avg/day",
      width: 0.15,
      align: "right",
      value: (m) => (m.activeDays ? hm(Math.round(m.seconds / m.activeDays)) : "—"),
    },
  ]);

  /* ----------------------------------------------------- per-member detail */

  w.section(
    "What each person worked on",
    "every task they logged time against, longest first",
  );

  for (const m of members) {
    const tasks = [...(tasksByMember.get(m.user_id)?.values() ?? [])].sort(
      (a, b) => b.seconds - a.seconds,
    );
    w.subheading(
      m.name,
      `${hm(m.seconds)} · ${tasks.length} ${tasks.length === 1 ? "task" : "tasks"} · ` +
        `${m.entries} ${m.entries === 1 ? "entry" : "entries"} · ` +
        `${m.activeDays} active ${m.activeDays === 1 ? "day" : "days"}`,
    );
    if (tasks.length === 0) {
      w.empty("No tasks in this window.");
      continue;
    }
    // Widths are tuned so every header word fits whole at 7.5pt bold —
    // "BILLABLE" and "LAST LOGGED" are the two that run out of room first.
    w.table(tasks, [
      { header: "Task", width: 0.33, value: (t) => t.task_name },
      { header: "Project", width: 0.21, value: (t) => t.project_name },
      {
        header: "Minutes",
        width: 0.1,
        align: "right",
        value: (t) => String(Math.round(t.seconds / 60)),
      },
      { header: "Time", width: 0.11, align: "right", value: (t) => hm(t.seconds) },
      {
        header: "Billable",
        width: 0.11,
        align: "right",
        value: (t) => (t.billableSeconds > 0 ? hm(t.billableSeconds) : "—"),
      },
      {
        header: "Last logged",
        width: 0.14,
        align: "right",
        value: (t) => dayjs(t.lastLogged).format("D MMM"),
      },
    ]);
  }

  /* ------------------------------------------------------------- projects */

  if (projects.length > 0) {
    w.section("Where the time went", "by project");
    w.table(projects, [
      { header: "Project", width: 0.56, value: (p) => p.name },
      { header: "Time", width: 0.22, align: "right", value: (p) => hm(p.seconds) },
      {
        header: "Share",
        width: 0.22,
        align: "right",
        value: (p) => pct(p.seconds, totals.seconds),
      },
    ]);
  }

  w.footers();
  return doc;
}

/** Builds the PDF and triggers the download. */
export async function downloadTimeReportPdf(input: TimeReportInput): Promise<void> {
  const doc = await buildTimeReportPdf(input);
  doc.save(timeReportFileName(input));
}
