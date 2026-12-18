-- =============================================================================
-- Management app — attendance, biometric devices, shifts, leaves, payroll
-- =============================================================================
-- A port of the standalone "Aspirence Management" dashboard into an installable
-- feature app (docs/APPS_PLATFORM.md). It is deliberately SEPARATE from the
-- hr_* module: nothing here reads or writes an hr_ table, and the two can run
-- side by side without either knowing about the other.
--
-- The app keeps its own employee register (app_management_employees) rather
-- than borrowing hr_employees, because its records carry device-facing fields
-- (enrol id, punch state, biometric flags) that the HR module has no notion of.
-- A record MAY be linked to a Cubes member through team_member_id when the two
-- are the same person, which is what lets the app show a real avatar and name;
-- the link is optional, so an employee who has no Cubes login still works.
--
-- Everything is scoped by team_id with the shared helpers: read =
-- is_team_member, write = is_team_admin, because every surface here is an
-- administrative one (payroll figures, salary, biometric enrolment). The one
-- exception is app_management_punches, which a member may insert into so a
-- mobile or manual punch can be recorded by the person punching.
--
-- Re-runnable: create … if not exists / drop policy if exists. Purely
-- additive — no existing table or row is touched.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Settings — one row per team: the organisation, its payroll rules, and the
--    device policy that every biometric machine obeys.
-- -----------------------------------------------------------------------------
create table if not exists public.app_management_settings (
    team_id              uuid not null,
    -- Organisation
    org_name             text not null default '',
    org_code             text not null default '',
    support_phone        text not null default '',
    -- Payroll rules (percentages are whole numbers: 50 = 50%)
    basic_pct            numeric not null default 50,
    hra_pct              numeric not null default 40,
    pf_pct               numeric not null default 12,
    pf_wage_ceiling      numeric not null default 15000,
    pt_amount            numeric not null default 200,
    pt_exempt_below      numeric not null default 12000,
    -- 0 = Sunday, matching JavaScript's getDay()
    week_off_day         smallint not null default 0,
    standard_shift_hours numeric not null default 9,
    -- Device policy
    auto_sync            boolean not null default true,
    sync_interval_mins   integer not null default 5,
    auto_checkout_hours  integer not null default 14,
    offline_buffer       boolean not null default true,
    -- A second punch inside this window is the same finger read twice.
    duplicate_window_secs integer not null default 60,
    -- 'auto' alternates in/out through the day; 'device' trusts what the
    -- machine sent. See the direction note on app_management_punches.
    direction_mode       text not null default 'auto',
    late_grace_mins      integer not null default 15,
    mark_late            boolean not null default true,
    half_day_after_mins  integer not null default 240,
    full_day_mins        integer not null default 540,
    -- Which methods a punch may arrive by, e.g. {finger,mobile,manual}.
    allowed_methods      text[] not null default array['finger','mobile','manual']::text[],
    push_url             text not null default '',
    seed_demo_punches    boolean not null default false,
    updated_at           timestamptz not null default now(),
    constraint app_management_settings_pk primary key (team_id),
    constraint app_management_settings_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_settings_direction_check
        check (direction_mode in ('auto', 'device')),
    constraint app_management_settings_week_off_check
        check (week_off_day between 0 and 6)
);

alter table public.app_management_settings enable row level security;

drop policy if exists app_management_settings_select on public.app_management_settings;
create policy app_management_settings_select on public.app_management_settings
    for select to authenticated using (public.is_team_member(team_id));

drop policy if exists app_management_settings_write on public.app_management_settings;
create policy app_management_settings_write on public.app_management_settings
    for all to authenticated
    using (public.is_team_admin(team_id))
    with check (public.is_team_admin(team_id));


