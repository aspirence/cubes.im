-- =============================================================================
-- Management — what the three Manage Shifts screens need.
--
-- Shifts already exist as a name and a window. What they lack is everything
-- the list screen shows about them: a colour to recognise them by, a break to
-- subtract, which one is the default, and when they last changed. Shift
-- Assignment needs somewhere to keep each person's week offs, and the Roster
-- needs a row per person per day.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. A shift gains the things a list of shifts shows.
-- -----------------------------------------------------------------------------

-- The swatch and the chip. A roster of five shifts is read by colour long
-- before it is read by name, which is why this is per shift and not a theme.
alter table public.app_management_shifts
    add column if not exists color text not null default '#d3e2f2';
alter table public.app_management_shifts
    drop constraint if exists app_management_shifts_color_check;
alter table public.app_management_shifts
    add constraint app_management_shifts_color_check
    check (color ~ '^#[0-9a-fA-F]{6}$');

-- Unpaid break inside the window. 0 means none is deducted, which the screen
-- says as "Not Assigned" rather than "0h 00m" — they are different claims.
alter table public.app_management_shifts
    add column if not exists break_minutes integer not null default 0;
alter table public.app_management_shifts
    drop constraint if exists app_management_shifts_break_check;
alter table public.app_management_shifts
    add constraint app_management_shifts_break_check
    check (break_minutes between 0 and 480);

-- The one a new employee gets. Enforced as at most one per team below.
alter table public.app_management_shifts
    add column if not exists is_default boolean not null default false;

-- Shipped with the module rather than made by this team: the open shift. It
-- can be assigned but not renamed or deleted, because attendance already
-- recorded against it has to keep meaning what it meant.
alter table public.app_management_shifts
    add column if not exists is_system boolean not null default false;

alter table public.app_management_shifts
    add column if not exists updated_at timestamptz not null default now();

-- "The default" is a single answer, so two of them is a bug, not a richer
-- setting. The database refuses rather than letting the screen police it.
drop index if exists public.app_management_shifts_one_default;
create unique index app_management_shifts_one_default
    on public.app_management_shifts (team_id) where is_default;

-- -----------------------------------------------------------------------------
-- 2. Week offs, per person.
--
-- Settings already holds one team-wide week-off day, and it stays: it is what
-- a new employee starts from and what the attendance grid falls back to. This
-- is the override, because the one person who works Sundays and rests Tuesdays
-- is the reason the column on the Shift Assignment screen exists at all.
--
-- Empty array means "no override, use the team's day" — which is different
-- from an array that is deliberately empty, so "works every day" is stored as
-- the explicit {7}: a day number no weekday uses.
-- -----------------------------------------------------------------------------
alter table public.app_management_employees
    add column if not exists week_offs smallint[] not null default '{}';

alter table public.app_management_employees
    drop constraint if exists app_management_employees_weekoff_check;
alter table public.app_management_employees
    add constraint app_management_employees_weekoff_check
    check (
        array_length(week_offs, 1) is null
        or (array_length(week_offs, 1) <= 7
            and week_offs <@ array[0,1,2,3,4,5,6,7]::smallint[])
    );

-- -----------------------------------------------------------------------------
-- 3. The roster: one row per person per day, and only where someone has
--    actually decided something.
--
-- Deliberately sparse. A year of fifty people is eighteen thousand rows if
-- every day is written down, nearly all of them repeating the standing
-- assignment on the employee. A row here means "this day is different" — a
-- swapped shift, a moved week off — and everything else falls through to the
-- employee's own shift, which is what the grid shows in grey.
-- -----------------------------------------------------------------------------
create table if not exists public.app_management_roster (
    team_id     uuid not null,
    employee_id uuid not null,
    on_date     date not null,
    -- Null with week_off false means "no shift this day" — an explicit blank,
    -- not an absent decision. An absent decision has no row.
    shift_id    uuid,
    week_off    boolean not null default false,
    note        text not null default '',
    updated_at  timestamptz not null default now(),
    constraint app_management_roster_pk primary key (employee_id, on_date),
    constraint app_management_roster_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_roster_employee_fk
        foreign key (employee_id) references public.app_management_employees (id)
        on delete cascade,
    -- A deleted shift leaves the day blank rather than taking the day with it.
    constraint app_management_roster_shift_fk
        foreign key (shift_id) references public.app_management_shifts (id)
        on delete set null
);

create index if not exists app_management_roster_team_date_index
    on public.app_management_roster (team_id, on_date);

-- -----------------------------------------------------------------------------
-- 4. RLS — read for members, write for admins, the same shape as every other
--    table in this module.
-- -----------------------------------------------------------------------------
alter table public.app_management_roster enable row level security;

drop policy if exists app_management_roster_select on public.app_management_roster;
create policy app_management_roster_select
    on public.app_management_roster
    for select to authenticated using (public.is_team_member(team_id));

drop policy if exists app_management_roster_write on public.app_management_roster;
create policy app_management_roster_write
    on public.app_management_roster
    for all to authenticated
    using (public.is_team_admin(team_id))
    with check (public.is_team_admin(team_id));

grant select, insert, update, delete on public.app_management_roster to authenticated;
grant all on public.app_management_roster to service_role;
revoke all on public.app_management_roster from anon;
