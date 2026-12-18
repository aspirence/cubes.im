/**
 * App catalog — the code registry of installable first-party feature apps
 * (mini-applications). Distinct from the App Center *connectors*
 * (app_connections): these are internal apps that store their own data in
 * namespaced `app_<key>_*` tables joined to the core (projects/tasks/teams).
 *
 * Adding a new app (see docs/APPS_PLATFORM.md):
 *   1. add a descriptor here (status 'coming_soon' until its routes exist),
 *   2. add a migration creating app_<key>_* tables that FK into the core with
 *      the shared is_team_member / is_team_admin RLS,
 *   3. build its pages under src/app/(app)/apps/<key>/ and hooks under
 *      src/features/app-<key>/,
 *   4. flip status to 'available'.
 *
 * `installed_apps` (DB) records which apps a team has installed; this catalog is
 * the source of truth for what CAN be installed and how it is described.
 */

/** Core resources an app reads/writes — surfaced to admins at install time. */
export type CoreResource =
  | "projects"
  | "tasks"
  | "members"
  | "time"
  | "clients";

export interface AppDescriptor {
  /** Stable identity; also the `app_<key>_*` table prefix. */
  key: string;
  name: string;
  tagline: string;
  description: string;
  /** Material Symbols Rounded glyph. */
  icon: string;
  color: string;
  category: "Tools" | "Creative" | "Productivity" | "Sales" | "Operations";
  /** Which core data the app touches (shown at install). */
  coreAccess: CoreResource[];
  /** The app's route subtree; only meaningful when status is 'available'. */
  route: string;
  status: "available" | "coming_soon";
  /** Surfaced in the App Center's Featured section. */
  featured?: boolean;
}