-- -----------------------------------------------------------------------------
-- 2. Branches, departments, designations — the org skeleton every other table
--    points at.
-- -----------------------------------------------------------------------------
create table if not exists public.app_management_branches (
    id        uuid default gen_random_uuid() not null,
    team_id   uuid not null,
    name      text not null,
    city      text not null default '',
    address   text not null default '',
    -- The head office; reports that say "all branches" still sort this first.
    is_master boolean not null default false,
    created_at timestamptz not null default now(),
    constraint app_management_branches_pk primary key (id),
    constraint app_management_branches_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_branches_name_check
        check (char_length(name) between 1 and 160)
);
create index if not exists app_management_branches_team_index
    on public.app_management_branches (team_id);

create table if not exists public.app_management_departments (
    id      uuid default gen_random_uuid() not null,
    team_id uuid not null,
    name    text not null,
    code    text not null default '',
    head    text not null default '',
    created_at timestamptz not null default now(),
    constraint app_management_departments_pk primary key (id),
    constraint app_management_departments_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_departments_name_check
        check (char_length(name) between 1 and 160),
    constraint app_management_departments_unique unique (team_id, name)
);

create table if not exists public.app_management_designations (
    id            uuid default gen_random_uuid() not null,
    team_id       uuid not null,
    name          text not null,
    department_id uuid,
    -- Drives the org chart: a Lead sits above a Senior above an Associate.
    level         text not null default 'Associate',
    created_at    timestamptz not null default now(),
    constraint app_management_designations_pk primary key (id),
    constraint app_management_designations_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_designations_dept_fk
        foreign key (department_id) references public.app_management_departments (id)
        on delete set null,
    constraint app_management_designations_level_check
        check (level in ('Lead', 'Senior', 'Associate')),
    constraint app_management_designations_unique unique (team_id, name)
);


-- -----------------------------------------------------------------------------
-- 3. Shifts
-- -----------------------------------------------------------------------------
create table if not exists public.app_management_shifts (
    id                   uuid default gen_random_uuid() not null,
    team_id              uuid not null,
    name                 text not null,
    -- Null on both = an open shift: the person may start whenever, so nothing
    -- is ever "late" against it.
    start_time           time,
    end_time             time,
    grace_mins           integer not null default 15,
    half_day_after_mins  integer not null default 240,
    created_at           timestamptz not null default now(),
    constraint app_management_shifts_pk primary key (id),
    constraint app_management_shifts_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_shifts_name_check
        check (char_length(name) between 1 and 120),
    constraint app_management_shifts_unique unique (team_id, name)
);


-- -----------------------------------------------------------------------------
-- 4. Employees — the app's own register.
-- -----------------------------------------------------------------------------
create table if not exists public.app_management_employees (
    id             uuid default gen_random_uuid() not null,
    team_id        uuid not null,
    -- The code people actually use for each other ("AW107"). Unique per team
    -- because every report, punch and payslip is read against it.
    emp_code       text not null,
    name           text not null,
    -- Optional bridge to a Cubes member; null for staff with no login.
    team_member_id uuid,
    designation    text not null default '',
    department_id  uuid,
    branch_id      uuid,
    shift_id       uuid,
    -- Monthly gross in INR. Payroll derives every other figure from it.
    ctc            numeric not null default 0,
    doj            date,
    mobile         text not null default '',
    email          text not null default '',
    -- False = no finger enrolled yet; the dashboard counts these.
    fingerprint    boolean not null default false,
    active         boolean not null default true,
    -- Seeded stand-in rather than a real person; shown with a "demo" tag so a
    -- half-filled register is never mistaken for a complete one.
    is_placeholder boolean not null default false,
    created_at     timestamptz not null default now(),
    updated_at     timestamptz not null default now(),
    constraint app_management_employees_pk primary key (id),
    constraint app_management_employees_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_employees_member_fk
        foreign key (team_member_id) references public.team_members (id)
        on delete set null,
    constraint app_management_employees_dept_fk
        foreign key (department_id) references public.app_management_departments (id)
        on delete set null,
    constraint app_management_employees_branch_fk
        foreign key (branch_id) references public.app_management_branches (id)
        on delete set null,
    constraint app_management_employees_shift_fk
        foreign key (shift_id) references public.app_management_shifts (id)
        on delete set null,
    constraint app_management_employees_code_check
        check (char_length(emp_code) between 1 and 40),
    constraint app_management_employees_name_check
        check (char_length(name) between 1 and 160),
    constraint app_management_employees_code_unique unique (team_id, emp_code)
);
create index if not exists app_management_employees_team_index
    on public.app_management_employees (team_id) where active;