export const APP_CATALOG: AppDescriptor[] = [
  {
    key: "team_pulse",
    name: "Team Pulse",
    tagline: "Live view of who's working on what — with focus rules",
    description:
      "One screen for the whole team: who's working on which task right now (with a live timer), what's queued next for each person, and who has nothing lined up. Activating it also enables focus rules — limited members keep one task In Progress at a time, and the timer starts/stops automatically as tasks move through the Active stage.",
    icon: "monitor_heart",
    color: "#d97706",
    category: "Operations",
    coreAccess: ["tasks", "members", "time"],
    route: "/apps/team-pulse",
    status: "available",
    featured: true,
  },
  {
    key: "hr",
    name: "HR",
    tagline: "People operations, attendance, leave, and payroll in one place",
    description:
      "Run your internal HR workspace inside Cubes with employees, org chart, onboarding, attendance, leave, payroll, and reports behind one installable app.",
    icon: "group",
    color: "#4a4ad0",
    category: "Operations",
    coreAccess: ["members", "time"],
    route: "/hr/dashboard",
    status: "available",
    featured: true,
  },
  {
    key: "whiteboard",
    name: "Whiteboard",
    tagline: "An infinite canvas for sketches, diagrams, and brainstorms",
    description:
      "A full-featured whiteboard powered by Excalidraw — draw shapes, arrows, text and freehand sketches on an infinite canvas, drop in images, and keep multiple boards. Great for wireframes, flowcharts, and quick brainstorms. Boards autosave in your browser (shared, team-wide boards are on the roadmap).",
    icon: "gesture",
    color: "#7c5cff",
    category: "Creative",
    coreAccess: [],
    route: "/apps/whiteboard",
    status: "available",
    featured: true,
  },
  {
    key: "files",
    name: "Files",
    tagline: "Internal file sharing with per-file permissions",
    description:
      "Share files with your team — organized per project with folders, view-only or downloadable, optional watermark overlays, and one-click publish. Videos jump straight into Video Review.",
    icon: "folder_shared",
    color: "#2f9c9c",
    category: "Tools",
    coreAccess: ["projects", "members"],
    route: "/apps/files",
    status: "available",
    featured: true,
  },
  {
    key: "video_review",
    name: "Video Review",
    tagline: "Frame-accurate feedback on project videos",
    description:
      "Upload cuts to a project, leave timestamped comments, and resolve notes — feedback lives alongside the project's tasks.",
    icon: "movie",
    color: "#e0559b",
    category: "Tools",
    coreAccess: ["projects", "tasks", "members"],
    route: "/apps/video-review",
    status: "available",
    featured: true,
  },
  {
    key: "content_studio",
    name: "Content Studio",
    tagline: "Plan, schedule, and track everything you publish",
    description:
      "A Postiz-inspired content workspace for campaigns, publishing calendars, approval-ready queues, internal media reuse, and project-linked publishing work — social posts, blog posts, newsletters, video and podcasts in one place.",
    icon: "campaign",
    color: "#ff7a45",
    category: "Creative",
    coreAccess: ["projects", "tasks", "members"],
    route: "/apps/content-studio",
    status: "available",
    featured: true,
  },
  {
    key: "sheets",
    name: "Sheets",
    tagline: "Spreadsheets that stay in step with your work and Google Sheets",
    description:
      "Build sheets from templates or your own columns, bind them to tasks or Content Studio data, and keep them in two-way sync with Google Sheets — on a schedule or on demand.",
    icon: "table_view",
    color: "#1e9e6a",
    category: "Productivity",
    coreAccess: ["projects", "tasks", "members"],
    route: "/apps/sheets",
    status: "available",
    featured: true,
  },
  {
    key: "management",
    name: "Management",
    tagline: "Biometric attendance, shifts, leave and payroll in one place",
    description:
      "Run the workforce off the punch log: fingerprint machines and enrolment, a live attendance board, shifts and roster, leave and holidays, approvals, payroll with settlements, and the muster and day-wise reports that come out of them. Keeps its own employee register, so it runs alongside the HR module without touching it.",
    icon: "fingerprint",
    color: "#040b9c",
    category: "Operations",
    coreAccess: ["members"],
    route: "/apps/management",
    status: "available",
  },
  {
    key: "client",
    name: "Client",
    tagline: "Give the client a way in — numbers, approvals and requests",
    description:
      "Install it on a project, share it with the client's email, and they sign in with a one-time link to see the work you chose to show, approve what needs approving, and raise requests that land on your board as real tasks.",
    icon: "handshake",
    color: "#0f8f7a",
    category: "Operations",
    coreAccess: ["projects", "tasks", "clients"],
    route: "/apps/client",
    status: "available",
    featured: true,
  },
  {
    key: "client_portal",
    name: "Client Portal",
    tagline: "A read-only window for clients into their projects",
    description:
      "Give a client a scoped, read-only view of the projects tied to them — status, milestones, and shared updates.",
    icon: "handshake",
    color: "#4a4ad0",
    category: "Sales",
    coreAccess: ["projects", "clients", "tasks"],
    route: "/apps/client-portal",
    status: "available",
    featured: true,
  },
  {
    key: "crm",
    name: "Cubes CRM",
    tagline: "Leads, campaigns, and a deal pipeline — your marketing lead desk",
    description:
      "A Twenty-inspired CRM inside Cubes: contacts and companies with rich profiles, a drag-and-drop deal pipeline where every lead carries its own status (new, contacted, qualified, junk…), paid campaigns with daily spend so every lead has a cost, personal reminders that fire a real notification when they're due, CRM tasks and notes attached to any record, and a full activity timeline. Access is owner-controlled — the workspace owner installs it and grants CRM access to the admins who run sales.",
    icon: "hub",
    color: "#0ea5e9",
    category: "Sales",
    coreAccess: ["clients", "members"],
    route: "/crm/dashboard",
    status: "available",
    featured: true,
  },
  {
    key: "mcp",
    name: "MCP",
    tagline: "Connect Claude directly to your workspace",
    description:
      "Run an MCP server for this workspace so Claude (Claude Code, Claude Desktop) can list projects, create and update tasks, mark work done, and comment — with a personal access token scoped to this workspace.",
    icon: "smart_toy",
    color: "#c96442",
    category: "Tools",
    coreAccess: ["projects", "tasks", "members"],
    route: "/apps/mcp",
    status: "available",
    featured: true,
  },
  {
    key: "data_manager",
    name: "Data Manager",
    tagline: "Backup, restore, and clear workspace data",
    description:
      "The workspace owner's toolkit: download a portable backup of projects, tasks, statuses and labels; restore a backup into any workspace; or wipe the workspace clean — after a type-to-confirm guard.",
    icon: "settings_backup_restore",
    color: "#b45309",
    category: "Operations",
    coreAccess: ["projects", "tasks", "members", "clients"],
    route: "/apps/data-manager",
    status: "available",
  },
  {
    key: "docs",
    name: "Docs",
    tagline: "Lightweight docs attached to projects",
    description:
      "Write and organize documents inside a project so knowledge lives next to the work.",
    icon: "description",
    color: "#2bb3a3",
    category: "Productivity",
    coreAccess: ["projects"],
    route: "/apps/docs",
    status: "coming_soon",
  },
];

export const appByKey = (key: string): AppDescriptor | undefined =>
  APP_CATALOG.find((a) => a.key === key);