create index if not exists app_management_employees_dept_index
    on public.app_management_employees (department_id);


-- -----------------------------------------------------------------------------
-- 5. Biometric devices and enrolment
-- -----------------------------------------------------------------------------
create table if not exists public.app_management_devices (
    id         uuid default gen_random_uuid() not null,
    team_id    uuid not null,
    branch_id  uuid,
    name       text not null,
    -- What the machine calls itself. A punch arrives carrying this and nothing
    -- else that identifies the hardware, so it has to be unique per team.
    serial     text not null,
    model      text not null default '',
    device_type text not null default 'fingerprint',
    mac        text not null default '',
    ip         text not null default '',
    port       integer not null default 4370,
    -- 'push': the device posts to us (ADMS). 'pull': we poll it over the LAN.
    mode       text not null default 'push',
    status     text not null default 'online',
    capacity   integer not null default 3000,
    last_sync_at  timestamptz,
    last_punch_at timestamptz,
    note       text not null default '',
    created_at timestamptz not null default now(),
    constraint app_management_devices_pk primary key (id),
    constraint app_management_devices_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_devices_branch_fk
        foreign key (branch_id) references public.app_management_branches (id)
        on delete set null,
    constraint app_management_devices_serial_unique unique (team_id, serial),
    constraint app_management_devices_type_check
        check (device_type in ('fingerprint', 'face', 'card', 'hybrid')),
    constraint app_management_devices_mode_check
        check (mode in ('push', 'pull')),
    constraint app_management_devices_status_check
        check (status in ('online', 'offline', 'error')),
    -- A pull device we cannot reach is a device we cannot poll.
    constraint app_management_devices_pull_needs_ip
        check (mode <> 'pull' or char_length(ip) > 0)
);

create table if not exists public.app_management_enrollments (
    id          uuid default gen_random_uuid() not null,
    team_id     uuid not null,
    employee_id uuid not null,
    device_id   uuid not null,
    -- The user id INSIDE the machine. This is the only thing a punch carries
    -- to say who it was, so two people on one device cannot share one.
    enroll_id   text not null,
    fingers     smallint not null default 0,
    enrolled    boolean not null default false,
    enrolled_on date,
    quality     text not null default '',
    card        text not null default '',
    note        text not null default '',
    created_at  timestamptz not null default now(),
    constraint app_management_enrollments_pk primary key (id),
    constraint app_management_enrollments_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_enrollments_employee_fk
        foreign key (employee_id) references public.app_management_employees (id)
        on delete cascade,
    constraint app_management_enrollments_device_fk
        foreign key (device_id) references public.app_management_devices (id)
        on delete cascade,
    constraint app_management_enrollments_enroll_unique
        unique (device_id, enroll_id),
    constraint app_management_enrollments_employee_device_unique
        unique (employee_id, device_id)
);
create index if not exists app_management_enrollments_team_index
    on public.app_management_enrollments (team_id);


-- -----------------------------------------------------------------------------
-- 6. Punches — the record of truth. Check-in, working hours, break and late
--    are all derived from this table and never stored on the employee.
-- -----------------------------------------------------------------------------
create table if not exists public.app_management_punches (
    id          uuid default gen_random_uuid() not null,
    team_id     uuid not null,
    employee_id uuid not null,
    device_id   uuid,
    punched_at  timestamptz not null,
    -- Stored as sent. A device that offline-buffers can deliver punches out of
    -- order, so the UI re-derives in/out by time rather than trusting a count;
    -- 'auto' means "we worked it out", in/out mean the machine told us.
    direction   text not null default 'auto',
    method      text not null default 'finger',
    -- Where it came from: the device itself, a person typing it in, or the
    -- simulator on the punch log page.
    source      text not null default 'device',
    is_demo     boolean not null default false,
    created_by  uuid default auth.uid(),
    created_at  timestamptz not null default now(),
    constraint app_management_punches_pk primary key (id),
    constraint app_management_punches_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_punches_employee_fk
        foreign key (employee_id) references public.app_management_employees (id)
        on delete cascade,
    constraint app_management_punches_device_fk
        foreign key (device_id) references public.app_management_devices (id)
        on delete set null,
    constraint app_management_punches_created_by_fk
        foreign key (created_by) references public.users (id) on delete set null,
    constraint app_management_punches_direction_check
        check (direction in ('auto', 'in', 'out')),
    constraint app_management_punches_method_check
        check (method in ('finger', 'face', 'card', 'mobile', 'manual')),
    constraint app_management_punches_source_check
        check (source in ('device', 'manual', 'simulated', 'import'))
);
-- Every read of this table is "one employee, one day" or "this team, today".
create index if not exists app_management_punches_team_time_index
    on public.app_management_punches (team_id, punched_at desc);
create index if not exists app_management_punches_employee_time_index
    on public.app_management_punches (employee_id, punched_at);


-- -----------------------------------------------------------------------------
-- 7. Holidays and leave
-- -----------------------------------------------------------------------------
create table if not exists public.app_management_holiday_templates (
    id      uuid default gen_random_uuid() not null,
    team_id uuid not null,
    name    text not null,
    year    integer not null,
    note    text not null default '',
    created_at timestamptz not null default now(),
    constraint app_management_holiday_templates_pk primary key (id),
    constraint app_management_holiday_templates_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade
);

create table if not exists public.app_management_holidays (
    id          uuid default gen_random_uuid() not null,
    team_id     uuid not null,
    template_id uuid,
    -- "MM-DD": these repeat every year. A festival that moves gets a row per
    -- year in its own template instead.
    month_day   text not null,
    name        text not null,
    constraint app_management_holidays_pk primary key (id),
    constraint app_management_holidays_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_holidays_template_fk
        foreign key (template_id) references public.app_management_holiday_templates (id)
        on delete cascade,
    constraint app_management_holidays_md_check
        check (month_day ~ '^[0-1][0-9]-[0-3][0-9]$')
);

create table if not exists public.app_management_leave_types (
    id           uuid default gen_random_uuid() not null,
    team_id      uuid not null,
    name         text not null,
    code         text not null,
    annual_days  numeric not null default 0,
    paid         boolean not null default true,
    -- Unused balance rolls into next year, capped at carry_max. Off for CL/SL,
    -- which lapse on 31 December.
    carry_forward boolean not null default false,
    carry_max    numeric not null default 0,
    created_at   timestamptz not null default now(),
    constraint app_management_leave_types_pk primary key (id),
    constraint app_management_leave_types_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_leave_types_code_unique unique (team_id, code)
);

-- Which holiday calendar an employee follows. Leave types apply team-wide, so
-- only the holiday side needs assigning.
create table if not exists public.app_management_holiday_assignments (
    employee_id uuid not null,
    team_id     uuid not null,
    template_id uuid not null,
    constraint app_management_holiday_assignments_pk primary key (employee_id),
    constraint app_management_holiday_assignments_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_holiday_assignments_employee_fk
        foreign key (employee_id) references public.app_management_employees (id)
        on delete cascade,
    constraint app_management_holiday_assignments_template_fk
        foreign key (template_id) references public.app_management_holiday_templates (id)
        on delete cascade
);


-- -----------------------------------------------------------------------------
-- 8. Approvals
-- -----------------------------------------------------------------------------
create table if not exists public.app_management_approvals (
    id          uuid default gen_random_uuid() not null,
    team_id     uuid not null,
    employee_id uuid not null,
    request_type text not null,
    detail      text not null default '',
    status      text not null default 'pending',
    raised_at   timestamptz not null default now(),
    decided_at  timestamptz,
    decided_by  uuid,
    constraint app_management_approvals_pk primary key (id),
    constraint app_management_approvals_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_approvals_employee_fk
        foreign key (employee_id) references public.app_management_employees (id)
        on delete cascade,
    constraint app_management_approvals_decided_by_fk
        foreign key (decided_by) references public.users (id) on delete set null,
    constraint app_management_approvals_type_check
        check (request_type in ('leave', 'regularisation', 'overtime', 'advance')),
    constraint app_management_approvals_status_check
        check (status in ('pending', 'approved', 'rejected'))
);
create index if not exists app_management_approvals_team_status_index
    on public.app_management_approvals (team_id, status);


-- -----------------------------------------------------------------------------
-- 9. Payroll
-- -----------------------------------------------------------------------------
create table if not exists public.app_management_payroll_groups (
    id            uuid default gen_random_uuid() not null,
    team_id       uuid not null,
    name          text not null,
    cycle         text not null default 'Monthly',
    pay_day       smallint not null default 7,
    basic_pct     numeric not null default 50,
    pf_applicable boolean not null default true,
    pt_applicable boolean not null default true,
    created_at    timestamptz not null default now(),
    constraint app_management_payroll_groups_pk primary key (id),
    constraint app_management_payroll_groups_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_payroll_groups_name_unique unique (team_id, name)
);

-- Which group an employee is paid under.
create table if not exists public.app_management_payroll_assignments (
    employee_id uuid not null,
    team_id     uuid not null,
    group_id    uuid not null,
    constraint app_management_payroll_assignments_pk primary key (employee_id),
    constraint app_management_payroll_assignments_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_payroll_assignments_employee_fk
        foreign key (employee_id) references public.app_management_employees (id)
        on delete cascade,
    constraint app_management_payroll_assignments_group_fk
        foreign key (group_id) references public.app_management_payroll_groups (id)
        on delete cascade
);

create table if not exists public.app_management_payroll_runs (
    id           uuid default gen_random_uuid() not null,
    team_id      uuid not null,
    -- First day of the month being paid; the month is the unit of a run.
    period_month date not null,
    finalized    boolean not null default false,
    finalized_at timestamptz,
    finalized_by uuid,
    -- Totals are frozen on the run rather than recomputed, so a finalised month
    -- keeps reading the same after attendance is later corrected.
    employees    integer not null default 0,
    earned_gross numeric not null default 0,
    deductions   numeric not null default 0,
    net_payable  numeric not null default 0,
    created_at   timestamptz not null default now(),
    constraint app_management_payroll_runs_pk primary key (id),
    constraint app_management_payroll_runs_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_payroll_runs_finalized_by_fk
        foreign key (finalized_by) references public.users (id) on delete set null,
    constraint app_management_payroll_runs_month_unique unique (team_id, period_month)
);

create table if not exists public.app_management_payslips (
    id           uuid default gen_random_uuid() not null,
    team_id      uuid not null,
    run_id       uuid not null,
    employee_id  uuid not null,
    paid_days    numeric not null default 0,
    gross        numeric not null default 0,
    basic        numeric not null default 0,
    hra          numeric not null default 0,
    special      numeric not null default 0,
    earned_gross numeric not null default 0,
    pf           numeric not null default 0,
    pt           numeric not null default 0,
    net_pay      numeric not null default 0,
    constraint app_management_payslips_pk primary key (id),
    constraint app_management_payslips_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_payslips_run_fk
        foreign key (run_id) references public.app_management_payroll_runs (id)
        on delete cascade,
    constraint app_management_payslips_employee_fk
        foreign key (employee_id) references public.app_management_employees (id)
        on delete cascade,
    constraint app_management_payslips_unique unique (run_id, employee_id)
);

-- A manual correction to one employee's day. Attendance Master, the reports and
-- payroll all read these on top of what the punches say, which is why they are
-- a list of overrides rather than edits to the underlying record.
create table if not exists public.app_management_attendance_overrides (
    id          uuid default gen_random_uuid() not null,
    team_id     uuid not null,
    employee_id uuid not null,
    on_date     date not null,
    status      text not null,
    note        text not null default '',
    created_by  uuid default auth.uid(),
    created_at  timestamptz not null default now(),
    constraint app_management_attendance_overrides_pk primary key (id),
    constraint app_management_attendance_overrides_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_attendance_overrides_employee_fk
        foreign key (employee_id) references public.app_management_employees (id)
        on delete cascade,
    constraint app_management_attendance_overrides_created_by_fk
        foreign key (created_by) references public.users (id) on delete set null,
    constraint app_management_attendance_overrides_status_check
        check (status in ('P', 'HD', 'A', 'L', 'WO', 'H')),
    constraint app_management_attendance_overrides_unique
        unique (employee_id, on_date)
);


-- -----------------------------------------------------------------------------
-- 10. Settlements
-- -----------------------------------------------------------------------------
create table if not exists public.app_management_loans (
    id            uuid default gen_random_uuid() not null,
    team_id       uuid not null,
    employee_id   uuid not null,
    kind          text not null default 'loan',
    amount        numeric not null default 0,
    tenure_months integer not null default 1,
    emi           numeric not null default 0,
    recovered     numeric not null default 0,
    started_on    date,
    note          text not null default '',
    created_at    timestamptz not null default now(),
    constraint app_management_loans_pk primary key (id),
    constraint app_management_loans_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_loans_employee_fk
        foreign key (employee_id) references public.app_management_employees (id)
        on delete cascade,
    constraint app_management_loans_kind_check check (kind in ('loan', 'advance')),
    constraint app_management_loans_tenure_check check (tenure_months >= 1)
);

create table if not exists public.app_management_arrears (
    id           uuid default gen_random_uuid() not null,
    team_id      uuid not null,
    employee_id  uuid not null,
    period_month date not null,
    amount       numeric not null default 0,
    status       text not null default 'pending',
    note         text not null default '',
    created_at   timestamptz not null default now(),
    constraint app_management_arrears_pk primary key (id),
    constraint app_management_arrears_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_arrears_employee_fk
        foreign key (employee_id) references public.app_management_employees (id)
        on delete cascade,
    constraint app_management_arrears_status_check
        check (status in ('pending', 'paid'))
);


-- -----------------------------------------------------------------------------
-- 11. Per-employee records that are one row each: verification, probation and
--     what the person is allowed to punch with.
-- -----------------------------------------------------------------------------
create table if not exists public.app_management_bgv (
    employee_id  uuid not null,
    team_id      uuid not null,
    status       text not null default 'not-started',
    agency       text not null default '',
    requested_on date,
    completed_on date,
    remark       text not null default '',
    constraint app_management_bgv_pk primary key (employee_id),
    constraint app_management_bgv_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_bgv_employee_fk
        foreign key (employee_id) references public.app_management_employees (id)
        on delete cascade,
    constraint app_management_bgv_status_check
        check (status in ('not-started', 'in-progress', 'verified', 'flagged'))
);

create table if not exists public.app_management_probation (
    employee_id uuid not null,
    team_id     uuid not null,
    months      integer not null default 3,
    start_date  date,
    status      text not null default 'ongoing',
    remark      text not null default '',
    constraint app_management_probation_pk primary key (employee_id),
    constraint app_management_probation_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_probation_employee_fk
        foreign key (employee_id) references public.app_management_employees (id)
        on delete cascade,
    constraint app_management_probation_status_check
        check (status in ('ongoing', 'confirmed', 'extended'))
);

create table if not exists public.app_management_attendance_permissions (
    employee_id  uuid not null,
    team_id      uuid not null,
    mobile_punch boolean not null default true,
    geo_punch    boolean not null default false,
    manual_entry boolean not null default false,
    overtime     boolean not null default false,
    constraint app_management_attendance_permissions_pk primary key (employee_id),
    constraint app_management_attendance_permissions_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_attendance_permissions_employee_fk
        foreign key (employee_id) references public.app_management_employees (id)
        on delete cascade
);


-- =============================================================================
-- RLS — read for members, write for admins, applied the same way to every
-- table above. The loop keeps the policy identical everywhere rather than
-- restating it twenty times and letting one drift.
-- =============================================================================
do $$
declare
    t text;
    admin_write_tables text[] := array[
        'app_management_branches',
        'app_management_departments',
        'app_management_designations',
        'app_management_shifts',
        'app_management_employees',
        'app_management_devices',
        'app_management_enrollments',
        'app_management_holiday_templates',
        'app_management_holidays',
        'app_management_leave_types',
        'app_management_holiday_assignments',
        'app_management_approvals',
        'app_management_payroll_groups',
        'app_management_payroll_assignments',
        'app_management_payroll_runs',
        'app_management_payslips',
        'app_management_attendance_overrides',
        'app_management_loans',
        'app_management_arrears',
        'app_management_bgv',
        'app_management_probation',
        'app_management_attendance_permissions'
    ];
begin
    foreach t in array admin_write_tables loop
        execute format('alter table public.%I enable row level security', t);

        execute format('drop policy if exists %I on public.%I', t || '_select', t);
        execute format(
            'create policy %I on public.%I for select to authenticated '
            'using (public.is_team_member(team_id))', t || '_select', t);

        execute format('drop policy if exists %I on public.%I', t || '_write', t);
        execute format(
            'create policy %I on public.%I for all to authenticated '
            'using (public.is_team_admin(team_id)) '
            'with check (public.is_team_admin(team_id))', t || '_write', t);

        execute format('grant select, insert, update, delete on public.%I to authenticated', t);
        execute format('grant all on public.%I to service_role', t);
        execute format('revoke all on public.%I from anon', t);
    end loop;
end $$;

-- Punches are the exception: a member may record their own punch (mobile or
-- manual), so inserting is open to any member of the team. Editing history
-- stays with admins, because a changed punch changes a payslip.
alter table public.app_management_punches enable row level security;

drop policy if exists app_management_punches_select on public.app_management_punches;
create policy app_management_punches_select on public.app_management_punches
    for select to authenticated using (public.is_team_member(team_id));

drop policy if exists app_management_punches_insert on public.app_management_punches;
create policy app_management_punches_insert on public.app_management_punches
    for insert to authenticated
    with check (public.is_team_member(team_id)
                and (created_by is null or created_by = auth.uid()));

drop policy if exists app_management_punches_update on public.app_management_punches;
create policy app_management_punches_update on public.app_management_punches
    for update to authenticated
    using (public.is_team_admin(team_id))
    with check (public.is_team_admin(team_id));

drop policy if exists app_management_punches_delete on public.app_management_punches;
create policy app_management_punches_delete on public.app_management_punches
    for delete to authenticated using (public.is_team_admin(team_id));

grant select, insert, update, delete on public.app_management_punches to authenticated;
grant all on public.app_management_punches to service_role;
revoke all on public.app_management_punches from anon;

grant select, insert, update, delete on public.app_management_settings to authenticated;
grant all on public.app_management_settings to service_role;
revoke all on public.app_management_settings from anon;
